import { useState } from 'react';
import type { Profile } from '@ponto/shared';
import { StatusBanner } from '@/components/StatusBanner';
import { ui } from '@/components/ui';

interface PinPanelProps {
  worker: Profile;
  onSave: (pin: string) => Promise<void>;
  onClose: () => void;
}

export function PinPanel({ worker, onSave, onClose }: PinPanelProps) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pin.length !== 4) return setError('O PIN precisa ter 4 números.');
    setBusy(true);
    setError(null);
    try {
      await onSave(pin);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar. Tente de novo.');
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate className={`${ui.card} max-w-2xl space-y-5 p-5`}>
      <div>
        <h2 className={ui.heading}>Trocar PIN de {worker.full_name}</h2>
        <p className="mt-1 text-sub">O PIN antigo para de funcionar na hora. Avise a pessoa. Evite 1234 e 0000.</p>
      </div>
      {error && <StatusBanner type="error" message={error} />}
      <label className="block">
        <span className={ui.label}>Novo PIN (4 números)</span>
        <input type="text" inputMode="numeric" maxLength={4} autoComplete="off" value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
          className={`${ui.field} text-center text-xl tracking-[0.4em]`} />
      </label>
      <div className="flex gap-3 pt-2">
        <button type="submit" disabled={busy}
          className={`${ui.primary} flex-1`}>
          {busy ? 'Salvando...' : 'Salvar PIN'}
        </button>
        <button type="button" onClick={onClose}
          className={ui.secondary}>
          Fechar
        </button>
      </div>
    </form>
  );
}
