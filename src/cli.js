import { readFileSync } from 'node:fs';
import { runChanges } from './commands/changes.js';
import { runCheck } from './commands/check.js';
import { runCompare } from './commands/compare.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

export const VERSION = pkg.version;

export const HELP = `shipcheck v${VERSION} — plain-English checks for AI-built projects

Usage:
  shipcheck <command> [options]

Commands:
  changes    Plain-English map of recent commits, risky touches, and rollback steps
  check      Pre-flight check before launch (coming in Step 2)
  compare    Side-by-side scorecard for branches from different AI tools (coming in Step 3)

Options for "changes":
  --commits <N>        Look at the last N commits (default: 5)
  --range <base..head> Look at commits in a git range instead
  --json               Output structured JSON
  --markdown           Output Markdown (good for PR comments)
  --cwd <dir>          Run as if started in <dir>

Global options:
  -h, --help           Show this help
  -v, --version        Show the version

Examples:
  shipcheck changes
  shipcheck changes --commits 10
  shipcheck changes --range main..HEAD --markdown
`;

/** Commands that are part of the "changes" slice's own options. */
const CHANGES_VALUE_FLAGS = new Set(['--commits', '--range', '--cwd']);

/**
 * Parse argv into { command, flags, positionals, errors }.
 */
export function parseArgs(argv) {
  const flags = {};
  const positionals = [];
  const errors = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') { flags.help = true; continue; }
    if (arg === '-v' || arg === '--version') { flags.version = true; continue; }
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      const name = eq === -1 ? arg : arg.slice(0, eq);
      if (CHANGES_VALUE_FLAGS.has(name)) {
        let value = eq === -1 ? undefined : arg.slice(eq + 1);
        if (value === undefined) {
          value = argv[i + 1];
          i++;
        }
        if (value === undefined || value.startsWith('-')) {
          errors.push(`${name} needs a value.`);
          continue;
        }
        flags[name.slice(2)] = value;
        continue;
      }
      if (eq !== -1) { errors.push(`Unknown option: ${name}`); continue; }
      flags[name.slice(2)] = true;
      continue;
    }
    positionals.push(arg);
  }
  const [command, ...rest] = positionals;
  return { command, flags, positionals: rest, errors };
}

/**
 * Run the CLI. Returns the exit code. Writes to the given streams (defaults to process).
 */
export async function main(argv, io = {}) {
  const out = io.stdout ?? ((s) => process.stdout.write(s));
  const err = io.stderr ?? ((s) => process.stderr.write(s));
  const parsed = parseArgs(argv);
  const { command, flags } = parsed;

  if (flags.version && !command) { out(VERSION + '\n'); return 0; }
  if (!command || flags.help) { out(HELP); return 0; }

  if (parsed.errors.length) {
    err(parsed.errors.join('\n') + '\n');
    return 2;
  }

  const cwd = flags.cwd ? flags.cwd : (io.cwd ?? process.cwd());

  switch (command) {
    case 'changes':
      return runChanges({ flags, cwd, out, err });
    case 'check':
      return runCheck({ flags, cwd, out, err });
    case 'compare':
      return runCompare({ flags, cwd, out, err });
    case 'help':
      out(HELP);
      return 0;
    case 'version':
      out(VERSION + '\n');
      return 0;
    default:
      err(`Unknown command: ${command}\n\n`);
      err(HELP);
      return 2;
  }
}
