import { db } from '#lib/server/db/index.ts';
import { or } from 'drizzle-orm';
import { listedEventsCondition, upcomingEventsCondition } from '#lib/server/services/event-access.ts';
import { PUBLIC_EVENT_COLUMNS } from '#lib/server/services/events.ts';
import { withoutPracticalInfo } from '#lib/utils/practical-info.ts';
import { withProjectCover } from '#lib/utils/event-photos.ts';
import { creditsByTalent, type TalentCredit } from '#lib/utils/talent-credits.ts';

/**
 * The projects each Talent is credited on, for « Talents » (issue 092). Only
 * the Events the public may see count: the Portfolio and the Public Events
 * to come. An Event that is not in the Portfolio is « to come ».
 */
export async function getTalentCredits(now = new Date()): Promise<Record<string, TalentCredit[]>> {
	const rows = await db.query.events.findMany({
		where: or(listedEventsCondition(), upcomingEventsCondition(now)),
		columns: PUBLIC_EVENT_COLUMNS,
		with: {
			coverMedia: true,
			media: true,
		},
	});

	return creditsByTalent(rows.map((row) => withProjectCover(withoutPracticalInfo(row))));
}
