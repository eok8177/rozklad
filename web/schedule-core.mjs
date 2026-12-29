const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

export const DAYS = ['Неділя', 'Понеділок', 'Вівторок', 'Середа', 'Четвер', 'П’ятниця', 'Субота'];
export const SHORT_DAYS = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

// Use Kyiv civil time so the clock follows local daylight-saving transitions.
export function zonedNow(date = new Date(), timeZone = 'Europe/Kyiv') {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date).reduce((values, part) => {
    if (part.type !== 'literal') values[part.type] = part.value;
    return values;
  }, {});
  const localDate = `${parts.year}-${parts.month}-${parts.day}`;
  const hour = Number(parts.hour);
  const minute = Number(parts.minute);
  const second = Number(parts.second);
  return {
    date: localDate,
    day: new Date(dateStamp(localDate)).getUTCDay(),
    minutes: hour * 60 + minute,
    seconds: second,
    clock: `${parts.hour}:${parts.minute}:${parts.second}`,
  };
}

export function dateStamp(date) {
  return Date.parse(`${date}T00:00:00Z`);
}

export function addDays(date, count) {
  return new Date(dateStamp(date) + count * DAY_MS).toISOString().slice(0, 10);
}

export function mondayOf(date) {
  const day = new Date(dateStamp(date)).getUTCDay();
  return addDays(date, -((day + 6) % 7));
}

export function academicWeek(date, rotation) {
  const elapsed = Math.round((dateStamp(mondayOf(date)) - dateStamp(mondayOf(rotation.anchorDate))) / WEEK_MS);
  return ((elapsed + rotation.anchorWeek - 1) % 2 + 2) % 2 + 1;
}

export function timeMinutes(time) {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

export function currentPeriod(schedule, now) {
  return schedule.periods.find(period => now.minutes >= timeMinutes(period.start) && now.minutes < timeMinutes(period.end)) ?? null;
}

// Distinguish a day outside the published lesson ranges from a known free day.
export function scheduleCoversDate(schedule, date) {
  return schedule.lessons.some(lesson =>
    (!lesson.validFrom || date >= lesson.validFrom)
    && (!lesson.validUntil || date <= lesson.validUntil)
  );
}

export function lessonsForDate(schedule, date) {
  const day = new Date(dateStamp(date)).getUTCDay();
  const week = academicWeek(date, schedule.rotation);
  return schedule.lessons.filter(lesson =>
    lesson.day === day && lesson.weeks.includes(week)
    && (!lesson.validFrom || date >= lesson.validFrom)
    && (!lesson.validUntil || date <= lesson.validUntil)
  ).sort((a, b) => a.period - b.period);
}

export function locationForDate(lesson, date) {
  return lesson.locationByDate?.[date] ?? lesson.location;
}

export function currentLesson(schedule, now) {
  const period = currentPeriod(schedule, now);
  if (!period) return null;
  const lesson = lessonsForDate(schedule, now.date).find(item => item.period === period.number);
  return lesson ? { lesson, period, date: now.date } : null;
}

export function nextLesson(schedule, now) {
  for (let offset = 0; offset <= 14; offset++) {
    const date = addDays(now.date, offset);
    for (const lesson of lessonsForDate(schedule, date)) {
      const period = schedule.periods.find(item => item.number === lesson.period);
      if (offset > 0 || timeMinutes(period.start) > now.minutes) return { lesson, period, date };
    }
  }
  return null;
}

export function validateSchedule(data) {
  const fail = message => { throw new Error(`Invalid schedule: ${message}`); };
  const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(dateStamp(value)) && new Date(dateStamp(value)).toISOString().slice(0, 10) === value;
  if (!data || data.schemaVersion !== 1 || data.group !== '143(7)') fail('only group 143(7) is supported');
  if (data.timeZone !== 'Europe/Kyiv') fail('timeZone must be Europe/Kyiv');
  if (!data.rotation || !validDate(data.rotation.anchorDate) || ![1, 2].includes(data.rotation.anchorWeek) || data.rotation.weekStartsOn !== 1) fail('rotation');
  if (!validDate(data.updatedAt)) fail('updatedAt');
  if (!Array.isArray(data.periods) || !data.periods.length || !Array.isArray(data.lessons)) fail('collections');
  const ids = new Set();
  let previousEnd = -1;
  for (const period of data.periods) {
    if (!Number.isInteger(period.number) || period.number < 1 || ids.has(period.number)) fail('period number');
    for (const time of [period.start, period.end]) if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) fail('time');
    if (timeMinutes(period.start) < previousEnd || timeMinutes(period.start) >= timeMinutes(period.end)) fail('period order');
    ids.add(period.number);
    previousEnd = timeMinutes(period.end);
  }
  const occupied = new Set();
  const lessonIds = new Set();
  for (const lesson of data.lessons) {
    if (typeof lesson.id !== 'string' || !lesson.id || lessonIds.has(lesson.id)) fail('lesson id');
    lessonIds.add(lesson.id);
    if (!Number.isInteger(lesson.day) || lesson.day < 1 || lesson.day > 5 || !ids.has(lesson.period)) fail('lesson position');
    if (!Array.isArray(lesson.weeks) || !lesson.weeks.length || new Set(lesson.weeks).size !== lesson.weeks.length || lesson.weeks.some(week => ![1, 2].includes(week))) fail('weeks');
    if (!['lecture', 'practice', 'training'].includes(lesson.type)) fail('lesson type');
    if (typeof lesson.subject !== 'string' || !lesson.subject.trim() || typeof lesson.teacher !== 'string' || typeof lesson.location !== 'string') fail('lesson text');
    if (lesson.locationByDate !== undefined) {
      if (!lesson.locationByDate || typeof lesson.locationByDate !== 'object' || Array.isArray(lesson.locationByDate)) fail('date-specific locations');
      for (const [date, location] of Object.entries(lesson.locationByDate)) {
        if (!validDate(date) || typeof location !== 'string' || !location.trim()) fail('date-specific location');
      }
    }
    for (const date of [lesson.validFrom, lesson.validUntil]) if (date !== undefined && !validDate(date)) fail('lesson dates');
    if (lesson.validFrom && lesson.validUntil && lesson.validFrom > lesson.validUntil) fail('date interval');
    for (const week of lesson.weeks) {
      const key = `${week}-${lesson.day}-${lesson.period}`;
      if (occupied.has(key)) fail('duplicate lesson');
      occupied.add(key);
    }
  }
  // A single-group document is the complete input; no other-group collection is accepted.
  const allowedKeys = new Set(['schemaVersion', 'group', 'program', 'course', 'updatedAt', 'timeZone', 'rotation', 'periods', 'lessons']);
  if (Object.keys(data).some(key => !allowedKeys.has(key))) fail('unexpected data collection');
  return data;
}
