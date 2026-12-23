import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Icon, ui } from '@/components/ui';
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

  const key = 'flex h-[clamp(3.5rem,9.5dvh,4.75rem)] items-center justify-center rounded-3xl active:bg-tint disabled:opacity-50';

  return (
    <main className="safe-top safe-bottom mx-auto flex min-h-dvh max-w-md flex-col gap-6 px-5 select-none">
      <Link to="/" className={`${ui.link} -ml-1.5 self-start`}>
        <Icon name="left" />
        Início
      </Link>

      <div className="my-auto flex flex-col items-center gap-6 text-center">
        <h1 className={ui.title}>Digite seu PIN</h1>
        <div role="img" aria-label={`${pin.length} de 4 números digitados`} className="flex gap-5.5">
          {[0, 1, 2, 3].map((index) => (
            <span key={index} className={`size-5.5 rounded-full border-2 border-brand ${pin.length > index ? 'bg-brand' : ''}`} />
          ))}
        </div>
        <div className="flex min-h-12 items-center font-semibold">
          {loading && <p role="status">Conferindo...</p>}
          {error && <p role="alert" className="text-danger">{error}</p>}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3 text-[2rem] font-semibold">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
          <button key={num} type="button" onClick={() => handleKeyPress(num)} disabled={loading} className={`${key} bg-white`}>
            {num}
          </button>
        ))}
        <button type="button" onClick={handleClear} disabled={loading} className={`${key} text-lg text-sub`}>
          Limpar
        </button>
        <button type="button" onClick={() => handleKeyPress('0')} disabled={loading} className={`${key} bg-white`}>
          0
        </button>
        <button type="button" onClick={handleBackspace} disabled={loading} aria-label="Apagar" className={`${key} text-sub`}>
          <Icon name="erase" className="size-8" />
        </button>
      </div>
    </main>
  );
}
