import { Moon, Sun, Database, AlertTriangle } from 'lucide-react';

export default function MainLayout({ pages, current, onNavigate, theme, onToggleTheme, db, children }) {
  return (
    <div className="flex h-full">
      <aside className="flex w-60 shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 font-bold text-white">A4</div>
          <div className="leading-tight">
            <div className="text-sm font-semibold">Adpost4u</div>
            <div className="text-xs text-slate-500">Desktop Automation</div>
          </div>
        </div>
        <nav className="flex-1 space-y-1 px-3">
          {Object.entries(pages).map(([key, { label, icon: Icon }]) => (
            <button
              key={key}
              onClick={() => onNavigate(key)}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                current === key
                  ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-100'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
              }`}
            >
              <Icon size={18} /> {label}
            </button>
          ))}
        </nav>
        <div className="space-y-2 border-t border-slate-200 p-3 dark:border-slate-800">
          <div className="flex items-center gap-2 px-2 text-xs text-slate-500">
            <Database size={14} />
            <span className={`h-2 w-2 rounded-full ${db?.connected ? 'bg-emerald-500' : 'bg-red-500'}`} />
            {db?.connected ? `MongoDB · ${db.dbName}` : 'MongoDB disconnected'}
          </div>
          <button onClick={onToggleTheme} className="btn-secondary w-full">
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />} {theme === 'dark' ? 'Light theme' : 'Dark theme'}
          </button>
        </div>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {db && !db.connected && (
          <div className="flex items-center gap-2 bg-red-50 px-6 py-2.5 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">
            <AlertTriangle size={16} /> The database is not connected. Make sure the MongoDB service is running, then check{' '}
            <button className="font-semibold underline" onClick={() => onNavigate('settings')}>Settings → Database</button>.
          </div>
        )}
        <div className="flex-1 overflow-y-auto p-6 lg:p-8">{children}</div>
      </main>
    </div>
  );
}
