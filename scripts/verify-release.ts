import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dir, '..');

const JSON_MANIFESTS = [
  'plugin.json',
  'package.json',
  'packages/core/package.json',
  'packages/mcp-server/package.json',
  'packages/ui/package.json',
] as const;

const CITATION_PATH = 'CITATION.cff';

function readJsonVersion(relPath: string): string | null {
  const fullPath = path.join(ROOT, relPath);
  if (!fs.existsSync(fullPath)) return null;
  const parsed: unknown = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  if (typeof parsed !== 'object' || parsed === null || !('version' in parsed)) return null;
  return typeof parsed.version === 'string' && parsed.version.length > 0 ? parsed.version : null;
}

function readCitationVersion(relPath: string): { exists: boolean; version: string | null } {
  const fullPath = path.join(ROOT, relPath);
  if (!fs.existsSync(fullPath)) return { exists: false, version: null };
  const text = fs.readFileSync(fullPath, 'utf8');
  const match = text.match(/^version:\s*["']?([^"'\r\n]+?)["']?\s*$/m);
  return { exists: true, version: match?.[1] ?? null };
}

const errors: string[] = [];
const versions = new Map<string, string>();

for (const relPath of JSON_MANIFESTS) {
  const version = readJsonVersion(relPath);
  if (version === null) {
    errors.push(`${relPath}: missing or invalid version`);
  } else {
    versions.set(relPath, version);
  }
}

const expected = versions.get('plugin.json');
if (expected) {
  for (const [relPath, version] of versions) {
    if (version !== expected) {
      errors.push(`${relPath}: version ${version} does not match plugin.json (${expected})`);
    }
  }
}

const citation = readCitationVersion(CITATION_PATH);
if (!citation.exists) {
  errors.push(`${CITATION_PATH}: file missing`);
} else if (citation.version === null) {
  errors.push(`${CITATION_PATH}: missing version field`);
} else if (expected && citation.version !== expected) {
  errors.push(
    `${CITATION_PATH}: version ${citation.version} does not match plugin.json (${expected})`,
  );
}

const refName = process.env.GITHUB_REF_NAME;
if (expected && refName && refName.startsWith('v') && refName !== `v${expected}`) {
  errors.push(`GITHUB_REF_NAME (${refName}) does not match v${expected}`);
}

if (errors.length > 0) {
  console.error('Release version check failed:');
  for (const error of errors) {
    console.error(`  - ${error}`);
  }
  process.exit(1);
}

const refSummary = refName?.startsWith('v') ? ` and tag ${refName}` : '';
console.log(
  `Release version check passed: ${expected} matches ${JSON_MANIFESTS.length} manifests, ${CITATION_PATH}${refSummary}.`,
);
