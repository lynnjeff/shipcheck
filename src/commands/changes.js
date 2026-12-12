// ShipCheck "changes" — Plain-English Commit & Risk Map.
// Owner: Grok Bot (Step 1). See CONTEXT.md.
import {
  repoRoot,
  hasCommits,
  resolveRef,
  recentCommits,
  rangeCommits,
  commitFiles,
  commitFilePatch,
  hasParent,
  GitError,
} from '../lib/git.js';
import {
  plural,
  toJson,
  mdCode,
  mdPathList,
  pathList,
  sortRisks,
  severityLabel,
  severityEmoji,
} from '../lib/format.js';

export const AREAS = [
  'UI / Pages',
  'API / Routes',
  'Database / Migrations',
  'Auth & Security',
  'Billing & Payments',
  'Config & Env',
  'Styles',
  'Tests',
  'Docs',
  'Scripts / CI',
  'Other',
];

const norm = (p) => String(p).replace(/\\/g, '/');
const baseName = (p) => norm(p).split('/').pop() ?? '';

const LOCKFILES = new Set([
  'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lockb', 'bun.lock',
  'poetry.lock', 'pipfile.lock', 'gemfile.lock', 'cargo.lock', 'composer.lock', 'go.sum',
]);

const isTest = (p) => {
  const l = p.toLowerCase();
  const b = baseName(l);
  return (
    /(^|\/)(tests?|__tests__|__mocks__|spec|specs|e2e|cypress|playwright)\//.test(l) ||
    /\.(test|spec)\.[cm]?[jt]sx?$/.test(b) ||
    /_test\.(go|py|rb|rs)$/.test(b) ||
    /^test_.*\.py$/.test(b) ||
    /^(jest|vitest|playwright|cypress)\.config\./.test(b)
  );
};

/** Classify a file path into one plain-English feature area. */
export function classifyFile(filePath) {
  const p = norm(filePath);
  const l = p.toLowerCase();
  const b = baseName(l);

  if (isTest(p)) return 'Tests';

  if (
    /\.mdx?$/.test(b) || /\.rst$/.test(b) || /\.txt$/.test(b) && !/requirements/.test(b) ||
    /(^|\/)docs?\//.test(l) ||
    /^(license|licence|changelog|contributing|code_of_conduct|authors)(\..*)?$/.test(b)
  ) return 'Docs';

  if (
    /^\.github\//.test(l) || /^\.gitlab-ci/.test(b) || /^\.circleci\//.test(l) ||
    /(^|\/)scripts?\//.test(l) || /^(dockerfile|makefile|procfile)/.test(b) ||
    /\.(sh|bash|zsh|ps1)$/.test(b) || /^\.(husky|githooks)\//.test(l) ||
    /^(\.gitignore|\.gitattributes|\.dockerignore|\.npmignore)$/.test(b)
  ) return 'Scripts / CI';

  if (
    /\.(css|scss|sass|less|styl|pcss)$/.test(b) ||
    /^tailwind\.config\./.test(b) || /^postcss\.config\./.test(b) ||
    /(^|\/)(styles|css)\//.test(l)
  ) return 'Styles';

  if (
    /(^|\/)(migrations?|prisma|supabase|drizzle|db|database)\//.test(l) ||
    /\.sql$/.test(b) || /^schema\.(prisma|rb)$/.test(b) || /^drizzle\.config\./.test(b) ||
    /\/(schema|models?)\.(ts|js|py|rb)$/.test(l)
  ) return 'Database / Migrations';

  if (
    /(^|[\/._-])(auth|authn|authz|login|logout|signin|sign-in|signup|sign-up|session|sessions|oauth|jwt|password|passwords|permissions?|rbac|security)([\/._-]|$)/.test(l) ||
    /(^|[\/._-])middleware\.[cm]?[jt]s$/.test(l)
  ) return 'Auth & Security';

  if (
    /(^|[\/._-])(stripe|billing|payments?|checkout|invoices?|subscriptions?|pricing|paddle|lemonsqueezy|paypal)([\/._-]|$)/.test(l)
  ) return 'Billing & Payments';

  if (
    /^\.env/.test(b) ||
    /^(package\.json|tsconfig.*\.json|jsconfig\.json|.*\.config\.[cm]?[jt]s|.*\.config\.json)$/.test(b) ||
    LOCKFILES.has(b) ||
    /^(vercel\.json|netlify\.toml|render\.yaml|render\.yml|fly\.toml|wrangler\.toml|wrangler\.json|app\.yaml|docker-compose\.ya?ml)$/.test(b) ||
    /^\.(eslintrc|prettierrc|babelrc|nvmrc|npmrc|editorconfig)/.test(b) ||
    /(^|\/)(config|configs)\//.test(l) ||
    /\.(toml|ini|cfg)$/.test(b) || /^requirements.*\.txt$/.test(b) || /^(pyproject\.toml|gemfile|go\.mod|cargo\.toml)$/.test(b)
  ) return 'Config & Env';

  if (
    /(^|\/)(api|routes?|server|controllers?|handlers?|functions|endpoints?|trpc|graphql)\//.test(l) ||
    /^route\.[cm]?[jt]s$/.test(b) || /^(server|app)\.(js|ts|mjs|py|rb|go)$/.test(b) ||
    /^\+server\.[jt]s$/.test(b)
  ) return 'API / Routes';

  if (
    /(^|\/)(components?|pages?|views?|app|src\/app|layouts?|ui|public|screens?|templates?)\//.test(l) ||
    /\.(html?|jsx|tsx|vue|svelte|astro)$/.test(b)
  ) return 'UI / Pages';

  return 'Other';
}

