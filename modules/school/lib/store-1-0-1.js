import { api } from '/api.js';
import { esc } from '/utils/html.js';
import { tr, getUiLang } from './i18n-1-0-1.js';

export const MODULE_VERSION = '1.0.1';
export const ANCHOR_MONDAY = '2026-01-05'; // Montag -> position 0=Mo .. 4=Fr
export const CYCLE_LENGTH = 7;

// Sentinel override dates (far in the past so calendar & current shift views never show them)
export const CFG_OVERRIDE_DATE = '1990-01-01';   // Household config + subject colors
export const PLAN_OVERRIDE_DATE = '1990-01-02';  // Per-member breaks + empty lesson draft slots
export const CFG_NOTE_PREFIX = 'SCHOOL_CFG:';
export const EXC_OVERRIDE_DATE = '1990-01-03';   // Per-member one-time lesson exceptions
export const PLAN_NOTE_PREFIX = 'SCHOOL_PLAN:';
export const EXC_NOTE_PREFIX = 'SCHOOL_EXC:';
export const GRADES_OVERRIDE_END = '1990-12-31';
export const GRADES_NOTE_PREFIX = 'SCHOOL_GRADES:';

export const FIELD_ALIASES = {
  subject: ['fach', 'subject', 'предмет'],
  teacher: ['lehrkraft', 'teacher', 'учитель'],
  room: ['raum', 'room', 'кабинет']
};

export function getFieldCreateName(key) {
  if (key === 'subject') return 'Subject';
  if (key === 'teacher') return 'Teacher';
  if (key === 'room') return 'Room';
  return key;
}

export const SHORT_PREFIX_LESSON = 'SCH-S';
export const SHORT_PREFIX_BREAK = 'SCH-P';   // Legacy v1.0-v1.2 breaks
export const SHORT_PREFIX_COLOR = 'SCH-C';   // Legacy v1.1-v1.2 subject colors
export const SHORT_PREFIX_CONFIG = 'SCH-CFG'; // Legacy v1.2 config
export const COLOR_NAME_PREFIX = 'Fach · ';
export const CONFIG_NAME_PREFIX = 'SCH-CFG:';

const DEFAULTS_KEY = 'yuvomi.ext.school.defaults.v1';
const DRAFT_ROWS_KEY = 'yuvomi.ext.school.draftRows.v1';

// 20 klar unterscheidbare, WCAG-geeignete Faecherfarben
export function getPaletteColorName(idx, fallback) {
  return tr(`color.${idx}`) || fallback;
}

export const SUBJECT_PALETTE = [
  { hex: '#00668F', name: 'Azur' },
  { hex: '#157F3D', name: 'Grün' },
  { hex: '#C2410C', name: 'Orange' },
  { hex: '#CE2A63', name: 'Rosé' },
  { hex: '#6C3AED', name: 'Violett' },
  { hex: '#0F766E', name: 'Türkis' },
  { hex: '#A85D00', name: 'Bernstein' },
  { hex: '#1D4ED8', name: 'Königsblau' },
  { hex: '#9E1E88', name: 'Beere' },
  { hex: '#B91C1C', name: 'Rot' },
  { hex: '#4D7C0F', name: 'Oliv' },
  { hex: '#0284C7', name: 'Himmelblau' },
  { hex: '#9333EA', name: 'Purpur' },
  { hex: '#0E7490', name: 'Petrol' },
  { hex: '#854D0E', name: 'Ocker' },
  { hex: '#BE123C', name: 'Karmin' },
  { hex: '#047857', name: 'Smaragd' },
  { hex: '#4338CA', name: 'Indigo' },
  { hex: '#42587E', name: 'Stahlblau' },
  { hex: '#6D28D9', name: 'Amethyst' }
];

export function isValidHexColor(val) {
  return typeof val === 'string' && /^#[0-9A-Fa-f]{6}$/.test(val.trim());
}

export function normalizeHex(val) {
  return isValidHexColor(val) ? val.trim().toUpperCase() : '';
}

