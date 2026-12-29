import { useMemo, useRef, useState, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import { Empty, PageHead, Panel } from '../components/ui';
import { parseCsv, toCsv } from '../domain/csv';
import { isIsoDate } from '../domain/dates';
import {
  IMPORT_FIELDS,
  buildSampleExport,
  missingRequired,
  suggestMapping,
  validateImport,
  type ColumnMapping,
  type ImportFieldKey,
  type ImportResult,
} from '../domain/importer';
import { evaluateFleet } from '../domain/scoring';
import { downloadText } from '../lib/download';
import { deltaClass, fmtDelta, fmtScore, longDate } from '../lib/format';
import { useStore } from '../state/store';

type Step = 'source' | 'map' | 'validate' | 'done';
const STEPS: [Step, string][] = [
  ['source', '1 · Choose file'],
  ['map', '2 · Map columns'],
  ['validate', '3 · Validate'],
  ['done', '4 · Imported'],
];
const MAX_BYTES = 5 * 1024 * 1024;

export default function ImportView() {
  const s = useStore();
  const [step, setStep] = useState<Step>('source');
  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [exportDate, setExportDate] = useState(s.today);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [issueFilter, setIssueFilter] = useState<'error' | 'warning' | 'all'>('error');
  const [imported, setImported] = useState<{ accepted: number; snapshotId: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const current = s.current?.snapshot.devices ?? [];
  const sampleCsv = () => buildSampleExport(current, s.current?.snapshot.takenAt ?? s.today);

  const load = (name: string, text: string) => {
    setLoadError(null);
    const parsed = parseCsv(text);
    if (parsed.length < 2) {
      setLoadError('That file has no data rows. An MDM export needs a header row and at least one device.');
      return;
    }
    const [head = [], ...body] = parsed;
    setFileName(name);
    setHeaders(head.map((h) => h.trim()));
    setRows(body);
    setMapping(suggestMapping(head));
    setStep('map');
  };

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_BYTES) {
      setLoadError(`${file.name} is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is 5 MB.`);
      return;
    }
    if (!/\.(csv|txt)$/i.test(file.name)) {
      setLoadError(`${file.name} is not a CSV file.`);
      return;
    }
    try {
      load(file.name, await file.text());
    } catch {
      setLoadError(`Could not read ${file.name}.`);
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void readFile(e.dataTransfer.files[0]);
  };

  const missing = mapping ? missingRequired(mapping) : [];
  const result: ImportResult | null = useMemo(
    () =>
      mapping && step !== 'source' && isIsoDate(exportDate)
        ? validateImport(rows, mapping, { asOf: exportDate })
        : null,
    [mapping, rows, exportDate, step],
  );
  const preview = useMemo(
    () =>
      result && result.devices.length
        ? evaluateFleet(result.devices, s.rules, s.exceptions, { asOf: exportDate })
        : null,
    [result, s.rules, s.exceptions, exportDate],
  );
  const errors = result?.issues.filter((i) => i.severity === 'error') ?? [];
  const warnings = result?.issues.filter((i) => i.severity === 'warning') ?? [];
  const rejectedLines = new Set(errors.map((e) => e.line)).size;
  const shownIssues = (result?.issues ?? []).filter(
    (i) => issueFilter === 'all' || i.severity === issueFilter,
  );
  const imports = s.snapshots.filter((x) => x.source === 'import');

  const commit = async () => {
    if (!result || result.devices.length === 0) return;
    const id = `import-${Date.now().toString(36)}`;
    await s.addSnapshot({
      id,
      takenAt: exportDate,
      label: fileName || 'CSV import',
      source: 'import',
      devices: result.devices,
    });
    setImported({ accepted: result.devices.length, snapshotId: id });
    setStep('done');
    s.toast(
      `Imported ${result.devices.length} devices from ${fileName}. The dashboard now shows this snapshot.`,
    );
  };

  const restart = () => {
    setStep('source');
    setFileName('');
    setHeaders([]);
    setRows([]);
    setMapping(null);
    setImported(null);
  };

  const sampleValue = (key: ImportFieldKey) => {
    const col = mapping?.[key];
    if (col === null || col === undefined) return '';
    return rows.find((r) => (r[col] ?? '').trim() !== '')?.[col] ?? '';
  };

  return (
    <>
      <PageHead
        kicker="07 · Import"
        title="Import an MDM export"
        sub="Upload the CSV your device management tool exports, map its columns to the fields the baseline needs, fix or skip bad rows, and the whole dashboard recomputes. The file never leaves this browser."
        actions={
          <button className="btn" onClick={() => downloadText('sample-mdm-export.csv', sampleCsv())}>
            Download sample CSV
          </button>
        }
      />
      <ol className="stepper" aria-label="Import steps">
        {STEPS.map(([k, label], i) => {
          const idx = STEPS.findIndex(([x]) => x === step);
          return (
            <li key={k} aria-current={k === step ? 'step' : undefined} className={i < idx ? 'done' : ''}>
              {label}
            </li>
          );
        })}
      </ol>

      {step === 'source' && (
        <div className="grid g-12">
          <Panel title="Choose a file" className="span-8">
            <div
              className={`dropzone ${over ? 'over' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={onDrop}
            >
              <p style={{ margin: '0 0 12px' }}>Drop a .csv export here, or</p>
              <div className="row" style={{ justifyContent: 'center' }}>
                <button className="btn btn-primary" onClick={() => inputRef.current?.click()}>
                  Choose file
                </button>
                <button className="btn" onClick={() => load('sample-mdm-export.csv', sampleCsv())}>
                  Use the sample export
                </button>
              </div>
              <input
                ref={inputRef}
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                aria-label="CSV file"
                data-testid="csv-input"
                onChange={(e) => void readFile(e.target.files?.[0])}
              />
              <p className="small dim" style={{ margin: '12px 0 0' }}>
                UTF-8 CSV with a header row, up to 5 MB. Dates as YYYY-MM-DD or MM/DD/YYYY.
              </p>
            </div>
            {loadError && (
              <p className="field-error" role="alert">
                {loadError}
              </p>
            )}
          </Panel>
          <Panel title="About the sample" className="span-4">
            <p className="small muted" style={{ marginTop: 0 }}>
              The sample is this week&apos;s export from a different tool: other column names, US dates,
              Yes/No flags and site codes. It reflects a week of work (two disks encrypted, four stuck devices
              patched, a new hire, a retired PC) and one regression. Five rows are deliberately broken so you
              can see the validator at work.
            </p>
          </Panel>
        </div>
      )}

      {step === 'map' && mapping && (
        <Panel
          title={`Map columns · ${fileName}`}
          meta={`${headers.length} columns · ${rows.length} rows`}
          actions={
            <button className="btn btn-sm btn-ghost" onClick={() => setMapping(suggestMapping(headers))}>
              Reset to suggested
            </button>
          }
          flush
        >
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Field</th>
                  <th>Column in your file</th>
                  <th className="hide-sm">First value</th>
                </tr>
              </thead>
              <tbody>
                {IMPORT_FIELDS.map((f) => (
                  <tr key={f.key}>
                    <td>
                      <label htmlFor={`map-${f.key}`}>{f.label}</label>
                      {f.required && (
                        <span className="small" style={{ color: 'var(--amber)' }}>
                          {' '}
                          required
                        </span>
                      )}
                    </td>
                    <td>
                      <select
                        id={`map-${f.key}`}
                        className="select"
                        value={mapping[f.key] ?? ''}
                        aria-invalid={f.required && mapping[f.key] === null ? true : undefined}
                        onChange={(e) =>
                          setMapping({
                            ...mapping,
                            [f.key]: e.target.value === '' ? null : Number(e.target.value),
                          })
                        }
                        style={{ minWidth: 220 }}
                      >
                        <option value="">Not in this file</option>
                        {headers.map((h, i) => (
                          <option key={`${h}-${i}`} value={i}>
                            {h || `(column ${i + 1})`}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="mono small hide-sm dim">{sampleValue(f.key)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="spread" style={{ padding: 14, borderTop: '1px solid var(--line)' }}>
            <span className="small muted">
              {missing.length
                ? `Map the required fields first: ${missing.map((k) => IMPORT_FIELDS.find((f) => f.key === k)?.label).join(', ')}.`
                : 'Unmapped optional fields are marked "not reported" and their rules are skipped, not guessed.'}
            </span>
            <div className="row">
              <button className="btn btn-ghost" onClick={restart}>
                Back
              </button>
              <button
                className="btn btn-primary"
                disabled={missing.length > 0}
                onClick={() => setStep('validate')}
              >
                Validate rows
              </button>
            </div>
          </div>
        </Panel>
      )}

      {step === 'validate' && result && (
        <div className="grid g-12">
          <Panel title="Validation" className="span-4">
            <div className="stack">
              <label className="field">
                <span>Export date (data as of)</span>
                <input
                  className="input"
                  type="date"
                  value={exportDate}
                  max={s.today}
                  onChange={(e) => setExportDate(e.target.value)}
                />
              </label>
              <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="kpi">
                  <span className="kpi-label">Rows read</span>
                  <span className="kpi-value">{result.rowsRead}</span>
                </div>
                <div className="kpi">
                  <span className="kpi-label">Accepted</span>
                  <span className="kpi-value delta-up">{result.rowsAccepted}</span>
                </div>
                <div className="kpi">
                  <span className="kpi-label">Rejected rows</span>
                  <span className="kpi-value" style={{ color: rejectedLines ? 'var(--red)' : undefined }}>
                    {rejectedLines}
                  </span>
                </div>
                <div className="kpi">
                  <span className="kpi-label">Warnings</span>
                  <span className="kpi-value" style={{ color: warnings.length ? 'var(--amber)' : undefined }}>
                    {warnings.length}
                  </span>
                </div>
              </div>
              {preview && s.current && (
                <div className="notice info">
                  Fleet score with this data: <b className="mono">{fmtScore(preview.score)}</b> (now{' '}
                  <span className="mono">{fmtScore(s.current.evaluation.score)}</span>,{' '}
                  <span className={`mono ${deltaClass(preview.score - s.current.evaluation.score)}`}>
                    {fmtDelta(preview.score - s.current.evaluation.score)}
                  </span>
                  ).
                </div>
              )}
              <div className="row">
                <button className="btn btn-ghost" onClick={() => setStep('map')}>
                  Back to mapping
                </button>
                <button className="btn btn-primary" disabled={result.rowsAccepted === 0} onClick={commit}>
                  Import {result.rowsAccepted} devices
                </button>
              </div>
              {rejectedLines > 0 && (
                <p className="small dim" style={{ margin: 0 }}>
                  Rejected rows are skipped. Fix them in the source and import again.
                </p>
              )}
            </div>
          </Panel>
          <Panel
            title="Row issues"
            className="span-8"
            actions={
              <div className="row">
                <div className="seg" role="group" aria-label="Issue filter">
                  {(['error', 'warning', 'all'] as const).map((k) => (
                    <button key={k} aria-pressed={issueFilter === k} onClick={() => setIssueFilter(k)}>
                      {k === 'error'
                        ? `Errors ${errors.length}`
                        : k === 'warning'
                          ? `Warnings ${warnings.length}`
                          : 'All'}
                    </button>
                  ))}
                </div>
                <button
                  className="btn btn-sm"
                  disabled={!result.issues.length}
                  onClick={() =>
                    downloadText(
                      'import-issues.csv',
                      toCsv([
                        ['Line', 'Severity', 'Field', 'Value', 'Message'],
                        ...result.issues.map((i) => [i.line, i.severity, i.field, i.value ?? '', i.message]),
                      ]),
                    )
                  }
                >
                  Download issues
                </button>
              </div>
            }
            flush
          >
            {shownIssues.length === 0 ? (
              <Empty title={issueFilter === 'error' ? 'No errors' : 'Nothing to show'}>
                Every row passed this check.
              </Empty>
            ) : (
              <div className="table-wrap" style={{ maxHeight: 460, overflowY: 'auto' }}>
                <table className="data">
                  <thead>
                    <tr>
                      <th className="num">Line</th>
                      <th>Field</th>
                      <th>Value</th>
                      <th>Problem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shownIssues.map((i, n) => (
                      <tr key={`${i.line}-${i.field}-${n}`}>
                        <td className="num mono">{i.line}</td>
                        <td>
                          <span className={`chip ${i.severity === 'error' ? 'st-fail' : 'st-expiring'}`}>
                            {i.field}
                          </span>
                        </td>
                        <td className="mono small">{i.value ?? ''}</td>
                        <td className="small">{i.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
      )}

      {step === 'done' && imported && (
        <Panel title="Import complete">
          <p style={{ marginTop: 0 }}>
            {imported.accepted} devices are now the current snapshot ({longDate(exportDate)}). Every view has
            recomputed.
          </p>
          <div className="row">
            <Link className="btn btn-primary" to="/">
              See the overview
            </Link>
            <Link className="btn" to="/trend">
              See what drifted
            </Link>
            <button className="btn btn-ghost" onClick={restart}>
              Import another file
            </button>
          </div>
        </Panel>
      )}

      <div style={{ height: 12 }} />
      <Panel title="Imported snapshots" meta={`${imports.length}`} flush>
        {imports.length === 0 ? (
          <Empty title="No imports yet">The trend currently shows the 12 seeded weekly syncs.</Empty>
        ) : (
          <table className="data">
            <thead>
              <tr>
                <th>Data as of</th>
                <th>File</th>
                <th className="num">Devices</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {imports.map((x) => (
                <tr key={x.id}>
                  <td className="mono">{x.takenAt}</td>
                  <td>{x.label}</td>
                  <td className="num mono">{x.devices.length}</td>
                  <td className="num">
                    <button
                      className="btn btn-sm btn-ghost"
                      onClick={async () => {
                        await s.deleteSnapshot(x.id);
                        s.toast(`Removed the ${x.takenAt} import.`);
                      }}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
