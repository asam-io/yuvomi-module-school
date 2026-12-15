import { esc } from '/utils/html.js';
import { iconSvg } from './lib/icons-1-0-1.js';
import { tr } from './lib/i18n-1-0-1.js';
import {
  MODULE_VERSION,
  SUBJECT_PALETTE,
  getPaletteColorName,
  getDefaults,
  isValidTime,
  normalizeHex,
  memberInitials,
  loadBaseData,
  saveHouseholdConfig,
  ensureSchoolCustomFields,
  saveSubjectColor,
  resetSubjectColor,
  getLegacyShiftTypes,
  migrateAndCleanupLegacyScheduleEntries,
  inspectSchoolScheduleFootprint,
  purgeAllSchoolScheduleData,
  isSchoolLessonShiftType
} from './lib/store-1-0-1.js';

function ensureSettingsStyles() {
  document.querySelectorAll('link[data-school-settings-css]').forEach((el) => {
    if (el.getAttribute('data-school-settings-css') !== '1-0-1') el.remove();
  });
  if (document.querySelector('link[data-school-settings-css="1-0-1"]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/api/v1/modules/assets/school/settings-1-0-1.css';
  link.setAttribute('data-school-settings-css', '1-0-1');
  document.head.appendChild(link);
}

function captureScrollPositions(rootEl) {
  const saved = [];
  let node = rootEl;
  while (node && node !== document.documentElement) {
    if (node.scrollTop > 0 || node.scrollHeight > node.clientHeight) {
      saved.push({ el: node, top: node.scrollTop });
    }
    node = node.parentElement;
  }
  const docEl = document.scrollingElement || document.documentElement;
  return {
    nodes: saved,
    docTop: docEl ? docEl.scrollTop : 0,
    winY: window.scrollY || 0
  };
}

function restoreScrollPositions(snapshot) {
  if (!snapshot) return;
  for (const item of snapshot.nodes) {
    if (item.el && item.el.isConnected) {
      item.el.scrollTop = item.top;
    }
  }
  const docEl = document.scrollingElement || document.documentElement;
  if (docEl && docEl.scrollTop !== snapshot.docTop) {
    docEl.scrollTop = snapshot.docTop;
  }
  if ((window.scrollY || 0) !== snapshot.winY) {
    window.scrollTo(window.scrollX || 0, snapshot.winY);
  }
}

export async function render(container, { section }) {
  if (section === 'mine') {
    container.replaceChildren();
    return;
  }

  ensureSettingsStyles();

  let base = null;
  let loadErr = null;
  let colorsExpanded = false;
  let openSubjectKey = null;
  let membersStatus = '';
  let membersError = false;
  let colorStatusMsg = '';
  let colorStatusError = false;
  let defaultsStatus = '';
  let defaultsError = false;
  let cleanupStatus = '';
  let cleanupError = false;
  let purgeStep = 0; // 0 = idle, 1 = confirm 1/2, 2 = confirm 2/2
  let purgeBusy = false;
  let purgeStatus = '';
  let purgeError = false;
  let newSubjectHex = SUBJECT_PALETTE[0].hex;

  async function refresh(focusSubjectKey = null) {
    try {
      base = await loadBaseData();
      loadErr = null;
    } catch (err) {
      loadErr = err?.message || tr('set.err_status');
    }
    paint(focusSubjectKey);
  }

  function syncColorsDisclosureInPlace() {
    const masterBtn = container.querySelector('[data-toggle-colors-list]');
    const listEl = container.querySelector('[data-colors-list-panel]');
    const previewDots = container.querySelector('[data-colors-preview-dots]');
    const chevron = masterBtn?.querySelector('.school-set__chevron');

    if (masterBtn) masterBtn.setAttribute('aria-expanded', colorsExpanded ? 'true' : 'false');
    if (listEl) listEl.hidden = !colorsExpanded;
    if (previewDots) previewDots.hidden = colorsExpanded;
    if (chevron) chevron.classList.toggle('is-open', colorsExpanded);

    if (!colorsExpanded) {
      openSubjectKey = null;
      syncSubjectPanelsInPlace();
    }
  }

  function syncSubjectPanelsInPlace() {
    container.querySelectorAll('[data-subject-item]').forEach((item) => {
      const key = item.getAttribute('data-subject-item');
      const isOpen = Boolean(colorsExpanded && openSubjectKey === key);
      const trigger = item.querySelector('[data-toggle-subject]');
      const panel = item.querySelector('[data-subject-picker-panel]');
      const chevron = trigger?.querySelector('.school-set__chevron');

      if (trigger) trigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      if (panel) panel.hidden = !isOpen;
      if (chevron) chevron.classList.toggle('is-open', isOpen);
    });
  }

  function paint(focusSubjectKey = null) {
    const scrollSnap = captureScrollPositions(container);
    const prevHeight = container.offsetHeight;
    if (prevHeight > 0) {
      container.style.minHeight = `${prevHeight}px`;
    }

    const defs = getDefaults(base);
    const hasSubject = Boolean(base?.fields?.subject);
    const hasTeacher = Boolean(base?.fields?.teacher);
    const hasRoom = Boolean(base?.fields?.room);
    const allFieldsReady = hasSubject && hasTeacher && hasRoom;

    const totalPlans = base?.schoolPatterns?.length || 0;
    const sharedPlans = (base?.schoolPatterns || []).filter((p) => p.is_active).length;
    const lessonSlots = (base?.shiftTypes || []).filter((st) => isSchoolLessonShiftType(st)).length;
    const legacyTypes = getLegacyShiftTypes(base);
    const footprint = base ? inspectSchoolScheduleFootprint(base) : { patterns: [], shiftTypes: [], overrides: [], customFields: [], totalCount: 0 };
    const subjectEntries = base?.subjectColors?.entries || [];

    const allMembers = base?.members || [];
    const childMembers = allMembers.filter((m) => m.family_role === 'child');
    const otherMembers = allMembers.filter((m) => m.family_role !== 'child');
    const extraSet = new Set((base?.config?.extraMemberIds || []).map(Number));

    const previewDots = subjectEntries.slice(0, 6).map((e) =>
      `<span class="school-set__preview-dot" style="background:${esc(e.color)}"></span>`
    ).join('');

    const countText = subjectEntries.length === 1
      ? tr('set.colors_count_one')
      : tr('set.colors_count_many', { count: subjectEntries.length });

    container.replaceChildren();
    container.insertAdjacentHTML('beforeend', `
      <div class="school-set">
        <div class="school-set__section">
          <h3>${esc(tr('set.people_heading'))}</h3>
          <p class="form-hint">${esc(tr('set.people_hint'))}</p>
          ${membersStatus ? `<p class="school-set__status ${membersError ? 'is-error' : ''}" role="status">${esc(membersStatus)}</p>` : ''}

          <div class="school-set__card">
            ${childMembers.map((m) => `
              <div class="school-set__row">
                <div class="school-set__person">
                  <span class="school-set__avatar" style="background:${esc(m.avatar_color || '#00668F')}">${esc(memberInitials(m.display_name))}</span>
                  <span class="school-set__person-name">${esc(m.display_name)}</span>
                </div>
                <span class="school-set__role-pill">${esc(tr('set.people_default_child'))}</span>
              </div>
            `).join('')}

            ${otherMembers.map((m) => {
              const enabled = extraSet.has(Number(m.id));
              return `
                <label class="school-set__row" style="cursor:pointer;">
                  <div class="school-set__person">
                    <span class="school-set__avatar" style="background:${esc(m.avatar_color || '#677079')}">${esc(memberInitials(m.display_name))}</span>
                    <span class="school-set__person-name">${esc(m.display_name)}</span>
                  </div>
                  <input
                    type="checkbox"
                    role="switch"
                    class="school-set__toggle"
                    aria-label="${esc(tr('set.people_toggle_aria', { name: m.display_name }))}"
                    data-toggle-member="${m.id}"
                    ${enabled ? 'checked' : ''}
                  >
                </label>
              `;
            }).join('')}

            ${allMembers.length === 0 ? `
              <div class="school-set__row">
                <span class="form-hint">${esc(tr('set.people_empty'))}</span>
              </div>
            ` : ''}
          </div>
        </div>

        <div class="school-set__section">
          <h3>${esc(tr('set.colors_heading'))}</h3>
          <p class="form-hint">${esc(tr('set.colors_hint'))}</p>
          ${colorStatusMsg ? `<p class="school-set__status ${colorStatusError ? 'is-error' : ''}" role="status">${esc(colorStatusMsg)}</p>` : ''}

          <div class="school-set__card">
            <button
              type="button"
              class="school-set__disclosure-btn"
              aria-expanded="${colorsExpanded ? 'true' : 'false'}"
              data-toggle-colors-list
            >
              <span class="school-set__disclosure-left">
                <span class="school-set__disclosure-title">${esc(tr('set.colors_list_title'))}</span>
                <span class="school-set__disclosure-count">${esc(countText)}</span>
              </span>
              <span class="school-set__disclosure-right">
                ${previewDots ? `<span class="school-set__preview-dots" data-colors-preview-dots aria-hidden="true"${colorsExpanded ? ' hidden' : ''}>${previewDots}</span>` : ''}
                <span class="school-set__chevron ${colorsExpanded ? 'is-open' : ''}">${iconSvg('chevronDown', 16)}</span>
              </span>
            </button>

            <div class="school-set__subject-list" data-colors-list-panel${colorsExpanded ? '' : ' hidden'}>
              ${subjectEntries.length === 0 ? `
                <div class="school-set__row">
                  <span class="form-hint">${esc(tr('set.colors_empty'))}</span>
                </div>
              ` : subjectEntries.map((entry) => {
                const isOpen = Boolean(colorsExpanded && openSubjectKey === entry.key);
                return `
                  <div class="school-set__subject-item" data-subject-item="${esc(entry.key)}">
                    <button
                      type="button"
                      class="school-set__subject-trigger"
                      aria-expanded="${isOpen ? 'true' : 'false'}"
                      data-toggle-subject="${esc(entry.key)}"
                    >
                      <span class="school-set__subject-badge" style="--subj-color:${esc(entry.color)}">${esc(entry.name)}</span>
                      <span class="school-set__subject-right">
                        <span>${esc(entry.isCustom ? tr('set.colors_custom') : tr('set.colors_auto'))}</span>
                        <span class="school-set__chevron ${isOpen ? 'is-open' : ''}">${iconSvg('chevronDown', 15)}</span>
                      </span>
                    </button>

                    <div class="school-set__picker-panel" data-subject-picker-panel${isOpen ? '' : ' hidden'}>
                      <div class="school-set__swatches" role="radiogroup" aria-label="${esc(tr('set.colors_radio_aria', { name: entry.name }))}">
                        ${SUBJECT_PALETTE.map((sw, idx) => {
                          const selected = entry.color.toUpperCase() === sw.hex.toUpperCase();
                          const swName = getPaletteColorName(idx, sw.name);
                          return `
                            <button
                              type="button"
                              class="school-set__swatch ${selected ? 'is-selected' : ''}"
                              style="background:${esc(sw.hex)}"
                              title="${esc(swName)}"
                              aria-label="${esc(entry.name)}: ${esc(swName)}"
                              aria-checked="${selected ? 'true' : 'false'}"
                              role="radio"
                              data-pick-subject="${esc(entry.name)}"
                              data-pick-subject-key="${esc(entry.key)}"
                              data-pick-color="${esc(sw.hex)}"
                            ></button>
                          `;
                        }).join('')}
                        <label class="school-set__custom-color" title="${esc(tr('set.colors_custom_title'))}">
                          ${iconSvg('plus', 14)}
                          <input
                            type="color"
                            value="${esc(entry.color)}"
                            aria-label="${esc(tr('set.colors_custom_aria', { name: entry.name }))}"
                            data-custom-subject="${esc(entry.name)}"
                            data-custom-subject-key="${esc(entry.key)}"
                          >
                        </label>
                      </div>
                      <div class="school-set__picker-foot">
                        <span>${esc(tr('set.colors_current'))} <code>${esc(entry.color)}</code></span>
                        ${entry.isCustom ? `
                          <button type="button" class="school-set__reset-btn" data-reset-subject="${esc(entry.name)}" data-reset-subject-key="${esc(entry.key)}">
                            ${iconSvg('rotateCcw', 12)}
                            <span>${esc(tr('common.reset'))}</span>
                          </button>
                        ` : ''}
                      </div>
                    </div>
                  </div>
                `;
              }).join('')}

              <form id="school-add-color-form" class="school-set__add-color" novalidate>
                <input type="text" name="subjectName" class="form-input" maxlength="120" placeholder="${esc(tr('set.colors_add_ph'))}" aria-label="${esc(tr('set.colors_add_aria'))}">
                <label class="school-set__custom-color" style="background:${esc(newSubjectHex)};border-color:transparent;" title="${esc(tr('set.colors_pick_title'))}">
                  <input type="color" name="subjectHex" value="${esc(newSubjectHex)}" aria-label="${esc(tr('set.colors_pick_aria'))}" data-new-subject-hex>
                </label>
                <button type="submit" class="btn btn--secondary btn--sm">${esc(tr('common.add'))}</button>
              </form>
            </div>
          </div>
        </div>

        <div class="school-set__section">
          <h3>${esc(tr('set.defaults_heading'))}</h3>
          <p class="form-hint">${esc(tr('set.defaults_hint'))}</p>

          <form id="school-settings-form" class="school-set__card" novalidate>
            <div class="school-set__row">
              <label class="form-label" for="school-def-lesson" style="margin:0;">${esc(tr('set.defaults_lesson'))}</label>
              <input id="school-def-lesson" name="lessonMinutes" type="number" min="10" max="180" class="form-input" style="max-width:120px;" value="${defs.lessonMinutes}">
            </div>
            <div class="school-set__row">
              <label class="form-label" for="school-def-break" style="margin:0;">${esc(tr('set.defaults_break'))}</label>
              <input id="school-def-break" name="breakMinutes" type="number" min="5" max="120" class="form-input" style="max-width:120px;" value="${defs.breakMinutes}">
            </div>
            <div class="school-set__row">
              <label class="form-label" for="school-def-start" style="margin:0;">${esc(tr('set.defaults_start'))}</label>
              <input id="school-def-start" name="firstStart" type="time" class="form-input" style="max-width:140px;" value="${esc(defs.firstStart)}">
            </div>
            <div class="school-set__row">
              <label class="form-label" for="school-def-break-title" style="margin:0;">${esc(tr('set.defaults_break_title'))}</label>
              <input id="school-def-break-title" name="breakTitle" type="text" maxlength="40" class="form-input" style="max-width:200px;" value="${esc(defs.breakTitle)}">
            </div>
            <div class="school-set__row">
              <span class="school-set__status ${defaultsError ? 'is-error' : ''}">${esc(defaultsStatus)}</span>
              <button type="submit" class="btn btn--primary btn--sm">${esc(tr('common.save'))}</button>
            </div>
          </form>
        </div>

        <div class="school-set__section">
          <h3>${esc(tr('set.sched_heading'))}</h3>
          ${cleanupStatus ? `<p class="school-set__status ${cleanupError ? 'is-error' : ''}" role="status">${esc(cleanupStatus)}</p>` : ''}
          ${loadErr ? `<p class="form-hint" style="color:var(--color-danger);">${esc(loadErr)}</p>` : `
            <div class="school-set__card">
              <div class="school-set__row">
                <span>${esc(tr('set.sched_fields'))}</span>
                <strong style="color:${allFieldsReady ? 'var(--color-success)' : 'var(--color-warning)'};">${esc(allFieldsReady ? tr('set.sched_fields_ready') : tr('set.sched_fields_missing'))}</strong>
              </div>
              <div class="school-set__row">
                <span>${esc(tr('set.sched_plans'))}</span>
                <strong>${esc(tr('set.sched_plans_val', { total: totalPlans, shared: sharedPlans }))}</strong>
              </div>
              <div class="school-set__row">
                <span>${esc(tr('set.sched_slots'))}</span>
                <strong>${lessonSlots}</strong>
              </div>
              ${legacyTypes.length > 0 ? `
                <div class="school-set__row" style="flex-wrap:wrap;">
                  <span class="form-hint" style="flex:1;min-width:200px;">${esc(tr('set.sched_legacy_hint', { count: legacyTypes.length }))}</span>
                  <button type="button" class="btn btn--secondary btn--sm" data-cleanup-legacy>
                    ${iconSvg('trash', 14)}
                    <span>${esc(tr('set.sched_cleanup_btn'))}</span>
                  </button>
                </div>
              ` : ''}
              ${!allFieldsReady ? `
                <div class="school-set__row" style="justify-content:flex-end;">
                  <button type="button" class="btn btn--secondary btn--sm" data-init-fields>${esc(tr('set.sched_init_btn'))}</button>
                </div>
              ` : ''}
            </div>
          `}
        </div>

        <div class="school-set__section">
          <h3>${esc(tr('set.purge_heading'))}</h3>
          <p class="form-hint">${esc(tr('set.purge_desc'))}</p>
          ${purgeStatus ? `<p class="school-set__status ${purgeError ? 'is-error' : ''}" role="status">${esc(purgeStatus)}</p>` : ''}

          <div class="school-set__card school-set__purge-card">
            <div class="school-set__row">
              <span class="form-hint">
                ${esc(footprint.totalCount > 0
                  ? tr('set.purge_footprint', {
                      patterns: footprint.patterns.length,
                      slots: footprint.shiftTypes.length,
                      overrides: footprint.overrides.length,
                      fields: footprint.customFields.length
                    })
                  : tr('set.purge_empty'))}
              </span>
            </div>

            ${purgeStep === 0 ? `
              <div class="school-set__row" style="justify-content:flex-end;">
                <button
                  type="button"
                  class="btn btn--danger-outline btn--sm"
                  data-purge-step-1
                  ${footprint.totalCount === 0 || !base?.isAdmin ? 'disabled' : ''}
                >
                  ${iconSvg('trash', 14)}
                  <span>${esc(tr('set.purge_start_btn'))}</span>
                </button>
              </div>
            ` : purgeStep === 1 ? `
              <div class="school-set__confirm-box school-set__confirm-box--warn">
                <div class="school-set__confirm-head">
                  ${iconSvg('alertTriangle', 16)}
                  <strong>${esc(tr('set.purge_step1_title'))}</strong>
                </div>
                <p class="form-hint">${esc(tr('set.purge_step1_body', {
                  patterns: footprint.patterns.length,
                  slots: footprint.shiftTypes.length,
                  overrides: footprint.overrides.length,
                  fields: footprint.customFields.length
                }))}</p>
                <div class="school-set__confirm-actions">
                  <button type="button" class="btn btn--secondary btn--sm" data-purge-cancel>${esc(tr('common.cancel'))}</button>
                  <button type="button" class="btn btn--danger-outline btn--sm" data-purge-step-2>${esc(tr('set.purge_step1_next'))}</button>
                </div>
              </div>
            ` : `
              <div class="school-set__confirm-box school-set__confirm-box--danger">
                <div class="school-set__confirm-head">
                  ${iconSvg('alertTriangle', 16)}
                  <strong>${esc(tr('set.purge_step2_title'))}</strong>
                </div>
                <p class="form-hint">${esc(tr('set.purge_step2_body'))}</p>
                <div class="school-set__confirm-actions">
                  <button type="button" class="btn btn--secondary btn--sm" data-purge-cancel ${purgeBusy ? 'disabled' : ''}>${esc(tr('common.cancel'))}</button>
                  <button type="button" class="btn btn--danger btn--sm" data-purge-execute ${purgeBusy ? 'disabled' : ''}>
                    ${iconSvg('trash', 14)}
                    <span>${esc(tr('set.purge_step2_confirm'))}</span>
                  </button>
                </div>
              </div>
            `}
          </div>
        </div>

        <p class="school-set__ver">${esc(tr('set.version_footer', { version: MODULE_VERSION }))}</p>
      </div>
    `);

    restoreScrollPositions(scrollSnap);
    if (focusSubjectKey) {
      const target = container.querySelector(`[data-toggle-subject="${CSS.escape(focusSubjectKey)}"]`);
      target?.focus({ preventScroll: true });
    }
    requestAnimationFrame(() => {
      restoreScrollPositions(scrollSnap);
      container.style.minHeight = '';
      restoreScrollPositions(scrollSnap);
    });

    container.querySelector('[data-toggle-colors-list]')?.addEventListener('click', () => {
      colorsExpanded = !colorsExpanded;
      syncColorsDisclosureInPlace();
    });

    container.querySelectorAll('[data-toggle-subject]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.toggleSubject;
        openSubjectKey = openSubjectKey === key ? null : key;
        syncSubjectPanelsInPlace();
      });
    });

    container.querySelectorAll('[data-toggle-member]').forEach((chk) => {
      chk.addEventListener('change', async () => {
        const memberId = Number(chk.dataset.toggleMember);
        const nextSet = new Set((base?.config?.extraMemberIds || []).map(Number));
        if (chk.checked) nextSet.add(memberId);
        else nextSet.delete(memberId);
        chk.disabled = true;
        try {
          await saveHouseholdConfig(base, { extraMemberIds: Array.from(nextSet) });
          membersError = false;
          membersStatus = tr('set.people_ok');
          await refresh();
        } catch (err) {
          membersError = true;
          membersStatus = err?.message || tr('set.people_err');
          paint();
        }
      });
    });

    const form = container.querySelector('#school-settings-form');
    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const startVal = String(fd.get('firstStart') || '08:00');
      const submitBtn = form.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;
      try {
        await saveHouseholdConfig(base, {
          lessonMinutes: Number(fd.get('lessonMinutes')),
          breakMinutes: Number(fd.get('breakMinutes')),
          firstStart: isValidTime(startVal) ? startVal : '08:00',
          breakTitle: String(fd.get('breakTitle') || tr('common.break_default'))
        });
        defaultsError = false;
        defaultsStatus = tr('set.defaults_ok');
        await refresh();
      } catch (err) {
        defaultsError = true;
        defaultsStatus = err?.message || tr('set.defaults_err');
        paint();
      }
    });

    const addColorForm = container.querySelector('#school-add-color-form');
    const newHexInput = container.querySelector('[data-new-subject-hex]');
    newHexInput?.addEventListener('input', () => {
      const hex = normalizeHex(newHexInput.value);
      if (hex) {
        newSubjectHex = hex;
        if (newHexInput.parentElement) {
          newHexInput.parentElement.style.background = hex;
        }
      }
    });

    addColorForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(addColorForm);
      const name = String(fd.get('subjectName') || '').trim();
      const hex = normalizeHex(String(fd.get('subjectHex') || newSubjectHex));
      if (!name) {
        colorStatusError = true;
        colorStatusMsg = tr('set.colors_err_name');
        paint();
        return;
      }
      try {
        await saveSubjectColor(base, name, hex);
        colorStatusError = false;
        colorStatusMsg = tr('set.colors_ok_saved', { name });
        colorsExpanded = true;
        await refresh();
      } catch (err) {
        colorStatusError = true;
        colorStatusMsg = err?.message || tr('set.colors_err_save');
        paint();
      }
    });

    container.querySelectorAll('[data-pick-subject]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const subjectName = btn.dataset.pickSubject;
        const subjectKey = btn.dataset.pickSubjectKey;
        const hex = btn.dataset.pickColor;
        btn.disabled = true;
        try {
          await saveSubjectColor(base, subjectName, hex);
          colorStatusError = false;
          colorStatusMsg = tr('set.colors_ok_saved', { name: subjectName });
          colorsExpanded = true;
          openSubjectKey = null;
          await refresh(subjectKey);
        } catch (err) {
          colorStatusError = true;
          colorStatusMsg = err?.message || tr('set.colors_err_save');
          paint(subjectKey);
        }
      });
    });

    container.querySelectorAll('[data-custom-subject]').forEach((inp) => {
      inp.addEventListener('change', async () => {
        const subjectName = inp.dataset.customSubject;
        const subjectKey = inp.dataset.customSubjectKey;
        const hex = normalizeHex(inp.value);
        if (!hex) return;
        try {
          await saveSubjectColor(base, subjectName, hex);
          colorStatusError = false;
          colorStatusMsg = tr('set.colors_ok_custom', { name: subjectName });
          colorsExpanded = true;
          openSubjectKey = null;
          await refresh(subjectKey);
        } catch (err) {
          colorStatusError = true;
          colorStatusMsg = err?.message || tr('set.colors_err_save');
          paint(subjectKey);
        }
      });
    });

    container.querySelectorAll('[data-reset-subject]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const subjectName = btn.dataset.resetSubject;
        const subjectKey = btn.dataset.resetSubjectKey;
        btn.disabled = true;
        try {
          await resetSubjectColor(base, subjectName);
          colorStatusError = false;
          colorStatusMsg = tr('set.colors_ok_reset', { name: subjectName });
          colorsExpanded = true;
          openSubjectKey = null;
          await refresh(subjectKey);
        } catch (err) {
          colorStatusError = true;
          colorStatusMsg = err?.message || tr('set.colors_err_reset');
          paint(subjectKey);
        }
      });
    });

    const cleanupBtn = container.querySelector('[data-cleanup-legacy]');
    cleanupBtn?.addEventListener('click', async () => {
      cleanupBtn.disabled = true;
      try {
        const count = await migrateAndCleanupLegacyScheduleEntries(base);
        cleanupError = false;
        cleanupStatus = tr('set.sched_cleanup_ok', { count });
        await refresh();
      } catch (err) {
        cleanupError = true;
        cleanupStatus = err?.message || tr('set.sched_cleanup_err');
        paint();
      }
    });

    const initBtn = container.querySelector('[data-init-fields]');
    initBtn?.addEventListener('click', async () => {
      initBtn.disabled = true;
      try {
        await ensureSchoolCustomFields(base);
        cleanupError = false;
        cleanupStatus = tr('set.sched_init_ok');
        await refresh();
      } catch (err) {
        cleanupError = true;
        cleanupStatus = err?.message || tr('set.sched_init_err');
        paint();
      }
    });

    container.querySelector('[data-purge-step-1]')?.addEventListener('click', () => {
      purgeStep = 1;
      purgeStatus = '';
      paint();
    });

    container.querySelector('[data-purge-step-2]')?.addEventListener('click', () => {
      purgeStep = 2;
      paint();
    });

    container.querySelector('[data-purge-cancel]')?.addEventListener('click', () => {
      purgeStep = 0;
      paint();
    });

    container.querySelector('[data-purge-execute]')?.addEventListener('click', async () => {
      if (purgeBusy) return;
      purgeBusy = true;
      paint();
      try {
        const res = await purgeAllSchoolScheduleData(base);
        purgeStep = 0;
        purgeBusy = false;
        purgeError = false;
        purgeStatus = res.skippedShiftTypes > 0
          ? tr('set.purge_ok_skipped', {
              patterns: res.patterns,
              slots: res.shiftTypes,
              overrides: res.overrides,
              fields: res.customFields,
              skipped: res.skippedShiftTypes
            })
          : tr('set.purge_ok', {
              patterns: res.patterns,
              slots: res.shiftTypes,
              overrides: res.overrides,
              fields: res.customFields
            });
        await refresh();
      } catch (err) {
        purgeBusy = false;
        purgeError = true;
        purgeStatus = err?.message || tr('set.purge_err');
        paint();
      }
    });
  }

  paint();
  await refresh();
}
