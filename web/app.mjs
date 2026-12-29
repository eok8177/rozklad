import {
  DAYS, SHORT_DAYS, zonedNow, dateStamp, addDays, mondayOf, academicWeek,
  timeMinutes, currentPeriod, currentLesson, nextLesson, lessonsForDate, locationForDate, scheduleCoversDate, validateSchedule,
} from './schedule-core.mjs';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const dateFormat = options => new Intl.DateTimeFormat('uk-UA', { ...options, timeZone: 'UTC' });
const formatDate = (date, options = { day: 'numeric', month: 'long' }) => dateFormat(options).format(new Date(dateStamp(date)));
function setTheme(theme, persist = false) {
  const dark = theme === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const toggle = $('#theme-toggle');
  toggle.setAttribute('aria-pressed', String(dark));
  const label = dark ? 'Увімкнути світлу тему' : 'Увімкнути темну тему';
  toggle.setAttribute('aria-label', label);
  toggle.title = label;
  $('meta[name="theme-color"]').content = dark ? '#151c18' : '#f5f5f0';
  if (persist) {
    try { localStorage.setItem('schedule-theme', dark ? 'dark' : 'light'); } catch { /* Optional preference only. */ }
  }
}
setTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
const typeNames = { lecture: 'Лекція', practice: 'Заняття', training: 'Підготовка' };
const locationIcon = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13 6.5c0 3.5-5 7-5 7s-5-3.5-5-7a5 5 0 1 1 10 0Z"/><circle cx="8" cy="6.5" r="1.5"/></svg>';
const restIcon = '<svg viewBox="0 0 40 40" aria-hidden="true"><rect x="7" y="9" width="26" height="26" rx="5"/><path d="M13 5v8m14-8v8M7 18h26m-20 9 4 4 9-9"/></svg>';

let schedule;
let powerSchedule;
let powerLoading = false;
let powerLoadError = '';
let lastPowerStatusKey = '';
let lastPowerDaysKey = '';
let lastPowerWindowsKey = '';
let selectedPowerDate = '';
let powerDateChosen = false;
const powerCacheKey = 'schedule-power-queue-4';
let now = zonedNow();
let displayMonday = mondayOf(now.date);
let selectedDay = (now.day + 6) % 7;
let view = 'week';
let lastStructureKey = '';
let loading = false;

try {
  if (['week', 'day'].includes(localStorage.getItem('schedule-view'))) view = localStorage.getItem('schedule-view');
} catch { /* The page works when browser storage is unavailable. */ }

function slotFor(lesson) {
  return schedule.periods.find(period => period.number === lesson.period);
}

function lessonCard(lesson, date) {
  const location = locationForDate(lesson, date);
  const online = location.toLowerCase() === 'онлайн';
  const note = lesson.validFrom ? `<p class="lesson-note">${escape(lesson.note || '')}</p>` : '';
  // Subject-specific subgroup notes belong to this group's own source cells.
  const noteTitle = lesson.note && !lesson.validFrom ? ` title="Позначення у джерелі: ${escape(lesson.note)}"` : '';
  return `<article class="lesson-card ${escape(lesson.type)}" data-date="${date}" data-period="${lesson.period}"${noteTitle}>
    <div class="lesson-card-top"><span>${typeNames[lesson.type]}</span><span class="live-badge" hidden>ЗАРАЗ</span></div>
    <h4>${escape(lesson.subject)}</h4>
    ${lesson.teacher ? `<p class="lesson-teacher">${escape(lesson.teacher)}</p>` : ''}
    <div class="lesson-location">${online ? '<span class="online-tag"><i></i>Онлайн</span>' : `${locationIcon}<span>${escape(location)}</span>`}</div>
    ${note}<div class="card-progress" hidden><span></span></div>
  </article>`;
}

function timeCell(period, role = '') {
  return `<div class="grid-time" data-time-period="${period.number}"${role ? ` role="${role}"` : ''}><strong>${period.number} пара</strong><span>${period.start}</span><span>${period.end}</span></div>`;
}

function dayLesson(lesson, date) {
  return `<div class="day-lesson">${timeCell(slotFor(lesson))}${lessonCard(lesson, date)}</div>`;
}

function selectedWeekDates() {
  return Array.from({ length: 7 }, (_, offset) => addDays(displayMonday, offset));
}

function weekCount(week) {
  return week.slice(0, 5).reduce((count, date) => count + lessonsForDate(schedule, date).length, 0);
}

