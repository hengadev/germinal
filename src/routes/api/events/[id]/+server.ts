import { error } from '@sveltejs/kit';
import { getEventById, updateEvent, deleteEvent, EventHasReservationsError, SpotlightRequiresPublicError } from '#lib/server/services/events.ts';
import { updateEventSchema } from '#lib/server/validators/events.ts';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { toAccessEvent } from '#lib/server/services/event-access.ts';
import { eventAccess, viewerOf } from '#lib/utils/event-access.ts';
import { withoutPracticalInfo } from '#lib/utils/practical-info.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals }) => {
  let event;
  try {
    event = await getEventById(params.id);
  } catch {
    throw error(404, 'Cet événement n’existe plus. Rechargez la page.');
  }
  // The Admin reads any Event's data; anyone else only an Event Event
  // access lets them see (issue 030) — and without its Practical Info,
  // which is for Ticket holders only (issue 040).
  const viewer = viewerOf(locals.user);
  if (viewer.role !== 'admin' && !eventAccess(toAccessEvent(event), viewer).visible) {
    throw error(404, 'Cet événement n’existe plus. Rechargez la page.');
  }
  return Response.json(viewer.role === 'admin' ? event : withoutPracticalInfo(event));
};

export const PUT: RequestHandler = async (event) => {
  requireAdmin(event.locals);

  const data = await event.request.json();
  const parsed = updateEventSchema.safeParse(data);

  if (!parsed.success) {
    return Response.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  // Publishing is never refused (ADR 0008, which supersedes ADR 0001): an
  // Event without a Seating is announced but not bookable.

  try {
    const updatedEvent = await updateEvent(event.params.id, parsed.data, { actorId: event.locals.user!.id });
    return Response.json(updatedEvent);
  } catch (updateError) {
    if (updateError instanceof SpotlightRequiresPublicError) {
      return Response.json({ error: updateError.message }, { status: 400 });
    }
    throw error(404, 'Cet événement n’existe plus. Rechargez la page.');
  }
};

export const DELETE: RequestHandler = async (event) => {
  requireAdmin(event.locals);

  try {
    if (!(await deleteEvent(event.params.id))) throw error(404, 'Cet événement n’existe plus. Rechargez la page.');
    return Response.json({ success: true });
  } catch (deleteError) {
    if (deleteError instanceof EventHasReservationsError) {
      return Response.json({ error: deleteError.message }, { status: 409 });
    }
    throw error(404, 'Cet événement n’existe plus. Rechargez la page.');
  }
};
