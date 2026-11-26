import { useCallback, useEffect, useState } from 'react';
import { LayoutDashboard, FileSpreadsheet, ListChecks, Bot, History as HistoryIcon, Settings as SettingsIcon } from 'lucide-react';
import MainLayout from './layouts/MainLayout.jsx';
import { ToastProvider } from './components/ui.jsx';
import { call, on } from './services/api.js';
import Dashboard from './pages/Dashboard.jsx';
import ExcelImport from './pages/ExcelImport.jsx';
import Listings from './pages/Listings.jsx';
import Automation from './pages/Automation.jsx';
import SubmissionHistory from './pages/SubmissionHistory.jsx';
import Settings from './pages/Settings.jsx';

const PAGES = {
  dashboard: { label: 'Dashboard', icon: LayoutDashboard, component: Dashboard },
  import: { label: 'Excel Import', icon: FileSpreadsheet, component: ExcelImport },
  listings: { label: 'Listings', icon: ListChecks, component: Listings },
  automation: { label: 'Automation', icon: Bot, component: Automation },
  history: { label: 'Submission History', icon: HistoryIcon, component: SubmissionHistory },
  settings: { label: 'Settings', icon: SettingsIcon, component: Settings },
};

export default function App() {
  const [page, setPage] = useState('dashboard');
  const [db, setDb] = useState(null);
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'light');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('theme', theme);
  }, [theme]);

  const refreshDb = useCallback(() => call('db:status').then(setDb).catch(() => {}), []);
  useEffect(() => {
    refreshDb();
    const timer = setInterval(refreshDb, 5000);
    const off = on('db:changed', refreshDb);
    return () => { clearInterval(timer); off(); };
  }, [refreshDb]);

  const Page = PAGES[page].component;
  return (
    <ToastProvider>
      <MainLayout pages={PAGES} current={page} onNavigate={setPage} theme={theme} onToggleTheme={() => setTheme(theme === 'dark' ? 'light' : 'dark')} db={db}>
        <Page go={setPage} db={db} />
      </MainLayout>
    </ToastProvider>
  );
}
