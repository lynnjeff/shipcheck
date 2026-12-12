import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  classifyFile,
  detectRisks,
  patchChangesDependencies,
  summarizeFiles,
  rollbackFor,
  buildChangesReport,
  parseRange,
  groupByArea,
} from '../src/commands/changes.js';
import { parseArgs } from '../src/cli.js';

const here = dirname(fileURLToPath(import.meta.url));
const BIN = join(here, '..', 'bin', 'shipcheck.js');

const tempDirs = [];
function makeRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'shipcheck-test-'));
  tempDirs.push(dir);
  g(dir, ['init', '-q', '-b', 'main']);
  g(dir, ['config', 'user.name', 'Test']);
  g(dir, ['config', 'user.email', 'test@example.com']);
  g(dir, ['config', 'commit.gpgsign', 'false']);
  return dir;
}
function g(dir, args) {
  return execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}
function write(dir, path, contents) {
  const full = join(dir, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, contents);
}
function commit(dir, message, files, deletes = []) {
  for (const [p, c] of Object.entries(files)) write(dir, p, c);
  for (const p of deletes) g(dir, ['rm', '-q', p]);
  g(dir, ['add', '-A']);
  g(dir, ['commit', '-q', '-m', message]);
  return g(dir, ['rev-parse', '--short', 'HEAD']).trim();
}
function cli(dir, args) {
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd: dir, encoding: 'utf8' });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

after(() => {
  for (const d of tempDirs) rmSync(d, { recursive: true, force: true });
});

describe('classifyFile', () => {
  const cases = [
    ['src/components/Button.tsx', 'UI / Pages'],
    ['app/dashboard/page.tsx', 'UI / Pages'],
    ['index.html', 'UI / Pages'],
    ['pages/about.vue', 'UI / Pages'],
    ['src/api/users.js', 'API / Routes'],
    ['app/api/hello/route.ts', 'API / Routes'],
    ['server/controllers/orders.js', 'API / Routes'],
    ['prisma/schema.prisma', 'Database / Migrations'],
    ['supabase/migrations/001_init.sql', 'Database / Migrations'],
    ['db/schema.sql', 'Database / Migrations'],
    ['src/lib/auth.ts', 'Auth & Security'],
    ['src/pages/login.jsx', 'Auth & Security'],
    ['middleware.ts', 'Auth & Security'],
    ['src/lib/stripe.js', 'Billing & Payments'],
    ['app/checkout/page.tsx', 'Billing & Payments'],
    ['.env', 'Config & Env'],
    ['.env.local', 'Config & Env'],
    ['package.json', 'Config & Env'],
    ['tsconfig.json', 'Config & Env'],
    ['next.config.mjs', 'Config & Env'],
    ['vercel.json', 'Config & Env'],
    ['src/styles/main.css', 'Styles'],
    ['tailwind.config.js', 'Styles'],
    ['test/changes.test.js', 'Tests'],
    ['src/auth.test.ts', 'Tests'],
    ['__tests__/app.spec.tsx', 'Tests'],
    ['README.md', 'Docs'],
    ['docs/guide.md', 'Docs'],
    ['LICENSE', 'Docs'],
    ['.github/workflows/ci.yml', 'Scripts / CI'],
    ['scripts/build.sh', 'Scripts / CI'],
    ['.gitignore', 'Scripts / CI'],
    ['src/lib/math.js', 'Other'],
    ['src/lib/author.js', 'Other'],
  ];
  for (const [path, area] of cases) {
    test(path + ' -> ' + area, () => {
      assert.equal(classifyFile(path), area);
    });
  }
  test('windows separators are normalized', () => {
    assert.equal(classifyFile('src\\components\\Nav.tsx'), 'UI / Pages');
  });
});

