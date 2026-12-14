import { esc } from '/utils/html.js';
import { iconSvg } from '../lib/icons-1-0-0.js';
import { tr, getWeekdays, getWeekday } from '../lib/i18n-1-0-0.js';
import {
  fitSubjectLabels,
  getSubjectColor,
  getVisibleSchoolMembers,
  getTodayWeekdayPos,
  getSchoolRoutePath,
  loadBaseData,
  getPlanExtrasForPattern,
  buildTimetableModel
} from '../lib/store-1-0-0.js';

function ensureWidgetStyles() {
  document.querySelectorAll('link[data-school-widget-css]').forEach((el) => {
    if (el.getAttribute('data-school-widget-css') !== '1-0-0') el.remove();
  });
  if (document.querySelector('link[data-school-widget-css="1-0-0"]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/api/v1/modules/assets/school/widgets/widgets-1-0-0.css';
  link.setAttribute('data-school-widget-css', '1-0-0');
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

  const poolMembers = filterMemberId
    ? base.members.filter((m) => Number(m.id) === filterMemberId)
    : getVisibleSchoolMembers(base);

  const entries = [];
  for (const m of poolMembers) {
    const pat = base.schoolPatterns.find((p) => p.is_active && Number(p.user_id) === Number(m.id));
    if (!pat) continue;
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

  const todayPos = getTodayWeekdayPos();
  const displayDay = todayPos <= 4 ? todayPos : 0;

  function drawAndBind() {
    const active = entries[selectedIdx] || entries[0];
    const href = `${routePath}?member=${active.member.id}`;
    const rows = active.model.rows.filter((r) => showBreaks || r.kind === 'lesson');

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
                  ${weekdays.map((d) => `<th class="${d.pos === todayPos ? 'is-today' : ''}">${esc(d.short)}</th>`).join('')}
                </tr>
              </thead>
              <tbody>
                ${lessonRows.map((row) => `
                  <tr>
                    <td>${row.lessonNumber}.</td>
                    ${weekdays.map((d) => {
                      const c = row.cells[d.pos];
                      const cls = d.pos === todayPos ? 'is-today' : '';
                      if (!c || !c.subject) return `<td class="${cls}">–</td>`;
                      const edge = getSubjectColor(base, c.subject);
                      const tip = [c.subject, c.room, c.teacher].filter(Boolean).join(' · ');
                      return `<td class="${cls}"><span class="school-w__mini-cell" style="--lesson-edge:${esc(edge)}" title="${esc(tip)}" data-fit-subject="${esc(c.subject)}"><span class="school-line">${esc(c.subject)}</span></span></td>`;
                    }).join('')}
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `;
      }
    } else {
      const dayLessons = rows.filter((r) => r.kind === 'break' || Boolean(r.cells[displayDay]?.subject));
      if (dayLessons.filter((r) => r.kind === 'lesson').length === 0) {
        contentHtml = `<div class="school-w__empty">${esc(tr('w.tt.no_lessons_day', { day: getWeekday(displayDay).full }))}</div>`;
      } else {
        contentHtml = `
          <div class="school-w__rows">
            ${dayLessons.map((row) => {
              if (row.kind === 'break') {
                return `
                  <div class="school-w__lesson-row school-w__lesson-row--break">
                    ${iconSvg('coffee', 13)}
                    <span>${esc(row.title)}</span>
                    <span class="school-w__end" style="margin-inline-start:auto;font-weight:400;">${esc(row.startTime)}–${esc(row.endTime)}</span>
                  </div>
                `;
              }
              const cell = row.cells[displayDay];
              const edge = getSubjectColor(base, cell.subject);
              const meta = [cell.room, cell.teacher].filter(Boolean).join(' · ');
              return `
                <div class="school-w__lesson-row" style="--lesson-edge:${esc(edge)}">
                  <span class="school-w__slot-num">${row.lessonNumber}.</span>
                  <span class="school-w__main">
                    <span class="school-w__name" data-fit-subject="${esc(cell.subject)}"><span class="school-line">${esc(cell.subject)}</span></span>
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
            <h3 class="school-w__title">${esc(tr('widgets.timetable'))}${esc(subtitleDay)}</h3>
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