const DEP_KEYS = /^\s*"(dependencies|devDependencies|peerDependencies|optionalDependencies|overrides|resolutions)"\s*:/;
const DEP_LINE = /^\s*"[^"]+"\s*:\s*"[^"]*"\s*,?\s*$/;

/** Did a package.json patch add/remove/change dependency entries? */
export function patchChangesDependencies(patch) {
  if (!patch) return false;
  let inDeps = false;
  for (const raw of patch.split('\n')) {
    if (/^(diff |index |---|\+\+\+|@@)/.test(raw)) continue;
    const line = raw.slice(1);
    if (DEP_KEYS.test(line)) { inDeps = true; continue; }
    if (inDeps) {
      if (/^\s*}\s*,?\s*$/.test(line)) { inDeps = false; continue; }
      if ((raw[0] === '+' || raw[0] === '-') && DEP_LINE.test(line)) return true;
    } else if ((raw[0] === '+' || raw[0] === '-') && /^\s*"(dependencies|devDependencies)"/.test(line)) {
      return true;
    }
  }
  return false;
}

/**
 * Detect risky touches in a list of files.
 * files: [{ path, status, oldPath?, patch? }] — patch is optional and only used for package.json.
 * Returns [{ path, severity, rule, reason }] sorted high -> low.
 */