function lessonCountLabel(count) {
  if (count % 100 >= 11 && count % 100 <= 14) return `${count} пар`;
  if (count % 10 === 1) return `${count} пара`;
  if (count % 10 >= 2 && count % 10 <= 4) return `${count} пари`;
  return `${count} пар`;
}

function unknownScheduleMarkup() {
  return `<div class="no-lessons">${restIcon}<h4>Розклад ще не підтверджено</h4><p>Осінній розклад завершено. Новий розклад групи не додано; сесію та перездачі перевіряй окремо.</p></div>`;
}

function coveredPeriod() {
  return scheduleCoversDate(schedule, now.date) ? currentPeriod(schedule, now) : null;
}

function renderWeek(dates) {
  const weekdays = dates.slice(0, 5);
  if (weekdays.every(date => !scheduleCoversDate(schedule, date))) {
    $('#week-view').innerHTML = unknownScheduleMarkup();
    return;
  }
  const entries = weekdays.map(date => lessonsForDate(schedule, date));
  const used = new Set(entries.flat().map(lesson => lesson.period));
  const currentSlot = coveredPeriod();
  if (currentSlot && now.day >= 1 && now.day <= 5 && mondayOf(now.date) === displayMonday) used.add(currentSlot.number);
  const periods = schedule.periods.filter(period => used.has(period.number));
  let grid = '<div class="week-grid" role="table" aria-label="Тижневий розклад групи 143(7)"><div class="grid-row" role="row"><div class="grid-corner" role="columnheader">Час</div>';
  for (const date of weekdays) {
    const day = new Date(dateStamp(date)).getUTCDay();
    grid += `<div class="day-heading${date === now.date ? ' is-today' : ''}" data-heading-date="${date}" role="columnheader"><span class="day-number">${Number(date.slice(-2))}</span><span class="day-label"><span class="day-name">${DAYS[day]}</span><span class="day-caption">${date === now.date ? 'Сьогодні' : formatDate(date, { month: 'long' })}</span></span></div>`;
  }
  grid += '</div>';
  for (const period of periods) {
    grid += `<div class="grid-row" role="row">${timeCell(period, 'rowheader')}`;
    for (let index = 0; index < 5; index++) {
      const date = weekdays[index];
      const lesson = entries[index].find(item => item.period === period.number);
      const known = scheduleCoversDate(schedule, date);
      grid += `<div class="grid-cell${date === now.date ? ' is-today' : ''}" data-cell-date="${date}" data-cell-period="${period.number}" role="cell" aria-label="${escape(DAYS[index + 1])}, ${period.number} пара">${lesson ? lessonCard(lesson, date) : !known ? `<div class="empty-cell" aria-label="Розклад не підтверджено">?</div>` : `<div class="empty-cell" aria-label="Вільна пара" data-empty-date="${date}" data-empty-period="${period.number}">·</div>`}</div>`;
    }
    grid += '</div>';
  }
  grid += '</div>';
  let mobile = '<div class="mobile-week">';
  for (let index = 0; index < 5; index++) {
    const date = weekdays[index];
    mobile += `<section class="mobile-day${date === now.date ? ' is-today' : ''}"><div class="mobile-day-header"><h3>${DAYS[index + 1]}${date === now.date ? ' · Сьогодні' : ''}</h3><span>${formatDate(date)}</span></div>${entries[index].map(lesson => dayLesson(lesson, date)).join('') || (scheduleCoversDate(schedule, date) ? '<p class="no-lessons">Занять немає</p>' : unknownScheduleMarkup())}</section>`;
  }
  $('#week-view').innerHTML = grid + mobile + '</div>';
}

