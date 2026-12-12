# CONTEXT — ShipCheck

ShipCheck is a free, zero-dependency CLI (and later a GitHub Action) for people building with AI coding tools. Three commands: `changes` (plain-English commit & risk map), `check` (pre-flight check before launch), `compare` (scorecard for branches from different AI tools).

## Handoff

**Last done by: Grok Bot (Step 1).**
- Scaffolded the repo: CLI entry `bin/shipcheck.js`, dispatcher `src/cli.js`, shared `src/lib/git.js` and `src/lib/format.js`.
- Built `changes` in full (`src/commands/changes.js`): last N commits or `--range base..head`, `--json`, `--markdown`; groups files into plain-English areas, flags risky touches (high/medium/low), plain-English bullets, and safe `git revert` rollback commands. Tests in `test/changes.test.js`.
- Added stubs for `check`, `compare`, and `src/report/html.js`.

**Next: Step 2 — Codex.** Replace the stub in `src/commands/check.js` and add `test/check.test.js`.
`shipcheck check` should scan the working tree (no network, no deps) and report ~15 high-signal pre-flight checks in plain English, with `--json` and `--markdown` like `changes`. Suggested checks:
1. Exposed API keys/secrets in source (AWS, Stripe live/secret keys, GitHub tokens, OpenAI/Anthropic keys, Google API keys, private key blocks, JWTs).
2. `.env` (or `.env.local` etc.) committed to git.
3. Supabase SQL migrations that create tables without `ENABLE ROW LEVEL SECURITY`, or with no policies.
4. Open debug/test endpoints or routes (e.g. `/api/debug`, `/test`, `/_debug`, admin routes without auth hints).
5. HTML pages missing `<meta name="viewport">`, `<title>`, or description/OG meta tags.
6. `console.log` (or similar) printing secrets, tokens, passwords, or env vars.
7. Wildcard CORS (`Access-Control-Allow-Origin: *` or `cors()` with no origin) especially with credentials.
8. Missing or unpinned lockfile (`package.json` present but no lockfile).
9. Hardcoded `localhost` URLs in production code.
10. Source maps or `.env` served from `public/`.
11. `.gitignore` missing `.env` / `node_modules`.
12. Default/placeholder secrets (`changeme`, `your-secret-here`, `password123`).
13. `eval(` or `new Function(` on user input.
14. Missing error handling on API routes that return stack traces.
15. Forms posting to plain `http://` URLs.
Each finding: severity, file, line if known, plain-English explanation, plain-English fix. Exit code 0 always unless `--strict` is added (optional). Use `src/lib/git.js`/`src/lib/format.js` helpers; don't edit `changes.js`.

**After that: Step 3 — Grok Build.** Build `src/commands/compare.js` (+ `test/compare.test.js`), `src/report/html.js`, and `.github/workflows/shipcheck.yml`.
- `compare <base> <head>` or two branches: side-by-side scorecard (files/lines changed, tests added or changed, risky touches via `detectRisks` from `changes.js`, check findings on each side if `check` is ready). `--json`/`--markdown`.
- `src/report/html.js`: one mobile-friendly, self-contained static HTML report combining results (keep the `renderHtmlReport(data)` export name).
- Workflow: run ShipCheck on push/PR, write the Markdown summary to the job summary, upload the HTML report as an artifact. Needs `fetch-depth: 0`.
- Optional: add `--html` flags in the commands only if needed; otherwise keep HTML in `html.js`.

## Ownership Map

| Tool | Files / folders | Responsibility |
| --- | --- | --- |
| Grok Bot (Step 1) | `bin/`, `src/cli.js`, `src/lib/`, `src/commands/changes.js`, `test/changes.test.js`, `scripts/`, `package.json`, docs (`README.md`, `AGENTS.md`, `CLAUDE.md`, `CONTEXT.md`) | Scaffold, shared helpers, `changes` |
| Codex (Step 2) | `src/commands/check.js`, `test/check.test.js` | Pre-flight `check` |
| Grok Build (Step 3) | `src/commands/compare.js`, `test/compare.test.js`, `src/report/html.js`, `.github/workflows/shipcheck.yml` | `compare`, HTML report, GitHub Action |

Shared files (`src/cli.js`, `src/lib/*`): if your slice needs a new helper there, add a new exported function rather than changing existing ones, and mention it in the handoff.

## Architecture & Conventions

- Node.js 18+, ESM (`"type": "module"`). **Zero runtime dependencies.** Tests use `node:test` + `node:assert/strict` (`npm test`).
- `bin/shipcheck.js` calls `main(argv)` in `src/cli.js`, which parses args and dispatches to `runChanges`, `runCheck`, `runCompare`. Each handler gets `{ flags, cwd, out, err }` and returns an exit code.
- Flags arrive as `flags.json`, `flags.markdown`, `flags.commits`, `flags.range`, `flags.cwd` (strings for value flags).
- Git access goes through `src/lib/git.js` (uses `execFileSync` with argument arrays, never a shell): `repoRoot`, `recentCommits`, `rangeCommits`, `commitFiles`, `diffBetween`, `commitFilePatch`, `hasParent`, `resolveRef`.
- Output helpers in `src/lib/format.js`: `toJson`, `mdCode`, `plural`, `sortRisks`, `severityLabel`, `severityEmoji`.
- Exported from `src/commands/changes.js` for reuse: `classifyFile`, `detectRisks`, `groupByArea`, `buildChangesReport`.
- Tests create throwaway git repos in `os.tmpdir()` (see `test/changes.test.js`).
- Run commands: `node bin/shipcheck.js changes`, `npm test`, `npm run context`.

## Auto-Snapshot

<!-- snapshot:start -->
_Auto-generated by `npm run context`. Do not edit by hand._

**Branch:** main

**Top-level tree:**
- bin/ (1): shipcheck.js
- scripts/ (1): refresh-context.js
- src/ (4): cli.js, commands, lib, report
- test/ (1): changes.test.js
- .gitignore
- AGENTS.md
- CLAUDE.md
- CONTEXT.md
- LICENSE
- package.json
- README.md

**Last 5 commits:**
- 6a5d62d 2026-12-12 Add ShipCheck step 1: changes command, stubs, context handoff files
- 0827af1 2026-12-12 Scaffold ShipCheck step 1
<!-- snapshot:end -->
