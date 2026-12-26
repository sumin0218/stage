// What a log line may say about an error: class names, SQLSTATE and system codes and constraint names
// down the cause chain. Messages are left out, because a query error's message holds the SQL text and its
// parameters, which can include emails, codes and tokens. Only the fixed phrases of the driver's own
// connection and timeout errors are kept, since they carry no values and say what went wrong.
const driverPhrases = /timeout exceeded when trying to connect|Connection terminated unexpectedly|Connection terminated|Query read timeout/;

export function describeError(error: unknown): string {
  const parts: string[] = [];
  for (let current = error, depth = 0; current && depth < 5; depth++) {
    const { code, constraint } = current as { code?: unknown; constraint?: unknown };
    // The class name: DrizzleQueryError keeps the plain name "Error".
    let part = current instanceof Error ? current.constructor.name : typeof current;
    if (typeof code === 'string') part += ` ${code}`;
    if (typeof constraint === 'string') part += ` constraint=${constraint}`;
    const phrase = current instanceof Error ? driverPhrases.exec(current.message)?.[0] : undefined;
    if (phrase) part += ` "${phrase}"`;
    parts.push(part);
    current = (current as { cause?: unknown }).cause;
  }
  return parts.join(' <- ');
}
