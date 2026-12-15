import { t as coreT } from '/i18n.js';

const PREFIX = 'extensions.school.';

export function getUiLang() {
  try {
    const marker = coreT(`${PREFIX}lang`);
    if (marker === 'de' || marker === 'en') return marker;
  } catch {
    // ignore
  }
  const htmlLang = (document.documentElement?.lang || navigator.language || 'en').toLowerCase();
  return htmlLang.startsWith('de') ? 'de' : 'en';
}

export function tr(key, vars = null) {
  const fullKey = `${PREFIX}${key}`;
  let str = '';
  try {
    const val = coreT(fullKey);
    if (typeof val === 'string' && val && val !== fullKey) {
      str = val;
    }
  } catch {
    str = '';
  }
  if (!str) str = key;
  if (!vars) return str;
  return str.replace(/\{([a-z0-9_]+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(vars, name) && vars[name] !== undefined && vars[name] !== null
      ? String(vars[name])
      : ''
  );
}

export function getWeekdays() {
  return [0, 1, 2, 3, 4].map((pos) => ({
    pos,
    short: tr(`day.${pos}.short`),
    full: tr(`day.${pos}.full`)
  }));
}

export function getWeekday(pos) {
  const p = Math.max(0, Math.min(4, Number(pos) || 0));
  return {
    pos: p,
    short: tr(`day.${p}.short`),
    full: tr(`day.${p}.full`)
  };
}

export function formatDecimal(val, decimals = 2) {
  if (val === null || val === undefined || !Number.isFinite(val)) return '–';
  const s = val.toFixed(decimals);
  return getUiLang() === 'de' ? s.replace('.', ',') : s;
}

export function formatDateLocalized(isoStr) {
  if (!isoStr || typeof isoStr !== 'string') return '';
  const m = isoStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  if (getUiLang() === 'de') {
    return `${m[3]}.${m[2]}.${m[1]}`;
  }
  return `${m[1]}-${m[2]}-${m[3]}`;
}

export function formatDateCompact(isoStr) {
  if (!isoStr || typeof isoStr !== 'string') return '';
  const m = isoStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  if (getUiLang() === 'de') {
    return `${m[3]}.${m[2]}.`;
  }
  return `${m[2]}/${m[3]}`;
}