export function detectRisks(files) {
  const risks = [];
  const add = (path, severity, rule, reason) => risks.push({ path, severity, rule, reason });

  for (const f of files) {
    const p = norm(f.path);
    const l = p.toLowerCase();
    const b = baseName(l);
    const test = isTest(p);
    const deleted = f.status === 'D';

    // Secrets / env
    if (/^\.env/.test(b) && !/\.(example|sample|template)$/.test(b)) {
      add(p, 'high', 'env-file', deleted
        ? 'An environment file was deleted. Make sure nothing that relied on it breaks.'
        : 'An environment (.env) file was touched. These often hold secret keys — make sure no real secrets were committed or exposed.');
      continue;
    }
    if (/\.(pem|key|p12|pfx)$/.test(b) || /^(id_rsa|id_ed25519|credentials\.json|service[-_]?account.*\.json)$/.test(b) || /(^|[\/._-])secrets?([\/._-]|$)/.test(l)) {
      add(p, 'high', 'secrets', 'A secrets, key, or credentials file was touched. Check that no private keys or passwords ended up in the repo.');
      continue;
    }

    // Database
    if (
      /(^|\/)(migrations?|prisma|supabase|drizzle)\//.test(l) || /\.sql$/.test(b) ||
      /^schema\.(prisma|rb)$/.test(b) || /(^|\/)(db|database)\/.*(schema|migrate)/.test(l)
    ) {
      add(p, test ? 'low' : 'high', 'database', test
        ? 'A database-related test file changed.'
        : 'Database schema or migration files changed. A bad migration can lose data or lock users out of their records — review it and have a backup.');
      continue;
    }

    // Auth & security
    if (
      !test &&
      (/(^|[\/._-])(auth|authn|authz|login|logout|signin|sign-in|signup|sign-up|session|sessions|oauth|jwt|password|passwords|permissions?|rbac)([\/._-]|$)/.test(l))
    ) {
      add(p, 'high', 'auth', 'Sign-in, session, or permission code changed. Mistakes here can lock people out or let the wrong people in.');
      continue;
    }

    // Billing
    if (!test && /(^|[\/._-])(stripe|billing|payments?|checkout|invoices?|subscriptions?|paddle|lemonsqueezy|paypal)([\/._-]|$)/.test(l)) {
      add(p, 'high', 'billing', 'Billing or payment code changed. Mistakes here can charge the wrong amount or break checkout.');
      continue;
    }

    // CI workflows
    if (/^\.github\/(workflows|actions)\//.test(l) || /^\.gitlab-ci\.ya?ml$/.test(b) || /^\.circleci\//.test(l)) {
      add(p, 'medium', 'ci', 'Automated CI/CD workflow changed. These run with repository access and may deploy — check what it now runs.');
      continue;
    }

    // package.json / manifests
    if (b === 'package.json') {
      if (f.patch !== undefined) {
        if (patchChangesDependencies(f.patch)) {
          add(p, 'medium', 'dependencies', 'Dependencies in package.json changed (added, removed, or version bumped). New packages can break the build or add security risk.');
        } else {
          add(p, 'low', 'package-json', 'package.json changed, but not its dependency list (for example scripts or metadata).');
        }
      } else {
        add(p, 'medium', 'dependencies', 'package.json changed. Check whether dependencies were added, removed, or updated.');
      }
      continue;
    }
    if (LOCKFILES.has(b)) {
      add(p, 'low', 'lockfile', 'The dependency lockfile changed, so installed package versions may differ.');
      continue;
    }
    if (/^(requirements.*\.txt|pyproject\.toml|gemfile|go\.mod|cargo\.toml)$/.test(b)) {
      add(p, 'medium', 'dependencies', 'A dependency list changed. New or updated packages can break the build or add security risk.');
      continue;
    }

    // Middleware / routing
    if (!test && (/(^|[\/._-])middleware\.[cm]?[jt]s$/.test(l) || /(^|\/)middleware\//.test(l))) {
      add(p, 'medium', 'middleware', 'Request middleware changed. It runs before pages load and often decides who can see what.');
      continue;
    }
    if (!test && (b === '_redirects' || /^(routes)\.[cm]?[jt]sx?$/.test(b) || (b === 'vercel.json') || b === 'netlify.toml')) {
      add(p, 'medium', 'routing', 'Routing or redirect configuration changed. Pages or links may now point somewhere else.');
      continue;
    }

    // Deploy / runtime config
    if (/^(next|nuxt|vite|astro|svelte|remix|webpack|rollup)\.config\./.test(b) || /^(dockerfile|render\.ya?ml|fly\.toml|wrangler\.(toml|json)|procfile|app\.yaml)$/.test(b) || /^docker-compose\.ya?ml$/.test(b)) {
      add(p, 'medium', 'build-config', 'Build or deploy configuration changed. This can change how the app is built or where it runs.');
      continue;
    }
    if (/^\.env\.(example|sample|template)$/.test(b)) {
      add(p, 'low', 'env-example', 'The example environment file changed. Make sure real deployments have any new variables set.');
      continue;
    }
    if (/^tsconfig.*\.json$/.test(b) || /(^|\/)(config)\//.test(l)) {
      add(p, 'low', 'config', 'A configuration file changed.');
      continue;
    }

    // Deletions outside docs/tests
    if (deleted) {
      const area = classifyFile(p);
      if (area !== 'Docs' && area !== 'Tests') {
        add(p, 'low', 'deleted', 'This file was deleted. Make sure nothing else still depends on it.');
      }
    }
  }
  return sortRisks(risks);
}

const STATUS_VERB = {
  A: 'Added',
  M: 'Changed',
  D: 'Deleted',
  R: 'Renamed',
  C: 'Copied',
  T: 'Changed the type of',
  U: 'Left merge conflicts in',
};
const STATUS_WORD = { A: 'added', M: 'modified', D: 'deleted', R: 'renamed', C: 'copied', T: 'type-changed', U: 'unmerged' };

/** Group files by area -> [{ area, files: [...] , count }] in AREAS order. */
export function groupByArea(files) {
  const map = new Map();
  for (const f of files) {
    const area = f.area ?? classifyFile(f.path);
    if (!map.has(area)) map.set(area, []);
    map.get(area).push(f);
  }
  return AREAS.filter((a) => map.has(a)).map((area) => ({ area, count: map.get(area).length, files: map.get(area) }));
}

function fileLabel(f) {
  return f.status === 'R' && f.oldPath ? `${f.oldPath} → ${f.path}` : f.path;
}

/** Plain-English bullet summary for a set of files. */
export function summarizeFiles(files) {
  if (!files.length) return ['No files changed.'];
  const bullets = [];
  const byStatus = new Map();
  for (const f of files) {
    const s = f.status || 'M';
    if (!byStatus.has(s)) byStatus.set(s, []);
    byStatus.get(s).push(f);
  }
  for (const s of ['A', 'M', 'D', 'R', 'C', 'T', 'U']) {
    const list = byStatus.get(s);
    if (!list) continue;
    const areas = groupByArea(list).map((g) => `${g.area} (${g.count})`).join(', ');
    bullets.push(`${STATUS_VERB[s] ?? 'Touched'} ${plural(list.length, 'file')} in ${areas}: ${pathList(list.map(fileLabel))}.`);
  }
  const adds = files.reduce((n, f) => n + (f.additions || 0), 0);
  const dels = files.reduce((n, f) => n + (f.deletions || 0), 0);
  if (adds || dels) bullets.push(`Lines: +${adds} / -${dels}.`);
  return bullets;
}

/**
 * Build a safe rollback suggestion.
 * commits: newest first, as returned by git log.
 * opts.rootIncluded: true if the oldest commit has no parent.
 */
export function rollbackFor(commits, opts = {}) {
  if (!commits.length) return { command: null, commands: [], note: 'Nothing to roll back.' };
  const newest = commits[0];
  const oldest = commits[commits.length - 1];
  if (commits.length === 1) {
    const merge = newest.parents && newest.parents.length > 1;
    return {
      command: merge ? `git revert -m 1 ${newest.shortSha}` : `git revert ${newest.shortSha}`,
      commands: [merge ? `git revert -m 1 ${newest.shortSha}` : `git revert ${newest.shortSha}`],
      note: 'Creates a new commit that undoes this change. It does not delete history, so it is safe on shared branches.' +
        (merge ? ' This is a merge commit; -m 1 keeps the main line.' : ''),
    };
  }
  if (opts.rootIncluded) {
    const commands = commits.map((c) => (c.parents && c.parents.length > 1 ? `git revert -m 1 ${c.shortSha}` : `git revert ${c.shortSha}`));
    return {
      command: commands.join(' && '),
      commands,
      note: 'This range includes the very first commit, which has no parent, so undo each commit one at a time, newest first. Each revert adds a new commit and keeps history.',
    };
  }
  const merge = commits.some((c) => c.parents && c.parents.length > 1);
  const command = `git revert ${oldest.shortSha}^..${newest.shortSha}`;
  return {
    command,
    commands: [command],
    note: `Creates new commits that undo these ${commits.length} commits, newest first. It does not delete history, so it is safe on shared branches.` +
      (merge ? ' The range includes a merge commit; you may need to add -m 1.' : ''),
  };
}

function parsePositiveInt(v) {
  if (!/^\d+$/.test(String(v))) return null;
  const n = Number(v);
  return n >= 1 ? n : null;
}

/** Validate a range string "base..head" and return [base, head] or an error message. */
export function parseRange(range) {
  if (typeof range !== 'string' || range.includes('...')) {
    return { error: 'Use --range <base>..<head> (two dots), for example --range main..HEAD.' };
  }
  const idx = range.indexOf('..');
  if (idx === -1) return { error: 'Use --range <base>..<head>, for example --range main..HEAD.' };
  const base = range.slice(0, idx) || 'HEAD';
  const head = range.slice(idx + 2) || 'HEAD';
  const ok = (r) => !r.startsWith('-') && !/[\s~^:?*\[\\]/.test(r.replace(/[~^]\d*$|~\d+|\^\d*/g, ''));
  if (!ok(base) || !ok(head)) return { error: `Invalid range: ${range}` };
  return { base, head };
}

/**
 * Build the full report data for "changes". Pure data; formatting happens separately.
 * options: { commits?: number, range?: string }
 */
export function buildChangesReport(options = {}, cwd = process.cwd()) {
  const root = repoRoot(cwd);
  if (!root) throw new GitError('Not inside a git repository. Run shipcheck from a project folder that uses git.');

  let commits;
  let selection;
  if (options.range !== undefined) {
    const parsed = parseRange(options.range);
    if (parsed.error) throw new GitError(parsed.error);
    if (!resolveRef(parsed.base, root)) throw new GitError(`Unknown git ref: ${parsed.base}`);
    if (!resolveRef(parsed.head, root)) throw new GitError(`Unknown git ref: ${parsed.head}`);
    commits = rangeCommits(parsed.base, parsed.head, root);
    selection = { mode: 'range', range: `${parsed.base}..${parsed.head}` };
  } else {
    const count = options.commits ?? 5;
    if (!hasCommits(root)) {
      commits = [];
    } else {
      commits = recentCommits(count, root);
    }
    selection = { mode: 'commits', count };
  }

  const detailed = commits.map((c) => {
    const files = commitFiles(c.sha, root).map((f) => {
      const withArea = { ...f, area: classifyFile(f.path) };
      if (baseName(f.path).toLowerCase() === 'package.json') {
        withArea.patch = commitFilePatch(c.sha, f.path, root, f.oldPath);
      }
      return withArea;
    });
    const risks = detectRisks(files);
    const clean = files.map(({ patch, ...rest }) => rest);
    return {
      sha: c.sha,
      shortSha: c.shortSha,
      subject: c.subject,
      author: c.author,
      date: c.date,
      isMerge: c.parents.length > 1,
      files: clean,
      areas: groupByArea(clean).map(({ area, count }) => ({ area, count })),
      risks,
      bullets: summarizeFiles(clean),
      rollback: rollbackFor([c]),
    };
  });

  // Overall: union of files, with combined line counts; a file touched in several commits counts once.
  const union = new Map();
  for (const c of detailed) {
    for (const f of c.files) {
      const prev = union.get(f.path);
      if (prev) {
        prev.additions += f.additions;
        prev.deletions += f.deletions;
        prev.touches += 1;
      } else {
        union.set(f.path, { ...f, touches: 1 });
      }
    }
  }
  const allFiles = [...union.values()];
  const riskMap = new Map();
  for (const c of detailed) {
    for (const r of c.risks) {
      const key = r.path + '|' + r.rule;
      if (!riskMap.has(key)) riskMap.set(key, { ...r, commits: [c.shortSha] });
      else riskMap.get(key).commits.push(c.shortSha);
    }
  }
  const overallRisks = sortRisks([...riskMap.values()]);
  const rootIncluded = commits.length > 0 && !hasParent(commits[commits.length - 1].sha, root);

  const areas = groupByArea(allFiles).map(({ area, count }) => ({ area, count }));
  const bullets = commits.length
    ? [`${plural(commits.length, 'commit')} touched ${plural(allFiles.length, 'file')}${areas.length ? ' across ' + areas.map((a) => `${a.area} (${a.count})`).join(', ') : ''}.`]
    : ['No commits found for this selection.'];

  return {
    command: 'changes',
    repo: root,
    selection,
    summary: {
      commitCount: commits.length,
      fileCount: allFiles.length,
      areas,
      risks: overallRisks,
      bullets,
      rollback: rollbackFor(commits, { rootIncluded }),
    },
    commits: detailed,
  };
}

function renderCommitText(c, lines) {
  lines.push(`● ${c.shortSha}  ${c.subject}`);
  lines.push(`  ${c.author} · ${c.date.slice(0, 10)}`);
  for (const b of c.bullets) lines.push(`  - ${b}`);
  if (c.risks.length) {
    lines.push('  Risks:');
    for (const r of c.risks) lines.push(`    [${severityLabel(r.severity)}] ${r.path} — ${r.reason}`);
  } else {
    lines.push('  Risks: none flagged');
  }
  lines.push(`  Roll back: ${c.rollback.command}`);
  lines.push('');
}

export function formatText(report) {
  const lines = [];
  const sel = report.selection.mode === 'range'
    ? `range ${report.selection.range}`
    : `last ${plural(report.selection.count, 'commit')}`;
  lines.push(`ShipCheck changes — ${sel}`);
  lines.push('');
  if (!report.commits.length) {
    lines.push('No commits found for this selection.');
    return lines.join('\n') + '\n';
  }
  for (const c of report.commits) renderCommitText(c, lines);

  const s = report.summary;
  lines.push('Summary');
  for (const b of s.bullets) lines.push(`  - ${b}`);
  if (s.risks.length) {
    lines.push(`  Risky touches (${s.risks.length}):`);
    for (const r of s.risks) lines.push(`    [${severityLabel(r.severity)}] ${r.path} — ${r.reason}`);
  } else {
    lines.push('  Risky touches: none flagged');
  }
  if (report.commits.length > 1 || report.selection.mode === 'range') {
    lines.push(`  Roll back all of these: ${s.rollback.command}`);
  } else {
    lines.push(`  Roll back: ${s.rollback.command}`);
  }
  lines.push(`  Note: ${s.rollback.note}`);
  return lines.join('\n') + '\n';
}

function mdBullets(files, bullets, lines) {
  for (const b of bullets) {
    // Replace raw path lists with code-formatted ones for readability.
    let out = b;
    for (const f of files) {
      const label = fileLabel(f);
      if (out.includes(label) && !out.includes('`' + label)) out = out.split(label).join(mdCode(label));
    }
    lines.push(`- ${out}`);
  }
}

export function formatMarkdown(report) {
  const lines = [];
  const sel = report.selection.mode === 'range'
    ? `range \`${report.selection.range}\``
    : `last ${plural(report.selection.count, 'commit')}`;
  lines.push(`## ShipCheck: what changed (${sel})`, '');
  if (!report.commits.length) {
    lines.push('No commits found for this selection.');
    return lines.join('\n') + '\n';
  }
  const s = report.summary;
  lines.push('### Summary', '');
  for (const b of s.bullets) lines.push(`- ${b}`);
  lines.push('');
  if (s.risks.length) {
    lines.push(`### Risky touches (${s.risks.length})`, '');
    lines.push('| Severity | File | Why it matters |', '| --- | --- | --- |');
    for (const r of s.risks) lines.push(`| ${severityEmoji(r.severity)} ${r.severity} | ${mdCode(r.path)} | ${r.reason} |`);
  } else {
    lines.push('### Risky touches', '', 'None flagged.');
  }
  lines.push('');
  lines.push('### Rollback', '');
  lines.push('```bash', s.rollback.command, '```', '', `${s.rollback.note}`, '');
  lines.push('### Commits', '');
  for (const c of report.commits) {
    lines.push(`#### \`${c.shortSha}\` ${c.subject.replace(/</g, '&lt;')}`, '');
    mdBullets(c.files, c.bullets, lines);
    if (c.risks.length) {
      lines.push('', 'Risks:', '');
      for (const r of c.risks) lines.push(`- ${severityEmoji(r.severity)} **${r.severity}** ${mdCode(r.path)} — ${r.reason}`);
    }
    lines.push('', `Roll back: ${mdCode(c.rollback.command)}`, '');
  }
  void mdPathList;
  return lines.join('\n').replace(/\n{3,}/g, '\n\n') + '\n';
}

/** CLI handler for "changes". Returns exit code. */
export function runChanges({ flags, cwd, out, err }) {
  const allowed = new Set(['commits', 'range', 'json', 'markdown', 'cwd']);
  const unknown = Object.keys(flags).filter((k) => !allowed.has(k) && k !== 'help' && k !== 'version');
  if (unknown.length) {
    err(`Unknown option for changes: --${unknown.join(', --')}\n`);
    return 2;
  }
  if (flags.json && flags.markdown) {
    err('Use either --json or --markdown, not both.\n');
    return 2;
  }
  const options = {};
  if (flags.commits !== undefined && flags.range !== undefined) {
    err('Use either --commits or --range, not both.\n');
    return 2;
  }
  if (flags.commits !== undefined) {
    const n = parsePositiveInt(flags.commits);
    if (n === null) {
      err('--commits needs a whole number of 1 or more.\n');
      return 2;
    }
    options.commits = n;
  }
  if (flags.range !== undefined) options.range = flags.range;

  try {
    const report = buildChangesReport(options, cwd);
    if (flags.json) out(toJson(report));
    else if (flags.markdown) out(formatMarkdown(report));
    else out(formatText(report));
    return 0;
  } catch (e) {
    if (e instanceof GitError) {
      err(`shipcheck changes: ${e.message}\n`);
      return 1;
    }
    throw e;
  }
}
