import { Link } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { StatusBanner } from '@/components/StatusBanner';
import { Icon, Spinner, ui } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';

interface AppConfigRow {
  key: string;
  value: string;
}

export default function SettingsPage() {
  const { user, signOut } = useAuth();
  const [qrValue, setQrValue] = useState('');
  const [lunchMinutes, setLunchMinutes] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    fetchConfig();
  }, []);

  const fetchConfig = async () => {
    setLoading(true);
    const { data } = await supabase.from('app_config').select('*').in('key', ['kitchen_qr_code', 'lunch_break_minutes']);
    (data ?? []).forEach((row: AppConfigRow) => {
      if (row.key === 'kitchen_qr_code') setQrValue(row.value);
      if (row.key === 'lunch_break_minutes') setLunchMinutes(String(row.value));
    });
    setLoading(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);

    try {
      const results = await Promise.all([
        supabase.from('app_config').update({ value: JSON.stringify(qrValue) }).eq('key', 'kitchen_qr_code'),
        supabase.from('app_config').update({ value: JSON.stringify(Number(lunchMinutes)) }).eq('key', 'lunch_break_minutes'),
      ]);
      const failed = results.some(({ error }) => error);
      setMessage(failed ? { ok: false, text: 'Não foi possível salvar. Tente de novo.' } : { ok: true, text: 'Ajustes salvos.' });
    } catch {
      setMessage({ ok: false, text: 'Não foi possível salvar. Tente de novo.' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Spinner />;

  const qrText = encodeURIComponent(String(qrValue).replace(/^"|"$/g, ''));

  return (
    <div className="max-w-xl space-y-5">
      <h1 className={ui.title}>Ajustes</h1>

      {message && <StatusBanner type={message.ok ? 'success' : 'error'} message={message.text} />}

      {qrValue && (
        <section className={`${ui.card} space-y-4 p-5`}>
          <h2 className={ui.heading}>QR Code da cozinha</h2>
          <div className="flex flex-wrap items-center gap-4">
            <img src={`https://quickchart.io/qr?text=${qrText}&size=200`} alt="QR Code do ponto" className="size-30" />
            <p className="min-w-40 flex-1 text-sub">Imprima e cole na parede. A equipe aponta o celular para ele.</p>
          </div>
          <a href={`https://quickchart.io/qr?text=${qrText}&size=500`} target="_blank" rel="noopener noreferrer" className={`${ui.primary} w-full`}>
            Abrir para imprimir
          </a>
        </section>
      )}

      <form onSubmit={handleSave} className={`${ui.card} space-y-4 p-5`}>
        <label className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="flex-1 font-semibold">Tempo de almoço (minutos)</span>
          <input type="number" min={0} value={lunchMinutes} onChange={(e) => setLunchMinutes(e.target.value)}
            className={`${ui.field} max-w-24 text-center`} />
        </label>
        <details>
          <summary className="min-h-11 cursor-pointer content-center font-semibold">Código do QR</summary>
          <label className="mt-1 block">
            <span className="mb-2 block text-sub">Se mudar, o QR Code impresso para de funcionar.</span>
            <input type="text" aria-label="Código do QR" value={qrValue} onChange={(e) => setQrValue(e.target.value)} className={ui.field} />
          </label>
        </details>
        <button type="submit" disabled={saving} className={`${ui.secondary} w-full`}>{saving ? 'Salvando...' : 'Salvar'}</button>
      </form>

      {user && (
        <div className={`${ui.card} divide-y divide-line overflow-hidden`}>
          <Link to="/nova-senha" className={ui.row}>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">Trocar minha senha</span>
              <span className="block text-[0.9375rem] wrap-anywhere text-sub" aria-hidden="true">{user.email}</span>
            </span>
            <Icon name="right" className="size-5 text-sub" />
          </Link>
          <button type="button" onClick={signOut} className={`${ui.row} font-semibold text-danger`}>Sair da conta</button>
        </div>
      )}
    </div>
  );
}
