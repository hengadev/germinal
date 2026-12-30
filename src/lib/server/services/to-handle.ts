/**
 * What the red number of « À traiter » counts: the same rows as the page shows, read by the same
 * two functions. Throws when one of them cannot be read: the number is then « ? », never too low.
 */
import { failedEmails } from './failed-emails';
import { moneyAlertCounts, type MoneyAlertCounts } from './money-alerts';

export interface ToHandleCounts extends MoneyAlertCounts {
	/** Of the total, the emails that did not leave. */
	emails: number;
}

export async function toHandleCounts(now = new Date()): Promise<ToHandleCounts> {
	const [money, emails] = await Promise.all([moneyAlertCounts(now), failedEmails({ now })]);
	return { ...money, total: money.total + emails.length, emails: emails.length };
}
