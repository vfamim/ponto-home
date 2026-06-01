import { useNavigate } from 'react-router-dom';

export default function WelcomePage() {
  const navigate = useNavigate();

  const handleChoice = (type: 'admin' | 'worker') => {
    // Feedback de vibração sutil se suportado pelo navegador
    if ('vibrate' in navigator) {
      navigator.vibrate(25);
    }
    
    if (type === 'admin') {
      navigate('/admin');
    } else {
      navigate('/worker');
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col justify-between py-12 px-6 font-sans text-white relative overflow-hidden select-none">
      {/* Elementos decorativos de fundo */}
      <div className="absolute top-[-20%] left-[-10%] w-[60%] h-[60%] rounded-full bg-emerald-500/10 blur-[120px] pointer-events-none" />
      <div className="absolute bottom-[-20%] right-[-10%] w-[60%] h-[60%] rounded-full bg-teal-500/10 blur-[120px] pointer-events-none" />

      {/* Cabeçalho */}
      <div className="text-center mt-6 z-10">
        <div className="w-20 h-20 bg-gradient-to-tr from-emerald-500 to-teal-400 rounded-3xl flex items-center justify-center mx-auto shadow-2xl shadow-emerald-500/15 mb-4 border border-emerald-400/20 transform hover:scale-105 transition-all duration-300">
          <svg xmlns="http://www.w3.org/2000/svg" className="h-11 w-11 text-slate-950" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </div>
        <h1 className="text-3xl font-extrabold tracking-tight bg-gradient-to-r from-white via-slate-100 to-slate-350 bg-clip-text text-transparent">
          Ponto Home
        </h1>
        <p className="text-slate-400 text-sm mt-2 max-w-xs mx-auto">
          Controle de ponto eletrônico inteligente e seguro para residências.
        </p>
      </div>

      {/* Opções de Login */}
      <div className="w-full max-w-md mx-auto my-auto py-8 z-10 flex flex-col gap-6">
        <span className="text-center text-xs font-bold uppercase tracking-widest text-slate-500 block mb-2">
          Selecione seu perfil de acesso
        </span>

        {/* Card do Colaborador (Worker) */}
        <button
          type="button"
          onClick={() => handleChoice('worker')}
          className="group w-full bg-slate-900/60 hover:bg-slate-900/90 border border-slate-800 hover:border-emerald-550/40 rounded-3xl p-6 text-left transition-all duration-300 hover:shadow-xl hover:shadow-emerald-950/20 active:scale-[0.99] cursor-pointer flex items-center justify-between"
        >
          <div className="flex items-center gap-5">
            <div className="w-14 h-14 bg-gradient-to-tr from-emerald-500/10 to-teal-400/10 group-hover:from-emerald-500/20 group-hover:to-teal-400/20 border border-emerald-500/20 rounded-2xl flex items-center justify-center transition-all duration-300">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-7 w-7 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z" />
              </svg>
            </div>
            <div>
              <h2 className="text-xl font-bold text-white group-hover:text-emerald-355 transition-colors">
                Portal do Colaborador
              </h2>
              <p className="text-slate-400 text-xs mt-1 leading-relaxed max-w-[240px]">
                Acesse com seu PIN de 4 dígitos para registrar sua jornada diária com GPS.
              </p>
            </div>
          </div>
          <div className="w-8 h-8 rounded-full bg-slate-950 border border-slate-800 flex items-center justify-center transform group-hover:translate-x-1 transition-all duration-300">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
            </svg>
          </div>
        </button>

        {/* Card do Administrador (Boss) */}
        <button
          type="button"
          onClick={() => handleChoice('admin')}
          className="group w-full bg-slate-900/60 hover:bg-slate-900/90 border border-slate-800 hover:border-sky-550/40 rounded-3xl p-6 text-left transition-all duration-300 hover:shadow-xl hover:shadow-sky-950/20 active:scale-[0.99] cursor-pointer flex items-center justify-between"
        >
          <div className="flex items-center gap-5">
            <div className="w-14 h-14 bg-gradient-to-tr from-sky-500/10 to-indigo-400/10 group-hover:from-sky-500/20 group-hover:to-indigo-400/20 border border-sky-500/20 rounded-2xl flex items-center justify-center transition-all duration-300">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-7 w-7 text-sky-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
            </div>
            <div>
              <h2 className="text-xl font-bold text-white group-hover:text-sky-355 transition-colors">
                Área do Administrador
              </h2>
              <p className="text-slate-400 text-xs mt-1 leading-relaxed max-w-[240px]">
                Acesse o painel completo para gerenciar colaboradores, relatórios e configurações.
              </p>
            </div>
          </div>
          <div className="w-8 h-8 rounded-full bg-slate-950 border border-slate-800 flex items-center justify-center transform group-hover:translate-x-1 transition-all duration-300">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 text-sky-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
            </svg>
          </div>
        </button>
      </div>

      {/* Rodapé */}
      <div className="text-center text-xs text-slate-600 mt-6 z-10 leading-relaxed">
        Ponto Home • Respeito e transparência em todas as jornadas.<br />
        Desenvolvido com tecnologia de geolocalização segura.
      </div>
    </div>
  );
}