describe('detectRisks', () => {
  const find = (risks, path) => risks.find((r) => r.path === path);

  test('flags auth files as high', () => {
    const r = find(detectRisks([{ path: 'src/lib/auth.ts', status: 'M' }]), 'src/lib/auth.ts');
    assert.equal(r.severity, 'high');
    assert.equal(r.rule, 'auth');
  });
  test('does not treat "author" as auth', () => {
    assert.equal(detectRisks([{ path: 'src/author.js', status: 'M' }]).length, 0);
  });
  test('flags session and login files as high', () => {
    const risks = detectRisks([{ path: 'lib/session.js', status: 'M' }, { path: 'pages/login.tsx', status: 'A' }]);
    assert.equal(risks.length, 2);
    assert.ok(risks.every((r) => r.severity === 'high'));
  });
  test('flags database migrations and SQL as high', () => {
    const risks = detectRisks([
      { path: 'supabase/migrations/002.sql', status: 'A' },
      { path: 'prisma/schema.prisma', status: 'M' },
    ]);
    assert.equal(risks.length, 2);
    assert.ok(risks.every((r) => r.severity === 'high' && r.rule === 'database'));
  });
  test('flags .env files as high but example as low', () => {
    const risks = detectRisks([{ path: '.env', status: 'A' }, { path: '.env.example', status: 'M' }]);
    assert.equal(find(risks, '.env').severity, 'high');
    assert.equal(find(risks, '.env.example').severity, 'low');
  });
  test('flags key files as high', () => {
    assert.equal(detectRisks([{ path: 'certs/server.pem', status: 'A' }])[0].severity, 'high');
  });
  test('flags billing files as high', () => {
    const risks = detectRisks([{ path: 'src/billing/stripe.ts', status: 'M' }, { path: 'api/checkout.js', status: 'M' }]);
    assert.equal(risks.length, 2);
    assert.ok(risks.every((r) => r.severity === 'high' && r.rule === 'billing'));
  });
  test('flags workflows as medium', () => {
    const r = detectRisks([{ path: '.github/workflows/deploy.yml', status: 'M' }])[0];
    assert.equal(r.severity, 'medium');
    assert.equal(r.rule, 'ci');
  });
  test('flags middleware as medium', () => {
    const r = detectRisks([{ path: 'src/middleware.js', status: 'M' }]);
    assert.ok(r.length >= 1);
    assert.ok(['medium', 'high'].includes(r[0].severity));
  });
  test('package.json dependency change is medium, other change is low', () => {
    const depPatch = [
      'diff --git a/package.json b/package.json',
      '--- a/package.json',
      '+++ b/package.json',
      '@@ -4,2 +4,3 @@',
      '   "dependencies": {',
      '+    "left-pad": "^1.3.0",',
    ].join('\n');
    assert.equal(patchChangesDependencies(depPatch), true);
    const scriptPatch = [
      '--- a/package.json',
      '+++ b/package.json',
      '@@ -3 +3 @@',
      '-  "version": "0.1.0",',
      '+  "version": "0.1.1",',
    ].join('\n');
    assert.equal(patchChangesDependencies(scriptPatch), false);

    const med = detectRisks([{ path: 'package.json', status: 'M', patch: depPatch }])[0];
    assert.equal(med.severity, 'medium');
    const low = detectRisks([{ path: 'package.json', status: 'M', patch: scriptPatch }])[0];
    assert.equal(low.severity, 'low');
  });
  test('lockfile change is low', () => {
    assert.equal(detectRisks([{ path: 'package-lock.json', status: 'M' }])[0].severity, 'low');
  });
  test('tests touching auth are not flagged as high', () => {
    const risks = detectRisks([{ path: 'test/auth.test.js', status: 'M' }]);
    assert.ok(risks.every((r) => r.severity !== 'high'));
  });
  test('plain UI change has no risk', () => {
    assert.equal(detectRisks([{ path: 'src/components/Card.tsx', status: 'M' }]).length, 0);
  });
  test('deleted source file is low risk', () => {
    const r = detectRisks([{ path: 'src/lib/util.js', status: 'D' }])[0];
    assert.equal(r.severity, 'low');
    assert.equal(r.rule, 'deleted');
  });
  test('risks are sorted high before low', () => {
    const risks = detectRisks([
      { path: 'package-lock.json', status: 'M' },
      { path: '.env', status: 'M' },
      { path: '.github/workflows/ci.yml', status: 'M' },
    ]);
    assert.deepEqual(risks.map((r) => r.severity), ['high', 'medium', 'low']);
  });
});

