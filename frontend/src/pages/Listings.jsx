import { useCallback, useEffect, useState } from 'react';
import { Search, Eye, Pencil, Trash2, RotateCcw, ExternalLink, AlertTriangle } from 'lucide-react';
import { call, on } from '../services/api.js';
import { PageHeader, StatusBadge, Pagination, Modal, Empty, Spinner, Field, useToast, fmtDate } from '../components/ui.jsx';

const STATUSES = ['Pending', 'Processing', 'Success', 'Failed', 'Skipped'];

function Detail({ id, onClose }) {
  const [data, setData] = useState(null);
  useEffect(() => { call('listings:get', { id }).then(setData).catch(() => onClose()); }, [id, onClose]);
  if (!data) return <Modal title="Listing" onClose={onClose}><Spinner /></Modal>;
  const l = data.listing;
  const row = (k, val) => (
    <div className="grid grid-cols-3 gap-2 border-b border-slate-100 py-2 text-sm dark:border-slate-800"><div className="text-slate-500">{k}</div><div className="col-span-2 break-words">{val || '—'}</div></div>
  );
  return (
    <Modal title={l.title} onClose={onClose} wide>
      <div className="grid gap-6 md:grid-cols-2">
        <div>
          {row('Listing ID', l.listingId)}{row('Excel row', l.excelRow)}{row('Status', <StatusBadge status={l.status} />)}
          {row('Category', [l.category, l.subcategory].filter(Boolean).join(' › '))}{row('Price', l.price != null ? `${l.currency || ''} ${l.price}` : '')}
          {row('Location', [l.location?.cityArea, l.location?.city, l.location?.state, l.location?.country].filter(Boolean).join(', '))}
          {row('Address', l.location?.address)}{row('Contact', [l.contact?.name, l.contact?.email, l.contact?.phone].filter(Boolean).join(' · '))}
          {row('Images', (l.imagePaths || []).join(', '))}{row('Retries', l.retryCount)}{row('Last submission', fmtDate(l.lastSubmissionAt))}
          {row('Published URL', l.publishedUrl && <a className="inline-flex items-center gap-1 text-brand-600 underline" href={l.publishedUrl} target="_blank" rel="noreferrer">{l.publishedUrl}<ExternalLink size={12} /></a>)}
        </div>
        <div>
          <div className="label">Description</div>
          <p className="mb-4 whitespace-pre-wrap text-sm">{l.description}</p>
          {l.errorMessage && <div className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">{l.errorMessage}</div>}
          {l.websiteResponse && (<><div className="label">Last website response</div><pre className="mb-3 max-h-40 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-100 p-3 text-xs dark:bg-slate-800">{l.websiteResponse}</pre></>)}
          <div className="label">Attempts</div>
          {data.history.length === 0 ? <div className="text-sm text-slate-500">None yet.</div> : (
            <ul className="space-y-1 text-sm">{data.history.map((h) => <li key={h._id} className="flex items-center gap-2"><StatusBadge status={h.status} /> <span className="text-slate-500">#{h.attempt} · {fmtDate(h.startedAt)}</span></li>)}</ul>
          )}
        </div>
      </div>
    </Modal>
  );
}

function Edit({ id, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState(null);
  useEffect(() => {
    call('listings:get', { id }).then(({ listing: l }) => setF({
      title: l.title || '', description: l.description || '', category: l.category || '', subcategory: l.subcategory || '',
      price: l.price ?? '', currency: l.currency || '', country: l.location?.country || '', state: l.location?.state || '',
      city: l.location?.city || '', cityArea: l.location?.cityArea || '', address: l.location?.address || '',
      name: l.contact?.name || '', email: l.contact?.email || '', phone: l.contact?.phone || '', websiteUrl: l.websiteUrl || '',
      images: (l.imagePaths || []).join('\n'), status: l.status,
    })).catch(onClose);
  }, [id, onClose]);
  if (!f) return <Modal title="Edit listing" onClose={onClose}><Spinner /></Modal>;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const input = (k, label, extra = {}) => <Field label={label}><input className="input" value={f[k]} onChange={set(k)} {...extra} /></Field>;
  const save = async () => {
    try {
      const patch = {
        title: f.title, description: f.description, category: f.category, subcategory: f.subcategory, price: f.price, currency: f.currency, websiteUrl: f.websiteUrl,
        location: { country: f.country, state: f.state, city: f.city, cityArea: f.cityArea, address: f.address },
        contact: { name: f.name, email: f.email, phone: f.phone },
        imagePaths: f.images.split('\n').map((s) => s.trim()).filter(Boolean),
      };
      if (['Pending', 'Skipped'].includes(f.status)) patch.status = f.status;
      await call('listings:update', { id, patch });
      toast('Listing saved', 'success');
      onSaved();
    } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Modal title="Edit listing" onClose={onClose} wide footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={save}>Save</button></>}>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="md:col-span-2">{input('title', 'Title')}</div>
        <div className="md:col-span-2"><Field label="Description"><textarea className="input" rows={5} value={f.description} onChange={set('description')} /></Field></div>
        {input('category', 'Category')}{input('subcategory', 'Subcategory')}
        {input('price', 'Price', { type: 'number', min: 0 })}{input('currency', 'Currency')}
        {input('country', 'Country')}{input('state', 'State / Region')}{input('city', 'City')}{input('cityArea', 'City area')}
        <div className="md:col-span-2">{input('address', 'Address')}</div>
        {input('name', 'Contact name')}{input('email', 'Email', { type: 'email' })}{input('phone', 'Phone')}{input('websiteUrl', 'Website URL')}
        <div className="md:col-span-2"><Field label="Images (one per line)"><textarea className="input" rows={3} value={f.images} onChange={set('images')} /></Field></div>
        {['Pending', 'Skipped'].includes(f.status) && (
          <Field label="Status"><select className="input" value={f.status} onChange={set('status')}><option>Pending</option><option>Skipped</option></select></Field>
        )}
      </div>
    </Modal>
  );
}

export default function Listings() {
  const toast = useToast();
  const [q, setQ] = useState({ search: '', status: '', page: 1 });
  const [data, setData] = useState(null);
  const [view, setView] = useState(null);
  const [edit, setEdit] = useState(null);

  const load = useCallback(async () => {
    try { setData(await call('listings:list', { ...q, pageSize: 25 })); } catch (e) { toast(e.message, 'error'); setData({ items: [], total: 0, page: 1, pageSize: 25 }); }
  }, [q, toast]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => on('listings:changed', load), [load]);

  const retry = async (l) => {
    let confirm = false;
    if (l.needsManualCheck) {
      if (!window.confirm('This listing may ALREADY be live on Adpost4u.\n\nOpen the site and check first. Retrying could create a duplicate ad.\n\nRetry anyway?')) return;
      confirm = true;
    }
    try { await call('listings:retry', { id: l._id, confirm }); toast('Listing queued for retry', 'success'); load(); } catch (e) { toast(e.message, 'error'); }
  };
  const remove = async (l) => {
    if (!window.confirm(`Delete “${l.title}”? This cannot be undone.`)) return;
    try { await call('listings:delete', { id: l._id }); toast('Deleted', 'success'); load(); } catch (e) { toast(e.message, 'error'); }
  };
  const deleteUnposted = async () => {
    if (!window.confirm('Delete ALL listings that are not Success (Pending, Failed, Skipped)?\n\nPublished (Success) listings are kept. You can import the Excel again afterwards.')) return;
    try { const r = await call('listings:deleteUnposted'); toast(`${r.deleted} listing(s) deleted`, 'success'); load(); } catch (e) { toast(e.message, 'error'); }
  };
  const retryAll = async (includeFlagged = false) => {
    if (includeFlagged && !window.confirm('This re-queues failed listings that are flagged “may already be live” too.\n\nOnly do this if you checked Adpost4u and they are NOT posted (or they failed because of an older bug). Continue?')) return;
    try { const r = await call('listings:retryAllFailed', { includeFlagged }); toast(`${r.requeued} failed listing(s) queued again`, 'success'); load(); } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <>
      <PageHeader title="Listings" subtitle="Everything imported from Excel. Edit, retry or delete before running the automation." actions={<><button className="btn-secondary" onClick={() => retryAll(false)}><RotateCcw size={16} /> Retry all failed</button><button className="btn-secondary" onClick={() => retryAll(true)}><AlertTriangle size={16} /> Retry flagged too</button><button className="btn-secondary text-red-600" onClick={deleteUnposted}><Trash2 size={16} /> Delete all unposted</button></>} />
      <div className="card">
        <div className="flex flex-wrap gap-3 border-b border-slate-200 p-4 dark:border-slate-800">
          <div className="relative min-w-[240px] flex-1">
            <Search size={16} className="absolute left-3 top-2.5 text-slate-400" />
            <input className="input pl-9" placeholder="Search title, ID, category, city, email…" value={q.search} onChange={(e) => setQ({ ...q, search: e.target.value, page: 1 })} />
          </div>
          <select className="input w-44" value={q.status} onChange={(e) => setQ({ ...q, status: e.target.value, page: 1 })}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
        {!data ? <Spinner /> : data.items.length === 0 ? <Empty title="No listings found" hint="Import an Excel file or change the filters." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr>{['Row', 'Title', 'Category', 'City', 'Price', 'Status', 'Retries', ''].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.items.map((l) => (
                  <tr key={l._id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="td text-slate-500">{l.excelRow}</td>
                    <td className="td max-w-sm"><div className="truncate font-medium">{l.title}</div>{l.errorMessage && <div className="truncate text-xs text-red-600">{l.errorMessage}</div>}</td>
                    <td className="td">{[l.category, l.subcategory].filter(Boolean).join(' › ')}</td>
                    <td className="td">{l.location?.city}</td>
                    <td className="td">{l.price ?? '—'}</td>
                    <td className="td"><div className="flex items-center gap-1"><StatusBadge status={l.status} />{l.needsManualCheck && <span title="Check Adpost4u manually"><AlertTriangle size={14} className="text-amber-500" /></span>}</div></td>
                    <td className="td">{l.retryCount}</td>
                    <td className="td">
                      <div className="flex justify-end gap-1">
                        <button className="btn-secondary btn-sm" title="View" onClick={() => setView(l._id)}><Eye size={14} /></button>
                        <button className="btn-secondary btn-sm" title="Edit" disabled={l.status === 'Processing'} onClick={() => setEdit(l._id)}><Pencil size={14} /></button>
                        {['Failed', 'Skipped'].includes(l.status) && <button className="btn-secondary btn-sm" title="Retry" onClick={() => retry(l)}><RotateCcw size={14} /></button>}
                        <button className="btn-secondary btn-sm text-red-600" title="Delete" disabled={l.status === 'Processing'} onClick={() => remove(l)}><Trash2 size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > 0 && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => setQ({ ...q, page: p })} />}
      </div>
      {view && <Detail id={view} onClose={() => setView(null)} />}
      {edit && <Edit id={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </>
  );
}
