// Day-level availability. Every day means the same fixed time: evenings,
// after 7:00pm Pacific. Days are plain "YYYY-MM-DD" strings.

export const EVENT_TIMEZONE = "America/Los_Angeles";
export const FIXED_TIME_LABEL = "after 7:00 PM";
export const RANGE_START = "2026-12-18";
export const RANGE_END = "2027-01-03";
export const DISABLED_DATES = ["2026-12-25", "2026-12-31", "2027-01-01"] as const;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function parseDate(d: string): Date {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day));
}

function fmtDate(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

export function isDateString(d: unknown): d is string {
  if (typeof d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const dt = parseDate(d);
  return !Number.isNaN(dt.getTime()) && fmtDate(dt) === d;
}

/** Every date in the range, inclusive, including disabled ones. */
export function listDates(): string[] {
  const out: string[] = [];
  const end = parseDate(RANGE_END).getTime();
  for (let t = parseDate(RANGE_START).getTime(); t <= end; t += 86_400_000) out.push(fmtDate(new Date(t)));
  return out;
}

export function isDisabledDate(date: string): boolean {
  return (DISABLED_DATES as readonly string[]).includes(date);
}

/** A day can be picked if it's in range and not a holiday. */
export function isSelectableDay(date: unknown): date is string {
  return isDateString(date) && date >= RANGE_START && date <= RANGE_END && !isDisabledDate(date);
}

export function selectableDays(): string[] {
  return listDates().filter((d) => !isDisabledDate(d));
}

export function weekdayIndex(date: string): number {
  return parseDate(date).getUTCDay();
}

export function dateLabel(date: string): { weekday: string; month: string; day: number } {
  const dt = parseDate(date);
  return { weekday: WEEKDAYS[dt.getUTCDay()], month: MONTHS[dt.getUTCMonth()], day: dt.getUTCDate() };
}

/** "Sat Dec 19" */
export function shortDateLabel(date: string): string {
  const l = dateLabel(date);
  return `${l.weekday} ${l.month} ${l.day}`;
}

export function longDateLabel(date: string): string {
  const dt = parseDate(date);
  const wd = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][dt.getUTCDay()];
  const month = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ][dt.getUTCMonth()];
  return `${wd}, ${month} ${dt.getUTCDate()}, ${dt.getUTCFullYear()}`;
}

/**
 * The range laid out as calendar weeks (Monday first). Cells outside the
 * range are null so the grid lines up under the weekday headers.
 */
export function calendarWeeks(): (string | null)[][] {
  const dates = listDates();
  const weeks: (string | null)[][] = [];
  let week: (string | null)[] = Array((weekdayIndex(dates[0]) + 6) % 7).fill(null);
  for (const d of dates) {
    week.push(d);
    if (week.length === 7) {
      weeks.push(week);
      week = [];
    }
  }
  if (week.length) weeks.push([...week, ...Array(7 - week.length).fill(null)]);
  return weeks;
}

export type DayCount = { date: string; count: number; ids: string[] };

/** Count per selectable day, computed from stored rows. `people` is the filter. */
export function aggregate(
  rows: { participantId: string; date: string }[],
  people: { id: string }[],
): Map<string, DayCount> {
  const include = new Set(people.map((p) => p.id));
  const out = new Map<string, DayCount>();
  for (const d of selectableDays()) out.set(d, { date: d, count: 0, ids: [] });
  for (const r of rows) {
    if (!include.has(r.participantId)) continue;
    const s = out.get(r.date);
    if (!s) continue;
    s.count += 1;
    s.ids.push(r.participantId);
  }
  return out;
}

export function bestDays(agg: Map<string, DayCount>, limit = 5): DayCount[] {
  return [...agg.values()]
    .filter((s) => s.count > 0)
    .sort((a, b) => b.count - a.count || (a.date < b.date ? -1 : 1))
    .slice(0, limit);
}
