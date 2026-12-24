// The interface is in English, so its dates are too, whatever language the browser uses.
const LOCALE = "en-GB";
const time = new Intl.DateTimeFormat(LOCALE, { hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short" });
const dayAndYear = new Intl.DateTimeFormat(LOCALE, {
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** Only what is needed to place it: the time today, the day this year, otherwise the full date. */
export function formatStart(startedAt: Date, now = new Date()): string {
  if (startedAt.toDateString() === now.toDateString()) return time.format(startedAt);
  if (startedAt.getFullYear() === now.getFullYear()) return day.format(startedAt);
  return dayAndYear.format(startedAt);
}

export function formatDateAndTime(date: Date): string {
  return `${dayAndYear.format(date)}, ${time.format(date)}`;
}
