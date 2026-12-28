import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export function resolveAntigravityDir(override?: string): string {
  const fromOverride = override?.trim();
  if (fromOverride) return fromOverride;
  const fromEnv = process.env.ANTIGRAVITY_HOME?.trim();
  if (fromEnv) return fromEnv;
  return join(homedir(), '.gemini', 'antigravity');
}

export function resolveAntigravityCliDir(override?: string, antigravityDir?: string): string {
  const fromOverride = override?.trim();
  if (fromOverride) return fromOverride;
  const fromEnv = process.env.ANTIGRAVITY_CLI_HOME?.trim();
  if (fromEnv) return fromEnv;
  const base = antigravityDir ? dirname(antigravityDir) : join(homedir(), '.gemini');
  return join(base, 'antigravity-cli');
}

export function resolveConfigDir(override?: string, antigravityDir?: string): string {
  const fromOverride = override?.trim();
  if (fromOverride) return fromOverride;
  const fromEnv = process.env.ANTIGRAVITY_CONFIG_DIR?.trim();
  if (fromEnv) return fromEnv;
  const base = antigravityDir ? dirname(antigravityDir) : join(homedir(), '.gemini');
  return join(base, 'config');
}

export function resolveDataDir(override?: string): string {
  const fromOverride = override?.trim();
  if (fromOverride) return fromOverride;
  const fromEnv = process.env.STATS_ANTIGRAVITY_DATA_DIR?.trim();
  if (fromEnv) return fromEnv;
  return join(homedir(), '.gemini', 'antigravity', 'plugin_data', 'stats-antigravity');
}

export function brainDir(antigravityDir: string): string {
  return join(antigravityDir, 'brain');
}

export function sessionBrainDirFromTranscriptPath(transcriptPath: string): string {
  // brain/<id>/.system_generated/logs/transcript.jsonl -> brain/<id>
  return dirname(dirname(dirname(transcriptPath)));
}

export function annotationsDir(antigravityDir: string): string {
  return join(antigravityDir, 'annotations');
}

export function chapterTitlesDir(antigravityDir: string): string {
  return join(antigravityDir, 'chapter_titles');
}

export function daemonDir(antigravityDir: string): string {
  return join(antigravityDir, 'daemon');
}

export function crashesDir(antigravityDir: string): string {
  return join(antigravityDir, 'crashes');
}

export function projectsDir(configDir: string): string {
  return join(configDir, 'projects');
}

export function summariesDbPath(antigravityDir: string): string {
  return join(antigravityDir, 'conversation_summaries.db');
}

export function indexDbPath(dataDir: string): string {
  return join(dataDir, 'index.db');
}

export function overridesPath(dataDir: string): string {
  return join(dataDir, 'pricing-overrides.json');
}
