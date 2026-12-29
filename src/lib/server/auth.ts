import * as argon2 from 'argon2';
import { randomBytes } from 'crypto';
import { env } from './env';
import { normaliseEmail } from '#lib/utils/guest-email.ts';
import { generateSecurePassword } from './utils/password.ts';

/**
 * Hash a plain text password using Argon2
 * @param password - Plain text password
 * @returns Hashed password string
 */
export async function hashPassword(password: string): Promise<string> {
	return await argon2.hash(password);
}

/**
 * Stands before the hash of an account whose password nobody has chosen yet: its invitation has
 * not been used. It goes with the hash, so it lasts as long as that is true, whatever becomes
 * of the link: replaced, too old, or closed by a deactivation.
 */
const NOT_CHOSEN = 'not-chosen:';

export const isNotChosen = (hash: string) => hash.startsWith(NOT_CHOSEN);

/** The same password, marked. */
export const markNotChosen = (hash: string) => (isNotChosen(hash) ? hash : NOT_CHOSEN + hash);

/** For a new account: a password that nobody is given, until its owner chooses one. */
export const passwordNotChosen = async () => markNotChosen(await hashPassword(generateSecurePassword()));

/**
 * Verify a plain text password against a hash. One that is not chosen takes the same time as
 * the others: the login does not tell who has been invited.
 * @param hash - Stored password hash
 * @param password - Plain text password to verify
 * @returns True if password matches, false otherwise
 */
export async function verifyPassword(hash: string, password: string): Promise<boolean> {
	try {
		return await argon2.verify(isNotChosen(hash) ? hash.slice(NOT_CHOSEN.length) : hash, password);
	} catch (error) {
		return false;
	}
}

// Hash of a random password nobody knows, computed once on first use.
let dummyHash: Promise<string> | null = null;

/**
 * Spend the same time as a real password check when the email matches no
 * user, so login timing doesn't reveal which emails exist. Always false.
 */
export async function verifyPasswordForUnknownUser(password: string): Promise<false> {
	dummyHash ??= hashPassword(randomBytes(32).toString('hex'));
	await verifyPassword(await dummyHash, password);
	return false;
}

/**
 * Mock password verification for development/demo mode.
 * Returns the matched role or null if credentials don't match.
 */
export async function verifyPasswordMock(email: string, password: string): Promise<'admin' | 'staff' | null> {
	// As for the accounts of the database, capitals and spaces around do not matter.
	const is = (stored: string | undefined) => Boolean(stored) && normaliseEmail(stored) === normaliseEmail(email);
	if (is(env.MOCK_ADMIN_EMAIL) && password === env.MOCK_ADMIN_PASSWORD) {
		return 'admin';
	}
	if (is(env.MOCK_STAFF_EMAIL) && password === env.MOCK_STAFF_PASSWORD) {
		return 'staff';
	}
	return null;
}

/**
 * Get mock credential pairs for display on the login page.
 */
export function getMockCredentials(): { role: string; email: string }[] {
	const pairs: { role: string; email: string }[] = [];
	if (env.MOCK_ADMIN_EMAIL) pairs.push({ role: 'admin', email: env.MOCK_ADMIN_EMAIL });
	if (env.MOCK_STAFF_EMAIL) pairs.push({ role: 'staff', email: env.MOCK_STAFF_EMAIL });
	return pairs;
}
