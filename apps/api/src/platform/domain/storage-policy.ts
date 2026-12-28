import { KernelError } from './errors.js';

/** Bucket kinds from build.md section 9.5. */
export type StorageBucketKind = 'public' | 'media' | 'private' | 'exports';

export interface UploadPolicy {
  maxBytes: number;
  mimeTypes: readonly string[];
}

const MB = 1024 * 1024;

/** MIME allow-list and size limits for presigned uploads. */
export const uploadPolicies: Record<StorageBucketKind, UploadPolicy> = {
  public: {
    maxBytes: 5 * MB,
    // No image/svg+xml: SVG can carry scripts and the bucket is served to browsers.
    mimeTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
  },
  media: {
    maxBytes: 250 * MB,
    mimeTypes: [
      'audio/mpeg',
      'audio/wav',
      'audio/x-wav',
      'audio/mp4',
      'audio/aac',
      'audio/ogg',
      'audio/flac',
      'video/mp4',
      'video/webm',
      'video/quicktime',
    ],
  },
  private: {
    maxBytes: 25 * MB,
    mimeTypes: ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'],
  },
  exports: {
    maxBytes: 100 * MB,
    mimeTypes: [
      'text/csv',
      'application/pdf',
      'application/zip',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ],
  },
};

/** Throws KernelError 400/413 when an upload does not match the bucket policy. */
export function assertUploadAllowed(kind: StorageBucketKind, contentType: string, sizeBytes: number): void {
  const policy = uploadPolicies[kind];
  const normalized = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!policy.mimeTypes.includes(normalized)) {
    throw new KernelError('UPLOAD_TYPE_NOT_ALLOWED', `Content type "${contentType}" is not allowed in the ${kind} bucket`, 400, {
      allowed: policy.mimeTypes,
    });
  }
  if (!Number.isInteger(sizeBytes) || sizeBytes <= 0) {
    throw new KernelError('VALIDATION_ERROR', 'sizeBytes must be a positive integer', 400);
  }
  if (sizeBytes > policy.maxBytes) {
    throw new KernelError('UPLOAD_TOO_LARGE', `Upload is larger than the ${kind} bucket limit`, 413, {
      maxBytes: policy.maxBytes,
      sizeBytes,
    });
  }
}
