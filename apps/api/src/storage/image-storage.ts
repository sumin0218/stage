import { Logger } from '@nestjs/common';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { AppError } from '../common/app-error.js';
import { describeError } from '../common/describe-error.js';
import type { PreparedImage } from './image.js';

// Where posters and photos live (docs/adr/0009-image-upload.md). The database keeps only the object
// key. StorageModule picks S3ImageStorage when S3_BUCKET is set and MissingImageStorage otherwise;
// database tests give an in-memory one.
export abstract class ImageStorage {
  abstract put(key: string, image: PreparedImage): Promise<void>;
  abstract delete(key: string): Promise<void>;
  // A signed GET address for a stored key, or null when there is no storage to sign for.
  protected abstract sign(key: string): Promise<string | null>;

  urlOf(key: string | null): Promise<string | null> {
    return key === null ? Promise.resolve(null) : this.sign(key);
  }
}

// The signing time is the start of the hour, so one key has one address for an hour and browsers
// cache it; the address works for two hours from then, so at least one hour after it is handed out.
const signingWindow = 60 * 60 * 1000;
export const signedUrlLifetimeSeconds = 2 * 60 * 60;

export interface S3Settings {
  bucket: string;
  region: string;
  endpoint?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
}

// Without a key pair the SDK finds credentials itself, such as an ECS task role. A local S3-compatible
// store takes the bucket in the path.
export function s3ClientOf({ region, endpoint, accessKeyId, secretAccessKey }: S3Settings): S3Client {
  return new S3Client({
    region,
    ...(endpoint ? { endpoint, forcePathStyle: true } : {}),
    ...(accessKeyId && secretAccessKey ? { credentials: { accessKeyId, secretAccessKey } } : {}),
  });
}

export class S3ImageStorage extends ImageStorage {
  private readonly logger = new Logger(ImageStorage.name);
  private readonly client: S3Client;

  constructor(private readonly settings: S3Settings) {
    super();
    this.client = s3ClientOf(settings);
  }

  // A store that cannot be reached is 503, like a database that cannot be reached. The log names the
  // error class and code only: the key holds account and show IDs.
  async put(key: string, image: PreparedImage): Promise<void> {
    try {
      await this.client.send(new PutObjectCommand({
        Bucket: this.settings.bucket,
        Key: key,
        Body: image.data,
        ContentType: image.contentType,
        CacheControl: `private, max-age=${signedUrlLifetimeSeconds}`,
      }));
    } catch (error) {
      this.logger.warn(`image upload failed (${describeError(error)})`);
      throw new AppError('SERVICE_UNAVAILABLE');
    }
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.settings.bucket, Key: key }));
  }

  // Signing runs in the process and calls no service. If it fails, for example because no credentials
  // were found, the response goes out without the image rather than failing.
  protected async sign(key: string): Promise<string | null> {
    try {
      const signingDate = new Date(Math.floor(Date.now() / signingWindow) * signingWindow);
      const command = new GetObjectCommand({ Bucket: this.settings.bucket, Key: key });
      return await getSignedUrl(this.client, command, { expiresIn: signedUrlLifetimeSeconds, signingDate });
    } catch (error) {
      this.logger.warn(`image address signing failed (${describeError(error)})`);
      return null;
    }
  }
}

// The server runs without image storage, as it runs without a database: nothing is stored, so there
// is nothing to sign, and an upload is refused.
export class MissingImageStorage extends ImageStorage {
  put(): Promise<void> {
    return Promise.reject(new AppError('SERVICE_UNAVAILABLE'));
  }

  delete(): Promise<void> {
    return Promise.resolve();
  }

  protected sign(): Promise<string | null> {
    return Promise.resolve(null);
  }
}
