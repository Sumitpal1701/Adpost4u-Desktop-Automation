import { useEffect, useRef, useState } from 'react';
import { Play, Pause, Square, Search, Globe, CircleDot, FolderOpen, Zap, RefreshCw } from 'lucide-react';
import { call, on } from '../services/api.js';
import { PageHeader, ProgressBar, useToast, fmtDate } from '../components/ui.jsx';
import { useAutomationState } from '../hooks/useAutomationState.js';

const LEVEL = { info: 'text-slate-300', warn: 'text-amber-300', error: 'text-red-400', success: 'text-emerald-400' };
const STATUS_TEXT = {
  idle: 'Idle', starting: 'Starting…', 'waiting-login': 'Waiting for you to log in', 'waiting-captcha': 'Waiting for you to solve the reCAPTCHA', running: 'Running', paused: 'Paused', stopping: 'Stopping…', error: 'Stopped with an error',
};

export default function Automation() {
  const toast = useToast();
  const state = useAutomationState();
  const [logs, setLogs] = useState([]);
  const [busy, setBusy] = useState(false);
  const [inspection, setInspection] = useState(null);
  const [cats, setCats] = useState(null);
  const box = useRef(null);

  useEffect(() => {
    call('logs:list', { limit: 150 }).then(setLogs).catch(() => {});
    return on('automation:log', (e) => setLogs((x) => [...x.slice(-499), e]));
  }, []);
  const loadCats = () => call('categories:get').then(setCats).catch(() => {});
  useEffect(() => { loadCats(); }, []);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [logs]);

  const act = async (channel, payload, okMsg) => {
    setBusy(true);
    try { const r = await call(channel, payload); if (okMsg) toast(okMsg, 'success'); return r; } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };

  const status = state?.status || 'idle';
  const idle = ['idle', 'error'].includes(status);
  const active = !idle;
  const c = state?.counts || { total: 0, processed: 0, success: 0, failed: 0 };
  const pct = c.total ? (c.processed / c.total) * 100 : 0;

  const syncCats = async () => {
    const r = await act('categories:sync', {}, 'Categories synced');
    if (r) loadCats();
  };

  const inspect = async () => {
    const r = await act('automation:inspect', {});
    if (r) setInspection(r);
  };

  return (
    <>
      <PageHeader title="Automation" subtitle="Controls the Playwright browser that fills and submits your listings." />
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-1">
          <div className="card p-5">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold"><CircleDot size={16} className={active ? 'text-emerald-500' : 'text-slate-400'} /> {STATUS_TEXT[status]}</div>
              <span className="flex items-center gap-1 text-xs text-slate-500"><Globe size={14} /> Browser: {state?.browser || 'closed'}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" disabled={busy || active} onClick={() => act('automation:start', {})}><Play size={16} /> Start</button>
              {state?.paused
                ? <button className="btn-secondary" onClick={() => act('automation:resume')}><Play size={16} /> Resume</button>
                : <button className="btn-secondary" disabled={!['running'].includes(status)} onClick={() => act('automation:pause')}><Pause size={16} /> Pause</button>}
              <button className="btn-secondary" disabled={!active || status === 'stopping'} onClick={() => act('automation:stop', {})}><Square size={16} /> Stop</button>
            </div>
            {active && <button className="mt-3 text-xs text-red-600 underline" onClick={() => window.confirm('Force stop closes the browser immediately. A listing being submitted right now will be flagged for a manual check. Continue?') && act('automation:stop', { force: true })}>Force stop (close browser now)</button>}
            {state?.message && <div className="mt-4 rounded-lg bg-slate-100 p-3 text-sm dark:bg-slate-800">{state.message}</div>}
            <p className="mt-4 text-xs text-slate-400">The site has a reCAPTCHA: for every listing the form is filled automatically, then you tick “I’m not a robot” and Publish is clicked for you. Stop finishes the current listing first. Pause takes effect between listings. Start only processes <b>Pending</b> listings.</p>
          </div>

          <div className="card p-5">
            <div className="mb-3 font-semibold">Progress</div>
            <ProgressBar value={pct} />
            <div className="mt-2 flex justify-between text-sm text-slate-500"><span>{c.processed} / {c.total} processed</span><span>{Math.round(pct)}%</span></div>
            <div className="mt-3 grid grid-cols-2 gap-3 text-center text-sm">
              <div className="rounded-lg bg-emerald-50 p-2 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"><div className="text-lg font-semibold">{c.success}</div>succeeded</div>
              <div className="rounded-lg bg-red-50 p-2 text-red-700 dark:bg-red-500/10 dark:text-red-300"><div className="text-lg font-semibold">{c.failed}</div>failed</div>
            </div>
            {state?.current && (
              <div className="mt-4 border-t border-slate-200 pt-3 text-sm dark:border-slate-800">
                <div className="label">Current listing</div>
                <div className="font-medium">{state.current.title}</div>
                <div className="text-xs text-slate-500">{state.current.listingId} · attempt {state.current.attempt} · {state.current.step}</div>
              </div>
            )}
          </div>

          <div className="card p-5">
            <div className="mb-1 flex items-center gap-2 font-semibold"><RefreshCw size={16} /> Site categories</div>
            <p className="mb-3 text-xs text-slate-500">Reads every category and its subcategories from the live form so Excel rows are checked against them. Run this once (and again if the site changes).</p>
            <button className="btn-secondary" disabled={busy || active} onClick={syncCats}><RefreshCw size={16} /> Sync categories</button>
            {cats && (
              <div className="mt-3 text-xs text-slate-500">
                {Object.keys(cats.tree).length} categories · {Object.values(cats.tree).reduce((n, a) => n + a.length, 0)} subcategories ·{' '}
                {cats.syncedAt ? `synced ${fmtDate(cats.syncedAt)}` : 'built-in list (from the site home page). Sync to refresh it.'}
              </div>
            )}
          </div>

          <div className="card p-5">
            <div className="mb-1 flex items-center gap-2 font-semibold"><Zap size={16} /> First-time setup helper</div>
            <p className="mb-3 text-xs text-slate-500">Opens the real posting form and saves a report of every field name (plus a screenshot). Use it to verify or correct selectors in Settings.</p>
            <button className="btn-secondary" disabled={busy || active} onClick={inspect}><Search size={16} /> Inspect form</button>
            {inspection && (
              <div className="mt-3 space-y-1 text-xs text-slate-500">
                <div>Found {inspection.controlCount} form controls.</div>
                <button className="inline-flex items-center gap-1 text-brand-600 underline" onClick={() => call('files:reveal', { path: inspection.file })}><FolderOpen size={12} /> Show report file</button>
              </div>
            )}
          </div>
        </div>

        <div className="card flex h-[640px] flex-col xl:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-800">
            <div className="font-semibold">Activity log</div>
            <button className="text-xs text-slate-500 underline" onClick={() => setLogs([])}>Clear view</button>
          </div>
          <div ref={box} className="flex-1 overflow-y-auto rounded-b-xl bg-slate-950 p-4 font-mono text-xs leading-relaxed">
            {logs.length === 0 && <div className="text-slate-500">No activity yet.</div>}
            {logs.map((l, i) => (
              <div key={i} className={LEVEL[l.level] || 'text-slate-300'}>
                <span className="text-slate-500">{new Date(l.timestamp).toLocaleTimeString()}</span> {l.listingId && <span className="text-slate-500">[{l.listingId}]</span>} {l.message}
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
