// iCalendar (.ics) for deadlines: export and the private feed URL.

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) => {
  const x = new Date(d);
  return `${x.getUTCFullYear()}${pad(x.getUTCMonth() + 1)}${pad(x.getUTCDate())}T${pad(x.getUTCHours())}${pad(x.getUTCMinutes())}${pad(x.getUTCSeconds())}Z`;
};
const esc = (s = '') => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
// Lines longer than 75 octets are folded (RFC 5545).
const fold = (line) => (line.length <= 74 ? line : line.match(/.{1,73}/g).join('\r\n '));

/** events: [{ id, title, start (deadline), url, description }] */
export function buildIcs(events, { name = 'CareerPilot deadlines', now = new Date() } = {}) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CareerPilot//Deadlines//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${esc(name)}`];
  for (const e of events) {
    if (!e.start) continue;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.id}@careerpilot`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART:${stamp(e.start)}`,
      `DTEND:${stamp(new Date(new Date(e.start).getTime() + 30 * 60000))}`,
      `SUMMARY:${esc(`Deadline: ${e.title}`)}`,
      e.url ? `URL:${esc(e.url)}` : null,
      e.description ? `DESCRIPTION:${esc(e.description)}` : null,
      'BEGIN:VALARM', 'TRIGGER:-P3D', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.title)} closes in 3 days`, 'END:VALARM',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.filter(Boolean).map(fold).join('\r\n') + '\r\n';
}

/** Google Calendar "add event" link for a single deadline. */
export function googleCalendarLink(e) {
  const s = stamp(e.start);
  const end = stamp(new Date(new Date(e.start).getTime() + 30 * 60000));
  const q = new URLSearchParams({ action: 'TEMPLATE', text: `Deadline: ${e.title}`, dates: `${s}/${end}`, details: e.url ?? '' });
  return `https://calendar.google.com/calendar/render?${q}`;
}
