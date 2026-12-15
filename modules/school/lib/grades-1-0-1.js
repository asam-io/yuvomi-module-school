import { api } from '/api.js';
import { tr, getUiLang, formatDecimal } from './i18n-1-0-1.js';
import {
  GRADES_NOTE_PREFIX,
  normalizeSubjectKey,
  saveSubjectColor,
  getMemberPatterns,
  getPlanExtrasForPattern,
  buildTimetableModel,
  persistTimetable
} from './store-1-0-1.js';

export const GRADE_PRESETS = [
  '1+', '1', '1-',
  '2+', '2', '2-',
  '3+', '3', '3-',
  '4+', '4', '4-',
  '5+', '5', '5-',
  '6'
];

export const REPORT_GRADES = ['1', '2', '3', '4', '5', '6'];

export function isValidReportGrade(val) {
  return REPORT_GRADES.includes(String(val || '').trim());
}

export function normalizeReportGrade(val) {
  const s = String(val || '').trim();
  return REPORT_GRADES.includes(s) ? s : null;
}

/**
 * Maps a stored report grade to a valid whole grade 1..6 for the selector
 * (e.g. legacy "2+" -> "2"). Returns "" if unset or invalid.
 */
export function coerceReportGradeForSelect(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (REPORT_GRADES.includes(s)) return s;
  const m = s.match(/^([1-6])[+-]?$/);
  return m ? m[1] : '';
}

export const GRADE_KINDS = [
  { key: 'ka', label: 'Klassenarbeit' },
  { key: 'test', label: 'Test / Lernkontrolle' },
  { key: 'muendlich', label: 'Mündlich / Mitarbeit' },
  { key: 'sonst', label: 'Sonstiges' }
];

export function gradeKindLabel(kind) {
  const valid = ['ka', 'test', 'muendlich', 'sonst'].includes(kind) ? kind : 'ka';
  return tr(`grades.kind.${valid}`);
}

export function getCurrentSchoolYear(now = new Date()) {
  const year = now.getFullYear();
  const month = now.getMonth();
  const startYear = month >= 7 ? year : year - 1;
  return formatSchoolYear(startYear);
}

export function getDefaultTerm(now = new Date()) {
  const month = now.getMonth();
  return (month >= 7 || month === 0) ? 1 : 2;
}

export function formatSchoolYear(startYear) {
  const y = Number(startYear);
  const nextShort = String((y + 1) % 100).padStart(2, '0');
  return `${y}/${nextShort}`;
}

export function parseSchoolYearStart(schoolYear) {
  const m = String(schoolYear || '').trim().match(/^(\d{4})\/(\d{2})$/);
  if (!m) return null;
  const start = Number(m[1]);
  const endShort = Number(m[2]);
  if (start < 2020 || start > 2099) return null;
  if (((start + 1) % 100) !== endShort) return null;
  return start;
}

