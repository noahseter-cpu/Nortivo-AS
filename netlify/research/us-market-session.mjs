// NYSE core equity sessions, including published holiday closures and early closes.
// Refresh this table as new years are published: https://www.nyse.com/trade/hours-calendars
const calendar = {
  2026: {
    holidays: ['01-01', '01-19', '02-16', '04-03', '05-25', '06-19', '07-03', '09-07', '11-26', '12-25'],
    earlyCloses: ['11-27', '12-24'],
  },
  2027: {
    holidays: ['01-01', '01-18', '02-15', '03-26', '05-31', '06-18', '07-05', '09-06', '11-25', '12-24'],
    earlyCloses: ['11-26'],
  },
  2028: {
    holidays: ['01-17', '02-21', '04-14', '05-29', '06-19', '07-04', '09-04', '11-23', '12-25'],
    earlyCloses: ['07-03', '11-24'],
  },
};
const dayMs = 86_400_000;
const hourMs = 3_600_000;
const easternDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
});
const easternHour = new Intl.DateTimeFormat('en', {
  timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23',
});

function sessionOn(day) {
  const date = new Date(day);
  const weekday = date.getUTCDay();
  const year = calendar[date.getUTCFullYear()];
  const monthDay = date.toISOString().slice(5, 10);
  if (!year || weekday === 0 || weekday === 6 || year.holidays.includes(monthDay)) return null;

  // At 12:00 UTC the day's New York offset also applies to the open and close.
  const offset = 12 - Number(easternHour.format(day + 12 * hourMs));
  const closeHour = year.earlyCloses.includes(monthDay) ? 13 : 16;
  return { starts: day + (9.5 + offset) * hourMs, ends: day + (closeHour + offset) * hourMs };
}

export function usMarketSession(now = Date.now()) {
  const time = new Date(now).getTime();
  const closed = { open: false, nextOpen: null, closesAt: null };
  if (!Number.isFinite(time)) return closed;

  const easternDay = new Date(`${easternDate.format(time)}T00:00:00Z`);
  if (!calendar[easternDay.getUTCFullYear()]) return closed;

  const day = easternDay.getTime();
  const today = sessionOn(day);
  if (today && time < today.starts) return { ...closed, nextOpen: new Date(today.starts).toISOString() };

  const open = Boolean(today && time < today.ends);
  let nextOpen = null;
  for (let future = day + dayMs; calendar[new Date(future).getUTCFullYear()]; future += dayMs) {
    const next = sessionOn(future);
    if (!next) continue;
    nextOpen = new Date(next.starts).toISOString();
    break;
  }
  return { open, nextOpen, closesAt: open ? new Date(today.ends).toISOString() : null };
}
