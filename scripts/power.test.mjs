import test from 'node:test';
import assert from 'node:assert/strict';
import { ChannelError, extractPosts, parseSchedulePost, parseOfficialSchedulePage, selectSchedule, selectScheduleDays, readChannel, createApp, kyivDate } from '../worker/index.js';

const supply = '00:00 - 02:00\n04:30 - 08:00\n11:30 - 14:00\n17:00 - 19:00\nз 22:00';
const post = (id, date = '04.11.2026', windows = supply, mode = 'заживлення') => ({
  id,
  text: `⚡️ Орієнтовний графік ${mode} для груп споживачів • ${date}\n💡 Група 3\n00:00 - 24:00\n💡 Група 4\n${windows}\n💡 Група 5\n00:00 - 24:00`,
  sourceUrl: `https://t.me/oe_cv_ua/${id}`,
  publishedAt: '2026-11-03T19:52:00Z',
});
const noRestrictionsPost = (id, date = '22.11.2026') => ({
  id,
  text: `✨ На ${date}\nЕлектропостачання без обмежень\nдля всіх груп споживачів!\n☝ Дізнатись номер своєї групи можна за пошуком`,
  sourceUrl: `https://t.me/oe_cv_ua/${id}`,
  publishedAt: '2026-11-21T21:15:00Z',
});
const html = posts => posts.map(item => `<div class="tgme_widget_message" data-post="oe_cv_ua/${item.id}"><div class="tgme_widget_message_text js-message_text" dir="auto">${item.text.replaceAll('\n', '<br/>')}</div><a class="tgme_widget_message_date"><time datetime="${item.publishedAt}">21:52</time></a></div>`).join('');
const now = new Date('2026-11-04T07:20:00Z');
const officialUrl = 'https://oblenergo.cv.ua/shutdowns/';
function officialPage(date = '16.11.2026', hour = 18, states = ['з','з','з','з','в','в','в','в','мз','з','з','з']) {
  const boundaries = Array.from({ length: states.length + 1 }, (_, index) => {
    const minutes = hour * 60 + index * 30;
    return String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
  });
  const row = states.map(state => {
    const tag = state === 'з' ? 'u' : state === 'в' ? 'o' : 's';
    return '<' + tag + '>' + state + '</' + tag + '>';
  }).join('');
  return '<input value="' + date + '" id="v_date"><div id="gsv_t">' +
    boundaries.map(time => '<span>' + time + '</span>').join('') + '</div><div id="inf4">' + row + '</div>';
}

test('Telegram HTML extracts dates, exact source links and queue 4 supply windows', () => {
  const posts = extractPosts(html([post(50)]));
  const data = selectSchedule(posts, '2026-11-04');
  assert.equal(data.sourceUrl, 'https://t.me/oe_cv_ua/50');
  assert.equal(data.publishedAt, '2026-11-03T19:52:00Z');
  assert.deepEqual(data.outages, [
    { start: '02:00', end: '04:30' }, { start: '08:00', end: '11:30' },
    { start: '14:00', end: '17:00' }, { start: '19:00', end: '22:00' },
  ]);
});

test('Newest revision for today wins over yesterday and tomorrow', () => {
  const posts = [post(1, '03.11.2026'), post(2), post(3, '04.11.2026', '00:00–15:00\nз 17:30'), post(4, '05.11.2026')];
  const data = selectSchedule(posts, '2026-11-04');
  assert.equal(data.sourceUrl, 'https://t.me/oe_cv_ua/3');
  assert.deepEqual(data.outages, [{ start: '15:00', end: '17:30' }]);
});

test('Tomorrow is displayed by default while today keeps its own newest revision', async () => {
  const tomorrowSupply = '00:00–01:00\n03:30–07:00\n09:30–12:00\n15:30–18:00\nз 21:30';
  const posts = [post(1, '03.11.2026'), post(2), post(3, '05.11.2026', tomorrowSupply), post(4, '04.11.2026', '00:00–15:00\nз 17:30')];
  const data = await readChannel(async () => new Response(html(posts)), now);
  assert.equal(data.date, '2026-11-05');
  assert.deepEqual(data.outages, [
    { start: '01:00', end: '03:30' }, { start: '07:00', end: '09:30' },
    { start: '12:00', end: '15:30' }, { start: '18:00', end: '21:30' },
  ]);
  assert.deepEqual(data.schedules.map(day => day.date), ['2026-11-04', '2026-11-05']);
  assert.equal(data.schedules[0].sourceUrl, 'https://t.me/oe_cv_ua/4');
  assert.deepEqual(data.schedules[0].outages, [{ start: '15:00', end: '17:30' }]);
});

test('The next date works across month and year boundaries', () => {
  const data = selectScheduleDays([post(1, '31.12.2026'), post(2, '01.01.2027')], '2026-12-31');
  assert.equal(data.date, '2027-01-01');
  assert.deepEqual(data.schedules.map(day => day.date), ['2026-12-31', '2027-01-01']);
  const nextDay = selectScheduleDays([post(1), post(2, '05.11.2026')], '2026-11-05');
  assert.deepEqual(nextDay.schedules.map(day => day.date), ['2026-11-05']);
});

