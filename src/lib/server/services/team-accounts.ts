/**
 * The accounts of the team: Équipe > Staff and Équipe > Admin, « Mot de passe oublié ? » and the
 * links that lead to a password. One service for the two lists.
 *
 * What every change holds to:
 * - it runs in one transaction, which first locks the rows it is about and that of the Admin who
 *   asks: someone who has just been deactivated changes nothing any more;
 * - an account has one link at most. A new link, a new address or a deactivation closes it;
 * - a message leaves once the change is saved. When it does not leave, the answer says so;
 * - a link is written nowhere but in its message: the database has its print, the log nothing.
 */
import { and, asc, eq, gt, inArray, ne, notLike, or, sql, type SQL } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { eventDays, events, eventServices, eventStaff, users } from '#lib/server/db/schema.ts';
import { isNotChosen, markNotChosen, passwordNotChosen } from '#lib/server/auth.ts';
import { FORMER_MEMBER_EMAIL_DOMAIN } from '#lib/server/jobs/purge-personal-data.ts';
import { logger } from '#lib/server/logger.ts';
import { recordAuditLog, recordAuditLogIn } from '#lib/server/services/audit-log.ts';
import { revokeUserSessions } from '#lib/server/session.ts';
import { generateResetToken, hashResetToken } from '#lib/server/utils/password.ts';
import { senderEmailSchema } from '#lib/server/validators/site-settings.ts';
import { activeDay } from '#lib/staff/access.ts';
import { adminEventTitle } from '#lib/utils/event-text.ts';
import { addDays, dayOf } from '#lib/utils/event-time.ts';
import { formatDay, PARIS } from '#lib/utils/french-dates.ts';
import { normaliseEmail } from '#lib/utils/guest-email.ts';
import { LINK_LASTS, type PasswordLink } from '#lib/utils/password-links.ts';
import { phoneProblem, readablePhone, textablePhone } from '#lib/utils/phone.ts';
import { missingField, type SleepingAccount, type TeamAccount, type TeamList, type TypedAccount } from '#lib/utils/team-account.ts';
import { isUuid } from '#lib/utils/uuid.ts';

type Row = typeof users.$inferSelect;
type Tx = typeof db;

/** Why nothing was done, in the words that the Admin reads. */
export class TeamAccountError extends Error {
	constructor(
		message: string,
		public readonly status: 400 | 403 | 404 | 409 | 500,
		/** The field it is about. */
		public readonly field?: keyof TypedAccount,
		/** The deactivated account that has the address. */
		public readonly sleeping?: SleepingAccount
	) {
		super(message);
		this.name = 'TeamAccountError';
	}
}

/** What was done. `warning`: it was, but the message did not leave as asked. */
export interface Done {
	success?: string;
	warning?: string;
	/** No message left at all. */
	unsent?: boolean;
}

/** An error of the database quotes the values of its query, an address or a whole email with its
 * link: only its name goes to the log. */
export function nameOfError(error: unknown): string {
	const { cause, code, name } = (error ?? {}) as { cause?: { code?: string }; code?: string; name?: string };
	return cause?.code ?? code ?? name ?? 'unknown';
}

/** « 25 décembre »: a year away at most, its own goes without saying. */
const dayInWords = (day: string) => formatDay(day, { day: 'numeric', month: 'long' });

// ---------------------------------------------------------------------------
// The two lists
// ---------------------------------------------------------------------------

const isEmptied = (email: string) => email.endsWith(`@${FORMER_MEMBER_EMAIL_DOMAIN}`);

/** The role a deactivated account comes back with: Admin only for who was one. */
const roleToComeBackWith = ({ formerRole }: Row): TeamList => (formerRole === 'admin' ? 'admin' : 'staff');

/**
 * Whether nobody has chosen this account's password yet. The accounts made before the mark was
 * written with the hash are known by their only link: the one made with the account, for 24 hours.
 */
