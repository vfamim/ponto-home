import { useState } from 'react';
import type { Profile } from '@ponto/shared';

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
    <form onSubmit={handleSubmit} noValidate className="space-y-5 bg-slate-900 [color-scheme:dark] border border-slate-800/80 p-6 rounded-2xl shadow-xl max-w-lg">
      <div>
        <h2 className="text-xl font-bold text-white">Trocar PIN de {worker.full_name}</h2>
        <p className="text-slate-400 text-sm mt-1">O PIN antigo para de funcionar na hora. Avise a pessoa. Evite 1234 e 0000.</p>
      </div>
      {error && <p role="alert" className="bg-rose-500/10 border border-rose-500/20 text-rose-400 px-4 py-3 rounded-xl text-sm font-semibold">{error}</p>}
      <label className="block">
        <span className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">Novo PIN (4 números)</span>
        <input type="text" inputMode="numeric" maxLength={4} autoComplete="off" value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
          className="w-full bg-slate-950 border border-slate-800/80 rounded-xl px-4 py-2.5 text-white text-sm font-mono tracking-widest text-center focus:ring-2 focus:ring-emerald-500/30 focus:outline-none" />
      </label>
      <div className="flex gap-3 pt-2">
        <button type="submit" disabled={busy}
          className="flex-1 bg-emerald-400 hover:bg-emerald-500 text-slate-950 py-2.5 px-4 rounded-xl font-black text-sm cursor-pointer disabled:opacity-50">
          {busy ? 'Salvando...' : 'Salvar PIN'}
        </button>
        <button type="button" onClick={onClose}
          className="px-4 py-2.5 border border-slate-800 hover:bg-slate-800/40 text-slate-400 hover:text-white rounded-xl text-sm font-semibold cursor-pointer">
          Fechar
        </button>
      </div>
    </form>
  );
}
