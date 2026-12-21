import type { media } from '#lib/server/db/schema.ts';
import type { InferSelectModel } from 'drizzle-orm';

export type Media = InferSelectModel<typeof media>;
export type CreateMediaInput = Omit<Media, 'id' | 'createdAt' | 'altEn' | 'altFr' | 'role' | 'siteRole'> &
	Partial<Pick<Media, 'altEn' | 'altFr' | 'role' | 'siteRole'>>;
/** What an Event's media is for (issue 045): Visual or Event Photo. */
export type MediaRole = NonNullable<Media['role']>;
