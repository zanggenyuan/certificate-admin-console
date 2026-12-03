import type { FastifyReply } from 'fastify';

/** 400 with a stable error code (thrown from validation helpers, caught by the error handler). */
export class ValidationError extends Error {
  readonly details: Record<string, string>;
  constructor(message: string, details: Record<string, string> = {}) {
    super(message);
    this.details = details;
  }
}

/** 404 with a body identical for "does not exist" and "belongs to another tenant" (non-revealing). */
export function notFound(reply: FastifyReply, message: string): FastifyReply {
  return reply.code(404).send({ error: 'not_found', message });
}

export function parsePositiveInt(raw: unknown, field: string, { min = 1, max = Number.MAX_SAFE_INTEGER }: { min?: number; max?: number } = {}): number | null {
  if (raw === undefined || raw === '') return null;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ValidationError(`${field} must be an integer between ${min} and ${max}`, { field });
  }
  return value;
}
