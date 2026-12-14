import { esc } from '/utils/html.js';
import { iconSvg } from './lib/icons-1-0-0.js';
import { tr, getUiLang, getWeekdays, getWeekday, formatDateCompact } from './lib/i18n-1-0-0.js';
import {
  WEEKDAYS,
  PATTERN_PREFIX,
  getDefaults,
  getPlanExtrasForPattern,
  isValidTime,
  addMinutes,
  timeToMinutes,
  fitSubjectLabels,
  normalizeSubjectKey,
  getChildSubjectTeacher,
  getChildSubjectRoom,
  saveChildSubjectTeacher,
  renameChildSubjectTeacher,
  getPatternTermMeta,
  getPatternDisplayLabel,
  getMemberPatterns,
  getSubjectColor,
  getVisibleSchoolMembers,
  memberInitials,
  getTodayWeekdayPos,
  getCurrentMinutes,
  loadBaseData,
  canEditMember,
  buildTimetableModel,
  computeDaySummary,
  collectSuggestions,
  persistTimetable,
  createTimetablePattern,
  updatePatternMeta,
  deletePattern
} from './lib/store-1-0-0.js';
import {
  canReadDocuments,
  canWriteDocuments,
  canWriteTasks,
  canManageDocument,
  getParentMembers,
  getAdultCandidates,
  loadSchoolDocuments,
  loadAllActiveDocuments,
  loadDocumentOptions,
  loadDocumentFolders,
  uploadSchoolDocument,
  updateSchoolDocument,
  archiveSchoolDocument,
  deleteSchoolDocument,
  createLinkedParentTask,
  buildDefaultTaskTitle,
  readFileAsDataUrl,
  formatFileSize,
  formatDateDE,
  expiryBadgeInfo,
  docTypeKind,
  visibilityLabel,
  filterDocumentsForChild
} from './lib/docs-1-0-0.js';
import {
  GRADE_PRESETS,
  REPORT_GRADES,
  isValidReportGrade,
  coerceReportGradeForSelect,
  GRADE_KINDS,
  gradeKindLabel,
  getCurrentSchoolYear,
  getDefaultTerm,
  formatSchoolYear,
  parseSchoolYearStart,
  todayIsoDate,
  parseGradeNumeric,
  formatAverage,
  gradeTone,
  getAvailableSchoolYears,
  countSubjectInTimetable,
  renameSubjectInTimetableRows,
  updateSubjectDetailsInTimetableRows,
  getStoredYearData,
  buildGradesViewModel,
  saveYearGrades,
  upsertSubjectInYearData,
  renameSubjectInChildGrades,
  copyCustomSubjectColorIfPresent,
  hideSubjectInGrades,
  unhideSubjectInGrades
} from './lib/grades-1-0-0.js';

