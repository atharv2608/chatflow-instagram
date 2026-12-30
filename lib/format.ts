// The owner is in India, so days start and end there, wherever the server runs.
export const TIME_ZONE = "Asia/Kolkata";

const number = new Intl.NumberFormat("en-IN");
const dateTime = new Intl.DateTimeFormat("en-IN", { timeZone: TIME_ZONE, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const day = new Intl.DateTimeFormat("en-IN", { timeZone: TIME_ZONE, day: "numeric", month: "short" });
const time = new Intl.DateTimeFormat("en-IN", { timeZone: TIME_ZONE, hour: "numeric", minute: "2-digit" });

export const formatNumber = (n: number) => number.format(n);
export const formatDateTime = (d: Date) => dateTime.format(d);
export const formatTime = (d: Date) => time.format(d);
export const formatDay = (d: Date) => day.format(d);
/** "–" when there's nothing to divide by, because 0% would be misleading. */
export const formatRate = (part: number, whole: number) => (whole ? `${Math.round((100 * part) / whole)}%` : "–");