describe('summaries and rollback', () => {
  test('summarizeFiles describes added, changed, deleted files by area', () => {
    const bullets = summarizeFiles([
      { path: 'src/components/A.tsx', status: 'A', additions: 10, deletions: 0 },
      { path: 'src/api/b.js', status: 'M', additions: 2, deletions: 1 },
      { path: 'old.txt', status: 'D', additions: 0, deletions: 4 },
    ]);
    const text = bullets.join('\n');
    assert.match(text, /Added 1 file in UI \/ Pages \(1\): src\/components\/A\.tsx\./);
    assert.match(text, /Changed 1 file in API \/ Routes \(1\): src\/api\/b\.js\./);
    assert.match(text, /Deleted 1 file in Docs \(1\): old\.txt\./);
    assert.match(text, /Lines: \+12 \/ -5\./);
  });
  test('summarizeFiles handles no files', () => {
    assert.deepEqual(summarizeFiles([]), ['No files changed.']);
  });
  test('summarizeFiles caps long lists', () => {
    const files = Array.from({ length: 7 }, (_, i) => ({ path: 'src/components/c' + i + '.tsx', status: 'A' }));
    assert.match(summarizeFiles(files)[0], /and 3 more/);
  });
  test('groupByArea follows the area order', () => {
    const groups = groupByArea([{ path: 'README.md' }, { path: 'src/components/X.tsx' }]);
    assert.deepEqual(groups.map((x) => x.area), ['UI / Pages', 'Docs']);
  });
  test('single commit rollback uses git revert <sha>', () => {
    const r = rollbackFor([{ shortSha: 'abc1234', parents: ['x'] }]);
    assert.equal(r.command, 'git revert abc1234');
  });
  test('merge commit rollback adds -m 1', () => {
    const r = rollbackFor([{ shortSha: 'abc1234', parents: ['x', 'y'] }]);
    assert.equal(r.command, 'git revert -m 1 abc1234');
  });
  test('range rollback uses oldest^..newest', () => {
    const r = rollbackFor([
      { shortSha: 'ccc3333', parents: ['b'] },
      { shortSha: 'bbb2222', parents: ['a'] },
      { shortSha: 'aaa1111', parents: ['z'] },
    ]);
    assert.equal(r.command, 'git revert aaa1111^..ccc3333');
  });
  test('range including root commit reverts one by one', () => {
    const r = rollbackFor(
      [
        { shortSha: 'bbb2222', parents: ['a'] },
        { shortSha: 'aaa1111', parents: [] },
      ],
      { rootIncluded: true },
    );
    assert.equal(r.command, 'git revert bbb2222 && git revert aaa1111');
  });
  test('parseRange validates input', () => {
    assert.deepEqual(parseRange('main..HEAD'), { base: 'main', head: 'HEAD' });
    assert.deepEqual(parseRange('HEAD~2..'), { base: 'HEAD~2', head: 'HEAD' });
    assert.ok(parseRange('main').error);
    assert.ok(parseRange('a...b').error);
    assert.ok(parseRange('--evil..HEAD').error);
  });
});

describe('parseArgs', () => {
  test('parses value flags in both forms', () => {
    const a = parseArgs(['changes', '--commits', '3', '--json']);
    assert.equal(a.command, 'changes');
    assert.equal(a.flags.commits, '3');
    assert.equal(a.flags.json, true);
    const b = parseArgs(['changes', '--range=main..HEAD', '--markdown']);
    assert.equal(b.flags.range, 'main..HEAD');
    assert.equal(b.flags.markdown, true);
  });
  test('reports missing value', () => {
    assert.ok(parseArgs(['changes', '--commits']).errors.length > 0);
  });
});

