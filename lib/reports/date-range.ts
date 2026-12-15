/**
 * Business date boundaries in Asia/Kolkata. Stored timestamps stay UTC;
 * every "today / this week / period" edge is an IST calendar boundary
 * converted back to a UTC Date for database comparisons.
 */

export type DatePreset =
  | "TODAY"
  | "YESTERDAY"
  | "LAST_7"
  | "LAST_30"
  | "THIS_MONTH"
  | "PREV_MONTH"
  | "CUSTOM";

export interface DateRange {
  from: Date;
  to: Date; // exclusive
  preset: DatePreset;
  label: string;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** IST calendar parts of a UTC instant. */
function istParts(date: Date): { y: number; m: number; d: number } {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  return {
    y: shifted.getUTCFullYear(),
    m: shifted.getUTCMonth(),
    d: shifted.getUTCDate(),
  };
}

/** UTC instant of IST midnight at the start of the given IST calendar day. */
export function istDayStartUtc(y: number, m: number, d: number): Date {
  return new Date(Date.UTC(y, m, d) - IST_OFFSET_MS);
}

export function istTodayStart(now: Date = new Date()): Date {
  const { y, m, d } = istParts(now);
  return istDayStartUtc(y, m, d);
}

export function istTomorrowStart(now: Date = new Date()): Date {
  return new Date(istTodayStart(now).getTime() + DAY_MS);
}

/** Start of the IST week (Monday) containing `now`. */
export function istWeekStart(now: Date = new Date()): Date {
  const { y, m, d } = istParts(now);
  const start = istDayStartUtc(y, m, d);
  const dayOfWeek = new Date(start.getTime() + IST_OFFSET_MS).getUTCDay(); // 0 Sun
  const sinceMonday = (dayOfWeek + 6) % 7;
  return new Date(start.getTime() - sinceMonday * DAY_MS);
}

export function istMonthStart(now: Date = new Date()): Date {
  const { y, m } = istParts(now);
  return istDayStartUtc(y, m, 1);
}

export function isValidPreset(value: string | null | undefined): value is DatePreset {
  return (
    value === "TODAY" ||
    value === "YESTERDAY" ||
    value === "LAST_7" ||
    value === "LAST_30" ||
    value === "THIS_MONTH" ||
    value === "PREV_MONTH" ||
    value === "CUSTOM"
  );
}

const LABELS: Record<DatePreset, string> = {
  TODAY: "Today",
  YESTERDAY: "Yesterday",
  LAST_7: "Last 7 days",
  LAST_30: "Last 30 days",
  THIS_MONTH: "This month",
  PREV_MONTH: "Previous month",
  CUSTOM: "Custom range",
};

/**
 * Resolve a preset (or a custom from/to pair of `yyyy-mm-dd` dates) to an
 * IST-bounded UTC range. Custom `to` date is inclusive: the range ends at
 * IST midnight after that date. Returns null for an invalid custom range.
 */
export function resolveDateRange(
  preset: DatePreset,
  customFrom?: string | null,
  customTo?: string | null,
  now: Date = new Date(),
): DateRange | null {
  const today = istTodayStart(now);
  switch (preset) {
    case "TODAY":
      return { from: today, to: new Date(today.getTime() + DAY_MS), preset, label: LABELS.TODAY };
    case "YESTERDAY":
      return {
        from: new Date(today.getTime() - DAY_MS),
        to: today,
        preset,
        label: LABELS.YESTERDAY,
      };
    case "LAST_7":
      return {
        from: new Date(today.getTime() - 6 * DAY_MS),
        to: new Date(today.getTime() + DAY_MS),
        preset,
        label: LABELS.LAST_7,
      };
    case "LAST_30":
      return {
        from: new Date(today.getTime() - 29 * DAY_MS),
        to: new Date(today.getTime() + DAY_MS),
        preset,
        label: LABELS.LAST_30,
      };
    case "THIS_MONTH": {
      const { y, m } = istParts(now);
      return {
        from: istDayStartUtc(y, m, 1),
        to: istDayStartUtc(y, m + 1, 1),
        preset,
        label: LABELS.THIS_MONTH,
      };
    }
    case "PREV_MONTH": {
      const { y, m } = istParts(now);
      return {
        from: istDayStartUtc(y, m - 1, 1),
        to: istDayStartUtc(y, m, 1),
        preset,
        label: LABELS.PREV_MONTH,
      };
    }
    case "CUSTOM": {
      const from = parseIstDate(customFrom);
      const toDay = parseIstDate(customTo);
      if (!from || !toDay) return null;
      const to = new Date(toDay.getTime() + DAY_MS);
      if (to.getTime() <= from.getTime()) return null;
      return { from, to, preset, label: LABELS.CUSTOM };
    }
  }
}

function parseIstDate(value: string | null | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split("-").map(Number);
  const date = istDayStartUtc(y, m - 1, d);
  const parts = istParts(date);
  if (parts.y !== y || parts.m !== m - 1 || parts.d !== d) return null;
  return date;
}

/** `yyyy-mm-dd` (IST) for a UTC instant — used to prefill date inputs. */
export function toIstDateInput(date: Date): string {
  const { y, m, d } = istParts(date);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${y}-${pad(m + 1)}-${pad(d)}`;
}

/**
 * Percentage with one decimal, or null when the denominator is not a
 * reliable number (0, negative, NaN). Callers show "—" for null.
 */
export function computeRate(numerator: number, denominator: number): number | null {
  if (
    !Number.isFinite(numerator) ||
    !Number.isFinite(denominator) ||
    denominator <= 0 ||
    numerator < 0 ||
    numerator > denominator
  ) {
    return null;
  }
  return Math.round((numerator / denominator) * 1000) / 10;
}
