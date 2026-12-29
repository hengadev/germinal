import { teamRoutes } from '#lib/server/team-routes.ts';

const { list, create, edit } = teamRoutes('staff');

export const GET = list;
export const POST = create;
export const PATCH = edit;
