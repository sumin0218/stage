import { Global, Module } from '@nestjs/common';
import { readConfig } from '../config.js';
import { ImageStorage, MissingImageStorage, S3ImageStorage, type S3Settings } from './image-storage.js';
import { ImageUploads } from './image-uploads.js';

// Undefined when S3_BUCKET is not set: uploads are then 503 and image addresses null.
export function s3SettingsFromConfig(): S3Settings | undefined {
  const { S3_BUCKET, S3_REGION, S3_ENDPOINT, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = readConfig();
  if (!S3_BUCKET) return undefined;
  return {
    bucket: S3_BUCKET,
    region: S3_REGION,
    endpoint: S3_ENDPOINT,
    accessKeyId: S3_ACCESS_KEY_ID,
    secretAccessKey: S3_SECRET_ACCESS_KEY,
  };
}

export function imageStorageFromConfig(): ImageStorage {
  const settings = s3SettingsFromConfig();
  return settings ? new S3ImageStorage(settings) : new MissingImageStorage();
}

// Image storage and the upload steps, shared by every context like the database
// (docs/architecture/contexts.md, NestJS 모듈 구조 초안). Database tests build the app with their own
// global module that provides ImageStorage in memory.
@Global()
@Module({
  providers: [{ provide: ImageStorage, useFactory: imageStorageFromConfig }, ImageUploads],
  exports: [ImageStorage, ImageUploads],
})
export class StorageModule {}
