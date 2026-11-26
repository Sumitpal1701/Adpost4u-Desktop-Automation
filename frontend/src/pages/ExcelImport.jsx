import { useState } from 'react';
import { Upload, CheckCircle2, AlertTriangle, FileSpreadsheet, Download, Wrench } from 'lucide-react';
import { call } from '../services/api.js';
import { PageHeader, Spinner, useToast } from '../components/ui.jsx';

const EXISTING = { new: 'bg-emerald-50 text-emerald-700', changed: 'bg-amber-50 text-amber-700', unchanged: 'bg-slate-100 text-slate-500' };

export default function ExcelImport({ go }) {
  const toast = useToast();
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState(null);
  const [mapping, setMapping] = useState({});
  const [mode, setMode] = useState('update');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const run = async (fn) => {
    setBusy(true);
    try { await fn(); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };

  const pick = () => run(async () => {
    const f = await call('excel:pick');
    if (!f) return;
    setFileName(f.fileName);
    setResult(null);
    const p = await call('excel:preview', {});
    setPreview(p);
    setMapping(p.mapping);
  });

  const remap = (key, header) => {
    const next = { ...mapping, [key]: header || null };
    setMapping(next);
    run(async () => setPreview(await call('excel:preview', { mapping: next })));
  };

  const template = () => run(async () => {
    const r = await call('excel:template');
    if (r) toast('Template saved', 'success');
  });

  const applyFix = (fix, target) => run(async () => {
    await call('excel:saveAlias', { kind: fix.kind, parent: fix.parent, value: fix.value, target });
    toast(`"${fix.value}" will now be posted as "${target}"`, 'success');
    setPreview(await call('excel:preview', { mapping }));
  });

  const doImport = () => run(async () => {
    const r = await call('excel:import', { mapping, mode });
    setResult(r);
    toast(`Imported: ${r.inserted} new, ${r.updated} updated`, 'success');
    setPreview(await call('excel:preview', { mapping }));
  });

  const s = preview?.summary;
  return (
    <>
      <PageHeader
        title="Excel Import"
        subtitle="Upload an .xlsx or .csv file, check the column mapping, then import into MongoDB."
        actions={<><button className="btn-secondary" onClick={template} disabled={busy}><Download size={16} /> Excel template</button><button className="btn-primary" onClick={pick} disabled={busy}><Upload size={16} /> Choose Excel file</button></>}
      />

      {!preview && !busy && (
        <div className="card flex flex-col items-center gap-3 p-12 text-center text-slate-500">
          <FileSpreadsheet size={40} className="opacity-50" />
          <div className="font-medium">No file selected</div>
          <div className="max-w-md text-sm">Columns such as Title, Description, Category, City, State, Country, Email, Phone, Images and Price are detected automatically. You can fix the mapping after loading. Old <b>.xls</b> files must be re-saved as <b>.xlsx</b> first.</div>
        </div>
      )}
      {busy && <Spinner label="Working…" />}

      {preview && (
        <div className="space-y-5">
          <div className="card p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold">{fileName} <span className="text-sm font-normal text-slate-500">· sheet “{preview.sheetName}”</span></div>
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="rounded-full bg-slate-100 px-2.5 py-1 dark:bg-slate-800">{s.total} rows</span>
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700">{s.valid} valid</span>
                <span className="rounded-full bg-red-50 px-2.5 py-1 text-red-700">{s.invalid} invalid</span>
                <span className="rounded-full bg-blue-50 px-2.5 py-1 text-blue-700">{s.new} new</span>
                <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-700">{s.changed} changed</span>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600 dark:bg-slate-800">{s.unchanged} already imported</span>
              </div>
            </div>
            <div className="label">Column mapping</div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {preview.fields.map((f) => (
                <label key={f.key} className="block">
                  <span className="mb-1 block text-xs text-slate-500">{f.label}{f.required && <span className="text-red-500"> *</span>}</span>
                  <select className="input" value={mapping[f.key] || ''} onChange={(e) => remap(f.key, e.target.value)}>
                    <option value="">— not in file —</option>
                    {preview.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                  </select>
                </label>
              ))}
            </div>
            <p className="mt-2 text-xs text-slate-400">Missing Country / Email / Name / Phone are filled from Settings → Defaults.</p>
          </div>

          {preview.fixes?.length > 0 && (
            <div className="card border-amber-300 p-5 dark:border-amber-500/40">
              <div className="mb-1 flex items-center gap-2 font-semibold"><Wrench size={16} /> Fix categories ({preview.fixes.length})</div>
              <p className="mb-3 text-xs text-slate-500">These Excel values do not exist on Adpost4u. Pick the real category once; it is remembered for every future import (your Excel file is not changed).</p>
              <div className="space-y-2">
                {preview.fixes.map((f) => (
                  <div key={`${f.kind}|${f.parent}|${f.value}`} className="flex flex-wrap items-center gap-3 text-sm">
                    <span className="rounded bg-red-50 px-2 py-1 text-red-700 dark:bg-red-500/10 dark:text-red-300">{f.kind === 'subcategory' ? `${f.parent} › ` : ''}“{f.value}” · {f.count} row(s)</span>
                    <span className="text-slate-400">→</span>
                    <select className="input w-64" defaultValue="" onChange={(e) => e.target.value && applyFix(f, e.target.value)}>
                      <option value="">Choose the correct {f.kind}…</option>
                      {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="card p-5">
            <div className="flex flex-wrap items-center gap-6">
              <div className="text-sm font-semibold">If a listing already exists:</div>
              {[['update', 'Update it with the new data (recommended)'], ['skip', 'Skip it']].map(([val, label]) => (
                <label key={val} className="flex items-center gap-2 text-sm"><input type="radio" checked={mode === val} onChange={() => setMode(val)} /> {label}</label>
              ))}
              <button className="btn-primary ml-auto" disabled={busy || s.valid === 0} onClick={doImport}><CheckCircle2 size={16} /> Import {s.valid} valid record(s)</button>
            </div>
            <p className="mt-2 text-xs text-slate-400">Invalid rows are never imported. Duplicates are detected by title + category + subcategory + city + state.</p>
            {result && (
              <div className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">
                Done: {result.inserted} inserted, {result.updated} updated, {result.unchanged} unchanged, {result.skippedExisting} skipped (already existed), {result.invalid} invalid.{' '}
                <button className="font-semibold underline" onClick={() => go('listings')}>View listings</button>
              </div>
            )}
          </div>

          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr>{['Row', 'Title', 'Category', 'City', 'State', 'Price', 'Email', 'Images', 'In DB', 'Check'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {preview.rows.map((r) => (
                  <tr key={r.excelRow} className={r.valid ? '' : 'bg-red-50/60 dark:bg-red-500/5'}>
                    <td className="td text-slate-500">{r.excelRow}</td>
                    <td className="td max-w-xs truncate">{r.title || '—'}</td>
                    <td className="td">{r.category || '—'}</td>
                    <td className="td">{r.city || '—'}</td>
                    <td className="td">{r.state || '—'}</td>
                    <td className="td">{r.price ?? '—'}</td>
                    <td className="td">{r.email || '—'}</td>
                    <td className="td">{r.images}</td>
                    <td className="td"><span className={`rounded-full px-2 py-0.5 text-xs ${EXISTING[r.existing]}`}>{r.existing}</span></td>
                    <td className="td">
                      {r.valid ? <CheckCircle2 size={16} className="text-emerald-600" /> : (
                        <div className="flex items-start gap-1 text-xs text-red-600"><AlertTriangle size={14} className="mt-0.5 shrink-0" /> {r.issues.join('; ')}</div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {preview.truncated && <div className="p-3 text-xs text-slate-500">Showing the first 1000 rows (all rows are imported).</div>}
          </div>
        </div>
      )}
    </>
  );
}