describe('buildChangesReport on a real temp repo', () => {
  let dir;
  let shas;
  before(() => {
    dir = makeRepo();
    shas = {};
    shas.c1 = commit(dir, 'Initial app', {
      'package.json': JSON.stringify({ name: 'demo', version: '0.0.1', scripts: { test: 'node --test' } }, null, 2) + '\n',
      'src/components/Home.tsx': 'export const Home = () => null;\n',
      'README.md': '# demo\n',
    });
    shas.c2 = commit(dir, 'Add login and auth', {
      'src/lib/auth.ts': 'export function login() {}\n',
      'src/components/LoginForm.tsx': 'export const LoginForm = () => null;\n',
    });
    shas.c3 = commit(dir, 'Add users table migration', {
      'supabase/migrations/001_users.sql': 'create table users (id uuid primary key);\n',
      '.env': 'SECRET=abc\n',
    });
    shas.c4 = commit(dir, 'Add stripe checkout and deps', {
      'src/billing/checkout.ts': 'export const checkout = () => {};\n',
      'package.json': JSON.stringify({ name: 'demo', version: '0.0.1', scripts: { test: 'node --test' }, dependencies: { stripe: '^14.0.0' } }, null, 2) + '\n',
      '.github/workflows/ci.yml': 'name: ci\n',
    });
  });

  test('defaults to recent commits, newest first', () => {
    const r = buildChangesReport({}, dir);
    assert.equal(r.summary.commitCount, 4);
    assert.equal(r.commits[0].shortSha, shas.c4);
    assert.equal(r.commits[3].shortSha, shas.c1);
  });

  test('--commits limits the number', () => {
    const r = buildChangesReport({ commits: 2 }, dir);
    assert.equal(r.commits.length, 2);
    assert.deepEqual(r.commits.map((c) => c.shortSha), [shas.c4, shas.c3]);
  });

  test('commit files carry areas and line counts', () => {
    const r = buildChangesReport({ commits: 1 }, dir);
    const c = r.commits[0];
    const checkout = c.files.find((f) => f.path === 'src/billing/checkout.ts');
    assert.equal(checkout.area, 'Billing & Payments');
    assert.equal(checkout.status, 'A');
    assert.equal(checkout.additions, 1);
    assert.ok(!('patch' in c.files.find((f) => f.path === 'package.json')), 'patch text is not leaked into output');
  });

  test('detects risks per commit', () => {
    const r = buildChangesReport({}, dir);
    const byId = Object.fromEntries(r.commits.map((c) => [c.shortSha, c]));
    assert.ok(byId[shas.c2].risks.some((x) => x.rule === 'auth' && x.severity === 'high'));
    assert.ok(byId[shas.c3].risks.some((x) => x.rule === 'database' && x.severity === 'high'));
    assert.ok(byId[shas.c3].risks.some((x) => x.rule === 'env-file' && x.severity === 'high'));
    const c4 = byId[shas.c4].risks;
    assert.ok(c4.some((x) => x.rule === 'billing' && x.severity === 'high'));
    assert.ok(c4.some((x) => x.rule === 'dependencies' && x.severity === 'medium'), JSON.stringify(c4));
    assert.ok(c4.some((x) => x.rule === 'ci' && x.severity === 'medium'));
    // initial package.json has no dependencies -> low
    assert.ok(byId[shas.c1].risks.some((x) => x.path === 'package.json' && x.severity === 'low'));
  });

  test('overall summary aggregates files and risks', () => {
    const r = buildChangesReport({}, dir);
    assert.equal(r.summary.fileCount, 9);
    assert.match(r.summary.bullets[0], /^4 commits touched 9 files across /);
    assert.ok(r.summary.risks.some((x) => x.rule === 'auth'));
    // range includes root commit -> one-by-one rollback
    assert.match(r.summary.rollback.command, /git revert .* && git revert/);
  });

  test('range selection', () => {
    const r = buildChangesReport({ range: shas.c1 + '..HEAD' }, dir);
    assert.equal(r.selection.mode, 'range');
    assert.deepEqual(r.commits.map((c) => c.shortSha), [shas.c4, shas.c3, shas.c2]);
    assert.equal(r.summary.rollback.command, 'git revert ' + shas.c2 + '^..' + shas.c4);
  });

  test('range with one commit rolls back with single revert', () => {
    const r = buildChangesReport({ range: shas.c3 + '..' + shas.c4 }, dir);
    assert.equal(r.commits.length, 1);
    assert.equal(r.summary.rollback.command, 'git revert ' + shas.c4);
  });

  test('unknown range ref throws a clear error', () => {
    assert.throws(() => buildChangesReport({ range: 'nope..HEAD' }, dir), /Unknown git ref: nope/);
  });
});