function renderDay(dates) {
  let html = '<div class="day-selector" role="group" aria-label="Обрати день">';
  dates.forEach((date, index) => {
    const day = new Date(dateStamp(date)).getUTCDay();
    html += `<button class="day-select-button${date === now.date ? ' is-today' : ''}" type="button" data-day-index="${index}" aria-label="${escape(DAYS[day])}, ${escape(formatDate(date))}${date === now.date ? ', сьогодні' : ''}" aria-pressed="${selectedDay === index}"><span>${SHORT_DAYS[day]}</span><strong>${Number(date.slice(-2))}</strong><span class="day-indicator" aria-hidden="true"></span></button>`;
  });
  const date = dates[selectedDay];
  const day = new Date(dateStamp(date)).getUTCDay();
  const lessons = lessonsForDate(schedule, date);
  html += `</div><div class="day-list"><h3 class="day-list-heading">${DAYS[day]}, ${formatDate(date)}${date === now.date ? '<span class="today-tag">Сьогодні</span>' : ''}</h3>`;
  if (lessons.length) {
    lessons.forEach((lesson, index) => {
      if (index > 0) {
        const previous = lessons[index - 1];
        const gap = timeMinutes(slotFor(lesson).start) - timeMinutes(slotFor(previous).end);
        if (gap > 0) html += `<p class="day-gap">Перерва · ${gap} хв</p>`;
      }
      html += dayLesson(lesson, date);
    });
  } else if (!scheduleCoversDate(schedule, date)) {
    html += unknownScheduleMarkup();
  } else {
    html += `<div class="no-lessons">${restIcon}<h4>${day === 0 || day === 6 ? 'Вихідний день' : 'День без занять'}</h4><p>У розкладі на цей день пар немає.</p></div>`;
  }
  $('#day-view').innerHTML = html + '</div>';
}