function isInvited({ passwordHash, passwordResetToken, passwordResetExpires, createdAt }: Row): boolean {
	if (isNotChosen(passwordHash)) return true;
	if (!passwordResetToken || !passwordResetExpires) return false;
	const DAY_AND_A_MINUTE = (24 * 60 + 1) * 60 * 1000;
	return passwordResetExpires.getTime() <= createdAt.getTime() + DAY_AND_A_MINUTE;
}

const byLastName = new Intl.Collator('fr', { sensitivity: 'base' });

/** The accounts of a list, those that are deactivated too, in the order of the last names. */
export async function listAccounts(list: TeamList, now = new Date()): Promise<TeamAccount[]> {
	const sleeping = and(
		eq(users.role, 'user'),
		// A year after its deactivation, nothing is left of an account.
		notLike(users.email, `%@${FORMER_MEMBER_EMAIL_DOMAIN}`),
		list === 'admin' ? eq(users.formerRole, 'admin') : sql`${users.formerRole} is distinct from 'admin'`
	);
	const rows: Row[] = await db.select().from(users).where(or(eq(users.role, list), sleeping));
	const working = rows.filter(({ role }) => role === list).map(({ id }) => id);
	const eventsOf = await eventsToCome(working, now);

	return rows
		.sort((a, b) => byLastName.compare(a.lastName, b.lastName) || byLastName.compare(a.firstName, b.firstName))
		.map((row) => ({
			id: row.id,
			email: row.email,
			firstName: row.firstName,
			lastName: row.lastName,
			phone: row.phone,
			role: row.role,
			createdAt: row.createdAt,
			invitation: !isInvited(row) ? null : row.passwordResetToken && row.passwordResetExpires! > now ? 'waiting' : 'expired',
			// The oldest ones have no date of their own: the purge counts from the same one.
			deactivatedAt: row.role === 'user' ? (row.deactivatedAt ?? row.updatedAt) : null,
			formerRole: row.formerRole,
			eventsToCome: eventsOf.get(row.id) ?? [],
		}));
}

/** The Events of each person that are not over, soonest first, « Table d’hiver, ce soir ». */
async function eventsToCome(userIds: string[], now: Date): Promise<Map<string, string[]>> {
	const said = new Map<string, string[]>();
	if (userIds.length === 0) return said;

	const rows: { userId: string; eventId: string; titleFr: string | null; titleEn: string | null; timeZone: string; date: string | null; kind: string | null }[] =
		await db
			.select({
				userId: eventStaff.userId,
				eventId: events.id,
				titleFr: events.titleFr,
				titleEn: events.titleEn,
				timeZone: events.timeZone,
				date: eventDays.date,
				kind: eventServices.kind,
			})
			.from(eventStaff)
			.innerJoin(events, eq(events.id, eventStaff.eventId))
			.leftJoin(eventDays, eq(eventDays.eventId, events.id))
			.leftJoin(eventServices, eq(eventServices.dayId, eventDays.id))
			.where(inArray(eventStaff.userId, userIds))
			.orderBy(asc(eventDays.date), asc(events.id));

	const assignments = Map.groupBy(rows, ({ userId, eventId }) => `${userId} ${eventId}`);
	const lines = [...assignments.values()].flatMap((assignment) => {
		const { userId, titleFr, titleEn, timeZone } = assignment[0];
		const days = [...new Set(assignment.flatMap(({ date }) => date ?? []))];
		const today = dayOf(now, timeZone);
		// A dinner that ends after midnight is still tonight's.
		const next = activeDay(days, timeZone, now) ?? days.find((day) => day > today);
		if (days.length > 0 && !next) return [];
		const title = adminEventTitle({ titleFr, titleEn });
		if (!next) return [{ userId, next: '9999', line: title }];
		const kinds = assignment.filter(({ date }) => date === next).map(({ kind }) => kind);
		return [{ userId, next, line: `${title}, ${whenInWords(next, today, kinds)}` }];
	});
	for (const { userId, line } of lines.sort((a, b) => a.next.localeCompare(b.next))) {
		said.set(userId, [...(said.get(userId) ?? []), line]);
	}
	return said;
}

