import { db } from '../db';
import { recordAuditLog } from './audit-log.ts';
import { eventStaff, users, staffRoles } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { logger } from '#lib/server/logger.ts';
import { isStaffPermission, STAFF_PERMISSIONS, type StaffPermission } from '#lib/staff/permissions.ts';
import { notifyAssignment } from './staff-notifications';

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
 * Who may do what on an Event, for the Journal: a line only when an Admin did it, and ids and
 * role names alone, never a person's name.
 */
const teamLine = (actorId: string, eventId: string) => ({ adminId: actorId, entityType: 'event', entityId: eventId });

/**
 * Assign a staff member to an event. They are told by email and SMS, unless
 * `notify` is false: the Admin chose to say nothing.
 */
export async function assignStaff(
	eventId: string,
	userId: string,
	staffRoleId: string,
	{ notify = true, actorId }: { notify?: boolean; actorId?: string } = {}
): Promise<EventStaffWithUser> {
	try {
		// Validate user exists and has staff role
		const [user] = await db
			.select({ id: users.id, role: users.role })
			.from(users)
			.where(eq(users.id, userId))
			.limit(1);

		if (!user) {
			throw new StaffAssignmentError('Ce compte n’existe plus. Rechargez la page.', 'NOT_FOUND');
		}
		if (user.role !== 'staff') {
			throw new StaffAssignmentError('Ce compte n’a pas le rôle Staff. Choisissez un autre compte.', 'WRONG_ROLE');
		}

		// Check for duplicate assignment
		const alreadyAssigned = await isUserAssignedToEvent(userId, eventId);
		if (alreadyAssigned) {
			throw new StaffAssignmentError(
				'Cette personne est déjà dans l’équipe de cet événement.',
				'ALREADY_ASSIGNED'
			);
		}

		const [staffRole] = await db
			.select({ id: staffRoles.id, name: staffRoles.name, archivedAt: staffRoles.archivedAt })
			.from(staffRoles)
			.where(eq(staffRoles.id, staffRoleId))
			.limit(1);

		if (!staffRole) {
			throw new StaffAssignmentError('Ce rôle n’existe plus. Rechargez la page.', 'NOT_FOUND');
		}
		if (staffRole.archivedAt) {
			throw new StaffAssignmentError('Ce rôle est archivé. Choisissez un autre rôle.', 'ROLE_NOT_ASSIGNABLE');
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
			throw new Error('L’opération n’a pas abouti. Réessayez.');
		}

		// Fetch only the newly inserted record with its user
		const [fullStaff] = await db.query.eventStaff.findMany({
			where: eq(eventStaff.id, staff.id),
			with: { user: true, staffRole: true },
			limit: 1,
		});

		if (!fullStaff) {
			throw new Error('L’opération n’a pas abouti. Réessayez.');
		}

		logger.info(`Assigned staff ${userId} to event ${eventId} with role ${staffRole.name}`);
		if (actorId) {
			await recordAuditLog({ ...teamLine(actorId, eventId), action: 'event_staff.assign', metadata: { userId, role: staffRole.name } });
		}

		// Notify the assigned staff member (non-blocking — must not fail the assignment)
		if (notify) {
			notifyAssignment(fullStaff.user, eventId, staffRole.name).catch((err) => {
				logger.error({ err }, 'Failed to send staff assignment notification');
			});
		}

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
	staffRoleId: string,
	{ actorId }: { actorId?: string } = {}
): Promise<void> {
	const [staffRole] = await db
		.select({ id: staffRoles.id, name: staffRoles.name, archivedAt: staffRoles.archivedAt })
		.from(staffRoles)
		.where(eq(staffRoles.id, staffRoleId))
		.limit(1);
	if (!staffRole) {
		throw new StaffAssignmentError('Ce rôle n’existe plus. Rechargez la page.', 'NOT_FOUND');
	}

	const [assignment] = await db
		.select({ staffRoleId: eventStaff.staffRoleId })
		.from(eventStaff)
		.where(and(eq(eventStaff.eventId, eventId), eq(eventStaff.userId, userId)))
		.limit(1);
	if (!assignment) {
		throw new StaffAssignmentError('Cette personne n’est plus dans l’équipe de cet événement. Rechargez la page.', 'NOT_FOUND');
	}
	if (assignment.staffRoleId === staffRoleId) return;
	if (staffRole.archivedAt) {
		throw new StaffAssignmentError('Ce rôle est archivé. Choisissez un autre rôle.', 'ROLE_NOT_ASSIGNABLE');
	}

	await db
		.update(eventStaff)
		.set({ staffRoleId })
		.where(and(eq(eventStaff.eventId, eventId), eq(eventStaff.userId, userId)));

	logger.info(`Changed staff role of ${userId} on event ${eventId}`);
	if (actorId) {
		const [former] = await db
			.select({ name: staffRoles.name })
			.from(staffRoles)
			.where(eq(staffRoles.id, assignment.staffRoleId))
			.limit(1);
		await recordAuditLog({
			...teamLine(actorId, eventId),
			action: 'event_staff.change_role',
			metadata: { userId, role: { before: former?.name, after: staffRole.name } },
		});
	}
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
	desired: StaffPermission[],
	{ actorId }: { actorId?: string } = {}
): Promise<void> {
	for (const perm of desired) {
		if (!isStaffPermission(perm)) {
			throw new StaffAssignmentError(`Droit inconnu : ${String(perm)}.`, 'INVALID_PERMISSION');
		}
	}

	const [assignment] = await db
		.select({
			staffRoleId: eventStaff.staffRoleId,
			grantedPermissions: eventStaff.grantedPermissions,
			withdrawnPermissions: eventStaff.withdrawnPermissions,
		})
		.from(eventStaff)
		.where(and(eq(eventStaff.eventId, eventId), eq(eventStaff.userId, userId)))
		.limit(1);
	if (!assignment) {
		throw new StaffAssignmentError('Cette personne n’est plus dans l’équipe de cet événement. Rechargez la page.', 'NOT_FOUND');
	}
	const [role] = await db
		.select({ permissions: staffRoles.permissions })
		.from(staffRoles)
		.where(eq(staffRoles.id, assignment.staffRoleId))
		.limit(1);
	if (!role) {
		throw new StaffAssignmentError('Ce rôle n’existe plus. Rechargez la page.', 'NOT_FOUND');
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
	const same = (before: unknown, after: string[]) => String([...((before as string[] | null) ?? [])].sort()) === String([...after].sort());
	if (actorId && !(same(assignment.grantedPermissions, granted) && same(assignment.withdrawnPermissions, withdrawn))) {
		await recordAuditLog({ ...teamLine(actorId, eventId), action: 'event_staff.adjust', metadata: { userId } });
	}
}

/**
 * Remove a staff member from an event
 */
export async function removeStaff(
	eventId: string,
	userId: string,
	{ actorId }: { actorId?: string } = {}
): Promise<void> {
	try {
		// The role they held, read while there is still an Assignment to read it from.
		const [held] = actorId
			? await db
					.select({ role: staffRoles.name })
					.from(eventStaff)
					.innerJoin(staffRoles, eq(staffRoles.id, eventStaff.staffRoleId))
					.where(and(eq(eventStaff.eventId, eventId), eq(eventStaff.userId, userId)))
					.limit(1)
			: [];
		await db
			.delete(eventStaff)
			.where(
				and(
					eq(eventStaff.eventId, eventId),
					eq(eventStaff.userId, userId)
				)
			);

		logger.info(`Removed staff ${userId} from event ${eventId}`);
		if (actorId && held) {
			await recordAuditLog({ ...teamLine(actorId, eventId), action: 'event_staff.remove', metadata: { userId, role: held.role } });
		}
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
