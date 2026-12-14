import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';
import timezone from 'dayjs/plugin/timezone.js';
import customParseFormat from 'dayjs/plugin/customParseFormat.js';
import env from '../config/env.js';

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(customParseFormat);

export function parseDeviceTimestamp(input, tz = env.TIMEZONE) {
  if (!input) return null;

  let parsed = null;
  if (input instanceof Date) {
    parsed = dayjs(input);
  } else if (typeof input === 'number') {
    parsed = dayjs(input);
  } else if (typeof input === 'string') {
    const trimmed = input.trim();
    // If string already includes timezone offset or Z, respect it directly
    if (/Z$|[+-]\d{2}:?\d{2}$/.test(trimmed)) {
      parsed = dayjs(trimmed);
    } else {
      // Interpret naive device local time in configured TIMEZONE
      parsed = dayjs.tz(trimmed, tz);
    }
  }

  if (!parsed || !parsed.isValid()) {
    return null;
  }

  const zoned = parsed.tz(tz);
  return {
    punchTimestamp: parsed.toDate(),
    punchTimestampISO: parsed.toISOString(),
    punchDate: zoned.format('YYYY-MM-DD'),
    punchTime: zoned.format('HH:mm:ss'),
    displayTime: zoned.format('hh:mm A'),
  };
}

export function getTodayDateString(tz = env.TIMEZONE) {
  return dayjs().tz(tz).format('YYYY-MM-DD');
}

export function formatTimeInZone(date, tz = env.TIMEZONE) {
  return dayjs(date).tz(tz).format('hh:mm A');
}

export { dayjs };
