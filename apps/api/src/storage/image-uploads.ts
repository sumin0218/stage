import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { describeError } from '../common/describe-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { ImageStorage } from './image-storage.js';
import type { PreparedImage } from './image.js';

export interface SavedImage<T> {
  result: T;
  // The key the row held before, whose object is deleted once the change commits.
  replacedKey: string | null;
}

// Puts a new image in place of an old one (R46, docs/adr/0009-image-upload.md). The object goes up
// under a new key before the transaction, so no row lock is held during the upload. save() then locks
// the row, checks again and writes the key. The old object is deleted after the commit; if the
// transaction fails, the new one is. A failed delete leaves an object no row points at, which is
// logged and left for a later cleanup.
@Injectable()
export class ImageUploads {
  private readonly logger = new Logger(ImageUploads.name);

  constructor(
    @Inject(ImageStorage) private readonly storage: ImageStorage,
    @Inject(TransactionService) private readonly transactions: TransactionService,
  ) {}

  // prefix names the target, such as shows/{showId}/poster. Call it outside any transaction.
  async store<T>(prefix: string, image: PreparedImage, save: (key: string) => Promise<SavedImage<T>>): Promise<T> {
    if (this.transactions.active) throw new Error('store() uploads before its own transaction; call it outside run()');
    const key = `${prefix}/${randomUUID()}.${image.extension}`;
    await this.storage.put(key, image);
    try {
      return await this.transactions.run(async () => {
        const { result, replacedKey } = await save(key);
        if (replacedKey) this.discardAfterCommit(replacedKey);
        return result;
      });
    } catch (error) {
      this.discard(key);
      throw error;
    }
  }

  // For a change that clears an image inside the caller's transaction.
  discardAfterCommit(key: string): void {
    this.transactions.afterCommit(() => this.discard(key));
  }

  private discard(key: string): void {
    this.storage.delete(key).catch((error: unknown) => {
      this.logger.warn(`image delete failed (${describeError(error)})`);
    });
  }
}
