// Wall-clock dates. A Date's UTC fields hold the LOCAL time of the office, so no
// function here depends on the time zone of the server or the visitor.

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export { DAYS, MONTHS };

export function wallNow(timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return new Date(Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute, +p.second));
}

export const isoDay = (d) => d.toISOString().slice(0, 10);
export const fromIso = (iso) => new Date(`${iso}T00:00:00Z`);
export function addDays(iso, n) {
  const d = fromIso(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return isoDay(d);
}
export const weekday = (iso) => fromIso(iso).getUTCDay();
export function sayDay(iso) {
  const d = fromIso(iso);
  return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}
export function sayTime(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
}
