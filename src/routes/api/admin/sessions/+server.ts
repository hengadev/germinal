import { logger } from '#lib/server/logger.ts';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { createEventSession, getAllSessionsByEventId } from '#lib/server/services/event-sessions.ts';
import { createEventSessionSchema } from '#lib/server/validators/event-sessions.ts';
import { isAppError } from '#lib/server/errors.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	requireAdmin(event.locals);

	const eventId = event.url.searchParams.get('eventId');

	if (!eventId) {
		return Response.json({ error: 'Indiquez l’événement dont vous voulez voir les séances.' }, { status: 400 });
	}

	try {
		const sessions = await getAllSessionsByEventId(eventId);
		return Response.json({ sessions });
	} catch (error) {
		logger.error({ err: error }, 'Failed to fetch sessions');
		return Response.json({ error: isAppError(error) ? error.message : 'L’opération n’a pas abouti. Réessayez.' }, { status: 500 });
	}
};

export const POST: RequestHandler = async (event) => {
	requireAdmin(event.locals);

	const data = await event.request.json();
	const validated = createEventSessionSchema.safeParse(data);

	if (!validated.success) {
		return Response.json({ error: validated.error.flatten() }, { status: 400 });
	}

	try {
		const session = await createEventSession(validated.data);
		return Response.json(session, { status: 201 });
	} catch (error) {
		logger.error({ err: error }, 'Failed to create session');
		return Response.json({ error: isAppError(error) ? error.message : 'L’opération n’a pas abouti. Réessayez.' }, { status: 500 });
	}
};
