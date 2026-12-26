const CHANNEL = 'oe_cv_ua';
const CHANNEL_URL = `https://t.me/s/${CHANNEL}`;
const OFFICIAL_URL = 'https://oblenergo.cv.ua/shutdowns/';
const TIME_ZONE = 'Europe/Kyiv';

export class ChannelError extends Error {
  constructor(code, sourceUrl = CHANNEL_URL) {
    super(code);
    this.code = code;
    this.sourceUrl = sourceUrl;
  }
}

function plainText(html) {
  return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>|<\/(?:div|p|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(x[\da-f]+|\d+);/gi, (_, code) => {
      const point = code[0].toLowerCase() === 'x' ? parseInt(code.slice(1), 16) : Number(code);
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : '';
    })
    .replace(/&(?:nbsp|amp|lt|gt|quot|apos);/g, entity => ({ '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" })[entity])
    .replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\u00a0/g, ' ').trim();
}

function openingTagById(html, id) {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`<([a-z][\\w:-]*)\\b(?=[^>]*\\bid\\s*=\\s*(?:"${escaped}"|'${escaped}'|${escaped}(?=\\s|>|/)))[^>]*>`, 'i');
  return pattern.exec(html);
}

function elementContentById(html, id) {
  const opening = openingTagById(html, id);
  if (!opening) return null;
  const tag = opening[1];
  const scanner = new RegExp(`<\\/?${tag}\\b[^>]*>`, 'gi');
  scanner.lastIndex = opening.index + opening[0].length;
  let depth = 1, match;
  while ((match = scanner.exec(html))) {
    if (/^<\//.test(match[0])) depth--;
    else if (!/\/\s*>$/.test(match[0])) depth++;
    if (depth === 0) return html.slice(opening.index + opening[0].length, match.index);
  }
  return null;
}

function dateFromPage(html, fallbackDate) {
  const input = openingTagById(html, 'v_date');
  const value = input?.[0].match(/\bvalue\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
  const raw = value && (value[1] ?? value[2] ?? value[3]);
  const match = raw?.match(/^(\d{1,2})\.(\d{1,2})\.(20\d{2})$/);
  if (!match) return fallbackDate;
  const date = `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : null;
}

export function extractPosts(html) {
  const markers = [...html.matchAll(/\bdata-post=["']oe_cv_ua\/(\d+)["']/g)];
  return markers.map((marker, index) => {
    const block = html.slice(marker.index, markers[index + 1]?.index ?? html.length);
    const message = block.match(/<div\b[^>]*class=["'][^"']*tgme_widget_message_text[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    const publishedAt = block.match(/<time\b[^>]*datetime=["']([^"']+)["']/i)?.[1];
    return {
      id: Number(marker[1]),
      text: plainText(message?.[1] ?? ''),
      publishedAt: publishedAt && Number.isFinite(Date.parse(publishedAt)) ? publishedAt : null,
      sourceUrl: `https://t.me/${CHANNEL}/${marker[1]}`,
    };
  });
}

function minutes(hours, minute) {
  const h = Number(hours), m = Number(minute);
  if (h < 0 || h > 24 || m < 0 || m > 59 || h === 24 && m !== 0) throw new Error('Invalid clock time');
  return h * 60 + m;
}
const clock = value => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;

