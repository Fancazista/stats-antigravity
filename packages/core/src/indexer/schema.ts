import type { Database } from 'bun:sqlite';

export const SCHEMA_VERSION = '3';

export function createDerivedSchema(db: Database): void {
  db.run(`
    CREATE TABLE IF NOT EXISTS sync_state (
      conversation_id TEXT PRIMARY KEY,
      app_data_dir TEXT NOT NULL,
      transcript_path TEXT NOT NULL,
      mtime_ms INTEGER NOT NULL,
      file_size INTEGER NOT NULL,
      byte_offset INTEGER NOT NULL,
      head_hash TEXT NOT NULL,
      truncated_count INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS projects (
      project_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      source TEXT NOT NULL,
      workspace_uris_json TEXT NOT NULL,
      environments_json TEXT NOT NULL,
      is_workspace_only INTEGER NOT NULL,
      has_sidecar INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      conversation_id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      preview TEXT NOT NULL,
      surface TEXT NOT NULL,
      project_id TEXT,
      project_name TEXT NOT NULL,
      normalized_workspace TEXT,
      environment_name TEXT,
      session_kind TEXT NOT NULL,
      workspace_uris TEXT NOT NULL,
      parent_id TEXT,
      spawner_id TEXT,
      agent_name TEXT,
      role TEXT,
      nesting_depth INTEGER NOT NULL,
      spawn_step_index INTEGER,
      subagent_state TEXT,
      step_count INTEGER NOT NULL,
      planner_turns INTEGER NOT NULL,
      error_count INTEGER NOT NULL,
      non_zero_exit_count INTEGER NOT NULL,
      first_event_at TEXT,
      last_event_at TEXT NOT NULL,
      last_user_input_at TEXT,
      last_user_view_at TEXT,
      active_ms INTEGER NOT NULL,
      wall_ms INTEGER NOT NULL,
      idle_gap_count INTEGER NOT NULL,
      u2p_latencies_json TEXT NOT NULL,
      step_latencies_json TEXT NOT NULL,
      input_tokens INTEGER NOT NULL,
      cache_read_tokens INTEGER NOT NULL,
      output_tokens INTEGER NOT NULL,
      unattributed_tokens INTEGER NOT NULL,
      checkpoint_tokens INTEGER NOT NULL,
      thinking_chars INTEGER NOT NULL,
      media_count INTEGER NOT NULL,
      media_types_json TEXT NOT NULL,
      truncated_count INTEGER NOT NULL,
      status TEXT,
      not_fully_idle INTEGER NOT NULL,
      killed INTEGER NOT NULL,
      pinned INTEGER NOT NULL,
      archived INTEGER NOT NULL,
      has_waiting_steps INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS turn_events (
      conversation_id TEXT NOT NULL,
      byte_offset INTEGER NOT NULL,
      step_index INTEGER NOT NULL,
      event_kind TEXT NOT NULL,
      created_at TEXT NOT NULL,
      day TEXT NOT NULL,
      model TEXT NOT NULL,
      input_tokens INTEGER NOT NULL,
      cache_read_tokens INTEGER NOT NULL,
      output_tokens INTEGER NOT NULL,
      thinking_chars INTEGER NOT NULL,
      media_count INTEGER NOT NULL,
      media_types_json TEXT NOT NULL,
      latency_ms INTEGER,
      tool_names_json TEXT NOT NULL,
      error_count INTEGER NOT NULL,
      truncated_count INTEGER NOT NULL,
      PRIMARY KEY (conversation_id, byte_offset)
    );

    CREATE TABLE IF NOT EXISTS tool_calls (
      conversation_id TEXT NOT NULL,
      byte_offset INTEGER NOT NULL,
      seq INTEGER NOT NULL,
      step_index INTEGER NOT NULL,
      tool_name TEXT NOT NULL,
      mcp_server TEXT,
      mcp_tool TEXT,
      command_exec TEXT,
      bypass_sandbox INTEGER NOT NULL,
      is_daemon INTEGER NOT NULL,
      file_ext TEXT,
      skill_name TEXT,
      subagent_type TEXT,
      subagent_model TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (conversation_id, byte_offset, seq)
    );

    CREATE TABLE IF NOT EXISTS error_events (
      conversation_id TEXT NOT NULL,
      byte_offset INTEGER NOT NULL,
      seq INTEGER NOT NULL,
      step_index INTEGER NOT NULL,
      event_type TEXT NOT NULL,
      category TEXT NOT NULL,
      exit_code INTEGER,
      exit_code_source TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (conversation_id, byte_offset, seq)
    );

    CREATE TABLE IF NOT EXISTS agent_messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      sender TEXT NOT NULL,
      recipient TEXT NOT NULL,
      priority TEXT,
      source_tool TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daemon_versions (
      id TEXT PRIMARY KEY,
      version TEXT NOT NULL,
      pid INTEGER,
      observed_at TEXT NOT NULL,
      source_kind TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_turn_events_day ON turn_events(day);
    CREATE INDEX IF NOT EXISTS idx_turn_events_model ON turn_events(model);
    CREATE INDEX IF NOT EXISTS idx_sessions_parent ON sessions(parent_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_project ON sessions(project_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_kind ON sessions(session_kind);
    CREATE INDEX IF NOT EXISTS idx_sessions_last_event ON sessions(last_event_at);
    CREATE INDEX IF NOT EXISTS idx_tool_calls_conv ON tool_calls(conversation_id);
    CREATE INDEX IF NOT EXISTS idx_tool_calls_name ON tool_calls(tool_name);
    CREATE INDEX IF NOT EXISTS idx_error_events_conv ON error_events(conversation_id);
    CREATE INDEX IF NOT EXISTS idx_error_events_cat ON error_events(category);
    CREATE INDEX IF NOT EXISTS idx_agent_messages_conv ON agent_messages(conversation_id);
  `);
}

export function initSchema(db: Database): void {
  db.run('PRAGMA journal_mode = WAL;');
  db.run('PRAGMA synchronous = NORMAL;');

  db.run(`
    CREATE TABLE IF NOT EXISTS schema_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pricing_cache (
      canonical_id TEXT PRIMARY KEY,
      input_per_1m INTEGER NOT NULL,
      cache_read_per_1m INTEGER NOT NULL,
      output_per_1m INTEGER NOT NULL,
      source TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pricing_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  const versionStmt = db.prepare("SELECT value FROM schema_meta WHERE key = 'schema_version'");
  let currentVersion: string | null = null;
  try {
    const row = versionStmt.get() as { value: string } | null;
    currentVersion = row?.value ?? null;
  } finally {
    versionStmt.finalize();
  }

  if (currentVersion !== SCHEMA_VERSION) {
    const setVersionStmt = db.prepare(
      'INSERT OR REPLACE INTO schema_meta (key, value) VALUES (?, ?)',
    );
    try {
      const migrate = db.transaction(() => {
        db.run(`
          DROP TABLE IF EXISTS agent_messages;
          DROP TABLE IF EXISTS error_events;
          DROP TABLE IF EXISTS tool_calls;
          DROP TABLE IF EXISTS turn_events;
          DROP TABLE IF EXISTS sessions;
          DROP TABLE IF EXISTS projects;
          DROP TABLE IF EXISTS daemon_versions;
          DROP TABLE IF EXISTS sync_state;
        `);
        createDerivedSchema(db);
        setVersionStmt.run('schema_version', SCHEMA_VERSION);
        setVersionStmt.run('last_indexed_at', new Date(0).toISOString());
      });
      migrate();
    } finally {
      setVersionStmt.finalize();
    }
    return;
  }

  createDerivedSchema(db);
}
