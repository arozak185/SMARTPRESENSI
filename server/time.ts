const JAKARTA_TZ = 'Asia/Jakarta';

export function getJakartaNowParts(): {
  date: string;
  time: string;
  iso: string;
  dayOfWeek: number;
  readableDate: string;
} {
  const now = new Date();
  const dateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: JAKARTA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const timeFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: JAKARTA_TZ,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const weekdayFmt = new Intl.DateTimeFormat('en-US', {
    timeZone: JAKARTA_TZ,
    weekday: 'short',
  });
  const readableFmt = new Intl.DateTimeFormat('id-ID', {
    timeZone: JAKARTA_TZ,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const date = dateFmt.format(now);
  const time = timeFmt.format(now);
  const weekdayShort = weekdayFmt.format(now);
  const weekdayMap: Record<string, number> = {
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
    Sun: 7,
  };

  return {
    date,
    time,
    iso: `${date}T${time}+07:00`,
    dayOfWeek: weekdayMap[weekdayShort] ?? 1,
    readableDate: readableFmt.format(now),
  };
}

export function getDayOfWeekFromDateString(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const jsDay = dt.getUTCDay(); // 0=Sun..6=Sat
  return jsDay === 0 ? 7 : jsDay;
}

export function addDaysToDateString(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function listDateStringsBetween(startDate: string, endDate: string): string[] {
  const results: string[] = [];
  if (!startDate || !endDate || startDate > endDate) return results;
  let current = startDate;
  let guard = 0;
  while (current <= endDate && guard < 400) {
    results.push(current);
    current = addDaysToDateString(current, 1);
    guard += 1;
  }
  return results;
}

export function timeStringToMinutes(timeStr: string): number {
  const parts = timeStr.split(':').map((n) => parseInt(n, 10));
  const h = parts[0] || 0;
  const m = parts[1] || 0;
  return h * 60 + m;
}
