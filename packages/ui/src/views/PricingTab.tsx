import { Fragment, useState } from 'react';
import type { FormEvent } from 'react';
import { EXPORT_SCOPES } from '@stats-antigravity/core/shared';
import type {
  ExportFormat,
  ExportScope,
  PriceOverrideInput,
  PriceResolution,
  PricingStatus,
} from '@stats-antigravity/core/types';
import {
  formatCount,
  formatDateTime,
  formatRatePer1M,
  formatRelativeTime,
  isSentinelModel,
  microsToUsdNumber,
  modelDisplayName,
  parseEnumOption,
  resolutionBadge,
} from '../format';
import { RefreshIcon } from '../components/Icons';

interface PricingTabProps {
  pricingStatus: PricingStatus;
  refreshingPrices: boolean;
  onRefreshPrices: () => void;
  onSaveOverride: (input: PriceOverrideInput) => Promise<void>;
  onExportReport: (format: ExportFormat, scope: ExportScope) => Promise<string>;
}

const EXPORT_SCOPE_OPTIONS: Array<{ id: ExportScope; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'projects', label: 'Projects' },
  { id: 'models', label: 'Models' },
  { id: 'daily', label: 'Daily usage' },
  { id: 'telemetry', label: 'Telemetry' },
  { id: 'reliability', label: 'Reliability' },
];

interface EditorState {
  model: string;
  canonicalId: string;
  inputPer1MUsd: string;
  cacheReadPer1MUsd: string;
  outputPer1MUsd: string;
}

function editorFromRow(model: string, resolution: PriceResolution): EditorState {
  if (resolution.status === 'unpriced') {
    return {
      model,
      canonicalId: model,
      inputPer1MUsd: '0',
      cacheReadPer1MUsd: '0',
      outputPer1MUsd: '0',
    };
  }
  const { price } = resolution;
  return {
    model,
    canonicalId: price.canonicalId,
    inputPer1MUsd: microsToUsdNumber(price.inputPer1M),
    cacheReadPer1MUsd: microsToUsdNumber(price.cacheReadPer1M),
    outputPer1MUsd: microsToUsdNumber(price.outputPer1M),
  };
}