function getMemberQueryParam() {
  try {
    const params = new URLSearchParams(window.location.search);
    const id = Number(params.get('member'));
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

function getInitialTabParam() {
  try {
    const params = new URLSearchParams(window.location.search);
    const t = params.get('tab');
    if (t === 'grades') return 'grades';
    if (t === 'documents') return 'documents';
    return 'timetable';
  } catch {
    return 'timetable';
  }
}

function defaultMemberId(base, visibleMembers) {
  if (!visibleMembers || visibleMembers.length === 0) return null;
  const fromQuery = getMemberQueryParam();
  if (fromQuery && visibleMembers.some((m) => Number(m.id) === fromQuery)) {
    return fromQuery;
  }
  if (base.user?.family_role === 'child' && visibleMembers.some((m) => Number(m.id) === Number(base.user.id))) {
    return Number(base.user.id);
  }
  return Number(visibleMembers[0].id);
}

function pickPatternForMember(base, memberId, preferredPatternId = null) {
  if (!memberId) return null;
  const list = getMemberPatterns(base, memberId);
  if (list.length === 0) return null;
  if (preferredPatternId) {
    const exact = list.find((p) => Number(p.id) === Number(preferredPatternId));
    if (exact) return exact;
  }
  return list.find((p) => p.is_active) || list[0];
}

function getSubtitle(pattern) {
  const raw = String(pattern?.name || '').trim();
  const low = raw.toLowerCase();
  if (low === 'stundenplan' || low === 'timetable') return '';
  const match = raw.match(/^(?:stundenplan|timetable)\s*[·–-]\s*(.+)$/i);
  return match ? match[1].trim() : raw;
}

export async function render(container, context) {
  const signal = context?.signal;

  const state = {
    base: null,
    visibleMembers: [],
    selectedMemberId: null,
    selectedPatternId: null,
    activeTab: getInitialTabParam(),
    gradeSchoolYear: getCurrentSchoolYear(),
    gradeTerm: getDefaultTerm(),
    gradesHiddenExpanded: false,
    selectedMobileDay: Math.min(4, getTodayWeekdayPos()),
    model: null,
    suggestions: { subjects: [], teachers: [], rooms: [] },
    editMode: false,
    docsActive: [],
    docsArchived: [],
    docsArchivedLoaded: false,
    docsLoading: false,
    docsError: null,
    docScope: 'child',
    docShowArchived: false,
    docQuery: '',
    docOptions: null,
    docFolders: [],
    loading: true,
    busy: false,
    error: null,
    notice: null
  };

  let noticeTimer = null;
  let activeDialog = null;
  let resizeObserver = null;
  let fitRaf = null;

  function closeActiveDialog() {
    if (activeDialog) {
      if (activeDialog.open) activeDialog.close();
      activeDialog.remove();
      activeDialog = null;
    }
  }

  function clearTimers() {
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    if (fitRaf) {
      cancelAnimationFrame(fitRaf);
      fitRaf = null;
    }
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
  }

  if (signal) {
    signal.addEventListener('abort', () => {
      clearTimers();
      closeActiveDialog();
    }, { once: true });
  }

  function scheduleLabelFit() {
    if (fitRaf) cancelAnimationFrame(fitRaf);
    fitRaf = requestAnimationFrame(() => {
      fitRaf = null;
      if (signal?.aborted) return;
      fitSubjectLabels(container);
    });
  }

  function watchLayoutResize() {
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    if (typeof ResizeObserver === 'undefined') return;
    const bodyEl = container.querySelector('.school-body');
    if (!bodyEl) return;
    let lastWidth = Math.round(bodyEl.clientWidth);
    resizeObserver = new ResizeObserver(() => {
      if (signal?.aborted) return;
      const w = Math.round(bodyEl.clientWidth);
      if (w > 0 && w !== lastWidth) {
        lastWidth = w;
        scheduleLabelFit();
      }
    });
    resizeObserver.observe(bodyEl);
  }

  function updateNoticeSlot() {
    const slot = container.querySelector('[data-school-notice-slot]');
    if (!slot) return;
    slot.replaceChildren();
    if (!state.notice) return;
    const link = state.notice.link;
    slot.insertAdjacentHTML('beforeend', `
      <div class="school-notice school-notice--${esc(state.notice.tone)}" role="status">
        ${iconSvg(state.notice.tone === 'danger' ? 'info' : 'check', 16)}
        <span class="school-notice__text">${esc(state.notice.text)}</span>
        ${link ? `<a class="school-notice__link" href="${esc(link.href)}">${esc(link.label)} ${iconSvg('chevronRight', 14)}</a>` : ''}
      </div>
    `);
  }

  function showNotice(text, tone = 'info', link = null) {
    state.notice = { text, tone, link };
    if (noticeTimer) clearTimeout(noticeTimer);
    updateNoticeSlot();
    noticeTimer = setTimeout(() => {
      if (signal?.aborted) return;
      state.notice = null;
      updateNoticeSlot();
    }, link ? 6000 : 3500);
  }

  function rebuildSelectedModel() {
    if (!state.base || !state.selectedMemberId) {
      state.model = null;
      state.selectedPatternId = null;
      return;
    }
    const pattern = pickPatternForMember(state.base, state.selectedMemberId, state.selectedPatternId);
    if (!pattern) {
      state.model = null;
      state.selectedPatternId = null;
      return;
    }
    state.selectedPatternId = Number(pattern.id);
    const days = state.base.daysByPattern.get(Number(pattern.id)) || [];
    const extras = getPlanExtrasForPattern(state.base, pattern);
    state.model = buildTimetableModel(pattern, days, state.base.shiftTypeById, state.base.fields, extras);
  }

  function canWriteSelected() {
    return Boolean(state.base && canEditMember(state.base, state.selectedMemberId));
  }

  function isEditActive() {
    return Boolean(canWriteSelected() && state.model && state.editMode);
  }

  async function reload(keepMemberId = true, { silent = false } = {}) {
    if (!silent) {
      state.loading = true;
      state.error = null;
      renderView();
    }

    try {
      const base = await loadBaseData();
      if (signal?.aborted) return;

      state.base = base;
      state.visibleMembers = getVisibleSchoolMembers(base);
      await refreshSchoolDocs({ includeArchived: state.docShowArchived, silent: true });
      state.error = null;
      state.suggestions = collectSuggestions(
        base.schoolPatterns,
        base.daysByPattern,
        base.shiftTypeById,
        base.fields,
        base.subjectColors
      );

      if (
        !keepMemberId ||
        !state.selectedMemberId ||
        !state.visibleMembers.some((m) => Number(m.id) === Number(state.selectedMemberId))
      ) {
        state.selectedMemberId = defaultMemberId(base, state.visibleMembers);
      }

      rebuildSelectedModel();
    } catch (err) {
      if (signal?.aborted) return;
      if (silent) {
        showNotice(err?.message || tr('common.refresh_failed'), 'danger');
      } else {
        state.error = err?.message || tr('err.load_timetables');
      }
    } finally {
      if (!signal?.aborted) {
        state.loading = false;
        renderView();
      }
    }
  }

  function openDialog({ title, bodyHtml, footerHtml, onMount }) {
    closeActiveDialog();

    const dialog = document.createElement('dialog');
    dialog.className = 'school-dialog';
    dialog.setAttribute('aria-modal', 'true');
    dialog.insertAdjacentHTML('beforeend', `
      <div class="school-dialog__panel">
        <div class="school-dialog__header">
          <h2 class="school-dialog__title">${esc(title)}</h2>
          <button type="button" class="btn btn--icon btn--secondary school-dialog__close" data-dialog-close aria-label="${esc(tr('common.close'))}">
            ${iconSvg('x', 18)}
          </button>
        </div>
        <div class="school-dialog__body">${bodyHtml}</div>
        <div class="school-dialog__footer">${footerHtml}</div>
      </div>
    `);

    document.body.appendChild(dialog);
    activeDialog = dialog;

    const close = () => {
      if (dialog.open) dialog.close();
      dialog.remove();
      if (activeDialog === dialog) activeDialog = null;
    };

    dialog.addEventListener('click', (e) => {
      if (e.target === dialog || e.target.closest('[data-dialog-close]')) {
        close();
      }
    }, { signal });

    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      close();
    }, { signal });

    dialog.showModal();
    if (typeof onMount === 'function') {
      onMount(dialog, close);
    }
  }

  function openCreatePlanDialog({ isNewTerm = false } = {}) {
    const member = state.visibleMembers.find((m) => Number(m.id) === Number(state.selectedMemberId));
    const memberName = member?.display_name || tr('common.child');
    const defs = getDefaults(state.base);

    const ownPatterns = getMemberPatterns(state.base, state.selectedMemberId);
    const hasOwnPlan = ownPatterns.length > 0;

    // Suggest next school year / term when creating a new term for a child that already has a plan
    let suggestedYear = getCurrentSchoolYear();
    let suggestedTerm = getDefaultTerm();
    if (isNewTerm && state.model?.pattern) {
      const curMeta = getPatternTermMeta(state.base, state.model.pattern);
      if (curMeta?.y && parseSchoolYearStart(curMeta.y)) {
        const yStart = parseSchoolYearStart(curMeta.y);
        if (curMeta.t === 1) {
          suggestedYear = curMeta.y;
          suggestedTerm = 2;
        } else if (curMeta.t === 2) {
          suggestedYear = formatSchoolYear(yStart + 1);
          suggestedTerm = 1;
        } else {
          suggestedYear = curMeta.y;
          suggestedTerm = suggestedTerm === 1 ? 2 : 1;
        }
      }
    }

    // Build source template options: own timetables first, then other children's timetables
    const memberById = new Map((state.base?.members || []).map((m) => [Number(m.id), m]));
    const sourceOptions = [];
    for (const p of ownPatterns) {
      sourceOptions.push({
        id: Number(p.id),
        isOwn: true,
        label: tr('dlg.create_plan.source_own', { label: getPatternDisplayLabel(state.base, p) })
      });
    }
    for (const p of (state.base?.schoolPatterns || [])) {
      if (Number(p.user_id) === Number(state.selectedMemberId)) continue;
      const owner = memberById.get(Number(p.user_id));
      const ownerName = owner?.display_name || tr('common.child');
      sourceOptions.push({
        id: Number(p.id),
        isOwn: false,
        label: tr('dlg.create_plan.source_other', {
          member: ownerName,
          label: getPatternDisplayLabel(state.base, p)
        })
      });
    }

    const hasSourceTemplates = sourceOptions.length > 0;
    const defaultSourceId = state.model?.pattern?.id
      ? Number(state.model.pattern.id)
      : (sourceOptions[0]?.id || null);
    const defaultMode = hasOwnPlan ? 'copy_full' : (hasSourceTemplates ? 'copy_grid' : 'fresh');

    openDialog({
      title: isNewTerm
        ? tr('dlg.create_plan.new_term_title', { name: memberName })
        : tr('dlg.create_plan.title', { name: memberName }),
      bodyHtml: `
        <form id="school-create-form" class="school-form" novalidate>
          <div class="school-form-pair">
            <div class="form-group">
              <label class="form-label" for="school-plan-year">${esc(tr('dlg.create_plan.school_year'))}</label>
              <input id="school-plan-year" name="schoolYear" type="text" class="form-input" maxlength="7" value="${esc(suggestedYear)}" placeholder="2026/27">
            </div>
            <div class="form-group">
              <label class="form-label" for="school-plan-term">${esc(tr('dlg.create_plan.term'))}</label>
              <select id="school-plan-term" name="term" class="form-input">
                <option value="1" ${suggestedTerm === 1 ? 'selected' : ''}>${esc(tr('grades.term_1'))}</option>
                <option value="2" ${suggestedTerm === 2 ? 'selected' : ''}>${esc(tr('grades.term_2'))}</option>
              </select>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="school-plan-sub">${esc(tr('dlg.create_plan.subtitle'))}</label>
            <input id="school-plan-sub" name="subtitle" type="text" class="form-input" maxlength="120" placeholder="${esc(tr('dlg.create_plan.subtitle_ph'))}">
          </div>

          ${hasSourceTemplates ? `
            <div class="form-group">
              <span class="form-label">${esc(tr('dlg.create_plan.mode_label'))}</span>
              <div class="school-radio-stack" role="radiogroup" aria-label="${esc(tr('dlg.create_plan.mode_label'))}">
                <label class="school-radio-card ${defaultMode === 'copy_full' ? 'is-selected' : ''}">
                  <input type="radio" name="templateMode" value="copy_full" ${defaultMode === 'copy_full' ? 'checked' : ''}>
                  <span class="school-radio-card__text">
                    <strong>${esc(tr('dlg.create_plan.mode_copy_full'))}</strong>
                    <span class="school-hint">${esc(tr('dlg.create_plan.mode_copy_full_desc'))}</span>
                  </span>
                </label>
                <label class="school-radio-card ${defaultMode === 'copy_grid' ? 'is-selected' : ''}">
                  <input type="radio" name="templateMode" value="copy_grid" ${defaultMode === 'copy_grid' ? 'checked' : ''}>
                  <span class="school-radio-card__text">
                    <strong>${esc(tr('dlg.create_plan.mode_copy_grid'))}</strong>
                    <span class="school-hint">${esc(tr('dlg.create_plan.mode_copy_grid_desc'))}</span>
                  </span>
                </label>
                <label class="school-radio-card ${defaultMode === 'fresh' ? 'is-selected' : ''}">
                  <input type="radio" name="templateMode" value="fresh" ${defaultMode === 'fresh' ? 'checked' : ''}>
                  <span class="school-radio-card__text">
                    <strong>${esc(tr('dlg.create_plan.mode_fresh'))}</strong>
                    <span class="school-hint">${esc(tr('dlg.create_plan.mode_fresh_desc'))}</span>
                  </span>
                </label>
              </div>
            </div>

            <div class="form-group" data-plan-source-wrap ${defaultMode === 'fresh' ? 'hidden' : ''}>
              <label class="form-label" for="school-plan-source">${esc(tr('dlg.create_plan.source_label'))}</label>
              <select id="school-plan-source" name="sourcePatternId" class="form-input">
                ${sourceOptions.map((opt) => `
                  <option value="${opt.id}" ${opt.id === defaultSourceId ? 'selected' : ''}>${esc(opt.label)}</option>
                `).join('')}
              </select>
            </div>
          ` : '<input type="hidden" name="templateMode" value="fresh">'}

          <label class="school-switch-row" data-plan-default-grid-wrap ${defaultMode !== 'fresh' ? 'hidden' : ''}>
            <span class="school-switch-row__text">
              <strong>${esc(tr('dlg.create_plan.tpl_title'))}</strong>
              <span class="school-hint">${esc(tr('dlg.create_plan.tpl_hint', { minutes: defs.lessonMinutes }))}</span>
            </span>
            <input type="checkbox" name="withTemplate" class="school-toggle" checked>
          </label>

          <label class="school-switch-row">
            <span class="school-switch-row__text">
              <strong>${esc(tr('dlg.create_plan.share_title'))}</strong>
              <span class="school-hint">${esc(hasOwnPlan ? tr('dlg.create_plan.share_replace_hint') : tr('dlg.create_plan.share_hint'))}</span>
            </span>
            <input type="checkbox" name="isShared" class="school-toggle">
          </label>
          <p class="school-form-error" data-form-error hidden></p>
        </form>
      `,
      footerHtml: `
        <div class="school-dialog__footer-end">
          <button type="button" class="btn btn--secondary" data-dialog-close>${esc(tr('common.cancel'))}</button>
          <button type="submit" form="school-create-form" class="btn btn--primary">${esc(tr('common.add'))}</button>
        </div>
      `,
      onMount(dialog, close) {
        const form = dialog.querySelector('#school-create-form');
        const errEl = dialog.querySelector('[data-form-error]');
        const sourceWrap = dialog.querySelector('[data-plan-source-wrap]');
        const defaultGridWrap = dialog.querySelector('[data-plan-default-grid-wrap]');

        const syncModeUI = () => {
          const checked = dialog.querySelector('input[name="templateMode"]:checked');
          const mode = checked ? checked.value : 'fresh';
          dialog.querySelectorAll('.school-radio-card').forEach((card) => {
            const inp = card.querySelector('input[name="templateMode"]');
            card.classList.toggle('is-selected', Boolean(inp?.checked));
          });
          if (sourceWrap) sourceWrap.hidden = mode === 'fresh';
          if (defaultGridWrap) defaultGridWrap.hidden = mode !== 'fresh';
        };

        dialog.querySelectorAll('input[name="templateMode"]').forEach((r) => {
          r.addEventListener('change', syncModeUI, { signal });
        });

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          errEl.hidden = true;
          const fd = new FormData(form);
          const schoolYear = String(fd.get('schoolYear') || '').trim();
          if (schoolYear && !parseSchoolYearStart(schoolYear)) {
            errEl.textContent = tr('dlg.create_plan.err_year');
            errEl.hidden = false;
            return;
          }

          const submitBtn = dialog.querySelector('button[type="submit"]');
          submitBtn.disabled = true;

          try {
            const mode = String(fd.get('templateMode') || 'fresh');
            const sourceId = fd.get('sourcePatternId') ? Number(fd.get('sourcePatternId')) : null;
            const created = await createTimetablePattern(state.base, state.selectedMemberId, {
              schoolYear,
              term: Number(fd.get('term')) === 2 ? 2 : 1,
              subtitle: String(fd.get('subtitle') || ''),
              templateMode: mode,
              sourcePatternId: mode === 'fresh' ? null : sourceId,
              withTemplate: fd.get('withTemplate') === 'on',
              isShared: fd.get('isShared') === 'on'
            });
            close();
            if (created?.id) {
              state.selectedPatternId = Number(created.id);
            }
            state.editMode = true;
            await reload(true, { silent: true });
            showNotice(tr('dlg.create_plan.ok'));
          } catch (err) {
            errEl.textContent = err?.message || tr('dlg.create_plan.err');
            errEl.hidden = false;
            submitBtn.disabled = false;
          }
        }, { signal });
      }
    });
  }

  function suggestNextStartTime(kind) {
    const defs = getDefaults(state.base);
    const rows = state.model?.rows || [];
    if (rows.length === 0) return defs.firstStart;
    const last = rows[rows.length - 1];
    if (!isValidTime(last.endTime)) return defs.firstStart;
    if (kind === 'break') return last.endTime;
    return last.kind === 'break' ? last.endTime : addMinutes(last.endTime, 5);
  }

  function openRowDialog(kind, existingRow = null) {
    const defs = getDefaults(state.base);
    const isEdit = Boolean(existingRow);
    const isBreak = kind === 'break';
    const duration = isBreak ? defs.breakMinutes : defs.lessonMinutes;

    const initialStart = isEdit ? existingRow.startTime : suggestNextStartTime(kind);
    const initialEnd = isEdit ? existingRow.endTime : addMinutes(initialStart, duration);
    const initialTitle = isEdit
      ? existingRow.title
      : (isBreak ? defs.breakTitle : tr('tt.period_full', { n: (state.model?.rows.filter((r) => r.kind === 'lesson').length || 0) + 1 }));

    const title = isEdit
      ? (isBreak ? tr('dlg.row.edit_break') : tr('dlg.row.edit_lesson', { n: existingRow.lessonNumber }))
      : (isBreak ? tr('dlg.row.add_break') : tr('dlg.row.add_lesson'));

    openDialog({
      title,
      bodyHtml: `
        <form id="school-row-form" class="school-form" novalidate>
          ${isBreak ? `
            <div class="form-group">
              <label class="form-label" for="school-row-title">${esc(tr('dlg.row.break_title'))} <span class="school-req" aria-hidden="true">*</span></label>
              <input id="school-row-title" name="title" type="text" class="form-input" maxlength="80" required value="${esc(initialTitle)}" placeholder="${esc(tr('common.break_default'))}">
            </div>
          ` : ''}
          <div class="school-form-pair">
            <div class="form-group">
              <label class="form-label" for="school-row-start">${esc(tr('dlg.row.start'))} <span class="school-req" aria-hidden="true">*</span></label>
              <input id="school-row-start" name="startTime" type="time" class="form-input" required value="${esc(initialStart)}">
            </div>
            <div class="form-group">
              <label class="form-label" for="school-row-end">${esc(tr('dlg.row.end'))} <span class="school-req" aria-hidden="true">*</span></label>
              <input id="school-row-end" name="endTime" type="time" class="form-input" required value="${esc(initialEnd)}">
            </div>
          </div>
          <p class="school-hint">
            ${esc(tr('dlg.row.auto_hint', { minutes: isBreak ? defs.breakMinutes : defs.lessonMinutes }))}
          </p>
          <p class="school-form-error" data-form-error hidden></p>
        </form>
      `,
      footerHtml: `
        ${isEdit ? `<button type="button" class="btn btn--danger-outline school-dialog__delete" data-row-delete>${esc(tr('common.remove'))}</button>` : ''}
        <div class="school-dialog__footer-end">
          <button type="button" class="btn btn--secondary" data-dialog-close>${esc(tr('common.cancel'))}</button>
          <button type="submit" form="school-row-form" class="btn btn--primary">${esc(isEdit ? tr('common.save') : tr('common.add'))}</button>
        </div>
      `,
      onMount(dialog, close) {
        const form = dialog.querySelector('#school-row-form');
        const startInput = dialog.querySelector('#school-row-start');
        const endInput = dialog.querySelector('#school-row-end');
        const errEl = dialog.querySelector('[data-form-error]');
        let userEditedEnd = isEdit;

        endInput.addEventListener('input', () => {
          userEditedEnd = true;
        }, { signal });

        const syncEnd = () => {
          if (isValidTime(startInput.value) && !userEditedEnd) {
            endInput.value = addMinutes(startInput.value, duration);
          } else if (isValidTime(startInput.value) && (!isValidTime(endInput.value) || timeToMinutes(endInput.value) <= timeToMinutes(startInput.value))) {
            endInput.value = addMinutes(startInput.value, duration);
          }
        };

        startInput.addEventListener('change', syncEnd, { signal });
        startInput.addEventListener('input', syncEnd, { signal });

        const firstField = isBreak ? dialog.querySelector('#school-row-title') : startInput;
        firstField?.focus();

        const delBtn = dialog.querySelector('[data-row-delete]');
        if (delBtn && isEdit) {
          delBtn.addEventListener('click', async () => {
            delBtn.disabled = true;
            try {
              const nextRows = state.model.rows.filter((r) => r.key !== existingRow.key);
              await persistTimetable(state.base, state.model.pattern.id, nextRows, state.selectedMemberId);
              close();
              await reload(true, { silent: true });
              showNotice(isBreak ? tr('dlg.row.ok_deleted_break') : tr('dlg.row.ok_deleted_lesson'));
            } catch (err) {
              errEl.textContent = err?.message || tr('dlg.row.err_delete');
              errEl.hidden = false;
              delBtn.disabled = false;
            }
          }, { signal });
        }

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const submitBtn = dialog.querySelector('button[type="submit"]');
          errEl.hidden = true;

          const startVal = startInput.value;
          const endVal = endInput.value;
          const breakTitleVal = isBreak ? (dialog.querySelector('#school-row-title')?.value || '').trim() : initialTitle;

          if (isBreak && !breakTitleVal) {
            errEl.textContent = tr('dlg.row.err_title');
            errEl.hidden = false;
            return;
          }
          if (!isValidTime(startVal) || !isValidTime(endVal)) {
            errEl.textContent = tr('dlg.row.err_time');
            errEl.hidden = false;
            return;
          }
          if (timeToMinutes(endVal) <= timeToMinutes(startVal)) {
            errEl.textContent = tr('dlg.row.err_order');
            errEl.hidden = false;
            return;
          }

          submitBtn.disabled = true;
          try {
            let nextRows;
            if (isEdit) {
              nextRows = state.model.rows.map((r) =>
                r.key === existingRow.key
                  ? { ...r, title: breakTitleVal || r.title, startTime: startVal, endTime: endVal }
                  : r
              );
            } else {
              const newRow = {
                key: `new-${kind}-${Date.now()}`,
                shiftTypeId: null,
                kind,
                title: isBreak ? breakTitleVal : tr('common.lesson_word'),
                startTime: startVal,
                endTime: endVal,
                cells: { 0: null, 1: null, 2: null, 3: null, 4: null }
              };
              nextRows = [...state.model.rows, newRow];
            }

            await persistTimetable(state.base, state.model.pattern.id, nextRows, state.selectedMemberId);
            close();
            await reload(true, { silent: true });
            showNotice(isEdit ? tr('dlg.row.ok_saved') : (isBreak ? tr('dlg.row.ok_added_break') : tr('dlg.row.ok_added_lesson')));
          } catch (err) {
            errEl.textContent = err?.message || tr('common.save_failed');
            errEl.hidden = false;
            submitBtn.disabled = false;
          }
        }, { signal });
      }
    });
  }

  function collectCurrentTermSubjects() {
    const map = new Map();
    for (const r of state.model?.rows || []) {
      if (r.kind !== 'lesson') continue;
      for (let pos = 0; pos <= 4; pos += 1) {
        const c = r.cells?.[pos];
        const subj = (c?.subject || '').trim();
        const key = normalizeSubjectKey(subj);
        if (!key || map.has(key)) continue;
        map.set(key, {
          key,
          name: subj,
          color: getSubjectColor(state.base, subj),
          teacher: getChildSubjectTeacher(state.base, state.selectedMemberId, subj, state.model),
          room: getChildSubjectRoom(state.model, subj)
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, getUiLang()));
  }

  function openConfirmCellPropagateDialog({
    subject,
    oldTeacher,
    newTeacher,
    oldRoom,
    newRoom,
    teacherChanged,
    roomChanged,
    rowKey,
    dayPos,
    otherSameSubjectCount
  }) {
    const totalCount = otherSameSubjectCount + 1;
    const changeBits = [];
    if (teacherChanged) {
      changeBits.push(
        newTeacher
          ? tr('dlg.prop.change_teacher', { val: newTeacher })
          : tr('dlg.prop.change_teacher_clear')
      );
    }
    if (roomChanged) {
      changeBits.push(
        newRoom
          ? tr('dlg.prop.change_room', { val: newRoom })
          : tr('dlg.prop.change_room_clear')
      );
    }

    openDialog({
      title: tr('dlg.prop.title'),
      bodyHtml: `
        <div class="school-form">
          <p class="school-hint" style="font-size:var(--type-secondary);color:var(--color-text-primary);">
            ${esc(tr('dlg.prop.body', { subject, changes: changeBits.join(', '), count: otherSameSubjectCount }))}
          </p>
          ${teacherChanged ? `<p class="school-hint">${esc(tr('dlg.prop.hint_teacher'))}</p>` : ''}
          <p class="school-form-error" data-form-error hidden></p>
        </div>
      `,
      footerHtml: `
        <div class="school-dialog__footer-end">
          <button type="button" class="btn btn--secondary" data-prop-only>${esc(tr('dlg.prop.only_btn'))}</button>
          <button type="button" class="btn btn--primary" data-prop-all>${esc(tr('dlg.prop.all_btn', { total: totalCount }))}</button>
        </div>
      `,
      onMount(dialog, close) {
        const errEl = dialog.querySelector('[data-form-error]');
        const onlyBtn = dialog.querySelector('[data-prop-only]');
        const allBtn = dialog.querySelector('[data-prop-all]');

        onlyBtn.addEventListener('click', async () => {
          onlyBtn.disabled = true;
          allBtn.disabled = true;
          try {
            const nextRows = state.model.rows.map((r) => {
              if (r.key !== rowKey) return r;
              return { ...r, cells: { ...r.cells, [dayPos]: { subject, teacher: newTeacher, room: newRoom } } };
            });
            await persistTimetable(state.base, state.model.pattern.id, nextRows, state.selectedMemberId);
            close();
            await reload(true, { silent: true });
            showNotice(tr('dlg.cell.ok_saved'));
          } catch (err) {
            errEl.textContent = err?.message || tr('common.save_failed');
            errEl.hidden = false;
            onlyBtn.disabled = false;
            allBtn.disabled = false;
          }
        }, { signal });

        allBtn.addEventListener('click', async () => {
          onlyBtn.disabled = true;
          allBtn.disabled = true;
          try {
            let nextRows = state.model.rows.map((r) => {
              if (r.key !== rowKey) return r;
              return { ...r, cells: { ...r.cells, [dayPos]: { subject, teacher: newTeacher, room: newRoom } } };
            });
            nextRows = updateSubjectDetailsInTimetableRows(nextRows, subject, {
              updateTeacher: teacherChanged,
              teacher: newTeacher,
              updateRoom: roomChanged,
              room: newRoom
            });
            await persistTimetable(state.base, state.model.pattern.id, nextRows, state.selectedMemberId);
            if (teacherChanged) {
              await saveChildSubjectTeacher(state.base, state.selectedMemberId, subject, newTeacher);
            }
            close();
            await reload(true, { silent: true });
            showNotice(tr('dlg.prop.ok_all', { total: totalCount, subject }));
          } catch (err) {
            errEl.textContent = err?.message || tr('common.save_failed');
            errEl.hidden = false;
            onlyBtn.disabled = false;
            allBtn.disabled = false;
          }
        }, { signal });
      }
    });
  }

  function openCellDialog(row, dayPos) {
    const dayInfo = getWeekday(dayPos);
    const existing = row.cells[dayPos] || { subject: '', teacher: '', room: '' };
    const isEdit = Boolean(existing.subject || existing.teacher || existing.room);

    const termSubjects = collectCurrentTermSubjects();
    const dlSubjects = state.suggestions.subjects.map((s) => `<option value="${esc(s)}"></option>`).join('');
    const dlTeachers = state.suggestions.teachers.map((s) => `<option value="${esc(s)}"></option>`).join('');
    const dlRooms = state.suggestions.rooms.map((s) => `<option value="${esc(s)}"></option>`).join('');

    openDialog({
      title: tr('dlg.cell.title', { day: dayInfo.full, n: row.lessonNumber, start: row.startTime, end: row.endTime }),
      bodyHtml: `
        <form id="school-cell-form" class="school-form" novalidate>
          ${termSubjects.length > 0 ? `
            <div class="form-group">
              <span class="form-label">${esc(tr('dlg.cell.existing_subjects'))}</span>
              <div class="school-quick-subjects" role="group" aria-label="${esc(tr('dlg.cell.existing_subjects'))}">
                ${termSubjects.map((s) => {
                  const selected = normalizeSubjectKey(existing.subject) === s.key;
                  const tip = s.teacher ? `${s.name} · ${s.teacher}` : s.name;
                  return `
                    <button
                      type="button"
                      class="school-quick-subj ${selected ? 'is-selected' : ''}"
                      style="--subj-color:${esc(s.color)}"
                      data-quick-subject="${esc(s.name)}"
                      title="${esc(tip)}"
                    >
                      <span class="school-quick-subj__dot"></span>
                      <span class="school-quick-subj__name">${esc(s.name)}</span>
                      ${s.teacher ? `<span class="school-quick-subj__teacher">${esc(s.teacher)}</span>` : ''}
                    </button>
                  `;
                }).join('')}
              </div>
              <p class="school-hint">${esc(tr('dlg.cell.existing_hint'))}</p>
            </div>
          ` : ''}

          <div class="form-group">
            <label class="form-label" for="school-cell-subject">${esc(tr('dlg.cell.subject'))} <span class="school-req" aria-hidden="true">*</span></label>
            <input id="school-cell-subject" name="subject" type="text" class="form-input" maxlength="120" required list="school-dl-subjects" value="${esc(existing.subject)}" placeholder="${esc(tr('dlg.cell.subject_ph'))}">
            <datalist id="school-dl-subjects">${dlSubjects}</datalist>
          </div>
          <div class="school-form-pair">
            <div class="form-group">
              <label class="form-label" for="school-cell-teacher">${esc(tr('dlg.cell.teacher'))}</label>
              <input id="school-cell-teacher" name="teacher" type="text" class="form-input" maxlength="120" list="school-dl-teachers" value="${esc(existing.teacher)}" placeholder="${esc(tr('dlg.cell.teacher_ph'))}">
              <datalist id="school-dl-teachers">${dlTeachers}</datalist>
            </div>
            <div class="form-group">
              <label class="form-label" for="school-cell-room">${esc(tr('dlg.cell.room'))}</label>
              <input id="school-cell-room" name="room" type="text" class="form-input" maxlength="80" list="school-dl-rooms" value="${esc(existing.room)}" placeholder="${esc(tr('dlg.cell.room_ph'))}">
              <datalist id="school-dl-rooms">${dlRooms}</datalist>
            </div>
          </div>
          <p class="school-hint">${esc(tr('dlg.cell.teacher_auto_hint'))}</p>
          <p class="school-form-error" data-form-error hidden></p>
        </form>
      `,
      footerHtml: `
        ${isEdit ? `<button type="button" class="btn btn--danger-outline school-dialog__delete" data-cell-clear>${esc(tr('common.remove'))}</button>` : ''}
        <div class="school-dialog__footer-end">
          <button type="button" class="btn btn--secondary" data-dialog-close>${esc(tr('common.cancel'))}</button>
          <button type="submit" form="school-cell-form" class="btn btn--primary">${esc(isEdit ? tr('common.save') : tr('common.add'))}</button>
        </div>
      `,
      onMount(dialog, close) {
        const form = dialog.querySelector('#school-cell-form');
        const subjectInput = dialog.querySelector('#school-cell-subject');
        const teacherInput = dialog.querySelector('#school-cell-teacher');
        const roomInput = dialog.querySelector('#school-cell-room');
        const errEl = dialog.querySelector('[data-form-error]');
        let userEditedTeacher = isEdit && Boolean(existing.teacher);
        let userEditedRoom = isEdit && Boolean(existing.room);

        const syncChipHighlight = () => {
          const curKey = normalizeSubjectKey(subjectInput.value);
          dialog.querySelectorAll('[data-quick-subject]').forEach((btn) => {
            btn.classList.toggle('is-selected', normalizeSubjectKey(btn.dataset.quickSubject) === curKey);
          });
        };

        const autoFillTeacherAndRoom = (subjName, { forceOverwrite = false } = {}) => {
          const defTeacher = getChildSubjectTeacher(state.base, state.selectedMemberId, subjName, state.model);
          if (forceOverwrite || !userEditedTeacher) {
            if (defTeacher || forceOverwrite) {
              teacherInput.value = defTeacher;
              userEditedTeacher = false;
            }
          }
          if (!isEdit && (forceOverwrite || !userEditedRoom)) {
            const defRoom = getChildSubjectRoom(state.model, subjName);
            if (defRoom || forceOverwrite) {
              roomInput.value = defRoom;
              userEditedRoom = false;
            }
          }
        };

        teacherInput.addEventListener('input', () => {
          userEditedTeacher = true;
        }, { signal });

        roomInput.addEventListener('input', () => {
          userEditedRoom = true;
        }, { signal });

        subjectInput.addEventListener('input', () => {
          syncChipHighlight();
          autoFillTeacherAndRoom(subjectInput.value, { forceOverwrite: false });
        }, { signal });

        dialog.querySelectorAll('[data-quick-subject]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const chosen = btn.dataset.quickSubject;
            subjectInput.value = chosen;
            syncChipHighlight();
            autoFillTeacherAndRoom(chosen, { forceOverwrite: true });
          }, { signal });
        });

        if (!isEdit && termSubjects.length === 0) subjectInput?.focus();

        const clearBtn = dialog.querySelector('[data-cell-clear]');
        if (clearBtn) {
          clearBtn.addEventListener('click', async () => {
            clearBtn.disabled = true;
            try {
              const nextRows = state.model.rows.map((r) => {
                if (r.key !== row.key) return r;
                return { ...r, cells: { ...r.cells, [dayPos]: null } };
              });
              await persistTimetable(state.base, state.model.pattern.id, nextRows, state.selectedMemberId);
              close();
              await reload(true, { silent: true });
              showNotice(tr('dlg.cell.ok_cleared'));
            } catch (err) {
              errEl.textContent = err?.message || tr('dlg.cell.err_clear');
              errEl.hidden = false;
              clearBtn.disabled = false;
            }
          }, { signal });
        }

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const submitBtn = dialog.querySelector('button[type="submit"]');
          errEl.hidden = true;

          const subject = subjectInput.value.trim();
          const teacher = teacherInput.value.trim();
          const room = roomInput.value.trim();

          if (!subject) {
            errEl.textContent = tr('dlg.cell.err_subject');
            errEl.hidden = false;
            subjectInput.focus();
            return;
          }

          const oldSubject = (existing.subject || '').trim();
          const oldTeacher = (existing.teacher || '').trim();
          const oldRoom = (existing.room || '').trim();
          const subjectChanged = Boolean(oldSubject && oldSubject !== subject);
          const teacherChanged = isEdit && !subjectChanged && oldTeacher !== teacher;
          const roomChanged = isEdit && !subjectChanged && oldRoom !== room;

          const saveSingleCell = async ({ saveTeacherAsDefaultIfEmpty = true } = {}) => {
            const nextRows = state.model.rows.map((r) => {
              if (r.key !== row.key) return r;
              return { ...r, cells: { ...r.cells, [dayPos]: { subject, teacher, room } } };
            });
            await persistTimetable(state.base, state.model.pattern.id, nextRows, state.selectedMemberId);
            if (saveTeacherAsDefaultIfEmpty && teacher) {
              const uid = Number(state.selectedMemberId);
              const sKey = normalizeSubjectKey(subject);
              const hasExplicit = Boolean(state.base?.planExtrasByUser?.get(uid)?.tm?.[sKey]);
              if (!hasExplicit) {
                await saveChildSubjectTeacher(state.base, uid, subject, teacher);
              }
            }
          };

          // Case 1: Subject renamed on an existing cell -> ALWAYS ask whether to sync with Grades & other periods
          if (subjectChanged) {
            const totalOldInTt = countSubjectInTimetable(state.model, oldSubject);
            const otherCellsInTt = Math.max(0, totalOldInTt - 1);
            close();
            openConfirmTimetableRenameDialog({
              oldSubject,
              newSubject: subject,
              teacher,
              room,
              rowKey: row.key,
              dayPos,
              otherCellsInTt
            });
            return;
          }

          // Case 2: Same subject edited, teacher or room changed -> ask whether to propagate to other slots of this subject
          if (teacherChanged || roomChanged) {
            const totalSame = countSubjectInTimetable(state.model, subject);
            const otherSameSubjectCount = Math.max(0, totalSame - 1);
            if (otherSameSubjectCount > 0) {
              close();
              openConfirmCellPropagateDialog({
                subject,
                oldTeacher,
                newTeacher: teacher,
                oldRoom,
                newRoom: room,
                teacherChanged,
                roomChanged,
                rowKey: row.key,
                dayPos,
                otherSameSubjectCount
              });
              return;
            }
          }

          submitBtn.disabled = true;
          try {
            await saveSingleCell({ saveTeacherAsDefaultIfEmpty: true });
            if (teacherChanged) {
              await saveChildSubjectTeacher(state.base, state.selectedMemberId, subject, teacher);
            }
            close();
            await reload(true, { silent: true });
            showNotice(tr('dlg.cell.ok_saved'));
          } catch (err) {
            errEl.textContent = err?.message || tr('common.save_failed');
            errEl.hidden = false;
            submitBtn.disabled = false;
          }
        }, { signal });
      }
    });
  }

  function openPlanManageDialog() {
    if (!state.model?.pattern) return;
    const pat = state.model.pattern;
    const currentSub = getSubtitle(pat);

    openDialog({
      title: tr('dlg.manage.title'),
      bodyHtml: `
        <form id="school-manage-form" class="school-form" novalidate>
          <div class="form-group">
            <label class="form-label" for="school-manage-sub">${esc(tr('dlg.create_plan.subtitle'))}</label>
            <input id="school-manage-sub" name="subtitle" type="text" class="form-input" maxlength="120" value="${esc(currentSub)}" placeholder="${esc(tr('dlg.manage.subtitle_ph'))}">
          </div>
          <label class="school-switch-row">
            <span class="school-switch-row__text">
              <strong>${esc(tr('dlg.manage.share_title'))}</strong>
              <span class="school-hint">${esc(tr('dlg.manage.share_hint'))}</span>
            </span>
            <input type="checkbox" name="isShared" class="school-toggle" ${pat.is_active ? 'checked' : ''}>
          </label>
          <button type="button" class="school-settings-link school-settings-link--btn" data-manage-new-term>
            ${iconSvg('copy', 16)}
            <span>${esc(tr('dlg.manage.new_term_link'))}</span>
            ${iconSvg('chevronRight', 15)}
          </button>
          ${state.base?.isAdmin ? `
            <a href="/settings/modules/ext/school" class="school-settings-link">
              ${iconSvg('settings', 16)}
              <span>${esc(tr('dlg.manage.settings_link'))}</span>
              ${iconSvg('chevronRight', 15)}
            </a>
          ` : ''}
          <p class="school-form-error" data-form-error hidden></p>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn--danger-outline school-dialog__delete" data-plan-delete>${esc(tr('dlg.manage.delete_btn'))}</button>
        <div class="school-dialog__footer-end">
          <button type="button" class="btn btn--secondary" data-dialog-close>${esc(tr('common.cancel'))}</button>
          <button type="submit" form="school-manage-form" class="btn btn--primary">${esc(tr('common.save'))}</button>
        </div>
      `,
      onMount(dialog, close) {
        const form = dialog.querySelector('#school-manage-form');
        const errEl = dialog.querySelector('[data-form-error]');
        const delBtn = dialog.querySelector('[data-plan-delete]');
        let confirmArmed = false;

        dialog.querySelector('a.school-settings-link')?.addEventListener('click', () => {
          close();
        }, { signal });

        dialog.querySelector('[data-manage-new-term]')?.addEventListener('click', () => {
          close();
          openCreatePlanDialog({ isNewTerm: true });
        }, { signal });

        delBtn.addEventListener('click', async () => {
          if (!confirmArmed) {
            confirmArmed = true;
            delBtn.textContent = tr('common.delete_confirm');
            return;
          }
          delBtn.disabled = true;
          try {
            await deletePattern(state.base, pat.id, state.selectedMemberId);
            close();
            state.editMode = false;
            await reload(true, { silent: true });
            showNotice(tr('dlg.manage.ok_deleted'));
          } catch (err) {
            errEl.textContent = err?.message || tr('dlg.manage.err_delete');
            errEl.hidden = false;
            delBtn.disabled = false;
          }
        }, { signal });

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const submitBtn = dialog.querySelector('button[type="submit"]');
          submitBtn.disabled = true;
          errEl.hidden = true;

          try {
            const fd = new FormData(form);
            const sub = String(fd.get('subtitle') || '').trim();
            const prefix = tr('common.pattern_prefix');
            const nextName = sub ? `${prefix} · ${sub}` : prefix;
            const nextActive = fd.get('isShared') === 'on';
            if (nextActive) {
              for (const other of getMemberPatterns(state.base, state.selectedMemberId)) {
                if (Number(other.id) !== Number(pat.id) && other.is_active) {
                  try { await updatePatternMeta(other.id, { is_active: false }); } catch { /* ignore */ }
                }
              }
            }
            await updatePatternMeta(pat.id, { name: nextName.slice(0, 200), is_active: nextActive });
            close();
            await reload(true, { silent: true });
            showNotice(nextActive ? tr('dlg.manage.ok_shared') : tr('dlg.manage.ok_private'));
          } catch (err) {
            errEl.textContent = err?.message || tr('common.save_failed');
            errEl.hidden = false;
            submitBtn.disabled = false;
          }
        }, { signal });
      }
    });
  }

  async function toggleShareQuick() {
    if (!state.model?.pattern || state.busy) return;
    state.busy = true;
    renderView();
    try {
      const nextActive = !state.model.isShared;
      if (nextActive) {
        for (const other of getMemberPatterns(state.base, state.selectedMemberId)) {
          if (Number(other.id) !== Number(state.model.pattern.id) && other.is_active) {
            try { await updatePatternMeta(other.id, { is_active: false }); } catch { /* ignore */ }
          }
        }
      }
      await updatePatternMeta(state.model.pattern.id, { is_active: nextActive });
      await reload(true, { silent: true });
      showNotice(nextActive ? tr('dlg.manage.ok_shared') : tr('dlg.manage.ok_private'));
    } catch (err) {
      showNotice(err?.message || tr('dlg.manage.err_share'), 'danger');
    } finally {
      state.busy = false;
      if (!signal?.aborted) renderView();
    }
  }

  async function refreshSchoolDocs({ includeArchived = false, silent = false } = {}) {
    if (!canReadDocuments(state.base)) {
      state.docsActive = [];
      state.docsArchived = [];
      state.docsError = null;
      return;
    }
    if (!silent) {
      state.docsLoading = true;
      state.docsError = null;
      renderView();
    }
    try {
      const active = await loadSchoolDocuments('active');
      if (signal?.aborted) return;
      state.docsActive = active;
      if (includeArchived || state.docShowArchived) {
        const archived = await loadSchoolDocuments('archived');
        if (signal?.aborted) return;
        state.docsArchived = archived;
        state.docsArchivedLoaded = true;
      }
      state.docsError = null;
    } catch (err) {
      if (signal?.aborted) return;
      state.docsError = err?.message || tr('docs.err_load');
    } finally {
      state.docsLoading = false;
      if (!silent && !signal?.aborted) {
        renderView();
      }
    }
  }

  async function ensureDocMetaLoaded() {
    if (!canReadDocuments(state.base)) return;
    const tasks = [];
    if (!state.docOptions) {
      tasks.push(
        loadDocumentOptions()
          .then((o) => { state.docOptions = o; })
          .catch(() => { state.docOptions = {}; })
      );
    }
    tasks.push(
      loadDocumentFolders()
        .then((f) => { state.docFolders = f; })
        .catch(() => { state.docFolders = []; })
    );
    await Promise.all(tasks);
  }

  function childDocCount(memberId) {
    return state.docsActive.filter((d) => Number(d.subject_user_id) === Number(memberId)).length;
  }

  function renderFolderOptions(selectedId = null) {
    const folders = state.docFolders || [];
    if (folders.length === 0) return `<option value="">${esc(tr('docs.no_folder'))}</option>`;
    const byId = new Map(folders.map((f) => [Number(f.id), f]));
    const fullPath = (f) => {
      const parts = [f.name];
      let cur = f;
      let guard = 0;
      while (cur?.parent_id && byId.has(Number(cur.parent_id)) && guard < 6) {
        cur = byId.get(Number(cur.parent_id));
        parts.unshift(cur.name);
        guard += 1;
      }
      return parts.join(' / ');
    };
    const sorted = [...folders].sort((a, b) => fullPath(a).localeCompare(fullPath(b), getUiLang()));
    return [
      `<option value="">${esc(tr('docs.no_folder'))}</option>`,
      ...sorted.map((f) =>
        `<option value="${f.id}" ${Number(selectedId) === Number(f.id) ? 'selected' : ''}>${esc(fullPath(f))}</option>`
      )
    ].join('');
  }

  function renderSubjectOptions(selectedId = null) {
    const members = state.visibleMembers || [];
    return [
      `<option value="" ${!selectedId ? 'selected' : ''}>${esc(tr('docs.general_all_children'))}</option>`,
      ...members.map((m) =>
        `<option value="${m.id}" ${Number(selectedId) === Number(m.id) ? 'selected' : ''}>${esc(m.display_name)}</option>`
      )
    ].join('');
  }

  function renderParentAssigneeChips(selectedIds) {
    const adults = getAdultCandidates(state.base);
    const selectedSet = new Set((selectedIds || []).map(Number));
    return `
      <div class="school-assignee-chips" role="group" aria-label="${esc(tr('dlg.upload.assignees_aria'))}">
        ${adults.map((m) => {
          const checked = selectedSet.has(Number(m.id));
          return `
            <label class="school-assignee-chip ${checked ? 'is-checked' : ''}">
              <input type="checkbox" name="task_assignees" value="${m.id}" ${checked ? 'checked' : ''}>
              <span class="school-avatar-dot" style="background:${esc(m.avatar_color || '#00668F')}">${esc(memberInitials(m.display_name))}</span>
              <span>${esc(m.display_name)}</span>
            </label>
          `;
        }).join('')}
      </div>
    `;
  }

  async function openUploadDocDialog() {
    if (!canWriteDocuments(state.base)) return;
    await ensureDocMetaLoaded();
    if (signal?.aborted) return;

    const maxBytes = state.docOptions?.max_file_size || 10 * 1024 * 1024;
    const allowedMimes = Array.isArray(state.docOptions?.allowed_mime_types)
      ? state.docOptions.allowed_mime_types.join(',')
      : 'application/pdf,image/png,image/jpeg,image/webp';
    const member = state.visibleMembers.find((m) => Number(m.id) === Number(state.selectedMemberId));
    const canTask = canWriteTasks(state.base);
    const defaultParents = getParentMembers(state.base);
    const defaultParentIds = defaultParents.map((p) => Number(p.id));
    const hasRestrictedParents = defaultParentIds.length > 0;

    openDialog({
      title: tr('dlg.upload.title'),
      bodyHtml: `
        <form id="school-doc-upload-form" class="school-form" novalidate>
          <div class="form-group">
            <label class="form-label" for="school-doc-file">${esc(tr('dlg.upload.file'))} <span class="school-req" aria-hidden="true">*</span></label>
            <label class="school-dropzone" for="school-doc-file" data-doc-dropzone>
              ${iconSvg('upload', 20)}
              <span class="school-dropzone__title" data-doc-filename>${esc(tr('dlg.upload.drop_title'))}</span>
              <span class="school-dropzone__hint">${esc(tr('dlg.upload.drop_hint', { size: formatFileSize(maxBytes) }))}</span>
              <input id="school-doc-file" name="file" type="file" accept="${esc(allowedMimes)}" class="school-dropzone__input" required>
            </label>
          </div>

          <div class="form-group">
            <label class="form-label" for="school-doc-name">${esc(tr('dlg.upload.name'))} <span class="school-req" aria-hidden="true">*</span></label>
            <input id="school-doc-name" name="name" type="text" class="form-input" maxlength="200" required placeholder="${esc(tr('dlg.upload.name_ph'))}">
          </div>

          <div class="school-form-pair">
            <div class="form-group">
              <label class="form-label" for="school-doc-subject">${esc(tr('dlg.upload.child'))}</label>
              <select id="school-doc-subject" name="subject_user_id" class="form-input">
                ${renderSubjectOptions(state.selectedMemberId)}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="school-doc-vis">${esc(tr('dlg.upload.vis'))}</label>
              <select id="school-doc-vis" name="visibility" class="form-input">
                <option value="family" selected>${esc(tr('vis.family'))}</option>
                ${hasRestrictedParents ? `<option value="restricted">${esc(tr('vis.parents'))}</option>` : ''}
                <option value="private">${esc(tr('vis.private'))}</option>
              </select>
            </div>
          </div>

          <div class="school-form-pair">
            <div class="form-group">
              <label class="form-label" for="school-doc-folder">${esc(tr('dlg.upload.folder'))}</label>
              <select id="school-doc-folder" name="folder_id" class="form-input">
                ${renderFolderOptions(null)}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="school-doc-expires">${esc(tr('dlg.upload.expires'))}</label>
              <input id="school-doc-expires" name="expires_at" type="date" class="form-input">
            </div>
          </div>

          <div class="form-group" data-doc-reminder-wrap hidden>
            <label class="form-label" for="school-doc-reminder">${esc(tr('dlg.upload.reminder'))}</label>
            <input id="school-doc-reminder" name="expiry_reminder_days" type="number" min="0" max="365" class="form-input" value="3">
          </div>

          <div class="form-group">
            <label class="form-label" for="school-doc-desc">${esc(tr('dlg.upload.desc'))}</label>
            <textarea id="school-doc-desc" name="description" rows="2" class="form-input" maxlength="1000" placeholder="${esc(tr('dlg.upload.desc_ph', { name: member?.display_name || '' }))}"></textarea>
          </div>

          ${canTask ? `
            <div class="school-task-box">
              <label class="school-switch-row school-task-box__toggle">
                <span class="school-switch-row__text">
                  <strong>${esc(tr('dlg.upload.task_toggle'))}</strong>
                  <span class="school-hint">${esc(tr('dlg.upload.task_hint'))}</span>
                </span>
                <input type="checkbox" name="create_task" class="school-toggle" data-toggle-create-task>
              </label>

              <div class="school-task-box__fields" data-task-fields hidden>
                <div class="school-form-pair">
                  <div class="form-group">
                    <label class="form-label" for="school-task-due">${esc(tr('dlg.upload.task_due'))}</label>
                    <input id="school-task-due" name="task_due_date" type="date" class="form-input">
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="school-task-prio">${esc(tr('dlg.upload.task_prio'))}</label>
                    <select id="school-task-prio" name="task_priority" class="form-input">
                      <option value="none">${esc(tr('dlg.upload.prio_none'))}</option>
                      <option value="medium" selected>${esc(tr('dlg.upload.prio_medium'))}</option>
                      <option value="high">${esc(tr('dlg.upload.prio_high'))}</option>
                    </select>
                  </div>
                </div>

                <div class="form-group">
                  <label class="form-label" for="school-task-title">${esc(tr('dlg.upload.task_title'))}</label>
                  <input id="school-task-title" name="task_title" type="text" class="form-input" maxlength="200" placeholder="${esc(tr('dlg.upload.task_title_ph'))}">
                </div>

                <div class="form-group">
                  <span class="form-label">${esc(tr('dlg.upload.task_assignees'))}</span>
                  ${renderParentAssigneeChips(defaultParentIds)}
                </div>

                <p class="school-hint school-hint--warn" data-private-doc-warn hidden>
                  ${esc(tr('dlg.upload.private_warn'))}
                </p>
              </div>
            </div>
          ` : ''}

          <p class="school-form-error" data-form-error hidden></p>
        </form>
      `,
      footerHtml: `
        <div class="school-dialog__footer-end">
          <button type="button" class="btn btn--secondary" data-dialog-close>${esc(tr('common.cancel'))}</button>
          <button type="submit" form="school-doc-upload-form" class="btn btn--primary">${esc(tr('dlg.upload.submit'))}</button>
        </div>
      `,
      onMount(dialog, close) {
        const form = dialog.querySelector('#school-doc-upload-form');
        const fileInput = dialog.querySelector('#school-doc-file');
        const nameInput = dialog.querySelector('#school-doc-name');
        const subjectSelect = dialog.querySelector('#school-doc-subject');
        const visSelect = dialog.querySelector('#school-doc-vis');
        const fileLabel = dialog.querySelector('[data-doc-filename]');
        const dropzone = dialog.querySelector('[data-doc-dropzone]');
        const expiresInput = dialog.querySelector('#school-doc-expires');
        const reminderWrap = dialog.querySelector('[data-doc-reminder-wrap]');
        const createTaskToggle = dialog.querySelector('[data-toggle-create-task]');
        const taskFieldsWrap = dialog.querySelector('[data-task-fields]');
        const taskTitleInput = dialog.querySelector('#school-task-title');
        const taskDueInput = dialog.querySelector('#school-task-due');
        const privateWarn = dialog.querySelector('[data-private-doc-warn]');
        const errEl = dialog.querySelector('[data-form-error]');
        let pickedFile = null;
        let userEditedTaskTitle = false;
        let userEditedTaskDue = false;

        const getSelectedChildName = () => {
          const id = Number(subjectSelect?.value || 0);
          if (!id) return '';
          const m = state.visibleMembers.find((x) => Number(x.id) === id);
          return m?.display_name || '';
        };

        const syncDefaultTaskTitle = () => {
          if (!taskTitleInput || userEditedTaskTitle) return;
          taskTitleInput.value = buildDefaultTaskTitle(nameInput.value, getSelectedChildName());
        };

        const syncPrivateWarning = () => {
          if (!privateWarn || !createTaskToggle) return;
          const checkedCount = dialog.querySelectorAll('input[name="task_assignees"]:checked').length;
          privateWarn.hidden = !(createTaskToggle.checked && visSelect.value === 'private' && checkedCount > 1);
        };

        const applyFile = (file) => {
          pickedFile = file || null;
          if (!pickedFile) {
            fileLabel.textContent = tr('dlg.upload.drop_title');
            return;
          }
          fileLabel.textContent = `${pickedFile.name} (${formatFileSize(pickedFile.size)})`;
          if (!nameInput.value.trim()) {
            nameInput.value = pickedFile.name.replace(/\.[^.]+$/, '');
            syncDefaultTaskTitle();
          }
        };

        fileInput.addEventListener('change', () => {
          applyFile(fileInput.files?.[0] || null);
        }, { signal });

        dropzone.addEventListener('dragover', (e) => {
          e.preventDefault();
          dropzone.classList.add('is-dragover');
        }, { signal });

        dropzone.addEventListener('dragleave', () => {
          dropzone.classList.remove('is-dragover');
        }, { signal });

        dropzone.addEventListener('drop', (e) => {
          e.preventDefault();
          dropzone.classList.remove('is-dragover');
          const file = e.dataTransfer?.files?.[0];
          if (file) applyFile(file);
        }, { signal });

        nameInput.addEventListener('input', syncDefaultTaskTitle, { signal });
        subjectSelect.addEventListener('change', syncDefaultTaskTitle, { signal });
        visSelect.addEventListener('change', syncPrivateWarning, { signal });

        expiresInput.addEventListener('input', () => {
          reminderWrap.hidden = !expiresInput.value;
          if (taskDueInput && !userEditedTaskDue && expiresInput.value) {
            taskDueInput.value = expiresInput.value;
          }
        }, { signal });

        if (taskTitleInput) {
          taskTitleInput.addEventListener('input', () => {
            userEditedTaskTitle = true;
          }, { signal });
        }

        if (taskDueInput) {
          taskDueInput.addEventListener('input', () => {
            userEditedTaskDue = true;
          }, { signal });
        }

        if (createTaskToggle && taskFieldsWrap) {
          createTaskToggle.addEventListener('change', () => {
            const on = createTaskToggle.checked;
            taskFieldsWrap.hidden = !on;
            if (on) {
              syncDefaultTaskTitle();
              if (taskDueInput && !taskDueInput.value && expiresInput.value) {
                taskDueInput.value = expiresInput.value;
              }
              // Suggest "Nur Eltern" if document is currently private so both parents see it
              if (hasRestrictedParents && visSelect.value === 'private') {
                visSelect.value = 'restricted';
              }
            }
            syncPrivateWarning();
          }, { signal });
        }

        dialog.querySelectorAll('input[name="task_assignees"]').forEach((chk) => {
          chk.addEventListener('change', () => {
            chk.closest('.school-assignee-chip')?.classList.toggle('is-checked', chk.checked);
            syncPrivateWarning();
          }, { signal });
        });

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          errEl.hidden = true;
          const submitBtn = dialog.querySelector('button[type="submit"]');

          if (!pickedFile) {
            errEl.textContent = tr('dlg.upload.err_no_file');
            errEl.hidden = false;
            return;
          }
          if (pickedFile.size > maxBytes) {
            errEl.textContent = tr('dlg.upload.err_too_big', { size: formatFileSize(maxBytes) });
            errEl.hidden = false;
            return;
          }
          const title = nameInput.value.trim();
          if (!title) {
            errEl.textContent = tr('dlg.upload.err_no_title');
            errEl.hidden = false;
            nameInput.focus();
            return;
          }

          const wantsTask = Boolean(createTaskToggle?.checked);
          const selectedAssignees = Array.from(dialog.querySelectorAll('input[name="task_assignees"]:checked'))
            .map((el) => Number(el.value))
            .filter((n) => Number.isInteger(n) && n > 0);

          if (wantsTask && selectedAssignees.length === 0) {
            errEl.textContent = tr('dlg.upload.err_no_parent');
            errEl.hidden = false;
            return;
          }

          submitBtn.disabled = true;
          try {
            const dataUrl = await readFileAsDataUrl(pickedFile);
            const fd = new FormData(form);
            const subjRaw = String(fd.get('subject_user_id') || '');
            const folderRaw = String(fd.get('folder_id') || '');
            const expRaw = String(fd.get('expires_at') || '');
            const remRaw = String(fd.get('expiry_reminder_days') || '');
            const vis = String(fd.get('visibility') || 'family');
            const desc = String(fd.get('description') || '');

            const restrictedIds = vis === 'restricted'
              ? (wantsTask && selectedAssignees.length > 0 ? selectedAssignees : defaultParentIds)
              : [];

            const uploadedDoc = await uploadSchoolDocument({
              name: title,
              originalName: pickedFile.name,
              contentData: dataUrl,
              description: desc,
              visibility: vis,
              allowedMemberIds: restrictedIds,
              folderId: folderRaw ? Number(folderRaw) : null,
              subjectUserId: subjRaw ? Number(subjRaw) : null,
              expiresAt: expRaw || null,
              expiryReminderDays: expRaw && remRaw !== '' ? Number(remRaw) : null
            });

            let noticeText = tr('dlg.upload.ok');
            let noticeTone = 'info';
            let noticeLink = null;

            if (wantsTask && uploadedDoc?.id) {
              try {
                const taskTitle = String(fd.get('task_title') || '').trim() || buildDefaultTaskTitle(title, getSelectedChildName());
                const taskDue = String(fd.get('task_due_date') || '').trim() || expRaw || null;
                const taskPrio = String(fd.get('task_priority') || 'medium');
                const taskResult = await createLinkedParentTask({
                  documentId: uploadedDoc.id,
                  title: taskTitle,
                  dueDate: taskDue,
                  description: desc || null,
                  assigneeIds: selectedAssignees,
                  priority: taskPrio
                });
                noticeText = taskResult.linked
                  ? tr('dlg.upload.ok_with_task')
                  : tr('dlg.upload.ok_task_nolink');
                noticeLink = { href: `/tasks?open=${taskResult.task.id}`, label: tr('dlg.upload.open_task') };
              } catch (taskErr) {
                noticeTone = 'danger';
                noticeText = tr('dlg.upload.err_task', { msg: taskErr?.message || 'Error' });
              }
            }

            close();
            await refreshSchoolDocs({ includeArchived: state.docShowArchived, silent: true });
            renderView();
            showNotice(noticeText, noticeTone, noticeLink);
          } catch (err) {
            errEl.textContent = err?.message || tr('dlg.upload.err_upload');
            errEl.hidden = false;
            submitBtn.disabled = false;
          }
        }, { signal });
      }
    });
  }

  function openCreateTaskForDocDialog(doc) {
    if (!canWriteTasks(state.base) || !doc) return;
    const defaultParents = getParentMembers(state.base);
    const defaultParentIds = defaultParents.map((p) => Number(p.id));
    const childName = doc.subject_name || '';
    const defaultTitle = buildDefaultTaskTitle(doc.name, childName);
    const defaultDue = doc.expires_at || '';

    openDialog({
      title: tr('dlg.doc_task.title'),
      bodyHtml: `
        <form id="school-doc-task-form" class="school-form" novalidate>
          <p class="school-hint">${esc(tr('dlg.doc_task.hint', { name: doc.name }))}</p>

          <div class="form-group">
            <label class="form-label" for="school-dt-title">${esc(tr('dlg.upload.task_title'))} <span class="school-req" aria-hidden="true">*</span></label>
            <input id="school-dt-title" name="task_title" type="text" class="form-input" maxlength="200" required value="${esc(defaultTitle)}">
          </div>

          <div class="school-form-pair">
            <div class="form-group">
              <label class="form-label" for="school-dt-due">${esc(tr('dlg.upload.task_due'))}</label>
              <input id="school-dt-due" name="task_due_date" type="date" class="form-input" value="${esc(defaultDue)}">
            </div>
            <div class="form-group">
              <label class="form-label" for="school-dt-prio">${esc(tr('dlg.upload.task_prio'))}</label>
              <select id="school-dt-prio" name="task_priority" class="form-input">
                <option value="none">${esc(tr('dlg.upload.prio_none'))}</option>
                <option value="medium" selected>${esc(tr('dlg.upload.prio_medium'))}</option>
                <option value="high">${esc(tr('dlg.upload.prio_high'))}</option>
              </select>
            </div>
          </div>

          <div class="form-group">
            <span class="form-label">${esc(tr('dlg.upload.task_assignees'))}</span>
            ${renderParentAssigneeChips(defaultParentIds)}
          </div>

          <div class="form-group">
            <label class="form-label" for="school-dt-desc">${esc(tr('dlg.upload.desc'))}</label>
            <textarea id="school-dt-desc" name="task_desc" rows="2" class="form-input" maxlength="1000">${esc(doc.description || '')}</textarea>
          </div>

          ${doc.visibility === 'private' ? `
            <p class="school-hint school-hint--warn">${esc(tr('dlg.doc_task.private_warn'))}</p>
          ` : ''}

          <p class="school-form-error" data-form-error hidden></p>
        </form>
      `,
      footerHtml: `
        <div class="school-dialog__footer-end">
          <button type="button" class="btn btn--secondary" data-dialog-close>${esc(tr('common.cancel'))}</button>
          <button type="submit" form="school-doc-task-form" class="btn btn--primary">${esc(tr('dlg.doc_task.submit'))}</button>
        </div>
      `,
      onMount(dialog, close) {
        const form = dialog.querySelector('#school-doc-task-form');
        const dueInput = dialog.querySelector('#school-dt-due');
        const errEl = dialog.querySelector('[data-form-error]');
        dueInput?.focus();

        dialog.querySelectorAll('input[name="task_assignees"]').forEach((chk) => {
          chk.addEventListener('change', () => {
            chk.closest('.school-assignee-chip')?.classList.toggle('is-checked', chk.checked);
          }, { signal });
        });

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          errEl.hidden = true;
          const submitBtn = dialog.querySelector('button[type="submit"]');
          const fd = new FormData(form);
          const taskTitle = String(fd.get('task_title') || '').trim();
          const selectedAssignees = Array.from(dialog.querySelectorAll('input[name="task_assignees"]:checked'))
            .map((el) => Number(el.value))
            .filter((n) => Number.isInteger(n) && n > 0);

          if (!taskTitle) {
            errEl.textContent = tr('task.err_no_title');
            errEl.hidden = false;
            return;
          }
          if (selectedAssignees.length === 0) {
            errEl.textContent = tr('dlg.doc_task.err_parent');
            errEl.hidden = false;
            return;
          }

          submitBtn.disabled = true;
          try {
            const res = await createLinkedParentTask({
              documentId: doc.id,
              title: taskTitle,
              dueDate: String(fd.get('task_due_date') || '').trim() || null,
              description: String(fd.get('task_desc') || ''),
              assigneeIds: selectedAssignees,
              priority: String(fd.get('task_priority') || 'medium')
            });
            close();
            showNotice(
              res.linked ? tr('dlg.doc_task.ok') : tr('dlg.doc_task.ok_nolink'),
              'info',
              { href: `/tasks?open=${res.task.id}`, label: tr('dlg.upload.open_task') }
            );
          } catch (err) {
            errEl.textContent = err?.message || tr('dlg.doc_task.err_create');
            errEl.hidden = false;
            submitBtn.disabled = false;
          }
        }, { signal });
      }
    });
  }

  async function openLinkExistingDocDialog() {
    if (!canWriteDocuments(state.base)) return;
    const member = state.visibleMembers.find((m) => Number(m.id) === Number(state.selectedMemberId));
    const memberName = member?.display_name || tr('common.child');

    let allDocs = [];
    try {
      allDocs = await loadAllActiveDocuments();
    } catch (err) {
      showNotice(err?.message || tr('docs.err_load'), 'danger');
      return;
    }
    if (signal?.aborted) return;

    const candidates = allDocs.filter((d) => {
      if (!canManageDocument(state.base, d)) return false;
      const alreadyHere = d.category === 'school' && Number(d.subject_user_id) === Number(state.selectedMemberId);
      return !alreadyHere;
    });

    openDialog({
      title: tr('dlg.link.title', { name: memberName }),
      bodyHtml: `
        <div class="school-form">
          <p class="school-hint">${esc(tr('dlg.link.hint', { name: memberName }))}</p>
          <div class="form-group">
            <input type="search" class="form-input" placeholder="${esc(tr('dlg.link.search_ph'))}" aria-label="${esc(tr('dlg.link.search_ph'))}" data-link-search>
          </div>
          <div class="school-link-list" data-link-list></div>
          <p class="school-form-error" data-form-error hidden></p>
        </div>
      `,
      footerHtml: `
        <div class="school-dialog__footer-end">
          <button type="button" class="btn btn--secondary" data-dialog-close>${esc(tr('common.close'))}</button>
        </div>
      `,
      onMount(dialog, close) {
        const searchInp = dialog.querySelector('[data-link-search]');
        const listEl = dialog.querySelector('[data-link-list]');
        const errEl = dialog.querySelector('[data-form-error]');

        function drawList() {
          const q = (searchInp.value || '').trim().toLowerCase();
          const filtered = candidates.filter((d) => {
            if (!q) return true;
            const hay = [d.name, d.description, d.folder_name, d.original_name].filter(Boolean).join(' ').toLowerCase();
            return hay.includes(q);
          }).slice(0, 40);

          listEl.replaceChildren();
          if (filtered.length === 0) {
            listEl.insertAdjacentHTML('beforeend', `<p class="school-hint" style="padding:var(--space-3);text-align:center;">${esc(tr('dlg.link.empty'))}</p>`);
            return;
          }

          listEl.insertAdjacentHTML('beforeend', filtered.map((d) => {
            const meta = [formatDateDE(d.created_at), d.folder_name, d.subject_name].filter(Boolean).join(' · ');
            return `
              <button type="button" class="school-link-item" data-pick-doc-id="${d.id}">
                <span class="school-link-item__icon">${iconSvg(docTypeKind(d) === 'image' ? 'fileImage' : 'fileText', 16)}</span>
                <span class="school-link-item__main">
                  <span class="school-link-item__name">${esc(d.name)}</span>
                  ${meta ? `<span class="school-link-item__meta">${esc(meta)}</span>` : ''}
                </span>
                <span class="school-link-item__act">${esc(tr('dlg.link.act'))}</span>
              </button>
            `;
          }).join(''));
        }

        searchInp.addEventListener('input', drawList, { signal });
        listEl.addEventListener('click', async (e) => {
          const btn = e.target.closest('[data-pick-doc-id]');
          if (!btn) return;
          const doc = candidates.find((d) => Number(d.id) === Number(btn.dataset.pickDocId));
          if (!doc) return;
          btn.disabled = true;
          errEl.hidden = true;
          try {
            await updateSchoolDocument(doc, {
              category: 'school',
              subject_user_id: Number(state.selectedMemberId)
            });
            close();
            await refreshSchoolDocs({ includeArchived: state.docShowArchived, silent: true });
            renderView();
            showNotice(tr('dlg.link.ok', { doc: doc.name, name: memberName }));
          } catch (err) {
            errEl.textContent = err?.message || tr('dlg.link.err');
            errEl.hidden = false;
            btn.disabled = false;
          }
        }, { signal });

        drawList();
        searchInp.focus();
      }
    });
  }

  async function openEditDocDialog(doc) {
    if (!canManageDocument(state.base, doc)) return;
    await ensureDocMetaLoaded();
    if (signal?.aborted) return;

    const defaultParentIds = getParentMembers(state.base).map((p) => Number(p.id));
    const hasRestrictedParents = defaultParentIds.length > 0;

    openDialog({
      title: tr('dlg.edit_doc.title'),
      bodyHtml: `
        <form id="school-doc-edit-form" class="school-form" novalidate>
          <div class="form-group">
            <label class="form-label" for="school-doc-edit-name">${esc(tr('dlg.upload.name'))} <span class="school-req" aria-hidden="true">*</span></label>
            <input id="school-doc-edit-name" name="name" type="text" class="form-input" maxlength="200" required value="${esc(doc.name || '')}">
          </div>

          <div class="school-form-pair">
            <div class="form-group">
              <label class="form-label" for="school-doc-edit-subject">${esc(tr('dlg.upload.child'))}</label>
              <select id="school-doc-edit-subject" name="subject_user_id" class="form-input">
                ${renderSubjectOptions(doc.subject_user_id)}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="school-doc-edit-vis">${esc(tr('dlg.edit_doc.vis'))}</label>
              <select id="school-doc-edit-vis" name="visibility" class="form-input">
                <option value="family" ${doc.visibility === 'family' ? 'selected' : ''}>${esc(tr('vis.family'))}</option>
                ${hasRestrictedParents || doc.visibility === 'restricted' ? `<option value="restricted" ${doc.visibility === 'restricted' ? 'selected' : ''}>${esc(tr('vis.parents'))}</option>` : ''}
                <option value="private" ${doc.visibility === 'private' ? 'selected' : ''}>${esc(tr('vis.private'))}</option>
              </select>
            </div>
          </div>

          <div class="school-form-pair">
            <div class="form-group">
              <label class="form-label" for="school-doc-edit-folder">${esc(tr('dlg.upload.folder'))}</label>
              <select id="school-doc-edit-folder" name="folder_id" class="form-input">
                ${renderFolderOptions(doc.folder_id)}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="school-doc-edit-expires">${esc(tr('dlg.edit_doc.expires'))}</label>
              <input id="school-doc-edit-expires" name="expires_at" type="date" class="form-input" value="${esc(doc.expires_at || '')}">
            </div>
          </div>

          <div class="form-group" data-doc-edit-rem-wrap ${doc.expires_at ? '' : 'hidden'}>
            <label class="form-label" for="school-doc-edit-reminder">${esc(tr('dlg.edit_doc.reminder'))}</label>
            <input id="school-doc-edit-reminder" name="expiry_reminder_days" type="number" min="0" max="365" class="form-input" value="${doc.expiry_reminder_days != null ? esc(String(doc.expiry_reminder_days)) : ''}" placeholder="${esc(tr('dlg.edit_doc.reminder_ph'))}">
          </div>

          <div class="form-group">
            <label class="form-label" for="school-doc-edit-desc">${esc(tr('dlg.edit_doc.desc'))}</label>
            <textarea id="school-doc-edit-desc" name="description" rows="2" class="form-input" maxlength="1000">${esc(doc.description || '')}</textarea>
          </div>

          <p class="school-form-error" data-form-error hidden></p>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn--danger-outline school-dialog__delete" data-doc-delete>${esc(tr('common.delete'))}</button>
        <div class="school-dialog__footer-end">
          <button type="button" class="btn btn--secondary" data-dialog-close>${esc(tr('common.cancel'))}</button>
          <button type="submit" form="school-doc-edit-form" class="btn btn--primary">${esc(tr('common.save'))}</button>
        </div>
      `,
      onMount(dialog, close) {
        const form = dialog.querySelector('#school-doc-edit-form');
        const expiresInput = dialog.querySelector('#school-doc-edit-expires');
        const remWrap = dialog.querySelector('[data-doc-edit-rem-wrap]');
        const errEl = dialog.querySelector('[data-form-error]');
        const delBtn = dialog.querySelector('[data-doc-delete]');
        let confirmArmed = false;

        expiresInput.addEventListener('input', () => {
          remWrap.hidden = !expiresInput.value;
        }, { signal });

        delBtn.addEventListener('click', async () => {
          if (!confirmArmed) {
            confirmArmed = true;
            delBtn.textContent = tr('common.delete_confirm');
            return;
          }
          delBtn.disabled = true;
          try {
            await deleteSchoolDocument(doc.id);
            close();
            await refreshSchoolDocs({ includeArchived: state.docShowArchived, silent: true });
            renderView();
            showNotice(tr('dlg.edit_doc.ok_deleted'));
          } catch (err) {
            errEl.textContent = err?.message || tr('dlg.edit_doc.err_delete');
            errEl.hidden = false;
            delBtn.disabled = false;
          }
        }, { signal });

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          errEl.hidden = true;
          const submitBtn = dialog.querySelector('button[type="submit"]');
          const fd = new FormData(form);
          const name = String(fd.get('name') || '').trim();
          if (!name) {
            errEl.textContent = tr('dlg.edit_doc.err_title');
            errEl.hidden = false;
            return;
          }

          submitBtn.disabled = true;
          try {
            const subjRaw = String(fd.get('subject_user_id') || '');
            const folderRaw = String(fd.get('folder_id') || '');
            const expRaw = String(fd.get('expires_at') || '');
            const remRaw = String(fd.get('expiry_reminder_days') || '');
            const nextVis = String(fd.get('visibility') || doc.visibility || 'family');
            const nextAllowed = nextVis === 'restricted'
              ? (doc.visibility === 'restricted' && doc.allowed_member_ids?.length > 0 ? doc.allowed_member_ids : defaultParentIds)
              : [];

            await updateSchoolDocument(doc, {
              name,
              description: String(fd.get('description') || ''),
              visibility: nextVis,
              allowed_member_ids: nextAllowed,
              folder_id: folderRaw ? Number(folderRaw) : null,
              subject_user_id: subjRaw ? Number(subjRaw) : null,
              expires_at: expRaw || null,
              expiry_reminder_days: expRaw && remRaw !== '' ? Number(remRaw) : null
            });

            close();
            await refreshSchoolDocs({ includeArchived: state.docShowArchived, silent: true });
            renderView();
            showNotice(tr('dlg.edit_doc.ok_saved'));
          } catch (err) {
            errEl.textContent = err?.message || tr('dlg.edit_doc.err_save');
            errEl.hidden = false;
            submitBtn.disabled = false;
          }
        }, { signal });
      }
    });
  }

  function openPreviewDocDialog(doc) {
    const kind = docTypeKind(doc);
    const previewUrl = `/api/v1/documents/${doc.id}/preview`;
    const downloadUrl = `/api/v1/documents/${doc.id}/download`;
    const docsAppUrl = `/documents?open=${doc.id}`;
    const canManage = canManageDocument(state.base, doc);
    const canTask = canWriteTasks(state.base);
    const expiry = expiryBadgeInfo(doc);
    const isArchived = doc.status === 'archived';

    const metaBits = [
      formatDateDE(doc.created_at),
      formatFileSize(doc.file_size),
      doc.folder_name ? tr('dlg.preview.folder', { name: doc.folder_name }) : '',
      doc.subject_name ? tr('dlg.preview.child', { name: doc.subject_name }) : tr('dlg.preview.general'),
      visibilityLabel(doc.visibility),
      doc.storage_backend === 'dms' ? 'DMS' : ''
    ].filter(Boolean);

    let previewHtml = '';
    if (kind === 'image') {
      previewHtml = `<div class="school-doc-preview__stage"><img src="${esc(previewUrl)}" alt="${esc(doc.name)}" class="school-doc-preview__img"></div>`;
    } else if (kind === 'pdf') {
      previewHtml = `
        <div class="school-doc-preview__stage school-doc-preview__stage--pdf">
          <iframe src="${esc(previewUrl)}" title="${esc(doc.name)}" class="school-doc-preview__frame"></iframe>
        </div>
        <p class="school-hint">${esc(tr('dlg.preview.ios_tip'))}</p>
      `;
    } else {
      previewHtml = `
        <div class="school-doc-preview__fallback">
          ${iconSvg('fileText', 28)}
          <span>${esc(tr('dlg.preview.unsupported', { mime: doc.mime_type || tr('dlg.preview.file_fallback') }))}</span>
        </div>
      `;
    }

    openDialog({
      title: doc.name,
      bodyHtml: `
        <div class="school-doc-preview">
          <div class="school-doc-preview__meta">
            <span>${esc(metaBits.join(' · '))}</span>
            ${expiry ? `<span class="school-doc-expiry school-doc-expiry--${esc(expiry.tone)}">${esc(expiry.text)}</span>` : ''}
          </div>
          ${doc.description ? `<p class="school-doc-preview__desc">${esc(doc.description)}</p>` : ''}
          ${previewHtml}
          <p class="school-form-error" data-form-error hidden></p>
        </div>
      `,
      footerHtml: `
        <div class="school-doc-preview__actions-start">
          ${canManage ? `
            <button type="button" class="btn btn--secondary btn--sm" data-preview-archive>
              ${iconSvg('archive', 15)}
              <span>${esc(isArchived ? tr('dlg.preview.restore') : tr('dlg.preview.archive'))}</span>
            </button>
          ` : ''}
          ${canTask ? `
            <button type="button" class="btn btn--secondary btn--sm" data-preview-create-task>
              ${iconSvg('checkSquare', 15)}
              <span>${esc(tr('dlg.preview.create_task'))}</span>
            </button>
          ` : ''}
        </div>
        <div class="school-dialog__footer-end">
          <a href="${esc(downloadUrl)}" class="btn btn--secondary btn--sm" download>
            ${iconSvg('download', 15)}
            <span>${esc(tr('dlg.preview.download'))}</span>
          </a>
          <a href="${esc(docsAppUrl)}" class="btn btn--secondary btn--sm" data-preview-open-app>
            ${iconSvg('externalLink', 15)}
            <span>${esc(tr('dlg.preview.in_docs'))}</span>
          </a>
          ${canManage ? `
            <button type="button" class="btn btn--primary btn--sm" data-preview-edit>
              ${iconSvg('edit', 15)}
              <span>${esc(tr('common.edit'))}</span>
            </button>
          ` : ''}
        </div>
      `,
      onMount(dialog, close) {
        dialog.classList.add('school-dialog--wide');
        const errEl = dialog.querySelector('[data-form-error]');

        dialog.querySelector('[data-preview-open-app]')?.addEventListener('click', () => {
          close();
        }, { signal });

        dialog.querySelector('[data-preview-edit]')?.addEventListener('click', () => {
          close();
          openEditDocDialog(doc);
        }, { signal });

        dialog.querySelector('[data-preview-create-task]')?.addEventListener('click', () => {
          close();
          openCreateTaskForDocDialog(doc);
        }, { signal });

        dialog.querySelector('[data-preview-archive]')?.addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true;
          try {
            await archiveSchoolDocument(doc.id, !isArchived);
            close();
            await refreshSchoolDocs({ includeArchived: true, silent: true });
            renderView();
            showNotice(isArchived ? tr('dlg.preview.ok_restored') : tr('dlg.preview.ok_archived'));
          } catch (err) {
            errEl.textContent = err?.message || tr('dlg.preview.err_action');
            errEl.hidden = false;
            btn.disabled = false;
          }
        }, { signal });
      }
    });
  }

  function openConfirmTimetableRenameDialog({
    oldSubject,
    newSubject,
    teacher,
    room,
    rowKey,
    dayPos,
    otherCellsInTt
  }) {
    const member = state.visibleMembers.find((m) => Number(m.id) === Number(state.selectedMemberId));
    const memberName = member?.display_name || tr('common.child');

    openDialog({
      title: tr('dlg.rename_tt.title'),
      bodyHtml: `
        <div class="school-form">
          <p class="school-hint" style="font-size:var(--type-secondary);color:var(--color-text-primary);">
            ${esc(tr('dlg.rename_tt.body', { old: oldSubject, new: newSubject, name: memberName }))}
          </p>
          ${otherCellsInTt > 0 ? `
            <label class="school-switch-row">
              <span class="school-switch-row__text">
                <strong>${esc(tr('dlg.rename_tt.all_title', { count: otherCellsInTt }))}</strong>
                <span class="school-hint">${esc(tr('dlg.rename_tt.all_hint', { old: oldSubject, new: newSubject, name: memberName }))}</span>
              </span>
              <input type="checkbox" class="school-toggle" data-rename-all-tt checked>
            </label>
          ` : ''}
          <p class="school-hint">
            ${esc(tr('dlg.rename_tt.hint', { old: oldSubject }))}
          </p>
          <p class="school-form-error" data-form-error hidden></p>
        </div>
      `,
      footerHtml: `
        <div class="school-dialog__footer-end">
          <button type="button" class="btn btn--secondary" data-rename-only-cell>${esc(tr('dlg.rename_tt.only_btn'))}</button>
          <button type="button" class="btn btn--primary" data-rename-with-grades>${esc(tr('dlg.rename_tt.both_btn'))}</button>
        </div>
      `,
      onMount(dialog, close) {
        const errEl = dialog.querySelector('[data-form-error]');
        const onlyBtn = dialog.querySelector('[data-rename-only-cell]');
        const bothBtn = dialog.querySelector('[data-rename-with-grades]');
        const allTtChk = dialog.querySelector('[data-rename-all-tt]');

        onlyBtn.addEventListener('click', async () => {
          onlyBtn.disabled = true;
          bothBtn.disabled = true;
          try {
            const nextRows = state.model.rows.map((r) => {
              if (r.key !== rowKey) return r;
              return { ...r, cells: { ...r.cells, [dayPos]: { subject: newSubject, teacher, room } } };
            });
            await persistTimetable(state.base, state.model.pattern.id, nextRows, state.selectedMemberId);
            close();
            await reload(true, { silent: true });
            showNotice(tr('dlg.cell.ok_saved'));
          } catch (err) {
            errEl.textContent = err?.message || tr('common.save_failed');
            errEl.hidden = false;
            onlyBtn.disabled = false;
            bothBtn.disabled = false;
          }
        }, { signal });

        bothBtn.addEventListener('click', async () => {
          onlyBtn.disabled = true;
          bothBtn.disabled = true;
          try {
            let nextRows = state.model.rows.map((r) => {
              if (r.key !== rowKey) return r;
              return { ...r, cells: { ...r.cells, [dayPos]: { subject: newSubject, teacher, room } } };
            });
            const renameAllTt = Boolean(allTtChk?.checked);
            if (renameAllTt) {
              nextRows = renameSubjectInTimetableRows(nextRows, oldSubject, newSubject);
            }
            await persistTimetable(state.base, state.model.pattern.id, nextRows, state.selectedMemberId);
            await renameSubjectInChildGrades(
              state.base,
              state.selectedMemberId,
              state.gradeSchoolYear,
              oldSubject,
              newSubject,
              { hideOldInActive: !renameAllTt && otherCellsInTt > 0 }
            );
            await renameChildSubjectTeacher(state.base, state.selectedMemberId, oldSubject, newSubject);
            if (teacher) {
              await saveChildSubjectTeacher(state.base, state.selectedMemberId, newSubject, teacher);
            }
            await copyCustomSubjectColorIfPresent(state.base, oldSubject, newSubject);
            close();
            await reload(true, { silent: true });
            showNotice(tr('dlg.rename_tt.ok', { old: oldSubject, new: newSubject }));
          } catch (err) {
            errEl.textContent = err?.message || tr('dlg.rename_tt.err');
            errEl.hidden = false;
            onlyBtn.disabled = false;
            bothBtn.disabled = false;
          }
        }, { signal });
      }
    });
  }

  function openGradeDialog({ subjectName = '', existingGrade = null } = {}) {
    if (!canWriteSelected()) return;
    const isEdit = Boolean(existingGrade);
    const gm = buildGradesViewModel(
      state.base,
      state.selectedMemberId,
      state.gradeSchoolYear,
      state.model,
      state.gradeTerm
    );
    const activeTerm = state.gradeTerm === 'all' ? getDefaultTerm() : Number(state.gradeTerm);
    const initialTerm = isEdit ? Number(existingGrade.t) : activeTerm;
    const initialGrade = isEdit ? existingGrade.g : '';
    const initialDate = isEdit ? (existingGrade.d || '') : todayIsoDate();
    const initialLabel = isEdit ? (existingGrade.l || '') : '';
    const initialKind = isEdit ? (existingGrade.k || 'ka') : 'ka';
    const initialNote = isEdit ? (existingGrade.m || '') : '';
    const initialSubject = subjectName || gm.subjects[0]?.name || '';

    const subjectChoices = gm.subjects.map((s) => s.name);
    if (initialSubject && !subjectChoices.some((x) => normalizeSubjectKey(x) === normalizeSubjectKey(initialSubject))) {
      subjectChoices.unshift(initialSubject);
    }

    openDialog({
      title: isEdit
        ? tr('dlg.grade.edit_title', { subject: initialSubject })
        : (subjectName ? tr('dlg.grade.add_for_title', { subject: subjectName }) : tr('dlg.grade.add_title')),
      bodyHtml: `
        <form id="school-grade-form" class="school-form" novalidate>
          ${!isEdit && !subjectName ? `
            <div class="form-group">
              <label class="form-label" for="school-gr-subj">${esc(tr('dlg.grade.subject'))} <span class="school-req" aria-hidden="true">*</span></label>
              <select id="school-gr-subj" name="subject" class="form-input" required>
                ${subjectChoices.map((s) => `<option value="${esc(s)}" ${s === initialSubject ? 'selected' : ''}>${esc(s)}</option>`).join('')}
              </select>
            </div>
          ` : `<input type="hidden" name="subject" value="${esc(initialSubject)}">`}

          <div class="form-group">
            <label class="form-label" for="school-gr-val">${esc(tr('dlg.grade.grade'))} <span class="school-req" aria-hidden="true">*</span></label>
            <div class="school-grade-picker" role="group" aria-label="${esc(tr('dlg.grade.quick_aria'))}">
              ${GRADE_PRESETS.map((g) => `
                <button
                  type="button"
                  class="school-grade-btn school-grade-btn--${gradeTone(g)} ${initialGrade === g ? 'is-selected' : ''}"
                  data-pick-grade="${esc(g)}"
                >${esc(g)}</button>
              `).join('')}
            </div>
            <input
              id="school-gr-val"
              name="grade"
              type="text"
              class="form-input"
              maxlength="10"
              required
              value="${esc(initialGrade)}"
              placeholder="${esc(tr('dlg.grade.grade_ph'))}"
              style="margin-top:var(--space-2);"
            >
          </div>

          <div class="school-form-pair">
            <div class="form-group">
              <label class="form-label" for="school-gr-term">${esc(tr('dlg.grade.term'))}</label>
              <select id="school-gr-term" name="term" class="form-input">
                <option value="1" ${initialTerm === 1 ? 'selected' : ''}>${esc(tr('grades.term_1'))}</option>
                <option value="2" ${initialTerm === 2 ? 'selected' : ''}>${esc(tr('grades.term_2'))}</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="school-gr-date">${esc(tr('dlg.grade.date'))}</label>
              <input id="school-gr-date" name="date" type="date" class="form-input" value="${esc(initialDate)}">
            </div>
          </div>

          <div class="school-form-pair">
            <div class="form-group">
              <label class="form-label" for="school-gr-kind">${esc(tr('dlg.grade.kind'))}</label>
              <select id="school-gr-kind" name="kind" class="form-input">
                ${GRADE_KINDS.map((k) => `<option value="${esc(k.key)}" ${initialKind === k.key ? 'selected' : ''}>${esc(gradeKindLabel(k.key))}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="school-gr-label">${esc(tr('dlg.grade.label'))}</label>
              <input id="school-gr-label" name="label" type="text" class="form-input" maxlength="80" value="${esc(initialLabel)}" placeholder="${esc(tr('dlg.grade.label_ph'))}">
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="school-gr-note">${esc(tr('dlg.grade.memo'))}</label>
            <input id="school-gr-note" name="memo" type="text" class="form-input" maxlength="160" value="${esc(initialNote)}" placeholder="${esc(tr('dlg.grade.memo_ph'))}">
          </div>

          <p class="school-form-error" data-form-error hidden></p>
        </form>
      `,
      footerHtml: `
        ${isEdit ? `<button type="button" class="btn btn--danger-outline school-dialog__delete" data-grade-delete>${esc(tr('common.delete'))}</button>` : ''}
        <div class="school-dialog__footer-end">
          <button type="button" class="btn btn--secondary" data-dialog-close>${esc(tr('common.cancel'))}</button>
          <button type="submit" form="school-grade-form" class="btn btn--primary">${esc(isEdit ? tr('common.save') : tr('common.add'))}</button>
        </div>
      `,
      onMount(dialog, close) {
        const form = dialog.querySelector('#school-grade-form');
        const gradeInput = dialog.querySelector('#school-gr-val');
        const errEl = dialog.querySelector('[data-form-error]');

        const syncQuickBtns = () => {
          const val = gradeInput.value.trim();
          dialog.querySelectorAll('[data-pick-grade]').forEach((b) => {
            b.classList.toggle('is-selected', b.dataset.pickGrade === val);
          });
        };

        dialog.querySelectorAll('[data-pick-grade]').forEach((b) => {
          b.addEventListener('click', () => {
            gradeInput.value = b.dataset.pickGrade;
            syncQuickBtns();
          }, { signal });
        });

        gradeInput.addEventListener('input', syncQuickBtns, { signal });

        const delBtn = dialog.querySelector('[data-grade-delete]');
        if (delBtn && isEdit) {
          delBtn.addEventListener('click', async () => {
            delBtn.disabled = true;
            try {
              const yd = getStoredYearData(state.base, state.selectedMemberId, state.gradeSchoolYear);
              const subjRec = yd.s.find((x) => normalizeSubjectKey(x.n) === normalizeSubjectKey(initialSubject));
              if (subjRec) {
                subjRec.e = (subjRec.e || []).filter((x) => x.id !== existingGrade.id);
              }
              await saveYearGrades(state.base, state.selectedMemberId, yd);
              close();
              await reload(true, { silent: true });
              showNotice(tr('dlg.grade.ok_deleted'));
            } catch (err) {
              errEl.textContent = err?.message || tr('dlg.grade.err_delete');
              errEl.hidden = false;
              delBtn.disabled = false;
            }
          }, { signal });
        }

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          errEl.hidden = true;
          const submitBtn = dialog.querySelector('button[type="submit"]');
          const fd = new FormData(form);
          const subj = String(fd.get('subject') || '').trim();
          const gradeVal = String(fd.get('grade') || '').trim();
          const termVal = Number(fd.get('term')) === 2 ? 2 : 1;
          const dateVal = String(fd.get('date') || '').trim();
          const kindVal = String(fd.get('kind') || 'ka');
          const labelVal = String(fd.get('label') || '').trim();
          const memoVal = String(fd.get('memo') || '').trim();

          if (!subj) {
            errEl.textContent = tr('dlg.grade.err_subject');
            errEl.hidden = false;
            return;
          }
          if (!gradeVal) {
            errEl.textContent = tr('dlg.grade.err_grade');
            errEl.hidden = false;
            gradeInput.focus();
            return;
          }

          submitBtn.disabled = true;
          try {
            const yd = getStoredYearData(state.base, state.selectedMemberId, state.gradeSchoolYear);
            const subjRec = upsertSubjectInYearData(yd, subj);
            if (isEdit) {
              subjRec.e = (subjRec.e || []).map((x) =>
                x.id === existingGrade.id
                  ? { ...x, t: termVal, g: gradeVal, d: dateVal, l: labelVal, k: kindVal, m: memoVal }
                  : x
              );
            } else {
              subjRec.e.push({
                id: `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
                t: termVal,
                g: gradeVal,
                d: dateVal,
                l: labelVal,
                k: kindVal,
                m: memoVal
              });
            }
            await saveYearGrades(state.base, state.selectedMemberId, yd);
            close();
            await reload(true, { silent: true });
            showNotice(isEdit ? tr('dlg.grade.ok_saved') : tr('dlg.grade.ok_added'));
          } catch (err) {
            errEl.textContent = err?.message || tr('dlg.grade.err_save');
            errEl.hidden = false;
            submitBtn.disabled = false;
          }
        }, { signal });
      }
    });
  }

  function openZeugnisDialog(focusSubjectKey = null) {
    if (!canWriteSelected()) return;
    const activeTerm = state.gradeTerm === 2 ? 2 : 1;
    const member = state.visibleMembers.find((m) => Number(m.id) === Number(state.selectedMemberId));
    const memberName = member?.display_name || tr('common.child');

    openDialog({
      title: tr(activeTerm === 1 ? 'dlg.report.title_1' : 'dlg.report.title_2', { name: memberName, year: state.gradeSchoolYear }),
      bodyHtml: `
        <form id="school-zeugnis-form" class="school-form" novalidate>
          <div class="school-form-pair" style="align-items:end;">
            <div class="form-group">
              <label class="form-label" for="school-zg-term">${esc(tr('dlg.report.term_label'))}</label>
              <select id="school-zg-term" name="zeugnis_term" class="form-input">
                <option value="1" ${activeTerm === 1 ? 'selected' : ''}>${esc(tr('dlg.report.term_1_opt'))}</option>
                <option value="2" ${activeTerm === 2 ? 'selected' : ''}>${esc(tr('dlg.report.term_2_opt'))}</option>
              </select>
            </div>
            <p class="school-hint">${esc(tr('dlg.report.hint'))}</p>
          </div>

          <div class="school-zeugnis-list" data-zeugnis-list></div>
          <p class="school-form-error" data-form-error hidden></p>
        </form>
      `,
      footerHtml: `
        <div class="school-dialog__footer-end">
          <button type="button" class="btn btn--secondary" data-dialog-close>${esc(tr('common.cancel'))}</button>
          <button type="submit" form="school-zeugnis-form" class="btn btn--primary">${esc(tr('dlg.report.save_btn'))}</button>
        </div>
      `,
      onMount(dialog, close) {
        const form = dialog.querySelector('#school-zeugnis-form');
        const titleEl = dialog.querySelector('.school-dialog__title');
        const termSel = dialog.querySelector('#school-zg-term');
        const listEl = dialog.querySelector('[data-zeugnis-list]');
        const errEl = dialog.querySelector('[data-form-error]');

        function renderRows(t) {
          if (titleEl) {
            titleEl.textContent = tr(t === 1 ? 'dlg.report.title_1' : 'dlg.report.title_2', { name: memberName, year: state.gradeSchoolYear });
          }
          const termModel = buildGradesViewModel(
            state.base,
            state.selectedMemberId,
            state.gradeSchoolYear,
            state.model,
            t
          );
          listEl.replaceChildren();
          if (termModel.subjects.length === 0) {
            listEl.insertAdjacentHTML('beforeend', `<p class="school-hint" style="padding:var(--space-3);">${esc(tr('dlg.report.empty'))}</p>`);
            return;
          }
          listEl.insertAdjacentHTML('beforeend', termModel.subjects.map((subj) => {
            const rawVal = t === 1 ? subj.r1 : subj.r2;
            const val = coerceReportGradeForSelect(rawVal);
            const edge = getSubjectColor(state.base, subj.name);
            const avgText = subj.average !== null ? `Ø ${formatAverage(subj.average)}` : tr('dlg.report.no_exams');
            return `
              <div class="school-zeugnis-row">
                <span class="school-zeugnis-row__subj" style="--subj-color:${esc(edge)}">
                  <span class="school-zeugnis-row__name">${esc(subj.name)}</span>
                  <span class="school-zeugnis-row__avg">${esc(avgText)}</span>
                </span>
                <select
                  class="form-input school-zeugnis-row__select"
                  data-zg-subject="${esc(subj.name)}"
                  data-zg-key="${esc(subj.key)}"
                  aria-label="${esc(tr('dlg.report.select_aria', { name: subj.name }))}"
                >
                  <option value="" ${val === '' ? 'selected' : ''}>–</option>
                  ${REPORT_GRADES.map((g) => `<option value="${g}" ${val === g ? 'selected' : ''}>${g}</option>`).join('')}
                </select>
              </div>
            `;
          }).join(''));

          if (focusSubjectKey) {
            const targetSel = listEl.querySelector(`[data-zg-key="${CSS.escape(focusSubjectKey)}"]`);
            targetSel?.focus();
            focusSubjectKey = null;
          }
        }

        termSel.addEventListener('change', () => {
          renderRows(Number(termSel.value) === 2 ? 2 : 1);
        }, { signal });

        renderRows(activeTerm);

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          errEl.hidden = true;
          const submitBtn = dialog.querySelector('button[type="submit"]');
          const t = Number(termSel.value) === 2 ? 2 : 1;

          const selects = Array.from(listEl.querySelectorAll('[data-zg-subject]'));
          for (const sel of selects) {
            const v = sel.value.trim();
            if (v && !isValidReportGrade(v)) {
              errEl.textContent = tr('dlg.report.err_invalid');
              errEl.hidden = false;
              sel.focus();
              return;
            }
          }

          submitBtn.disabled = true;
          try {
            const yd = getStoredYearData(state.base, state.selectedMemberId, state.gradeSchoolYear);
            for (const sel of selects) {
              const subjName = sel.dataset.zgSubject;
              const val = sel.value.trim();
              const existingRec = yd.s.find((x) => normalizeSubjectKey(x.n) === normalizeSubjectKey(subjName));
              if (val) {
                const rec = upsertSubjectInYearData(yd, subjName);
                if (t === 1) rec.r1 = val;
                else rec.r2 = val;
              } else if (existingRec) {
                if (t === 1) existingRec.r1 = null;
                else existingRec.r2 = null;
              }
            }
            await saveYearGrades(state.base, state.selectedMemberId, yd);
            close();
            await reload(true, { silent: true });
            showNotice(t === 1 ? tr('dlg.report.ok_1') : tr('dlg.report.ok_2'));
          } catch (err) {
            errEl.textContent = err?.message || tr('dlg.report.err_save');
            errEl.hidden = false;
            submitBtn.disabled = false;
          }
        }, { signal });
      }
    });
  }

  function openAddGradeSubjectDialog() {
    if (!canWriteSelected()) return;
    const gm = buildGradesViewModel(
      state.base,
      state.selectedMemberId,
      state.gradeSchoolYear,
      state.model,
      state.gradeTerm
    );

    openDialog({
      title: tr('dlg.add_subj.title'),
      bodyHtml: `
        <form id="school-add-gsubj-form" class="school-form" novalidate>
          <div class="form-group">
            <label class="form-label" for="school-gsubj-name">${esc(tr('dlg.add_subj.name'))} <span class="school-req" aria-hidden="true">*</span></label>
            <input id="school-gsubj-name" name="name" type="text" class="form-input" maxlength="120" required placeholder="${esc(tr('dlg.add_subj.ph'))}">
          </div>
          ${gm.hiddenSubjects.length > 0 ? `
            <div class="form-group">
              <span class="form-label">${esc(tr('dlg.add_subj.restore'))}</span>
              <div class="school-restore-chips">
                ${gm.hiddenSubjects.map((h) => `
                  <button type="button" class="filter-chip filter-chip--sm" data-restore-subj="${esc(h.name)}">
                    ${iconSvg('plus', 13)}
                    <span>${esc(h.name)}</span>
                  </button>
                `).join('')}
              </div>
            </div>
          ` : ''}
          <p class="school-form-error" data-form-error hidden></p>
        </form>
      `,
      footerHtml: `
        <div class="school-dialog__footer-end">
          <button type="button" class="btn btn--secondary" data-dialog-close>${esc(tr('common.cancel'))}</button>
          <button type="submit" form="school-add-gsubj-form" class="btn btn--primary">${esc(tr('common.add'))}</button>
        </div>
      `,
      onMount(dialog, close) {
        const form = dialog.querySelector('#school-add-gsubj-form');
        const nameInp = dialog.querySelector('#school-gsubj-name');
        const errEl = dialog.querySelector('[data-form-error]');
        nameInp?.focus();

        dialog.querySelectorAll('[data-restore-subj]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const nm = btn.dataset.restoreSubj;
            btn.disabled = true;
            try {
              const yd = getStoredYearData(state.base, state.selectedMemberId, state.gradeSchoolYear);
              yd.h = (yd.h || []).filter((k) => k !== normalizeSubjectKey(nm));
              await saveYearGrades(state.base, state.selectedMemberId, yd);
              close();
              await reload(true, { silent: true });
              showNotice(tr('grades.ok_unhidden', { name: nm }));
            } catch (err) {
              errEl.textContent = err?.message || tr('dlg.add_subj.err_restore');
              errEl.hidden = false;
              btn.disabled = false;
            }
          }, { signal });
        });

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          errEl.hidden = true;
          const submitBtn = dialog.querySelector('button[type="submit"]');
          const nm = nameInp.value.trim();
          if (!nm) {
            errEl.textContent = tr('dlg.add_subj.err_name');
            errEl.hidden = false;
            nameInp.focus();
            return;
          }
          submitBtn.disabled = true;
          try {
            const yd = getStoredYearData(state.base, state.selectedMemberId, state.gradeSchoolYear);
            upsertSubjectInYearData(yd, nm);
            await saveYearGrades(state.base, state.selectedMemberId, yd);
            close();
            await reload(true, { silent: true });
            showNotice(tr('dlg.add_subj.ok_added', { name: nm }));
          } catch (err) {
            errEl.textContent = err?.message || tr('dlg.add_subj.err_add');
            errEl.hidden = false;
            submitBtn.disabled = false;
          }
        }, { signal });
      }
    });
  }

  function openEditGradeSubjectDialog(subject) {
    if (!canWriteSelected() || !subject) return;
    const oldName = subject.name;
    const oldTeacher = getChildSubjectTeacher(state.base, state.selectedMemberId, oldName, state.model);
    const hasGrades = subject.allExams.length > 0 || Boolean(subject.r1 || subject.r2);
    const ttCount = countSubjectInTimetable(state.model, oldName);
    const dlTeachers = state.suggestions.teachers.map((s) => `<option value="${esc(s)}"></option>`).join('');

    openDialog({
      title: tr('dlg.edit_subj.title', { name: oldName }),
      bodyHtml: `
        <form id="school-edit-gsubj-form" class="school-form" novalidate>
          <div class="form-group">
            <label class="form-label" for="school-egsubj-name">${esc(tr('dlg.add_subj.name'))} <span class="school-req" aria-hidden="true">*</span></label>
            <input id="school-egsubj-name" name="name" type="text" class="form-input" maxlength="120" required value="${esc(oldName)}">
          </div>
          <div class="form-group">
            <label class="form-label" for="school-egsubj-teacher">${esc(tr('dlg.edit_subj.teacher'))}</label>
            <input id="school-egsubj-teacher" name="teacher" type="text" class="form-input" maxlength="120" list="school-dl-eg-teachers" value="${esc(oldTeacher)}" placeholder="${esc(tr('dlg.edit_subj.teacher_ph'))}">
            <datalist id="school-dl-eg-teachers">${dlTeachers}</datalist>
          </div>
          ${ttCount > 0 ? `
            <label class="school-switch-row" data-eg-sync-teacher-wrap hidden>
              <span class="school-switch-row__text">
                <strong>${esc(tr('dlg.edit_subj.sync_teacher'))}</strong>
                <span class="school-hint">${esc(tr('dlg.edit_subj.sync_teacher_hint', { count: ttCount, name: oldName }))}</span>
              </span>
              <input type="checkbox" class="school-toggle" data-eg-sync-teacher checked>
            </label>
          ` : ''}
          ${subject.inTimetable ? `
            <p class="school-hint">${esc(tr('dlg.edit_subj.tt_hint'))}</p>
          ` : ''}
          <p class="school-form-error" data-form-error hidden></p>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn--danger-outline school-dialog__delete" data-gsubj-remove>
          ${esc(subject.inTimetable && !hasGrades ? tr('dlg.edit_subj.hide_btn') : tr('common.remove'))}
        </button>
        <div class="school-dialog__footer-end">
          <button type="button" class="btn btn--secondary" data-dialog-close>${esc(tr('common.cancel'))}</button>
          <button type="submit" form="school-edit-gsubj-form" class="btn btn--primary">${esc(tr('common.save'))}</button>
        </div>
      `,
      onMount(dialog, close) {
        const form = dialog.querySelector('#school-edit-gsubj-form');
        const nameInp = dialog.querySelector('#school-egsubj-name');
        const teacherInp = dialog.querySelector('#school-egsubj-teacher');
        const syncWrap = dialog.querySelector('[data-eg-sync-teacher-wrap]');
        const syncChk = dialog.querySelector('[data-eg-sync-teacher]');
        const errEl = dialog.querySelector('[data-form-error]');
        const remBtn = dialog.querySelector('[data-gsubj-remove]');
        let confirmArmed = !hasGrades;

        if (teacherInp && syncWrap) {
          teacherInp.addEventListener('input', () => {
            syncWrap.hidden = teacherInp.value.trim() === oldTeacher;
          }, { signal });
        }

        remBtn.addEventListener('click', async () => {
          if (!confirmArmed) {
            confirmArmed = true;
            remBtn.textContent = tr('dlg.edit_subj.remove_confirm');
            return;
          }
          remBtn.disabled = true;
          try {
            const yd = getStoredYearData(state.base, state.selectedMemberId, state.gradeSchoolYear);
            const oldKey = normalizeSubjectKey(oldName);
            yd.s = yd.s.filter((x) => normalizeSubjectKey(x.n) !== oldKey);
            if (subject.inTimetable && !yd.h.includes(oldKey)) {
              yd.h.push(oldKey);
            }
            await saveYearGrades(state.base, state.selectedMemberId, yd);
            close();
            await reload(true, { silent: true });
            showNotice(subject.inTimetable ? tr('dlg.edit_subj.ok_hidden', { name: oldName }) : tr('dlg.edit_subj.ok_removed', { name: oldName }));
          } catch (err) {
            errEl.textContent = err?.message || tr('dlg.edit_subj.err_remove');
            errEl.hidden = false;
            remBtn.disabled = false;
          }
        }, { signal });

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          errEl.hidden = true;
          const submitBtn = dialog.querySelector('button[type="submit"]');
          const newName = nameInp.value.trim();
          const newTeacher = teacherInp ? teacherInp.value.trim() : oldTeacher;
          const nameChanged = newName !== oldName;
          const teacherChanged = newTeacher !== oldTeacher;
          const syncTeacherToTt = Boolean(teacherChanged && ttCount > 0 && syncChk?.checked && state.model?.pattern);

          if (!newName) {
            errEl.textContent = tr('dlg.add_subj.err_name');
            errEl.hidden = false;
            nameInp.focus();
            return;
          }

          if (!nameChanged && !teacherChanged) {
            close();
            return;
          }

          if (nameChanged && ttCount > 0 && state.model?.pattern && canWriteSelected()) {
            close();
            openConfirmGradesRenameDialog({
              oldName,
              newName,
              ttCount,
              newTeacher,
              teacherChanged,
              syncTeacherToTt
            });
            return;
          }

          submitBtn.disabled = true;
          try {
            if (nameChanged) {
              await renameSubjectInChildGrades(
                state.base,
                state.selectedMemberId,
                state.gradeSchoolYear,
                oldName,
                newName,
                { hideOldInActive: false }
              );
              await renameChildSubjectTeacher(state.base, state.selectedMemberId, oldName, newName);
              await copyCustomSubjectColorIfPresent(state.base, oldName, newName);
            }
            if (teacherChanged) {
              await saveChildSubjectTeacher(state.base, state.selectedMemberId, newName, newTeacher);
              if (syncTeacherToTt) {
                const nextRows = updateSubjectDetailsInTimetableRows(state.model.rows, oldName, {
                  updateTeacher: true,
                  teacher: newTeacher
                });
                await persistTimetable(state.base, state.model.pattern.id, nextRows, state.selectedMemberId);
              }
            }
            close();
            await reload(true, { silent: true });
            showNotice(nameChanged ? tr('dlg.edit_subj.ok_renamed', { name: newName }) : tr('dlg.edit_subj.ok_saved', { name: newName }));
          } catch (err) {
            errEl.textContent = err?.message || tr('dlg.rename_tt.err');
            errEl.hidden = false;
            submitBtn.disabled = false;
          }
        }, { signal });
      }
    });
  }

  function openConfirmGradesRenameDialog({ oldName, newName, ttCount, newTeacher = '', teacherChanged = false, syncTeacherToTt = false }) {
    const member = state.visibleMembers.find((m) => Number(m.id) === Number(state.selectedMemberId));
    const memberName = member?.display_name || tr('common.child');

    openDialog({
      title: tr('dlg.rename_gr.title'),
      bodyHtml: `
        <div class="school-form">
          <p class="school-hint" style="font-size:var(--type-secondary);color:var(--color-text-primary);">
            ${esc(tr('dlg.rename_gr.body', { old: oldName, count: ttCount, name: memberName, new: newName }))}
          </p>
          <p class="school-form-error" data-form-error hidden></p>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn--secondary" data-dialog-close>${esc(tr('common.cancel'))}</button>
        <div class="school-dialog__footer-end">
          <button type="button" class="btn btn--secondary" data-rename-grades-only>${esc(tr('dlg.rename_gr.only_btn'))}</button>
          <button type="button" class="btn btn--primary" data-rename-grades-and-tt>${esc(tr('dlg.rename_gr.both_btn'))}</button>
        </div>
      `,
      onMount(dialog, close) {
        const errEl = dialog.querySelector('[data-form-error]');
        const onlyBtn = dialog.querySelector('[data-rename-grades-only]');
        const bothBtn = dialog.querySelector('[data-rename-grades-and-tt]');

        onlyBtn.addEventListener('click', async () => {
          onlyBtn.disabled = true;
          bothBtn.disabled = true;
          try {
            await renameSubjectInChildGrades(
              state.base,
              state.selectedMemberId,
              state.gradeSchoolYear,
              oldName,
              newName,
              { hideOldInActive: true }
            );
            await renameChildSubjectTeacher(state.base, state.selectedMemberId, oldName, newName);
            if (teacherChanged) {
              await saveChildSubjectTeacher(state.base, state.selectedMemberId, newName, newTeacher);
            }
            await copyCustomSubjectColorIfPresent(state.base, oldName, newName);
            close();
            await reload(true, { silent: true });
            showNotice(tr('dlg.rename_gr.ok_only', { new: newName }));
          } catch (err) {
            errEl.textContent = err?.message || tr('dlg.rename_tt.err');
            errEl.hidden = false;
            onlyBtn.disabled = false;
            bothBtn.disabled = false;
          }
        }, { signal });

        bothBtn.addEventListener('click', async () => {
          onlyBtn.disabled = true;
          bothBtn.disabled = true;
          try {
            let nextRows = renameSubjectInTimetableRows(state.model.rows, oldName, newName);
            if (syncTeacherToTt) {
              nextRows = updateSubjectDetailsInTimetableRows(nextRows, newName, {
                updateTeacher: true,
                teacher: newTeacher
              });
            }
            await persistTimetable(state.base, state.model.pattern.id, nextRows, state.selectedMemberId);
            await renameSubjectInChildGrades(
              state.base,
              state.selectedMemberId,
              state.gradeSchoolYear,
              oldName,
              newName,
              { hideOldInActive: false }
            );
            await renameChildSubjectTeacher(state.base, state.selectedMemberId, oldName, newName);
            if (teacherChanged) {
              await saveChildSubjectTeacher(state.base, state.selectedMemberId, newName, newTeacher);
            }
            await copyCustomSubjectColorIfPresent(state.base, oldName, newName);
            close();
            await reload(true, { silent: true });
            showNotice(tr('dlg.rename_gr.ok_both', { old: oldName, new: newName }));
          } catch (err) {
            errEl.textContent = err?.message || tr('dlg.rename_tt.err');
            errEl.hidden = false;
            onlyBtn.disabled = false;
            bothBtn.disabled = false;
          }
        }, { signal });
      }
    });
  }

  function openAddSchoolYearDialog() {
    if (!canWriteSelected()) return;
    const curStart = parseSchoolYearStart(state.gradeSchoolYear) || new Date().getFullYear();
    const suggested = formatSchoolYear(curStart + 1);
    const prevSuggested = formatSchoolYear(curStart - 1);

    openDialog({
      title: tr('dlg.year.title'),
      bodyHtml: `
        <form id="school-year-form" class="school-form" novalidate>
          <div class="form-group">
            <label class="form-label" for="school-yr-input">${esc(tr('dlg.year.label'))} <span class="school-req" aria-hidden="true">*</span></label>
            <input id="school-yr-input" name="schoolYear" type="text" class="form-input" maxlength="7" required value="${esc(suggested)}" placeholder="${esc(tr('dlg.year.ph', { year: suggested }))}">
          </div>
          <div class="school-restore-chips">
            <button type="button" class="filter-chip filter-chip--sm" data-pick-yr="${esc(prevSuggested)}">${esc(prevSuggested)}</button>
            <button type="button" class="filter-chip filter-chip--sm" data-pick-yr="${esc(getCurrentSchoolYear())}">${esc(getCurrentSchoolYear())}</button>
            <button type="button" class="filter-chip filter-chip--sm" data-pick-yr="${esc(suggested)}">${esc(suggested)}</button>
          </div>
          <p class="school-form-error" data-form-error hidden></p>
        </form>
      `,
      footerHtml: `
        <div class="school-dialog__footer-end">
          <button type="button" class="btn btn--secondary" data-dialog-close>${esc(tr('common.cancel'))}</button>
          <button type="submit" form="school-year-form" class="btn btn--primary">${esc(tr('common.open'))}</button>
        </div>
      `,
      onMount(dialog, close) {
        const form = dialog.querySelector('#school-year-form');
        const yrInp = dialog.querySelector('#school-yr-input');
        const errEl = dialog.querySelector('[data-form-error]');

        dialog.querySelectorAll('[data-pick-yr]').forEach((b) => {
          b.addEventListener('click', () => {
            yrInp.value = b.dataset.pickYr;
          }, { signal });
        });

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          errEl.hidden = true;
          const val = yrInp.value.trim();
          if (!parseSchoolYearStart(val)) {
            errEl.textContent = tr('dlg.year.err');
            errEl.hidden = false;
            return;
          }
          const submitBtn = dialog.querySelector('button[type="submit"]');
          submitBtn.disabled = true;
          try {
            const yd = getStoredYearData(state.base, state.selectedMemberId, val);
            await saveYearGrades(state.base, state.selectedMemberId, yd);
            state.gradeSchoolYear = val;
            close();
            await reload(true, { silent: true });
            showNotice(tr('dlg.year.ok', { year: val }));
          } catch (err) {
            errEl.textContent = err?.message || tr('dlg.year.err_save');
            errEl.hidden = false;
            submitBtn.disabled = false;
          }
        }, { signal });
      }
    });
  }

  function renderGradesTab() {
    const canWrite = canWriteSelected();
    const member = state.visibleMembers.find((m) => Number(m.id) === Number(state.selectedMemberId));
    const memberName = member?.display_name || tr('common.child');
    const years = getAvailableSchoolYears(state.base, state.selectedMemberId);
    if (!years.includes(state.gradeSchoolYear)) {
      years.unshift(state.gradeSchoolYear);
    }

    const gm = buildGradesViewModel(
      state.base,
      state.selectedMemberId,
      state.gradeSchoolYear,
      state.model,
      state.gradeTerm
    );

    const termLabel = state.gradeTerm === 1 ? tr('grades.term_1_short') : (state.gradeTerm === 2 ? tr('grades.term_2_short') : tr('grades.term_all_short'));

    return `
      <div class="school-grades">
        <div class="school-grades__bar">
          <div class="school-grades__controls">
            <div class="school-grades__year-wrap">
              <select class="form-input school-grades__year-select" aria-label="${esc(tr('grades.year_select_aria'))}" data-grade-year-select>
                ${years.map((y) => `<option value="${esc(y)}" ${y === state.gradeSchoolYear ? 'selected' : ''}>${esc(tr('grades.year_label', { year: y }))}</option>`).join('')}
              </select>
              ${canWrite ? `
                <button type="button" class="btn btn--secondary btn--icon school-grades__year-add" data-action="add-school-year" title="${esc(tr('grades.year_add_title'))}" aria-label="${esc(tr('grades.year_add_title'))}">
                  ${iconSvg('plus', 15)}
                </button>
              ` : ''}
            </div>

            <div class="school-term-seg" role="tablist" aria-label="${esc(tr('grades.term_aria'))}">
              <button type="button" role="tab" aria-selected="${state.gradeTerm === 1 ? 'true' : 'false'}" class="school-term-seg__btn ${state.gradeTerm === 1 ? 'is-active' : ''}" data-grade-term="1">${esc(tr('grades.term_1'))}</button>
              <button type="button" role="tab" aria-selected="${state.gradeTerm === 2 ? 'true' : 'false'}" class="school-term-seg__btn ${state.gradeTerm === 2 ? 'is-active' : ''}" data-grade-term="2">${esc(tr('grades.term_2'))}</button>
              <button type="button" role="tab" aria-selected="${state.gradeTerm === 'all' ? 'true' : 'false'}" class="school-term-seg__btn ${state.gradeTerm === 'all' ? 'is-active' : ''}" data-grade-term="all">${esc(tr('grades.term_all'))}</button>
            </div>
          </div>

          <div class="school-grades__kpis">
            <div class="school-kpi">
              <span class="school-kpi__label">${esc(tr('grades.kpi_exams_avg', { term: termLabel }))}</span>
              <strong class="school-kpi__val school-kpi__val--${gradeTone(gm.stats.examAverage)}">${esc(formatAverage(gm.stats.examAverage))}</strong>
            </div>
            <div class="school-kpi">
              <span class="school-kpi__label">${esc(tr('grades.kpi_report_avg', { term: termLabel }))}</span>
              <strong class="school-kpi__val school-kpi__val--${gradeTone(gm.stats.reportAverage)}">${esc(formatAverage(gm.stats.reportAverage))}</strong>
            </div>
            <div class="school-kpi">
              <span class="school-kpi__label">${esc(tr('grades.kpi_exams_count'))}</span>
              <strong class="school-kpi__val">${gm.stats.examCount}</strong>
            </div>
          </div>
        </div>

        ${gm.subjects.length === 0 ? `
          <div class="school-empty-card">
            <div class="school-empty-card__icon">${iconSvg('award', 24)}</div>
            <h2 class="school-empty-card__title">${esc(tr('grades.empty_title', { name: memberName }))}</h2>
            <p class="school-empty-card__desc">${esc(tr('grades.empty_desc'))}</p>
            ${canWrite ? `
              <div class="school-empty-card__actions">
                <button type="button" class="btn btn--primary" data-action="add-grade-subject">
                  ${iconSvg('plus', 16)}
                  <span>${esc(tr('grades.add_subject_btn'))}</span>
                </button>
              </div>
            ` : ''}
          </div>
        ` : `
          <div class="row-carrier school-grade-list">
            ${gm.subjects.map((subj) => {
              const edge = getSubjectColor(state.base, subj.name);
              const assignedTeacher = getChildSubjectTeacher(state.base, state.selectedMemberId, subj.name, state.model);
              const avgTone = gradeTone(subj.average);
              const r1Tone = gradeTone(subj.r1);
              const r2Tone = gradeTone(subj.r2);

              return `
                <div class="school-grade-row" style="--subj-color:${esc(edge)}">
                  <div class="school-grade-row__head">
                    <div class="school-grade-row__title-group">
                      <span class="school-grade-row__badge">${esc(subj.name)}</span>
                      ${assignedTeacher ? `
                        <span class="school-grade-row__teacher" aria-label="${esc(tr('grades.teacher_aria', { teacher: assignedTeacher }))}">
                          ${iconSvg('user', 12)}
                          <span>${esc(assignedTeacher)}</span>
                        </span>
                      ` : ''}
                      ${canWrite ? `
                        <button
                          type="button"
                          class="school-grade-row__icon-btn"
                          data-edit-grade-subj="${esc(subj.key)}"
                          title="${esc(tr('grades.edit_subject_title'))}"
                          aria-label="${esc(tr('grades.edit_subject_aria', { name: subj.name }))}"
                        >${iconSvg('edit', 14)}</button>
                        <button
                          type="button"
                          class="school-grade-row__icon-btn"
                          data-hide-grade-subj="${esc(subj.name)}"
                          title="${esc(tr('grades.hide_subject_title'))}"
                          aria-label="${esc(tr('grades.hide_subject_aria', { name: subj.name }))}"
                        >${iconSvg('eyeOff', 14)}</button>
                      ` : ''}
                    </div>

                    <div class="school-grade-row__summary">
                      ${subj.average !== null ? `
                        <span class="school-grade-avg school-grade-avg--${avgTone}" title="${esc(tr('grades.avg_title'))}">
                          Ø ${esc(formatAverage(subj.average))}
                        </span>
                      ` : ''}

                      ${state.gradeTerm === 'all' ? `
                        ${canWrite ? `
                          <button type="button" class="school-zeugnis-pill ${subj.r1 ? `school-zeugnis-pill--${r1Tone}` : 'is-empty'}" data-open-zeugnis-subj="${esc(subj.key)}" title="${esc(tr('grades.report_1_edit'))}">
                            ${esc(tr('grades.term_1_short'))}: <strong>${esc(subj.r1 || '–')}</strong>
                          </button>
                          <button type="button" class="school-zeugnis-pill ${subj.r2 ? `school-zeugnis-pill--${r2Tone}` : 'is-empty'}" data-open-zeugnis-subj="${esc(subj.key)}" title="${esc(tr('grades.report_2_edit'))}">
                            ${esc(tr('grades.term_2_short'))}: <strong>${esc(subj.r2 || '–')}</strong>
                          </button>
                        ` : `
                          ${subj.r1 ? `<span class="school-zeugnis-pill is-static school-zeugnis-pill--${r1Tone}">${esc(tr('grades.term_1_short'))}: <strong>${esc(subj.r1)}</strong></span>` : ''}
                          ${subj.r2 ? `<span class="school-zeugnis-pill is-static school-zeugnis-pill--${r2Tone}">${esc(tr('grades.term_2_short'))}: <strong>${esc(subj.r2)}</strong></span>` : ''}
                        `}
                      ` : `
                        ${canWrite ? `
                          <button
                            type="button"
                            class="school-zeugnis-pill ${subj.reportGrade ? `school-zeugnis-pill--${gradeTone(subj.reportGrade)}` : 'is-empty'}"
                            data-open-zeugnis-subj="${esc(subj.key)}"
                            title="${esc(tr('grades.report_edit_title', { name: subj.name }))}"
                          >
                            ${iconSvg('award', 13)}
                            <span>${esc(subj.reportGrade ? tr('grades.report_pill_val', { grade: subj.reportGrade }) : tr('grades.report_pill_empty'))}</span>
                          </button>
                        ` : (subj.reportGrade ? `
                          <span class="school-zeugnis-pill is-static school-zeugnis-pill--${gradeTone(subj.reportGrade)}">
                            ${iconSvg('award', 13)}
                            <span>${esc(tr('grades.report_pill_val', { grade: subj.reportGrade }))}</span>
                          </span>
                        ` : '')}
                      `}

                      ${canWrite ? `
                        <button
                          type="button"
                          class="school-add-grade-btn"
                          data-add-grade-for="${esc(subj.name)}"
                          title="${esc(tr('grades.add_grade_for_title', { name: subj.name }))}"
                          aria-label="${esc(tr('grades.add_grade_for_title', { name: subj.name }))}"
                        >
                          ${iconSvg('plus', 14)}
                          <span>${esc(tr('toolbar.add_grade'))}</span>
                        </button>
                      ` : ''}
                    </div>
                  </div>

                  <div class="school-grade-row__items">
                    ${subj.exams.length === 0 ? `
                      <span class="school-grade-row__empty">${esc(tr('grades.no_exams'))}</span>
                    ` : subj.exams.map((ex) => {
                      const tone = gradeTone(ex.g);
                      const dateShort = ex.d ? formatDateCompact(ex.d) : '';
                      const labelText = ex.l || gradeKindLabel(ex.k);
                      const metaBits = [
                        state.gradeTerm === 'all' ? tr(ex.t === 2 ? 'grades.term_2_short' : 'grades.term_1_short') : '',
                        ex.k && ex.k !== 'ka' && ex.l ? gradeKindLabel(ex.k) : '',
                        dateShort
                      ].filter(Boolean).join(' · ');
                      const tip = [
                        `${ex.g} (${gradeKindLabel(ex.k)})`,
                        ex.l,
                        ex.d ? formatDateDE(ex.d) : '',
                        ex.m
                      ].filter(Boolean).join(' · ');

                      if (canWrite) {
                        return `
                          <button
                            type="button"
                            class="school-exam-chip"
                            data-edit-grade-id="${esc(ex.id)}"
                            data-edit-grade-subj="${esc(subj.name)}"
                            title="${esc(tip)}"
                          >
                            <span class="school-exam-chip__grade school-exam-chip__grade--${tone}">${esc(ex.g)}</span>
                            <span class="school-exam-chip__text">
                              <span class="school-exam-chip__label">${esc(labelText)}</span>
                              ${metaBits ? `<span class="school-exam-chip__meta">${esc(metaBits)}</span>` : ''}
                            </span>
                          </button>
                        `;
                      }
                      return `
                        <span class="school-exam-chip is-static" title="${esc(tip)}">
                          <span class="school-exam-chip__grade school-exam-chip__grade--${tone}">${esc(ex.g)}</span>
                          <span class="school-exam-chip__text">
                            <span class="school-exam-chip__label">${esc(labelText)}</span>
                            ${metaBits ? `<span class="school-exam-chip__meta">${esc(metaBits)}</span>` : ''}
                          </span>
                        </span>
                      `;
                    }).join('')}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}

        ${gm.hiddenSubjects.length > 0 ? `
          <div class="school-hidden-box">
            <button
              type="button"
              class="school-hidden-box__toggle"
              aria-expanded="${state.gradesHiddenExpanded ? 'true' : 'false'}"
              data-toggle-hidden-subjects
            >
              <span class="school-hidden-box__left">
                ${iconSvg('eyeOff', 15)}
                <span>${esc(tr('grades.hidden_box_title', { count: gm.hiddenSubjects.length }))}</span>
              </span>
              <span class="school-hidden-box__chevron ${state.gradesHiddenExpanded ? 'is-open' : ''}">${iconSvg('chevronDown', 15)}</span>
            </button>
            <div class="school-hidden-box__body" data-hidden-subjects-panel${state.gradesHiddenExpanded ? '' : ' hidden'}>
              <p class="school-hint">${esc(tr('grades.hidden_box_hint', { year: state.gradeSchoolYear }))}</p>
              <div class="school-hidden-box__chips">
                ${gm.hiddenSubjects.map((h) => {
                  const edge = getSubjectColor(state.base, h.name);
                  if (canWrite) {
                    return `
                      <button
                        type="button"
                        class="school-hidden-chip"
                        style="--subj-color:${esc(edge)}"
                        data-unhide-grade-subj="${esc(h.name)}"
                        title="${esc(tr('grades.unhide_title', { name: h.name }))}"
                      >
                        <span class="school-hidden-chip__dot"></span>
                        <span>${esc(h.name)}</span>
                        <span class="school-hidden-chip__act">${iconSvg('eye', 13)} ${esc(tr('grades.unhide_btn'))}</span>
                      </button>
                    `;
                  }
                  return `
                    <span class="school-hidden-chip is-static" style="--subj-color:${esc(edge)}">
                      <span class="school-hidden-chip__dot"></span>
                      <span>${esc(h.name)}</span>
                    </span>
                  `;
                }).join('')}
              </div>
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderSectionTabs() {
    const memberId = state.selectedMemberId;
    const docCount = canReadDocuments(state.base) ? childDocCount(memberId) : 0;
    const gm = buildGradesViewModel(
      state.base,
      memberId,
      state.gradeSchoolYear,
      state.model,
      'all'
    );
    const gradeCount = gm.stats.examCount;

    return `
      <div class="school-subtabs" role="tablist" aria-label="${esc(tr('tab.aria'))}">
        <button
          type="button"
          role="tab"
          aria-selected="${state.activeTab === 'timetable' ? 'true' : 'false'}"
          class="school-subtab ${state.activeTab === 'timetable' ? 'is-active' : ''}"
          data-select-tab="timetable"
        >${esc(tr('tab.timetable'))}</button>
        <button
          type="button"
          role="tab"
          aria-selected="${state.activeTab === 'grades' ? 'true' : 'false'}"
          class="school-subtab ${state.activeTab === 'grades' ? 'is-active' : ''}"
          data-select-tab="grades"
        >
          <span>${esc(tr('tab.grades'))}</span>
          ${gradeCount > 0 ? `<span class="school-subtab__count">${gradeCount}</span>` : ''}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected="${state.activeTab === 'documents' ? 'true' : 'false'}"
          class="school-subtab ${state.activeTab === 'documents' ? 'is-active' : ''}"
          data-select-tab="documents"
        >
          <span>${esc(tr('tab.documents'))}</span>
          ${docCount > 0 ? `<span class="school-subtab__count">${docCount}</span>` : ''}
        </button>
      </div>
    `;
  }

  function renderDocumentsTab() {
    if (!canReadDocuments(state.base)) {
      return `
        <div class="school-empty-card">
          <div class="school-empty-card__icon">${iconSvg('lock', 24)}</div>
          <h2 class="school-empty-card__title">${esc(tr('docs.no_access_title'))}</h2>
          <p class="school-empty-card__desc">${esc(tr('docs.no_access_desc'))}</p>
        </div>
      `;
    }

    const member = state.visibleMembers.find((m) => Number(m.id) === Number(state.selectedMemberId));
    const memberName = member?.display_name || tr('common.child');
    const sourceDocs = state.docShowArchived ? state.docsArchived : state.docsActive;
    const canWrite = canWriteDocuments(state.base);

    const cntChild = sourceDocs.filter((d) => Number(d.subject_user_id) === Number(state.selectedMemberId)).length;
    const cntGeneral = sourceDocs.filter((d) => d.subject_user_id == null).length;
    const cntAll = sourceDocs.length;

    const filtered = filterDocumentsForChild(sourceDocs, state.selectedMemberId, state.docScope, state.docQuery);

    return `
      <div class="school-docs">
        <div class="school-docs__bar">
          <div class="school-docs__chips" role="group" aria-label="${esc(tr('docs.filter_aria'))}">
            <button type="button" class="filter-chip filter-chip--sm ${state.docScope === 'child' ? 'filter-chip--active' : ''}" data-doc-scope="child">
              <span>${esc(tr('docs.scope_child', { name: memberName }))}</span>
              <span class="school-chip-count">${cntChild}</span>
            </button>
            <button type="button" class="filter-chip filter-chip--sm ${state.docScope === 'general' ? 'filter-chip--active' : ''}" data-doc-scope="general">
              <span>${esc(tr('docs.scope_general'))}</span>
              <span class="school-chip-count">${cntGeneral}</span>
            </button>
            <button type="button" class="filter-chip filter-chip--sm ${state.docScope === 'all' ? 'filter-chip--active' : ''}" data-doc-scope="all">
              <span>${esc(tr('docs.scope_all'))}</span>
              <span class="school-chip-count">${cntAll}</span>
            </button>
            <button type="button" class="filter-chip filter-chip--sm ${state.docShowArchived ? 'filter-chip--active' : ''}" data-doc-toggle-archived>
              <span>${esc(tr('docs.archive'))}</span>
            </button>
          </div>
          <label class="school-docs__search">
            ${iconSvg('search', 15)}
            <input
              type="search"
              class="school-docs__search-input"
              placeholder="${esc(tr('docs.search_ph'))}"
              aria-label="${esc(tr('docs.search_aria'))}"
              value="${esc(state.docQuery)}"
              data-doc-search
            >
          </label>
        </div>

        ${state.docsLoading ? `
          <div class="school-loading" role="status">
            <div class="school-skeleton school-skeleton--bar"></div>
          </div>
        ` : state.docsError ? `
          <div class="school-empty-card">
            <h2 class="school-empty-card__title">${esc(tr('docs.err_load'))}</h2>
            <p class="school-empty-card__desc">${esc(state.docsError)}</p>
            <div class="school-empty-card__actions">
              <button type="button" class="btn btn--secondary" data-action="reload-docs">${esc(tr('common.retry'))}</button>
            </div>
          </div>
        ` : filtered.length === 0 ? `
          <div class="school-empty-card">
            <div class="school-empty-card__icon">${iconSvg('fileText', 24)}</div>
            <h2 class="school-empty-card__title">${esc(state.docQuery.trim()
              ? tr('docs.empty_search_title')
              : (state.docShowArchived
                ? tr('docs.empty_archive_title')
                : (state.docScope === 'child'
                  ? tr('docs.empty_child_title', { name: memberName })
                  : tr('docs.empty_general_title'))))}</h2>
            <p class="school-empty-card__desc">${esc(state.docQuery.trim()
              ? tr('docs.empty_search_desc', { query: state.docQuery.trim() })
              : tr('docs.empty_desc'))}</p>
            ${!state.docQuery.trim() && !state.docShowArchived && canWrite ? `
              <div class="school-empty-card__actions">
                <button type="button" class="btn btn--primary" data-action="upload-doc">
                  ${iconSvg('upload', 16)}
                  <span>${esc(tr('docs.upload_btn'))}</span>
                </button>
                <button type="button" class="btn btn--secondary" data-action="link-doc">
                  ${iconSvg('link', 16)}
                  <span>${esc(tr('docs.link_btn'))}</span>
                </button>
              </div>
            ` : ''}
          </div>
        ` : `
          <div class="row-carrier school-doc-list">
            ${filtered.map((doc) => {
              const kind = docTypeKind(doc);
              const expiry = expiryBadgeInfo(doc);
              const metaParts = [
                formatDateDE(doc.created_at),
                formatFileSize(doc.file_size),
                doc.folder_name || '',
                state.docScope === 'all' && doc.subject_name ? doc.subject_name : '',
                doc.visibility !== 'family' ? visibilityLabel(doc.visibility) : '',
                doc.storage_backend === 'dms' ? 'DMS' : ''
              ].filter(Boolean);

              return `
                <div class="school-doc-row">
                  <button type="button" class="school-doc-row__main" data-open-doc="${doc.id}">
                    <span class="school-doc-row__icon school-doc-row__icon--${kind}">
                      ${iconSvg(kind === 'image' ? 'fileImage' : 'fileText', 18)}
                    </span>
                    <span class="school-doc-row__content">
                      <span class="school-doc-row__title">${esc(doc.name)}</span>
                      ${doc.description ? `<span class="school-doc-row__desc">${esc(doc.description)}</span>` : ''}
                      <span class="school-doc-row__meta">
                        <span>${esc(metaParts.join(' · '))}</span>
                        ${expiry ? `<span class="school-doc-expiry school-doc-expiry--${esc(expiry.tone)}">${esc(expiry.text)}</span>` : ''}
                      </span>
                    </span>
                  </button>
                  <div class="school-doc-row__actions">
                    <a
                      href="/api/v1/documents/${doc.id}/download"
                      class="btn btn--icon btn--secondary school-doc-act"
                      download
                      title="${esc(tr('docs.download_title'))}"
                      aria-label="${esc(tr('docs.download_aria', { name: doc.name }))}"
                    >${iconSvg('download', 16)}</a>
                    <a
                      href="/documents?open=${doc.id}"
                      class="btn btn--icon btn--secondary school-doc-act"
                      title="${esc(tr('docs.open_in_docs_title'))}"
                      aria-label="${esc(tr('docs.open_in_docs_aria', { name: doc.name }))}"
                    >${iconSvg('externalLink', 16)}</a>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}
      </div>
    `;
  }

  function renderMemberChips() {
    if (!state.visibleMembers || state.visibleMembers.length === 0) return '';

    return `
      <div class="school-member-bar" role="tablist" aria-label="${esc(tr('members.aria'))}">
        ${state.visibleMembers.map((m) => {
          const active = Number(m.id) === Number(state.selectedMemberId);
          const pat = pickPatternForMember(state.base, m.id);
          const color = m.avatar_color || '#00668F';
          return `
            <button
              type="button"
              role="tab"
              aria-selected="${active ? 'true' : 'false'}"
              class="filter-chip filter-chip--sm school-member-chip ${active ? 'filter-chip--active' : ''}"
              data-select-member="${m.id}"
            >
              <span class="school-avatar-dot" style="background:${esc(color)}">${esc(memberInitials(m.display_name))}</span>
              <span>${esc(m.display_name)}</span>
              ${pat ? `<span class="school-member-chip__state ${pat.is_active ? 'is-shared' : 'is-private'}" title="${esc(pat.is_active ? tr('tt.shared_state') : tr('tt.draft_state'))}"></span>` : ''}
            </button>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderTodayStrip(editable) {
    if (!state.model) return '';
    const todayPos = getTodayWeekdayPos();
    const nowMin = getCurrentMinutes();
    const summary = computeDaySummary(state.model, todayPos, nowMin);
    const memberPatterns = getMemberPatterns(state.base, state.selectedMemberId);
    const planLabel = getPatternDisplayLabel(state.base, state.model.pattern);
    const showSingleTag = memberPatterns.length === 1 && planLabel && planLabel !== tr('common.pattern_prefix');

    let todayText = '';
    if (summary.isWeekend) {
      const monSummary = computeDaySummary(state.model, 0, null);
      todayText = monSummary.hasSchool
        ? tr('tt.weekend_mon', { time: monSummary.first.startTime, n: monSummary.first.lessonNumber })
        : tr('tt.weekend_none');
    } else if (!summary.hasSchool) {
      todayText = tr('tt.today_none', { day: getWeekday(todayPos).full });
    } else {
      const livePart = summary.current
        ? tr('tt.today_now', { subject: summary.current.subject, room: summary.current.room ? ` (${summary.current.room})` : '' })
        : (summary.next ? tr('tt.today_next', { subject: summary.next.subject, time: summary.next.startTime }) : '');
      todayText = tr('tt.today_summary', {
        day: getWeekday(todayPos).full,
        start: summary.first.startTime,
        start_n: summary.first.lessonNumber,
        end: summary.last.endTime,
        end_n: summary.last.lessonNumber,
        live: livePart
      });
    }

    return `
      <div class="school-meta-strip">
        <div class="school-meta-strip__summary">
          ${iconSvg('clock', 15)}
          <span>${esc(todayText)}</span>
          ${showSingleTag ? `<span class="school-tag">${esc(planLabel)}</span>` : ''}
        </div>
        <div class="school-meta-strip__right">
          ${memberPatterns.length > 1 ? `
            <select class="form-input school-plan-select" aria-label="${esc(tr('tt.plan_select_aria'))}" data-select-pattern>
              ${memberPatterns.map((p) => {
                const lbl = getPatternDisplayLabel(state.base, p);
                const activeSuffix = p.is_active ? ` (${tr('tt.plan_active_tag')})` : '';
                return `<option value="${p.id}" ${Number(p.id) === Number(state.model.pattern.id) ? 'selected' : ''}>${esc(lbl + activeSuffix)}</option>`;
              }).join('')}
            </select>
          ` : ''}
          ${editable ? `
            <button
              type="button"
              class="school-new-term-pill"
              data-action="new-term-plan"
              title="${esc(tr('tt.new_term_title'))}"
            >
              ${iconSvg('plus', 14)}
              <span>${esc(tr('tt.new_term_btn'))}</span>
            </button>
            <button
              type="button"
              class="school-vis-pill ${state.model.isShared ? 'is-shared' : 'is-private'}"
              data-action="toggle-share"
              ${state.busy ? 'disabled' : ''}
              title="${esc(tr('tt.vis_toggle_title'))}"
            >
              ${iconSvg(state.model.isShared ? 'users' : 'lock', 14)}
              <span>${esc(state.model.isShared ? tr('tt.vis_shared_long') : tr('tt.vis_private_long'))}</span>
            </button>
          ` : `
            <span class="school-vis-pill is-static ${state.model.isShared ? 'is-shared' : 'is-private'}">
              ${iconSvg(state.model.isShared ? 'users' : 'lock', 14)}
              <span>${esc(state.model.isShared ? tr('tt.vis_shared') : tr('tt.vis_private'))}</span>
            </span>
          `}
        </div>
      </div>
    `;
  }

  function renderDesktopGrid(editable) {
    const todayPos = getTodayWeekdayPos();
    const weekdays = getWeekdays();
    const rows = state.model.rows;

    if (rows.length === 0) {
      return `
        <div class="school-empty-card">
          <div class="school-empty-card__icon">${iconSvg('calendar', 24)}</div>
          <h2 class="school-empty-card__title">${esc(tr('tt.no_rows_title'))}</h2>
          <p class="school-empty-card__desc">${esc(editable
            ? tr('tt.no_rows_desc_edit', { minutes: getDefaults(state.base).lessonMinutes })
            : (canWriteSelected() ? tr('tt.no_rows_desc_locked') : tr('tt.no_rows_desc_ro')))}</p>
          ${editable ? `
            <div class="school-empty-card__actions">
              <button type="button" class="btn btn--primary" data-action="add-lesson">${iconSvg('plus', 16)}<span>${esc(tr('tt.add_lesson'))}</span></button>
              <button type="button" class="btn btn--secondary" data-action="add-break">${iconSvg('coffee', 16)}<span>${esc(tr('tt.add_break'))}</span></button>
            </div>
          ` : ''}
        </div>
      `;
    }

    return `
      <div class="school-grid-wrap">
        <table class="school-table" aria-label="${esc(tr('tt.table_aria'))}">
          <thead>
            <tr>
              <th class="school-th school-th--time">${esc(tr('tt.col_time'))}</th>
              ${weekdays.map((d) => {
                const isToday = d.pos === todayPos;
                return `
                  <th class="school-th ${isToday ? 'school-th--today' : ''}">
                    <span class="school-day-head">
                      <span class="school-day-head__name">${esc(d.full)}</span>
                      ${isToday ? `<span class="school-today-badge">${esc(tr('common.today'))}</span>` : ''}
                    </span>
                  </th>
                `;
              }).join('')}
            </tr>
          </thead>
          <tbody>
            ${rows.map((row) => {
              if (row.kind === 'break') {
                return `
                  <tr class="school-row school-row--break">
                    <td class="school-td school-td--time">
                      ${editable ? `
                        <button type="button" class="school-time-btn school-time-btn--break" data-edit-row="${esc(row.key)}" title="${esc(tr('tt.edit_break_title'))}">
                          <span class="school-time-btn__range">${esc(row.startTime)}–${esc(row.endTime)}</span>
                        </button>
                      ` : `
                        <div class="school-time-static">
                          <span class="school-time-btn__range">${esc(row.startTime)}–${esc(row.endTime)}</span>
                        </div>
                      `}
                    </td>
                    <td class="school-td school-td--break-bar" colspan="5">
                      ${editable ? `
                        <button type="button" class="school-break-pill" data-edit-row="${esc(row.key)}">
                          ${iconSvg('coffee', 13)}
                          <span class="school-break-pill__title">${esc(row.title)}</span>
                          <span class="school-break-pill__time">${esc(row.startTime)}–${esc(row.endTime)}</span>
                        </button>
                      ` : `
                        <div class="school-break-pill is-static">
                          ${iconSvg('coffee', 13)}
                          <span class="school-break-pill__title">${esc(row.title)}</span>
                          <span class="school-break-pill__time">${esc(row.startTime)}–${esc(row.endTime)}</span>
                        </div>
                      `}
                    </td>
                  </tr>
                `;
              }

              return `
                <tr class="school-row school-row--lesson">
                  <td class="school-td school-td--time">
                    ${editable ? `
                      <button type="button" class="school-time-btn" data-edit-row="${esc(row.key)}" title="${esc(tr('tt.edit_time_title'))}">
                        <span class="school-time-btn__num">${esc(tr('tt.period_short', { n: row.lessonNumber }))}</span>
                        <span class="school-time-btn__range">${esc(row.startTime)}–${esc(row.endTime)}</span>
                      </button>
                    ` : `
                      <div class="school-time-static">
                        <span class="school-time-btn__num">${esc(tr('tt.period_short', { n: row.lessonNumber }))}</span>
                        <span class="school-time-btn__range">${esc(row.startTime)}–${esc(row.endTime)}</span>
                      </div>
                    `}
                  </td>
                  ${weekdays.map((d) => {
                    const cell = row.cells[d.pos];
                    const isToday = d.pos === todayPos;
                    if (cell && cell.subject) {
                      const edgeColor = getSubjectColor(state.base, cell.subject);
                      const metaParts = [cell.room, cell.teacher].filter(Boolean);
                      const metaStr = metaParts.join(' · ');
                      const fullTitle = [cell.subject, cell.room, cell.teacher].filter(Boolean).join(' · ');
                      const inner = `
                        <span class="school-lesson-card__body">
                          <span class="school-lesson__subject" data-fit-subject="${esc(cell.subject)}"><span class="school-line">${esc(cell.subject)}</span></span>
                          ${metaStr ? `<span class="school-lesson__meta">${esc(metaStr)}</span>` : ''}
                        </span>
                      `;
                      return `
                        <td class="school-td ${isToday ? 'school-td--today' : ''}">
                          ${editable ? `
                            <button
                              type="button"
                              class="school-lesson-card"
                              style="--lesson-edge:${esc(edgeColor)}"
                              title="${esc(fullTitle)}"
                              data-edit-cell="${esc(row.key)}"
                              data-day-pos="${d.pos}"
                            >${inner}</button>
                          ` : `
                            <div class="school-lesson-card is-static" style="--lesson-edge:${esc(edgeColor)}" title="${esc(fullTitle)}">${inner}</div>
                          `}
                        </td>
                      `;
                    }
                    return `
                      <td class="school-td ${isToday ? 'school-td--today' : ''}">
                        ${editable ? `
                          <button
                            type="button"
                            class="school-empty-cell"
                            data-edit-cell="${esc(row.key)}"
                            data-day-pos="${d.pos}"
                            aria-label="${esc(tr('tt.edit_cell_aria', { day: d.full, n: row.lessonNumber }))}"
                          >${iconSvg('plus', 14)}</button>
                        ` : '<div class="school-empty-cell is-static" aria-hidden="true"></div>'}
                      </td>
                    `;
                  }).join('')}
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderMobileDayList(editable) {
    const todayPos = getTodayWeekdayPos();
    const weekdays = getWeekdays();
    const activeDay = state.selectedMobileDay;
    const rows = state.model.rows;

    return `
      <div class="school-mobile-view">
        <div class="school-day-tabs" role="tablist" aria-label="${esc(tr('tt.mobile_day_aria'))}">
          ${weekdays.map((d) => {
            const selected = d.pos === activeDay;
            const isToday = d.pos === todayPos;
            return `
              <button
                type="button"
                role="tab"
                aria-selected="${selected ? 'true' : 'false'}"
                class="school-day-tab ${selected ? 'is-active' : ''} ${isToday ? 'is-today' : ''}"
                data-mobile-day="${d.pos}"
              >
                <span>${esc(d.short)}</span>
                ${isToday ? '<span class="school-day-tab__dot" aria-hidden="true"></span>' : ''}
              </button>
            `;
          }).join('')}
        </div>

        ${rows.length === 0 ? `
          <div class="school-empty-card">
            <p class="school-empty-card__desc">${esc(tr('tt.mobile_no_rows'))}</p>
          </div>
        ` : `
          <div class="row-carrier school-mobile-list">
            ${rows.map((row) => {
              if (row.kind === 'break') {
                return `
                  <div class="school-mobile-break">
                    ${editable ? `
                      <button type="button" class="school-mobile-break__btn" data-edit-row="${esc(row.key)}">
                        ${iconSvg('coffee', 14)}
                        <span class="school-mobile-break__title">${esc(row.title)}</span>
                        <span class="school-mobile-break__time">${esc(row.startTime)}–${esc(row.endTime)}</span>
                      </button>
                    ` : `
                      <div class="school-mobile-break__btn is-static">
                        ${iconSvg('coffee', 14)}
                        <span class="school-mobile-break__title">${esc(row.title)}</span>
                        <span class="school-mobile-break__time">${esc(row.startTime)}–${esc(row.endTime)}</span>
                      </div>
                    `}
                  </div>
                `;
              }

              const cell = row.cells[activeDay];
              const hasContent = Boolean(cell && cell.subject);
              const edgeColor = hasContent ? getSubjectColor(state.base, cell.subject) : '';
              const metaParts = hasContent ? [cell.room, cell.teacher].filter(Boolean) : [];
              const metaStr = metaParts.join(' · ');

              return `
                <div class="school-mobile-row ${hasContent ? 'has-lesson' : 'is-free'}" ${hasContent ? `style="--lesson-edge:${esc(edgeColor)}"` : ''}>
                  ${editable ? `
                    <button type="button" class="school-mobile-row__time" data-edit-row="${esc(row.key)}" title="${esc(tr('tt.mobile_time_title'))}">
                      <span class="school-mobile-row__num">${row.lessonNumber}.</span>
                      <span class="school-mobile-row__span">${esc(row.startTime)}<br>${esc(row.endTime)}</span>
                    </button>
                  ` : `
                    <div class="school-mobile-row__time is-static">
                      <span class="school-mobile-row__num">${row.lessonNumber}.</span>
                      <span class="school-mobile-row__span">${esc(row.startTime)}<br>${esc(row.endTime)}</span>
                    </div>
                  `}

                  ${editable ? `
                    <button type="button" class="school-mobile-row__main" data-edit-cell="${esc(row.key)}" data-day-pos="${activeDay}">
                      ${hasContent ? `
                        <span class="school-mobile-row__subject" data-fit-subject="${esc(cell.subject)}"><span class="school-line">${esc(cell.subject)}</span></span>
                        ${metaStr ? `<span class="school-mobile-row__meta">${esc(metaStr)}</span>` : ''}
                      ` : `<span class="school-mobile-row__empty">${esc(tr('tt.free_period_tap'))}</span>`}
                    </button>
                  ` : `
                    <div class="school-mobile-row__main is-static">
                      ${hasContent ? `
                        <span class="school-mobile-row__subject" data-fit-subject="${esc(cell.subject)}"><span class="school-line">${esc(cell.subject)}</span></span>
                        ${metaStr ? `<span class="school-mobile-row__meta">${esc(metaStr)}</span>` : ''}
                      ` : `<span class="school-mobile-row__empty">${esc(tr('tt.free_period'))}</span>`}
                    </div>
                  `}
                </div>
              `;
            }).join('')}
          </div>
        `}
      </div>
    `;
  }

  function renderBody() {
    if (state.loading) {
      return `
        <div class="school-loading" role="status">
          <div class="school-skeleton school-skeleton--bar"></div>
          <div class="school-skeleton school-skeleton--grid"></div>
        </div>
      `;
    }

    if (state.error) {
      return `
        <div class="school-empty-card">
          <h2 class="school-empty-card__title">${esc(tr('err.load_timetables'))}</h2>
          <p class="school-empty-card__desc">${esc(state.error)}</p>
          <div class="school-empty-card__actions">
            <button type="button" class="btn btn--secondary" data-action="reload">${esc(tr('common.retry'))}</button>
          </div>
        </div>
      `;
    }

    if (state.base?.scheduleDenied) {
      return `
        <div class="school-empty-card">
          <div class="school-empty-card__icon">${iconSvg('lock', 24)}</div>
          <h2 class="school-empty-card__title">${esc(tr('err.no_schedule_access_title'))}</h2>
          <p class="school-empty-card__desc">${esc(tr('err.no_schedule_access_desc'))}</p>
        </div>
      `;
    }

    if (!state.visibleMembers || state.visibleMembers.length === 0) {
      return `
        <div class="school-empty-card">
          <div class="school-empty-card__icon">${iconSvg('users', 24)}</div>
          <h2 class="school-empty-card__title">${esc(tr('err.no_children_title'))}</h2>
          <p class="school-empty-card__desc">${esc(tr('err.no_children_desc'))}</p>
          ${state.base?.isAdmin ? `
            <div class="school-empty-card__actions">
              <a class="btn btn--primary" href="/settings/modules/ext/school">
                ${iconSvg('settings', 16)}
                <span>${esc(tr('err.go_to_settings'))}</span>
              </a>
            </div>
          ` : ''}
        </div>
      `;
    }

    const canWrite = canWriteSelected();
    const editable = isEditActive();
    const member = state.visibleMembers.find((m) => Number(m.id) === Number(state.selectedMemberId));

    const headerBars = `
      <div class="school-nav-header">
        ${renderMemberChips()}
        ${renderSectionTabs()}
      </div>
    `;

    if (state.activeTab === 'grades') {
      return `
        ${headerBars}
        ${renderGradesTab()}
      `;
    }

    if (state.activeTab === 'documents') {
      return `
        ${headerBars}
        ${renderDocumentsTab()}
      `;
    }

    if (!state.model) {
      return `
        ${headerBars}
        <div class="school-empty-card">
          <div class="school-empty-card__icon">${iconSvg('school', 24)}</div>
          <h2 class="school-empty-card__title">${esc(tr('tt.no_plan_title', { name: member?.display_name || tr('common.member') }))}</h2>
          <p class="school-empty-card__desc">${esc(tr('tt.no_plan_desc'))}</p>
          ${canWrite ? `
            <div class="school-empty-card__actions">
              <button type="button" class="btn btn--primary" data-action="create-plan">
                ${iconSvg('plus', 16)}
                <span>${esc(tr('tt.create_plan'))}</span>
              </button>
            </div>
          ` : ''}
        </div>
      `;
    }

    if (!state.model.isShared && !canWrite) {
      return `
        ${headerBars}
        <div class="school-empty-card">
          <div class="school-empty-card__icon">${iconSvg('lock', 24)}</div>
          <h2 class="school-empty-card__title">${esc(tr('tt.draft_locked_title'))}</h2>
          <p class="school-empty-card__desc">${esc(tr('tt.draft_locked_desc'))}</p>
        </div>
      `;
    }

    return `
      ${headerBars}
      ${renderTodayStrip(editable)}
      ${renderDesktopGrid(editable)}
      ${renderMobileDayList(editable)}
    `;
  }

  function renderView() {
    if (signal?.aborted) return;

    const prevScroll = container.querySelector('.school-body')?.scrollTop || 0;
    const isDocsTab = state.activeTab === 'documents';
    const isGradesTab = state.activeTab === 'grades';
    const isTimetableTab = !isDocsTab && !isGradesTab;
    const canToggleEdit = Boolean(isTimetableTab && state.base && state.model && canWriteSelected());
    const editable = isTimetableTab && isEditActive();
    const canWriteGrades = Boolean(isGradesTab && state.base && state.visibleMembers.length > 0 && canWriteSelected());
    const canWriteDocs = Boolean(isDocsTab && state.base && state.visibleMembers.length > 0 && canWriteDocuments(state.base));

    container.replaceChildren();
    container.insertAdjacentHTML('beforeend', `
      <div class="page-toolbar school-toolbar">
        <h1 class="page-toolbar__title">${esc(tr('menu'))}</h1>
        <div class="page-toolbar__actions school-toolbar__actions ${editable ? 'is-editing' : ''}">
          ${canToggleEdit ? `
            <label class="school-edit-toggle ${editable ? 'is-active' : ''}" title="${esc(editable ? tr('toolbar.edit_lock') : tr('toolbar.edit_unlock'))}">
              <span class="school-edit-toggle__icon">${iconSvg(editable ? 'unlock' : 'lock', 14)}</span>
              <span class="school-edit-toggle__label">${esc(tr('toolbar.edit'))}</span>
              <input
                type="checkbox"
                role="switch"
                class="school-toggle school-toggle--sm"
                data-toggle-edit-mode
                aria-label="${esc(tr('toolbar.edit_aria'))}"
                ${editable ? 'checked' : ''}
              >
            </label>
          ` : ''}
          ${editable ? `
            <button type="button" class="btn btn--secondary btn--sm" data-action="add-break">
              ${iconSvg('coffee', 16)}
              <span class="school-btn-label">${esc(tr('toolbar.break'))}</span>
            </button>
            <button type="button" class="btn btn--primary btn--sm" data-action="add-lesson">
              ${iconSvg('plus', 16)}
              <span class="school-btn-label">${esc(tr('toolbar.lesson'))}</span>
            </button>
            <button type="button" class="btn btn--secondary btn--icon" data-action="manage-plan" aria-label="${esc(tr('toolbar.manage_plan'))}" title="${esc(tr('toolbar.manage_plan'))}">
              ${iconSvg('more', 18)}
            </button>
          ` : ''}
          ${canWriteGrades ? `
            <button type="button" class="btn btn--secondary btn--sm" data-action="add-grade-subject" title="${esc(tr('toolbar.add_subject_title'))}">
              ${iconSvg('plus', 16)}
              <span class="school-btn-label">${esc(tr('toolbar.add_subject'))}</span>
            </button>
            <button type="button" class="btn btn--secondary btn--sm" data-action="open-zeugnis" title="${esc(tr('toolbar.report_card_title'))}">
              ${iconSvg('award', 16)}
              <span class="school-btn-label">${esc(tr('toolbar.report_card'))}</span>
            </button>
            <button type="button" class="btn btn--primary btn--sm" data-action="add-grade" title="${esc(tr('toolbar.add_grade_title'))}">
              ${iconSvg('plus', 16)}
              <span class="school-btn-label">${esc(tr('toolbar.add_grade'))}</span>
            </button>
          ` : ''}
          ${canWriteDocs ? `
            <button type="button" class="btn btn--secondary btn--sm" data-action="link-doc" title="${esc(tr('toolbar.link_doc_title'))}">
              ${iconSvg('link', 16)}
              <span class="school-btn-label">${esc(tr('toolbar.link_doc'))}</span>
            </button>
            <button type="button" class="btn btn--primary btn--sm" data-action="upload-doc" title="${esc(tr('toolbar.upload_doc_title'))}">
              ${iconSvg('upload', 16)}
              <span class="school-btn-label">${esc(tr('toolbar.upload_doc'))}</span>
            </button>
          ` : ''}
        </div>
      </div>
      <div class="app-page__body school-body page-scrollport" data-scroll-port="school">
        <div class="school-notice-slot" data-school-notice-slot></div>
        ${renderBody()}
      </div>
    `);

    updateNoticeSlot();

    const bodyEl = container.querySelector('.school-body');
    if (bodyEl && prevScroll > 0) {
      bodyEl.scrollTop = prevScroll;
    }

    watchLayoutResize();
    scheduleLabelFit();
  }

  container.addEventListener('change', (e) => {
    const planSel = e.target.closest('[data-select-pattern]');
    if (planSel) {
      state.selectedPatternId = Number(planSel.value);
      state.editMode = false;
      rebuildSelectedModel();
      renderView();
      return;
    }

    const yearSel = e.target.closest('[data-grade-year-select]');
    if (yearSel) {
      state.gradeSchoolYear = yearSel.value;
      renderView();
      return;
    }

    const editToggle = e.target.closest('[data-toggle-edit-mode]');
    if (!editToggle) return;
    if (!canWriteSelected() || !state.model) {
      state.editMode = false;
      renderView();
      return;
    }
    state.editMode = Boolean(editToggle.checked);
    renderView();
  }, { signal });

  container.addEventListener('input', (e) => {
    const docSearch = e.target.closest('[data-doc-search]');
    if (!docSearch) return;
    state.docQuery = docSearch.value;
    const pos = docSearch.selectionStart;
    renderView();
    const nextInp = container.querySelector('[data-doc-search]');
    if (nextInp) {
      nextInp.focus({ preventScroll: true });
      if (typeof pos === 'number') {
        try { nextInp.setSelectionRange(pos, pos); } catch { /* ignore */ }
      }
    }
  }, { signal });

  container.addEventListener('click', (e) => {
    const memberBtn = e.target.closest('[data-select-member]');
    if (memberBtn) {
      const nextId = Number(memberBtn.dataset.selectMember);
      if (nextId !== Number(state.selectedMemberId)) {
        state.selectedMemberId = nextId;
        state.selectedPatternId = null;
        state.activeTab = 'timetable';
        state.editMode = false;
        state.gradesHiddenExpanded = false;
        state.docScope = 'child';
        state.docQuery = '';
        rebuildSelectedModel();
        renderView();
      }
      return;
    }

    const tabBtn = e.target.closest('[data-select-tab]');
    if (tabBtn) {
      const rawTab = tabBtn.dataset.selectTab;
      const nextTab = ['timetable', 'grades', 'documents'].includes(rawTab) ? rawTab : 'timetable';
      if (nextTab !== state.activeTab) {
        state.activeTab = nextTab;
        if (nextTab !== 'timetable') {
          state.editMode = false;
        }
        renderView();
      }
      return;
    }

    const termBtn = e.target.closest('[data-grade-term]');
    if (termBtn) {
      const raw = termBtn.dataset.gradeTerm;
      state.gradeTerm = raw === 'all' ? 'all' : (Number(raw) === 2 ? 2 : 1);
      renderView();
      return;
    }

    const addGradeForBtn = e.target.closest('[data-add-grade-for]');
    if (addGradeForBtn) {
      openGradeDialog({ subjectName: addGradeForBtn.dataset.addGradeFor });
      return;
    }

    const editGradeBtn = e.target.closest('[data-edit-grade-id]');
    if (editGradeBtn) {
      const gId = editGradeBtn.dataset.editGradeId;
      const subjName = editGradeBtn.dataset.editGradeSubj;
      const yd = getStoredYearData(state.base, state.selectedMemberId, state.gradeSchoolYear);
      const subjRec = yd.s.find((x) => normalizeSubjectKey(x.n) === normalizeSubjectKey(subjName));
      const found = subjRec?.e?.find((x) => x.id === gId);
      if (found) openGradeDialog({ subjectName: subjRec.n, existingGrade: found });
      return;
    }

    const editGSubjBtn = e.target.closest('[data-edit-grade-subj]');
    if (editGSubjBtn) {
      const gm = buildGradesViewModel(
        state.base,
        state.selectedMemberId,
        state.gradeSchoolYear,
        state.model,
        state.gradeTerm
      );
      const subj = gm.subjects.find((s) => s.key === editGSubjBtn.dataset.editGradeSubj);
      if (subj) openEditGradeSubjectDialog(subj);
      return;
    }

    const hideGSubjBtn = e.target.closest('[data-hide-grade-subj]');
    if (hideGSubjBtn && canWriteSelected()) {
      const subjName = hideGSubjBtn.dataset.hideGradeSubj;
      hideGSubjBtn.disabled = true;
      hideSubjectInGrades(state.base, state.selectedMemberId, state.gradeSchoolYear, subjName)
        .then(async () => {
          await reload(true, { silent: true });
          showNotice(tr('grades.ok_hidden', { name: subjName }));
        })
        .catch((err) => {
          hideGSubjBtn.disabled = false;
          showNotice(err?.message || tr('grades.err_hide'), 'danger');
        });
      return;
    }

    const unhideGSubjBtn = e.target.closest('[data-unhide-grade-subj]');
    if (unhideGSubjBtn && canWriteSelected()) {
      const subjName = unhideGSubjBtn.dataset.unhideGradeSubj;
      unhideGSubjBtn.disabled = true;
      unhideSubjectInGrades(state.base, state.selectedMemberId, state.gradeSchoolYear, subjName)
        .then(async () => {
          await reload(true, { silent: true });
          showNotice(tr('grades.ok_unhidden', { name: subjName }));
        })
        .catch((err) => {
          unhideGSubjBtn.disabled = false;
          showNotice(err?.message || tr('grades.err_unhide'), 'danger');
        });
      return;
    }

    const toggleHiddenBtn = e.target.closest('[data-toggle-hidden-subjects]');
    if (toggleHiddenBtn) {
      state.gradesHiddenExpanded = !state.gradesHiddenExpanded;
      toggleHiddenBtn.setAttribute('aria-expanded', state.gradesHiddenExpanded ? 'true' : 'false');
      const panel = container.querySelector('[data-hidden-subjects-panel]');
      const chev = toggleHiddenBtn.querySelector('.school-hidden-box__chevron');
      if (panel) panel.hidden = !state.gradesHiddenExpanded;
      if (chev) chev.classList.toggle('is-open', state.gradesHiddenExpanded);
      return;
    }

    const openZgBtn = e.target.closest('[data-open-zeugnis-subj]');
    if (openZgBtn) {
      openZeugnisDialog(openZgBtn.dataset.openZeugnisSubj);
      return;
    }

    const docScopeBtn = e.target.closest('[data-doc-scope]');
    if (docScopeBtn) {
      const nextScope = docScopeBtn.dataset.docScope;
      if (['child', 'general', 'all'].includes(nextScope) && nextScope !== state.docScope) {
        state.docScope = nextScope;
        renderView();
      }
      return;
    }

    const archivedBtn = e.target.closest('[data-doc-toggle-archived]');
    if (archivedBtn) {
      state.docShowArchived = !state.docShowArchived;
      if (state.docShowArchived && !state.docsArchivedLoaded) {
        refreshSchoolDocs({ includeArchived: true, silent: false });
      } else {
        renderView();
      }
      return;
    }

    const openDocBtn = e.target.closest('[data-open-doc]');
    if (openDocBtn) {
      const id = Number(openDocBtn.dataset.openDoc);
      const pool = state.docShowArchived ? state.docsArchived : state.docsActive;
      const doc = pool.find((d) => Number(d.id) === id);
      if (doc) openPreviewDocDialog(doc);
      return;
    }

    const mobileDayBtn = e.target.closest('[data-mobile-day]');
    if (mobileDayBtn) {
      state.selectedMobileDay = Number(mobileDayBtn.dataset.mobileDay);
      renderView();
      return;
    }

    const actionEl = e.target.closest('[data-action]');
    if (actionEl) {
      const action = actionEl.dataset.action;
      if (action === 'reload') {
        reload(true);
      } else if (action === 'add-grade') {
        openGradeDialog({});
      } else if (action === 'open-zeugnis') {
        openZeugnisDialog(null);
      } else if (action === 'add-grade-subject') {
        openAddGradeSubjectDialog();
      } else if (action === 'add-school-year') {
        openAddSchoolYearDialog();
      } else if (action === 'reload-docs') {
        refreshSchoolDocs({ includeArchived: state.docShowArchived, silent: false });
      } else if (action === 'upload-doc') {
        openUploadDocDialog();
      } else if (action === 'link-doc') {
        openLinkExistingDocDialog();
      } else if (action === 'create-plan' && canWriteSelected()) {
        openCreatePlanDialog({ isNewTerm: false });
      } else if (action === 'new-term-plan' && isEditActive()) {
        openCreatePlanDialog({ isNewTerm: true });
      } else if (action === 'add-lesson' && isEditActive()) {
        openRowDialog('lesson', null);
      } else if (action === 'add-break' && isEditActive()) {
        openRowDialog('break', null);
      } else if (action === 'manage-plan' && isEditActive()) {
        openPlanManageDialog();
      } else if (action === 'toggle-share' && isEditActive()) {
        toggleShareQuick();
      }
      return;
    }

    if (!isEditActive()) return;

    const editRowBtn = e.target.closest('[data-edit-row]');
    if (editRowBtn && state.model) {
      const row = state.model.rows.find((r) => r.key === editRowBtn.dataset.editRow);
      if (row) openRowDialog(row.kind, row);
      return;
    }

    const editCellBtn = e.target.closest('[data-edit-cell]');
    if (editCellBtn && state.model) {
      const row = state.model.rows.find((r) => r.key === editCellBtn.dataset.editCell);
      const dayPos = Number(editCellBtn.dataset.dayPos);
      if (row && Number.isInteger(dayPos) && dayPos >= 0 && dayPos <= 4) {
        openCellDialog(row, dayPos);
      }
    }
  }, { signal });

  await reload(false);
}
