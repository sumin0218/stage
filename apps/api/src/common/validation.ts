import type { ArgumentMetadata, PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import { AppError, type FieldError } from './app-error.js';

// Field messages are shown to Korean users.
z.config(z.locales.ko());

// Validates a body, query or path value with a Zod schema and returns the parsed value.
// A failure becomes 400 VALIDATION_FAILED with one entry per field.
//   @Body(new ZodPipe(cueSheetSaveRequest)) body: z.output<typeof cueSheetSaveRequest>
//   @Param('showId', new ZodPipe(z.uuid())) showId: string
export class ZodPipe<T extends z.ZodType> implements PipeTransform<unknown, z.output<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown, metadata: ArgumentMetadata): z.output<T> {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    throw new AppError('VALIDATION_FAILED', { errors: fieldErrors(result.error, metadata) });
  }
}

export function fieldErrors(error: z.ZodError, metadata: Pick<ArgumentMetadata, 'type' | 'data'>): FieldError[] {
  return error.issues.map((issue) => ({ field: fieldPath(metadata, issue.path), message: issue.message }));
}

// segments[2].title for a body, showId for a path value. A whole-value failure names the location.
export function fieldPath(metadata: Pick<ArgumentMetadata, 'type' | 'data'>, path: readonly PropertyKey[]): string {
  let field = metadata.data ?? '';
  for (const key of path) {
    if (typeof key === 'number') field += `[${key}]`;
    else field += field ? `.${String(key)}` : String(key);
  }
  return field || metadata.type;
}
