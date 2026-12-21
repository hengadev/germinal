import { db } from '../db';
import { eventStaff, users, events, staffRoles } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { logger } from '#lib/server/logger.ts';
import { isStaffPermission, STAFF_PERMISSIONS, type StaffPermission } from '#lib/staff/permissions.ts';

export class StaffAssignmentError extends Error {
	constructor(
		message: string,
		public readonly code:
			| 'NOT_FOUND'
			| 'WRONG_ROLE'
			| 'ALREADY_ASSIGNED'
			| 'ROLE_NOT_ASSIGNABLE'
			| 'INVALID_PERMISSION'
	) {
		super(message);
		this.name = 'StaffAssignmentError';
	}
}

export interface EventStaffWithUser {
	id: string;
	eventId: string;
	userId: string;
	staffRole: {
		id: string;
		name: string;
		permissions: StaffPermission[];
	};
	grantedPermissions: StaffPermission[];
	withdrawnPermissions: StaffPermission[];
	createdAt: Date;
	user: {
		id: string;
		email: string;
		firstName: string;
		lastName: string;
		phone: string | null;
		role: string;
	};
}

export interface EventStaffWithEvent {
	id: string;
	eventId: string;
	userId: string;
	staffRole: { id: string; name: string };
	createdAt: Date;
	// Titles and dates are missing on an Event published unfinished
	// (ADR 0008).
	event: {
		id: string;
		titleEn: string | null;
		titleFr: string | null;
		startDate: Date | null;
		endDate: Date | null;
	};
}

/**
 * Assign a staff member to an event
 */
export async function assignStaff(
	eventId: string,
	userId: string,
	staffRoleId: string
): Promise<EventStaffWithUser> {
	try {
		// Validate user exists and has staff role
		const [user] = await db
			.select({ id: users.id, role: users.role })
			.from(users)
			.where(eq(users.id, userId))
			.limit(1);

		if (!user) {
			throw new StaffAssignmentError('User not found', 'NOT_FOUND');
		}
		if (user.role !== 'staff') {
			throw new StaffAssignmentError('User does not have the staff role', 'WRONG_ROLE');
		}

		// Check for duplicate assignment
		const alreadyAssigned = await isUserAssignedToEvent(userId, eventId);
		if (alreadyAssigned) {
			throw new StaffAssignmentError(
				'Staff member is already assigned to this event',
				'ALREADY_ASSIGNED'
			);
		}

		const [staffRole] = await db
			.select({ id: staffRoles.id, name: staffRoles.name, archivedAt: staffRoles.archivedAt })
			.from(staffRoles)
			.where(eq(staffRoles.id, staffRoleId))
			.limit(1);

		if (!staffRole) {
			throw new StaffAssignmentError('Staff role not found', 'NOT_FOUND');
		}
		if (staffRole.archivedAt) {
			throw new StaffAssignmentError('Staff role is archived and cannot be assigned', 'ROLE_NOT_ASSIGNABLE');
		}

		const [staff] = await db
			.insert(eventStaff)
			.values({
				eventId,
				userId,
				staffRoleId,
			})
			.returning();

		if (!staff) {
			throw new Error('Failed to assign staff to event');
		}

		// Fetch only the newly inserted record with its user
		const [fullStaff] = await db.query.eventStaff.findMany({
			where: eq(eventStaff.id, staff.id),
			with: { user: true, staffRole: true },
			limit: 1,
		});

		if (!fullStaff) {
			throw new Error('Failed to retrieve assigned staff');
		}

		logger.info(`Assigned staff ${userId} to event ${eventId} with role ${staffRole.name}`);

		// Notify the assigned staff member (non-blocking — must not fail the assignment)
		notifyStaffOfAssignment(fullStaff.user, eventId, staffRole.name).catch((err) => {
			logger.error({ err }, 'Failed to send staff assignment notification');
		});

		return {
			...fullStaff,
			staffRole: {
				id: fullStaff.staffRole.id,
				name: fullStaff.staffRole.name,
				permissions: fullStaff.staffRole.permissions as StaffPermission[],
			},
			grantedPermissions: fullStaff.grantedPermissions as StaffPermission[],
			withdrawnPermissions: fullStaff.withdrawnPermissions as StaffPermission[],
			user: {
				id: fullStaff.user.id,
				email: fullStaff.user.email,
				firstName: fullStaff.user.firstName,
				lastName: fullStaff.user.lastName,
				phone: fullStaff.user.phone,
				role: fullStaff.user.role,
			},
		};
	} catch (error) {
		logger.error({ err: error }, 'Failed to assign staff to event');
		throw error;
	}
}

