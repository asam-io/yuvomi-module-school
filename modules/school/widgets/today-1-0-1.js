import { esc } from '/utils/html.js';
import { iconSvg } from '../lib/icons-1-0-1.js';
import { tr, getWeekday } from '../lib/i18n-1-0-1.js';
import {
  memberInitials,
  getVisibleSchoolMembers,
  getTodayWeekdayPos,
  getCurrentMinutes,
  getSchoolRoutePath,
  loadBaseData,
  getPlanExtrasForPattern,
  buildTimetableModel
} from '../lib/store-1-0-1.js';
import {
  toIsoDate,
  addDaysIso,
  getMondayOfWeek,
  resolvePatternForDate,
  clearHolidayCache,
  loadHolidaysForRange,
  getHolidaysOnDate,
  computeEffectiveDaySummary,
  summarizeDateChanges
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

function buildModelFor(base, pattern) {
  if (!pattern) return null;
  const days = base.daysByPattern.get(Number(pattern.id)) || [];
  return buildTimetableModel(pattern, days, base.shiftTypeById, base.fields, getPlanExtrasForPattern(base, pattern));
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
  const todayIso = toIsoDate();
  const tomorrowIso = addDaysIso(todayIso, 1);
  const todayPos = getTodayWeekdayPos();
  const nowMin = getCurrentMinutes();

  const nextMonIso = todayPos > 4 ? addDaysIso(getMondayOfWeek(todayIso), 7) : null;
  clearHolidayCache();
  const holidays = await loadHolidaysForRange(base, todayIso, nextMonIso || tomorrowIso);
  const monHols = nextMonIso ? getHolidaysOnDate(holidays, nextMonIso) : [];
  const todayHols = getHolidaysOnDate(holidays, todayIso);
  const tomorrowHols = getHolidaysOnDate(holidays, tomorrowIso);
  const isTodayHoliday = todayHols.length > 0;
  const todayHolName = isTodayHoliday
    ? (todayHols.find((h) => h.type === 'school')?.name || todayHols[0].name)
    : '';
  const isTodaySchoolHol = todayHols.some((h) => h.type === 'school');

  const isTomorrowNewHoliday = !isTodayHoliday && tomorrowHols.length > 0;
  const tomorrowHolName = isTomorrowNewHoliday
    ? (tomorrowHols.find((h) => h.type === 'school')?.name || tomorrowHols[0].name)
    : '';

  const poolMembers = filterMemberId
    ? base.members.filter((m) => Number(m.id) === filterMemberId)
    : getVisibleSchoolMembers(base);

  const items = [];
  for (const m of poolMembers) {
    const todayPat = resolvePatternForDate(base, m.id, todayIso, null);
    if (!todayPat || !todayPat.is_active) continue;
    const todayModel = buildModelFor(base, todayPat);
    const summary = computeEffectiveDaySummary(base, m.id, todayIso, todayModel, nowMin);

    const tomorrowPat = resolvePatternForDate(base, m.id, tomorrowIso, null);
    const tomorrowModel = tomorrowPat && tomorrowPat.is_active
      ? (Number(tomorrowPat.id) === Number(todayPat.id) ? todayModel : buildModelFor(base, tomorrowPat))
      : null;
    const tomorrowChanges = tomorrowModel && tomorrowHols.length === 0
      ? summarizeDateChanges(base, m.id, tomorrowIso, tomorrowModel)
      : [];

    let monSummary = null;
    if (todayPos > 4 && nextMonIso && monHols.length === 0) {
      const monPat = resolvePatternForDate(base, m.id, nextMonIso, null);
      const monModel = monPat && monPat.is_active ? buildModelFor(base, monPat) : todayModel;
      monSummary = computeEffectiveDaySummary(base, m.id, nextMonIso, monModel, null);
    }

    items.push({ member: m, summary, monSummary, tomorrowChanges });
  }

  let holidayBannerHtml = '';
  if (isTodayHoliday) {
    holidayBannerHtml = `
      <div class="school-w__hol-banner school-w__hol-banner--${isTodaySchoolHol ? 'school' : 'public'}">
        ${iconSvg('sun', 14)}
        <span>${esc(tr('hol.today_banner', { name: todayHolName }))}</span>
      </div>
    `;
  } else if (isTomorrowNewHoliday) {
    holidayBannerHtml = `
      <div class="school-w__hol-banner school-w__hol-banner--hint">
        ${iconSvg('sun', 14)}
        <span>${esc(tr('hol.tomorrow_banner', { name: tomorrowHolName }))}</span>
      </div>
    `;
  }

  let bodyHtml = '';
  if (items.length === 0) {
    bodyHtml = `<div class="school-w__empty">${esc(tr('w.no_shared_plan'))}</div>`;
  } else {
    bodyHtml = `
      <div class="school-w__rows">
        ${items.map(({ member, summary, monSummary, tomorrowChanges }) => {
          const href = `${routePath}?member=${member.id}`;
          const color = member.avatar_color || '#00668F';

          const notices = [];
          if (!isTodayHoliday && summary.changes.length > 0) {
            notices.push(tr('notice.today_changed', { summary: summary.changes.join(' · ') }));
          }
          if (tomorrowChanges.length > 0) {
            notices.push(tr('notice.tomorrow_changed', { summary: tomorrowChanges.join(' · ') }));
          }
          const noticesHtml = notices.length > 0
            ? `<div class="school-w__notices">${notices.map((n) => `<span class="school-w__notice">${iconSvg('bell', 11)}<span>${esc(n)}</span></span>`).join('')}</div>`
            : '';

          if (isTodayHoliday) {
            return `
              <a class="school-w__row school-w__row--holiday" href="${esc(href)}">
                <span class="school-w__avatar" style="background:${esc(color)}">${esc(memberInitials(member.display_name))}</span>
                <span class="school-w__main">
                  <span class="school-w__name">${esc(member.display_name)}</span>
                  <span class="school-w__meta">${esc(todayHolName)}</span>
                  ${noticesHtml}
                </span>
                <span class="school-w__end">${esc(isTodaySchoolHol ? tr('hol.widget_free') : tr('hol.widget_public_free'))}</span>
              </a>
            `;
          }

          if (summary.isWeekend) {
            const monHolName = monHols.length > 0
              ? (monHols.find((h) => h.type === 'school')?.name || monHols[0].name)
              : '';
            const monHint = monHolName
              ? tr('w.today.weekend_mon_hol', { name: monHolName })
              : (monSummary?.hasSchool
                  ? tr('w.today.weekend_mon', {
                      n: monSummary.first.lessonNumber,
                      start: monSummary.first.startTime,
                      end: monSummary.last.endTime
                    })
                  : tr('w.today.weekend_none'));
            return `
              <a class="school-w__row" href="${esc(href)}">
                <span class="school-w__avatar" style="background:${esc(color)}">${esc(memberInitials(member.display_name))}</span>
                <span class="school-w__main">
                  <span class="school-w__name">${esc(member.display_name)}</span>
                  <span class="school-w__meta">${esc(monHint)}</span>
                  ${noticesHtml}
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
                  ${noticesHtml}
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
                ${noticesHtml}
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
      ${holidayBannerHtml}
      ${bodyHtml}
    </div>
  `);
}
