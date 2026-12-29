import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  zonedNow, mondayOf, academicWeek, currentPeriod, currentLesson,
  nextLesson, lessonsForDate, locationForDate, scheduleCoversDate, validateSchedule,
} from '../web/schedule-core.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const schedule = validateSchedule(JSON.parse(await readFile(`${root}web/schedule.json`, 'utf8')));
const checks = [];
function check(name, run) { run(); checks.push(name); }
const localNow = date => zonedNow(new Date(date));

check('Kyiv time follows summer and winter UTC offsets', () => {
  assert.deepEqual(localNow('2026-10-24T21:00:00Z'), {date:'2026-10-25',day:0,minutes:0,seconds:0,clock:'00:00:00'});
  assert.equal(localNow('2026-06-01T05:20:00Z').clock, '08:20:00');
  assert.equal(localNow('2026-12-01T06:20:00Z').clock, '08:20:00');
  assert.deepEqual(localNow('2026-10-25T00:59:59Z'), {date:'2026-10-25',day:0,minutes:239,seconds:59,clock:'03:59:59'});
  assert.deepEqual(localNow('2026-10-25T01:00:00Z'), {date:'2026-10-25',day:0,minutes:180,seconds:0,clock:'03:00:00'});
});
check('Anchor, partial first week and Monday boundary', () => {
  for (const date of ['2026-09-01', '2026-09-06', '2026-09-14', '2026-10-18']) assert.equal(academicWeek(date, schedule.rotation), 1, date);
  for (const date of ['2026-09-07', '2026-09-13', '2026-10-19']) assert.equal(academicWeek(date, schedule.rotation), 2, date);
  assert.equal(mondayOf('2026-09-01'), '2026-08-31');
  assert.equal(mondayOf('2026-10-18'), '2026-10-12');
  assert.equal(academicWeek(localNow('2026-10-18T20:59:59Z').date, schedule.rotation), 1);
  assert.equal(academicWeek(localNow('2026-10-18T21:00:00Z').date, schedule.rotation), 2);
});
check('Rotation continues across December and January', () => {
  assert.equal(academicWeek('2026-12-31', schedule.rotation), academicWeek('2027-01-01', schedule.rotation));
  assert.notEqual(academicWeek('2027-01-03', schedule.rotation), academicWeek('2027-01-04', schedule.rotation));
});
check('Autumn lesson validity ends inclusively on January 1', () => {
  assert.equal(schedule.lessons.length, 21);
  assert.ok(schedule.lessons.every(lesson => lesson.validUntil === '2027-01-01'));
  assert.equal(scheduleCoversDate(schedule, '2027-01-01'), true);
  assert.ok(lessonsForDate(schedule, '2027-01-01').length > 0);
  for (const date of ['2027-01-02', '2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25', '2027-01-31', '2027-02-01']) {
    assert.equal(scheduleCoversDate(schedule, date), false, date);
    assert.deepEqual(lessonsForDate(schedule, date), [], date);
    const now = localNow(`${date}T08:20:00+02:00`);
    assert.equal(currentLesson(schedule, now), null, date);
    assert.equal(nextLesson(schedule, now), null, date);
  }
  assert.equal(scheduleCoversDate(schedule, '2026-12-27'), true);
  assert.deepEqual(lessonsForDate(schedule, '2026-12-27'), []);
  assert.equal(nextLesson(schedule, localNow('2027-01-01T23:00:00+02:00')), null);
});
check('Every period includes its start, excludes its end', () => {
  for (const period of schedule.periods) {
    const at = time => localNow(`2026-10-19T${time}:00+03:00`);
    assert.equal(currentPeriod(schedule, at(period.start))?.number, period.number);
    assert.notEqual(currentPeriod(schedule, at(period.end))?.number, period.number);
  }
  assert.equal(currentPeriod(schedule, localNow('2026-10-19T09:45:00+03:00')), null);
});
check('Correct group lesson is selected for each alternating Monday', () => {
  assert.equal(currentLesson(schedule, localNow('2026-10-12T08:20:00+03:00')).lesson.id, 'd1-p1-w1');
  assert.equal(currentLesson(schedule, localNow('2026-10-19T08:20:00+03:00')).lesson.id, 'd1-p1-w2');
  assert.equal(currentLesson(schedule, localNow('2026-10-19T11:30:00+03:00')), null);
  assert.equal(currentLesson(schedule, localNow('2026-10-18T08:20:00+03:00')), null);
});
check('Next lesson respects weekends, breaks and next academic week', () => {
  const sunday = nextLesson(schedule, localNow('2026-10-18T09:18:00+03:00'));
  assert.equal(sunday.date, '2026-10-19');
  assert.equal(sunday.lesson.id, 'd1-p1-w2');
  const afterMonday = nextLesson(schedule, localNow('2026-10-19T11:10:00+03:00'));
  assert.equal(afterMonday.date, '2026-10-20');
  const breakTime = nextLesson(schedule, localNow('2026-10-19T09:40:00+03:00'));
  assert.equal(breakTime.period.number, 2);
  assert.equal(breakTime.date, '2026-10-19');
});
check('National resistance only begins from its source date', () => {
  assert.equal(lessonsForDate(schedule, '2026-09-18').filter(x => x.type === 'training').length, 0);
  assert.deepEqual(lessonsForDate(schedule, '2026-10-02').filter(x => x.type === 'training').map(x => x.period), [2]);
});
check('National resistance room matches each specified Friday', () => {
  const locations = new Map([
    ['2026-11-13', '25'],
    ['2026-11-27', '21'],
    ['2026-12-11', '35'],
    ['2026-12-25', '28'],
  ]);
  for (const [date, room] of locations) {
    const lesson = lessonsForDate(schedule, date).find(item => item.subject === 'Основи національного спротиву');
    assert.ok(lesson, `ОНС is scheduled on ${date}`);
    assert.equal(lesson.period, 2, date);
    assert.equal(locationForDate(lesson, date), room, date);
  }
  assert.equal(locationForDate({ location: 'військова кафедра', locationByDate: { '2026-11-13': '25' } }, '2026-11-20'), 'військова кафедра');
});
check('A full rotation has 15 / 15 scheduled pairs', () => {
  const totals = ['2026-10-12', '2026-10-19'].map(monday => {
    let total = 0;
    for (let i = 0; i < 5; i++) {
      const date = new Date(`${monday}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() + i);
      total += lessonsForDate(schedule, date.toISOString().slice(0, 10)).length;
    }
    return total;
  });
  assert.deepEqual(totals, [15, 15]);
});
check('Reject other groups, extra group collections and conflicting pairs', () => {
  assert.throws(() => validateSchedule({ ...schedule, group: '143(1)' }));
  assert.throws(() => validateSchedule({ ...schedule, groups: [] }));
  assert.throws(() => validateSchedule({ ...schedule, lessons: [...schedule.lessons, {...schedule.lessons[0], id:'duplicate'}] }));
});
check('Only selected-group web assets are deployed', () => {
  assert.equal(schedule.group, '143(7)');
  assert.equal(schedule.lessons.length, 21);
  assert.equal(schedule.periods.length, 7);
});
const files = await readdir(`${root}web`);
assert.equal(files.some(name => /\.(xlsx?|csv|tsv)$/i.test(name)), false, 'No source workbook may be deployed');
const data = await readFile(`${root}web/schedule.json`, 'utf8');
assert.equal(/143\([1-6]\)/.test(data), false, 'No other cohort group imported');
for (const file of ['index.html', 'styles.css', 'app.mjs', 'schedule-core.mjs', 'schedule.json', 'favicon.svg']) assert(files.includes(file), file);
assert(!files.includes('power-queue-4.json'), 'Power schedule must come from Telegram, not a static snapshot');
console.log(`PASS: ${checks.length} checks. Group ${schedule.group}; ${schedule.lessons.length} unique lesson records; no workbook or other cohort groups in deployment.`);
for (const name of checks) console.log(`  ✓ ${name}`);
