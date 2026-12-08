const DAYS_LONG = ['vasárnap', 'hétfő', 'kedd', 'szerda', 'csütörtök', 'péntek', 'szombat'];
const MONTHS_SHORT = ['jan.', 'febr.', 'márc.', 'ápr.', 'máj.', 'jún.', 'júl.', 'aug.', 'szept.', 'okt.', 'nov.', 'dec.'];
const MONTHS_LONG = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december'];

/** Monday-first short day names, as on a Hungarian calendar. */
export const WEEKDAYS_SHORT = ['H', 'K', 'Sze', 'Cs', 'P', 'Szo', 'V'];

/** "péntek, dec. 4." */
export function formatLongDay(date: Date): string {
  return `${DAYS_LONG[date.getDay()]}, ${MONTHS_SHORT[date.getMonth()]} ${date.getDate()}.`;
}

/** "December 5., péntek": title of a day's automatic note. */
export function formatDayTitle(date: Date): string {
  const month = MONTHS_LONG[date.getMonth()];
  return `${month[0].toUpperCase()}${month.slice(1)} ${date.getDate()}., ${DAYS_LONG[date.getDay()]}`;
}

/** "ma", "holnap", "tegnap", "kedd" (this week) or "dec. 12." */
export function formatRelativeDay(key: string, today = new Date()): string {
  const date = parseDayKey(key);
  const diff = Math.round((date.getTime() - startOfDay(today).getTime()) / 86_400_000);
  if (diff === 0) return 'ma';
  if (diff === 1) return 'holnap';
  if (diff === -1) return 'tegnap';
  if (diff > 1 && diff < 7) return DAYS_LONG[date.getDay()];
  return `${MONTHS_SHORT[date.getMonth()]} ${date.getDate()}.`;
}

/** The seven dates of the Monday-first week containing `date`. */
export function weekOf(date: Date): Date[] {
  const mondayOffset = (date.getDay() + 6) % 7;
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - mondayOffset);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

export function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** Local calendar day as YYYY-MM-DD (not UTC, so late evenings stay on the right day). */
export function dayKey(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d}`;
}

export function parseDayKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}
