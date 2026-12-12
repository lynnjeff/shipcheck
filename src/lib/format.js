/** Shared output helpers for terminal, Markdown, and JSON. */

export function plural(n, one, many = one + 's') {
  return `${n} ${n === 1 ? one : many}`;
}

export function toJson(data) {
  return JSON.stringify(data, null, 2) + '\n';
}

/** Escape text so it is safe inside Markdown (tables, emphasis). */
export function mdEscape(text) {
  return String(text).replace(/([\\`*_{}\[\]|<>])/g, '\\$1');
}

/** Wrap a path in inline code for Markdown. */
export function mdCode(text) {
  const s = String(text);
  return s.includes('`') ? '`` ' + s + ' ``' : '`' + s + '`';
}

/** Join a list of paths as inline code, capped at `max`. */
export function mdPathList(paths, max = 4) {
  const shown = paths.slice(0, max).map(mdCode).join(', ');
  const extra = paths.length - Math.min(paths.length, max);
  return extra > 0 ? `${shown} and ${extra} more` : shown;
}

export function pathList(paths, max = 4) {
  const shown = paths.slice(0, max).join(', ');
  const extra = paths.length - Math.min(paths.length, max);
  return extra > 0 ? `${shown} and ${extra} more` : shown;
}

export const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 };

export function severityLabel(sev) {
  return { high: 'HIGH', medium: 'MED ', low: 'LOW ' }[sev] ?? sev.toUpperCase();
}

export function severityEmoji(sev) {
  return { high: '🔴', medium: '🟠', low: '🟡' }[sev] ?? '';
}

/** Sort risks high -> low, stable on path. */
export function sortRisks(risks) {
  return [...risks].sort(
    (a, b) => (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9) || a.path.localeCompare(b.path),
  );
}

/** Highest severity present, or null. */
export function highestSeverity(risks) {
  const sorted = sortRisks(risks);
  return sorted.length ? sorted[0].severity : null;
}

/** Indent every line of text by n spaces. */
export function indent(text, n = 2) {
  const pad = ' '.repeat(n);
  return String(text)
    .split('\n')
    .map((l) => (l ? pad + l : l))
    .join('\n');
}