function whenInWords(day: string, today: string, kinds: (string | null)[]): string {
	if (day <= today) return kinds.every((kind) => kind === 'dinner') ? 'ce soir' : 'aujourd’hui';
	if (day === addDays(today, 1)) return 'demain';
	return `le ${dayInWords(day)}`;
}

// ---------------------------------------------------------------------------
// Who asks, and about whom
// ---------------------------------------------------------------------------

/**
 * Locks these accounts, always in the same order: two Admins who act on each other at the same
 * moment wait for each other. The second reads what the first has done. The Admin who asks is
 * among them, and has to be one still.
 */
async function lock(tx: Tx, callerId: string, which: SQL | undefined): Promise<Row[]> {
	return tx.select().from(users).where(or(eq(users.id, callerId), which)).orderBy(asc(users.id)).for('no key update');
}

function checkCaller(rows: Row[], callerId: string) {
	if (rows.find(({ id }) => id === callerId)?.role !== 'admin') {
		throw new TeamAccountError('Votre compte ne permet plus de le faire.', 403);
	}
}

function find(rows: Row[], id: string, role: TeamList): Row {
	const account = rows.find((row) => row.id === id && row.role === role);
	if (!account) throw new TeamAccountError('Ce compte n’est plus dans cette liste. Rechargez la page.', 404);
	return account;
}

/** Runs a change that an Admin asks for, `id` being the account it is about. */
async function byAdmin<T>(callerId: string, id: string | null, change: (tx: Tx, rows: Row[]) => Promise<T>): Promise<T> {
	checkIds(callerId, id);
	return db.transaction(async (tx: Tx) => {
		const rows = await lock(tx, callerId, id ? eq(users.id, id) : undefined);
		checkCaller(rows, callerId);
		return change(tx, rows);
	});
}

/** Postgres answers with an error to what cannot be the id of a row. */
function checkIds(callerId: string, id: string | null) {
	if (!isUuid(callerId)) checkCaller([], callerId);
	if (id !== null && !isUuid(id)) find([], id, 'staff');
}

/** What the Journal keeps of what an Admin does to an account: the account by its id, so that
 * no line holds a name, an address, a phone or a link. */
const accountLine = (callerId: string, id: string) => ({ adminId: callerId, entityType: 'user', entityId: id });

/** Which things a correction changed, without their values. */
function corrected(before: Row, typed: TypedAccount): ('name' | 'email' | 'phone')[] {
	const same = (stored: string | null, given: string) => (stored ?? '').trim() === given;
	const changed: ('name' | 'email' | 'phone')[] = [];
	if (!same(before.firstName, typed.firstName) || !same(before.lastName, typed.lastName)) changed.push('name');
	if (normaliseEmail(before.email) !== typed.email) changed.push('email');
	if (!same(before.phone, typed.phone)) changed.push('phone');
	return changed;
}

// ---------------------------------------------------------------------------
// What is typed
// ---------------------------------------------------------------------------

export const INVALID_EMAIL = 'Cette adresse n’est pas valide. Exemple : nina@exemple.fr';

/** The same rule as for the address that the app's emails come from. */
export const isEmailAddress = (email: string) => senderEmailSchema.safeParse({ senderEmail: email }).success;

/** What the forms send, as it is stored. Refuses what cannot be right, with the field to correct. */
function checked(typed: TypedAccount, forTexts = false): TypedAccount {
	const account = {
		firstName: typed.firstName.trim(),
		lastName: typed.lastName.trim(),
		email: normaliseEmail(typed.email) ?? '',
		phone: typed.phone.trim(),
	};
	const missing = missingField(account);
	if (missing) throw new TeamAccountError(missing.error, 400, missing.field);
	if (!isEmailAddress(account.email)) throw new TeamAccountError(INVALID_EMAIL, 400, 'email');
	const wrongPhone = phoneProblem(account.phone, forTexts);
	if (wrongPhone) throw new TeamAccountError(wrongPhone, 400, 'phone');
	return account;
}

