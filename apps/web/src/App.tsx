import { BrowserRouter, Routes, Route, NavLink } from 'react-router-dom';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { Icon, type IconName } from '@/components/ui';
import { useAuth } from '@/hooks/useAuth';
import WelcomePage from '@/pages/Welcome';
import LoginPage from '@/pages/Login';
import DashboardPage from '@/pages/Dashboard';
import WorkersPage from '@/pages/Workers';
import TimeLogsPage from '@/pages/TimeLogs';
import NewPasswordPage from '@/pages/NewPassword';
import SettingsPage from '@/pages/Settings';
import WorkerPinLogin from '@/pages/WorkerPinLogin';
import WorkerHome from '@/pages/WorkerHome';
import WorkerClock from '@/pages/WorkerClock';

const SECTIONS: { to: string; icon: IconName; label: string }[] = [
  { to: '/admin', icon: 'home', label: 'Hoje' },
  { to: '/admin/workers', icon: 'people', label: 'Funcionários' },
  { to: '/admin/time-logs', icon: 'list', label: 'Registros' },
  { to: '/admin/settings', icon: 'sliders', label: 'Ajustes' },
];

/** Barra de abas embaixo no celular; menu lateral a partir de 1024 px. */
export function AppLayout() {
  const { signOut } = useAuth();

  return (
    <div className="min-h-dvh lg:flex">
      <nav aria-label="Seções"
        className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] z-10 mx-auto grid max-w-lg grid-cols-4 rounded-[2rem] bg-white p-1.5 shadow-[0_6px_24px_rgb(22_33_27/0.18)] lg:sticky lg:inset-auto lg:top-0 lg:mx-0 lg:flex lg:h-dvh lg:w-62 lg:shrink-0 lg:flex-col lg:gap-1.5 lg:overflow-y-auto lg:rounded-none lg:px-4 lg:py-7 lg:shadow-none">
        <p className="hidden items-center gap-2.5 px-3.5 pb-5 text-xl font-bold text-brand lg:flex">
          <Icon name="clock" className="size-7" />
          Ponto Home
        </p>
        {SECTIONS.map(({ to, icon, label }) => (
          <NavLink key={to} to={to} end={to === '/admin'}
            className={({ isActive }) =>
              `flex min-h-13 min-w-0 flex-col items-center justify-center gap-0.5 rounded-[1.75rem] text-xs font-semibold lg:min-h-12 lg:flex-row lg:justify-start lg:gap-3 lg:rounded-2xl lg:px-3.5 lg:text-[1.0625rem] ${
                isActive ? 'bg-tint text-brand' : 'text-sub hover:bg-ink/4 lg:text-ink'
              }`
            }>
            <Icon name={icon} />
            <span className="max-w-full truncate">{label}</span>
          </NavLink>
        ))}
        <button type="button" onClick={signOut}
          className="mt-6 hidden min-h-12 items-center rounded-2xl px-3.5 font-semibold text-sub hover:bg-ink/4 lg:flex">
          Sair
        </button>
      </nav>
      <main className="safe-top tabbar-gap mx-auto w-full max-w-2xl min-w-0 px-4 lg:mx-0 lg:max-w-6xl lg:flex-1 lg:px-10 lg:pt-9 lg:pb-10">
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/workers/:workerId?" element={<WorkersPage />} />
          <Route path="/time-logs" element={<TimeLogsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Routes>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<WelcomePage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/nova-senha" element={<NewPasswordPage />} />
        <Route
          path="/admin/*"
          element={
            <ProtectedRoute>
              <AppLayout />
            </ProtectedRoute>
          }
        />
        {/* Rotas Publicas dos Funcionarios */}
        <Route path="/worker" element={<WorkerPinLogin />} />
        <Route path="/worker/home" element={<WorkerHome />} />
        <Route path="/worker/clock" element={<WorkerClock />} />
      </Routes>
    </BrowserRouter>
  );
}