function render() {
  if (!schedule) return;
  const dates = selectedWeekDates();
  const selectedWeek = academicWeek(displayMonday, schedule.rotation);
  const actualWeek = academicWeek(now.date, schedule.rotation);
  const focused = document.activeElement?.getAttribute('data-day-index');
  $('#week-range').textContent = dateFormat({ day: 'numeric', month: 'long', year: 'numeric' }).formatRange(new Date(dateStamp(dates[0])), new Date(dateStamp(dates[6]))).replace(/\sр\.$/, '');
  const coveredDays = dates.slice(0, 5).filter(date => scheduleCoversDate(schedule, date)).length;
  $('#lesson-count').textContent = coveredDays === 0 ? 'Не підтверджено' : coveredDays < 5 ? `${lessonCountLabel(weekCount(dates))} · частково` : lessonCountLabel(weekCount(dates));
  $$('[data-week]').forEach(button => {
    button.setAttribute('aria-pressed', String(Number(button.dataset.week) === selectedWeek));
    button.querySelector('.actual-indicator').hidden = !scheduleCoversDate(schedule, now.date) || Number(button.dataset.week) !== actualWeek;
    button.title = scheduleCoversDate(schedule, now.date) && Number(button.dataset.week) === actualWeek ? 'Поточний навчальний тиждень' : 'Переглянути інший навчальний тиждень';
  });
  $$('[data-view]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.view === view)));
  renderWeek(dates);
  renderDay(dates);
  $('#week-view').hidden = view !== 'week';
  $('#day-view').hidden = view !== 'day';
  if (focused !== null && focused !== undefined && view === 'day') $(`[data-day-index="${focused}"]`)?.focus({ preventScroll: true });
  lastStructureKey = `${now.date}:${mondayOf(now.date) === displayMonday ? coveredPeriod()?.number ?? '-' : '-'}`;
  updateLive();
}

function updateLive() {
  if (!schedule) return;
  const actualWeek = academicWeek(now.date, schedule.rotation);
  $('#today-date').textContent = `${DAYS[now.day]}, ${formatDate(now.date, { day: 'numeric', month: 'long', year: 'numeric' }).replace(/\sр\.$/, '')}`;
  const knownToday = scheduleCoversDate(schedule, now.date);
  $('#current-week').textContent = knownToday ? `${actualWeek}-й тиждень зараз` : 'Без розкладу';
  $('.semester').textContent = knownToday ? 'Осінній семестр 2026' : 'Новий розклад очікується';
  const active = currentLesson(schedule, now);
  const period = coveredPeriod();
  const upcoming = nextLesson(schedule, now);
  const cardTarget = active ?? upcoming;
  const todayLessons = lessonsForDate(schedule, now.date);
  const card = $('.now-card');
  card.setAttribute('aria-label', cardTarget
    ? `Перейти до розкладу: ${cardTarget.lesson.subject}, ${formatDate(cardTarget.date)}, ${cardTarget.period.start}`
    : 'Поточні та найближчі заняття');
  card.setAttribute('aria-disabled', String(!cardTarget));
  card.classList.toggle('is-live', Boolean(active));
  $('#now-progress').hidden = !active;
  if (active) {
    $('#now-label').textContent = 'ПАРА ТРИВАЄ';
    $('#now-period').textContent = `${active.period.start} — ${active.period.end}`;
    $('#now-title').textContent = active.lesson.subject;
    $('#now-detail').textContent = [active.lesson.teacher, locationForDate(active.lesson, active.date), `${active.period.number} пара`].filter(Boolean).join(' · ');
  } else {
    $('#now-label').textContent = 'ЗАРАЗ';
    $('#now-period').textContent = DAYS[now.day];
    if (!knownToday) {
      $('#now-title').textContent = 'Розклад ще не підтверджено';
      $('#now-detail').textContent = 'Осінній розклад завершено. Новий розклад групи ще не додано.';
    } else if (now.day === 0 || now.day === 6) {
      $('#now-title').textContent = 'Сьогодні вихідний';
      $('#now-detail').textContent = 'Можна відпочити й набратися сил на новий тиждень.';
    } else if (!todayLessons.length) {
      $('#now-title').textContent = 'Сьогодні без занять';
      $('#now-detail').textContent = 'У розкладі на сьогодні пар немає.';
    } else if (now.minutes < timeMinutes(slotFor(todayLessons[0]).start)) {
      $('#now-title').textContent = 'Навчальний день попереду';
      $('#now-detail').textContent = `Перша пара розпочнеться о ${slotFor(todayLessons[0]).start}.`;
    } else if (now.minutes >= timeMinutes(slotFor(todayLessons.at(-1)).end)) {
      $('#now-title').textContent = 'Пари на сьогодні завершено';
      $('#now-detail').textContent = 'Усе на сьогодні. Далі — час для себе.';
    } else if (period) {
      $('#now-title').textContent = 'Вільна пара';
      $('#now-detail').textContent = `${period.number} пара · ${period.start} — ${period.end}. Заняття немає.`;
    } else {
      $('#now-title').textContent = 'Зараз перерва';
      $('#now-detail').textContent = upcoming?.date === now.date
        ? `До наступної пари ${timeMinutes(upcoming.period.start) - now.minutes} хв.`
        : 'Наступне заняття — за розкладом нижче.';
    }
  }
  $('#next-caption').textContent = active ? 'ДАЛІ ЗА РОЗКЛАДОМ' : 'НАСТУПНА ПАРА';
  $('#next-detail').textContent = upcoming
    ? `${upcoming.date === now.date ? 'Сьогодні' : `${SHORT_DAYS[new Date(dateStamp(upcoming.date)).getUTCDay()]}, ${formatDate(upcoming.date)}`} · ${upcoming.period.start} · ${upcoming.lesson.subject}`
    : knownToday ? 'Найближчих занять у розкладі немає.' : 'Чекаємо на підтверджений розклад нового семестру.';
  let progress = 0;
  if (active) progress = Math.min(100, Math.max(0, (now.minutes + now.seconds / 60 - timeMinutes(active.period.start)) / (timeMinutes(active.period.end) - timeMinutes(active.period.start)) * 100));
  $('#now-progress span').style.width = `${progress}%`;
  $$('.lesson-card').forEach(element => {
    const isActive = Boolean(active && element.dataset.date === now.date && Number(element.dataset.period) === active.period.number);
    element.classList.toggle('is-current', isActive);
    element.querySelector('.live-badge').hidden = !isActive;
    element.querySelector('.card-progress').hidden = !isActive;
    if (isActive) element.setAttribute('aria-current', 'true');
    else element.removeAttribute('aria-current');
    element.querySelector('.card-progress span').style.width = `${isActive ? progress : 0}%`;
  });
  $$('[data-time-period]').forEach(element => {
    const displayedDate = element.closest('.day-lesson')?.querySelector('.lesson-card')?.dataset.date;
    const isActualDate = displayedDate ? displayedDate === now.date : displayMonday === mondayOf(now.date) && now.day >= 1 && now.day <= 5;
    element.classList.toggle('is-current', Boolean(period && Number(element.dataset.timePeriod) === period.number && isActualDate));
  });
  $$('[data-empty-period]').forEach(element => {
    const activeEmpty = period && Number(element.dataset.emptyPeriod) === period.number && element.dataset.emptyDate === now.date;
    element.classList.toggle('is-current', Boolean(activeEmpty));
    element.textContent = activeEmpty ? 'Вільна пара' : '·';
    element.style.fontSize = activeEmpty ? '10px' : '';
  });
}

function formatPowerDate(date) {
  return dateFormat({ day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${date}T00:00:00Z`)).replace(/\sр\.$/, '');
}

function powerMinutes(value) {
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

function powerDuration(minutes) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours ? `${hours} год` : '', rest ? `${rest} хв` : ''].filter(Boolean).join(' ');
}

function renderPowerWindows(day, today) {
  const possibleSupply = day.possibleSupply || [];
  const isToday = day.date === today.date;
  const activeIndex = isToday ? day.outages.findIndex(({ start, end }) => today.minutes >= powerMinutes(start) && today.minutes < powerMinutes(end)) : -1;
  const nextIndex = isToday ? day.outages.findIndex(({ start }) => powerMinutes(start) > today.minutes) : -1;
  const pastCount = day.outages.filter(({ end }) => day.date < today.date || isToday && powerMinutes(end) <= today.minutes).length;
  const key = `${day.date}:${JSON.stringify(day.outages)}:${JSON.stringify(possibleSupply)}:${activeIndex}:${nextIndex}:${pastCount}`;
  if (key === lastPowerWindowsKey) return;
  lastPowerWindowsKey = key;
  const total = day.outages.reduce((sum, { start, end }) => sum + powerMinutes(end) - powerMinutes(start), 0);
  $('#power-total').hidden = !total;
  $('#power-total').textContent = total ? `Разом ${powerDuration(total)}` : '';
  const windows = [
    ...day.outages.map((window, index) => ({ ...window, type: 'outage', index })),
    ...possibleSupply.map(window => ({ ...window, type: 'possible' })),
  ].sort((a, b) => powerMinutes(a.start) - powerMinutes(b.start)
    || powerMinutes(a.end) - powerMinutes(b.end)
    || (a.type === b.type ? 0 : a.type === 'outage' ? -1 : 1));
  const markup = windows.map(({ start, end, type, index }) => {
    const endDateTime = end === '24:00' ? `${addDays(day.date, 1)}T00:00` : `${day.date}T${end}`;
    const past = day.date < today.date || isToday && powerMinutes(end) <= today.minutes;
    if (type === 'possible') return `<li class="power-window is-possible${past ? ' is-past' : ''}">
      <div class="power-window-top"><span class="power-window-caption">Можливе заживлення</span></div>
      <div class="power-window-time"><time datetime="${escape(day.date)}T${escape(start)}">${escape(start)}</time><span>–</span><time datetime="${escape(endDateTime)}">${escape(end)}</time></div>
      <div class="power-window-duration">МЗ · за офіційним графіком</div>
    </li>`;
    const active = index === activeIndex;
    const upcoming = index === nextIndex;
    const state = active ? ' is-active' : upcoming ? ' is-upcoming' : past ? ' is-past' : '';
    const badge = active ? 'Зараз' : upcoming ? 'Далі' : '';
    return `<li class="power-window${state}"${active ? ' aria-current="time"' : ''}>
      <div class="power-window-top"><span class="power-window-caption"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.5 1.5 3 9h4l-.5 5.5L13 7H9l.5-5.5Z"/></svg>Без світла</span>${badge ? `<span class="power-window-badge">${badge}</span>` : ''}</div>
      <div class="power-window-time"><time datetime="${escape(day.date)}T${escape(start)}">${escape(start)}</time><span>–</span><time datetime="${escape(endDateTime)}">${escape(end)}</time></div>
      <div class="power-window-duration"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M8 4.5V8l2.5 1.5"/></svg>${powerDuration(powerMinutes(end) - powerMinutes(start))}</div>
    </li>`;
  }).join('');
  $('#power-windows').innerHTML = markup || '<li class="power-windows-empty">На цю дату відключень не заплановано.</li>';
}

function updatePowerStatus() {
  if (!powerSchedule) return;
  const today = zonedNow(new Date(), powerSchedule.timeZone);
  const days = powerSchedule.schedules || [powerSchedule];
  const selected = days.find(day => day.date === selectedPowerDate) || days.at(-1);
  selectedPowerDate = selected.date;
  const current = days.find(day => day.date === today.date);
  const key = `${today.date}:${today.minutes}:${selectedPowerDate}:${powerSchedule.checkedAt}:${powerLoadError}`;
  if (key === lastPowerStatusKey) return;
  lastPowerStatusKey = key;
  const dateLabel = formatPowerDate(selected.date);
  $('#power-date').textContent = dateLabel;
  $('#power-current-date').textContent = `Зараз · ${formatDate(today.date)}`;
  const daysKey = `${today.date}:${days.map(day => day.date).join(',')}`;
  if (daysKey !== lastPowerDaysKey) {
    $('#power-days').innerHTML = days.map(day => {
      const label = day.date === today.date ? 'Сьогодні' : day.date === addDays(today.date, 1) ? 'Завтра' : 'Графік';
      return `<button type="button" data-power-date="${escape(day.date)}" aria-pressed="false">${label} · ${escape(formatDate(day.date, { day: '2-digit', month: '2-digit' }))}</button>`;
    }).join('');
    $('#power-days').hidden = days.length < 2;
    lastPowerDaysKey = daysKey;
  }
  $$('[data-power-date]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.powerDate === selected.date)));
  const formatTimestamp = value => new Intl.DateTimeFormat('uk-UA', { timeZone: powerSchedule.timeZone, day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
  const officialSource = selected.sourceUrl === 'https://oblenergo.cv.ua/shutdowns/';
  $('.power-publication .power-label').textContent = officialSource ? 'Актуальність' : 'Опубліковано';
  $('#power-published').textContent = selected.publishedAt ? formatTimestamp(selected.publishedAt) : officialSource ? 'Час на сторінці не вказано' : 'Час не вказано у дописі';
  renderPowerWindows(selected, today);
  $('#power-source').href = selected.sourceUrl;
  $('#power-source').textContent = officialSource ? 'Офіційний графік Чернівціобленерго ↗' : 'Допис із графіком у Telegram Чернівціобленерго ↗';
  $('#power-checked').textContent = `${powerLoadError ? 'Збережена перевірка' : `Перевірено ${officialSource ? 'сторінку обленерго' : 'Telegram'}`}: ${formatTimestamp(powerSchedule.checkedAt)}${powerLoadError ? '. Зараз не вдалося перевірити зміни.' : '.'}`;
  const indicator = $('#power-indicator');
  const status = $('#power-status');
  const next = $('#power-next');
  const note = $('#power-note');
  if (!current) {
    status.textContent = 'Графік на сьогодні не знайдено';
    next.textContent = `Останній доступний графік у джерелі — на ${dateLabel}.`;
    indicator.dataset.state = 'unknown';
    note.textContent = 'Дані стосуються лише дати, вказаної в графіку. Перевір актуальну інформацію в джерелі.';
    return;
  }

  const currentOutage = current.outages.find(({ start, end }) => today.minutes >= powerMinutes(start) && today.minutes < powerMinutes(end));
  const possibleSupply = (current.possibleSupply || []).find(({ start, end }) => today.minutes >= powerMinutes(start) && today.minutes < powerMinutes(end));
  const prefix = powerLoadError ? 'За збереженим графіком' : 'За графіком';
  if (currentOutage) {
    status.textContent = `${prefix} зараз планове відключення`;
    next.textContent = `Наступна зміна: ${currentOutage.end} — за графіком має відновитися живлення.`;
    indicator.dataset.state = 'off';
  } else if (possibleSupply) {
    status.textContent = `${prefix} можливе заживлення`;
    next.textContent = `Сіра зона ${possibleSupply.start}–${possibleSupply.end}: живлення може змінитися.`;
    indicator.dataset.state = 'unknown';
  } else {
    const upcoming = current.outages.find(({ start }) => powerMinutes(start) > today.minutes);
    status.textContent = `${prefix} зараз має бути світло`;
    next.textContent = upcoming
      ? `Наступна зміна: ${upcoming.start} — початок планового відключення.`
      : 'Планових відключень далі сьогодні немає.';
    indicator.dataset.state = 'on';
  }
  note.textContent = `${powerLoadError ? 'Джерело зараз недоступне. Показано останній успішно завантажений графік; можливі зміни не перевірено. ' : officialSource ? 'Сірі проміжки «МЗ» означають можливе заживлення та відображаються окремо. ' : 'Графік отримано з каналу при відкритті сторінки. '}Фактичні відключення можуть відрізнятися. Для повторної перевірки натисни «Оновити».`;
}

function validPowerDay(data) {
  const officialSource = data?.sourceUrl === 'https://oblenergo.cv.ua/shutdowns/';
  const telegramSource = /^https:\/\/t\.me\/oe_cv_ua\/\d+$/.test(data?.sourceUrl || '');
  if (data?.queue !== 4 || data.timeZone !== 'Europe/Kyiv' || !/^\d{4}-\d{2}-\d{2}$/.test(data.date) || !Array.isArray(data.outages) || !officialSource && !telegramSource) return false;
  if (data.possibleSupply !== undefined && (!officialSource || !Array.isArray(data.possibleSupply))) return false;
  const validWindows = windows => {
    let previousEnd = 0;
    return windows.every(window => {
      if (!window || typeof window !== 'object') return false;
      const { start, end } = window;
      if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(start) || !/^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/.test(end)) return false;
      const a = powerMinutes(start), b = powerMinutes(end);
      const valid = a >= previousEnd && a < b;
      previousEnd = b;
      return valid;
    });
  };
  return validWindows(data.outages) && (data.possibleSupply === undefined || validWindows(data.possibleSupply));
}

function validPowerSchedule(data) {
  return validPowerDay(data) && Number.isFinite(Date.parse(data.checkedAt)) && (data.schedules === undefined || Array.isArray(data.schedules) && data.schedules.length > 0 && data.schedules.every(validPowerDay));
}

async function loadPowerSchedule() {
  if (powerLoading) return;
  powerLoading = true;
  $('#power-refresh').disabled = true;
  $('.power-panel').setAttribute('aria-busy', 'true');
  $('#power-checked').textContent = 'Перевіряємо офіційні джерела графіка…';
  try {
    const response = await fetch('./api/power-queue-4', { cache: 'no-store', signal: AbortSignal.timeout(30000) });
    const data = await response.json();
    if (!response.ok) {
      const error = new Error(data.error || 'upstream_unavailable');
      error.sourceUrl = data.sourceUrl;
      throw error;
    }
    if (!validPowerSchedule(data)) throw new Error('unsupported_format');
    powerSchedule = data;
    if (!powerDateChosen || !(data.schedules || [data]).some(day => day.date === selectedPowerDate)) {
      selectedPowerDate = data.date;
      powerDateChosen = false;
    }
    powerLoadError = '';
    lastPowerStatusKey = '';
    try { localStorage.setItem(powerCacheKey, JSON.stringify(data)); } catch { /* Cache is optional. */ }
    updatePowerStatus();
  } catch (error) {
    powerLoadError = error.message;
    if (powerLoadError === 'unsupported_format' || powerLoadError === 'no_schedule') {
      powerSchedule = undefined;
      try { localStorage.removeItem(powerCacheKey); } catch { /* Cache is optional. */ }
    } else if (!powerSchedule) {
      try {
        const cached = JSON.parse(localStorage.getItem(powerCacheKey));
        if (validPowerSchedule(cached)) powerSchedule = cached;
      } catch { /* No usable cached graph. */ }
    }
    lastPowerStatusKey = '';
    if (powerSchedule) updatePowerStatus();
    else {
      $('#power-date').textContent = 'Графік недоступний';
      $('#power-days').hidden = true;
      lastPowerDaysKey = '';
      $('#power-status').textContent = powerLoadError === 'unsupported_format' ? 'Не вдалося прочитати поточний формат графіка' : 'Не вдалося отримати актуальний графік';
      $('#power-next').textContent = 'Відкрий допис у каналі або спробуй оновити ще раз.';
      $('#power-windows').innerHTML = '<li class="power-windows-empty">Години відключень недоступні.</li>';
      $('#power-total').hidden = true;
      lastPowerWindowsKey = '';
      $('#power-published').textContent = '—';
      $('#power-indicator').dataset.state = 'unknown';
      $('#power-note').textContent = 'Актуальний графік не підтверджено. Перевір Telegram або офіційну сторінку обленерго.';
      $('#power-checked').textContent = 'Не вдалося перевірити джерела графіка.';
      const sourceUrl = error.sourceUrl === 'https://oblenergo.cv.ua/shutdowns/' ? error.sourceUrl : /^https:\/\/t\.me\/oe_cv_ua\/\d+$/.test(error.sourceUrl || '') ? error.sourceUrl : 'https://t.me/s/oe_cv_ua';
      $('#power-source').href = sourceUrl;
      $('#power-source').textContent = sourceUrl === 'https://oblenergo.cv.ua/shutdowns/' ? 'Офіційний графік Чернівціобленерго ↗' : 'Telegram Чернівціобленерго ↗';
    }
  } finally {
    powerLoading = false;
    $('#power-refresh').disabled = false;
    $('.power-panel').setAttribute('aria-busy', 'false');
  }
}

function tick() {
  const oldDate = now.date;
  const oldMonday = mondayOf(oldDate);
  now = zonedNow(new Date(), schedule?.timeZone ?? 'Europe/Kyiv');
  $('#clock').textContent = now.clock;
  $('#clock').dateTime = `${now.date}T${now.clock}`;
  updatePowerStatus();
  if (!schedule) return;
  if (oldDate !== now.date && displayMonday === oldMonday) {
    displayMonday = mondayOf(now.date);
    selectedDay = (now.day + 6) % 7;
  }
  const structureKey = `${now.date}:${mondayOf(now.date) === displayMonday ? coveredPeriod()?.number ?? '-' : '-'}`;
  if (structureKey !== lastStructureKey) render();
  else updateLive();
}

function goToCardLesson() {
  if (!schedule) return;
  const target = currentLesson(schedule, now) ?? nextLesson(schedule, now);
  if (!target) return;
  displayMonday = mondayOf(target.date);
  selectedDay = (new Date(dateStamp(target.date)).getUTCDay() + 6) % 7;
  view = 'week';
  render();
  requestAnimationFrame(() => {
    const layout = matchMedia('(max-width: 760px)').matches ? '.mobile-week' : '.week-grid';
    const lessonCard = $(`#week-view ${layout} .lesson-card[data-date="${target.date}"][data-period="${target.period.number}"]`);
    if (!lessonCard) return;
    lessonCard.tabIndex = -1;
    lessonCard.focus({ preventScroll: true });
    lessonCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
}

async function loadSchedule(refresh = false) {
  if (loading) return;
  loading = true;
  $('#refresh').disabled = true;
  $('#retry-load').disabled = true;
  $('#load-error').hidden = true;
  $('#update-status').textContent = refresh ? 'Перевіряємо оновлення…' : '';
  try {
    const response = await fetch('./schedule.json', { cache: 'no-store', signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('Schedule unavailable');
    schedule = validateSchedule(await response.json());
    $('#updated-at').textContent = formatDate(schedule.updatedAt, { day: '2-digit', month: '2-digit', year: 'numeric' });
    $('#updated-at').dateTime = schedule.updatedAt;
    $('#loading').hidden = true;
    now = zonedNow(new Date(), schedule.timeZone);
    render();
    if (refresh) $('#update-status').textContent = 'Розклад оновлено.';
  } catch {
    $('#loading').hidden = true;
    if (!schedule) {
      $('#load-error').hidden = false;
      $('#now-title').textContent = 'Розклад тимчасово недоступний';
      $('#now-detail').textContent = 'Спробуй завантажити його ще раз.';
    } else {
      $('#update-status').textContent = 'Не вдалося перевірити оновлення. Показуємо завантажений розклад.';
    }
  } finally {
    loading = false;
    $('#refresh').disabled = false;
    $('#retry-load').disabled = false;
  }
}

$('#previous-week').addEventListener('click', () => { if (schedule) { displayMonday = addDays(displayMonday, -7); render(); } });
$('#next-week').addEventListener('click', () => { if (schedule) { displayMonday = addDays(displayMonday, 7); render(); } });
$('#go-today').addEventListener('click', () => {
  if (!schedule) return;
  now = zonedNow(new Date(), schedule.timeZone);
  displayMonday = mondayOf(now.date);
  selectedDay = (now.day + 6) % 7;
  render();
});
$$('[data-week]').forEach(button => button.addEventListener('click', () => {
  if (!schedule) return;
  const target = Number(button.dataset.week);
  if (academicWeek(displayMonday, schedule.rotation) !== target) displayMonday = addDays(displayMonday, target === 2 ? 7 : -7);
  render();
}));
$$('[data-view]').forEach(button => button.addEventListener('click', () => {
  view = button.dataset.view;
  try { localStorage.setItem('schedule-view', view); } catch { /* Optional preference only. */ }
  render();
}));
$('#day-view').addEventListener('click', event => {
  const button = event.target.closest('[data-day-index]');
  if (button) { selectedDay = Number(button.dataset.dayIndex); render(); }
});
$('#refresh').addEventListener('click', () => loadSchedule(true));
$('#retry-load').addEventListener('click', () => loadSchedule());
$('#power-refresh').addEventListener('click', loadPowerSchedule);
$('#power-days').addEventListener('click', event => {
  const button = event.target.closest('[data-power-date]');
  if (!button) return;
  selectedPowerDate = button.dataset.powerDate;
  powerDateChosen = true;
  updatePowerStatus();
});
$('#theme-toggle').addEventListener('click', () => {
  setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true);
});
$('.now-card').addEventListener('click', goToCardLesson);
$('.now-card').addEventListener('keydown', event => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    goToCardLesson();
  }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
window.addEventListener('pageshow', event => { tick(); if (event.persisted) loadPowerSchedule(); });
tick();
setInterval(tick, 1000);
loadSchedule();
loadPowerSchedule();