export function gradeDateKeyForSchoolYear(schoolYear) {
  const start = parseSchoolYearStart(schoolYear) ?? parseSchoolYearStart(getCurrentSchoolYear()) ?? 2026;
  const offset = Math.max(0, Math.min(79, start - 2020));
  const month = 2 + Math.floor(offset / 28);
  const day = 1 + (offset % 28);
  return `1990-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function todayIsoDate(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseGradeNumeric(raw) {
  const s = String(raw || '').trim().replace(/\s+/g, '');
  if (!s) return null;

  const tend = s.match(/^([1-6])([+-])?$/);
  if (tend) {
    const base = Number(tend[1]);
    const sign = tend[2];
    if (sign === '+') return Math.max(0.7, +(base - 0.3).toFixed(2));
    if (sign === '-') return Math.min(6.0, +(base + 0.3).toFixed(2));
    return base;
  }

  const half = s.match(/^([1-5])[-/]([2-6])$/);
  if (half && Number(half[2]) === Number(half[1]) + 1) {
    return +(Number(half[1]) + 0.5).toFixed(2);
  }

  const dec = s.replace(',', '.').match(/^([0-6](?:\.\d{1,2})?)$/);
  if (dec) {
    const n = Number(dec[1]);
    if (Number.isFinite(n) && n >= 0.7 && n <= 6.0) return n;
  }

  return null;
}

export function formatAverage(val) {
  return formatDecimal(val, 2);
}

export function gradeTone(rawOrNum) {
  const n = typeof rawOrNum === 'number' ? rawOrNum : parseGradeNumeric(rawOrNum);
  if (n === null || !Number.isFinite(n)) return 'neutral';
  if (n <= 2.4) return 'good';
  if (n <= 3.8) return 'mid';
  if (n <= 4.5) return 'warn';
  return 'bad';
}

export function computeAverageFromStrings(gradeStrings) {
  const nums = (gradeStrings || [])
    .map((g) => parseGradeNumeric(g))
    .filter((n) => n !== null);
  if (nums.length === 0) return null;
  const sum = nums.reduce((acc, v) => acc + v, 0);
  return sum / nums.length;
}

export function getAvailableSchoolYears(base, memberId) {
  const current = getCurrentSchoolYear();
  const years = new Set([current]);
  const userMap = base?.gradesByUser?.get(Number(memberId));
  if (userMap) {
    for (const y of userMap.keys()) {
      years.add(y);
    }
  }
  return Array.from(years).sort((a, b) => b.localeCompare(a));
}

export function extractTimetableSubjects(model) {
  const seen = new Map();
  for (const row of model?.rows || []) {
    if (row.kind !== 'lesson') continue;
    const maps = model.isAb ? [row.cellsA || row.cells, row.cellsB] : [row.cellsA || row.cells];
    for (const cm of maps) {
      for (let pos = 0; pos <= 4; pos += 1) {
        const subj = (cm?.[pos]?.subject || '').trim();
        const key = normalizeSubjectKey(subj);
        if (key && !seen.has(key)) {
          seen.set(key, subj);
        }
      }
    }
  }
  return seen;
}

export function countSubjectInTimetable(model, subjectName) {
  const target = normalizeSubjectKey(subjectName);
  if (!target || !model?.rows) return 0;
  let count = 0;
  for (const row of model.rows) {
    if (row.kind !== 'lesson') continue;
    const maps = model.isAb ? [row.cellsA || row.cells, row.cellsB] : [row.cellsA || row.cells];
    for (const cm of maps) {
      for (let pos = 0; pos <= 4; pos += 1) {
        const subj = (cm?.[pos]?.subject || '').trim();
        if (normalizeSubjectKey(subj) === target) {
          count += 1;
        }
      }
    }
  }
  return count;
}

export function renameSubjectInTimetableRows(rows, oldName, newName) {
  const target = normalizeSubjectKey(oldName);
  const cleanNew = String(newName || '').trim();
  if (!target || !cleanNew) return rows;
  return rows.map((row) => {
    if (row.kind !== 'lesson') return row;
    let changed = false;
    const nextA = { ...(row.cellsA || row.cells) };
    const nextB = { ...(row.cellsB || {}) };
    for (let pos = 0; pos <= 4; pos += 1) {
      if (nextA[pos] && normalizeSubjectKey(nextA[pos].subject) === target) {
        nextA[pos] = { ...nextA[pos], subject: cleanNew };
        changed = true;
      }
      if (nextB[pos] && normalizeSubjectKey(nextB[pos].subject) === target) {
        nextB[pos] = { ...nextB[pos], subject: cleanNew };
        changed = true;
      }
    }
    return changed ? { ...row, cells: nextA, cellsA: nextA, cellsB: nextB } : row;
  });
}

export function getStoredYearData(base, memberId, schoolYear) {
  const userMap = base?.gradesByUser?.get(Number(memberId));
  const found = userMap?.get(schoolYear);
  if (found) {
    return {
      y: found.y,
      s: (found.s || []).map((item) => ({
        n: item.n,
        r1: item.r1 ?? null,
        r2: item.r2 ?? null,
        e: (item.e || []).map((gr) => ({ ...gr }))
      })),
      h: [...(found.h || [])]
    };
  }
  return { y: schoolYear, s: [], h: [] };
}

export function subjectExistsInSavedGrades(base, memberId, subjectName) {
  const target = normalizeSubjectKey(subjectName);
  if (!target) return false;
  const userMap = base?.gradesByUser?.get(Number(memberId));
  if (!userMap) return false;
  for (const yd of userMap.values()) {
    if ((yd.s || []).some((item) => normalizeSubjectKey(item.n) === target)) {
      return true;
    }
  }
  return false;
}

export function buildGradesViewModel(base, memberId, schoolYear, timetableModel, term = 1) {
  const stored = getStoredYearData(base, memberId, schoolYear);
  const ttSubjects = extractTimetableSubjects(timetableModel);
  const hiddenSet = new Set(stored.h);
  const byKey = new Map();
  const hiddenMap = new Map();

  for (const item of stored.s) {
    const key = normalizeSubjectKey(item.n);
    if (!key) continue;
    const r1 = normalizeReportGrade(item.r1) || (item.r1 ? coerceReportGradeForSelect(item.r1) || null : null);
    const r2 = normalizeReportGrade(item.r2) || (item.r2 ? coerceReportGradeForSelect(item.r2) || null : null);
    const record = {
      key,
      name: item.n,
      r1,
      r2,
      allExams: [...(item.e || [])],
      inTimetable: ttSubjects.has(key),
      fromTimetableOnly: false
    };
    if (hiddenSet.has(key)) {
      hiddenMap.set(key, {
        key,
        name: item.n,
        inTimetable: ttSubjects.has(key),
        examCount: record.allExams.length,
        hasReport: Boolean(r1 || r2)
      });
    } else {
      byKey.set(key, record);
    }
  }

  for (const [key, name] of ttSubjects.entries()) {
    if (byKey.has(key) || hiddenMap.has(key)) continue;
    if (hiddenSet.has(key)) {
      hiddenMap.set(key, {
        key,
        name,
        inTimetable: true,
        examCount: 0,
        hasReport: false
      });
      continue;
    }
    byKey.set(key, {
      key,
      name,
      r1: null,
      r2: null,
      allExams: [],
      inTimetable: true,
      fromTimetableOnly: true
    });
  }

  const subjects = Array.from(byKey.values())
    .sort((a, b) => a.name.localeCompare(b.name, getUiLang()))
    .map((subj) => {
      const termExams = subj.allExams
        .filter((gr) => term === 'all' || Number(gr.t) === Number(term))
        .sort((a, b) => String(b.d || '').localeCompare(String(a.d || '')) || String(b.id).localeCompare(String(a.id)));
      const avg = computeAverageFromStrings(termExams.map((x) => x.g));
      const reportGrade = term === 1 ? subj.r1 : (term === 2 ? subj.r2 : (subj.r2 || subj.r1));
      return {
        ...subj,
        exams: termExams,
        average: avg,
        reportGrade
      };
    });

  const hiddenSubjects = Array.from(hiddenMap.values()).sort((a, b) => a.name.localeCompare(b.name, getUiLang()));

  const allTermGradeStrings = [];
  const report1Strings = [];
  const report2Strings = [];
  let totalExamCount = 0;

  for (const subj of subjects) {
    for (const ex of subj.exams) {
      allTermGradeStrings.push(ex.g);
      totalExamCount += 1;
    }
    if (subj.r1) report1Strings.push(subj.r1);
    if (subj.r2) report2Strings.push(subj.r2);
  }

  const activeReportStrings = term === 1
    ? report1Strings
    : (term === 2 ? report2Strings : (report2Strings.length > 0 ? report2Strings : report1Strings));

  return {
    schoolYear,
    term,
    subjects,
    hiddenSubjects,
    hiddenFromTimetable: hiddenSubjects,
    stats: {
      examCount: totalExamCount,
      examAverage: computeAverageFromStrings(allTermGradeStrings),
      reportCount: activeReportStrings.length,
      reportAverage: computeAverageFromStrings(activeReportStrings),
      report1Average: computeAverageFromStrings(report1Strings),
      report2Average: computeAverageFromStrings(report2Strings)
    }
  };
}

export async function saveYearGrades(base, memberId, yearData) {
  const uid = Number(memberId);
  const dateKey = gradeDateKeyForSchoolYear(yearData.y);

  const compactSubjects = (yearData.s || [])
    .filter((item) => item && item.n && item.n.trim())
    .map((item) => {
      const entry = { n: item.n.trim() };
      const r1Clean = normalizeReportGrade(item.r1);
      const r2Clean = normalizeReportGrade(item.r2);
      if (r1Clean) entry.r1 = r1Clean;
      if (r2Clean) entry.r2 = r2Clean;
      if (Array.isArray(item.e) && item.e.length > 0) {
        entry.e = item.e.map((gr) => {
          const row = {
            id: gr.id,
            t: Number(gr.t) === 2 ? 2 : 1,
            g: String(gr.g).trim()
          };
          if (gr.d) row.d = gr.d;
          if (gr.l) row.l = gr.l.slice(0, 80);
          if (gr.k && gr.k !== 'ka') row.k = gr.k;
          if (gr.m) row.m = gr.m.slice(0, 160);
          return row;
        });
      }
      return entry;
    });

  const payloadObj = { y: yearData.y, s: compactSubjects };
  const cleanHidden = Array.from(new Set((yearData.h || []).map((k) => normalizeSubjectKey(k)).filter(Boolean)));
  if (cleanHidden.length > 0) {
    payloadObj.h = cleanHidden;
  }

  const notePayload = `${GRADES_NOTE_PREFIX}${JSON.stringify(payloadObj)}`;
  if (notePayload.length > 4950) {
    throw new Error(tr('grades.err_limit'));
  }

  await api.put(`/schedule/overrides/${dateKey}`, {
    user_id: uid,
    shift_type_id: null,
    note: notePayload,
    field_values: null
  });

  if (!base.gradesByUser) base.gradesByUser = new Map();
  if (!base.gradesByUser.has(uid)) base.gradesByUser.set(uid, new Map());
  base.gradesByUser.get(uid).set(yearData.y, {
    y: yearData.y,
    dateKey,
    s: compactSubjects.map((c) => ({
      n: c.n,
      r1: c.r1 ?? null,
      r2: c.r2 ?? null,
      e: (c.e || []).map((gr) => ({
        id: gr.id,
        t: gr.t,
        g: gr.g,
        d: gr.d || '',
        l: gr.l || '',
        k: gr.k || 'ka',
        m: gr.m || ''
      }))
    })),
    h: cleanHidden
  });
}

export function upsertSubjectInYearData(yearData, subjectName) {
  const clean = String(subjectName || '').trim();
  const key = normalizeSubjectKey(clean);
  if (!key) return null;
  yearData.h = (yearData.h || []).filter((k) => k !== key);
  let found = yearData.s.find((item) => normalizeSubjectKey(item.n) === key);
  if (!found) {
    found = { n: clean, r1: null, r2: null, e: [] };
    yearData.s.push(found);
  }
  return found;
}

export function applySubjectRenameToYearData(yearData, oldName, newName, { hideOldIfFromTimetable = false } = {}) {
  const cleanOld = String(oldName || '').trim();
  const oldKey = normalizeSubjectKey(cleanOld);
  const cleanNew = String(newName || '').trim();
  const newKey = normalizeSubjectKey(cleanNew);
  if (!oldKey || !newKey) return false;

  // Handle capitalization-only renames (e.g. "mathe" -> "Mathe")
  if (oldKey === newKey) {
    if (cleanOld === cleanNew) return false;
    const idx = yearData.s.findIndex((item) => normalizeSubjectKey(item.n) === oldKey);
    if (idx >= 0) {
      yearData.s[idx].n = cleanNew;
      return true;
    }
    yearData.s.push({ n: cleanNew, r1: null, r2: null, e: [] });
    return true;
  }

  const oldIdx = yearData.s.findIndex((item) => normalizeSubjectKey(item.n) === oldKey);
  const newIdx = yearData.s.findIndex((item) => normalizeSubjectKey(item.n) === newKey);

  yearData.h = (yearData.h || []).filter((k) => k !== newKey);
  if (hideOldIfFromTimetable && !yearData.h.includes(oldKey)) {
    yearData.h.push(oldKey);
  }

  if (oldIdx >= 0 && newIdx >= 0 && oldIdx !== newIdx) {
    const src = yearData.s[oldIdx];
    const dst = yearData.s[newIdx];
    dst.n = cleanNew;
    if (!dst.r1 && src.r1) dst.r1 = src.r1;
    if (!dst.r2 && src.r2) dst.r2 = src.r2;
    dst.e = [...(dst.e || []), ...(src.e || [])];
    yearData.s.splice(oldIdx, 1);
    return true;
  }

  if (oldIdx >= 0) {
    yearData.s[oldIdx].n = cleanNew;
    return true;
  }

  if (newIdx < 0) {
    yearData.s.push({ n: cleanNew, r1: null, r2: null, e: [] });
    return true;
  }

  return false;
}

export async function renameSubjectInChildGrades(base, memberId, activeSchoolYear, oldName, newName, { hideOldInActive = false } = {}) {
  const uid = Number(memberId);
  const userMap = base?.gradesByUser?.get(uid);
  const yearsToTouch = new Set();
  const oldKey = normalizeSubjectKey(oldName);

  if (userMap) {
    for (const [yr, yd] of userMap.entries()) {
      if ((yd.s || []).some((item) => normalizeSubjectKey(item.n) === oldKey)) {
        yearsToTouch.add(yr);
      }
    }
  }
  if (activeSchoolYear) {
    yearsToTouch.add(activeSchoolYear);
  }

  for (const yr of yearsToTouch) {
    const yd = getStoredYearData(base, uid, yr);
    const changed = applySubjectRenameToYearData(yd, oldName, newName, {
      hideOldIfFromTimetable: hideOldInActive && yr === activeSchoolYear
    });
    if (changed || (hideOldInActive && yr === activeSchoolYear)) {
      await saveYearGrades(base, uid, yd);
    }
  }
}

export async function copyCustomSubjectColorIfPresent(base, oldName, newName) {
  const oldKey = normalizeSubjectKey(oldName);
  const newKey = normalizeSubjectKey(newName);
  if (!oldKey || !newKey || oldKey === newKey) return;
  const oldCustom = base?.config?.customColors?.[oldKey];
  const newCustom = base?.config?.customColors?.[newKey];
  if (oldCustom?.color && !newCustom) {
    try {
      await saveSubjectColor(base, newName, oldCustom.color);
    } catch {
      // best effort
    }
  }
}

/**
 * Non-destructively hides a subject from the grade overview for the given school year.
 * Any previously saved grades remain preserved if the subject is shown again later.
 */
export async function hideSubjectInGrades(base, memberId, schoolYear, subjectName) {
  const key = normalizeSubjectKey(subjectName);
  if (!key) return;
  const yd = getStoredYearData(base, memberId, schoolYear);
  if (!yd.h.includes(key)) {
    yd.h.push(key);
  }
  await saveYearGrades(base, memberId, yd);
}

/**
 * Restores a previously hidden subject in the grade overview for the given school year.
 */
export async function unhideSubjectInGrades(base, memberId, schoolYear, subjectName) {
  const key = normalizeSubjectKey(subjectName);
  if (!key) return;
  const yd = getStoredYearData(base, memberId, schoolYear);
  yd.h = (yd.h || []).filter((k) => k !== key);
  await saveYearGrades(base, memberId, yd);
}

export function updateSubjectDetailsInTimetableRows(rows, subjectName, { updateTeacher = false, teacher = '', updateRoom = false, room = '' } = {}) {
  const target = normalizeSubjectKey(subjectName);
  if (!target || (!updateTeacher && !updateRoom)) return rows;
  return rows.map((row) => {
    if (row.kind !== 'lesson') return row;
    let changed = false;
    const nextA = { ...(row.cellsA || row.cells) };
    const nextB = { ...(row.cellsB || {}) };
    for (let pos = 0; pos <= 4; pos += 1) {
      if (nextA[pos] && normalizeSubjectKey(nextA[pos].subject) === target) {
        nextA[pos] = {
          ...nextA[pos],
          teacher: updateTeacher ? teacher : nextA[pos].teacher,
          room: updateRoom ? room : nextA[pos].room
        };
        changed = true;
      }
      if (nextB[pos] && normalizeSubjectKey(nextB[pos].subject) === target) {
        nextB[pos] = {
          ...nextB[pos],
          teacher: updateTeacher ? teacher : nextB[pos].teacher,
          room: updateRoom ? room : nextB[pos].room
        };
        changed = true;
      }
    }
    return changed ? { ...row, cells: nextA, cellsA: nextA, cellsB: nextB } : row;
  });
}

/**
 * Counts how many times `subjectName` appears across ALL timetable patterns/splits of `memberId`.
 */
export function countSubjectAcrossMemberPatterns(base, memberId, subjectName) {
  const target = normalizeSubjectKey(subjectName);
  if (!target || !base || !memberId) return { totalCells: 0, patternIds: [] };
  const patterns = getMemberPatterns(base, memberId);
  let totalCells = 0;
  const patternIds = [];

  for (const pat of patterns) {
    const days = base.daysByPattern.get(Number(pat.id)) || [];
    const extras = getPlanExtrasForPattern(base, pat);
    const model = buildTimetableModel(pat, days, base.shiftTypeById, base.fields, extras);
    const cnt = countSubjectInTimetable(model, subjectName);
    if (cnt > 0) {
      totalCells += cnt;
      patternIds.push(Number(pat.id));
    }
  }
  return { totalCells, patternIds };
}

/**
 * Renames a subject and/or updates its teacher across ALL timetable patterns/splits of `memberId`
 * that contain `oldName`.
 */
export async function updateSubjectAcrossMemberPatterns(
  base,
  memberId,
  oldName,
  { newName = null, updateTeacher = false, teacher = '' } = {}
) {
  const uid = Number(memberId);
  const patterns = getMemberPatterns(base, uid);
  let updatedPatterns = 0;

  for (const pat of patterns) {
    const days = base.daysByPattern.get(Number(pat.id)) || [];
    const extras = getPlanExtrasForPattern(base, pat);
    const model = buildTimetableModel(pat, days, base.shiftTypeById, base.fields, extras);
    if (countSubjectInTimetable(model, oldName) === 0) continue;

    let nextRows = model.rows;
    const lookupAfterRename = newName || oldName;
    if (newName && newName !== oldName) {
      nextRows = renameSubjectInTimetableRows(nextRows, oldName, newName);
    }
    if (updateTeacher) {
      nextRows = updateSubjectDetailsInTimetableRows(nextRows, lookupAfterRename, {
        updateTeacher: true,
        teacher
      });
    }
    await persistTimetable(base, pat.id, nextRows, uid, pat.cycle_length);
    updatedPatterns += 1;
  }

  return updatedPatterns;
}