function mergeRanges(ranges) {
  const merged = [];
  for (const [start, end] of ranges.sort((a, b) => a[0] - b[0])) {
    if (start < 0 || end > 1440 || start >= end) throw new Error('Invalid interval');
    const previous = merged.at(-1);
    if (previous && start <= previous[1]) previous[1] = Math.max(previous[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

export function parseSchedulePost(post) {
  const text = post.text;
  const noRestrictions = /електропостачанн[яе]\s+без\s+обмежень[\s\S]{0,120}(?:для\s+)?(?:всіх|усіх)\s+(?:груп(?:\s+споживачів)?|споживачів)/iu.test(text);
  if (!noRestrictions && !/графік|заживлен|відключен/iu.test(text)) return null;
  const dateMatch = text.match(/\b(\d{1,2})\.(\d{1,2})\.(20\d{2})\b/);
  if (!dateMatch) return null;
  const date = `${dateMatch[3]}-${dateMatch[2].padStart(2, '0')}-${dateMatch[1].padStart(2, '0')}`;
  if (!Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) return null;
  const result = { date, id: post.id, sourceUrl: post.sourceUrl, supported: false };
  if (noRestrictions) return { ...result, supported: true, data: {
    queue: 4, date, timeZone: TIME_ZONE, outages: [],
    publishedAt: post.publishedAt, sourceUrl: post.sourceUrl,
  } };
  const groups = [...text.matchAll(/(?:група|черга)\s*(?:№\s*)?(\d+(?:[.,]\d+)?)/giu)];
  const groupIndex = groups.findIndex(group => group[1] === '4');
  if (groupIndex < 0) return result;
  const group = groups[groupIndex];
  const groupText = text.slice(group.index + group[0].length, groups[groupIndex + 1]?.index ?? text.length).split(/☝|❗|Дізнатись|Передати|У години/iu)[0];
  const heading = text.slice(0, groups[0].index);
  const supply = /заживлен|подач[іа]\s+(?:світла|електроенергії)/iu.test(heading);
  const outages = /графік(?:и)?\s+(?:погодинних\s+)?(?:відключен|знеструмлен)/iu.test(heading);
  if (!supply && !outages || /скасован|не\s+застосов|не\s+діятим/iu.test(heading)) return result;
  try {
    const ranges = [];
    const pairs = [...groupText.matchAll(/(\d{1,2})[:.](\d{2})\s*[-–—−]\s*(\d{1,2})[:.](\d{2})/gu)];
    const openEnds = [...groupText.matchAll(/(?:^|\s)з\s+(\d{1,2})[:.](\d{2})/giu)];
    if ([...groupText.matchAll(/\d{1,2}[:.]\d{2}/gu)].length !== pairs.length * 2 + openEnds.length) return result;
    for (const pair of pairs) {
      const start = minutes(pair[1], pair[2]), end = minutes(pair[3], pair[4]);
      if (start >= 1440 || start === end) return result;
      if (start < end) ranges.push([start, end]);
      else { ranges.push([start, 1440]); if (end > 0) ranges.push([0, end]); }
    }
    for (const open of openEnds) ranges.push([minutes(open[1], open[2]), 1440]);
    if (!ranges.length && /цілодобово|00:00\s*[-–—]\s*24:00/iu.test(groupText)) ranges.push([0, 1440]);
    if (!ranges.length) return result;
    const merged = mergeRanges(ranges);
    const off = [];
    if (supply) {
      let cursor = 0;
      for (const [start, end] of merged) { if (cursor < start) off.push([cursor, start]); cursor = end; }
      if (cursor < 1440) off.push([cursor, 1440]);
    } else off.push(...merged);
    return { ...result, supported: true, data: {
      queue: 4, date, timeZone: TIME_ZONE,
      outages: off.map(([start, end]) => ({ start: clock(start), end: clock(end) })),
      publishedAt: post.publishedAt, sourceUrl: post.sourceUrl,
    } };
  } catch { return result; }
}

function kyivMinutes(now) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const part = name => Number(parts.find(item => item.type === name).value);
  return part('hour') * 60 + part('minute');
}

function intervalBoundaries(axisText, count, now) {
  const values = [...axisText.matchAll(/(?:^|\D)(\d{1,2})\s*:\s*(\d{2})(?!\d)/g)]
    .map(([, hours, minute]) => minutes(hours, minute));
  if (values.length === count + 1) {
    const normalized = [];
    for (const value of values) {
      let next = value;
      if (next === 0 && normalized.at(-1) === 1410) next = 1440;
      if (next <= (normalized.at(-1) ?? -1)) throw new Error('Non-monotonic time axis');
      normalized.push(next);
    }
    return normalized;
  }
  if (values.length) throw new Error('Unmatched time axis');
  const start = count === 12 ? Math.floor(kyivMinutes(now) / 360) * 360 : count === 48 ? 0 : -1;
  if (start < 0) throw new Error('Unknown time axis');
  return Array.from({ length: count + 1 }, (_, index) => start + index * 30);
}

export function parseOfficialSchedulePage(html, now = new Date()) {
  const date = dateFromPage(html, kyivDate(now));
  const row = elementContentById(html, 'inf4');
  if (!date || !row) return null;
  const states = [...row.matchAll(/<(?:u|o|s|span)\b[^>]*>([\s\S]*?)<\/(?:u|o|s|span)>/gi)]
    .map(match => plainText(match[1]).toLowerCase().replace(/\s+/g, ''));
  if (!states.length || states.some(state => !['з', 'в', 'мз'].includes(state))) return null;
  const axis = elementContentById(html, 'gsv_t');
  let boundaries;
  try { boundaries = intervalBoundaries(axis ? plainText(axis) : '', states.length, now); }
  catch { return null; }
  const outages = [], possibleSupply = [];
  for (let index = 0; index < states.length; index++) {
    const target = states[index] === 'в' ? outages : states[index] === 'мз' ? possibleSupply : null;
    if (target) target.push([boundaries[index], boundaries[index + 1]]);
  }
  const encode = ranges => mergeRanges(ranges).map(([start, end]) => ({ start: clock(start), end: clock(end) }));
  return {
    queue: 4, date, timeZone: TIME_ZONE,
    outages: encode(outages), possibleSupply: encode(possibleSupply),
    publishedAt: null, sourceUrl: OFFICIAL_URL,
  };
}

export function kyivDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const part = name => parts.find(item => item.type === name).value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function selectSchedule(posts, date) {
  const candidates = posts.map(parseSchedulePost).filter(Boolean);
  if (!candidates.length) throw new ChannelError('no_schedule');
  const dates = [...new Set(candidates.map(item => item.date))].sort();
  const chosenDate = dates.includes(date) ? date : dates.filter(item => item < date).at(-1) ?? dates[0];
  const latest = candidates.filter(item => item.date === chosenDate).sort((a, b) => b.id - a.id)[0];
  if (!latest.supported) throw new ChannelError('unsupported_format', latest.sourceUrl);
  return latest.data;
}

export function selectScheduleDays(posts, date) {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const tomorrow = next.toISOString().slice(0, 10);
  const dates = new Set(posts.map(parseSchedulePost).filter(Boolean).map(item => item.date));
  const schedules = [date, tomorrow].filter(day => dates.has(day)).map(day => selectSchedule(posts, day));
  if (!schedules.length) schedules.push(selectSchedule(posts, date));
  return { ...schedules.at(-1), schedules };
}

export async function readChannel(fetcher = fetch, now = new Date()) {
  const today = kyivDate(now);
  try {
    const posts = [];
    let url = CHANNEL_URL;
    for (let page = 0; page < 3; page++) {
      const response = await fetcher(url, { headers: { Accept: 'text/html', 'Cache-Control': 'no-cache' }, cache: 'no-store', signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new ChannelError('upstream_unavailable');
      const pagePosts = extractPosts(await response.text());
      if (!pagePosts.length) throw new ChannelError('upstream_unavailable');
      posts.push(...pagePosts);
      if (pagePosts.some(post => parseSchedulePost(post)?.date === today)) break;
      const oldest = Math.min(...pagePosts.map(post => post.id));
      url = `${CHANNEL_URL}?before=${oldest}`;
    }
    return { ...selectScheduleDays(posts, today), checkedAt: now.toISOString() };
  } catch (error) {
    const officialResponse = await fetcher(OFFICIAL_URL, {
      headers: { Accept: 'text/html', 'Cache-Control': 'no-cache' },
      cache: 'no-store', signal: AbortSignal.timeout(8000),
    });
    if (!officialResponse.ok) throw new ChannelError('upstream_unavailable', OFFICIAL_URL);
    const official = parseOfficialSchedulePage(await officialResponse.text(), now);
    if (!official || official.date !== today) throw new ChannelError('unsupported_format', OFFICIAL_URL);
    return { ...official, schedules: [official], checkedAt: now.toISOString() };
  }
}

export function createApp(assets = {}, fetcher = (...args) => fetch(...args)) {
  return {
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
      if (path === '/api/power-queue-4') {
        const headers = { 'Cache-Control': 'no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' };
        try {
          const data = await readChannel(fetcher);
          return Response.json(data, { headers });
        } catch (error) {
          const code = error instanceof ChannelError ? error.code : 'upstream_unavailable';
          console.warn(`Queue 4 channel update failed: ${code}`);
          return Response.json({ error: code, sourceUrl: error.sourceUrl || CHANNEL_URL, checkedAt: new Date().toISOString() }, { status: 502, headers });
        }
      }
      const asset = assets[path === '/' ? '/index.html' : path];
      if (!asset) return new Response('Not found', { status: 404 });
      return new Response(request.method === 'HEAD' ? null : asset.body, { headers: { 'Content-Type': asset.type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' } });
    },
  };
}

export default createApp(typeof STATIC_ASSETS === 'undefined' ? {} : STATIC_ASSETS);
