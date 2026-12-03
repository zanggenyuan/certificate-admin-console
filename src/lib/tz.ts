/**
 * Tenant-local calendar rendering of a UTC instant.
 *
 * Uses the ICU time-zone database through Intl.DateTimeFormat with IANA zone ids
 * (e.g. Australia/Sydney), so DST transitions are handled correctly.
 */
export interface TenantLocalParts {
  /** YYYY-MM-DD in the tenant timezone */
  date: string;
  /** HH:mm in the tenant timezone */
  time: string;
  /** "YYYY-MM-DD HH:mm" in the tenant timezone */
  dateTime: string;
  /** ISO-8601 UTC offset at that instant, e.g. +11:00 */
  offset: string;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = formatterCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZoneName: 'longOffset',
    });
    formatterCache.set(timeZone, fmt);
  }
  return fmt;
}

/** Throws if `timeZone` is not a valid IANA zone id. */
export function assertValidTimeZone(timeZone: string): void {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone });
  } catch {
    throw new Error(`Unknown IANA time zone: ${timeZone}`);
  }
}

function normalizeOffset(longOffset: string): string {
  // "GMT+11:00" -> "+11:00", "GMT" -> "+00:00", "GMT-08:00" -> "-08:00"
  const match = /GMT([+-]\d{2}):?(\d{2})?/.exec(longOffset);
  if (!match) return '+00:00';
  return `${match[1]}:${match[2] ?? '00'}`;
}

export function toTenantLocal(utc: Date | string, timeZone: string): TenantLocalParts {
  const instant = typeof utc === 'string' ? new Date(utc) : utc;
  if (Number.isNaN(instant.getTime())) throw new Error(`Invalid date: ${String(utc)}`);
  const parts = formatter(timeZone).formatToParts(instant);
  const get = (type: Intl.DateTimeFormatPartTypes): string => parts.find((p) => p.type === type)?.value ?? '';
  const year = get('year');
  const month = get('month');
  const day = get('day');
  const hour = get('hour');
  const minute = get('minute');
  const date = `${year}-${month}-${day}`;
  const time = `${hour}:${minute}`;
  return { date, time, dateTime: `${date} ${time}`, offset: normalizeOffset(get('timeZoneName')) };
}
