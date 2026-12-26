/**
 * What the password form asks for. The page reads it before sending, the server
 * when it receives: the same reason, in the same words, on both sides.
 */
export const PASSWORD_MIN_LENGTH = 8;

export interface TypedPasswords {
	/** Asked only from someone signed in, who changes their password. */
	currentPassword?: string;
	newPassword: string;
	confirmPassword: string;
}

/** Why a password cannot be saved, under the field to correct. Empty when all is well. */
export type PasswordProblems = Partial<Record<keyof TypedPasswords, string>>;

export function passwordProblems({ currentPassword, newPassword, confirmPassword }: TypedPasswords): PasswordProblems {
	const problems: PasswordProblems = {};
	if (currentPassword === '') problems.currentPassword = 'Indiquez votre mot de passe actuel.';

	if (newPassword.length < PASSWORD_MIN_LENGTH) {
		problems.newPassword = `Trop court : au moins ${PASSWORD_MIN_LENGTH} caractères.`;
	} else if (confirmPassword === '') {
		problems.confirmPassword = 'Retapez le nouveau mot de passe.';
	} else if (newPassword !== confirmPassword) {
		problems.confirmPassword = 'Les deux mots de passe sont différents.';
	}
	return problems;
}
