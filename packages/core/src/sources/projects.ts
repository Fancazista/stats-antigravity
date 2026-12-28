import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { asNonEmptyString, isRecord } from '../internal/parse.ts';
import {
  asProjectId,
  DEFAULT_CLI_PROJECT_ID,
  OUTSIDE_PROJECT_ID,
  type ProjectEnvironment,
  type ProjectRecord,
} from '../types.ts';

export interface ResolvedProject {
  projectId: string;
  projectName: string;
  source: ProjectRecord['source'];
  normalizedWorkspace: string | null;
  environmentName: string | null;
}

const FILE_URI_DRIVE_RE = /^(file:\/\/\/)([A-Za-z]):/;
const PLAIN_DRIVE_RE = /^([A-Za-z]):/;

export function createOutsideProjectRecord(): ProjectRecord {
  return {
    id: OUTSIDE_PROJECT_ID,
    name: 'Outside project',
    source: 'outside',
    workspaceUris: [],
    environments: [],
    isWorkspaceOnly: false,
    hasSidecar: false,
  };
}

export function normalizeWorkspaceUri(uri: string): string {
  let decoded = uri.trim();
  if (!decoded) return '';

  try {
    decoded = decodeURIComponent(decoded);
  } catch {
  }

  decoded = decoded.replace(/\\/g, '/');
  decoded = decoded.replace(FILE_URI_DRIVE_RE, (_, prefix: string, drive: string) => {
    return `${prefix}${drive.toLowerCase()}:`;
  });
  decoded = decoded.replace(PLAIN_DRIVE_RE, (_, drive: string) => {
    return `${drive.toLowerCase()}:`;
  });
  decoded = decoded.replace(/\/+$/, '');

  return decoded;
}

export function workspaceBasename(normalizedUri: string): string {
  const trimmed = normalizedUri.replace(/\/+$/, '');
  if (!trimmed) return '';
  const idx = trimmed.lastIndexOf('/');
  return idx === -1 ? trimmed : trimmed.slice(idx + 1);
}

function extractFolderUris(resourcesField: unknown): string[] {
  const items = Array.isArray(resourcesField)
    ? resourcesField
    : isRecord(resourcesField) && Array.isArray(resourcesField.resources)
      ? resourcesField.resources
      : [];

  const uris: string[] = [];
  for (const item of items) {
    if (!isRecord(item)) continue;
    const direct = item.folderUri;
    const nested = isRecord(item.gitFolder) ? item.gitFolder.folderUri : undefined;
    const raw = typeof direct === 'string' ? direct : typeof nested === 'string' ? nested : null;
    if (!raw) continue;
    const normalized = normalizeWorkspaceUri(raw);
    if (normalized) uris.push(normalized);
  }
  return uris;
}

function extractEnvironments(environmentsField: unknown): ProjectEnvironment[] {
  const list =
    isRecord(environmentsField) && Array.isArray(environmentsField.environments)
      ? environmentsField.environments
      : [];

  const envs: ProjectEnvironment[] = [];
  for (const entry of list) {
    if (!isRecord(entry)) continue;
    const name = asNonEmptyString(entry.name);
    if (!name) continue;
    for (const folderUri of extractFolderUris(entry.resources)) {
      envs.push({ name, folderUri });
    }
  }
  return envs;
}

export function loadProjectRegistry(projectsDirPath: string): Map<string, ProjectRecord> {
  const registry = new Map<string, ProjectRecord>();

  let entries: string[];
  try {
    entries = readdirSync(projectsDirPath);
  } catch {
    return registry;
  }

  for (const filename of entries) {
    if (!filename.endsWith('.json')) continue;
    const fullPath = join(projectsDirPath, filename);
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(fullPath, 'utf8'));
    } catch {
      continue;
    }
    if (!isRecord(parsed)) continue;

    const fallbackId = filename.slice(0, -'.json'.length);
    const rawId = asNonEmptyString(parsed.id) ?? fallbackId;
    const name = asNonEmptyString(parsed.name) ?? rawId;

    const record: ProjectRecord = {
      id: asProjectId(rawId),
      name,
      source: rawId === OUTSIDE_PROJECT_ID ? 'outside' : 'registry',
      workspaceUris: extractFolderUris(parsed.projectResources),
      environments: extractEnvironments(parsed.environments),
      isWorkspaceOnly: parsed.isWorkspaceOnly === true,
      hasSidecar: Boolean(parsed.sidecar),
    };
    registry.set(record.id, record);
  }

  return registry;
}

function findMatchingEnvironment(
  project: ProjectRecord,
  normalizedUris: string[],
): string | null {
  for (const uri of normalizedUris) {
    const match = project.environments.find((env) => env.folderUri === uri);
    if (match) return match.name;
  }
  return null;
}

export function resolveProjectForSession(opts: {
  projectId: string | null;
  workspaceUris: string[];
  registry: Map<string, ProjectRecord>;
}): ResolvedProject {
  const normalizedUris = opts.workspaceUris
    .map(normalizeWorkspaceUri)
    .filter((uri) => uri.length > 0);
  const firstWorkspace = normalizedUris[0] ?? null;

  if (opts.projectId === OUTSIDE_PROJECT_ID || (!opts.projectId && normalizedUris.length === 0)) {
    const outside = createOutsideProjectRecord();
    return {
      projectId: outside.id,
      projectName: outside.name,
      source: outside.source,
      normalizedWorkspace: firstWorkspace,
      environmentName: null,
    };
  }

  if (opts.projectId === DEFAULT_CLI_PROJECT_ID && normalizedUris.length > 0) {
    for (const uri of normalizedUris) {
      for (const project of opts.registry.values()) {
        const envMatch = project.environments.find((env) => env.folderUri === uri);
        if (envMatch) {
          return {
            projectId: project.id,
            projectName: project.name,
            source: project.source,
            normalizedWorkspace: uri,
            environmentName: envMatch.name,
          };
        }
        if (project.workspaceUris.includes(uri)) {
          return {
            projectId: project.id,
            projectName: project.name,
            source: project.source,
            normalizedWorkspace: uri,
            environmentName: null,
          };
        }
      }
    }

    const base = workspaceBasename(firstWorkspace!) || 'unknown';
    return {
      projectId: `cli-ws:${base}`,
      projectName: base,
      source: 'cli_workspace',
      normalizedWorkspace: firstWorkspace,
      environmentName: null,
    };
  }

  if (opts.projectId) {
    const project = opts.registry.get(opts.projectId);
    if (project) {
      return {
        projectId: project.id,
        projectName: project.name,
        source: 'registry',
        normalizedWorkspace: firstWorkspace,
        environmentName: findMatchingEnvironment(project, normalizedUris),
      };
    }
  }

  const fallback = opts.projectId || 'unknown';
  return {
    projectId: fallback,
    projectName: opts.projectId || 'Unknown',
    source: 'unknown',
    normalizedWorkspace: firstWorkspace,
    environmentName: null,
  };
}
