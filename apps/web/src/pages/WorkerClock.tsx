import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Html5Qrcode } from 'html5-qrcode';
import { supabase } from '@/lib/supabase';
import { LOG_TYPE_LABELS, QR_CODE_VALUE } from '@ponto/shared';
import type { LogType } from '@ponto/shared';
import { Icon, ui } from '@/components/ui';
import { formatTime, longDate } from '@/lib/logs';
import { todayInBrasilia } from '@/lib/schedule';

interface WorkerSession {
  userId: string;
  fullName: string;
  bossId: string;
  pin: string;
}

const SAVED_TITLES: Record<LogType, string> = {
  clock_in: 'Entrada registrada',
  clock_out: 'Saída registrada',
  lunch_start: 'Saída para o almoço registrada',
  lunch_end: 'Volta do almoço registrada',
};

const CORNERS = [
  'top-0 left-0 rounded-tl-[1.25rem] border-t-6 border-l-6',
  'top-0 right-0 rounded-tr-[1.25rem] border-t-6 border-r-6',
  'bottom-0 left-0 rounded-bl-[1.25rem] border-b-6 border-l-6',
  'bottom-0 right-0 rounded-br-[1.25rem] border-b-6 border-r-6',
];

export default function WorkerClock() {
  const [searchParams] = useSearchParams();
  const typeParam = searchParams.get('type') as LogType | null;
  const navigate = useNavigate();

  const [session, setSession] = useState<WorkerSession | null>(null);
  const [scannerReady, setScannerReady] = useState(false);
  const [step, setStep] = useState<'scanning' | 'gps' | 'saving' | 'success' | 'error'>('scanning');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [showNotes, setShowNotes] = useState(false);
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

  const handleQrCodeScanned = async (decodedText: string) => {
    // Feedback de vibração sutil ao ler o QR Code
    if ('vibrate' in navigator) {
      navigator.vibrate(40);
    }

    if (decodedText !== QR_CODE_VALUE) {
      setErrorMessage('QR Code inválido. Use o código que está na parede da cozinha.');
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
        // Sem resposta do servidor, a batida pode ter sido gravada ou não.
        if (/fetch|network|load failed/i.test(rpcError.message ?? '')) {
          setUnconfirmed(true);
          throw new Error('A internet falhou. Antes de tentar de novo, pergunte ao responsável se o ponto entrou.');
        }
        // PIN recusado chega como lista vazia com HTTP 403, sem mensagem (migration 014).
        throw new Error(rpcError.message || 'PIN inválido. Saia e entre de novo com o seu PIN.');
      }

      // Feedback tátil de sucesso duplo
      if ('vibrate' in navigator) {
        navigator.vibrate([100, 50, 100]);
      }

      setSavedAt(new Date());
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
    setUnconfirmed(false);
    setStep('scanning');
    setScannerReady(false);
  };

  if (!session || !typeParam) return null;

  const goHome = () => navigate('/worker/home', { replace: true });

  if (step === 'success' && savedAt) {
    return (
      <main className="min-h-dvh bg-brand text-white">
        <div className="safe-top safe-bottom mx-auto flex min-h-dvh max-w-md flex-col px-5">
          <div role="status" className="my-auto space-y-5">
            <span className="flex size-28 items-center justify-center rounded-full bg-white text-brand">
              <Icon name="check" className="size-17" strokeWidth={3} />
            </span>
            <h1 className={ui.title}>{SAVED_TITLES[typeParam]}</h1>
            <p className="text-7xl font-bold tracking-tight tabular-nums">{formatTime(savedAt)}</p>
            <p className="text-xl">{longDate(todayInBrasilia(savedAt))}.</p>
          </div>
          <button type="button" onClick={goHome} className="min-h-14 rounded-2xl bg-white text-lg font-semibold text-brand hover:bg-tint active:opacity-80">
            Pronto
          </button>
        </div>
      </main>
    );
  }

  if (step === 'error') {
    return (
      <main className="safe-top safe-bottom mx-auto flex min-h-dvh max-w-md flex-col gap-3 px-5">
        <div role="alert" className="my-auto space-y-5">
          <Icon name="alert" className="size-20 text-danger" />
          <h1 className={ui.title}>{unconfirmed ? 'Não deu para confirmar' : 'O ponto não foi registrado'}</h1>
          <p className="text-xl">{errorMessage}</p>
        </div>
        <button type="button" onClick={handleRetry} className={`${ui.primary} min-h-14 text-lg`}>Tentar de novo</button>
        <button type="button" onClick={goHome} className={`${ui.secondary} min-h-14 text-lg`}>Voltar</button>
      </main>
    );
  }

  if (step === 'gps' || step === 'saving') {
    return (
      <main className="safe-top safe-bottom mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-5 px-5">
        <Icon name="pin" className="size-20 animate-pulse text-brand motion-reduce:animate-none" />
        <div role="status" className="space-y-2">
          <h1 className={ui.title}>{step === 'gps' ? 'Vendo onde você está' : 'Salvando seu ponto'}</h1>
          <p className="text-xl text-sub">Espere um pouco. Não feche esta tela.</p>
        </div>
      </main>
    );
  }

  return (
    <main className="fixed inset-0 overflow-hidden bg-[#10271a] text-white">
      <div className="absolute inset-0">
        <div id={cameraContainerId} className="h-full w-full overflow-hidden" />
      </div>

      <div className="pointer-events-none absolute inset-0 flex flex-col">
        <header className="safe-top pointer-events-auto bg-[#10271a] pb-5">
          <div className="mx-auto max-w-md space-y-2.5 px-5">
            <div className="flex items-center justify-between gap-3">
              <button type="button" onClick={goHome} className={`${ui.link} -ml-1.5 text-white hover:text-white`}>
                <Icon name="left" />
                Voltar
              </button>
              <span className="rounded-full bg-white px-3.5 py-1.5 font-bold text-brand">{LOG_TYPE_LABELS[typeParam]}</span>
            </div>
            <h1 className="text-[1.75rem] leading-tight font-bold">Aponte para o QR Code da cozinha</h1>
          </div>
        </header>

        <div className="flex min-h-0 flex-1 items-center justify-center p-5">
          {scannerReady ? (
            <div aria-hidden="true" className="relative aspect-square h-full max-h-70 max-w-full">
              {CORNERS.map((corner) => <span key={corner} className={`absolute size-11 border-white ${corner}`} />)}
            </div>
          ) : (
            <p role="status" className="text-xl font-semibold">Abrindo a câmera...</p>
          )}
        </div>

        <div className="safe-bottom pointer-events-auto mx-auto w-full max-w-md px-3">
          <div className="space-y-3.5 rounded-[1.75rem] bg-white p-5 text-ink">
            {showNotes ? (
              <div>
                <label htmlFor="clock-notes" className={ui.label}>Recado para o responsável</label>
                <input id="clock-notes" type="text" autoFocus value={notes} maxLength={150} placeholder="Ex.: trânsito, consulta médica"
                  onChange={(e) => setNotes(e.target.value)} className={ui.field} />
                <p className="mt-2 text-sub">Depois de escrever, aponte para o QR Code.</p>
              </div>
            ) : (
              <>
                <p className="flex items-center gap-3 text-sub">
                  <Icon name="pin" className="size-6 text-brand" />
                  O ponto é salvo sozinho quando a câmera ler o código.
                </p>
                <button type="button" onClick={() => setShowNotes(true)} className={`${ui.secondary} w-full`}>
                  <Icon name="note" className="size-5.5" />
                  Escrever um recado
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
