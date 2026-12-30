import { error } from '@sveltejs/kit';
import { logger } from '#lib/server/logger.ts';
import { uploadStreamToS3, deleteFromS3 } from '#lib/server/services/s3.ts';
import { createMedia, getMediaByKey } from '#lib/server/services/media.ts';
import { randomUUID } from 'node:crypto';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { env } from '#lib/server/env.ts';
import { mediaLimits } from '#lib/server/media-limits.ts';
import { formatRefusal, HEAD_BYTES, kindOfType, refusalOf, typeOfContent, type MediaKind } from '#lib/utils/media-files.ts';
import { isUuid } from '#lib/utils/uuid.ts';
import type { RequestHandler } from './$types';

// Sendings under way, by file: a second one of the same waits for the first.
const underWay = new Map<string, Promise<unknown>>();

function once<T>(key: string, send: () => Promise<T>): Promise<T> {
  const first = underWay.get(key) as Promise<T> | undefined;
  if (first) return first;
  const sending = send().finally(() => underWay.delete(key));
  underWay.set(key, sending);
  return sending;
}

export const POST: RequestHandler = async (event) => {
  requireAdmin(event.locals);

  logger.info('Upload request received');

  const formData = await event.request.formData();

  // Support both 'files' (legacy) and 'file' (single file upload)
  const files = formData.getAll('files') as File[];
  const file = formData.get('file') as File | null;
  const filesToUpload = file && !files.length ? [file] : files;

  logger.info({ fileCount: filesToUpload.length }, 'Files to upload');

  if (!filesToUpload.length) {
    return error(400, 'Aucun fichier reçu. Ajoutez un fichier et réessayez.');
  }

  const entityType = formData.get('entityType') as 'event' | 'talent' | 'site' | null;
  const entityId = formData.get('entityId') as string | null;
  const uploadId = String(formData.get('uploadId') ?? '');

  // An Event's media is a Visual (the default) or an Event Photo (issue
  // 045); Talent media have no role.
  const rawRole = formData.get('role');
  // The home page's photo and video are kept by Paramètres once they have arrived: until
  // then they belong to nothing, like any other file.
  const roles = entityType === 'site' ? ['hero_image', 'hero_video'] : ['visual', 'event_photo'];
  if (entityType === 'site' ? !roles.includes(String(rawRole)) : rawRole !== null && !roles.includes(String(rawRole))) {
    return error(400, 'Le rôle du fichier n’est pas valide.');
  }
  const role = entityType === 'event' ? ((rawRole ?? 'visual') as 'visual' | 'event_photo') : null;

  logger.info({ entityType, entityId, role }, 'Upload entity info');

  if (!entityType) {
    return error(400, 'Indiquez à quoi le fichier est rattaché.');
  }

  const uploadedMedia = [];

  // Upload files using streaming (no memory issues with large files)
  for (const file of filesToUpload) {
    logger.info({ name: file.name, size: file.size, type: file.type }, 'Processing file');

    if (file.size === 0 || typeof file.size !== 'number') {
      logger.warn({ name: file.name }, 'Skipping empty/invalid file');
      continue; // Skip empty or invalid files
    }

    // The content says what the file is: its name and the browser may both be wrong.
    const type = typeOfContent(new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer()));
    const kinds: MediaKind[] =
      entityType === 'event' ? ['photo', 'video'] : rawRole === 'hero_video' ? ['video'] : ['photo'];
    const allowedTypes = [...env.ALLOWED_IMAGE_TYPES, ...env.ALLOWED_VIDEO_TYPES];
    const refusal = refusalOf(
      { size: file.size, type: type && allowedTypes.includes(type) ? type : null },
      kinds,
      mediaLimits()
    );
    if (refusal || !type) {
      logger.warn({ size: file.size, declared: file.type, type }, 'File refused');
      return error(400, refusal ?? formatRefusal(kinds));
    }

    try {
      const folder = entityType === 'site' ? 'site' : entityType === 'event' ? 'events' : 'talents';
      // The page names each sending: sent again, it gives the same file and the same record.
      const name = isUuid(uploadId) && filesToUpload.length === 1 ? uploadId : randomUUID();
      const key = `${folder}/${name}${getExtensionFromMimeType(type)}`;

      uploadedMedia.push(await once(key, async () => {
        const existing = await getMediaByKey(key);
        if (existing) return existing;

        logger.info({ key, bucket: env.S3_BUCKET_NAME, region: env.AWS_REGION }, 'Starting S3 upload');

        const uploadResult = await uploadStreamToS3(key, file.stream(), type, file.size);

        logger.info({ url: uploadResult.url }, 'S3 upload complete');

        // If entityId is provided, link immediately. Otherwise leave unlinked (will be linked when form is submitted)
        const mediaRecord = await createMedia({
          type: kindOfType(type) === 'photo' ? 'image' : 'video',
          url: uploadResult.url,
          s3Key: uploadResult.key,
          mimeType: type,
          size: file.size,
          eventId: entityType === 'event' ? (entityId ?? null) : null,
          talentId: entityType === 'talent' ? (entityId ?? null) : null,
          isCover: false,
          role,
        });

        logger.info({ mediaId: mediaRecord.id }, 'Media record created');
        return mediaRecord;
      }));

    } catch (err) {
      logger.error({ err, name: file.name, bucket: env.S3_BUCKET_NAME, region: env.AWS_REGION }, 'File upload error');
      return error(500, 'L’envoi a échoué sur le serveur. Réessayez.');
    }
  }

  return Response.json({
    success: true,
    media: uploadedMedia.map(({ id, url, s3Key, mimeType, size, type }) => ({ id, url, s3Key, mimeType, size, type })),
  }, { status: 201 });
};

function getExtensionFromMimeType(mimeType: string): string {
  const map: Record<string, string> = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'video/mp4': '.mp4',
    'video/webm': '.webm',
    'video/quicktime': '.mov',
  };

  return map[mimeType] || '';
}