test('An unsupported newer schedule never silently falls back to an older revision', () => {
  assert.throws(() => selectSchedule([post(2), post(3, '04.11.2026', 'Дивись зображення')], '2026-11-04'), error => error instanceof ChannelError && error.code === 'unsupported_format' && error.sourceUrl.endsWith('/3'));
  assert.equal(parseSchedulePost(post(5, '04.11.2026', '25:00–26:00')).supported, false);
});

test('New no-restrictions announcement overrides an older outage schedule for that date', async () => {
  const earlier = post(4109, '22.11.2026', '00:00–02:00\n04:30–08:00\n11:30–14:00\n17:00–19:00\nз 22:00');
  const notice = noRestrictionsPost(4110);
  const parsedNotice = parseSchedulePost(notice);
  assert.equal(parsedNotice.supported, true);
  assert.deepEqual(parsedNotice.data.outages, []);
  const schedule = selectSchedule([earlier, notice], '2026-11-22');
  assert.deepEqual(schedule.outages, []);
  assert.equal(schedule.sourceUrl, notice.sourceUrl);

  const data = await readChannel(async () => new Response(html([notice, earlier])), new Date('2026-11-22T10:24:00Z'));
  assert.deepEqual(data.outages, []);
  assert.equal(data.sourceUrl, notice.sourceUrl);
  assert.deepEqual(data.schedules.map(day => day.date), ['2026-11-22']);
});

test('Official shutdowns grid maps queue 4 states to outages and possible supply', () => {
  const data = parseOfficialSchedulePage(officialPage(), new Date('2026-11-16T16:00:00Z'));
  assert.equal(data.date, '2026-11-16');
  assert.equal(data.sourceUrl, officialUrl);
  assert.deepEqual(data.outages, [{ start: '20:00', end: '22:00' }]);
  assert.deepEqual(data.possibleSupply, [{ start: '22:00', end: '22:30' }]);
});

test('New Telegram headline falls back to the official queue 4 page', async () => {
  const fresh = new Date('2026-11-16T16:00:00Z');
  const textOnly = '<div class="tgme_widget_message" data-post="oe_cv_ua/70"><div class="tgme_widget_message_text js-message_text">⚡ Орієнтовний графік заживлення на 16.11.2026</div><time datetime="2026-11-16T12:49:00Z"></time></div>';
  const calls = [];
  const fetcher = async url => {
    calls.push(url);
    return url === officialUrl ? new Response(officialPage()) : new Response(textOnly);
  };
  const data = await readChannel(fetcher, fresh);
  assert.deepEqual(calls, ['https://t.me/s/oe_cv_ua', officialUrl]);
  assert.equal(data.sourceUrl, officialUrl);
  assert.deepEqual(data.schedules.map(day => day.date), ['2026-11-16']);
  assert.deepEqual(data.outages, [{ start: '20:00', end: '22:00' }]);
});

test('Supply intervals and outage intervals have different meanings, including midnight', () => {
  assert.deepEqual(parseSchedulePost(post(1, '04.11.2026', '02:00—04:30', 'відключення')).data.outages, [{ start: '02:00', end: '04:30' }]);
  assert.deepEqual(parseSchedulePost(post(1, '04.11.2026', '00:00–24:00')).data.outages, []);
  assert.deepEqual(parseSchedulePost(post(1, '04.11.2026', '23:00–01:00')).data.outages, [{ start: '01:00', end: '23:00' }]);
});

test('Each request re-reads edited channel content without a static backup', async () => {
  let calls = 0;
  const fetcher = async (url, options) => {
    assert.equal(url, 'https://t.me/s/oe_cv_ua');
    assert.equal(options.cache, 'no-store');
    return new Response(html([post(50, '04.11.2026', calls++ ? '00:00–15:00\nз 17:30' : supply)]));
  };
  assert.equal((await readChannel(fetcher, now)).outages.length, 4);
  assert.deepEqual((await readChannel(fetcher, now)).outages, [{ start: '15:00', end: '17:30' }]);
  assert.equal(calls, 2);
  await assert.rejects(readChannel(async () => new Response('Unavailable', { status: 503 }), now), { code: 'upstream_unavailable' });
});

test('API serves same-origin JSON and preserves existing static assets', async () => {
  const app = createApp({ '/index.html': { type: 'text/html', body: '<h1>Schedule</h1>' } }, async () => new Response(html([post(50)])));
  const response = await app.fetch(new Request('https://example.com/api/power-queue-4'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store, max-age=0');
  assert.equal((await response.json()).queue, 4);
  assert.equal(await (await app.fetch(new Request('https://example.com/'))).text(), '<h1>Schedule</h1>');
  assert.equal((await app.fetch(new Request('https://example.com/other'))).status, 404);
  assert.equal((await app.fetch(new Request('https://example.com/api/power-queue-4', { method: 'POST' }))).status, 405);
});

test('Kyiv calendar date accounts for both seasonal offsets', () => {
  assert.equal(kyivDate(new Date('2026-11-03T22:30:00Z')), '2026-11-04');
  assert.equal(kyivDate(new Date('2026-06-03T21:30:00Z')), '2026-06-04');
});
