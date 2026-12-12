import { execFileSync } from 'node:child_process';

export class GitError extends Error {
  constructor(message) {
    super(message);
    this.name = 'GitError';
  }
}

/** Run git with an argument list (never through a shell). Returns stdout as a string. */
export function git(args, { cwd = process.cwd(), allowFail = false } = {}) {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (e) {
    if (allowFail) return null;
    const detail = (e.stderr || e.message || '').toString().trim();
    throw new GitError(detail || `git ${args.join(' ')} failed`);
  }
}

/** Absolute path of the repo root, or null if cwd is not inside a git repo. */
export function repoRoot(cwd = process.cwd()) {
  const out = git(['rev-parse', '--show-toplevel'], { cwd, allowFail: true });
  return out ? out.trim() : null;
}

/** True if the repo has at least one commit. */
export function hasCommits(cwd) {
  return git(['rev-parse', '--verify', '-q', 'HEAD'], { cwd, allowFail: true }) !== null;
}

/** Resolve a ref to a full sha, or null if it does not exist. */
export function resolveRef(ref, cwd) {
  if (typeof ref !== 'string' || ref.length === 0 || ref.startsWith('-')) return null;
  const out = git(['rev-parse', '--verify', '-q', ref + '^{commit}'], { cwd, allowFail: true });
  return out ? out.trim() : null;
}

const FS = '\x1f';
const RS = '\x1e';
const LOG_FORMAT = `--format=${RS}%H${FS}%h${FS}%an${FS}%aI${FS}%P${FS}%s`;

function parseLog(out) {
  if (!out) return [];
  return out
    .split(RS)
    .map((chunk) => chunk.replace(/\n$/, ''))
    .filter((chunk) => chunk.length > 0)
    .map((chunk) => {
      const [sha, shortSha, author, date, parents, ...rest] = chunk.split(FS);
      return {
        sha,
        shortSha,
        author,
        date,
        parents: parents ? parents.split(' ').filter(Boolean) : [],
        subject: rest.join(FS),
      };
    });
}

/** Most recent `count` commits reachable from HEAD (newest first). */
export function recentCommits(count, cwd) {
  if (!hasCommits(cwd)) return [];
  const n = Math.max(1, Math.floor(count));
  return parseLog(git(['log', `-n${n}`, '--no-color', LOG_FORMAT], { cwd }));
}

/** Commits in `base..head` (newest first). Refs must already be validated. */
export function rangeCommits(base, head, cwd) {
  return parseLog(git(['log', '--no-color', LOG_FORMAT, `${base}..${head}`, '--'], { cwd }));
}

function parseNameStatus(out) {
  const files = [];
  if (!out) return files;
  // With -z, records are NUL separated: STATUS \0 PATH \0, or for R/C: STATUS \0 OLD \0 NEW \0
  const parts = out.split('\0');
  for (let i = 0; i < parts.length; ) {
    let status = parts[i];
    if (status === '' || status === undefined) { i++; continue; }
    status = status.replace(/^\n/, '');
    const code = status[0];
    if (code === 'R' || code === 'C') {
      const oldPath = parts[i + 1];
      const newPath = parts[i + 2];
      files.push({ path: newPath, oldPath, status: code });
      i += 3;
    } else {
      files.push({ path: parts[i + 1], status: code });
      i += 2;
    }
  }
  return files;
}

function parseNumstat(out) {
  const stats = new Map();
  if (!out) return stats;
  const parts = out.split('\0');
  for (let i = 0; i < parts.length; ) {
    const rec = parts[i];
    if (!rec) { i++; continue; }
    const m = /^(-|\d+)\t(-|\d+)\t(.*)$/s.exec(rec.replace(/^\n/, ''));
    if (!m) { i++; continue; }
    let path = m[3];
    if (path === '') {
      // rename: next two NUL fields are old and new path
      path = parts[i + 2];
      i += 3;
    } else {
      i += 1;
    }
    stats.set(path, {
      additions: m[1] === '-' ? 0 : Number(m[1]),
      deletions: m[2] === '-' ? 0 : Number(m[2]),
      binary: m[1] === '-',
    });
  }
  return stats;
}

/**
 * Files touched by a commit, compared with its first parent (or the empty tree for a root commit).
 * Each file: { path, oldPath?, status, additions, deletions, binary }
 */
export function commitFiles(sha, cwd) {
  const ns = git(['diff-tree', '--root', '--no-commit-id', '-r', '-M', '--first-parent', '-z', '--name-status', sha, '--'], { cwd });
  const num = git(['diff-tree', '--root', '--no-commit-id', '-r', '-M', '--first-parent', '-z', '--numstat', sha, '--'], { cwd });
  const stats = parseNumstat(num);
  return parseNameStatus(ns).map((f) => ({
    ...f,
    additions: stats.get(f.path)?.additions ?? 0,
    deletions: stats.get(f.path)?.deletions ?? 0,
    binary: stats.get(f.path)?.binary ?? false,
  }));
}

/** Files changed between two refs (base..head style diff of the two trees). */
export function diffBetween(base, head, cwd) {
  const ns = git(['diff', '-M', '-z', '--name-status', base, head, '--'], { cwd });
  const num = git(['diff', '-M', '-z', '--numstat', base, head, '--'], { cwd });
  const stats = parseNumstat(num);
  return parseNameStatus(ns).map((f) => ({
    ...f,
    additions: stats.get(f.path)?.additions ?? 0,
    deletions: stats.get(f.path)?.deletions ?? 0,
    binary: stats.get(f.path)?.binary ?? false,
  }));
}

/**
 * Unified diff text for one file in a commit (vs first parent). Empty string if unavailable.
 * Used to see whether package.json dependency lines changed.
 */
export function commitFilePatch(sha, path, cwd, oldPath) {
  const paths = oldPath ? [oldPath, path] : [path];
  const out = git(
    ['diff-tree', '--root', '--no-commit-id', '-r', '-p', '-M', '--first-parent', '--unified=0', sha, '--', ...paths],
    { cwd, allowFail: true },
  );
  return out ?? '';
}

/** True if `sha` has a parent commit. */
export function hasParent(sha, cwd) {
  return git(['rev-parse', '--verify', '-q', sha + '^'], { cwd, allowFail: true }) !== null;
}

/** Short sha for display. */
export function shortSha(sha, cwd) {
  const out = git(['rev-parse', '--short', sha], { cwd, allowFail: true });
  return out ? out.trim() : sha.slice(0, 7);
}
