import { Link } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';

interface AppConfigRow {
  key: string;
  value: string;
}

export default function SettingsPage() {
  const { user } = useAuth();
  const [qrValue, setQrValue] = useState('');
  const [lunchMinutes, setLunchMinutes] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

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
      await supabase.from('app_config').update({ value: JSON.stringify(qrValue) }).eq('key', 'kitchen_qr_code');
      await supabase.from('app_config').update({ value: JSON.stringify(Number(lunchMinutes)) }).eq('key', 'lunch_break_minutes');
      setMessage('Configuracoes salvas');
    } catch {
      setMessage('Erro ao salvar');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-700" />
      </div>
    );
  }

  return (
    <div className="max-w-lg space-y-8">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight text-white">Configurações</h1>
        <p className="text-slate-400 text-sm mt-1">Gerencie os parâmetros globais e o QR Code oficial do sistema.</p>
      </div>

      {message && (
        <div className="bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 px-4 py-3 rounded-xl text-sm font-semibold">
          {message}
        </div>
      )}

      <form onSubmit={handleSave} className="bg-slate-900/50 border border-slate-800/80 p-6 rounded-2xl shadow-xl space-y-5">
        <div>
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">Valor do QR Code</label>
          <input
            type="text"
            value={qrValue}
            onChange={(e) => setQrValue(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800/80 rounded-xl px-4 py-2.5 text-white focus:ring-2 focus:ring-emerald-500/30 focus:border-transparent focus:outline-none transition-all text-sm font-medium"
          />
        </div>

        <div>
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">Duração do almoço (minutos)</label>
          <input
            type="number"
            value={lunchMinutes}
            onChange={(e) => setLunchMinutes(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800/80 rounded-xl px-4 py-2.5 text-white focus:ring-2 focus:ring-emerald-500/30 focus:border-transparent focus:outline-none transition-all text-sm font-medium"
          />
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full bg-emerald-400 hover:bg-emerald-500 text-slate-950 py-3 px-4 rounded-xl font-black text-sm shadow-md shadow-emerald-400/5 transition-colors cursor-pointer"
        >
          {saving ? 'Salvando...' : 'Salvar Alterações'}
        </button>

        {qrValue && (
          <div className="border-t border-slate-850 pt-6 flex flex-col items-center gap-4">
            <span className="block text-sm font-bold text-white text-center">
              QR Code Oficial para Impressão
            </span>
            <div className="bg-white p-4 rounded-2xl border border-slate-800 shadow-xl shadow-slate-950/40 flex items-center justify-center">
              <img
                src={`https://quickchart.io/qr?text=${encodeURIComponent(String(qrValue).replace(/^"|"$/g, ''))}&size=200`}
                alt="QR Code do Ponto"
                className="w-44 h-44"
              />
            </div>
            <p className="text-xs text-slate-500 text-center max-w-xs leading-relaxed">
              Imprima este código e fixe-o na parede do local de trabalho para os colaboradores escanearem.
            </p>
            <a
              href={`https://quickchart.io/qr?text=${encodeURIComponent(String(qrValue).replace(/^"|"$/g, ''))}&size=500`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm font-bold text-emerald-400 hover:text-emerald-300 hover:underline cursor-pointer mt-1 transition-colors"
            >
              Abrir imagem em alta resolução
            </a>
          </div>
        )}
      </form>

      {user && (
        <div className="bg-slate-900/30 border border-slate-850 p-5 rounded-2xl flex flex-col gap-1 shadow-sm">
          <p className="text-xs text-slate-500 font-bold uppercase tracking-wider">Logado como</p>
          <p className="text-sm font-semibold text-slate-300">{user.email}</p>
          <Link to="/nova-senha" className="text-sm font-bold text-emerald-400 hover:underline mt-1">Trocar minha senha</Link>
        </div>
      )}
    </div>
  );
}

