import { CreateBucketCommand, HeadBucketCommand } from '@aws-sdk/client-s3';
import { s3ClientOf } from '../src/storage/image-storage.js';
import { s3SettingsFromConfig } from '../src/storage/storage.module.js';

// Makes the image bucket in the local S3-compatible store (docs/operations/README.md, 이미지 저장소).
// The bucket stays private: no policy is set, so objects are read only through signed addresses.
// In AWS the bucket comes from the infrastructure code, not from here.
async function init() {
  const settings = s3SettingsFromConfig();
  if (!settings) throw new Error('S3_BUCKET is not set');
  const client = s3ClientOf(settings);
  try {
    try {
      await client.send(new HeadBucketCommand({ Bucket: settings.bucket }));
      console.log('Image bucket exists');
      return;
    } catch (error) {
      if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode !== 404) throw error;
    }
    await client.send(new CreateBucketCommand({ Bucket: settings.bucket }));
    console.log('Image bucket created');
  } finally {
    client.destroy();
  }
}

init().catch((error: unknown) => {
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : 'Image bucket setup failed');
  process.exitCode = 1;
});