export function PricingTab({
  pricingStatus,
  refreshingPrices,
  onRefreshPrices,
  onSaveOverride,
  onExportReport,
}: PricingTabProps) {
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [unpricedOnly, setUnpricedOnly] = useState(false);

  const [exportScope, setExportScope] = useState<ExportScope>('overview');
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const openEditor = (model: string, resolution: PriceResolution) => {
    setFormError(null);
    setEditor(editorFromRow(model, resolution));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editor) return;
    const canonicalId = editor.canonicalId.trim();
    const inputPer1MUsd = Number(editor.inputPer1MUsd);
    const cacheReadPer1MUsd = Number(editor.cacheReadPer1MUsd);
    const outputPer1MUsd = Number(editor.outputPer1MUsd);

    if (!canonicalId) {
      setFormError('Canonical ID is required.');
      return;
    }
    if (
      !Number.isFinite(inputPer1MUsd) ||
      inputPer1MUsd < 0 ||
      !Number.isFinite(cacheReadPer1MUsd) ||
      cacheReadPer1MUsd < 0 ||
      !Number.isFinite(outputPer1MUsd) ||
      outputPer1MUsd < 0
    ) {
      setFormError('Rates must be non-negative numbers in USD per 1M tokens.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      await onSaveOverride({
        canonicalId,
        inputPer1MUsd,
        cacheReadPer1MUsd,
        outputPer1MUsd,
      });
      setEditor(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleExport = async (format: ExportFormat) => {
    setExportingFormat(format);
    setExportMessage(null);
    setExportError(null);
    try {
      const filename = await onExportReport(format, exportScope);
      setExportMessage(`Downloaded ${filename}`);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : String(err));
    } finally {
      setExportingFormat(null);
    }
  };

  const realModels = pricingStatus.models.filter((entry) => !isSentinelModel(entry.model));
  const sentinelModels = pricingStatus.models.filter((entry) => isSentinelModel(entry.model));
  const unpricedCount = realModels.filter((entry) => entry.resolution.status === 'unpriced').length;
  const showUnpricedOnly = unpricedOnly && unpricedCount > 0;
  const visibleRealModels = showUnpricedOnly
    ? realModels.filter((entry) => entry.resolution.status === 'unpriced')
    : realModels;

  return (
    <div className="section-stack" style={{ gap: 18 }}>
      <div className="section-stack" style={{ gap: 8 }}>
        <div className="card-header" style={{ marginBottom: 0 }}>
          <h3 className="card-title">Catalog status</h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className={`badge ${pricingStatus.isStale ? 'badge-seed' : 'badge-exact'}`}>
              {pricingStatus.isStale ? 'Stale' : 'Fresh'}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              disabled={refreshingPrices}
              onClick={onRefreshPrices}
            >
              <RefreshIcon spinning={refreshingPrices} />
              <span>{refreshingPrices ? 'Refreshing...' : 'Refresh prices'}</span>
            </button>
          </div>
        </div>
        <div className="status-grid">
          <div className="meta-item">
            <div className="meta-label">Source</div>
            <div className="meta-value mono">{pricingStatus.lastSource ?? 'none'}</div>
          </div>
          <div className="meta-item">
            <div className="meta-label">Catalog size</div>
            <div className="meta-value num">{formatCount(pricingStatus.catalogSize)} models</div>
          </div>
          <div className="meta-item">
            <div className="meta-label">Last updated</div>
            <div
              className="meta-value"
              title={pricingStatus.lastSuccessAt ? formatDateTime(pricingStatus.lastSuccessAt) : undefined}
            >
              {formatRelativeTime(pricingStatus.lastSuccessAt)}
            </div>
          </div>
          <div className="meta-item">
            <div className="meta-label">Last attempt</div>
            <div
              className="meta-value"
              title={pricingStatus.lastAttemptAt ? formatDateTime(pricingStatus.lastAttemptAt) : undefined}
            >
              {formatRelativeTime(pricingStatus.lastAttemptAt)}
            </div>
          </div>
          <div className="meta-item">
            <div className="meta-label">Cache TTL</div>
            <div className="meta-value num">{pricingStatus.ttlHours}h</div>
          </div>
        </div>
        {pricingStatus.lastError && (
          <div className="banner banner-danger">
            <span>Fetch failed. {pricingStatus.lastError}</span>
          </div>
        )}
      </div>

      <div className="section-stack" style={{ gap: 8 }}>
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h3 className="card-title">Model rates</h3>
            <span className="card-subtitle">
              USD per 1M tokens. Overrides are saved locally.
            </span>
          </div>
          {unpricedCount > 0 && (
            <label className={`toggle-pill ${showUnpricedOnly ? 'is-active' : ''}`}>
              <input
                type="checkbox"
                checked={showUnpricedOnly}
                onChange={(e) => setUnpricedOnly(e.target.checked)}
              />
              <span>Unpriced only ({formatCount(unpricedCount)})</span>
            </label>
          )}
        </div>

        {pricingStatus.models.length === 0 ? (
          <p className="empty-desc">No models indexed yet.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Model</th>
                  <th className="align-right">Turns</th>
                  <th>Resolution</th>
                  <th className="align-right">Input / 1M</th>
                  <th className="align-right">Cache / 1M</th>
                  <th className="align-right">Output / 1M</th>
                  <th>Source</th>
                  <th className="align-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {visibleRealModels.map((entry) => {
                  const badge = resolutionBadge(entry.resolution);
                  const price = entry.resolution.status === 'unpriced' ? null : entry.resolution.price;
                  const isEditing = editor?.model === entry.model;
                  const isOverride = price?.source === 'override';

                  return (
                    <Fragment key={entry.model}>
                      <tr>
                        <td>
                          <div className="mono" style={{ fontSize: 11, fontWeight: 500 }}>
                            {entry.model}
                          </div>
                          {price && String(price.canonicalId) !== String(entry.model) && (
                            <div className="card-subtitle mono">mapped to {price.canonicalId}</div>
                          )}
                        </td>
                        <td className="align-right num">{formatCount(entry.turns)}</td>
                        <td>
                          <span className={`badge badge-${badge.kind}`}>{badge.label}</span>
                        </td>
                        <td className="align-right num">
                          {price ? formatRatePer1M(price.inputPer1M) : 'N/A'}
                        </td>
                        <td className="align-right num">
                          {price ? formatRatePer1M(price.cacheReadPer1M) : 'N/A'}
                        </td>
                        <td className="align-right num">
                          {price ? formatRatePer1M(price.outputPer1M) : 'N/A'}
                        </td>
                        <td>
                          {price ? (
                            <span className={`badge ${isOverride ? 'badge-info' : 'badge-neutral'}`}>
                              {price.source}
                            </span>
                          ) : (
                            <span className="card-subtitle">None</span>
                          )}
                        </td>
                        <td className="align-right">
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() =>
                              isEditing ? setEditor(null) : openEditor(entry.model, entry.resolution)
                            }
                          >
                            {isEditing ? 'Close' : isOverride ? 'Edit' : 'Override'}
                          </button>
                        </td>
                      </tr>

                      {isEditing && editor && (
                        <tr className="editor-row">
                          <td colSpan={8}>
                            <form className="override-form" onSubmit={handleSubmit}>
                              <div className="field field-wide">
                                <label htmlFor={`cid-${entry.model}`}>Canonical ID</label>
                                <input
                                  id={`cid-${entry.model}`}
                                  className="mono"
                                  type="text"
                                  value={editor.canonicalId}
                                  onChange={(e) =>
                                    setEditor({ ...editor, canonicalId: e.target.value })
                                  }
                                />
                              </div>
                              <div className="field">
                                <label htmlFor={`in-${entry.model}`}>Input $/1M</label>
                                <input
                                  id={`in-${entry.model}`}
                                  className="num"
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={editor.inputPer1MUsd}
                                  onChange={(e) =>
                                    setEditor({ ...editor, inputPer1MUsd: e.target.value })
                                  }
                                />
                              </div>
                              <div className="field">
                                <label htmlFor={`cache-${entry.model}`}>Cache $/1M</label>
                                <input
                                  id={`cache-${entry.model}`}
                                  className="num"
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={editor.cacheReadPer1MUsd}
                                  onChange={(e) =>
                                    setEditor({ ...editor, cacheReadPer1MUsd: e.target.value })
                                  }
                                />
                              </div>
                              <div className="field">
                                <label htmlFor={`out-${entry.model}`}>Output $/1M</label>
                                <input
                                  id={`out-${entry.model}`}
                                  className="num"
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={editor.outputPer1MUsd}
                                  onChange={(e) =>
                                    setEditor({ ...editor, outputPer1MUsd: e.target.value })
                                  }
                                />
                              </div>
                              <div style={{ display: 'flex', gap: 6 }}>
                                <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
                                  {saving ? 'Saving...' : 'Save'}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  disabled={saving}
                                  onClick={() => {
                                    setEditor(null);
                                    setFormError(null);
                                  }}
                                >
                                  Cancel
                                </button>
                              </div>
                            </form>
                            {formError && (
                              <div className="banner banner-danger" style={{ marginTop: 8 }}>
                                <span>{formError}</span>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}

                {!showUnpricedOnly && sentinelModels.map((entry) => (
                  <tr key={entry.model} className="sentinel-row">
                    <td>
                      <div style={{ fontSize: 12, fontWeight: 500 }}>
                        {modelDisplayName(entry.model)}
                      </div>
                      <div className="card-subtitle mono">{entry.model}</div>
                    </td>
                    <td className="align-right num">{formatCount(entry.turns)}</td>
                    <td>
                      <span className="badge badge-neutral">excluded</span>
                    </td>
                    <td className="align-right card-subtitle">N/A</td>
                    <td className="align-right card-subtitle">N/A</td>
                    <td className="align-right card-subtitle">N/A</td>
                    <td className="card-subtitle">None</td>
                    <td className="align-right card-subtitle">Not priced</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="section-stack section-divider" style={{ gap: 10 }}>
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h3 className="card-title">Export report</h3>
            <span className="card-subtitle">
              Download filtered data as JSON or CSV from the local store.
            </span>
          </div>
        </div>
        <div className="export-strip">
          <select
            className="filter-select"
            aria-label="Export scope"
            value={exportScope}
            onChange={(e) => {
              const next = parseEnumOption(EXPORT_SCOPES, e.target.value);
              if (next) setExportScope(next);
            }}
          >
            {EXPORT_SCOPE_OPTIONS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn"
            disabled={exportingFormat !== null}
            onClick={() => handleExport('json')}
          >
            {exportingFormat === 'json' ? 'Exporting...' : 'Export JSON'}
          </button>
          <button
            type="button"
            className="btn"
            disabled={exportingFormat !== null}
            onClick={() => handleExport('csv')}
          >
            {exportingFormat === 'csv' ? 'Exporting...' : 'Export CSV'}
          </button>
          {exportMessage && <span className="card-subtitle">{exportMessage}</span>}
        </div>
        {exportError && (
          <div className="banner banner-danger">
            <span>{exportError}</span>
          </div>
        )}
      </div>
    </div>
  );
}