/**
 * Change the Staff Role of an existing Assignment. Like assignStaff, an
 * archived role can't be picked; an Assignment already on one keeps it.
 */
export async function changeAssignmentRole(
	eventId: string,
	userId: string,
	staffRoleId: string
): Promise<void> {
	const [staffRole] = await db
		.select({ id: staffRoles.id, archivedAt: staffRoles.archivedAt })
		.from(staffRoles)
		.where(eq(staffRoles.id, staffRoleId))
		.limit(1);
	if (!staffRole) {
		throw new StaffAssignmentError('Staff role not found', 'NOT_FOUND');
	}

	const [assignment] = await db
		.select({ staffRoleId: eventStaff.staffRoleId })
		.from(eventStaff)
		.where(and(eq(eventStaff.eventId, eventId), eq(eventStaff.userId, userId)))
		.limit(1);
	if (!assignment) {
		throw new StaffAssignmentError('Assignment not found', 'NOT_FOUND');
	}
	if (assignment.staffRoleId === staffRoleId) return;
	if (staffRole.archivedAt) {
		throw new StaffAssignmentError('Staff role is archived and cannot be assigned', 'ROLE_NOT_ASSIGNABLE');
	}

	await db
		.update(eventStaff)
		.set({ staffRoleId })
		.where(and(eq(eventStaff.eventId, eventId), eq(eventStaff.userId, userId)));

	logger.info(`Changed staff role of ${userId} on event ${eventId}`);
}

/**
 * Adjust an Assignment's permissions (issue 014). `desired` is the exact
 * set of permissions the Admin ticked (effective *before* the dependency
 * closure); grants and withdrawals are stored relative to the Staff Role's
 * current permissions, so re-ticking a withdrawn permission (or unticking
 * a granted one) clears the adjustment instead of stacking a contradictory
 * entry. The adjustments stay on this Assignment only and survive later
 * edits of the Staff Role (an edit changes the base, not the adjustments).
 */
export async function adjustAssignmentPermissions(
	eventId: string,
	userId: string,
	desired: StaffPermission[]
): Promise<void> {
	for (const perm of desired) {
		if (!isStaffPermission(perm)) {
			throw new StaffAssignmentError(`Unknown staff permission: ${String(perm)}`, 'INVALID_PERMISSION');
		}
	}

	const [assignment] = await db
		.select({ staffRoleId: eventStaff.staffRoleId })
		.from(eventStaff)
		.where(and(eq(eventStaff.eventId, eventId), eq(eventStaff.userId, userId)))
		.limit(1);
	if (!assignment) {
		throw new StaffAssignmentError('Assignment not found', 'NOT_FOUND');
	}
	const [role] = await db
		.select({ permissions: staffRoles.permissions })
		.from(staffRoles)
		.where(eq(staffRoles.id, assignment.staffRoleId))
		.limit(1);
	if (!role) {
		throw new StaffAssignmentError('Staff role not found', 'NOT_FOUND');
	}

	const wanted = new Set(desired);
	const base = new Set<string>(role.permissions);
	const granted = STAFF_PERMISSIONS.filter((p) => wanted.has(p) && !base.has(p));
	const withdrawn = STAFF_PERMISSIONS.filter((p) => !wanted.has(p) && base.has(p));

	await db
		.update(eventStaff)
		.set({ grantedPermissions: granted, withdrawnPermissions: withdrawn })
		.where(and(eq(eventStaff.eventId, eventId), eq(eventStaff.userId, userId)));

	logger.info(`Adjusted permissions of ${userId} on event ${eventId}`);
}

/**
 * Remove a staff member from an event
 */
export async function removeStaff(eventId: string, userId: string): Promise<void> {
	try {
		await db
			.delete(eventStaff)
			.where(
				and(
					eq(eventStaff.eventId, eventId),
					eq(eventStaff.userId, userId)
				)
			);

		logger.info(`Removed staff ${userId} from event ${eventId}`);
	} catch (error) {
		logger.error({ err: error }, 'Failed to remove staff from event');
		throw error;
	}
}

/**
 * Get all staff assigned to an event
 */
