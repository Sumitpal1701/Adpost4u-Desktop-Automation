import { useCallback, useEffect, useState } from 'react';
import { Search, Eye, ExternalLink } from 'lucide-react';
import { call, on } from '../services/api.js';
import { PageHeader, StatusBadge, Pagination, Modal, Empty, Spinner, fmtDate, useToast } from '../components/ui.jsx';

function Detail({ id, onClose }) {
  const [h, setH] = useState(null);
  const [shot, setShot] = useState('');
  useEffect(() => {
    call('history:get', { id }).then(async (d) => {
      setH(d);
      if (d.screenshotPath) call('files:screenshot', { path: d.screenshotPath }).then(setShot).catch(() => {});
    }).catch(onClose);
  }, [id, onClose]);
  if (!h) return <Modal title="Submission" onClose={onClose}><Spinner /></Modal>;
  return (
    <Modal title={h.listingTitle} onClose={onClose} wide>
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-2 text-sm">
          <div><StatusBadge status={h.status} /> <span className="ml-2 text-slate-500">attempt #{h.attempt} · {h.outcome}</span></div>
          <div><span className="text-slate-500">Started:</span> {fmtDate(h.startedAt)}</div>
          <div><span className="text-slate-500">Finished:</span> {fmtDate(h.finishedAt)}</div>
          {h.publishedUrl && <div><a className="inline-flex items-center gap-1 text-brand-600 underline" href={h.publishedUrl} target="_blank" rel="noreferrer">{h.publishedUrl} <ExternalLink size={12} /></a></div>}
          {h.errorMessage && <div className="rounded-lg bg-red-50 p-3 text-red-700 dark:bg-red-500/10 dark:text-red-300">{h.errorStep && <b>{h.errorStep}: </b>}{h.errorMessage}</div>}
          <div className="label mt-3">Website response</div>
          <pre className="max-h-60 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-100 p-3 text-xs dark:bg-slate-800">{h.websiteResponse || '—'}</pre>
        </div>
        <div>
          <div className="label">Screenshot</div>
          {shot ? <img src={shot} alt="Screenshot" className="max-h-[420px] w-full rounded-lg border border-slate-200 object-contain object-top dark:border-slate-700" /> : <div className="text-sm text-slate-500">No screenshot for this attempt.</div>}
        </div>
      </div>
    </Modal>
  );
}

export default function SubmissionHistory() {
  const toast = useToast();
  const [q, setQ] = useState({ search: '', status: '', page: 1 });
  const [data, setData] = useState(null);
  const [view, setView] = useState(null);
  const load = useCallback(async () => {
    try { setData(await call('history:list', { ...q, pageSize: 25 })); } catch (e) { toast(e.message, 'error'); setData({ items: [], total: 0, page: 1, pageSize: 25 }); }
  }, [q, toast]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => on('listings:changed', load), [load]);

  return (
    <>
      <PageHeader title="Submission History" subtitle="Every attempt, including what the website answered." />
      <div className="card">
        <div className="flex flex-wrap gap-3 border-b border-slate-200 p-4 dark:border-slate-800">
          <div className="relative min-w-[240px] flex-1">
            <Search size={16} className="absolute left-3 top-2.5 text-slate-400" />
            <input className="input pl-9" placeholder="Search by title or listing ID…" value={q.search} onChange={(e) => setQ({ ...q, search: e.target.value, page: 1 })} />
          </div>
          <select className="input w-44" value={q.status} onChange={(e) => setQ({ ...q, status: e.target.value, page: 1 })}>
            <option value="">All statuses</option>
            {['Processing', 'Success', 'Failed', 'Skipped'].map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
        {!data ? <Spinner /> : data.items.length === 0 ? <Empty title="No submissions yet" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr>{['Listing', 'Date', 'Attempt', 'Status', 'Website response / error', 'Published URL', ''].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.items.map((h) => (
                  <tr key={h._id}>
                    <td className="td max-w-xs truncate font-medium">{h.listingTitle}</td>
                    <td className="td whitespace-nowrap text-slate-500">{fmtDate(h.startedAt)}</td>
                    <td className="td">#{h.attempt}</td>
                    <td className="td"><StatusBadge status={h.status} /></td>
                    <td className="td max-w-sm truncate text-slate-500">{h.errorMessage || (h.websiteResponse || '').replace(/\n/g, ' · ')}</td>
                    <td className="td max-w-[200px] truncate">{h.publishedUrl ? <a className="text-brand-600 underline" href={h.publishedUrl} target="_blank" rel="noreferrer">{h.publishedUrl}</a> : '—'}</td>
                    <td className="td"><button className="btn-secondary btn-sm" onClick={() => setView(h._id)}><Eye size={14} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > 0 && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => setQ({ ...q, page: p })} />}
      </div>
      {view && <Detail id={view} onClose={() => setView(null)} />}
    </>
  );
}
