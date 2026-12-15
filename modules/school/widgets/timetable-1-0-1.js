import { esc } from '/utils/html.js';
import { iconSvg } from '../lib/icons-1-0-1.js';
import { tr, getWeekdays, getWeekday } from '../lib/i18n-1-0-1.js';
import {
  fitSubjectLabels,
  getSubjectColor,
  getVisibleSchoolMembers,
  getTodayWeekdayPos,
  getSchoolRoutePath,
  loadBaseData,
  getPlanExtrasForPattern,
  buildTimetableModel
} from '../lib/store-1-0-1.js';
import {
  toIsoDate,
  addDaysIso,
  getMondayOfWeek,
  getWeekDatesMonFri,
  getWeekLetterForPattern,
  resolvePatternForDate,
  clearHolidayCache,
  loadHolidaysForRange,
  analyzeWeekHolidays,
  resolveCellForDate
} from '../lib/week-1-0-1.js';

function ensureWidgetStyles() {
  document.querySelectorAll('link[data-school-widget-css]').forEach((el) => {
    if (el.getAttribute('data-school-widget-css') !== '1-0-1') el.remove();
  });
  if (document.querySelector('link[data-school-widget-css="1-0-1"]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/api/v1/modules/assets/school/widgets/widgets-1-0-1.css';
  link.setAttribute('data-school-widget-css', '1-0-1');
  document.head.appendChild(link);
}

export async function renderWidget(container, { options = {} } = {}) {
  ensureWidgetStyles();

  const routePath = await getSchoolRoutePath();
  const base = await loadBaseData();
  const weekdays = getWeekdays();

  if (base.scheduleDenied) {
    container.replaceChildren();
    container.insertAdjacentHTML('beforeend', `
      <div class="school-w">
        <div class="school-w__header">
          <div class="school-w__title-wrap">
            <span class="school-w__seal">${iconSvg('calendar', 16)}</span>
            <h3 class="school-w__title">${esc(tr('widgets.timetable'))}</h3>
          </div>
        </div>
        <div class="school-w__empty">${esc(tr('w.no_schedule_read'))}</div>
      </div>
    `);
    return;
  }

  const filterMemberId = Number(options.member_id || 0) || null;
  const viewMode = options.view === 'week' ? 'week' : 'today';
  const showBreaks = options.show_breaks !== false;

  const todayIso = toIsoDate();
  const todayPos = getTodayWeekdayPos();
  const displayMonday = todayPos > 4 ? addDaysIso(getMondayOfWeek(todayIso), 7) : getMondayOfWeek(todayIso);
  const weekDates = getWeekDatesMonFri(displayMonday);
  const displayDay = todayPos <= 4 ? todayPos : 0;
  const displayDateIso = weekDates[displayDay];

  clearHolidayCache();
  const holidays = await loadHolidaysForRange(base, displayMonday, addDaysIso(displayMonday, 4));
  const holInfo = analyzeWeekHolidays(displayMonday, holidays);

  const poolMembers = filterMemberId
    ? base.members.filter((m) => Number(m.id) === filterMemberId)
    : getVisibleSchoolMembers(base);

  const entries = [];
  for (const m of poolMembers) {
    const pat = resolvePatternForDate(base, m.id, displayDateIso, null);
    if (!pat || !pat.is_active) continue;
    const days = base.daysByPattern.get(Number(pat.id)) || [];
    const model = buildTimetableModel(pat, days, base.shiftTypeById, base.fields, getPlanExtrasForPattern(base, pat));
    entries.push({ member: m, pat, model });
  }

  if (entries.length === 0) {
    container.replaceChildren();
    container.insertAdjacentHTML('beforeend', `
      <div class="school-w">
        <div class="school-w__header">
          <div class="school-w__title-wrap">
            <span class="school-w__seal">${iconSvg('calendar', 16)}</span>
            <h3 class="school-w__title">${esc(tr('widgets.timetable'))}</h3>
          </div>
          <a class="school-w__link" href="${esc(routePath)}">
            <span>${esc(tr('common.open'))}</span>
            ${iconSvg('chevronRight', 14)}
          </a>
        </div>
        <div class="school-w__empty">${esc(tr('w.no_shared_plan'))}</div>
      </div>
    `);
    return;
  }

  let selectedIdx = 0;
  if (base.user?.family_role === 'child') {
    const ownIdx = entries.findIndex((e) => Number(e.member.id) === Number(base.user.id));
    if (ownIdx >= 0) selectedIdx = ownIdx;
  }

  function drawAndBind() {
    const active = entries[selectedIdx] || entries[0];
    const href = `${routePath}?member=${active.member.id}`;
    const rows = active.model.rows.filter((r) => showBreaks || r.kind === 'lesson');
    const weekLetter = getWeekLetterForPattern(active.pat, displayMonday);
    const activeWeekCells = (r) => (weekLetter === 'B' ? (r.cellsB || {}) : (r.cellsA || r.cells || {}));

    let holBannerHtml = '';
    if (viewMode === 'week' && holInfo.hasAny) {
      holBannerHtml = `
        <div class="school-w__hol-banner school-w__hol-banner--${esc(holInfo.kind)}">
          ${iconSvg('sun', 13)}
          <span>${esc(holInfo.bannerText)}</span>
        </div>
      `;
    } else if (viewMode === 'today' && holInfo.offMask[displayDay]) {
      const dayHols = holInfo.byPos[displayDay];
      const hName = dayHols.find((h) => h.type === 'school')?.name || dayHols[0]?.name || tr('hol.tag_school');
      holBannerHtml = `
        <div class="school-w__hol-banner school-w__hol-banner--${dayHols.some((h) => h.type === 'school') ? 'school' : 'public'}">
          ${iconSvg('sun', 13)}
          <span>${esc(tr('hol.today_banner', { name: hName }))}</span>
        </div>
      `;
    }

    let contentHtml = '';
    if (viewMode === 'week') {
      const lessonRows = active.model.rows.filter((r) => r.kind === 'lesson');
      if (lessonRows.length === 0) {
        contentHtml = `<div class="school-w__empty">${esc(tr('w.tt.no_lessons_yet'))}</div>`;
      } else {
        contentHtml = `
          <div class="school-w__mini-week">
            <table class="school-w__mini-table">
              <thead>
                <tr>
                  <th>#</th>
                  ${weekdays.map((d) => {
                    const isToday = weekDates[d.pos] === todayIso;
                    const isHol = holInfo.offMask[d.pos];
                    return `<th class="${isToday ? 'is-today' : ''} ${isHol ? 'is-holiday' : ''}">${esc(d.short)}</th>`;
                  }).join('')}
                </tr>
              </thead>
              <tbody>
                ${lessonRows.map((row) => {
                  const cm = activeWeekCells(row);
                  return `
                    <tr>
                      <td>${row.lessonNumber}.</td>
                      ${weekdays.map((d) => {
                        const dateIso = weekDates[d.pos];
                        const isToday = dateIso === todayIso;
                        const isHol = holInfo.offMask[d.pos];
                        const cls = `${isToday ? 'is-today' : ''} ${isHol ? 'is-holiday' : ''}`.trim();
                        const reg = cm[d.pos] || null;
                        const res = resolveCellForDate(base, active.member.id, dateIso, row, reg);
                        const c = res.isCancelled ? reg : res.effective;
                        if (!c || !c.subject) return `<td class="${cls}">–</td>`;
                        const isOnce = Boolean(!res.isCancelled && (res.isModified || res.isAdded));
                        const colorSubj = (res.isModified && reg?.subject) ? reg.subject : c.subject;
                        const edge = getSubjectColor(base, colorSubj);
                        const cellCls = `school-w__mini-cell${res.isCancelled ? ' is-cancelled' : (isOnce ? ' is-once-changed' : '')}`;
                        const statusTip = res.isCancelled
                          ? tr('exc.badge_cancelled')
                          : (res.isAdded ? tr('exc.badge_added') : (res.isModified ? tr('exc.badge_changed') : ''));
                        const tip = [c.subject, statusTip, c.room, c.teacher].filter(Boolean).join(' · ');
                        return `<td class="${cls}"><span class="${cellCls}" style="--lesson-edge:${esc(edge)}" title="${esc(tip)}"><span class="school-w__mini-subject" data-fit-subject="${esc(c.subject)}"><span class="school-line">${esc(c.subject)}</span></span>${isOnce ? `<span class="school-w__once-icon" aria-hidden="true">${iconSvg('repeatOff', 10)}</span>` : ''}</span></td>`;
                      }).join('')}
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        `;
      }
    } else {
      const dayItems = [];
      for (const row of rows) {
        if (row.kind === 'break') {
          dayItems.push({ kind: 'break', row });
          continue;
        }
        const reg = activeWeekCells(row)[displayDay] || null;
        const res = resolveCellForDate(base, active.member.id, displayDateIso, row, reg);
        const c = res.isCancelled ? reg : res.effective;
        if (c && c.subject) {
          dayItems.push({ kind: 'lesson', row, cell: c, reg, res });
        }
      }
      if (!dayItems.some((x) => x.kind === 'lesson')) {
        contentHtml = `<div class="school-w__empty">${esc(tr('w.tt.no_lessons_day', { day: getWeekday(displayDay).full }))}</div>`;
      } else {
        const listHolCls = holInfo.offMask[displayDay] ? ' school-w__rows--holiday' : '';
        contentHtml = `
          <div class="school-w__rows${listHolCls}">
            ${dayItems.map((item) => {
              if (item.kind === 'break') {
                return `
                  <div class="school-w__lesson-row school-w__lesson-row--break">
                    ${iconSvg('coffee', 13)}
                    <span>${esc(item.row.title)}</span>
                    <span class="school-w__end" style="margin-inline-start:auto;font-weight:400;">${esc(item.row.startTime)}–${esc(item.row.endTime)}</span>
                  </div>
                `;
              }
              const { row, cell, reg, res } = item;
              const isOnce = Boolean(!res.isCancelled && (res.isModified || res.isAdded));
              const colorSubj = (res.isModified && reg?.subject) ? reg.subject : cell.subject;
              const edge = getSubjectColor(base, colorSubj);
              const meta = [
                res.isCancelled ? tr('exc.badge_cancelled') : '',
                res.exception?.n || '',
                cell.room,
                cell.teacher
              ].filter(Boolean).join(' · ');
              const stateCls = res.isCancelled ? ' is-cancelled' : (isOnce ? ' is-once-changed' : '');
              return `
                <div class="school-w__lesson-row${stateCls}" style="--lesson-edge:${esc(edge)}">
                  <span class="school-w__slot-num">${row.lessonNumber}.</span>
                  <span class="school-w__main">
                    <span class="school-w__name-row">
                      <span class="school-w__name" data-fit-subject="${esc(cell.subject)}"><span class="school-line">${esc(cell.subject)}</span></span>
                      ${isOnce ? `<span class="school-w__once-icon" aria-hidden="true">${iconSvg('repeatOff', 12)}</span>` : ''}
                    </span>
                    ${meta ? `<span class="school-w__meta">${esc(meta)}</span>` : ''}
                  </span>
                  <span class="school-w__end">${esc(row.startTime)}–${esc(row.endTime)}</span>
                </div>
              `;
            }).join('')}
          </div>
        `;
      }
    }

    const abSuffix = weekLetter ? ` · ${weekLetter}` : '';
    const subtitleDay = viewMode === 'today'
      ? (todayPos > 4
          ? tr('w.tt.preview_suffix', { day: getWeekday(displayDay).short })
          : tr('w.tt.day_suffix', { day: getWeekday(displayDay).short }))
      : '';

    container.replaceChildren();
    container.insertAdjacentHTML('beforeend', `
      <div class="school-w">
        <div class="school-w__header">
          <div class="school-w__title-wrap">
            <span class="school-w__seal">${iconSvg('calendar', 16)}</span>
            <h3 class="school-w__title">${esc(tr('widgets.timetable'))}${esc(subtitleDay)}${esc(abSuffix)}</h3>
          </div>
          <a class="school-w__link" href="${esc(href)}">
            <span>${esc(tr('common.open'))}</span>
            ${iconSvg('chevronRight', 14)}
          </a>
        </div>
        ${entries.length > 1 ? `
          <div class="school-w__switcher">
            ${entries.map((entry, idx) => `
              <button type="button" class="school-w__pill ${idx === selectedIdx ? 'is-active' : ''}" data-pick-idx="${idx}">
                ${esc(entry.member.display_name)}
              </button>
            `).join('')}
          </div>
        ` : ''}
        ${holBannerHtml}
        ${contentHtml}
      </div>
    `);

    const root = container.firstElementChild;
    if (!root) return;
    root.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pick-idx]');
      if (!btn) return;
      selectedIdx = Number(btn.dataset.pickIdx);
      drawAndBind();
    });

    requestAnimationFrame(() => fitSubjectLabels(root));
  }

  drawAndBind();
}
