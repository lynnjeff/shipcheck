# ShipCheck

Plain-English commit risk map, vibe-coder pre-flight check, and AI agent PR scorecard. Free, open source, zero dependencies.

Built for people building with AI coding tools who want to know **what actually changed**, **what is risky**, and **how to undo it** — without reading raw diffs.

## Status

| Command | What it does | Status |
| --- | --- | --- |
| `shipcheck changes` | Plain-English map of recent commits, risky touches, and rollback steps | ✅ Available |
| `shipcheck check` | Pre-flight check for common launch problems (exposed keys, missing RLS, etc.) | 🚧 Coming soon |
| `shipcheck compare` | Side-by-side scorecard for branches made by different AI tools | 🚧 Coming soon |

A drop-in GitHub Action and a mobile-friendly HTML report are planned too.

## Requirements

- Node.js 18 or newer
- A git repository

## Usage

```bash
# from a clone of this repo (not yet published to npm)
node bin/shipcheck.js changes

# or link it once
npm link
shipcheck changes
```

```bash
shipcheck changes                    # last 5 commits
shipcheck changes --commits 10       # last 10 commits
shipcheck changes --range main..HEAD # commits in a range
shipcheck changes --markdown         # Markdown, good for PR comments
shipcheck changes --json             # structured JSON
```

For each commit, `changes` shows:
- which files changed, grouped into plain-English areas (UI / Pages, API / Routes, Database / Migrations, Auth & Security, Billing & Payments, Config & Env, Styles, Tests, Docs, Scripts / CI)
- risky touches with a severity (high, medium, low) and a plain-English reason
- a safe rollback command such as `git revert abc1234`, which adds a new commit instead of rewriting history

## Development

```bash
npm test          # run tests
npm run context   # refresh the auto-snapshot in CONTEXT.md
```

AI coding tools working on this repo: read [`AGENTS.md`](AGENTS.md) and [`CONTEXT.md`](CONTEXT.md) first.

## License

MIT
