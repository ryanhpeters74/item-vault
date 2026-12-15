import type { z } from 'zod';

export class NotFoundError extends Error {
  constructor(
    readonly entity: string,
    readonly id: number | string,
  ) {
    super(`${entity} ${String(id)} not found`);
    this.name = 'NotFoundError';
  }
}

/** Input rejected by a Zod schema before any SQL ran. */
export class InvalidInputError extends Error {
  constructor(
    readonly entity: string,
    readonly issues: z.core.$ZodIssue[],
  ) {
    super(
      `Invalid ${entity}: ` +
        issues.map((i) => `${i.path.map(String).join('.') || '(root)'}: ${i.message}`).join('; '),
    );
    this.name = 'InvalidInputError';
  }
}

/** A stored value no longer matches its schema. Raised rather than replaced with a default. */
export class CorruptDataError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'CorruptDataError';
  }
}

export function parseOrThrow<S extends z.ZodType>(entity: string, schema: S, value: unknown): z.infer<S> {
  const result = schema.safeParse(value);
  if (!result.success) throw new InvalidInputError(entity, result.error.issues);
  return result.data;
}
