import { useEffect, useState } from 'react';
import { Save, FolderOpen, Database, KeyRound, Trash2, CheckCircle2 } from 'lucide-react';
import { call } from '../services/api.js';
import { PageHeader, Field, Spinner, useToast } from '../components/ui.jsx';

function Section({ title, subtitle, children, onSave, saveLabel = 'Save' }) {
  return (
    <div className="card p-5">
      <div className="mb-4"><div className="font-semibold">{title}</div>{subtitle && <div className="text-xs text-slate-500">{subtitle}</div>}</div>
      <div className="grid gap-4 md:grid-cols-2">{children}</div>
      {onSave && <div className="mt-4"><button className="btn-primary" onClick={onSave}><Save size={16} /> {saveLabel}</button></div>}
    </div>
  );
}

export default function Settings() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [s, setS] = useState(null);
  const [selectorsText, setSelectorsText] = useState('{}');
  const [aliasText, setAliasText] = useState('{}');
  const [conn, setConn] = useState({ uri: '', dbName: '' });
  const [cred, setCred] = useState({ username: '', password: '' });

  const load = async () => {
    try {
      const d = await call('settings:get');
      setData(d);
      setS(d.settings);
      setSelectorsText(JSON.stringify(d.settings.selectorOverrides || {}, null, 2));
      setAliasText(JSON.stringify({ categories: d.settings.categoryAliases || {}, subcategories: d.settings.subcategoryAliases || {} }, null, 2));
      setConn({ uri: '', dbName: d.connection.dbName });
      setCred({ username: d.credentials.username || '', password: '' });
    } catch (e) { toast(e.message, 'error'); }
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!s) return <Spinner />;
  const set = (k, conv = (x) => x) => (e) => setS({ ...s, [k]: conv(e.target.type === 'checkbox' ? e.target.checked : e.target.value) });
  const num = (x) => (x === '' ? '' : Number(x));
  const guard = (fn) => async () => { try { await fn(); } catch (e) { toast(e.message, 'error'); } };

  const saveSettings = (keys) => guard(async () => {
    const patch = {};
    keys.forEach((k) => { patch[k] = s[k]; });
    if (keys.includes('selectorOverrides')) {
      try { patch.selectorOverrides = JSON.parse(selectorsText || '{}'); } catch (_) { throw new Error('Selector overrides must be valid JSON.'); }
    }
    if (keys.includes('categoryAliases')) {
      try { const al = JSON.parse(aliasText || '{}'); patch.categoryAliases = al.categories || {}; patch.subcategoryAliases = al.subcategories || {}; } catch (_) { throw new Error('Category aliases must be valid JSON.'); }
    }
    if (keys.includes('successKeywords') && typeof s.successKeywords === 'string') patch.successKeywords = s.successKeywords.split('\n').map((x) => x.trim()).filter(Boolean);
    await call('settings:save', patch);
    toast('Settings saved', 'success');
    load();
  });

  return (
    <>
      <PageHeader title="Settings" subtitle="Connection, login, browser and automation behaviour." />
      <div className="space-y-6">
        <Section title="Database" subtitle={`Current: ${data.connection.uriMasked} · ${data.connection.connected ? 'connected' : 'NOT connected'}`}>
          <Field label="MongoDB address" hint="Leave empty to keep the current address. Credentials are never shown here."><input className="input" placeholder="mongodb://127.0.0.1:27017" value={conn.uri} onChange={(e) => setConn({ ...conn, uri: e.target.value })} /></Field>
          <Field label="Database name"><input className="input" value={conn.dbName} onChange={(e) => setConn({ ...conn, dbName: e.target.value })} /></Field>
          <div className="flex gap-2 md:col-span-2">
            <button className="btn-secondary" onClick={guard(async () => { await call('db:test', conn); toast('Connection works', 'success'); })}><Database size={16} /> Test connection</button>
            <button className="btn-primary" onClick={guard(async () => { await call('db:saveConnection', conn); toast('Saved and connected', 'success'); load(); })}><Save size={16} /> Save & reconnect</button>
          </div>
        </Section>

        <Section title="Website login" subtitle="Credentials are encrypted with Windows secure storage. CAPTCHA/OTP is always left to you." onSave={saveSettings(['baseUrl', 'loginMode'])}>
          <Field label="Website URL"><input className="input" value={s.baseUrl} onChange={set('baseUrl')} /></Field>
          <Field label="Login mode" hint="auto: use saved credentials if any, otherwise wait for you. skip: don't log in."><select className="input" value={s.loginMode} onChange={set('loginMode')}><option value="auto">auto</option><option value="manual">manual</option><option value="skip">skip</option></select></Field>
          <Field label="Username / e-mail"><input className="input" value={cred.username} onChange={(e) => setCred({ ...cred, username: e.target.value })} autoComplete="off" /></Field>
          <Field label="Password" hint={data.credentials.hasCredentials ? `A login is saved (${data.credentials.source}). Enter a new password to replace it.` : 'Nothing saved yet.'}><input className="input" type="password" value={cred.password} onChange={(e) => setCred({ ...cred, password: e.target.value })} autoComplete="new-password" /></Field>
          <div className="flex gap-2 md:col-span-2">
            <button className="btn-secondary" onClick={guard(async () => { await call('settings:saveCredentials', cred); toast('Credentials saved securely', 'success'); load(); })}><KeyRound size={16} /> Save credentials</button>
            {data.credentials.hasCredentials && <button className="btn-secondary text-red-600" onClick={guard(async () => { await call('settings:clearCredentials'); toast('Credentials removed', 'success'); load(); })}><Trash2 size={16} /> Remove</button>}
          </div>
        </Section>

        <Section title="Browser" onSave={saveSettings(['headless', 'slowMoMs', 'navTimeoutMs', 'actionTimeoutMs', 'loginTimeoutSec', 'captchaTimeoutSec'])}>
          <label className="flex items-center gap-2 text-sm md:col-span-2"><input type="checkbox" checked={s.headless} onChange={set('headless')} /> Run headless (no visible window). Not recommended: you cannot solve CAPTCHAs or log in manually.</label>
          <Field label="Slow motion (ms per action)"><input className="input" type="number" value={s.slowMoMs} onChange={set('slowMoMs', num)} /></Field>
          <Field label="Page load timeout (ms)"><input className="input" type="number" value={s.navTimeoutMs} onChange={set('navTimeoutMs', num)} /></Field>
          <Field label="Action timeout (ms)"><input className="input" type="number" value={s.actionTimeoutMs} onChange={set('actionTimeoutMs', num)} /></Field>
          <Field label="Wait for manual login (seconds)"><input className="input" type="number" value={s.loginTimeoutSec} onChange={set('loginTimeoutSec', num)} /></Field>
          <Field label="Wait for you to solve reCAPTCHA (seconds)" hint="If it runs out, the run pauses (nothing is posted)."><input className="input" type="number" value={s.captchaTimeoutSec} onChange={set('captchaTimeoutSec', num)} /></Field>
        </Section>

        <Section title="Automation & retries" onSave={saveSettings(['delayBetweenListingsSec', 'maxRetries', 'retryDelaySec', 'imageDirectory', 'imageVerifyMode', 'imageTimeoutSec'])}>
          <Field label="Delay between listings (seconds, min 5)" hint="Keep this generous to respect the website's rate limits."><input className="input" type="number" value={s.delayBetweenListingsSec} onChange={set('delayBetweenListingsSec', num)} /></Field>
          <Field label="Automatic retries per listing"><input className="input" type="number" value={s.maxRetries} onChange={set('maxRetries', num)} /></Field>
          <Field label="Retry delay (seconds)"><input className="input" type="number" value={s.retryDelaySec} onChange={set('retryDelaySec', num)} /></Field>
          <Field label="Image upload wait (seconds)"><input className="input" type="number" value={s.imageTimeoutSec} onChange={set('imageTimeoutSec', num)} /></Field>
          <Field label="Image directory" hint="Folder containing the image files named in your Excel “Images” column.">
            <div className="flex gap-2"><input className="input" value={s.imageDirectory} onChange={set('imageDirectory')} /><button className="btn-secondary" onClick={guard(async () => { const p = await call('dialog:pickDirectory'); if (p) setS({ ...s, imageDirectory: p }); })}><FolderOpen size={16} /></button></div>
          </Field>
          <Field label="Image verification" hint="strict: a listing fails if uploads can't be confirmed (safest)."><select className="input" value={s.imageVerifyMode} onChange={set('imageVerifyMode')}><option value="strict">strict</option><option value="lenient">lenient</option></select></Field>
        </Section>

        <Section title="Defaults for missing Excel columns" subtitle="Used when your file has no such column or the cell is empty." onSave={saveSettings(['defaultCountry', 'defaultName', 'defaultEmail', 'defaultPhone', 'defaultCurrency', 'showEmail', 'appendWebsite', 'appendPhone'])}>
          <Field label="Country"><input className="input" value={s.defaultCountry} onChange={set('defaultCountry')} /></Field>
          <Field label="Contact name"><input className="input" value={s.defaultName} onChange={set('defaultName')} /></Field>
          <Field label="Contact e-mail"><input className="input" value={s.defaultEmail} onChange={set('defaultEmail')} /></Field>
          <Field label="Phone"><input className="input" value={s.defaultPhone} onChange={set('defaultPhone')} /></Field>
          <Field label="Currency symbol"><input className="input" value={s.defaultCurrency} onChange={set('defaultCurrency')} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={s.showEmail} onChange={set('showEmail')} /> Show e-mail on the listing page</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={s.appendWebsite} onChange={set('appendWebsite')} /> Add “Visit: website” to the description (form has no website field)</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={s.appendPhone} onChange={set('appendPhone')} /> Add “Contact: phone” to the description when the form has no phone field</label>
        </Section>

        <Section title="Advanced: result detection & selectors" subtitle="Use Automation → Inspect form to see the real field names, then override only what is wrong." onSave={saveSettings(['successKeywords', 'selectorOverrides', 'categoryAliases'])}>
          <div className="md:col-span-2"><Field label="Success message keywords (one per line)"><textarea className="input" rows={4} value={Array.isArray(s.successKeywords) ? s.successKeywords.join('\n') : s.successKeywords} onChange={(e) => setS({ ...s, successKeywords: e.target.value })} /></Field></div>
          <div className="md:col-span-2"><Field label="Category aliases (JSON)" hint='Excel text → site label, keys in lowercase letters/numbers only. Easier: use “Fix categories” on the Excel Import page.'><textarea className="input font-mono text-xs" rows={5} value={aliasText} onChange={(e) => setAliasText(e.target.value)} /></Field></div>
          <div className="md:col-span-2"><Field label="Selector overrides (JSON)" hint='Example: { "form": { "title": ["#my-title"], "fileInput": ["input.upload"] } }. Sections: login, form, result.'><textarea className="input font-mono text-xs" rows={8} value={selectorsText} onChange={(e) => setSelectorsText(e.target.value)} /></Field></div>
        </Section>
      </div>
    </>
  );
}