/** The stored addresses may still have capitals, or a space around. */
const hasAddress = (email: string) => sql`lower(btrim(${users.email})) = ${email}`;

/**
 * Which account is meant by what was typed, when several have the address: accounts made before
 * that was refused may differ by a capital only, and migration 0067 leaves them as they are. The
 * one that opens an app, then the one stored as typed, then the oldest.
 */
const meantBy = (typed: string) => {
	const opens = ({ role }: Row) => Number(role !== 'user');
	const asTyped = ({ email }: Row) => Number(email === typed || email === typed.trim());
	return (a: Row, b: Row) => opens(b) - opens(a) || asTyped(b) - asTyped(a) || a.createdAt.getTime() - b.createdAt.getTime();
};

/** The account that signs in with this address, capitals and spaces around aside. One at most:
 * one password is checked, whatever there is to find, and the time of the answer tells nothing. */
export async function accountToSignIn(typed: string): Promise<Row | undefined> {
	const email = normaliseEmail(typed);
	if (!email) return undefined;
	const rows: Row[] = await db.select().from(users).where(hasAddress(email));
	return rows.sort(meantBy(typed))[0];
}

const TAKEN = 'Un compte existe déjà avec cet email.';

/** Refuses an address that another account has, or that nobody can be given. */
async function checkAddressIsFree(tx: Tx, email: string, exceptId?: string) {
	// The addresses of the accounts that the app makes by itself (scripts/create-admin.js). One
	// that has such an address keeps it when its name is corrected.
	if (email.includes('germinal.com')) {
		throw new TeamAccountError('L’email ne peut pas contenir « germinal.com »', 400, 'email');
	}
	const owners: Row[] = await tx
		.select()
		.from(users)
		.where(and(hasAddress(email), exceptId ? ne(users.id, exceptId) : undefined));
	if (owners.length === 0) return;
	const sleeping = owners.every(({ role }) => role === 'user') ? owners[0] : null;
	if (!sleeping) throw new TeamAccountError(TAKEN, 409, 'email');
	// An account that is corrected has its own life: the other one cannot take its place.
	if (exceptId) throw new TeamAccountError('Un compte désactivé a déjà cet email.', 409, 'email');

	const { id, firstName, lastName, formerRole } = sleeping;
	const day = dayInWords(dayOf(sleeping.deactivatedAt ?? sleeping.updatedAt, PARIS));
	throw new TeamAccountError(`Cette personne a déjà un compte, désactivé le ${day}. Le réactiver ?`, 409, 'email', {
		id,
		firstName,
		lastName,
		formerRole,
	});
}

/** Two accounts asked for the same address at the same moment: the database keeps one. */
function orTaken(error: unknown): never {
	if (nameOfError(error) === '23505') throw new TeamAccountError(TAKEN, 409, 'email');
	throw error;
}

// ---------------------------------------------------------------------------
// Links and messages
// ---------------------------------------------------------------------------

interface Link {
	/** Goes in the message, and nowhere else. */
	token: string;
	kind: PasswordLink;
}

function newLink(kind: PasswordLink) {
	const token = generateResetToken();
	return {
		link: { token, kind } satisfies Link,
		stored: {
			passwordResetToken: hashResetToken(token),
			passwordResetExpires: new Date(Date.now() + LINK_LASTS[kind].hours * 60 * 60 * 1000),
		},
	};
}

/** Whether the password is chosen is no longer read from the link, about to be replaced or closed. */
const keepInvited = (account: Row) => (isInvited(account) ? { passwordHash: markNotChosen(account.passwordHash) } : {});

const closedLink = (account: Row) => ({ passwordResetToken: null, passwordResetExpires: null, ...keepInvited(account) });

/** Gives an account a new link, which closes the one it had: the invitation again while nobody
 * has chosen the password, else a link for a new one. */
