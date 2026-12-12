# Instructions for AI coding tools

This repo is built by several AI coding tools (Grok Bot, Codex, Grok Build, and possibly Claude Code or Cursor) taking turns.

1. **Read `CONTEXT.md` first** instead of scanning the whole repo. It has the current handoff, the ownership map, and conventions.
2. **Only edit files in your assigned slice** (see the Ownership Map in `CONTEXT.md`). If you need a change outside your slice, note it in the handoff instead of making it.
3. **Keep zero runtime dependencies.** Use only Node.js built-ins (Node 18+). Run `npm test` before you finish and make sure it passes.
4. **Update the `## Handoff` block** at the top of `CONTEXT.md` when you finish: what you did, what the next tool should do. Keep `CONTEXT.md` under 150 lines.
5. Run `npm run context` to refresh the auto-snapshot at the bottom of `CONTEXT.md`. It does not touch the handoff.
