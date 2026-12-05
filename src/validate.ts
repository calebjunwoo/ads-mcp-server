import type { Channel } from "./types.js";

const DAY_MS = 86_400_000;
export const MAX_DAYS = 366;

function parseDate(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const t = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(t)) return null;
  return new Date(t).toISOString().slice(0, 10) === value ? t : null;
}

export function assertDateRange(startDate: string, endDate: string): void {
  const start = parseDate(startDate);
  const end = parseDate(endDate);
  if (start === null || end === null) throw new Error("Dates must be real calendar dates in YYYY-MM-DD format.");
  if (start > end) throw new Error("start_date must be before or equal to end_date.");
  if ((end - start) / DAY_MS + 1 > MAX_DAYS) throw new Error(`The date range cannot be longer than ${MAX_DAYS} days.`);
}

export function* eachDate(startDate: string, endDate: string): Generator<string> {
  for (let t = Date.parse(`${startDate}T00:00:00Z`); t <= Date.parse(`${endDate}T00:00:00Z`); t += DAY_MS) {
    yield new Date(t).toISOString().slice(0, 10);
  }
}

/** Accepts 123-456-7890, "act_123", surrounding spaces. Returns digits only. */
export function normalizeAccountId(channel: Channel, raw: string): string {
  const cleaned = raw.trim().replace(/^act_/i, "").replace(/[-\s]/g, "");
  if (!/^\d{5,20}$/.test(cleaned)) {
    throw new Error(`Invalid ${channel} account id: expected digits only (5 to 20 of them).`);
  }
  return cleaned;
}