async function replaceLink(tx: Tx, account: Row): Promise<Link> {
	const { link, stored } = newLink(isInvited(account) ? 'invitation' : 'password');
	await tx
		.update(users)
		.set({ ...stored, ...keepInvited(account), updatedAt: new Date() })
		.where(eq(users.id, account.id));
	return link;
}

type Recipient = Pick<Row, 'id' | 'firstName' | 'lastName' | 'email'> & { role: string };

/** False when the message did not leave. Its link then no longer works, and the list offers another. */
async function emailLink(account: Recipient, { token, kind }: Link, app: TeamList = account.role === 'admin' ? 'admin' : 'staff'): Promise<boolean> {
	try {
		const { sendAdminInviteEmail, sendAdminPasswordResetEmail, sendStaffInviteEmail, sendStaffPasswordResetEmail } = await import(
			'#lib/server/services/email.ts'
		);
		const { firstName, lastName, email } = account;
		if (kind === 'invitation') {
			await (app === 'admin' ? sendAdminInviteEmail : sendStaffInviteEmail)({ firstName, lastName, email, resetToken: token });
		} else {
			await (app === 'admin' ? sendAdminPasswordResetEmail : sendStaffPasswordResetEmail)({ email, resetToken: token });
		}
		return true;
	} catch (error) {
		logger.error({ reason: nameOfError(error), userId: account.id, kind }, 'The email of a password link did not leave');
		await db
			.update(users)
			.set({ passwordResetToken: null, passwordResetExpires: null })
			.where(and(eq(users.id, account.id), eq(users.passwordResetToken, hashResetToken(token))))
			.catch((err: unknown) => logger.error({ reason: nameOfError(err), userId: account.id }, 'An unsent link could not be closed'));
		return false;
	}
}

/** False when no text left: texts are off, or Twilio refused it. */
async function textInvitation({ firstName, id }: Recipient, phone: string, token: string): Promise<boolean> {
	const { isTwilioEnabled, sendStaffInviteSMS } = await import('#lib/server/services/sms.ts');
	if (!isTwilioEnabled()) return false;
	return sendStaffInviteSMS({ phone, firstName, resetToken: token }).then(
		() => true,
		(error: unknown) => {
			logger.error({ reason: nameOfError(error), userId: id }, 'The text of an invitation did not leave');
			return false;
		}
	);
}

// ---------------------------------------------------------------------------
// What an Admin can do
// ---------------------------------------------------------------------------

/** Creates an account and invites its owner, who chooses the password. */
export async function createAccount(list: TeamList, callerId: string, typed: TypedAccount, method: 'email' | 'sms' = 'email'): Promise<Done> {
	const { firstName, lastName, email, phone } = checked(typed, method === 'sms');
	const passwordHash = await passwordNotChosen();
	const { link, stored } = newLink('invitation');

	const account = await byAdmin(callerId, null, async (tx) => {
		await checkAddressIsFree(tx, email);
		const [created]: Row[] = await tx
			.insert(users)
			.values({ firstName, lastName, email, phone: phone || null, passwordHash, ...stored, role: list })
			.returning();
		await recordAuditLogIn(tx, { ...accountLine(callerId, created.id), action: 'account.create', metadata: { role: list } });
		return created;
	}).catch(orTaken);

	// The answer waits for the text to leave: when it does not, the invitation goes by email,
	// and the admin reads which one it was.
	const mobile = method === 'sms' ? textablePhone(phone) : null;
	if (mobile && (await textInvitation(account, mobile, link.token))) {
		return { success: `Invitation envoyée par SMS au ${readablePhone(mobile)}` };
	}
	if (!(await emailLink(account, link))) {
		return { warning: `Le compte de ${firstName} ${lastName} est créé, mais l’invitation n’est pas partie. Utilisez « Renvoyer l’invitation ».`, unsent: true };
	}
	return mobile
		? { warning: `Le compte de ${firstName} ${lastName} est créé, et l’invitation est partie par email à ${email}.` }
		: { success: `Invitation envoyée à ${email}` };
}

