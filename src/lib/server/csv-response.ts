/**
 * A file sent as it is read. The first piece is read before anything is sent, so that a
 * failure there is an error page; one later cuts the answer short, which the browser
 * reports as a failed download rather than a file that looks complete.
 */
import { logger } from '#lib/server/logger.ts';

export async function csvResponse(
	chunks: AsyncGenerator<string>,
	name: string,
	headers: Record<string, string> = {}
): Promise<Response> {
	const encoder = new TextEncoder();
	const first = await chunks.next();
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			if (!first.done) controller.enqueue(encoder.encode(first.value));
		},
		async pull(controller) {
			try {
				const { done, value } = await chunks.next();
				if (done) controller.close();
				else controller.enqueue(encoder.encode(value));
			} catch (error) {
				logger.error({ err: error, file: name }, 'Export cut short');
				controller.error(error);
			}
		},
		async cancel() {
			await chunks.return(undefined);
		}
	});
	return new Response(body, {
		headers: {
			'Content-Type': 'text/csv; charset=utf-8',
			'Content-Disposition': `attachment; filename="${name}-${Date.now()}.csv"`,
			...headers
		}
	});
}
