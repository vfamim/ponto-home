import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LOG_TYPE_LABELS } from '@ponto/shared';
import type { LogType } from '@ponto/shared';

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

  if (!session) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-white">
        <span className="text-emerald-400 font-medium">Carregando sessão...</span>
      </div>
    );
  }

  // Estilos visuais personalizados por tipo de ponto
  const actionStyles: Record<LogType, { gradient: string; shadow: string; border: string; icon: React.ReactNode }> = {
    clock_in: {
      gradient: 'from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400',
      shadow: 'shadow-emerald-500/10 hover:shadow-emerald-500/20',
      border: 'border-emerald-500/20',
      icon: (
        <svg xmlns="http://www.w3.org/2000/svg" className="h-7 w-7 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M11 16l-4-4m0 0l4-4m-4 4h14m-5 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h7a3 3 0 013 3v1" />
        </svg>
      )
    },
    clock_out: {
      gradient: 'from-rose-600 to-red-500 hover:from-rose-500 hover:to-red-400',
      shadow: 'shadow-red-500/10 hover:shadow-red-500/20',
      border: 'border-red-500/20',
      icon: (
        <svg xmlns="http://www.w3.org/2000/svg" className="h-7 w-7 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
        </svg>
      )
    },
    lunch_start: {
      gradient: 'from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300',
      shadow: 'shadow-amber-500/10 hover:shadow-amber-500/20',
      border: 'border-amber-500/20',
      icon: (
        <svg xmlns="http://www.w3.org/2000/svg" className="h-7 w-7 text-slate-950" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364-6.364l-.707.707M6.343 17.657l-.707.707m12.728 0l-.707-.707M6.343 6.343l-.707-.707M12 8a4 4 0 100 8 4 4 0 000-8z" />
        </svg>
      )
    },
    lunch_end: {
      gradient: 'from-sky-600 to-blue-500 hover:from-sky-500 hover:to-blue-400',
      shadow: 'shadow-blue-500/10 hover:shadow-blue-500/20',
      border: 'border-blue-500/20',
      icon: (
        <svg xmlns="http://www.w3.org/2000/svg" className="h-7 w-7 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
        </svg>
      )
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col justify-between py-10 px-6 select-none font-sans text-white">
      {/* Cabeçalho */}
      <div className="flex justify-between items-center mt-2">
        <div>
          <span className="text-xs text-slate-500 font-semibold tracking-wider uppercase block">Trabalhador Ativo</span>
          <h2 className="text-xl font-bold tracking-tight bg-gradient-to-r from-white via-slate-100 to-slate-200 bg-clip-text text-transparent mt-0.5">
            Olá, {session.fullName.split(' ')[0]}!
          </h2>
        </div>
        <div className="w-10 h-10 bg-slate-900 border border-slate-800 rounded-xl flex items-center justify-center">
          <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
          </svg>
        </div>
      </div>

      {/* Grid de Botões de Ponto */}
      <div className="grid grid-cols-1 gap-5 my-auto max-w-sm w-full mx-auto">
        <h3 className="text-slate-400 text-sm font-semibold tracking-wider uppercase text-center mb-1">
          Selecione a ação para registrar
        </h3>

        {(Object.keys(LOG_TYPE_LABELS) as LogType[]).map((type) => {
          const style = actionStyles[type];
          const isLunchStart = type === 'lunch_start';
          return (
            <button
              key={type}
              type="button"
              onClick={() => handleAction(type)}
              className={`w-full py-5 px-6 rounded-2xl bg-gradient-to-tr ${style.gradient} flex items-center justify-between border ${style.border} cursor-pointer active:scale-98 shadow-lg ${style.shadow} transition-all duration-300 group`}
            >
              <div className="text-left">
                <span className={`text-base font-extrabold tracking-wide uppercase ${isLunchStart ? 'text-slate-950' : 'text-white'}`}>
                  {LOG_TYPE_LABELS[type]}
                </span>
                <span className={`text-xs block mt-0.5 ${isLunchStart ? 'text-slate-800' : 'text-slate-300'}`}>
                  Clique para escanear QR Code e GPS
                </span>
              </div>
              <div className={`w-12 h-12 rounded-xl flex items-center justify-center bg-white/10 group-hover:bg-white/20 transition-colors`}>
                {style.icon}
              </div>
            </button>
          );
        })}
      </div>

      {/* Rodapé com botão Sair */}
      <div className="max-w-sm w-full mx-auto mt-6">
        <button
          type="button"
          onClick={handleLogout}
          className="w-full py-4 bg-slate-900/60 border border-slate-800 hover:bg-slate-850 hover:text-red-400/90 text-slate-400 rounded-xl font-bold flex items-center justify-center gap-2 transition-all cursor-pointer hover:border-red-950/20 active:scale-98"
        >
          <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
          </svg>
          Sair da Sessão
        </button>
      </div>
    </div>
  );
}