/**
 * Corrects the name, the address and the phone. A new address closes the link sent to the old
 * one. Before the password is chosen, the invitation leaves again for the new address; after,
 * both addresses are told.
 */
export async function editAccount(list: TeamList, callerId: string, id: string, typed: TypedAccount): Promise<Done> {
	const { firstName, lastName, email, phone } = checked(typed);

	const { account, oldEmail, link } = await byAdmin(callerId, id, async (tx, rows) => {
		const before = find(rows, id, list);
		const moved = normaliseEmail(before.email) !== email;
		if (moved) await checkAddressIsFree(tx, email, id);

		const [after]: Row[] = await tx
			.update(users)
			.set({
				firstName,
				lastName,
				phone: phone || null,
				...(moved ? { email, ...closedLink(before) } : {}),
				updatedAt: new Date(),
			})
			.where(eq(users.id, id))
			.returning();
		const changed = corrected(before, { firstName, lastName, email, phone });
		if (changed.length) {
			await recordAuditLogIn(tx, { ...accountLine(callerId, id), action: 'account.update', metadata: { role: list, changed } });
		}
		return {
			account: after,
			oldEmail: moved ? before.email : null,
			link: moved && isInvited(after) ? await replaceLink(tx, after) : null,
		};
	}).catch(orTaken);

	const name = `${firstName} ${lastName}`;
	if (link) {
		return (await emailLink(account, link))
			? { success: `Invitation envoyée à ${email}` }
			: { warning: `L’adresse de ${name} est changée, mais l’invitation n’est pas partie. Utilisez « Renvoyer l’invitation ».`, unsent: true };
	}
	if (oldEmail) {
		try {
			const { sendAddressChangedEmails } = await import('#lib/server/services/email.ts');
			await sendAddressChangedEmails({ firstName, role: list, oldEmail, newEmail: email });
		} catch (error) {
			logger.error({ reason: nameOfError(error), userId: id }, 'The emails of a new address did not leave');
			return { warning: `L’adresse de ${name} est changée, mais l’email qui l’en avertit n’est pas parti. Prévenez cette personne.`, unsent: true };
		}
		return { success: `Nouvelle adresse enregistrée. Un email est parti à ${oldEmail} et à ${email}.` };
	}
	return { success: `Le compte de ${name} est à jour.` };
}

/** Sends a new link: the invitation again, or a link for a new password. The password that the
 * person has, if any, stays until they choose another. */
export async function sendNewLink(list: TeamList, callerId: string, id: string): Promise<Done> {
	const { account, link } = await byAdmin(callerId, id, async (tx, rows) => {
		const found = find(rows, id, list);
		return { account: found, link: await replaceLink(tx, found) };
	});
	if (!(await emailLink(account, link))) throw new TeamAccountError('Le lien n’a pas pu être envoyé. Réessayez.', 500);
	// Only now that the message has left.
	await recordAuditLog({ ...accountLine(callerId, id), action: 'account.link', metadata: { role: list, kind: link.kind } });
	return { success: link.kind === 'invitation' ? `Invitation envoyée à ${account.email}` : `Un email est parti à ${account.email}` };
}

/** Closes an account: its sessions and its link end with it. Its former role is kept, to come back. */
export async function deactivateAccount(list: TeamList, callerId: string, id: string): Promise<Done> {
	if (id === callerId) throw new TeamAccountError('Vous ne pouvez pas désactiver votre propre compte.', 400);
	checkIds(callerId, id);

	return db.transaction(async (tx: Tx) => {
		// All the Admins, not only these two: how many are left counts.
		const rows = await lock(tx, callerId, list === 'admin' ? or(eq(users.role, 'admin'), eq(users.id, id)) : eq(users.id, id));
		const account = find(rows, id, list);
		if (list === 'admin' && rows.filter(({ role }) => role === 'admin').length < 2) {
			throw new TeamAccountError('C’est le dernier compte admin : il ne peut pas être désactivé.', 409);
		}
		checkCaller(rows, callerId);

		await tx
			.update(users)
			.set({ role: 'user', formerRole: list, deactivatedAt: new Date(), ...closedLink(account), updatedAt: new Date() })
			.where(eq(users.id, id));
		await revokeUserSessions(id, { tx });
		await recordAuditLogIn(tx, { ...accountLine(callerId, id), action: 'account.deactivate', metadata: { role: list } });
		return { success: `Le compte de ${account.firstName} ${account.lastName} est désactivé.` };
	});
}