describe('CLI output', () => {
  let dir;
  let sha;
  before(() => {
    dir = makeRepo();
    commit(dir, 'init', { 'README.md': '# x\n' });
    sha = commit(dir, 'change auth', { 'src/auth.js': 'export {}\n' });
  });

  test('--json prints valid structured JSON', () => {
    const r = cli(dir, ['changes', '--json', '--commits', '1']);
    assert.equal(r.code, 0, r.stderr);
    const data = JSON.parse(r.stdout);
    assert.equal(data.command, 'changes');
    assert.equal(data.commits.length, 1);
    assert.equal(data.commits[0].shortSha, sha);
    assert.equal(data.commits[0].rollback.command, 'git revert ' + sha);
    assert.ok(data.commits[0].risks.some((x) => x.rule === 'auth'));
  });

  test('--markdown prints Markdown headings, table and rollback', () => {
    const r = cli(dir, ['changes', '--markdown']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /^## ShipCheck: what changed/);
    assert.match(r.stdout, /\| Severity \| File \| Why it matters \|/);
    assert.match(r.stdout, /high/);
    assert.match(r.stdout, /git revert /);
    assert.ok(r.stdout.includes('\`\`\`bash'));
  });

  test('text output mentions risks and rollback', () => {
    const r = cli(dir, ['changes']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /ShipCheck changes/);
    assert.match(r.stdout, /\[HIGH\] src\/auth\.js/);
    assert.match(r.stdout, /git revert /);
  });

  test('bad options exit 2', () => {
    assert.equal(cli(dir, ['changes', '--commits', 'zero']).code, 2);
    assert.equal(cli(dir, ['changes', '--json', '--markdown']).code, 2);
    assert.equal(cli(dir, ['changes', '--commits', '2', '--range', 'HEAD~1..HEAD']).code, 2);
    assert.equal(cli(dir, ['changes', '--bogus']).code, 2);
    assert.equal(cli(dir, ['nope']).code, 2);
  });

  test('--help and --version work', () => {
    const h = cli(dir, ['--help']);
    assert.equal(h.code, 0);
    assert.match(h.stdout, /changes/);
    const v = cli(dir, ['--version']);
    assert.equal(v.code, 0);
    assert.match(v.stdout, /^\d+\.\d+\.\d+/);
  });

  test('stubs point to CONTEXT.md', () => {
    const c = cli(dir, ['check']);
    assert.equal(c.code, 0);
    assert.match(c.stdout, /Step 2 \(Codex\)/);
    assert.match(c.stdout, /CONTEXT\.md/);
    const p = cli(dir, ['compare']);
    assert.equal(p.code, 0);
    assert.match(p.stdout, /Step 3 \(Grok Build\)/);
  });

  test('outside a git repo exits 1 with a message', () => {
    const plain = mkdtempSync(join(tmpdir(), 'shipcheck-nogit-'));
    tempDirs.push(plain);
    const r = spawnSync(process.execPath, [BIN, 'changes'], {
      cwd: plain,
      encoding: 'utf8',
      env: { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() },
    });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /git repository/);
  });
});

describe('rollback commands actually work', () => {
  test('range rollback reverts the commits', () => {
    const dir = makeRepo();
    commit(dir, 'base', { 'a.txt': 'a\n' });
    const c2 = commit(dir, 'two', { 'b.txt': 'b\n' });
    commit(dir, 'three', { 'src/auth.js': 'x\n' });
    const report = buildChangesReport({ range: c2 + '^..HEAD' }, dir);
    const cmd = report.summary.rollback.command;
    assert.equal(cmd, 'git revert ' + c2 + '^..' + report.commits[0].shortSha);
    const args = cmd.split(' ').slice(1);
    execFileSync('git', [...args, '--no-edit'], { cwd: dir, stdio: 'ignore' });
    const files = g(dir, ['ls-files']).trim().split('\n');
    assert.deepEqual(files, ['a.txt']);
  });
});
