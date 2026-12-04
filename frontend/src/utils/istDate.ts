const IST_TIMEZONE = 'Asia/Kolkata';
const MONTH_NAMES_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;
const WEEKDAY_NAMES_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function extractISTParts(now: Date): {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
} {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = Object.fromEntries(
    formatter.formatToParts(now).map((part) => [part.type, part.value])
  );

  return {
    year: parts.year ?? '2026',
    month: parts.month ?? '01',
    day: parts.day ?? '01',
    hour: parts.hour === '24' ? '00' : (parts.hour ?? '00'),
    minute: parts.minute ?? '00',
    second: parts.second ?? '00',
  };
}

export function getISTDate(now = new Date()): string {
  const p = extractISTParts(now);
  return `${p.year}-${p.month}-${p.day}`;
}

export function getISTTime(now = new Date()): string {
  const p = extractISTParts(now);
  return `${p.hour}:${p.minute}:${p.second}`;
}

export function getISTTimestamp(now = new Date()): string {
  return `${getISTDate(now)}T${getISTTime(now)}+05:30`;
}

export function getISTMonthKey(now = new Date()): string {
  const p = extractISTParts(now);
  return `${p.year}-${p.month}`;
}

export function getLast7ISTDates(now = new Date()): string[] {
  const todayIST = getISTDate(now);
  const [y, m, d] = todayIST.split('-').map(Number);
  const baseUtcMs = Date.UTC(y, m - 1, d);
  const dates: string[] = [];

  for (let offset = 6; offset >= 0; offset--) {
    const dt = new Date(baseUtcMs - offset * 86400000);
    dates.push(dt.toISOString().slice(0, 10));
  }

  return dates;
}

export function getDaysRemainingInISTMonth(monthKey: string, now = new Date()): number {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(monthKey.trim());
  if (!match) return 0;

  const year = Number(match[1]);
  const monthNum = Number(match[2]);
  const daysInMonth = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();

  const todayIST = getISTDate(now);
  const currentMonthIST = todayIST.slice(0, 7);

  if (monthKey === currentMonthIST) {
    const todayDay = parseInt(todayIST.slice(8, 10), 10);
    return Math.max(1, daysInMonth - todayDay + 1);
  }
  if (monthKey < currentMonthIST) {
    return 0;
  }
  return daysInMonth;
}

export function getDaysElapsedAndTotalInISTMonth(
  monthKey: string,
  now = new Date()
): { elapsedDays: number; totalDays: number; elapsedPct: number } {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(monthKey.trim());
  if (!match) {
    return { elapsedDays: 0, totalDays: 30, elapsedPct: 0 };
  }

  const year = Number(match[1]);
  const monthNum = Number(match[2]);
  const totalDays = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();

  const todayIST = getISTDate(now);
  const currentMonthIST = todayIST.slice(0, 7);

  let elapsedDays = 0;
  if (monthKey < currentMonthIST) {
    elapsedDays = totalDays;
  } else if (monthKey === currentMonthIST) {
    elapsedDays = Math.min(totalDays, Math.max(1, parseInt(todayIST.slice(8, 10), 10)));
  }

  const elapsedPct = totalDays > 0 ? Math.round((elapsedDays / totalDays) * 1000) / 10 : 0;
  return { elapsedDays, totalDays, elapsedPct };
}

export function shiftISTMonthKey(monthKey: string, deltaMonths: number): string {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(monthKey.trim());
  if (!match) return getISTMonthKey();
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const dt = new Date(Date.UTC(year, monthIdx + deltaMonths, 1));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function formatMonthYearLabel(monthKey: string): string {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(monthKey.trim());
  if (!match) return monthKey;
  const monthName = MONTH_NAMES_SHORT[Number(match[2]) - 1] ?? match[2];
  return `${monthName} ${match[1]}`;
}

export function formatISTTime12h(time24: string): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)/.exec(time24.trim());
  if (!match) return time24;
  const h24 = Number(match[1]);
  const min = match[2];
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${min} ${period}`;
}

export function formatISTShortDate(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return dateStr;
  const monthIdx = Number(match[2]) - 1;
  const day = match[3];
  const monthName = MONTH_NAMES_SHORT[monthIdx] ?? match[2];
  return `${day} ${monthName}`;
}

export function getISTWeekdayShort(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return '';
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return WEEKDAY_NAMES_SHORT[dt.getUTCDay()] ?? '';
}

export function shiftISTDate(dateStr: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return dateStr;
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Date(ms + deltaDays * 86400000).toISOString().slice(0, 10);
}

export function formatBunchHeading(dateStr: string, todayIST: string): string {
  const shortDate = formatISTShortDate(dateStr);
  if (dateStr === todayIST) {
    return `Today • ${shortDate}`;
  }
  const yesterdayIST = shiftISTDate(todayIST, -1);
  if (dateStr === yesterdayIST) {
    return `Yesterday • ${shortDate}`;
  }
  const weekday = getISTWeekdayShort(dateStr);
  return weekday ? `${weekday}, ${shortDate}` : shortDate;
}
