import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '../../../../packages/mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js';
import { StdioClientTransport } from '../../../../packages/mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js';
import {
  TOOL_NAMES,
  parseToolOutput,
} from '../../../../packages/mcp-server/src/contract.ts';
import { seedFixture } from './seed-fixture.ts';

const APP_URI = 'ui://stats/app.html';
const FALLBACK_MARKER = 'Stats UI not built';
const EXPECTED_TOOL_COUNT = Object.keys(TOOL_NAMES).length;

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = resolve(SCRIPT_DIR, '..');
const REPO_ROOT = resolve(SKILL_DIR, '..', '..', '..');
const SERVER_ENTRY = join(REPO_ROOT, 'dist', 'mcp-server.js');
const ARTIFACTS_ROOT = join(SKILL_DIR, 'artifacts');

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Verification failed: ${message}`);
  }
}

function buildIsolatedEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (
      key === 'ANTIGRAVITY_CLI_HOME' ||
      key === 'ANTIGRAVITY_CONFIG_DIR' ||
      key === 'STATS_ANTIGRAVITY_DATA_DIR' ||
      key === 'STATS_APP_HTML'
    ) {
      continue;
    }
    env[key] = value;
  }
  return env;
}

function killOwnedPid(pid: number | null): void {
  if (!pid || !Number.isInteger(pid) || pid <= 0) return;
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
  }
}

function checkPrivacy(
  label: string,
  payload: unknown,
  sentinels: Record<string, string>,
  allowPreview = false,
): void {
  const serialized = JSON.stringify(payload);
  for (const [name, value] of Object.entries(sentinels)) {
    if (allowPreview && name === 'preview') continue;
    assert(!serialized.includes(value), `Privacy sentinel ${name} leaked in ${label}`);
  }
}

async function main(): Promise<void> {
  assert(
    existsSync(SERVER_ENTRY),
    `Missing built MCP server at ${SERVER_ENTRY}. Run "bun run build" first.`,
  );

  const runId = `${new Date().toISOString().replaceAll(/[:.]/g, '-')}-${process.pid}`;
  const runDir = mkdtempSync(join(tmpdir(), 'stats-ag-verify-'));
  const evidenceDir = join(ARTIFACTS_ROOT, runId);
  mkdirSync(evidenceDir, { recursive: true });

  let transport: StdioClientTransport | null = null;
  let client: Client | null = null;
  let serverPid: number | null = null;

  try {
    const fixture = seedFixture(runDir);

    transport = new StdioClientTransport({
      command: process.execPath,
      args: [
        SERVER_ENTRY,
        `--antigravity-dir=${fixture.antigravityDir}`,
        `--data-dir=${fixture.dataDir}`,
      ],
      env: buildIsolatedEnv(),
      stderr: 'pipe',
    });

    client = new Client({ name: 'verify-stats-antigravity', version: '1.0.0' });
    await client.connect(transport);
    serverPid = transport.pid;

    const toolList = await client.listTools();
    const toolNames = toolList.tools.map((t) => t.name).sort();
    const expectedNames = Object.values(TOOL_NAMES).sort();
    assert(
      toolList.tools.length === EXPECTED_TOOL_COUNT,
      `Expected ${EXPECTED_TOOL_COUNT} tools, got ${toolList.tools.length} (${toolNames.join(', ')})`,
    );
    assert(
      JSON.stringify(toolNames) === JSON.stringify(expectedNames),
      `Tool names mismatch: got ${toolNames.join(', ')}`,
    );

    const resource = await client.readResource({ uri: APP_URI });
    const firstContent = resource.contents[0];
    const html = firstContent && 'text' in firstContent ? firstContent.text : '';
    assert(html.length > 0, `Resource ${APP_URI} returned empty content`);
    assert(
      !html.includes(FALLBACK_MARKER),
      `Resource ${APP_URI} returned fallback HTML instead of built dist/app.html`,
    );

    const callParsed = async <K extends keyof typeof TOOL_NAMES>(
      name: K,
      args: Record<string, unknown>,
      allowPreview = false,
    ) => {
      const res = await client!.callTool({ name, arguments: args });
      assert(!res.isError, `Tool ${name} returned isError: ${JSON.stringify(res.content)}`);
      const parsed = parseToolOutput(name, res.structuredContent);
      checkPrivacy(name, res, fixture.sentinels, allowPreview);
      return parsed;
    };

    const openRes = await callParsed(TOOL_NAMES.open_stats, {});
    const overview = await callParsed(TOOL_NAMES.app_get_overview, {});
    const sessions = await callParsed(TOOL_NAMES.app_list_sessions, {}, true);
    const projects = await callParsed(TOOL_NAMES.app_get_projects, {});
    const telemetry = await callParsed(TOOL_NAMES.app_get_telemetry, {});
    const reliability = await callParsed(TOOL_NAMES.app_get_reliability, {});
    const pricing = await callParsed(TOOL_NAMES.app_get_pricing_status, {});
    const reindex = await callParsed(TOOL_NAMES.app_reindex, { full: false });

    assert(openRes.totalSessions === 3, `Expected 3 sessions from open_stats, got ${openRes.totalSessions}`);
    assert(overview.totalSessions === 3, `Expected 3 sessions from overview, got ${overview.totalSessions}`);
    assert(overview.unattributedTokens > 0, 'Expected unattributed sentinel tokens');
    assert(overview.checkpointTokens > 0, 'Expected checkpoint sentinel tokens');
    assert(
      overview.cost.unpricedModels.includes(fixture.ids.unpricedModel as never),
      `Expected unpriced model ${fixture.ids.unpricedModel}`,
    );
    assert(
      overview.pricingStatus.isStale === false,
      'Expected fresh seeded pricing cache (isStale=false) to prevent outbound HTTPS',
    );
    assert(sessions.total === 3, `Expected 3 sessions in list, got ${sessions.total}`);
    assert(projects.totalProjects === 1, `Expected 1 project, got ${projects.totalProjects}`);
    assert(telemetry.mcpServers.length === 1, `Expected 1 MCP server, got ${telemetry.mcpServers.length}`);
    assert(telemetry.commandExecutables[0]?.exec === 'git', 'Expected git command executable');
    assert(reliability.totalErrors === 1, `Expected 1 non-exit error, got ${reliability.totalErrors}`);
    assert(reliability.nonZeroExitCount === 1, `Expected 1 non-zero exit, got ${reliability.nonZeroExitCount}`);
    assert(reliability.daemonVersions[0]?.version === '2.43.1', 'Expected daemon lsVersion 2.43.1');
    assert(reliability.crashCount === 1, `Expected 1 crash record, got ${reliability.crashCount}`);
    assert(pricing.catalogSize >= 1 && pricing.isStale === false, 'Expected seeded pricing catalog');
    assert(reindex.totalSessions === 3, `Expected 3 sessions after reindex, got ${reindex.totalSessions}`);

    const summary = {
      runId,
      verifiedAt: new Date().toISOString(),
      serverEntry: SERVER_ENTRY,
      serverPid,
      doctor: {
        toolCount: toolList.tools.length,
        toolNames,
        appResourceUri: APP_URI,
        appHtmlBytes: Buffer.byteLength(html, 'utf8'),
        usedFallbackHtml: false,
      },
      checks: {
        totalSessions: overview.totalSessions,
        totalTurns: overview.totalTurns,
        unattributedTokens: overview.unattributedTokens,
        checkpointTokens: overview.checkpointTokens,
        unpricedModels: overview.cost.unpricedModels,
        pricedUsdMicros: overview.cost.pricedUsdMicros,
        projects: projects.totalProjects,
        mcpServers: telemetry.mcpServers.map((s) => s.server),
        commandExecutables: telemetry.commandExecutables.map((e) => e.exec),
        totalErrors: reliability.totalErrors,
        nonZeroExitCount: reliability.nonZeroExitCount,
        daemonVersions: reliability.daemonVersions.map((d) => d.version),
        crashCount: reliability.crashCount,
        pricingCatalogSize: pricing.catalogSize,
        pricingIsStale: pricing.isStale,
        pricingLastSource: pricing.lastSource,
        reindexTotalSessions: reindex.totalSessions,
        privacySentinelsChecked: Object.keys(fixture.sentinels),
        privacyLeakDetected: false,
      },
    };

    const summaryPath = join(evidenceDir, 'summary.json');
    writeFileSync(summaryPath, JSON.stringify(summary, null, 2) + '\n', 'utf8');
    console.log(`verify:mcp passed. Evidence: ${summaryPath}`);
  } finally {
    if (client) {
      await client.close().catch(() => undefined);
    }
    if (transport) {
      await transport.close().catch(() => undefined);
    }
    killOwnedPid(serverPid);
    rmSync(runDir, { recursive: true, force: true });
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