/**
 * Brings a deactivated account back, with its password and the role it had. `list` is where the
 * Admin saw it: an account that comes back as Admin is never brought back as if it were Staff.
 */
export async function reactivateAccount(list: TeamList, callerId: string, id: string): Promise<Done> {
	return byAdmin(callerId, id, async (tx, rows) => {
		const account = rows.find((row) => row.id === id && row.role === 'user' && !isEmptied(row.email));
		if (!account || roleToComeBackWith(account) !== list) {
			throw new TeamAccountError('Ce compte n’est plus dans cette liste. Rechargez la page.', 404);
		}
		await tx
			.update(users)
			// Its link too: one deactivated before they were closed may still have one.
			.set({ role: list, formerRole: null, deactivatedAt: null, ...closedLink(account), updatedAt: new Date() })
			.where(eq(users.id, id));
		// A sign-in under way when it was deactivated may have left a session behind.
		await revokeUserSessions(id, { tx });
		await recordAuditLogIn(tx, { ...accountLine(callerId, id), action: 'account.reactivate', metadata: { role: list } });
		return { success: `Le compte de ${account.firstName} ${account.lastName} est réactivé.` };
	});
}

// ---------------------------------------------------------------------------
// Without being signed in
// ---------------------------------------------------------------------------

/** « Mot de passe oublié ? »: sends a link to the account that has this address, if it works.
 * Whoever asked is told nothing of what happened. The account is the one that would sign in
 * with what was typed. */
export async function sendForgottenLink(typed: string, app: TeamList): Promise<void> {
	const email = normaliseEmail(typed);
	if (!email) return;
	const found = await db.transaction(async (tx: Tx) => {
		const rows: Row[] = await tx
			.select()
			.from(users)
			.where(and(hasAddress(email), inArray(users.role, ['staff', 'admin'])))
			// In the order that `lock` takes them.
			.orderBy(asc(users.id))
			.for('no key update');
		const [account] = rows.sort(meantBy(typed));
		return account ? { account, link: await replaceLink(tx, account) } : null;
	});
	if (!found) return;
	const { account, link } = found;
	// An invitation leads to the person's own app; a new password, to the one they were signing
	// in to. The Admin app is only for Admins.
	await emailLink(account, link, account.role === 'admin' && (link.kind === 'invitation' || app === 'admin') ? 'admin' : 'staff');
}

/** The account that a link was sent to, as long as the link works. */
const opensWith = (token: string) =>
	and(
		eq(users.passwordResetToken, hashResetToken(token)),
		gt(users.passwordResetExpires, new Date()),
		// A deactivated account has no way in, not even an old link.
		inArray(users.role, ['staff', 'admin'])
	);

/** What the link opens, null when it no longer works. Opening it does not use it up. */
export async function whatLinkOpens(token: string): Promise<PasswordLink | null> {
	const [account]: Row[] = await db.select().from(users).where(opensWith(token)).limit(1);
	if (!account) return null;
	return isInvited(account) ? 'invitation' : 'password';
}

/** Saves the password chosen with a link, which is used up, and ends every session of the
 * account. False when the link no longer works, or has just been used. */
export async function useLink(token: string, passwordHash: string): Promise<boolean> {
	return db.transaction(async (tx: Tx) => {
		const [used] = await tx
			.update(users)
			.set({ passwordHash, passwordResetToken: null, passwordResetExpires: null, updatedAt: new Date() })
			.where(opensWith(token))
			.returning({ id: users.id });
		if (!used) return false;
		await revokeUserSessions(used.id, { tx });
		return true;
	});
}
