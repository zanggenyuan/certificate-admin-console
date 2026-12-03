/** Current time as ISO-8601 UTC with milliseconds, e.g. 2026-01-10T13:30:00.000Z */
export function nowIso(): string {
  return new Date().toISOString();
}
