import { useCallback, useEffect, useState } from 'react';
import { ListChecks, Clock, Loader2, CheckCircle2, XCircle, Percent, Bot, AlertTriangle } from 'lucide-react';
import { call, on } from '../services/api.js';
import { StatCard, StatusBadge, PageHeader, ProgressBar, Empty, fmtDate, Spinner } from '../components/ui.jsx';
import { useAutomationState } from '../hooks/useAutomationState.js';

export default function Dashboard({ go, db }) {
  const [stats, setStats] = useState(null);
  const [recent, setRecent] = useState([]);
  const [error, setError] = useState('');
  const auto = useAutomationState();

  const load = useCallback(async () => {
    try {
      setStats(await call('stats:get'));
      setRecent((await call('history:list', { page: 1, pageSize: 8 })).items);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    load();
    return on('listings:changed', load);
  }, [load, db?.connected]);

  if (error && !stats) return <div className="card p-6 text-sm text-red-600">{error}</div>;
  if (!stats) return <Spinner />;

  const busy = auto && !['idle', 'error'].includes(auto.status);
  return (
    <>
      <PageHeader title="Dashboard" subtitle="Overview of your Excel → MongoDB → Adpost4u pipeline." />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <StatCard icon={ListChecks} label="Total listings" value={stats.total} tone="brand" />
        <StatCard icon={Clock} label="Pending" value={stats.pending} tone="amber" />
        <StatCard icon={Loader2} label="Processing" value={stats.processing} tone="blue" />
        <StatCard icon={CheckCircle2} label="Successful" value={stats.success} tone="green" />
        <StatCard icon={XCircle} label="Failed" value={stats.failed} tone="red" />
        <StatCard icon={Percent} label="Success rate" value={`${stats.successRate}%`} tone="green" hint="successful ÷ (successful + failed)" />
      </div>

      {stats.manualCheck > 0 && (
        <div className="mt-4 flex items-center gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          <AlertTriangle size={16} /> {stats.manualCheck} listing(s) may already be live on Adpost4u. Check the site, then retry from the Listings page.
        </div>
      )}

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="card p-5 xl:col-span-1">
          <div className="mb-3 flex items-center gap-2 font-semibold"><Bot size={18} /> Automation</div>
          <div className="text-sm text-slate-500">Status: <span className="font-medium text-slate-800 dark:text-slate-200">{auto?.status || 'idle'}</span></div>
          {busy && auto.counts.total > 0 && (
            <div className="mt-3">
              <ProgressBar value={(auto.counts.processed / auto.counts.total) * 100} />
              <div className="mt-1 text-xs text-slate-500">{auto.counts.processed} / {auto.counts.total} processed</div>
            </div>
          )}
          <button className="btn-primary mt-4" onClick={() => go('automation')}>Open Automation</button>
          <div className="mt-6">
            <div className="mb-1 flex justify-between text-xs text-slate-500"><span>Completed</span><span>{stats.success + stats.failed} of {stats.total}</span></div>
            <ProgressBar value={stats.total ? ((stats.success + stats.failed) / stats.total) * 100 : 0} tone="bg-emerald-500" />
          </div>
        </div>

        <div className="card xl:col-span-2">
          <div className="border-b border-slate-200 px-5 py-3 font-semibold dark:border-slate-800">Recent submissions</div>
          {recent.length === 0 ? (
            <Empty title="No submissions yet" hint="Import an Excel file, then start the automation." />
          ) : (
            <table className="w-full text-sm">
              <thead><tr><th className="th">Listing</th><th className="th">Status</th><th className="th">When</th></tr></thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {recent.map((h) => (
                  <tr key={h._id}>
                    <td className="td max-w-xs truncate">{h.listingTitle}</td>
                    <td className="td"><StatusBadge status={h.status} /></td>
                    <td className="td text-slate-500">{fmtDate(h.finishedAt || h.startedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </>
  );
}
