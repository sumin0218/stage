// The constraint a query broke, read down the cause chain: Drizzle wraps the pg error in its own.
// A repository turns the constraints it knows into an AppError and rethrows anything else, which
// ProblemFilter answers as INTERNAL_ERROR without the SQL text.
export interface Violation {
  // SQLSTATE: 23505 unique_violation, 23503 foreign_key_violation.
  code: string;
  constraint: string;
}

export function violation(error: unknown): Violation | undefined {
  for (let current = error, depth = 0; current && depth < 5; depth++) {
    const { code, constraint } = current as { code?: unknown; constraint?: unknown };
    if (typeof code === 'string' && typeof constraint === 'string') return { code, constraint };
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

export const uniqueViolation = '23505';
export const foreignKeyViolation = '23503';
