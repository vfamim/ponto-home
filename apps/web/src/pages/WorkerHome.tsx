import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LOG_TYPE_COLORS, LOG_TYPE_LABELS, LOG_TYPE_TEXT_COLORS } from '@ponto/shared';
import type { LogType } from '@ponto/shared';
import { Icon, Section, Spinner, ui, type IconName } from '@/components/ui';
import { longDate } from '@/lib/logs';
import { todayInBrasilia } from '@/lib/schedule';

const GROUPS: { title: string; actions: { type: LogType; icon: IconName }[] }[] = [
  { title: 'Trabalho', actions: [{ type: 'clock_in', icon: 'enter' }, { type: 'clock_out', icon: 'exit' }] },
  { title: 'Almoço', actions: [{ type: 'lunch_start', icon: 'fork' }, { type: 'lunch_end', icon: 'back' }] },
];

interface WorkerSession {
  userId: string;
  fullName: string;
  bossId: string;
  pin: string;
}

export default function WorkerHome() {
  const [session, setSession] = useState<WorkerSession | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    const raw = localStorage.getItem('ponto_worker_session');
    if (!raw) {
      navigate('/worker', { replace: true });
      return;
    }
    setSession(JSON.parse(raw) as WorkerSession);
  }, [navigate]);

  const handleAction = (type: LogType) => {
    if ('vibrate' in navigator) {
      navigator.vibrate(25);
    }
    navigate(`/worker/clock?type=${type}`);
  };

  const handleLogout = () => {
    if ('vibrate' in navigator) {
      navigator.vibrate(35);
    }
    localStorage.removeItem('ponto_worker_session');
    navigate('/worker', { replace: true });
  };

  if (!session) return <Spinner />;

  return (
    <main className="safe-top safe-bottom mx-auto flex min-h-dvh max-w-md flex-col gap-6 px-5 select-none">
      <div className="flex items-center justify-between gap-3 text-sub">
        <span>{longDate(todayInBrasilia())}</span>
        <button type="button" onClick={handleLogout} className={`${ui.link} px-2`}>Sair</button>
      </div>
      <div>
        <h1 className={ui.title}>Olá, {session.fullName.split(' ')[0]}</h1>
        <p className="mt-1 text-xl text-sub">O que você vai registrar?</p>
      </div>

      <div className="mt-auto space-y-6">
        {GROUPS.map(({ title, actions }) => (
          <Section key={title} title={title}>
            {/* Com letra muito grande, os botões passam a ocupar a linha toda. */}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3">
              {actions.map(({ type, icon }) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => handleAction(type)}
                  style={{ background: LOG_TYPE_COLORS[type], color: LOG_TYPE_TEXT_COLORS[type] }}
                  className="flex min-h-[clamp(7rem,19dvh,10rem)] flex-col justify-between gap-3 rounded-3xl p-5 text-left text-2xl leading-tight font-bold active:opacity-80"
                >
                  <Icon name={icon} className="size-10" strokeWidth={2.2} />
                  {LOG_TYPE_LABELS[type]}
                </button>
              ))}
            </div>
          </Section>
        ))}
      </div>
    </main>
  );
}
