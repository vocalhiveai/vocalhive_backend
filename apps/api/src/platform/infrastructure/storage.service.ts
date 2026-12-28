import { randomUUID } from 'node:crypto';
import { Inject, Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListBucketsCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Logger } from 'pino';
import { ConfigService } from './config.service.js';
import { APP_LOGGER } from './logger.js';
import { KernelError } from '../domain/errors.js';
import { assertUploadAllowed, type StorageBucketKind } from '../domain/storage-policy.js';

export interface PresignedUpload {
  url: string;
  bucket: string;
  key: string;
  expiresInSeconds: number;
  requiredHeaders: { 'content-type': string; 'content-length': string };
}

/** S3-compatible storage adapter (MinIO locally, build.md section 9.5). */
@Injectable()
export class StorageService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly client: S3Client;
  private readonly bucketNames: Record<StorageBucketKind, string>;

  constructor(
    config: ConfigService,
    @Inject(APP_LOGGER) private readonly logger: Logger,
  ) {
    this.bucketNames = {
      public: config.get('S3_BUCKET_PUBLIC'),
      media: config.get('S3_BUCKET_MEDIA'),
      private: config.get('S3_BUCKET_PRIVATE'),
      exports: config.get('S3_BUCKET_EXPORTS'),
    };
    this.client = new S3Client({
      endpoint: config.get('S3_ENDPOINT'),
      region: config.get('S3_REGION'),
      forcePathStyle: config.get('S3_FORCE_PATH_STYLE'),
      credentials: {
        accessKeyId: config.get('S3_ACCESS_KEY'),
        secretAccessKey: config.get('S3_SECRET_KEY'),
      },
    });
  }

  async onApplicationBootstrap(): Promise<void> {
    try {
      const result = await this.ensureBuckets();
      if (result.created.length > 0) {
        this.logger.info({ created: result.created }, 'Created missing storage buckets');
      }
    } catch (error) {
      // Do not crash the API when MinIO is down; /health reports storage as down.
      this.logger.warn({ err: error instanceof Error ? error.message : String(error) }, 'Storage bucket check failed');
    }
  }

  onApplicationShutdown(): void {
    this.client.destroy();
  }

  bucket(kind: StorageBucketKind): string {
    return this.bucketNames[kind];
  }

  buckets(): Record<StorageBucketKind, string> {
    return { ...this.bucketNames };
  }

  /** Create the four application buckets when missing. Safe to run repeatedly. */
  async ensureBuckets(): Promise<{ created: string[]; existing: string[] }> {
    const created: string[] = [];
    const existing: string[] = [];
    for (const bucket of Object.values(this.bucketNames)) {
      if (await this.bucketExists(bucket)) {
        existing.push(bucket);
        continue;
      }
      try {
        await this.client.send(new CreateBucketCommand({ Bucket: bucket }));
        created.push(bucket);
      } catch (error) {
        // Another process may have created it between the check and the create call.
        if (await this.bucketExists(bucket)) existing.push(bucket);
        else throw error;
      }
    }
    return { created, existing };
  }

  async bucketExists(bucket: string): Promise<boolean> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: bucket }));
      return true;
    } catch (error) {
      const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
      if (status === 404 || (error as Error).name === 'NotFound') return false;
      throw error;
    }
  }

  /** Check that the S3 endpoint answers and that all four buckets exist. */
  async ping(): Promise<{ buckets: string[] }> {
    const listed = await this.client.send(new ListBucketsCommand({}));
    const present = new Set((listed.Buckets ?? []).map((bucket) => bucket.Name));
    const missing = Object.values(this.bucketNames).filter((name) => !present.has(name));
    if (missing.length > 0) {
      // MinIO may have been down at start-up. Create missing buckets now so storage recovers without a restart.
      const repaired = await this.ensureBuckets();
      if (repaired.created.length > 0) {
        this.logger.info({ created: repaired.created }, 'Created missing storage buckets during health check');
      }
    }
    return { buckets: Object.values(this.bucketNames) };
  }

  /** Presigned PUT URL. Type and size are checked against the bucket policy before signing. */
  async presignUpload(
    kind: StorageBucketKind,
    key: string,
    contentType: string,
    sizeBytes: number,
    expiresInSeconds = 300,
  ): Promise<PresignedUpload> {
    assertUploadAllowed(kind, contentType, sizeBytes);
    this.assertExpiry(expiresInSeconds);
    this.assertKey(key);
    const bucket = this.bucket(kind);
    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      ContentType: contentType,
      ContentLength: sizeBytes,
    });
    const url = await getSignedUrl(this.client, command, { expiresIn: expiresInSeconds });
    return {
      url,
      bucket,
      key,
      expiresInSeconds,
      requiredHeaders: { 'content-type': contentType, 'content-length': String(sizeBytes) },
    };
  }

  /** Short-lived presigned GET URL for downloads. */
  async presignDownload(kind: StorageBucketKind, key: string, expiresInSeconds = 300): Promise<string> {
    this.assertExpiry(expiresInSeconds);
    this.assertKey(key);
    const command = new GetObjectCommand({ Bucket: this.bucket(kind), Key: key });
    return getSignedUrl(this.client, command, { expiresIn: expiresInSeconds });
  }

  async putObject(kind: StorageBucketKind, key: string, body: Uint8Array | string, contentType: string): Promise<void> {
    this.assertKey(key);
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket(kind), Key: key, Body: body, ContentType: contentType }),
    );
  }

  async getObject(kind: StorageBucketKind, key: string): Promise<{ body: Uint8Array; contentType?: string }> {
    this.assertKey(key);
    const result = await this.client.send(new GetObjectCommand({ Bucket: this.bucket(kind), Key: key }));
    if (!result.Body) throw new Error(`Object ${key} has no body`);
    const bytes = await result.Body.transformToByteArray();
    return { body: bytes, contentType: result.ContentType };
  }

  async deleteObject(kind: StorageBucketKind, key: string): Promise<void> {
    this.assertKey(key);
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket(kind), Key: key }));
  }

  /** Write, read back and delete a small test object (setup wizard step 5, health checks). */
  async test(): Promise<{ bucket: string; key: string; bytes: number }> {
    const key = `_health/kernel-test-${randomUUID()}.txt`;
    const body = `vocalhive-storage-test:${new Date().toISOString()}`;
    await this.putObject('exports', key, body, 'text/plain');
    const read = await this.getObject('exports', key);
    await this.deleteObject('exports', key);
    const text = new TextDecoder().decode(read.body);
    if (text !== body) throw new Error('Storage read-back did not match the written object');
    return { bucket: this.bucket('exports'), key, bytes: read.body.byteLength };
  }

  private assertKey(key: string): void {
    if (!key || key.length > 1024 || key.startsWith('/') || key.includes('..') || key.includes('\\')) {
      throw new KernelError('VALIDATION_ERROR', 'Invalid storage object key', 400);
    }
  }

  private assertExpiry(expiresInSeconds: number): void {
    if (!Number.isInteger(expiresInSeconds) || expiresInSeconds < 60 || expiresInSeconds > 3600) {
      throw new KernelError('VALIDATION_ERROR', 'Signed URL expiry must be between 60 and 3600 seconds', 400);
    }
  }
}
