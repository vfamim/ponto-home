import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';

export default function WorkerPinLogin() {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  // Redireciona se o funcionário já tiver uma sessão válida ativa
  useEffect(() => {
    const session = localStorage.getItem('ponto_worker_session');
    if (session) {
      navigate('/worker/home', { replace: true });
    }
  }, [navigate]);

  const handleKeyPress = (num: string) => {
    if (loading) return;
    setError(null);
    
    // Feedback tátil simulado no navegador (se disponível)
    if ('vibrate' in navigator) {
      navigator.vibrate(20);
    }

    if (pin.length < 4) {
      const nextPin = pin + num;
      setPin(nextPin);
      
      // Quando completar 4 dígitos, valida automaticamente
      if (nextPin.length === 4) {
        verifyWorkerPin(nextPin);
      }
    }
  };

  const handleBackspace = () => {
    if (loading) return;
    setError(null);
    if ('vibrate' in navigator) {
      navigator.vibrate(15);
    }
    setPin(pin.slice(0, -1));
  };

  const handleClear = () => {
    if (loading) return;
    setError(null);
    if ('vibrate' in navigator) {
      navigator.vibrate(30);
    }
    setPin('');
  };

  const verifyWorkerPin = async (completedPin: string) => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: rpcError } = await supabase.rpc('verify_pin', {
        input_pin: completedPin,
      });

      if (rpcError) {
        throw new Error(rpcError.message);
      }

      const result = data as { user_id: string; full_name: string; boss_id: string }[] | null;

      if (!result || result.length === 0) {
        throw new Error('PIN inválido');
      }

      const sessionData = {
        userId: result[0].user_id,
        fullName: result[0].full_name,
        bossId: result[0].boss_id,
        pin: completedPin,
      };

      localStorage.setItem('ponto_worker_session', JSON.stringify(sessionData));
      
      // Delay sutil para feedback visual do check do PIN
      setTimeout(() => {
        navigate('/worker/home');
      }, 300);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Falha na conexão';
      setError(message);
      setPin(''); // Reseta o PIN em caso de erro
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-between py-12 px-4 select-none font-sans text-white">
      {/* Topo / Logo */}
      <div className="text-center mt-4">
        <div className="w-16 h-16 bg-gradient-to-tr from-emerald-500 to-teal-400 rounded-2xl flex items-center justify-center mx-auto shadow-lg shadow-emerald-500/20 mb-3 animate-pulse">
          <svg xmlns="http://www.w3.org/2000/svg" className="h-9 w-9 text-slate-950" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </div>
        <h1 className="text-2xl font-bold tracking-tight bg-gradient-to-r from-white via-slate-100 to-slate-300 bg-clip-text text-transparent">Ponto Home</h1>
        <p className="text-slate-400 text-sm mt-1">Insira seu PIN de acesso rápido</p>
      </div>

      {/* Visor do PIN */}
      <div className="w-full max-w-xs flex flex-col items-center gap-6 my-auto">
        <div className="flex gap-4 justify-center items-center h-16">
          {[0, 1, 2, 3].map((index) => {
            const filled = pin.length > index;
            return (
              <div
                key={index}
                className={`w-4 h-4 rounded-full transition-all duration-300 ${
                  filled
                    ? 'bg-emerald-400 shadow-md shadow-emerald-400/50 scale-125'
                    : 'bg-slate-800 border border-slate-700'
                }`}
              />
            );
          })}
        </div>

        {/* Mensagens de Status */}
        <div className="h-6 text-center text-sm">
          {loading && <span className="text-emerald-400 font-medium">Validando PIN...</span>}
          {error && <span className="text-red-400 font-semibold animate-bounce">{error}</span>}
        </div>

        {/* Teclado Numérico */}
        <div className="grid grid-cols-3 gap-y-4 gap-x-6 w-full px-2">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
            <button
              key={num}
              type="button"
              onClick={() => handleKeyPress(num)}
              disabled={loading}
              className="w-16 h-16 rounded-full bg-slate-900/60 border border-slate-800 text-2xl font-bold flex items-center justify-center mx-auto hover:bg-slate-800/80 active:scale-95 active:bg-slate-700 transition-all cursor-pointer shadow-sm hover:border-slate-700 disabled:opacity-50"
            >
              {num}
            </button>
          ))}
          
          {/* Botão Limpar (C) */}
          <button
            type="button"
            onClick={handleClear}
            disabled={loading}
            className="w-16 h-16 rounded-full text-slate-400 text-lg font-bold flex items-center justify-center mx-auto hover:text-white active:scale-95 transition-all cursor-pointer disabled:opacity-50"
          >
            C
          </button>

          {/* Botão 0 */}
          <button
            key="0"
            type="button"
            onClick={() => handleKeyPress('0')}
            disabled={loading}
            className="w-16 h-16 rounded-full bg-slate-900/60 border border-slate-800 text-2xl font-bold flex items-center justify-center mx-auto hover:bg-slate-800/80 active:scale-95 active:bg-slate-700 transition-all cursor-pointer shadow-sm disabled:opacity-50"
          >
            0
          </button>

          {/* Botão Backspace */}
          <button
            type="button"
            onClick={handleBackspace}
            disabled={loading}
            className="w-16 h-16 rounded-full text-slate-400 flex items-center justify-center mx-auto hover:text-white active:scale-95 transition-all cursor-pointer disabled:opacity-50"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2M3 12l6.414 6.414a2 2 0 001.414.586H19a2 2 0 002-2V7a2 2 0 00-2-2h-8.172a2 2 0 00-1.414.586L3 12z" />
            </svg>
          </button>
        </div>
      </div>

      {/* Rodapé Administrativo */}
      <div className="mt-8 text-center text-xs text-slate-500 hover:text-slate-400 transition-colors">
        <a href="/login" className="underline underline-offset-4 font-semibold">Painel Administrador</a>
      </div>
    </div>
  );
}
