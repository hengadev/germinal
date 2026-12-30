import { tellEndedWaitlistEntries } from '../services/waitlist-ended';
import { jobLogger } from '../logger';

/** Hourly: the guests whose 7-day request ended without a place are told (issue 076). */
export async function tellEndedWaitlists() {
	const result = await tellEndedWaitlistEntries();
	if (result.told > 0) {
		jobLogger.info({ told: result.told }, '[Waitlist Job] Told guests their request has ended');
	}
	return result;
}
