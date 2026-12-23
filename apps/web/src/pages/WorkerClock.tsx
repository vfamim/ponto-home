import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Html5Qrcode } from 'html5-qrcode';
import { supabase } from '@/lib/supabase';
import { LOG_TYPE_LABELS, QR_CODE_VALUE } from '@ponto/shared';
import type { LogType } from '@ponto/shared';

interface WorkerSession {
  userId: string;
  fullName: string;
  bossId: string;
  pin: string;
}

export default function WorkerClock() {
  const [searchParams] = useSearchParams();
  const typeParam = searchParams.get('type') as LogType | null;
  const navigate = useNavigate();

  const [session, setSession] = useState<WorkerSession | null>(null);
  const [scannerReady, setScannerReady] = useState(false);
  const [step, setStep] = useState<'scanning' | 'gps' | 'saving' | 'success' | 'error'>('scanning');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(3);
  const [notes, setNotes] = useState('');

  const scannerRef = useRef<Html5Qrcode | null>(null);
  // O leitor de QR guarda o callback de quando a câmera abriu; o ref dá a ele o texto atual.
  const notesRef = useRef('');
  notesRef.current = notes;
  const cameraContainerId = 'qr-reader';

  // Carrega e valida sessão
  useEffect(() => {
    const raw = localStorage.getItem('ponto_worker_session');
    if (!raw || !typeParam) {
      navigate('/worker', { replace: true });
      return;
    }
    setSession(JSON.parse(raw) as WorkerSession);
  }, [navigate, typeParam]);

  // Efeito principal de escaneamento de QR Code
  useEffect(() => {
    if (!session || step !== 'scanning') return;

    let isActive = true;

    // Inicializa o leitor da biblioteca html5-qrcode
    const startScanner = async () => {
      try {
        const qrScanner = new Html5Qrcode(cameraContainerId);
        scannerRef.current = qrScanner;

        const config = {
          fps: 15,
          qrbox: (width: number, height: number) => {
            const size = Math.min(width, height) * 0.65;
            return { width: size, height: size };
          }
        };

        await qrScanner.start(
          { facingMode: 'environment' }, // Força câmera traseira
          config,
          (decodedText) => {
            if (isActive) {
              handleQrCodeScanned(decodedText);
            }
          },
          () => {
            // Callback vazio para erros secundários de frame sem QR
          }
        );

        if (isActive) {
          setScannerReady(true);
        }
      } catch (err: unknown) {
        console.error('Falha ao abrir a câmera:', err);
        if (isActive) {
          setErrorMessage('Não foi possível acessar a câmera. Verifique as permissões do seu navegador.');
          setStep('error');
        }
      }
    };

    // Pequeno delay para garantir que a div da câmera está montada no DOM
    const timer = setTimeout(() => {
      startScanner();
    }, 400);

    return () => {
      isActive = false;
      clearTimeout(timer);
      
      // Limpeza da câmera ao desmontar
      if (scannerRef.current) {
        if (scannerRef.current.isScanning) {
          scannerRef.current.stop().catch(console.error);
        }
      }
    };
  }, [session, step]);

  // Contagem regressiva ao bater ponto com sucesso
  useEffect(() => {
    if (step !== 'success') return;
    
    const interval = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          navigate('/worker/home', { replace: true });
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [step, navigate]);

  const handleQrCodeScanned = async (decodedText: string) => {
    // Feedback de vibração sutil ao ler o QR Code
    if ('vibrate' in navigator) {
      navigator.vibrate(40);
    }

    if (decodedText !== QR_CODE_VALUE) {
      setErrorMessage('QR Code inválido. Por favor, escaneie o código oficial impresso na cozinha.');
      setStep('error');
      
      if (scannerRef.current && scannerRef.current.isScanning) {
        await scannerRef.current.stop().catch(console.error);
      }
      return;
    }

    // Parar câmera antes de prosseguir
    if (scannerRef.current && scannerRef.current.isScanning) {
      await scannerRef.current.stop().catch(console.error);
    }

    setStep('gps');
    captureLocationAndSave(decodedText);
  };

  const captureLocationAndSave = (validQrValue: string) => {
    if (!session || !typeParam) return;

    if (!('geolocation' in navigator)) {
      setErrorMessage('Este celular não suporta geolocalização por navegador.');
      setStep('error');
      return;
    }

    const gpsOptions = {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 0
    };

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        setStep('saving');
        await saveTimeLog({
          qrValue: validQrValue,
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          acc: position.coords.accuracy,
          time: new Date(position.timestamp).toISOString()
        });
      },
      (error) => {
        console.error('Erro de GPS:', error);
        let gpsError = 'Falha ao obter localização. Garanta que o GPS do celular está ligado e que permitiu o acesso ao navegador.';
        if (error.code === error.PERMISSION_DENIED) {
          gpsError = 'Você negou o acesso ao GPS. Para bater ponto, é obrigatório permitir a geolocalização no navegador.';
        }
        setErrorMessage(gpsError);
        setStep('error');
      },
      gpsOptions
    );
  };

  const saveTimeLog = async (data: { qrValue: string; lat: number; lng: number; acc: number; time: string }) => {
    if (!session || !typeParam) return;

    try {
      const { error: rpcError } = await supabase.rpc('register_time_log_by_pin', {
        input_pin: session.pin,
        input_log_type: typeParam,
        input_qr_code_value: data.qrValue,
        input_location_latitude: data.lat,
        input_location_longitude: data.lng,
        input_location_accuracy_meters: data.acc,
        input_location_captured_at: data.time,
        input_notes: notesRef.current.trim() || null
      });

      if (rpcError) {
        // PIN recusado chega como lista vazia com HTTP 403, sem mensagem (migration 014).
        throw new Error(rpcError.message || 'PIN inválido. Saia e entre de novo com o seu PIN.');
      }

      // Feedback tátil de sucesso duplo
      if ('vibrate' in navigator) {
        navigator.vibrate([100, 50, 100]);
      }

      setStep('success');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Erro ao salvar o ponto no servidor.';
      setErrorMessage(message);
      setStep('error');
    }
  };

  const handleRetry = () => {
    if ('vibrate' in navigator) {
      navigator.vibrate(20);
    }
    setErrorMessage(null);
    setStep('scanning');
    setScannerReady(false);
  };

  if (!session || !typeParam) return null;

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col justify-between py-10 px-6 select-none font-sans text-white">
      {/* Topo / Voltar */}
      <div className="flex items-center justify-between w-full max-w-md mx-auto">
        <button
          type="button"
          onClick={() => {
            if ('vibrate' in navigator) navigator.vibrate(15);
            navigate('/worker/home');
          }}
          disabled={step === 'saving' || step === 'success'}
          className="text-slate-400 hover:text-white flex items-center gap-1.5 font-semibold text-sm transition-colors bg-slate-900 border border-slate-800 rounded-xl px-4 py-2 cursor-pointer disabled:opacity-30"
        >
          <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
          Voltar
        </button>
        <span className="text-xs bg-slate-900 border border-slate-850 font-bold px-3 py-1.5 rounded-full text-emerald-400 tracking-wide uppercase">
          {LOG_TYPE_LABELS[typeParam]}
        </span>
      </div>

      {/* Área Central / Fluxo de Registro */}
      <div className="my-auto w-full max-w-sm mx-auto text-center flex flex-col items-center">
        
        {/* Passo 1: Escaneamento */}
        {step === 'scanning' && (
          <div className="w-full flex flex-col items-center gap-6">
            <div className="text-center">
              <h1 className="text-xl font-bold tracking-tight">Escaneie o QR Code</h1>
              <p className="text-slate-400 text-sm mt-1 px-4">
                Aponte a câmera traseira para o código oficial localizado na cozinha.
              </p>
            </div>

            <div className="relative w-full max-w-xs aspect-square bg-slate-900/40 border border-slate-800 rounded-3xl overflow-hidden flex items-center justify-center shadow-2xl">
              {/* Box da Câmera do html5-qrcode */}
              <div id={cameraContainerId} className="absolute inset-0 w-full h-full overflow-hidden" />
              
              {/* Spinner de carregamento enquanto a câmera liga */}
              {!scannerReady && (
                <div className="absolute inset-0 bg-slate-950 flex flex-col items-center justify-center gap-3">
                  <div className="w-10 h-10 border-4 border-slate-800 border-t-emerald-500 rounded-full animate-spin" />
                  <span className="text-slate-500 text-xs">Ligando câmera traseira...</span>
                </div>
              )}

              {/* Mira visual para facilitar o escaneamento */}
              {scannerReady && (
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                  <div className="w-48 h-48 border-2 border-dashed border-emerald-400/80 rounded-2xl animate-pulse flex items-center justify-center">
                    {/* Cantos decorativos */}
                    <div className="absolute w-4 h-4 border-t-4 border-l-4 border-emerald-400 -top-1 -left-1 rounded-tl-lg" />
                    <div className="absolute w-4 h-4 border-t-4 border-r-4 border-emerald-400 -top-1 -right-1 rounded-tr-lg" />
                    <div className="absolute w-4 h-4 border-b-4 border-l-4 border-emerald-400 -bottom-1 -left-1 rounded-bl-lg" />
                    <div className="absolute w-4 h-4 border-b-4 border-r-4 border-emerald-400 -bottom-1 -right-1 rounded-br-lg" />
                  </div>
                </div>
              )}
            </div>

            {/* Campo Opcional de Observação / Justificativa */}
            <div className="w-full max-w-xs text-left">
              <label htmlFor="clock-notes" className="block text-xs font-bold text-slate-400 mb-1.5 uppercase tracking-wider flex items-center justify-between">
                <span>Observação / Justificativa</span>
                <span className="text-[10px] text-slate-500 font-normal lowercase">(opcional)</span>
              </label>
              <input
                id="clock-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex: Trânsito, consulta médica, justificativa..."
                maxLength={150}
                className="w-full bg-slate-900/90 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500/50 transition-all shadow-inner"
              />
            </div>
          </div>
        )}

        {/* Passo 2: GPS */}
        {step === 'gps' && (
          <div className="flex flex-col items-center gap-5">
            <div className="w-16 h-16 bg-slate-900 border border-slate-800 rounded-2xl flex items-center justify-center shadow-lg shadow-sky-500/10 animate-bounce">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-9 w-9 text-sky-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </div>
            <h1 className="text-xl font-bold tracking-tight mt-2">QR Code Validado!</h1>
            <p className="text-slate-400 text-sm px-6">
              Aguarde enquanto capturamos as coordenadas GPS exatas da sua localização...
            </p>
            <div className="w-8 h-8 border-3 border-slate-800 border-t-sky-400 rounded-full animate-spin mt-2" />
          </div>
        )}

        {/* Passo 3: Salvando */}
        {step === 'saving' && (
          <div className="flex flex-col items-center gap-5">
            <div className="w-16 h-16 bg-slate-900 border border-slate-800 rounded-2xl flex items-center justify-center shadow-lg shadow-emerald-500/10">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8 text-emerald-400 animate-pulse" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
              </svg>
            </div>
            <h1 className="text-xl font-bold tracking-tight mt-2">Enviando Dados</h1>
            <p className="text-slate-400 text-sm px-6">
              Sincronizando seu ponto eletrônico de forma segura com o servidor...
            </p>
            <div className="w-8 h-8 border-3 border-slate-800 border-t-emerald-400 rounded-full animate-spin mt-2" />
          </div>
        )}

        {/* Passo 4: Sucesso */}
        {step === 'success' && (
          <div className="flex flex-col items-center gap-5 animate-fade-in">
            <div className="w-20 h-20 bg-emerald-500/10 border border-emerald-500/30 rounded-full flex items-center justify-center shadow-xl shadow-emerald-500/25 relative">
              <div className="absolute inset-0 rounded-full bg-emerald-500/20 animate-ping opacity-60" />
              <svg xmlns="http://www.w3.org/2000/svg" className="h-10 w-10 text-emerald-400 relative z-10" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <h1 className="text-2xl font-black tracking-tight text-emerald-400 mt-3">Ponto Registrado!</h1>
            <p className="text-slate-300 text-sm px-8 font-medium">
              Sua batida foi gravada perfeitamente. Bom trabalho!
            </p>
            <div className="mt-8 text-slate-500 text-xs flex flex-col items-center gap-2">
              <span className="font-semibold text-slate-400">Retornando em {countdown}s...</span>
              <div className="w-32 bg-slate-900 h-1.5 rounded-full overflow-hidden border border-slate-850">
                <div
                  className="bg-emerald-400 h-full transition-all duration-1000 ease-linear rounded-full"
                  style={{ width: `${(countdown / 3) * 100}%` }}
                />
              </div>
            </div>
          </div>
        )}

        {/* Passo 5: Erro */}
        {step === 'error' && (
          <div className="flex flex-col items-center gap-6">
            <div className="w-16 h-16 bg-red-500/10 border border-red-500/30 rounded-2xl flex items-center justify-center shadow-lg shadow-red-500/15">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-9 w-9 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
            </div>
            <div className="text-center">
              <h1 className="text-xl font-bold tracking-tight text-red-400">Ops! Algo deu errado</h1>
              <p className="text-slate-400 text-sm mt-2 px-6 leading-relaxed">
                {errorMessage}
              </p>
            </div>
            <button
              type="button"
              onClick={handleRetry}
              className="px-6 py-3 bg-slate-900 border border-slate-800 text-slate-200 hover:text-white font-bold rounded-xl active:scale-95 transition-all cursor-pointer shadow-md"
            >
              Tentar Novamente
            </button>
          </div>
        )}

      </div>

      {/* Rodapé Simples */}
      <div className="mt-8 text-center text-xs text-slate-600">
        Ponto Home • Validação por Localização Segura
      </div>
    </div>
  );
}
