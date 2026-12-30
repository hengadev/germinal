import { error } from '@sveltejs/kit';
import { getTalentById, updateTalent, deleteTalent } from '#lib/server/services/talents.ts';
import { updateTalentSchema } from '#lib/server/validators/talents.ts';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { viewerOf } from '#lib/utils/event-access.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals }) => {
  let talent;
  try {
    talent = await getTalentById(params.id);
  } catch {
    throw error(404, 'Ce talent n’existe plus. Rechargez la page.');
  }
  // Only the Admin reads an unpublished Talent; anyone else gets 404.
  if (!talent.published && viewerOf(locals.user).role !== 'admin') {
    throw error(404, 'Ce talent n’existe plus. Rechargez la page.');
  }
  return Response.json(talent);
};

export const PUT: RequestHandler = async (event) => {
  requireAdmin(event.locals);

  const data = await event.request.json();
  const parsed = updateTalentSchema.safeParse(data);

  if (!parsed.success) {
    return Response.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const talent = await updateTalent(event.params.id, parsed.data);
    return Response.json(talent);
  } catch {
    throw error(404, 'Ce talent n’existe plus. Rechargez la page.');
  }
};

export const DELETE: RequestHandler = async (event) => {
  requireAdmin(event.locals);

  try {
    await deleteTalent(event.params.id);
    return Response.json({ success: true });
  } catch {
    throw error(404, 'Ce talent n’existe plus. Rechargez la page.');
  }
};
