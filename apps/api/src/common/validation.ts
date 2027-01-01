import type { ArgumentMetadata, PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import { AppError, type FieldError } from './app-error.js';

// Field messages are shown to Korean users.
z.config(z.locales.ko());

// Value formats shared by several contexts (openapi.yaml, 값 형식).
// Email: stored and compared lowercase (R1), with surrounding spaces dropped.
export const emailField = z.string().trim().pipe(z.email().max(254)).transform((value) => value.toLowerCase());
// Slug: lowercase words joined by hyphens, at most 60 characters. Same check as slugCheck in the database.
export const slugField = z.string().max(60).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

// Validates a body, query or path value with a Zod schema and returns the parsed value.
// A failure becomes 400 VALIDATION_FAILED with one entry per field.
//   @Body(new ZodPipe(inventorySaveRequest)) body: z.output<typeof inventorySaveRequest>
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

// allocations[2].allocation for a body, showId for a path value. A whole-value failure names the location.
export function fieldPath(metadata: Pick<ArgumentMetadata, 'type' | 'data'>, path: readonly PropertyKey[]): string {
  let field = metadata.data ?? '';
  for (const key of path) {
    if (typeof key === 'number') field += `[${key}]`;
    else field += field ? `.${String(key)}` : String(key);
  }
  return field || metadata.type;
}
