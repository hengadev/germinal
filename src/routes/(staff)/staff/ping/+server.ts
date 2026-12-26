/** Whether the Staff app answers: there is nothing to read (see lib/staff/offline/pages.ts). */
export const GET = () => new Response(null, { status: 204 });