export function normalizeSubjectKey(name) {
  return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function clampInt(val, min, max, fallback) {
  const n = Number.parseInt(val, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function normalizeTime(val) {
  if (typeof val !== 'string') return '';
  const m = val.trim().match(/^([01]\d|2[0-3]):([0-5]\d)/);
  return m ? `${m[1]}:${m[2]}` : '';
}

export function isValidTime(val) {
  return typeof val === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(val);
}

export function timeToMinutes(hhmm) {
  if (!isValidTime(hhmm)) return 0;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function minutesToTime(total) {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(total)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function addMinutes(hhmm, delta) {
  if (!isValidTime(hhmm)) return '08:45';
  return minutesToTime(timeToMinutes(hhmm) + delta);
}

// ---------- Pixel-exact 2-line layout with slash preference & "..." ----------

let measureCanvasCtx = null;

function getMeasureCtx(el) {
  if (!measureCanvasCtx) {
    const canvas = document.createElement('canvas');
    measureCanvasCtx = canvas.getContext('2d');
  }
  if (!measureCanvasCtx) return null;
  const cs = window.getComputedStyle(el);
  const weight = cs.fontWeight || '600';
  const size = cs.fontSize || '14px';
  const family = cs.fontFamily || 'sans-serif';
  measureCanvasCtx.font = `${weight} ${size} ${family}`;
  return measureCanvasCtx;
}

export function truncateWithEllipsis(str, maxWidth, measure) {
  const clean = String(str || '').trim();
  if (!clean) return '';
  if (measure(clean) <= maxWidth) return clean;
  const dots = '...';
  const dotsW = measure(dots);
  if (dotsW >= maxWidth) return dots;

  let lo = 0;
  let hi = clean.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = clean.slice(0, mid).trimEnd() + dots;
    if (measure(candidate) <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  const head = clean.slice(0, Math.max(1, lo)).trimEnd();
  return head + dots;
}

export function splitToMaxTwoLines(rawText, maxWidth, measure) {
  const text = String(rawText || '').trim().replace(/\s+/g, ' ');
  if (!text) return [''];
  if (!Number.isFinite(maxWidth) || maxWidth <= 8) return [text];

  const budget = Math.max(12, maxWidth - 2);

  if (measure(text) <= budget) {
    return [text];
  }

  if (text.includes('/')) {
    const slashIndices = [];
    for (let i = 0; i < text.length; i += 1) {
      if (text[i] === '/') slashIndices.push(i);
    }
    for (let k = slashIndices.length - 1; k >= 0; k -= 1) {
      const idx = slashIndices[k];
      const left = text.slice(0, idx + 1).trimEnd();
      const right = text.slice(idx + 1).trimStart();
      if (left && right && measure(left) <= budget) {
        return [left, truncateWithEllipsis(right, budget, measure)];
      }
    }
  }

  let bestBreak = -1;
  let keepChar = false;
  for (let i = 1; i < text.length - 1; i += 1) {
    const ch = text[i];
    if (ch === ' ') {
      const candidate = text.slice(0, i).trimEnd();
      if (measure(candidate) <= budget) {
        bestBreak = i;
        keepChar = false;
      } else {
        break;
      }
    } else if (ch === '-') {
      const candidate = text.slice(0, i + 1);
      if (measure(candidate) <= budget) {
        bestBreak = i;
        keepChar = true;
      } else {
        break;
      }
    }
  }

  if (bestBreak > 0) {
    const line1 = (keepChar ? text.slice(0, bestBreak + 1) : text.slice(0, bestBreak)).trimEnd();
    const rest = text.slice(bestBreak + 1).trimStart();
    if (line1 && rest) {
      return [line1, truncateWithEllipsis(rest, budget, measure)];
    }
  }

  let lo = 1;
  let hi = text.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const cand = text.slice(0, mid) + '-';
    if (measure(cand) <= budget) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  if (lo >= 2 && lo < text.length) {
    const line1 = text.slice(0, lo) + '-';
    const rest = text.slice(lo);
    if (measure(line1) <= budget) {
      return [line1, truncateWithEllipsis(rest, budget, measure)];
    }
  }

  return [truncateWithEllipsis(text, budget, measure)];
}

export function fitSubjectLabels(root) {
  if (!root) return;
  const els = root.querySelectorAll('[data-fit-subject]');
  if (els.length === 0) return;

  const tasks = [];
  for (const el of els) {
    const raw = el.getAttribute('data-fit-subject') || '';
    const parent = el.parentElement;
    let width = 0;
    if (parent && parent.matches('.school-lesson__title-row, .school-mobile-row__title-row, .school-w__name-row, .school-w__mini-cell')) {
      const pcs = window.getComputedStyle(parent);
      const padX = (parseFloat(pcs.paddingLeft) || 0) + (parseFloat(pcs.paddingRight) || 0);
      const iconEl = parent.querySelector('.school-once-icon, .school-w__once-icon');
      const iconReserve = iconEl ? Math.ceil(iconEl.getBoundingClientRect().width) + 5 : 0;
      width = Math.floor(parent.clientWidth - padX - iconReserve);
    } else {
      width = Math.floor(el.clientWidth || parent?.clientWidth || 0);
    }
    if (width <= 12) continue;
    const ctx = getMeasureCtx(el);
    if (!ctx) continue;
    const measure = (s) => ctx.measureText(s).width;
    const lines = splitToMaxTwoLines(raw, width, measure);
    tasks.push({ el, lines });
  }

  for (const { el, lines } of tasks) {
    el.replaceChildren();
    el.insertAdjacentHTML(
      'beforeend',
      lines.map((line) => `<span class="school-line">${esc(line)}</span>`).join('')
    );
  }
}

// ---------- Local Fallbacks ----------

export function getLocalDefaults() {
  const fallback = {
    lessonMinutes: 45,
    breakMinutes: 15,
    firstStart: '08:00',
    breakTitle: tr('common.break_default')
  };
  try {
    const raw = localStorage.getItem(DEFAULTS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      lessonMinutes: clampInt(parsed.lessonMinutes, 10, 180, 45),
      breakMinutes: clampInt(parsed.breakMinutes, 5, 120, 15),
      firstStart: isValidTime(parsed.firstStart) ? parsed.firstStart : '08:00',
      breakTitle: typeof parsed.breakTitle === 'string' && parsed.breakTitle.trim()
        ? parsed.breakTitle.trim().slice(0, 60)
        : tr('common.break_default')
    };
  } catch {
    return fallback;
  }
}

export function saveLocalDefaults(next) {
  const current = getLocalDefaults();
  const merged = {
    lessonMinutes: clampInt(next.lessonMinutes ?? current.lessonMinutes, 10, 180, 45),
    breakMinutes: clampInt(next.breakMinutes ?? current.breakMinutes, 5, 120, 15),
    firstStart: isValidTime(next.firstStart) ? next.firstStart : current.firstStart,
    breakTitle: typeof next.breakTitle === 'string' && next.breakTitle.trim()
      ? next.breakTitle.trim().slice(0, 60)
      : tr('common.break_default')
  };
  try {
    localStorage.setItem(DEFAULTS_KEY, JSON.stringify(merged));
  } catch {
    // ignore
  }
  return merged;
}

export function getDefaults(base = null) {
  if (base?.config) {
    return {
      lessonMinutes: base.config.lessonMinutes,
      breakMinutes: base.config.breakMinutes,
      firstStart: base.config.firstStart,
      breakTitle: base.config.breakTitle
    };
  }
  return getLocalDefaults();
}

export function loadDraftRows(patternId) {
  try {
    const raw = localStorage.getItem(DRAFT_ROWS_KEY);
    if (!raw) return [];
    const map = JSON.parse(raw);
    const list = map?.[String(patternId)];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveDraftRows(patternId, rows) {
  try {
    const raw = localStorage.getItem(DRAFT_ROWS_KEY);
    const map = raw ? JSON.parse(raw) : {};
    if (rows && rows.length > 0) {
      map[String(patternId)] = rows;
    } else {
      delete map[String(patternId)];
    }
    localStorage.setItem(DRAFT_ROWS_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export function fallbackSubjectColor(subjectName) {
  const clean = normalizeSubjectKey(subjectName);
  if (!clean) return SUBJECT_PALETTE[0].hex;
  let hash = 0;
  for (let i = 0; i < clean.length; i += 1) {
    hash = ((hash << 5) - hash + clean.charCodeAt(i)) | 0;
  }
  return SUBJECT_PALETTE[Math.abs(hash) % SUBJECT_PALETTE.length].hex;
}

export function memberInitials(name) {
  const parts = (name || '?').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function getTodayWeekdayPos(now = new Date()) {
  const d = now.getDay();
  return d === 0 ? 6 : d - 1;
}

export function getCurrentMinutes(now = new Date()) {
  return now.getHours() * 60 + now.getMinutes();
}

export function unwrapData(res) {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.data)) return res.data;
  if (res && res.data !== undefined) return res.data;
  return res;
}

// ---------- Shift-Type Classification ----------

export function isConfigShiftType(st) {
  if (!st) return false;
  const sc = String(st.short_code || '').toUpperCase();
  return sc === SHORT_PREFIX_CONFIG || String(st.name || '').startsWith(CONFIG_NAME_PREFIX);
}

export function isColorShiftType(st) {
  if (!st || isConfigShiftType(st)) return false;
  const sc = String(st.short_code || '').toUpperCase();
  return sc === SHORT_PREFIX_COLOR || sc.startsWith(`${SHORT_PREFIX_COLOR}-`);
}

export function isBreakShiftType(st) {
  if (!st || isColorShiftType(st) || isConfigShiftType(st)) return false;
  const sc = String(st.short_code || '').toUpperCase();
  if (sc.startsWith(SHORT_PREFIX_BREAK)) return true;
  if (st.icon === 'coffee' && !sc.startsWith(SHORT_PREFIX_LESSON)) return true;
  return false;
}

export function isSchoolLessonShiftType(st) {
  if (!st || isColorShiftType(st) || isConfigShiftType(st) || isBreakShiftType(st)) return false;
  const sc = String(st.short_code || '').toUpperCase();
  return sc.startsWith(SHORT_PREFIX_LESSON);
}

export function isSchoolShiftType(st) {
  return isSchoolLessonShiftType(st) || isBreakShiftType(st);
}

export function isSchoolPattern(pattern, days = [], shiftTypeById = new Map()) {
  if (!pattern) return false;
  const name = String(pattern.name || '').trim().toLowerCase();
  if (name.startsWith('stundenplan') || name.startsWith('timetable') || name.startsWith('расписание')) return true;
  for (const d of days) {
    const st = shiftTypeById.get(Number(d.shift_type_id));
    if (isSchoolShiftType(st)) return true;
  }
  return false;
}

export function extractFieldValues(dayRow) {
  const out = {};
  if (!dayRow) return out;
  const fv = dayRow.field_values;
  if (fv && typeof fv === 'object' && !Array.isArray(fv)) {
    for (const [k, v] of Object.entries(fv)) {
      if (v !== null && v !== undefined && String(v).trim() !== '') {
        out[String(k)] = String(v);
      }
    }
    return out;
  }
  if (Array.isArray(fv)) {
    for (const item of fv) {
      const id = item?.custom_field_id ?? item?.field_id ?? item?.id;
      if (id != null && item?.value != null && String(item.value).trim() !== '') {
        out[String(id)] = String(item.value);
      }
    }
    return out;
  }
  if (Array.isArray(dayRow.custom_fields)) {
    for (const item of dayRow.custom_fields) {
      const id = item?.custom_field_id ?? item?.field_id ?? item?.id;
      if (id != null && item?.value != null && String(item.value).trim() !== '') {
        out[String(id)] = String(item.value);
      }
    }
  }
  return out;
}

export function resolveFieldMap(customFields) {
  const find = (aliases) => {
    const set = new Set(aliases.map((a) => a.toLowerCase()));
    return customFields.find((f) => set.has(String(f.name || '').trim().toLowerCase())) || null;
  };
  return {
    subject: find(FIELD_ALIASES.subject),
    teacher: find(FIELD_ALIASES.teacher),
    room: find(FIELD_ALIASES.room)
  };
}

function stripColorNamePrefix(rawName) {
  const s = String(rawName || '').trim();
  if (s.startsWith(COLOR_NAME_PREFIX)) {
    return s.slice(COLOR_NAME_PREFIX.length).trim();
  }
  return s;
}

// ---------- Sentinel Override Storage (keeps schedule/shift-types clean!) ----------

function parseHouseholdConfigFromSources(sentinelOverrides, shiftTypes) {
  const local = getLocalDefaults();

  // 1. Primary: sentinel override on CFG_OVERRIDE_DATE (1990-01-01)
  const cfgRows = sentinelOverrides
    .filter((o) => o.date_key === CFG_OVERRIDE_DATE && typeof o.note === 'string' && o.note.startsWith(CFG_NOTE_PREFIX))
    .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));

  let parsed = null;
  let ownerUserId = null;

  if (cfgRows.length > 0) {
    ownerUserId = Number(cfgRows[0].user_id) || null;
    try {
      parsed = JSON.parse(cfgRows[0].note.slice(CFG_NOTE_PREFIX.length));
    } catch {
      parsed = null;
    }
  }

  // 2. Fallback: legacy v1.2 SCH-CFG shift_type
  const legacyCfgSt = shiftTypes.find((st) => isConfigShiftType(st)) || null;
  let legacyParsed = null;
  if (legacyCfgSt && typeof legacyCfgSt.name === 'string' && legacyCfgSt.name.startsWith(CONFIG_NAME_PREFIX)) {
    try {
      legacyParsed = JSON.parse(legacyCfgSt.name.slice(CONFIG_NAME_PREFIX.length));
    } catch {
      legacyParsed = null;
    }
  }

  const src = parsed || legacyParsed || {};

  // Collect custom subject colors: merge legacy SCH-C shift_types first, then sentinel override colors win
  const customColors = {};
  for (const st of shiftTypes) {
    if (!isColorShiftType(st)) continue;
    const cleanName = stripColorNamePrefix(st.name);
    const key = normalizeSubjectKey(cleanName);
    const hex = normalizeHex(st.color);
    if (key && hex) {
      customColors[key] = { name: cleanName, color: hex };
    }
  }

  if (parsed?.c && typeof parsed.c === 'object') {
    for (const [rawKey, val] of Object.entries(parsed.c)) {
      const key = normalizeSubjectKey(rawKey);
      if (!key) continue;
      if (typeof val === 'string') {
        const hex = normalizeHex(val);
        if (hex) customColors[key] = { name: customColors[key]?.name || rawKey, color: hex };
      } else if (val && typeof val === 'object') {
        const hex = normalizeHex(val.c || val.color);
        const nm = String(val.n || val.name || rawKey).trim();
        if (hex) customColors[key] = { name: nm || rawKey, color: hex };
      }
    }
  }

  const extraMemberIds = Array.isArray(src.m)
    ? Array.from(new Set(src.m.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0)))
    : [];

  return {
    ownerUserId,
    hasSentinelRow: cfgRows.length > 0,
    extraMemberIds,
    lessonMinutes: clampInt(src.l ?? local.lessonMinutes, 10, 180, 45),
    breakMinutes: clampInt(src.b ?? local.breakMinutes, 5, 120, 15),
    firstStart: isValidTime(src.s) ? src.s : local.firstStart,
    breakTitle: typeof src.bt === 'string' && src.bt.trim()
      ? src.bt.trim().slice(0, 40)
      : local.breakTitle,
    customColors
  };
}

function parsePlanExtrasMap(sentinelOverrides) {
  const map = new Map(); // userId -> { br, dr, tm, pm }
  for (const o of sentinelOverrides) {
    if (o.date_key !== PLAN_OVERRIDE_DATE) continue;
    if (typeof o.note !== 'string' || !o.note.startsWith(PLAN_NOTE_PREFIX)) continue;
    try {
      const parsed = JSON.parse(o.note.slice(PLAN_NOTE_PREFIX.length));
      if (parsed && typeof parsed === 'object') {
        const tm = {};
        if (parsed.tm && typeof parsed.tm === 'object') {
          for (const [k, v] of Object.entries(parsed.tm)) {
            const nk = normalizeSubjectKey(k);
            const nv = typeof v === 'string' ? v.trim() : '';
            if (nk && nv) tm[nk] = nv;
          }
        }
        const pm = {};
        if (parsed.pm && typeof parsed.pm === 'object') {
          for (const [pid, meta] of Object.entries(parsed.pm)) {
            if (!meta || typeof meta !== 'object') continue;
            pm[String(pid)] = {
              y: typeof meta.y === 'string' ? meta.y.trim() : '',
              t: Number(meta.t) === 2 ? 2 : (Number(meta.t) === 1 ? 1 : null),
              sub: typeof meta.sub === 'string' ? meta.sub.trim() : ''
            };
          }
        }
        map.set(Number(o.user_id), {
          br: parsed.br && typeof parsed.br === 'object' ? parsed.br : {},
          dr: parsed.dr && typeof parsed.dr === 'object' ? parsed.dr : {},
          tm,
          pm
        });
      }
    } catch {
      // ignore malformed
    }
  }
  return map;
}

function parseGradesByUserMap(sentinelOverrides) {
  const byUser = new Map(); // userId -> Map<schoolYear, YearData>
  for (const o of sentinelOverrides) {
    if (typeof o.note !== 'string' || !o.note.startsWith(GRADES_NOTE_PREFIX)) continue;
    try {
      const parsed = JSON.parse(o.note.slice(GRADES_NOTE_PREFIX.length));
      if (!parsed || typeof parsed !== 'object' || typeof parsed.y !== 'string') continue;
      const uid = Number(o.user_id);
      if (!byUser.has(uid)) byUser.set(uid, new Map());
      const subjects = Array.isArray(parsed.s)
        ? parsed.s
            .filter((item) => item && typeof item.n === 'string' && item.n.trim())
            .map((item) => ({
              n: item.n.trim(),
              r1: item.r1 != null && String(item.r1).trim() ? String(item.r1).trim() : null,
              r2: item.r2 != null && String(item.r2).trim() ? String(item.r2).trim() : null,
              e: Array.isArray(item.e)
                ? item.e
                    .filter((gr) => gr && typeof gr.g === 'string' && gr.g.trim())
                    .map((gr) => ({
                      id: String(gr.id || Math.random().toString(36).slice(2, 10)),
                      t: Number(gr.t) === 2 ? 2 : 1,
                      g: String(gr.g).trim(),
                      d: typeof gr.d === 'string' ? gr.d.trim() : '',
                      l: typeof gr.l === 'string' ? gr.l.trim() : '',
                      k: typeof gr.k === 'string' && gr.k.trim() ? gr.k.trim() : 'ka',
                      m: typeof gr.m === 'string' ? gr.m.trim() : ''
                    }))
                : []
            }))
        : [];
      const hidden = Array.isArray(parsed.h)
        ? Array.from(new Set(parsed.h.map((k) => normalizeSubjectKey(k)).filter(Boolean)))
        : [];
      byUser.get(uid).set(parsed.y.trim(), {
        y: parsed.y.trim(),
        dateKey: o.date_key,
        s: subjects,
        h: hidden
      });
    } catch {
      // ignore malformed
    }
  }
  return byUser;
}

function parseExceptionsByUserMap(sentinelOverrides) {
  const byUser = new Map(); // userId -> { "YYYY-MM-DD": { sl: {}, eids: [], ov: 0|1 } }
  for (const o of sentinelOverrides) {
    if (o.date_key !== EXC_OVERRIDE_DATE) continue;
    if (typeof o.note !== 'string' || !o.note.startsWith(EXC_NOTE_PREFIX)) continue;
    try {
      const parsed = JSON.parse(o.note.slice(EXC_NOTE_PREFIX.length));
      if (parsed && typeof parsed === 'object') {
        byUser.set(Number(o.user_id), parsed);
      }
    } catch {
      // ignore malformed
    }
  }
  return byUser;
}

export async function saveHouseholdConfig(base, patch) {
  const current = base?.config || parseHouseholdConfigFromSources([], base?.shiftTypes || []);
  const activeMemberIds = new Set((base?.members || []).map((m) => Number(m.id)));
  const ownerStillExists =
    current.ownerUserId &&
    (activeMemberIds.size === 0 || activeMemberIds.has(Number(current.ownerUserId)));
  const resolvedOwnerId = ownerStillExists
    ? Number(current.ownerUserId)
    : (Number(base?.user?.id) || null);
  const next = {
    ownerUserId: resolvedOwnerId,
    extraMemberIds: Array.isArray(patch.extraMemberIds)
      ? Array.from(new Set(patch.extraMemberIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0)))
      : current.extraMemberIds,
    lessonMinutes: clampInt(patch.lessonMinutes ?? current.lessonMinutes, 10, 180, 45),
    breakMinutes: clampInt(patch.breakMinutes ?? current.breakMinutes, 5, 120, 15),
    firstStart: isValidTime(patch.firstStart) ? patch.firstStart : current.firstStart,
    breakTitle: typeof patch.breakTitle === 'string' && patch.breakTitle.trim()
      ? patch.breakTitle.trim().slice(0, 40)
      : current.breakTitle,
    customColors: patch.customColors ? { ...patch.customColors } : { ...current.customColors }
  };

  saveLocalDefaults(next);

  const compactColors = {};
  for (const [k, entry] of Object.entries(next.customColors)) {
    if (!k || !entry?.color) continue;
    compactColors[k] = { n: entry.name || k, c: normalizeHex(entry.color) };
  }

  const notePayload = `${CFG_NOTE_PREFIX}${JSON.stringify({
    m: next.extraMemberIds,
    l: next.lessonMinutes,
    b: next.breakMinutes,
    s: next.firstStart,
    bt: next.breakTitle,
    c: compactColors
  })}`;

  if (notePayload.length > 4950) {
    throw new Error(tr('err.config_too_long'));
  }

  await api.put(`/schedule/overrides/${CFG_OVERRIDE_DATE}`, {
    user_id: next.ownerUserId,
    shift_type_id: null,
    note: notePayload,
    field_values: null
  });

  // Best-effort cleanup of legacy SCH-CFG / SCH-C shift types so Schichtplan stays clean
  await cleanupLegacyMetaShiftTypes(base);
  return next;
}

async function persistMemberPlanRecord(base, memberId, nextRec, keepPatternId = null) {
  const uid = Number(memberId);
  const clean = {
    br: nextRec.br && typeof nextRec.br === 'object' ? { ...nextRec.br } : {},
    dr: nextRec.dr && typeof nextRec.dr === 'object' ? { ...nextRec.dr } : {},
    tm: nextRec.tm && typeof nextRec.tm === 'object' ? { ...nextRec.tm } : {},
    pm: nextRec.pm && typeof nextRec.pm === 'object' ? { ...nextRec.pm } : {}
  };

  // Prune entries belonging to deleted patterns so 1990-01-02 never accumulates dead metadata
  if (Array.isArray(base?.schoolPatterns)) {
    const validPids = new Set(
      base.schoolPatterns
        .filter((p) => Number(p.user_id) === uid)
        .map((p) => String(p.id))
    );
    if (keepPatternId) validPids.add(String(keepPatternId));
    for (const bucket of [clean.br, clean.dr, clean.pm]) {
      for (const pid of Object.keys(bucket)) {
        if (!validPids.has(String(pid))) {
          delete bucket[pid];
        }
      }
    }
  }

  const compact = { br: clean.br, dr: clean.dr };
  if (Object.keys(clean.tm).length > 0) compact.tm = clean.tm;
  if (Object.keys(clean.pm).length > 0) compact.pm = clean.pm;

  const notePayload = `${PLAN_NOTE_PREFIX}${JSON.stringify(compact)}`;
  if (notePayload.length > 4950) {
    throw new Error(tr('err.config_too_long'));
  }
  await api.put(`/schedule/overrides/${PLAN_OVERRIDE_DATE}`, {
    user_id: uid,
    shift_type_id: null,
    note: notePayload,
    field_values: null
  });
  if (base?.planExtrasByUser) {
    base.planExtrasByUser.set(uid, clean);
  }
}

async function savePlanExtrasForMember(base, memberId, patternId, breakRows, emptyLessonRows, { removeMeta = false } = {}) {
  const uid = Number(memberId);
  const pid = String(patternId);
  const existing = base?.planExtrasByUser?.get(uid) || { br: {}, dr: {}, tm: {}, pm: {} };
  const nextBr = { ...existing.br };
  const nextDr = { ...existing.dr };
  const nextTm = { ...(existing.tm || {}) };
  const nextPm = { ...(existing.pm || {}) };

  if (breakRows && breakRows.length > 0) {
    nextBr[pid] = breakRows.map((r) => [
      String(r.title || tr('common.break_default')).trim().slice(0, 60),
      r.startTime,
      r.endTime
    ]);
  } else {
    delete nextBr[pid];
  }

  if (emptyLessonRows && emptyLessonRows.length > 0) {
    nextDr[pid] = emptyLessonRows.map((r) => [r.startTime, r.endTime]);
  } else {
    delete nextDr[pid];
  }

  if (removeMeta) {
    delete nextPm[pid];
  }

  await persistMemberPlanRecord(base, uid, { br: nextBr, dr: nextDr, tm: nextTm, pm: nextPm }, removeMeta ? null : pid);
}

export function getChildSubjectTeacher(base, memberId, subjectName, currentModel = null) {
  const key = normalizeSubjectKey(subjectName);
  if (!key) return '';
  const uid = Number(memberId);
  const explicit = base?.planExtrasByUser?.get(uid)?.tm?.[key];
  if (explicit) return explicit;

  // Fallback: derive most frequent teacher for this subject from child's current timetable (or any pattern)
  const counts = new Map();
  const scanModel = (model) => {
    for (const row of model?.rows || []) {
      if (row.kind !== 'lesson') continue;
      const maps = model.isAb ? [row.cellsA || row.cells, row.cellsB] : [row.cellsA || row.cells];
      for (const cm of maps) {
        for (let pos = 0; pos <= 4; pos += 1) {
          const c = cm?.[pos];
          if (!c || normalizeSubjectKey(c.subject) !== key) continue;
          const t = (c.teacher || '').trim();
          if (t) counts.set(t, (counts.get(t) || 0) + 1);
        }
      }
    }
  };
  if (currentModel) {
    scanModel(currentModel);
  }
  if (counts.size === 0 && base?.schoolPatterns) {
    for (const pat of base.schoolPatterns) {
      if (Number(pat.user_id) !== uid) continue;
      const days = base.daysByPattern.get(Number(pat.id)) || [];
      for (const d of days) {
        const st = base.shiftTypeById.get(Number(d.shift_type_id));
        if (!st || isBreakShiftType(st) || isColorShiftType(st) || isConfigShiftType(st)) continue;
        const fv = extractFieldValues(d);
        const s = base.fields.subject ? (fv[String(base.fields.subject.id)] || '').trim() : '';
        if (normalizeSubjectKey(s) !== key) continue;
        const t = base.fields.teacher ? (fv[String(base.fields.teacher.id)] || '').trim() : '';
        if (t) counts.set(t, (counts.get(t) || 0) + 1);
      }
    }
  }
  let best = '';
  let bestCount = 0;
  for (const [teacher, cnt] of counts.entries()) {
    if (cnt > bestCount) {
      best = teacher;
      bestCount = cnt;
    }
  }
  return best;
}

export function getChildSubjectRoom(currentModel, subjectName) {
  const key = normalizeSubjectKey(subjectName);
  if (!key || !currentModel?.rows) return '';
  const counts = new Map();
  for (const row of currentModel.rows) {
    if (row.kind !== 'lesson') continue;
    const maps = currentModel.isAb ? [row.cellsA || row.cells, row.cellsB] : [row.cellsA || row.cells];
    for (const cm of maps) {
      for (let pos = 0; pos <= 4; pos += 1) {
        const c = cm?.[pos];
        if (!c || normalizeSubjectKey(c.subject) !== key) continue;
        const r = (c.room || '').trim();
        if (r) counts.set(r, (counts.get(r) || 0) + 1);
      }
    }
  }
  let best = '';
  let bestCount = 0;
  for (const [room, cnt] of counts.entries()) {
    if (cnt > bestCount) {
      best = room;
      bestCount = cnt;
    }
  }
  return best;
}

export async function saveChildSubjectTeacher(base, memberId, subjectName, teacherName) {
  const uid = Number(memberId);
  const key = normalizeSubjectKey(subjectName);
  if (!uid || !key) return;
  const existing = base?.planExtrasByUser?.get(uid) || { br: {}, dr: {}, tm: {}, pm: {} };
  const nextTm = { ...(existing.tm || {}) };
  const cleanTeacher = String(teacherName || '').trim().slice(0, 120);
  if (cleanTeacher) {
    nextTm[key] = cleanTeacher;
  } else {
    delete nextTm[key];
  }
  await persistMemberPlanRecord(base, uid, {
    br: existing.br || {},
    dr: existing.dr || {},
    tm: nextTm,
    pm: existing.pm || {}
  });
}

export async function renameChildSubjectTeacher(base, memberId, oldName, newName) {
  const uid = Number(memberId);
  const oldKey = normalizeSubjectKey(oldName);
  const newKey = normalizeSubjectKey(newName);
  if (!uid || !oldKey || !newKey || oldKey === newKey) return;
  const existing = base?.planExtrasByUser?.get(uid);
  if (!existing?.tm?.[oldKey]) return;
  const nextTm = { ...existing.tm };
  if (!nextTm[newKey]) {
    nextTm[newKey] = nextTm[oldKey];
  }
  delete nextTm[oldKey];
  await persistMemberPlanRecord(base, uid, {
    br: existing.br || {},
    dr: existing.dr || {},
    tm: nextTm,
    pm: existing.pm || {}
  });
}

export async function savePatternTermMeta(base, memberId, patternId, meta) {
  const uid = Number(memberId);
  const pid = String(patternId);
  if (!uid || !pid) return;
  const existing = base?.planExtrasByUser?.get(uid) || { br: {}, dr: {}, tm: {}, pm: {} };
  const nextPm = { ...(existing.pm || {}) };
  if (meta && (meta.y || meta.t || meta.sub)) {
    nextPm[pid] = {
      y: String(meta.y || '').trim(),
      t: Number(meta.t) === 2 ? 2 : (Number(meta.t) === 1 ? 1 : null),
      sub: String(meta.sub || '').trim()
    };
  } else {
    delete nextPm[pid];
  }
  await persistMemberPlanRecord(base, uid, {
    br: existing.br || {},
    dr: existing.dr || {},
    tm: existing.tm || {},
    pm: nextPm
  }, pid);
}

export function getPatternTermMeta(base, pattern) {
  if (!pattern) return null;
  const uid = Number(pattern.user_id);
  const pid = String(pattern.id);
  const saved = base?.planExtrasByUser?.get(uid)?.pm?.[pid];
  if (saved && (saved.y || saved.t || saved.sub)) {
    return saved;
  }
  // Parse fallback from pattern.name if it contains YYYY/YY and 1./2. HJ or T1/T2
  const raw = String(pattern.name || '').trim();
  const ym = raw.match(/(\d{4}\/\d{2})/);
  const tm = raw.match(/(?:^|[\s·-])(1|2)\.\s*(?:HJ|Halbjahr)|(?:^|[\s·-])(?:T(1|2)|П(1|2))(?:$|[\s·-])/i);
const tVal = tm ? Number(tm[1] || tm[2] || tm[3]) : null;
  if (ym || tVal) {
    return { y: ym ? ym[1] : '', t: tVal, sub: '' };
  }
  return null;
}

export function getPatternDisplayLabel(base, pattern) {
  if (!pattern) return '';
  const meta = getPatternTermMeta(base, pattern);
  if (meta && (meta.y || meta.t)) {
    const parts = [];
    if (meta.y) parts.push(meta.y);
    if (meta.t === 1) parts.push(tr('grades.term_1'));
    else if (meta.t === 2) parts.push(tr('grades.term_2'));
    if (meta.sub) parts.push(meta.sub);
    return parts.join(' · ');
  }
  const raw = String(pattern.name || '').trim();
  const match = raw.match(/^(?:stundenplan|timetable|расписание)\s*[·–-]\s*(.+)$/i);
  return match ? match[1].trim() : tr('common.pattern_prefix');
}

export function patternsOverlap(a, b) {
  if (!a || !b) return false;
  if (a.valid_until && b.valid_from && a.valid_until < b.valid_from) return false;
  if (b.valid_until && a.valid_from && b.valid_until < a.valid_from) return false;
  return true;
}

export function getMemberPatterns(base, memberId) {
  if (!base || !memberId) return [];
  const uid = Number(memberId);
  return (base.schoolPatterns || [])
    .filter((p) => Number(p.user_id) === uid)
    .sort((a, b) => {
      if (Boolean(a.is_active) !== Boolean(b.is_active)) {
        return a.is_active ? -1 : 1;
      }
      const ma = getPatternTermMeta(base, a);
      const mb = getPatternTermMeta(base, b);
      const ya = ma?.y || '';
      const yb = mb?.y || '';
      if (ya !== yb) return yb.localeCompare(ya);
      const ta = ma?.t || 0;
      const tb = mb?.t || 0;
      if (ta !== tb) return tb - ta;
      return Number(b.id) - Number(a.id);
    });
}

export function isSchoolSentinelOverride(o) {
  if (!o || typeof o.note !== 'string') return false;
  return (
    o.note.startsWith(CFG_NOTE_PREFIX) ||
    o.note.startsWith(PLAN_NOTE_PREFIX) ||
    o.note.startsWith(EXC_NOTE_PREFIX) ||
    o.note.startsWith(GRADES_NOTE_PREFIX)
  );
}

/**
 * Inspects every single record created by the School module in Yuvomi's Schedule module
 * so admins get an exact preview before purging.
 */
export function inspectSchoolScheduleFootprint(base) {
  const patterns = [...(base?.schoolPatterns || [])];
  const shiftTypes = (base?.shiftTypes || []).filter(
    (st) => isSchoolShiftType(st) || isColorShiftType(st) || isConfigShiftType(st)
  );
  const nonSchoolShiftTypes = (base?.shiftTypes || []).filter(
    (st) => !isSchoolShiftType(st) && !isColorShiftType(st) && !isConfigShiftType(st)
  );
  const overrides = (base?.sentinelOverrides || []).filter((o) => isSchoolSentinelOverride(o));

  const candidateFields = [base?.fields?.subject, base?.fields?.teacher, base?.fields?.room].filter(Boolean);
  const customFields = candidateFields.filter((f) => {
    const fid = Number(f.id);
    const usedElsewhere = nonSchoolShiftTypes.some(
      (st) => Array.isArray(st.fields) && st.fields.some((sf) => Number(sf.custom_field_id ?? sf.id) === fid)
    );
    return !usedElsewhere;
  });

  return {
    patterns,
    shiftTypes,
    overrides,
    customFields,
    totalCount: patterns.length + shiftTypes.length + overrides.length + customFields.length
  };
}

/**
 * Permanently removes all School module records from Yuvomi's Schedule module in safe dependency order:
 * 1. School patterns (cascades pattern_days)
 * 2. School sentinel overrides (1990-01-01 .. 1990-12-31 with SCHOOL_* note prefix)
 * 3. School shift types (SCH-S*, SCH-P*, SCH-C*, SCH-CFG)
 * 4. School custom fields (Fach/Subject, Lehrkraft/Teacher, Raum/Room) not used by non-school shift types
 * 5. Local browser storage keys
 */
export async function purgeAllSchoolScheduleData(base) {
  const fp = inspectSchoolScheduleFootprint(base);
  let deletedPatterns = 0;
  let deletedOverrides = 0;
  let deletedShiftTypes = 0;
  let skippedShiftTypes = 0;
  let deletedCustomFields = 0;

  for (const pat of fp.patterns) {
    await api.delete(`/schedule/patterns/${pat.id}`);
    deletedPatterns += 1;
  }

  const schoolStIds = new Set(fp.shiftTypes.map((st) => Number(st.id)));
  const deletedExtraIds = new Set();
  const deletedRealOverrideKeys = new Set();

  if (base?.exceptionsByUser) {
    for (const [uid, dateMap] of base.exceptionsByUser.entries()) {
      for (const [dateIso, rec] of Object.entries(dateMap || {})) {
        for (const eid of (rec?.eids || [])) {
          try {
            await api.delete(`/schedule/extras/${eid}`);
            deletedExtraIds.add(Number(eid));
          } catch { /* ignore */ }
        }
        if (rec?.ov) {
          try {
            await api.delete(`/schedule/overrides/${dateIso}?user_id=${uid}`);
            deletedRealOverrideKeys.add(`${uid}|${dateIso}`);
          } catch { /* ignore */ }
        }
      }
    }
  }

  // Also scan unbounded extras & overrides for any older pruned records still referencing school shift types
  if (schoolStIds.size > 0) {
    try {
      const allExtras = unwrapData(await api.get('/schedule/extras')) || [];
      for (const ex of allExtras) {
        if (!deletedExtraIds.has(Number(ex.id)) && schoolStIds.has(Number(ex.shift_type_id))) {
          try {
            await api.delete(`/schedule/extras/${ex.id}`);
            deletedExtraIds.add(Number(ex.id));
          } catch { /* ignore */ }
        }
      }
    } catch { /* best effort */ }

    try {
      const allOverrides = unwrapData(await api.get('/schedule/overrides')) || [];
      for (const ov of allOverrides) {
        const key = `${ov.user_id}|${ov.date_key}`;
        if (deletedRealOverrideKeys.has(key) || isSchoolSentinelOverride(ov)) continue;
        if (ov.shift_type_id && schoolStIds.has(Number(ov.shift_type_id))) {
          const qs = ov.user_id ? `?user_id=${encodeURIComponent(String(ov.user_id))}` : '';
          try {
            await api.delete(`/schedule/overrides/${ov.date_key}${qs}`);
            deletedRealOverrideKeys.add(key);
          } catch { /* ignore */ }
        }
      }
    } catch { /* best effort */ }
  }

  for (const ov of fp.overrides) {
    const qs = ov.user_id ? `?user_id=${encodeURIComponent(String(ov.user_id))}` : '';
    try {
      await api.delete(`/schedule/overrides/${ov.date_key}${qs}`);
      deletedOverrides += 1;
    } catch (err) {
      if (err?.status !== 404 && err?.code !== 404) throw err;
    }
  }

  for (const st of fp.shiftTypes) {
    try {
      await api.delete(`/schedule/shift-types/${st.id}`);
      deletedShiftTypes += 1;
    } catch (err) {
      if (err?.status === 409 || err?.code === 409) {
        skippedShiftTypes += 1;
      } else if (err?.status !== 404 && err?.code !== 404) {
        throw err;
      }
    }
  }

  for (const cf of fp.customFields) {
    try {
      await api.delete(`/schedule/custom-fields/${cf.id}`);
      deletedCustomFields += 1;
    } catch (err) {
      if (err?.status !== 404 && err?.code !== 404) throw err;
    }
  }

  try {
    localStorage.removeItem(DEFAULTS_KEY);
    localStorage.removeItem(DRAFT_ROWS_KEY);
    localStorage.removeItem('yuvomi.ext.school.renameMode.v1');
  } catch {
    // ignore
  }

  return {
    patterns: deletedPatterns,
    overrides: deletedOverrides,
    shiftTypes: deletedShiftTypes,
    skippedShiftTypes,
    customFields: deletedCustomFields
  };
}

export function getLegacyShiftTypes(base) {
  if (!base?.shiftTypes) return [];
  return base.shiftTypes.filter((st) => isConfigShiftType(st) || isColorShiftType(st) || isBreakShiftType(st));
}

export async function cleanupLegacyMetaShiftTypes(base) {
  if (!base?.isAdmin || !base?.shiftTypes) return 0;
  let removed = 0;
  for (const st of base.shiftTypes) {
    if (!isConfigShiftType(st) && !isColorShiftType(st)) continue;
    try {
      await api.delete(`/schedule/shift-types/${st.id}`);
      removed += 1;
    } catch {
      // ignore if already gone or in use
    }
  }
  return removed;
}

/**
 * Migrates all legacy SCH-CFG, SCH-C and SCH-P entries out of schedule/shift-types
 * into the sentinel overrides and deletes all unused legacy shift types.
 */
export async function migrateAndCleanupLegacyScheduleEntries(base) {
  // 1. Save consolidated config + subject colors to 1990-01-01
  await saveHouseholdConfig(base, {});

  // 2. Migrate any pattern that still has legacy SCH-P break rows in pattern_days
  for (const pat of base.schoolPatterns || []) {
    const days = base.daysByPattern.get(Number(pat.id)) || [];
    const hasLegacyBreak = days.some((d) => isBreakShiftType(base.shiftTypeById.get(Number(d.shift_type_id))));
    if (!hasLegacyBreak) continue;
    const model = buildTimetableModel(pat, days, base.shiftTypeById, base.fields, getPlanExtrasForPattern(base, pat));
    await persistTimetable(base, pat.id, model.rows, pat.user_id);
  }

  // 3. Delete all legacy SCH-CFG, SCH-C and now-unused SCH-P shift types
  let removed = 0;
  for (const st of base.shiftTypes || []) {
    if (!isConfigShiftType(st) && !isColorShiftType(st) && !isBreakShiftType(st)) continue;
    try {
      await api.delete(`/schedule/shift-types/${st.id}`);
      removed += 1;
    } catch {
      // skip if referenced by a non-school pattern
    }
  }
  return removed;
}

export function getVisibleSchoolMembers(base) {
  if (!base?.members) return [];
  const enabledExtras = new Set((base.config?.extraMemberIds || []).map(Number));
  const visible = base.members.filter(
    (m) => m.family_role === 'child' || enabledExtras.has(Number(m.id))
  );
  return visible.sort((a, b) => {
    const aChild = a.family_role === 'child' ? 0 : 1;
    const bChild = b.family_role === 'child' ? 0 : 1;
    return aChild - bChild;
  });
}

// ---------- Household-Wide Subject Color Directory ----------

export function buildSubjectColorDirectory(config, schoolPatterns, daysByPattern, shiftTypeById, fields, gradesByUser = null) {
  const customByKey = new Map();
  const displayNameByKey = new Map();

  for (const [key, entry] of Object.entries(config?.customColors || {})) {
    const hex = normalizeHex(entry?.color);
    if (!key || !hex) continue;
    const name = String(entry?.name || key).trim();
    customByKey.set(key, { key, name, color: hex });
    if (!displayNameByKey.has(key)) {
      displayNameByKey.set(key, name);
    }
  }

  const usedInTimetables = new Set();
  for (const p of schoolPatterns) {
    const days = daysByPattern.get(Number(p.id)) || [];
    for (const d of days) {
      const st = shiftTypeById.get(Number(d.shift_type_id));
      if (!st || isBreakShiftType(st) || isColorShiftType(st) || isConfigShiftType(st)) continue;
      const fv = extractFieldValues(d);
      const raw = fields.subject ? (fv[String(fields.subject.id)] || '').trim() : '';
      const key = normalizeSubjectKey(raw);
      if (!key) continue;
      usedInTimetables.add(key);
      if (!displayNameByKey.has(key)) {
        displayNameByKey.set(key, raw);
      }
    }
  }

  if (gradesByUser) {
    for (const yearMap of gradesByUser.values()) {
      for (const yd of yearMap.values()) {
        for (const subj of yd.s || []) {
          const key = normalizeSubjectKey(subj.n);
          if (!key) continue;
          if (!displayNameByKey.has(key)) {
            displayNameByKey.set(key, subj.n);
          }
        }
      }
    }
  }

  const allKeys = Array.from(displayNameByKey.keys()).sort((a, b) => a.localeCompare(b, getUiLang()));

  const colorByKey = new Map();
  const usedHexes = new Set();

  for (const key of allKeys) {
    const custom = customByKey.get(key);
    if (custom) {
      colorByKey.set(key, custom.color);
      usedHexes.add(custom.color.toUpperCase());
    }
  }

  let wrapCursor = 0;
  for (const key of allKeys) {
    if (colorByKey.has(key)) continue;
    const free = SUBJECT_PALETTE.find((entry) => !usedHexes.has(entry.hex.toUpperCase()));
    let picked;
    if (free) {
      picked = free.hex.toUpperCase();
      usedHexes.add(picked);
    } else {
      picked = SUBJECT_PALETTE[wrapCursor % SUBJECT_PALETTE.length].hex.toUpperCase();
      wrapCursor += 1;
    }
    colorByKey.set(key, picked);
  }

  const entries = allKeys.map((key) => {
    const custom = customByKey.get(key) || null;
    return {
      key,
      name: displayNameByKey.get(key),
      color: colorByKey.get(key),
      isCustom: Boolean(custom),
      inUse: usedInTimetables.has(key)
    };
  });

  return {
    colorByKey,
    customByKey,
    entries
  };
}

export function getSubjectColor(base, subjectName) {
  const key = normalizeSubjectKey(subjectName);
  if (!key) return SUBJECT_PALETTE[0].hex;
  const fromDir = base?.subjectColors?.colorByKey?.get(key);
  return fromDir || fallbackSubjectColor(subjectName);
}

export async function saveSubjectColor(base, subjectName, hexColor) {
  const cleanName = stripColorNamePrefix(subjectName).slice(0, 120);
  const key = normalizeSubjectKey(cleanName);
  const hex = normalizeHex(hexColor);
  if (!key || !hex) {
    throw new Error(tr('err.invalid_subject_color'));
  }

  const nextColors = { ...(base.config?.customColors || {}) };
  nextColors[key] = { name: cleanName, color: hex };
  await saveHouseholdConfig(base, { customColors: nextColors });
}

export async function resetSubjectColor(base, subjectName) {
  const key = normalizeSubjectKey(subjectName);
  const nextColors = { ...(base.config?.customColors || {}) };
  delete nextColors[key];
  await saveHouseholdConfig(base, { customColors: nextColors });
}

// ---------- Route & Base Data Loader ----------

let cachedModuleRoute = null;

export async function getSchoolRoutePath() {
  if (cachedModuleRoute) return cachedModuleRoute;
  try {
    const res = await api.get('/modules');
    const list = unwrapData(res) || [];
    const mod = list.find((m) => m.id === 'school');
    if (mod?.route?.path) {
      cachedModuleRoute = mod.route.path;
      return cachedModuleRoute;
    }
  } catch {
    // fallback below
  }
  cachedModuleRoute = '/ext/school';
  return cachedModuleRoute;
}

export async function loadBaseData() {
  const me = await api.get('/auth/me');
  const perms = me?.permissions || {};
  const isAdmin = Boolean(perms.admin || me?.user?.role === 'admin');
  const schoolLevel = perms.modules?.['ext:school'] ?? 'write';
  const scheduleLevel = perms.modules?.schedule ?? 'write';
  const documentsLevel = perms.modules?.documents ?? 'write';
  const tasksLevel = perms.modules?.tasks ?? 'write';
  const calendarLevel = perms.modules?.calendar ?? 'write';

  let members = [];
  try {
    members = unwrapData(await api.get('/family/members')) || [];
  } catch {
    try {
      members = unwrapData(await api.get('/schedule/household-members')) || [];
    } catch {
      members = me?.user ? [me.user] : [];
    }
  }

  let shiftTypes = [];
  let customFields = [];
  let patterns = [];
  let sentinelOverrides = [];
  let scheduleDenied = false;

  if (scheduleLevel === 'none') {
    scheduleDenied = true;
  } else {
    try {
      const [stRes, cfRes, patRes, ovRes] = await Promise.all([
        api.get('/schedule/shift-types'),
        api.get('/schedule/custom-fields'),
        api.get('/schedule/patterns'),
        api.get(`/schedule/overrides?from=${CFG_OVERRIDE_DATE}&to=${GRADES_OVERRIDE_END}`)
      ]);
      shiftTypes = unwrapData(stRes) || [];
      customFields = unwrapData(cfRes) || [];
      patterns = unwrapData(patRes) || [];
      sentinelOverrides = unwrapData(ovRes) || [];
    } catch (err) {
      if (err?.status === 403 || err?.code === 403) {
        scheduleDenied = true;
      } else {
        throw err;
      }
    }
  }

  const shiftTypeById = new Map(shiftTypes.map((st) => [Number(st.id), st]));

  const candidatePatterns = patterns.filter((p) => {
    const name = String(p.name || '').toLowerCase();
    const len = Number(p.cycle_length);
    return name.startsWith('stundenplan') || name.startsWith('timetable') || len === 7 || len === 14;
  });

  const daysByPattern = new Map();
  await Promise.all(
    candidatePatterns.map(async (p) => {
      try {
        const res = await api.get(`/schedule/patterns/${p.id}/days`);
        daysByPattern.set(Number(p.id), unwrapData(res) || []);
      } catch {
        daysByPattern.set(Number(p.id), []);
      }
    })
  );

  const schoolPatterns = candidatePatterns.filter((p) =>
    isSchoolPattern(p, daysByPattern.get(Number(p.id)) || [], shiftTypeById)
  );

  const fields = resolveFieldMap(customFields);
  const config = parseHouseholdConfigFromSources(sentinelOverrides, shiftTypes);
  const planExtrasByUser = parsePlanExtrasMap(sentinelOverrides);
  const exceptionsByUser = parseExceptionsByUserMap(sentinelOverrides);
  const gradesByUser = parseGradesByUserMap(sentinelOverrides);
  const subjectColors = buildSubjectColorDirectory(
    config,
    schoolPatterns,
    daysByPattern,
    shiftTypeById,
    fields,
    gradesByUser
  );

  return {
    me,
    user: me?.user || null,
    isAdmin,
    schoolLevel,
    scheduleLevel,
    documentsLevel,
    tasksLevel,
    calendarLevel,
    scheduleDenied,
    members,
    shiftTypes,
    shiftTypeById,
    customFields,
    fields,
    config,
    sentinelOverrides,
    planExtrasByUser,
    exceptionsByUser,
    gradesByUser,
    subjectColors,
    allPatterns: patterns,
    schoolPatterns,
    daysByPattern
  };
}

export function canEditMember(base, memberId) {
  if (!base || base.scheduleDenied) return false;
  if (base.schoolLevel === 'read' || base.schoolLevel === 'none') return false;
  if (base.scheduleLevel === 'read' || base.scheduleLevel === 'none') return false;
  if (base.isAdmin) return true;
  return Number(base.user?.id) === Number(memberId);
}

export function getPlanExtrasForPattern(base, pattern) {
  if (!pattern) return { breaks: [], drafts: [] };
  const uid = Number(pattern.user_id);
  const pid = String(pattern.id);
  const userExtras = base?.planExtrasByUser?.get(uid);

  const breaks = (userExtras?.br?.[pid] || [])
    .filter((b) => Array.isArray(b) && isValidTime(b[1]) && isValidTime(b[2]))
    .map((b, i) => ({
      key: `brk-${pid}-${i}-${b[1]}-${b[2]}`,
      shiftTypeId: null,
      kind: 'break',
      title: String(b[0] || 'Pause').trim() || 'Pause',
      startTime: b[1],
      endTime: b[2],
      cells: { 0: null, 1: null, 2: null, 3: null, 4: null }
    }));

  const serverDrafts = (userExtras?.dr?.[pid] || [])
    .filter((d) => Array.isArray(d) && isValidTime(d[0]) && isValidTime(d[1]))
    .map((d) => ({
      key: `draft-lesson-${d[0]}-${d[1]}`,
      shiftTypeId: null,
      kind: 'lesson',
      title: 'Stunde',
      startTime: d[0],
      endTime: d[1]
    }));

  const localDrafts = loadDraftRows(pattern.id);
  const drafts = serverDrafts.length > 0 ? serverDrafts : localDrafts;
  return { breaks, drafts };
}

// ---------- Timetable View Model & Persistence ----------

export function buildTimetableModel(pattern, days, shiftTypeById, fields, extras = { breaks: [], drafts: [] }) {
  const slotMap = new Map();
  const isAb = Number(pattern?.cycle_length) === 14;
  const emptyWeek = () => ({ 0: null, 1: null, 2: null, 3: null, 4: null });

  for (const row of days) {
    const stId = Number(row.shift_type_id);
    if (!stId) continue;
    const st = shiftTypeById.get(stId);
    if (!st || isColorShiftType(st) || isConfigShiftType(st)) continue;

    const kind = isBreakShiftType(st) ? 'break' : 'lesson';
    const key = String(stId);

    if (!slotMap.has(key)) {
      const cellsA = emptyWeek();
      const cellsB = emptyWeek();
      slotMap.set(key, {
        key,
        shiftTypeId: stId,
        kind,
        title: st.name || (kind === 'break' ? tr('common.break_default') : tr('common.lesson_word')),
        startTime: normalizeTime(st.start_time) || '08:00',
        endTime: normalizeTime(st.end_time) || '08:45',
        color: st.color || (kind === 'break' ? '#677079' : '#00668F'),
        cells: cellsA,
        cellsA,
        cellsB
      });
    }

    const slot = slotMap.get(key);
    const pos = Number(row.position);
    if (kind === 'lesson') {
      const fv = extractFieldValues(row);
      const subject = fields.subject ? (fv[String(fields.subject.id)] || '') : '';
      const teacher = fields.teacher ? (fv[String(fields.teacher.id)] || '') : '';
      const room = fields.room ? (fv[String(fields.room.id)] || '') : '';
      if (subject || teacher || room) {
        if (pos >= 0 && pos <= 4) {
          slot.cellsA[pos] = { subject, teacher, room };
        } else if (isAb && pos >= 7 && pos <= 11) {
          slot.cellsB[pos - 7] = { subject, teacher, room };
        }
      }
    }
  }

  for (const br of (extras?.breaks || [])) {
    const dup = Array.from(slotMap.values()).some(
      (s) => s.kind === 'break' && s.startTime === br.startTime && s.endTime === br.endTime && s.title === br.title
    );
    if (!dup) {
      const cellsA = emptyWeek();
      const cellsB = emptyWeek();
      slotMap.set(br.key, { ...br, cells: cellsA, cellsA, cellsB });
    }
  }

  for (const dr of (extras?.drafts || [])) {
    const exists = Array.from(slotMap.values()).some(
      (s) => s.kind === 'lesson' && s.startTime === dr.startTime && s.endTime === dr.endTime
    );
    if (!exists) {
      const cellsA = emptyWeek();
      const cellsB = emptyWeek();
      slotMap.set(dr.key || `draft-lesson-${dr.startTime}-${dr.endTime}`, {
        key: dr.key || `draft-lesson-${dr.startTime}-${dr.endTime}`,
        shiftTypeId: dr.shiftTypeId || null,
        kind: 'lesson',
        title: dr.title || tr('common.lesson_word'),
        startTime: dr.startTime,
        endTime: dr.endTime,
        color: '#00668F',
        cells: cellsA,
        cellsA,
        cellsB,
        isDraftRow: true
      });
    }
  }

  const rows = Array.from(slotMap.values()).sort((a, b) => {
    const diff = timeToMinutes(a.startTime) - timeToMinutes(b.startTime);
    if (diff !== 0) return diff;
    const endDiff = timeToMinutes(a.endTime) - timeToMinutes(b.endTime);
    if (endDiff !== 0) return endDiff;
    if (a.kind !== b.kind) return a.kind === 'lesson' ? -1 : 1;
    return a.title.localeCompare(b.title, getUiLang());
  });

  let lessonNum = 0;
  for (const r of rows) {
    if (r.kind === 'lesson') {
      lessonNum += 1;
      r.lessonNumber = lessonNum;
    } else {
      r.lessonNumber = null;
    }
  }

  return {
    pattern,
    isAb,
    isShared: Boolean(pattern?.is_active),
    rows
  };
}

export function collectSuggestions(schoolPatterns, daysByPattern, shiftTypeById, fields, subjectColors = null) {
  const subjects = new Set();
  const teachers = new Set();
  const rooms = new Set();

  if (subjectColors?.entries) {
    for (const e of subjectColors.entries) {
      if (e.name) subjects.add(e.name);
    }
  }

  for (const p of schoolPatterns) {
    const days = daysByPattern.get(Number(p.id)) || [];
    for (const d of days) {
      const st = shiftTypeById.get(Number(d.shift_type_id));
      if (!st || isBreakShiftType(st) || isColorShiftType(st) || isConfigShiftType(st)) continue;
      const fv = extractFieldValues(d);
      const s = fields.subject ? (fv[String(fields.subject.id)] || '').trim() : '';
      const te = fields.teacher ? (fv[String(fields.teacher.id)] || '').trim() : '';
      const r = fields.room ? (fv[String(fields.room.id)] || '').trim() : '';
      if (s) subjects.add(s);
      if (te) teachers.add(te);
      if (r) rooms.add(r);
    }
  }
  return {
    subjects: Array.from(subjects).sort((a, b) => a.localeCompare(b, getUiLang())),
    teachers: Array.from(teachers).sort((a, b) => a.localeCompare(b, getUiLang())),
    rooms: Array.from(rooms).sort((a, b) => a.localeCompare(b, getUiLang()))
  };
}

export async function ensureSchoolCustomFields(base) {
  const fields = { ...base.fields };
  const keys = ['subject', 'teacher', 'room'];

  for (const key of keys) {
    if (!fields[key]) {
      const res = await api.post('/schedule/custom-fields', { name: getFieldCreateName(key) });
      const created = unwrapData(res);
      if (created && created.id) {
        fields[key] = created;
        base.customFields.push(created);
      }
    }
  }

  base.fields = fields;
  return fields;
}

export async function ensureShiftTypeForLesson(base, row, lessonNumber = 1) {
  const targetName = tr('tt.period_full', { n: lessonNumber });
  const targetShort = `${SHORT_PREFIX_LESSON}${lessonNumber}`;

  const existing = base.shiftTypes.find((st) => {
    if (!isSchoolLessonShiftType(st)) return false;
    if (normalizeTime(st.start_time) !== row.startTime || normalizeTime(st.end_time) !== row.endTime) return false;
    if (String(st.short_code || '').toUpperCase() !== targetShort.toUpperCase()) return false;
    return true;
  });

  if (existing) {
    await attachSchoolFieldsIfNeeded(base, existing);
    return existing;
  }

  const createdRes = await api.post('/schedule/shift-types', {
    name: targetName,
    short_code: targetShort.slice(0, 12),
    start_time: row.startTime,
    end_time: row.endTime,
    color: '#00668F',
    icon: 'book-open'
  });
  const created = unwrapData(createdRes);
  if (created && created.id) {
    base.shiftTypes.push(created);
    base.shiftTypeById.set(Number(created.id), created);
    await attachSchoolFieldsIfNeeded(base, created);
  }
  return created;
}

async function attachSchoolFieldsIfNeeded(base, shiftType) {
  const fields = await ensureSchoolCustomFields(base);
  const wanted = [
    fields.subject ? { custom_field_id: Number(fields.subject.id), position: 0, show_in_overlay: true } : null,
    fields.teacher ? { custom_field_id: Number(fields.teacher.id), position: 1, show_in_overlay: false } : null,
    fields.room ? { custom_field_id: Number(fields.room.id), position: 2, show_in_overlay: true } : null
  ].filter(Boolean);

  if (wanted.length === 0) return;

  const existingIds = Array.isArray(shiftType.fields)
    ? shiftType.fields.map((f) => Number(f.custom_field_id ?? f.id))
    : [];
  const allPresent = wanted.every((w) => existingIds.includes(w.custom_field_id));
  if (allPresent && existingIds.length === wanted.length) return;

  try {
    await api.put(`/schedule/shift-types/${shiftType.id}/fields`, { fields: wanted });
    shiftType.fields = wanted;
  } catch (err) {
    if (err?.status !== 403 && err?.code !== 403) throw err;
  }
}

/**
 * Persists lessons to PUT /schedule/patterns/<built-in function id>/days and stores breaks + empty lesson rows
 * cleanly in the member's sentinel override (1990-01-02) so Schichtplan stays free of break clutter.
 */
export async function persistTimetable(base, patternId, rows, memberId = null, explicitCycleLength = null) {
  const fields = await ensureSchoolCustomFields(base);
  const patObj = base?.schoolPatterns?.find((p) => Number(p.id) === Number(patternId));
  const cycleLength = Number(explicitCycleLength || patObj?.cycle_length || 7);
  const isAb = cycleLength === 14;

  const daysPayload = [];
  const breakRows = [];
  const emptyLessonDrafts = [];

  const sorted = [...rows].sort((a, b) => {
    const diff = timeToMinutes(a.startTime) - timeToMinutes(b.startTime);
    if (diff !== 0) return diff;
    const endDiff = timeToMinutes(a.endTime) - timeToMinutes(b.endTime);
    if (endDiff !== 0) return endDiff;
    if (a.kind !== b.kind) return a.kind === 'lesson' ? -1 : 1;
    return 0;
  });

  let lessonCounter = 0;
  for (const row of sorted) {
    if (row.kind === 'break') {
      breakRows.push(row);
      continue;
    }

    lessonCounter += 1;
    let hasAnyCell = false;
    let st = null;

    const pushCells = async (cellMap, posOffset) => {
      for (let pos = 0; pos <= 4; pos += 1) {
        const cell = cellMap?.[pos];
        if (!cell) continue;
        const subject = (cell.subject || '').trim();
        const teacher = (cell.teacher || '').trim();
        const room = (cell.room || '').trim();
        if (!subject && !teacher && !room) continue;

        if (!st) {
          st = await ensureShiftTypeForLesson(base, row, lessonCounter);
          row.shiftTypeId = Number(st.id);
        }

        hasAnyCell = true;
        const fv = {};
        if (fields.subject && subject) fv[String(fields.subject.id)] = subject;
        if (fields.teacher && teacher) fv[String(fields.teacher.id)] = teacher;
        if (fields.room && room) fv[String(fields.room.id)] = room;

        daysPayload.push({
          position: pos + posOffset,
          shift_type_id: Number(st.id),
          field_values: fv
        });
      }
    };

    await pushCells(row.cellsA || row.cells, 0);
    if (isAb) {
      await pushCells(row.cellsB, 7);
    }

    if (!hasAnyCell) {
      emptyLessonDrafts.push({
        key: `draft-lesson-${row.startTime}-${row.endTime}`,
        shiftTypeId: row.shiftTypeId || null,
        kind: 'lesson',
        title: tr('tt.period_full', { n: lessonCounter }),
        startTime: row.startTime,
        endTime: row.endTime
      });
    }
  }

  await api.put(`/schedule/patterns/${patternId}/days`, { days: daysPayload });
  saveDraftRows(patternId, emptyLessonDrafts);

  const ownerId = memberId || patObj?.user_id;
  if (ownerId) {
    await savePlanExtrasForMember(base, ownerId, patternId, breakRows, emptyLessonDrafts);
  }

  return daysPayload;
}

export async function createTimetablePattern(
  base,
  memberId,
  {
    subtitle = '',
    schoolYear = '',
    term = null,
    isAb = false,
    oddIsA = true,
    isShared = false,
    withTemplate = true,
    templateMode = 'fresh',
    sourcePatternId = null
  } = {}
) {
  const uid = Number(memberId);
  const cleanSub = String(subtitle || '').trim();
  const cleanYear = String(schoolYear || '').trim();
  const cleanTerm = Number(term) === 2 ? 2 : (Number(term) === 1 ? 1 : null);
  const prefix = 'Timetable';

  const nameParts = [prefix];
  if (cleanYear) nameParts.push(cleanYear);
  if (cleanTerm === 1) nameParts.push('T1');
  else if (cleanTerm === 2) nameParts.push('T2');
  if (cleanSub) nameParts.push(cleanSub);
  const name = nameParts.join(' · ');

  if (isShared && base?.schoolPatterns) {
    const prevActives = base.schoolPatterns.filter(
      (p) => Number(p.user_id) === uid && p.is_active && !p.valid_until
    );
    for (const prev of prevActives) {
      try {
        await updatePatternMeta(prev.id, { is_active: false });
      } catch {
        // best effort
      }
    }
  }

  const cycleLength = isAb ? 14 : CYCLE_LENGTH;
  const anchorDate = isAb ? (oddIsA ? '2025-12-29' : '2026-01-05') : ANCHOR_MONDAY;

  const res = await api.post('/schedule/patterns', {
    user_id: uid,
    name: name.slice(0, 200),
    anchor_date: anchorDate,
    cycle_length: cycleLength,
    valid_from: null,
    valid_until: null,
    is_active: Boolean(isShared)
  });
  const created = unwrapData(res);

  if (created?.id) {
    let rowsToPersist = null;
    const emptyWeek = () => ({ 0: null, 1: null, 2: null, 3: null, 4: null });
    const cloneWeek = (src) => ({
      0: src?.[0] ? { ...src[0] } : null,
      1: src?.[1] ? { ...src[1] } : null,
      2: src?.[2] ? { ...src[2] } : null,
      3: src?.[3] ? { ...src[3] } : null,
      4: src?.[4] ? { ...src[4] } : null
    });

    if ((templateMode === 'copy_full' || templateMode === 'copy_grid') && sourcePatternId) {
      const srcPat = (base?.schoolPatterns || []).find((p) => Number(p.id) === Number(sourcePatternId));
      if (srcPat) {
        const srcDays = base.daysByPattern.get(Number(srcPat.id)) || [];
        const srcExtras = getPlanExtrasForPattern(base, srcPat);
        const srcModel = buildTimetableModel(srcPat, srcDays, base.shiftTypeById, base.fields, srcExtras);
        rowsToPersist = srcModel.rows.map((r, idx) => {
          const cellsA = templateMode === 'copy_full' && r.kind === 'lesson' ? cloneWeek(r.cellsA || r.cells) : emptyWeek();
          const cellsB = templateMode === 'copy_full' && r.kind === 'lesson'
            ? (srcModel.isAb ? cloneWeek(r.cellsB) : cloneWeek(r.cellsA || r.cells))
            : emptyWeek();
          return {
            key: `copy-${r.kind}-${idx}-${r.startTime}-${r.endTime}`,
            shiftTypeId: null,
            kind: r.kind,
            title: r.title,
            startTime: r.startTime,
            endTime: r.endTime,
            cells: cellsA,
            cellsA,
            cellsB
          };
        });
      }
    } else if (withTemplate) {
      const defs = getDefaults(base);
      rowsToPersist = buildTemplateRows(defs);
    }

    if (rowsToPersist && rowsToPersist.length > 0) {
      await persistTimetable(base, created.id, rowsToPersist, uid, cycleLength);
    }

    if (cleanYear || cleanTerm || cleanSub) {
      await savePatternTermMeta(base, uid, created.id, {
        y: cleanYear,
        t: cleanTerm,
        sub: cleanSub
      });
    }
  }

  return created;
}

export function buildTemplateRows(defs) {
  const L = defs.lessonMinutes || 45;
  const B = defs.breakMinutes || 15;
  const breakTitle = defs.breakTitle || 'Pause';

  const s1Start = defs.firstStart || '08:00';
  const s1End = addMinutes(s1Start, L);

  const s2Start = addMinutes(s1End, 5);
  const s2End = addMinutes(s2Start, L);

  const p1Start = s2End;
  const p1End = addMinutes(p1Start, B);

  const s3Start = p1End;
  const s3End = addMinutes(s3Start, L);

  const s4Start = addMinutes(s3End, 5);
  const s4End = addMinutes(s4Start, L);

  const p2Start = s4End;
  const p2End = addMinutes(p2Start, B);

  const s5Start = p2End;
  const s5End = addMinutes(s5Start, L);

  const s6Start = addMinutes(s5End, 5);
  const s6End = addMinutes(s6Start, L);

  const mk = (key, kind, title, startTime, endTime) => {
    const cellsA = { 0: null, 1: null, 2: null, 3: null, 4: null };
    const cellsB = { 0: null, 1: null, 2: null, 3: null, 4: null };
    return { key, kind, title, startTime, endTime, cells: cellsA, cellsA, cellsB };
  };

  return [
    mk('tpl-1', 'lesson', '1. Stunde', s1Start, s1End),
    mk('tpl-2', 'lesson', '2. Stunde', s2Start, s2End),
    mk('tpl-p1', 'break', breakTitle, p1Start, p1End),
    mk('tpl-3', 'lesson', '3. Stunde', s3Start, s3End),
    mk('tpl-4', 'lesson', '4. Stunde', s4Start, s4End),
    mk('tpl-p2', 'break', breakTitle, p2Start, p2End),
    mk('tpl-5', 'lesson', '5. Stunde', s5Start, s5End),
    mk('tpl-6', 'lesson', '6. Stunde', s6Start, s6End)
  ];
}

export async function updatePatternMeta(patternId, patch) {
  return api.put(`/schedule/patterns/${patternId}`, patch);
}

function shiftIsoDateDays(isoStr, deltaDays) {
  const m = String(isoStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

export async function deletePattern(base, patternId, memberId = null) {
  const pid = Number(patternId);
  const targetPat = base?.schoolPatterns?.find((p) => Number(p.id) === pid) || null;
  const ownerId = memberId || targetPat?.user_id || null;

  saveDraftRows(pid, []);
  await api.delete(`/schedule/patterns/${pid}`);

  let reopenedPredecessor = false;
  if (ownerId && targetPat?.valid_from && Array.isArray(base?.schoolPatterns)) {
    const expectedPrevEnd = shiftIsoDateDays(targetPat.valid_from, -1);
    if (expectedPrevEnd) {
      const predecessor = base.schoolPatterns.find(
        (p) => Number(p.id) !== pid && Number(p.user_id) === Number(ownerId) && p.valid_until === expectedPrevEnd
      );
      if (predecessor) {
        try {
          await updatePatternMeta(predecessor.id, { valid_until: targetPat.valid_until || null });
          reopenedPredecessor = true;
        } catch {
          // best effort
        }
      }
    }
  }

  if (ownerId) {
    try {
      await savePlanExtrasForMember(base, ownerId, pid, [], [], { removeMeta: true });
    } catch {
      // best effort
    }
  }

  return { reopenedPredecessor };
}
