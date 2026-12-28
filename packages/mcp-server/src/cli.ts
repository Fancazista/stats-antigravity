export interface CliOptions {
  dataDir?: string;
  antigravityDir?: string;
  uiHtml?: string;
}

const CLI_FLAG_MAP = {
  '--data-dir': 'dataDir',
  '--antigravity-dir': 'antigravityDir',
  '--ui-html': 'uiHtml',
} as const satisfies Record<string, keyof CliOptions>;

type CliFlag = keyof typeof CLI_FLAG_MAP;

function isCliFlag(flag: string): flag is CliFlag {
  return Object.hasOwn(CLI_FLAG_MAP, flag);
}

export function parseCliOptions(argv: string[]): CliOptions {
  const opts: CliOptions = {};

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === undefined) continue;

    const eqIndex = arg.indexOf('=');
    const flag = eqIndex === -1 ? arg : arg.slice(0, eqIndex);
    if (!isCliFlag(flag)) continue;

    let value: string | undefined;
    if (eqIndex !== -1) {
      value = arg.slice(eqIndex + 1);
    } else {
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        value = next;
        i += 1;
      }
    }

    if (value === undefined || value.length === 0) continue;
    opts[CLI_FLAG_MAP[flag]] = value;
  }

  return opts;
}