export async function getStaffForEvent(eventId: string): Promise<EventStaffWithUser[]> {
	try {
		const staff = await db.query.eventStaff.findMany({
			where: eq(eventStaff.eventId, eventId),
			with: {
				user: true,
				staffRole: true,
			},
			orderBy: (eventStaff, { asc }) => [asc(eventStaff.createdAt)],
		});

		return staff.map(s => ({
			...s,
			staffRole: {
				id: s.staffRole.id,
				name: s.staffRole.name,
				permissions: s.staffRole.permissions as StaffPermission[],
			},
			grantedPermissions: s.grantedPermissions as StaffPermission[],
			withdrawnPermissions: s.withdrawnPermissions as StaffPermission[],
			user: {
				id: s.user.id,
				email: s.user.email,
				firstName: s.user.firstName,
				lastName: s.user.lastName,
				phone: s.user.phone,
				role: s.user.role,
			},
		}));
	} catch (error) {
		logger.error({ err: error }, 'Failed to get staff for event');
		throw error;
	}
}

/**
 * Get all events a staff member is assigned to
 */
export async function getEventsForStaff(userId: string): Promise<EventStaffWithEvent[]> {
	try {
		const assignments = await db.query.eventStaff.findMany({
			where: eq(eventStaff.userId, userId),
			// Explicit columns: the Staff portal never reads Internal Notes
			// (issue 039).
			with: {
				event: {
					columns: { id: true, titleEn: true, titleFr: true, startDate: true, endDate: true },
				},
				staffRole: true,
			},
			orderBy: (eventStaff, { desc }) => [desc(eventStaff.createdAt)],
		});

		return assignments.map(a => ({
			...a,
			staffRole: { id: a.staffRole.id, name: a.staffRole.name },
			event: {
				id: a.event.id,
				titleEn: a.event.titleEn,
				titleFr: a.event.titleFr,
				startDate: a.event.startDate,
				endDate: a.event.endDate,
			},
		}));
	} catch (error) {
		logger.error({ err: error }, 'Failed to get events for staff');
		throw error;
	}
}

/**
 * Get all staff users (for dropdowns)
 */
export async function getAllStaff(): Promise<Array<{ id: string; email: string; firstName: string; lastName: string; phone: string | null; role: string; createdAt: Date }>> {
	try {
		const staff = await db
			.select({
				id: users.id,
				email: users.email,
				firstName: users.firstName,
				lastName: users.lastName,
				phone: users.phone,
				role: users.role,
				createdAt: users.createdAt,
			})
			.from(users)
			.where(eq(users.role, 'staff'));

		return staff;
	} catch (error) {
		logger.error({ err: error }, 'Failed to get all staff');
		throw error;
	}
}

/**
 * Check if a user is assigned to an event
 */
export async function isUserAssignedToEvent(userId: string, eventId: string): Promise<boolean> {
	try {
		const [assignment] = await db
			.select()
			.from(eventStaff)
			.where(
				and(
					eq(eventStaff.userId, userId),
					eq(eventStaff.eventId, eventId)
				)
			)
			.limit(1);

		return !!assignment;
	} catch (error) {
		logger.error({ err: error }, 'Failed to check user assignment');
		throw error;
	}
}

/**
 * Notify a staff member that they've been assigned to an event.
 * Always sends email; sends SMS too if the staff member has a phone on file.
 * Non-fatal by design — callers should catch and log, never let this block the assignment.
 */
async function notifyStaffOfAssignment(
	user: { email: string; firstName: string; lastName: string; phone: string | null },
	eventId: string,
	roleName: string
): Promise<void> {
	const [event] = await db
		.select({ titleEn: events.titleEn })
		.from(events)
		.where(eq(events.id, eventId))
		.limit(1);

	const eventTitle = event?.titleEn ?? 'an event';

	const { sendStaffAssignmentEmail } = await import('./email');
	const emailPromise = sendStaffAssignmentEmail({
		firstName: user.firstName,
		lastName: user.lastName,
		email: user.email,
		eventTitle,
		roleName: roleName,
	}).catch((err) => logger.error({ err }, 'Failed to send staff assignment email'));

	const smsPromise = user.phone
		? import('./sms')
				.then(({ sendStaffAssignmentSMS }) =>
					sendStaffAssignmentSMS({
						phone: user.phone as string,
						firstName: user.firstName,
						eventTitle,
						roleName: roleName,
					})
				)
				.catch((err) => logger.error({ err }, 'Failed to send staff assignment SMS'))
		: Promise.resolve();

	await Promise.all([emailPromise, smsPromise]);
}
