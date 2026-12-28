---
name: verify-incremental-sync
description: "Formally verify StatsStore incremental transcript sync against full re-parse using the bounded tla-ts TLA+ model and companion fast-check differential property test. Use when modifying packages/core/src/indexer/sync.ts, packages/core/src/indexer/transcript-io.ts, or packages/core/src/indexer/schema.ts."
---

# Verify incremental sync

This skill checks the incremental byte-offset and prefix-hash sync logic in `StatsStore.sync()` against a full re-parse with two tools:

- **TLA+ model in `IncrementalSync.tla` and `IncrementalSync.cfg` with `tla-ts`.** Checks every interleaved sequence of disk writes, partial trailing lines, rewrites, shrinks, removals, incremental syncs, and full syncs up to `MaxLines = 2` and `MaxSteps = 4`. TLA+ catches ordering bugs between file mutations and sync boundaries because those are finite state-machine bugs.
- **Differential test in `packages/core/src/indexer/indexer-property.test.ts`.** Uses `fast-check` to generate random ASCII operation sequences against a real `StatsStore` on disk and asserts that incremental `sync()` matches a fresh `sync({ full: true })`. It covers real bytes, `Bun.hash`, `mtime_ms`, `sessions`/`turn_events` aggregates, `tool_calls`/`error_events` counts, `byte_offset <= file_size`, and in-place partial line completion that the abstract model omits.

Read every TLA+ result with the pstack `/statechart` skill. When an invariant or property fails, `/statechart` shows the shortest counterexample path in plain words. When the check passes, `/statechart` draws the state transition chart.

## Coverage record

- Covered files:
  - `packages/core/src/indexer/sync.ts` covering `syncIndex`, `syncSessionRow`, unchanged shortcut, `needsReset`, and `upsertState`
  - `packages/core/src/indexer/transcript-io.ts` covering `readHeadHash`, `readTranscriptSlice`, `readTimingPrefix`, and `computeLatenciesByOffset`
  - `packages/core/src/indexer/schema.ts` covering `sync_state`, `sessions`, `turn_events`, `tool_calls`, and `error_events` primary keys
- Sync commit is `a716ab7`.

Move the sync commit forward only after confirming `IncrementalSync.tla` and `packages/core/src/indexer/indexer-property.test.ts` still describe the covered code at the new commit.

## Properties and harm

- **IncrementalEquivalence.** After `sync()` completes, `sync_state`, `turn_events`, `tool_calls`, `error_events`, `sessions`, and `truncated_count` match a full re-parse. A failure serves stale, missing, or inflated token, error, and truncation counts without raising an error.
- **ByteOffsetBound.** Whenever a conversation is indexed, `sync_state.byte_offset <= sync_state.file_size`. A failure causes out-of-bounds slicing or skipped transcript lines on later appends.
- **NoDuplicateKeys.** Re-parsing never collides on `(conversation_id, byte_offset, seq)` in `tool_calls` or `error_events`. A failure drops or duplicates tool and error rows across edits.
- **OrphanFree.** Removing a transcript clears all derived rows, and a `sessions` row exists if and only if at least one `turn_events` row exists. A failure leaves phantom sessions or dangling tool and error rows after deletion.
- **IdempotentResync.** Running `sync()` or `sync({ full: true })` again with no intervening disk change leaves all derived database state unchanged. A failure causes oscillating metrics on repeated opens or manual reindexes.

## Bounds and assumptions

- The TLA+ model covers a single `transcript.jsonl` file of at most `1_048_576` bytes using a full-content `f:` hash. Files larger than `1_048_576` bytes switch to a 256-byte head hash plus `file_size`, which the TLA+ model does not cover.
- Bounds are `MaxLines = 2` and `MaxSteps = 4`. The model uses two line kinds: `P` for a planner turn with 2 tool calls and 1 error, and `T` for a generic line without a turn that has 1 error and 1 truncated field.
- Every disk mutation increments abstract `mtime`. Real filesystems with coarse `mtime_ms` can miss two same-size edits inside the same millisecond if both run before `sync()`.
- In the TLA+ model, `CompletePartial` leaves `dbVars` unchanged. The next `Sync` forces `ApplyParse(0, TRUE)` when a prior `Sync` recorded `iHeadPartial = TRUE`. `packages/core/src/indexer/indexer-property.test.ts` tests real byte-level in-place partial line completion on disk.
- Out of scope: multi-conversation interactions, `agent_messages`, `conversation_summaries.db`, `annotations/*.pbtxt`, `daemon/hub_*.json`, mid-file rewrites over `1 MiB`, and concurrent writers racing mid-read.

## Run

Run the TLA+ check from the repository root:

```powershell
bun run verify:formal
```

Direct command:

```powershell
bunx tla .agents/skills/verify-incremental-sync/IncrementalSync.tla -config .agents/skills/verify-incremental-sync/IncrementalSync.cfg -noTE
```

Run the companion differential property test:

```powershell
bun test packages/core/src/indexer/indexer-property.test.ts
```

Exit code `0` means all invariants and `IdempotentResync` passed within bounds. Exit code `12` means an invariant failed. Exit code `13` means `IdempotentResync` failed.

## Diagnosing failures and updating the model

1. If a change touches any file in the coverage record, run `bun run verify:formal` and `bun test packages/core/src/indexer/indexer-property.test.ts`.
2. Distinguish a real bug from model drift:
   - A real bug occurs when a counterexample read with `/statechart` matches a sequence that `indexer/sync.ts` or `transcript-io.ts` executes, or when `indexer-property.test.ts` fails on `StatsStore`. Fix the product code and never weaken the invariant.
   - Model drift occurs when an intended behavior change in `indexer/sync.ts`, `transcript-io.ts`, or `schema.ts` no longer matches the TLA+ action or SQLite schema. Update `IncrementalSync.tla` and `indexer-property.test.ts` to match the new behavior, rerun both checks, confirm a broken variant still fails, and advance the sync commit.
3. Delete any stray `Program_TTrace_*` or `*.bin` files if you omit `-noTE`. `.gitignore` already ignores both patterns.
