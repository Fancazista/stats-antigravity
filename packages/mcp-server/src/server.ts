import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StatsStore } from '@stats-antigravity/core';
import { parseCliOptions } from './cli.ts';
import { APP_VERSION } from './contract.ts';
import { LOG_PREFIX, logError } from './log.ts';
import { APP_URI, registerTools } from './tools.ts';
import { loadAppHtml } from './ui-html.ts';

const APP_MIME_TYPE = 'text/html;profile=mcp-app';

const APP_RESOURCE_META = {
  ui: { prefersBorder: false },
} as const;

async function main(): Promise<void> {
  const cli = parseCliOptions(process.argv.slice(2));
  const storeOpts: { antigravityDir?: string; dataDir?: string } = {};
  if (cli.antigravityDir !== undefined) storeOpts.antigravityDir = cli.antigravityDir;
  if (cli.dataDir !== undefined) storeOpts.dataDir = cli.dataDir;

  const store = new StatsStore(storeOpts);

  let closed = false;
  let activeRefresh: Promise<unknown> | null = null;

  const triggerBackgroundRefresh = (isStale: boolean): void => {
    if (!isStale || closed || activeRefresh !== null) return;
    activeRefresh = store
      .refreshPrices()
      .catch((err: unknown) => {
        logError('background price refresh failed:', err);
      })
      .finally(() => {
        activeRefresh = null;
      });
  };

  const shutdown = (exitCode?: number): void => {
    if (!closed) {
      closed = true;
      try {
        store.close();
      } catch (err) {
        logError('error closing store:', err);
      }
    }
    if (exitCode !== undefined) process.exit(exitCode);
  };

  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
  process.on('exit', () => shutdown());

  const server = new McpServer(
    { name: 'stats-antigravity', version: APP_VERSION },
    { capabilities: { resources: {}, tools: {} } },
  );

  server.registerResource(
    'stats-app',
    APP_URI,
    {
      title: 'Stats',
      description: 'Antigravity local usage analytics dashboard.',
      mimeType: APP_MIME_TYPE,
      _meta: APP_RESOURCE_META,
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: APP_MIME_TYPE,
          text: loadAppHtml(cli.uiHtml),
          _meta: APP_RESOURCE_META,
        },
      ],
    }),
  );

  registerTools(server, store, triggerBackgroundRefresh);

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`${LOG_PREFIX} MCP server running on stdio`);
}

main().catch((err: unknown) => {
  logError('fatal startup error:', err);
  process.exit(1);
});
