import { esc } from '/utils/html.js';
import { iconSvg } from '../lib/icons-1-0-0.js';
import { tr, getWeekday } from '../lib/i18n-1-0-0.js';
import {
  memberInitials,
  getVisibleSchoolMembers,
  getTodayWeekdayPos,
  getCurrentMinutes,
  getSchoolRoutePath,
  loadBaseData,
  getPlanExtrasForPattern,
  buildTimetableModel,
  computeDaySummary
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

  if (base.scheduleDenied) {
    container.replaceChildren();
    container.insertAdjacentHTML('beforeend', `
      <div class="school-w">
        <div class="school-w__header">
          <div class="school-w__title-wrap">
            <span class="school-w__seal">${iconSvg('school', 16)}</span>
            <h3 class="school-w__title">${esc(tr('widgets.today'))}</h3>
          </div>
        </div>
        <div class="school-w__empty">${esc(tr('w.no_schedule_read'))}</div>
      </div>
    `);
    return;
  }

  const filterMemberId = Number(options.member_id || 0) || null;
  const showCurrent = options.show_current !== false;
  const todayPos = getTodayWeekdayPos();
  const nowMin = getCurrentMinutes();

  const poolMembers = filterMemberId
    ? base.members.filter((m) => Number(m.id) === filterMemberId)
    : getVisibleSchoolMembers(base);

  const items = [];
  for (const m of poolMembers) {
    const pat = base.schoolPatterns.find((p) => p.is_active && Number(p.user_id) === Number(m.id));
    if (!pat) continue;
    const days = base.daysByPattern.get(Number(pat.id)) || [];
    const model = buildTimetableModel(pat, days, base.shiftTypeById, base.fields, getPlanExtrasForPattern(base, pat));
    const summary = computeDaySummary(model, todayPos, nowMin);
    const monSummary = todayPos > 4 ? computeDaySummary(model, 0, null) : null;
    items.push({ member: m, pat, model, summary, monSummary });
  }

  let bodyHtml = '';
  if (items.length === 0) {
    bodyHtml = `<div class="school-w__empty">${esc(tr('w.no_shared_plan'))}</div>`;
  } else {
    bodyHtml = `
      <div class="school-w__rows">
        ${items.map(({ member, summary, monSummary }) => {
          const href = `${routePath}?member=${member.id}`;
          const color = member.avatar_color || '#00668F';

          if (summary.isWeekend) {
            const monHint = monSummary?.hasSchool
              ? tr('w.today.weekend_mon', {
                  n: monSummary.first.lessonNumber,
                  start: monSummary.first.startTime,
                  end: monSummary.last.endTime
                })
              : tr('w.today.weekend_none');
            return `
              <a class="school-w__row" href="${esc(href)}">
                <span class="school-w__avatar" style="background:${esc(color)}">${esc(memberInitials(member.display_name))}</span>
                <span class="school-w__main">
                  <span class="school-w__name">${esc(member.display_name)}</span>
                  <span class="school-w__meta">${esc(monHint)}</span>
                </span>
                <span class="school-w__end">${esc(tr('common.free'))}</span>
              </a>
            `;
          }

          if (!summary.hasSchool) {
            return `
              <a class="school-w__row" href="${esc(href)}">
                <span class="school-w__avatar" style="background:${esc(color)}">${esc(memberInitials(member.display_name))}</span>
                <span class="school-w__main">
                  <span class="school-w__name">${esc(member.display_name)}</span>
                  <span class="school-w__meta">${esc(tr('w.today.no_lessons', { day: getWeekday(todayPos).full }))}</span>
                </span>
                <span class="school-w__end">${esc(tr('common.free'))}</span>
              </a>
            `;
          }

          let subLine = tr('w.today.start_end', {
            n: summary.first.lessonNumber,
            start: summary.first.startTime,
            end: summary.last.endTime
          });
          if (showCurrent && summary.current) {
            subLine = tr('w.today.now', {
              subject: summary.current.subject,
              room: summary.current.room ? ` (${summary.current.room})` : '',
              n: summary.first.lessonNumber,
              start: summary.first.startTime
            });
          } else if (showCurrent && summary.next) {
            subLine = tr('w.today.next', {
              n: summary.first.lessonNumber,
              subject: summary.next.subject,
              time: summary.next.startTime
            });
          }

          return `
            <a class="school-w__row" href="${esc(href)}">
              <span class="school-w__avatar" style="background:${esc(color)}">${esc(memberInitials(member.display_name))}</span>
              <span class="school-w__main">
                <span class="school-w__name">${esc(member.display_name)}</span>
                <span class="school-w__meta">${esc(subLine)}</span>
              </span>
              <span class="school-w__end">
                ${esc(summary.first.startTime)}–${esc(summary.last.endTime)}
                <span class="school-w__end-sub">${esc(tr('w.today.periods_range', { first: summary.first.lessonNumber, last: summary.last.lessonNumber }))}</span>
              </span>
            </a>
          `;
        }).join('')}
      </div>
    `;
  }

  container.replaceChildren();
  container.insertAdjacentHTML('beforeend', `
    <div class="school-w">
      <div class="school-w__header">
        <div class="school-w__title-wrap">
          <span class="school-w__seal">${iconSvg('school', 16)}</span>
          <h3 class="school-w__title">${esc(tr('widgets.today'))}</h3>
        </div>
        <a class="school-w__link" href="${esc(routePath)}">
          <span>${esc(tr('w.today.plan_link'))}</span>
          ${iconSvg('chevronRight', 14)}
        </a>
      </div>
      ${bodyHtml}
    </div>
  `);
}
