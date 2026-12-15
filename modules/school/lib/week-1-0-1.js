import { api } from '/api.js';
import { tr, getUiLang, getWeekday, formatDateLocalized, formatDateCompact } from './i18n-1-0-1.js';
import {
  EXC_OVERRIDE_DATE,
  EXC_NOTE_PREFIX,
  unwrapData,
  timeToMinutes,
  ensureSchoolCustomFields,
  ensureShiftTypeForLesson,
  persistTimetable,
  updatePatternMeta,
  savePatternTermMeta,
  getPatternTermMeta,
  getMemberPatterns
} from './store-1-0-1.js';
import { resolveSchoolTaskCategory } from './docs-1-0-1.js';

export const ANCHOR_ODD_MONDAY = '2025-12-29';  // Monday ISO 2026-W01 (odd -> Week A)
export const ANCHOR_EVEN_MONDAY = '2026-01-05'; // Monday ISO 2026-W02 (even -> Week A)

// ---------- Pure UTC Calendar Date Math (DST-safe) ----------

export function toIsoDate(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseIsoDateUtc(isoStr) {
  const m = String(isoStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function utcMsToIsoDate(ms) {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(isoStr, deltaDays) {
  const ms = parseIsoDateUtc(isoStr);
  if (ms === null) return isoStr;
  return utcMsToIsoDate(ms + deltaDays * 86400000);
}

export function diffDaysIso(fromIso, toIso) {
  const a = parseIsoDateUtc(fromIso);
  const b = parseIsoDateUtc(toIso);
  if (a === null || b === null) return 0;
  return Math.round((b - a) / 86400000);
}

export function getMondayOfWeek(isoDate = toIsoDate()) {
  const ms = parseIsoDateUtc(isoDate);
  if (ms === null) return toIsoDate();
  const dt = new Date(ms);
  const dow = dt.getUTCDay(); // 0=Sun, 1=Mon .. 6=Sat
  const offset = dow === 0 ? -6 : 1 - dow;
  return utcMsToIsoDate(ms + offset * 86400000);
}

export function getWeekDatesMonFri(mondayIso) {
  return [0, 1, 2, 3, 4].map((i) => addDaysIso(mondayIso, i));
}

export function getIsoWeekNumber(isoDate) {
  const ms = parseIsoDateUtc(isoDate);
  if (ms === null) return 1;
  const dt = new Date(ms);
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  return Math.ceil((((dt - yearStart) / 86400000) + 1) / 7);
}

export function formatWeekRangeLabel(mondayIso) {
  const fridayIso = addDaysIso(mondayIso, 4);
  const mParts = mondayIso.split('-');
  const fParts = fridayIso.split('-');
  if (getUiLang() === 'de') {
    if (mParts[0] === fParts[0]) {
      return `${mParts[2]}.${mParts[1]}. – ${fParts[2]}.${fParts[1]}.${fParts[0]}`;
    }
    return `${mParts[2]}.${mParts[1]}.${mParts[0]} – ${fParts[2]}.${fParts[1]}.${fParts[0]}`;
  }
  const fmt = (iso, withYear) => {
    const [y, mo, da] = iso.split('-').map(Number);
    const d = new Date(Date.UTC(y, mo - 1, da));
    return d.toLocaleDateString('en-US', withYear
      ? { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }
      : { month: 'short', day: 'numeric', timeZone: 'UTC' });
  };
  return mParts[0] === fParts[0]
    ? `${fmt(mondayIso, false)} – ${fmt(fridayIso, true)}`
    : `${fmt(mondayIso, true)} – ${fmt(fridayIso, true)}`;
}

// ---------- A/B Cycle & Pattern Date Resolution ----------

export function cyclePositionForDate(anchorDate, cycleLength, targetIso) {
  const len = Math.max(1, Number(cycleLength) || 7);
  const diff = diffDaysIso(anchorDate || ANCHOR_ODD_MONDAY, targetIso);
  return ((diff % len) + len) % len;
}

export function isAbPattern(pattern) {
  return Number(pattern?.cycle_length) === 14;
}

export function getWeekLetterForPattern(pattern, targetIso) {
  if (!isAbPattern(pattern)) return null;
  const pos = cyclePositionForDate(pattern.anchor_date, 14, targetIso);
  return pos >= 7 ? 'B' : 'A';
}

export function isOddWeekAParity(pattern) {
  const kw = getIsoWeekNumber(pattern?.anchor_date || ANCHOR_ODD_MONDAY);
  return kw % 2 === 1;
}

export function patternCoversDate(pattern, dateIso) {
  if (!pattern) return false;
  if (pattern.valid_from && dateIso < pattern.valid_from) return false;
  if (pattern.valid_until && dateIso > pattern.valid_until) return false;
  return true;
}

export function resolvePatternForDate(base, memberId, dateIso, preferredPatternId = null, { forcePreferred = false } = {}) {
  const list = getMemberPatterns(base, memberId);
  if (list.length === 0) return null;

  if (preferredPatternId) {
    const pref = list.find((p) => Number(p.id) === Number(preferredPatternId));
    if (pref && (forcePreferred || !pref.is_active)) return pref;
  }

  const activeMatching = list
    .filter((p) => p.is_active && patternCoversDate(p, dateIso))
    .sort((a, b) => {
      const fa = a.valid_from || '';
      const fb = b.valid_from || '';
      if (fa !== fb) return fb.localeCompare(fa);
      return Number(b.id) - Number(a.id);
    });

  if (activeMatching.length > 0) return activeMatching[0];

  if (preferredPatternId) {
    const pref = list.find((p) => Number(p.id) === Number(preferredPatternId));
    if (pref) return pref;
  }

  return list.find((p) => p.is_active) || list[0];
}

// ---------- OpenHolidays API Integration (/api/v1/calendar/holidays) ----------

const HOLIDAY_CACHE_TTL_MS = 60 * 1000;
const holidayCache = new Map(); // key -> { data, ts }

export function clearHolidayCache() {
  holidayCache.clear();
}

export async function loadHolidaysForRange(base, fromIso, toIso) {
  if (base?.calendarLevel === 'none') return [];
  const key = `${fromIso}|${toIso}`;
  const cached = holidayCache.get(key);
  if (cached && (Date.now() - cached.ts) < HOLIDAY_CACHE_TTL_MS) {
    return cached.data;
  }
  try {
    const res = await api.get(`/calendar/holidays?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`);
    const list = unwrapData(res) || [];
    const normalized = list
      .filter((h) => h && h.start_date && h.end_date)
      .map((h) => ({
        id: h.id,
        type: h.type === 'school' ? 'school' : 'public',
        start_date: String(h.start_date).slice(0, 10),
        end_date: String(h.end_date).slice(0, 10),
        name: String(h.name || '').trim(),
        color: h.color || null
      }));
    holidayCache.set(key, { data: normalized, ts: Date.now() });
    return normalized;
  } catch {
    return [];
  }
}

export function getHolidaysOnDate(holidays, dateIso) {
  if (!holidays || holidays.length === 0) return [];
  return holidays.filter((h) => h.start_date <= dateIso && h.end_date >= dateIso);
}

export function analyzeWeekHolidays(mondayIso, holidays) {
  const dates = getWeekDatesMonFri(mondayIso);
  const byPos = [0, 1, 2, 3, 4].map((pos) => getHolidaysOnDate(holidays, dates[pos]));
  const offMask = byPos.map((list) => list.length > 0);
  const offCount = offMask.filter(Boolean).length;

  if (offCount === 0) {
    return { hasAny: false, allOff: false, byPos, offMask, bannerText: '', kind: null };
  }

  const hasSchoolHoliday = byPos.some((list) => list.some((h) => h.type === 'school'));
  const kind = hasSchoolHoliday ? 'school' : 'public';

  const seenNames = new Set();
  const orderedNames = [];
  const sortedHols = [...(holidays || [])].sort((a, b) => (a.type === 'school' ? -1 : 1) - (b.type === 'school' ? -1 : 1));
  for (const h of sortedHols) {
    const overlaps = dates.some((d) => h.start_date <= d && h.end_date >= d);
    if (!overlaps || !h.name || seenNames.has(h.name)) continue;
    seenNames.add(h.name);
    orderedNames.push(h.name);
  }

  if (offCount === 5) {
    return {
      hasAny: true,
      allOff: true,
      byPos,
      offMask,
      kind,
      bannerText: tr('hol.whole_week', { names: orderedNames.join(' / ') || tr('hol.tag_school') })
    };
  }

  const parts = [];
  const usedSegments = new Set();
  for (const h of sortedHols) {
    const indices = [];
    for (let i = 0; i < 5; i += 1) {
      if (h.start_date <= dates[i] && h.end_date >= dates[i]) indices.push(i);
    }
    if (indices.length === 0) continue;
    const first = indices[0];
    const last = indices[indices.length - 1];
    const segKey = `${h.name}|${first}|${last}`;
    if (usedSegments.has(segKey)) continue;
    usedSegments.add(segKey);

    if (indices.length === 1) {
      parts.push(tr('hol.single_day', {
        day: getWeekday(first).full,
        date: formatDateCompact(dates[first]),
        name: h.name
      }));
    } else if (first === 0 && last < 4) {
      parts.push(tr('hol.until_day', {
        name: h.name,
        day: getWeekday(last).full,
        date: formatDateCompact(dates[last])
      }));
    } else if (first > 0 && last === 4) {
      parts.push(tr('hol.from_day', {
        name: h.name,
        day: getWeekday(first).full,
        date: formatDateCompact(dates[first])
      }));
    } else {
      parts.push(tr('hol.range_days', {
        name: h.name,
        from_day: `${getWeekday(first).short} (${formatDateCompact(dates[first])})`,
        to_day: `${getWeekday(last).short} (${formatDateCompact(dates[last])})`
      }));
    }
  }

  return {
    hasAny: true,
    allOff: false,
    byPos,
    offMask,
    kind,
    bannerText: parts.join(' · ')
  };
}

// ---------- One-Time Exceptions ("Einmalig anders") + Core Schedule Sync (Option A) ----------

export function slotExceptionKey(row) {
  return `${row.startTime}-${row.endTime}`;
}

export function getMemberExceptionsMap(base, memberId) {
  const uid = Number(memberId);
  return base?.exceptionsByUser?.get(uid) || {};
}

export function getDateExceptions(base, memberId, dateIso) {
  const map = getMemberExceptionsMap(base, memberId);
  return map[dateIso] || null;
}

export function resolveCellForDate(base, memberId, dateIso, row, regularCell) {
  const dayRec = getDateExceptions(base, memberId, dateIso);
  const slotKey = slotExceptionKey(row);
  const exc = dayRec?.sl?.[slotKey] || null;

  if (!exc) {
    return {
      regular: regularCell || null,
      effective: regularCell || null,
      exception: null,
      isCancelled: false,
      isModified: false,
      isAdded: false
    };
  }

  if (exc.c) {
    return {
      regular: regularCell || null,
      effective: null,
      exception: exc,
      isCancelled: true,
      isModified: false,
      isAdded: false
    };
  }

  const effCell = {
    subject: exc.s || regularCell?.subject || '',
    teacher: exc.te !== undefined ? exc.te : (regularCell?.teacher || ''),
    room: exc.r !== undefined ? exc.r : (regularCell?.room || '')
  };

  return {
    regular: regularCell || null,
    effective: effCell.subject ? effCell : null,
    exception: exc,
    isCancelled: false,
    isModified: Boolean(regularCell),
    isAdded: !regularCell
  };
}

export function summarizeDateChanges(base, memberId, dateIso, model) {
  const dayRec = getDateExceptions(base, memberId, dateIso);
  if (!dayRec?.sl || Object.keys(dayRec.sl).length === 0) return [];
  if (!model) return [];

  const ms = parseIsoDateUtc(dateIso);
  if (ms === null) return [];
  const dow = new Date(ms).getUTCDay();
  const pos = dow === 0 ? 6 : dow - 1;
  if (pos < 0 || pos > 4) return [];

  const weekLetter = getWeekLetterForPattern(model.pattern, dateIso);
  const items = [];

  for (const row of model.rows) {
    if (row.kind !== 'lesson') continue;
    const regCell = weekLetter === 'B' ? row.cellsB?.[pos] : row.cellsA?.[pos];
    const resolved = resolveCellForDate(base, memberId, dateIso, row, regCell);
    if (!resolved.exception) continue;
    const period = tr('tt.period_short', { n: row.lessonNumber });

    if (resolved.isCancelled) {
      items.push(tr('notice.item_cancelled', {
        period,
        subject: regCell?.subject || ''
      }));
    } else if (resolved.isAdded && resolved.effective) {
      items.push(tr('notice.item_added', {
        period,
        subject: resolved.effective.subject
      }));
    } else if (resolved.isModified && resolved.effective) {
      items.push(tr('notice.item_changed', {
        period,
        subject: resolved.effective.subject,
        room: resolved.effective.room ? ` (${resolved.effective.room})` : ''
      }));
    }
  }
  return items;
}

export function computeEffectiveDaySummary(base, memberId, dateIso, model, nowMinutes = null) {
  const ms = parseIsoDateUtc(dateIso);
  if (!model || ms === null) {
    return { isWeekend: false, hasSchool: false, lessons: [], first: null, last: null, current: null, next: null, changes: [] };
  }
  const dow = new Date(ms).getUTCDay();
  const weekdayPos = dow === 0 ? 6 : dow - 1;
  if (weekdayPos > 4) {
    return { isWeekend: true, hasSchool: false, lessons: [], first: null, last: null, current: null, next: null, changes: [] };
  }

  const weekLetter = getWeekLetterForPattern(model.pattern, dateIso);
  const lessons = [];

  for (const row of model.rows) {
    if (row.kind !== 'lesson') continue;
    const regCell = weekLetter === 'B' ? row.cellsB?.[weekdayPos] : row.cellsA?.[weekdayPos];
    const resolved = resolveCellForDate(base, memberId, dateIso, row, regCell);
    if (!resolved.effective || !resolved.effective.subject) continue;
    lessons.push({
      lessonNumber: row.lessonNumber,
      startTime: row.startTime,
      endTime: row.endTime,
      startMin: timeToMinutes(row.startTime),
      endMin: timeToMinutes(row.endTime),
      subject: resolved.effective.subject,
      teacher: resolved.effective.teacher || '',
      room: resolved.effective.room || '',
      isModified: resolved.isModified,
      isAdded: resolved.isAdded
    });
  }

  const changes = summarizeDateChanges(base, memberId, dateIso, model);

  if (lessons.length === 0) {
    return { isWeekend: false, hasSchool: false, lessons: [], first: null, last: null, current: null, next: null, changes };
  }

  let current = null;
  let next = null;
  if (nowMinutes !== null) {
    for (const l of lessons) {
      if (nowMinutes >= l.startMin && nowMinutes < l.endMin) {
        current = l;
        break;
      }
      if (nowMinutes < l.startMin && !next) {
        next = l;
      }
    }
  }

  return {
    isWeekend: false,
    hasSchool: true,
    lessons,
    first: lessons[0],
    last: lessons[lessons.length - 1],
    current,
    next,
    changes
  };
}

async function persistExceptionsMapForMember(base, memberId, nextMap) {
  const uid = Number(memberId);
  const cutoff = addDaysIso(toIsoDate(), -60);
  const pruned = {};
  for (const [dk, rec] of Object.entries(nextMap || {})) {
    if (!rec || !rec.sl || Object.keys(rec.sl).length === 0) continue;
    if (dk < cutoff) {
      // Clean up real-date Core Schedule records before dropping from our tracking map
      for (const eid of (rec.eids || [])) {
        try { await api.delete(`/schedule/extras/${eid}`); } catch { /* ignore */ }
      }
      if (rec.ov) {
        try { await api.delete(`/schedule/overrides/${dk}?user_id=${uid}`); } catch { /* ignore */ }
      }
      continue;
    }
    pruned[dk] = rec;
  }

  if (Object.keys(pruned).length === 0) {
    try {
      await api.delete(`/schedule/overrides/${EXC_OVERRIDE_DATE}?user_id=${uid}`);
    } catch (err) {
      if (err?.status !== 404 && err?.code !== 404) throw err;
    }
    if (base?.exceptionsByUser) base.exceptionsByUser.delete(uid);
    return;
  }

  const notePayload = `${EXC_NOTE_PREFIX}${JSON.stringify(pruned)}`;
  if (notePayload.length > 4950) {
    throw new Error(tr('err.config_too_long'));
  }
  await api.put(`/schedule/overrides/${EXC_OVERRIDE_DATE}`, {
    user_id: uid,
    shift_type_id: null,
    note: notePayload,
    field_values: null
  });
  if (base?.exceptionsByUser) {
    base.exceptionsByUser.set(uid, pruned);
  }
}

/**
 * Option A: Saves a one-time slot exception and reconciles Yuvomi Core Schedule
 * (PUT /schedule/overrides/:dateKey + POST/DELETE /schedule/extras) so Core Schedule
 * and Calendar Overlay reflect the exact effective lessons on that date.
 */
export async function saveOneTimeSlotException(base, memberId, dateIso, model, row, exceptionPatch) {
  const uid = Number(memberId);
  const fields = await ensureSchoolCustomFields(base);
  const map = { ...getMemberExceptionsMap(base, uid) };
  const prevDay = map[dateIso] || { sl: {}, eids: [], ov: 0 };
  const nextSlots = { ...(prevDay.sl || {}) };
  const slotKey = slotExceptionKey(row);

  const prevSlotExc = nextSlots[slotKey] || null;
  if (exceptionPatch === null) {
    if (prevSlotExc?.tid) {
      try { await api.delete(`/tasks/${prevSlotExc.tid}`); } catch { /* ignore */ }
    }
    delete nextSlots[slotKey];
  } else {
    nextSlots[slotKey] = exceptionPatch;
  }

  // 1. Delete previously created extra shifts for this date
  for (const eid of (prevDay.eids || [])) {
    try {
      await api.delete(`/schedule/extras/${eid}`);
    } catch (err) {
      if (err?.status !== 404 && err?.code !== 404) throw err;
    }
  }

  const ms = parseIsoDateUtc(dateIso);
  const dow = new Date(ms).getUTCDay();
  const pos = dow === 0 ? 6 : dow - 1;
  const weekLetter = getWeekLetterForPattern(model.pattern, dateIso);

  const hasAnyException = Object.keys(nextSlots).length > 0;
  const newExtraIds = [];
  let hasOverride = 0;

  if (!hasAnyException) {
    if (prevDay.ov) {
      try {
        await api.delete(`/schedule/overrides/${dateIso}?user_id=${uid}`);
      } catch (err) {
        if (err?.status !== 404 && err?.code !== 404) throw err;
      }
    }
    delete map[dateIso];
  } else {
    let needsOverride = false;
    const effectiveList = [];
    const addedOnlyList = [];

    for (const r of model.rows) {
      if (r.kind !== 'lesson') continue;
      const regCell = weekLetter === 'B' ? r.cellsB?.[pos] : r.cellsA?.[pos];
      const sk = slotExceptionKey(r);
      const ex = nextSlots[sk] || null;

      if (ex) {
        if (ex.c) {
          needsOverride = true;
          continue;
        }
        if (regCell) {
          needsOverride = true;
        }
        const st = await ensureShiftTypeForLesson(base, r, r.lessonNumber || 1);
        const effSubj = ex.s || regCell?.subject || '';
        const effTeacher = ex.te !== undefined ? ex.te : (regCell?.teacher || '');
        const effRoom = ex.r !== undefined ? ex.r : (regCell?.room || '');
        const fv = {};
        if (fields.subject && effSubj) fv[String(fields.subject.id)] = effSubj;
        if (fields.teacher && effTeacher) fv[String(fields.teacher.id)] = effTeacher;
        if (fields.room && effRoom) fv[String(fields.room.id)] = effRoom;

        const entry = {
          shiftTypeId: Number(st.id),
          note: ex.n || null,
          fieldValues: Object.keys(fv).length > 0 ? fv : null
        };
        effectiveList.push(entry);
        if (!regCell) addedOnlyList.push(entry);
      } else if (regCell && regCell.subject) {
        const st = await ensureShiftTypeForLesson(base, r, r.lessonNumber || 1);
        const fv = {};
        if (fields.subject && regCell.subject) fv[String(fields.subject.id)] = regCell.subject;
        if (fields.teacher && regCell.teacher) fv[String(fields.teacher.id)] = regCell.teacher;
        if (fields.room && regCell.room) fv[String(fields.room.id)] = regCell.room;
        effectiveList.push({
          shiftTypeId: Number(st.id),
          note: null,
          fieldValues: Object.keys(fv).length > 0 ? fv : null
        });
      }
    }

    if (!needsOverride) {
      if (prevDay.ov) {
        try {
          await api.delete(`/schedule/overrides/${dateIso}?user_id=${uid}`);
        } catch (err) {
          if (err?.status !== 404 && err?.code !== 404) throw err;
        }
      }
      for (const item of addedOnlyList) {
        const res = await api.post('/schedule/extras', {
          user_id: uid,
          date_key: dateIso,
          shift_type_id: item.shiftTypeId,
          note: item.note,
          field_values: item.fieldValues
        });
        const created = unwrapData(res);
        if (created?.id) newExtraIds.push(Number(created.id));
      }
      hasOverride = 0;
    } else {
      if (effectiveList.length === 0) {
        const cancelNotes = Object.values(nextSlots)
          .map((x) => x.n)
          .filter(Boolean)
          .join(' · ');
        await api.put(`/schedule/overrides/${dateIso}`, {
          user_id: uid,
          shift_type_id: null,
          note: cancelNotes || tr('exc.badge_cancelled'),
          field_values: null
        });
      } else {
        const first = effectiveList[0];
        await api.put(`/schedule/overrides/${dateIso}`, {
          user_id: uid,
          shift_type_id: first.shiftTypeId,
          note: first.note,
          field_values: first.fieldValues
        });
        for (let i = 1; i < effectiveList.length; i += 1) {
          const item = effectiveList[i];
          const res = await api.post('/schedule/extras', {
            user_id: uid,
            date_key: dateIso,
            shift_type_id: item.shiftTypeId,
            note: item.note,
            field_values: item.fieldValues
          });
          const created = unwrapData(res);
          if (created?.id) newExtraIds.push(Number(created.id));
        }
      }
      hasOverride = 1;
    }

    map[dateIso] = {
      sl: nextSlots,
      eids: newExtraIds,
      ov: hasOverride
    };
  }

  await persistExceptionsMapForMember(base, uid, map);
  return map[dateIso] || null;
}

// ---------- Option B: Global Reminder via Task + POST /api/v1/reminders ----------

export function computeReminderIso(dateIso, slotStartTime, preset, customDate = '', customTime = '') {
  let targetDate = dateIso;
  let targetTime = '18:00';

  if (preset === 'eve_18') {
    targetDate = addDaysIso(dateIso, -1);
    targetTime = '18:00';
  } else if (preset === 'morning_7') {
    targetDate = dateIso;
    targetTime = '07:00';
  } else if (preset === '1h_before') {
    targetDate = dateIso;
    const mins = Math.max(0, timeToMinutes(slotStartTime || '08:00') - 60);
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    targetTime = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  } else if (preset === 'custom') {
    targetDate = customDate;
    targetTime = customTime;
  }

  const dm = String(targetDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const tm = String(targetTime || '').match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!dm || !tm) return null;

  const localDt = new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(tm[1]), Number(tm[2]), 0);
  if (Number.isNaN(localDt.getTime())) return null;
  return localDt.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export async function createExceptionReminderTask({
  childName,
  dateIso,
  row,
  regularCell,
  isCancelled,
  subject,
  teacher,
  room,
  note,
  assigneeIds,
  allHouseholdSelected,
  remindAtIso
}) {
  const period = tr('tt.period_short', { n: row.lessonNumber });
  const subjLabel = isCancelled ? (regularCell?.subject || '') : (subject || regularCell?.subject || '');

  let title;
  if (isCancelled) {
    title = tr('exc.task_title_cancel', { child: childName, period, subject: subjLabel });
  } else if (!regularCell) {
    title = tr('exc.task_title_add', { child: childName, period, subject: subjLabel });
  } else {
    title = tr('exc.task_title_change', { child: childName, period, subject: subjLabel });
  }

  const detailBits = [];
  if (isCancelled) {
    detailBits.push(tr('exc.badge_cancelled'));
  } else {
    if (room) detailBits.push(`${tr('common.field_room')}: ${room}`);
    if (teacher) detailBits.push(`${tr('common.field_teacher')}: ${teacher}`);
  }
  if (note) detailBits.push(note);

  const description = tr('exc.task_desc', {
    child: childName,
    date: formatDateLocalized(dateIso),
    time: `${row.startTime}–${row.endTime}`,
    detail: detailBits.join(' · ')
  });

  const cleanAssignees = Array.from(
    new Set((assigneeIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))
  );
  const categoryKey = await resolveSchoolTaskCategory();

  const body = {
    title: title.slice(0, 200),
    description: description.slice(0, 5000),
    priority: 'medium',
    due_date: dateIso,
    due_time: row.startTime || null,
    assigned_to: cleanAssignees.length > 0 ? cleanAssignees : null,
    visibility: allHouseholdSelected ? 'all' : 'assignees',
    points: 0
  };
  if (categoryKey) body.category = categoryKey;

  const taskRes = await api.post('/tasks', body);
  const task = unwrapData(taskRes);
  if (!task?.id) {
    throw new Error(tr('task.err_no_id'));
  }

  if (remindAtIso) {
    await api.post('/reminders', {
      entity_type: 'task',
      entity_id: Number(task.id),
      remind_at: remindAtIso
    });
  }

  return task;
}

// ---------- Pattern Split for "Ab dieser Woche (zukünftig)" ----------

export async function persistTimetableWithScope(base, memberId, currentPattern, nextRows, { scope = 'all', weekMondayIso = null } = {}) {
  const uid = Number(memberId);
  const pat = currentPattern;
  const shouldSplit =
    scope === 'future' &&
    weekMondayIso &&
    (!pat.valid_from || pat.valid_from < weekMondayIso);

  if (!shouldSplit) {
    await persistTimetable(base, pat.id, nextRows, uid, pat.cycle_length);
    return { patternId: Number(pat.id), didSplit: false };
  }

  const prevSunday = addDaysIso(weekMondayIso, -1);
  const origValidUntil = pat.valid_until || null;

  await updatePatternMeta(pat.id, { valid_until: prevSunday });

  const res = await api.post('/schedule/patterns', {
    user_id: uid,
    name: String(pat.name || tr('common.pattern_prefix')).slice(0, 200),
    anchor_date: pat.anchor_date || ANCHOR_ODD_MONDAY,
    cycle_length: Number(pat.cycle_length) || 7,
    valid_from: weekMondayIso,
    valid_until: origValidUntil,
    is_active: Boolean(pat.is_active)
  });
  const created = unwrapData(res);
  if (!created?.id) {
    throw new Error(tr('common.save_failed'));
  }

  const oldMeta = getPatternTermMeta(base, pat);
  if (oldMeta) {
    await savePatternTermMeta(base, uid, created.id, oldMeta);
  }
  await persistTimetable(base, created.id, nextRows, uid, Number(pat.cycle_length) || 7);

  return { patternId: Number(created.id), didSplit: true };
}

/**
 * Migrates future one-time exception slot keys when a period's start/end time is edited
 * so existing exceptions stay attached to that period instead of becoming orphaned.
 */
export async function migrateSlotExceptionsForTimeChange(base, memberId, oldStart, oldEnd, newStart, newEnd) {
  const oldKey = `${oldStart}-${oldEnd}`;
  const newKey = `${newStart}-${newEnd}`;
  if (!oldKey || !newKey || oldKey === newKey) return;
  const uid = Number(memberId);
  const map = getMemberExceptionsMap(base, uid);
  const todayIso = toIsoDate();
  let changed = false;
  const nextMap = {};

  for (const [dk, rec] of Object.entries(map)) {
    if (dk >= todayIso && rec?.sl && Object.prototype.hasOwnProperty.call(rec.sl, oldKey)) {
      const nextSl = { ...rec.sl };
      if (!Object.prototype.hasOwnProperty.call(nextSl, newKey)) {
        nextSl[newKey] = nextSl[oldKey];
      }
      delete nextSl[oldKey];
      nextMap[dk] = { ...rec, sl: nextSl };
      changed = true;
    } else {
      nextMap[dk] = rec;
    }
  }

  if (changed) {
    await persistExceptionsMapForMember(base, uid, nextMap);
  }
}

/**
 * Picks a sensible default reminder preset that lies in the future relative to `now`.
 */
export function pickDefaultReminderPreset(dateIso, slotStartTime, now = new Date()) {
  const nowMs = now.getTime();
  for (const preset of ['eve_18', 'morning_7', '1h_before']) {
    const iso = computeReminderIso(dateIso, slotStartTime, preset);
    if (iso) {
      const t = Date.parse(iso);
      if (Number.isFinite(t) && t > nowMs + 60000) {
        return preset;
      }
    }
  }
  return 'custom';
}

export function formatDefaultCustomReminder(dateIso, now = new Date()) {
  const todayIso = toIsoDate(now);
  if (dateIso > todayIso) {
    return { date: addDaysIso(dateIso, -1), time: '18:00' };
  }
  const plus15 = new Date(now.getTime() + 15 * 60000);
  const hh = String(plus15.getHours()).padStart(2, '0');
  const mm = String(plus15.getMinutes()).padStart(2, '0');
  return { date: toIsoDate(plus15), time: `${hh}:${mm}` };
}

export async function deleteTaskBestEffort(taskId) {
  if (!taskId) return;
  try {
    await api.delete(`/tasks/${Number(taskId)}`);
  } catch {
    // ignore if already deleted or denied
  }
}
