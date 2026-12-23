import { useState } from 'react';
import type { Profile } from '@ponto/shared';
import { supabase } from '@/lib/supabase';

interface WorkerTableProps {
  workers: Profile[];
  onToggleActive: (id: string, active: boolean) => Promise<void>;
  onEditSchedule: (worker: Profile) => void;
  onJustify: (worker: Profile) => void;
  onChangePin: (worker: Profile) => void;
}

const secondaryButton =
  'text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800/40 transition-all cursor-pointer';

export function WorkerTable({ workers, onToggleActive, onEditSchedule, onJustify, onChangePin }: WorkerTableProps) {
  const [photoUrl, setPhotoUrl] = useState<Record<string, string>>({});

  const getPhotoUrl = async (worker: Profile) => {
    if (photoUrl[worker.id]) return;
    if (!worker.profile_photo_path) return;

    const { data } = supabase.storage
      .from('worker-photos')
      .getPublicUrl(worker.profile_photo_path);

    if (data?.publicUrl) {
      setPhotoUrl((prev) => ({ ...prev, [worker.id]: data.publicUrl }));
    }
  };

  return (
    <div className="overflow-x-auto">
      <table className="min-w-full divide-y divide-slate-800 bg-slate-900/20">
        <thead className="bg-slate-900/60">
          <tr>
            <th className="px-6 py-4 text-left text-xs font-bold text-slate-450 uppercase tracking-wider border-b border-slate-800">Foto</th>
            <th className="px-6 py-4 text-left text-xs font-bold text-slate-450 uppercase tracking-wider border-b border-slate-800">Nome</th>
            <th className="px-6 py-4 text-left text-xs font-bold text-slate-450 uppercase tracking-wider border-b border-slate-800">PIN</th>
            <th className="px-6 py-4 text-left text-xs font-bold text-slate-450 uppercase tracking-wider border-b border-slate-800">Telefone</th>
            <th className="px-6 py-4 text-left text-xs font-bold text-slate-450 uppercase tracking-wider border-b border-slate-800">Status</th>
            <th className="px-6 py-4 text-left text-xs font-bold text-slate-450 uppercase tracking-wider border-b border-slate-800">Ações</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-800/80 bg-slate-900/10">
          {workers.map((worker) => {
            getPhotoUrl(worker);
            return (
              <tr key={worker.id} className={`transition-colors hover:bg-slate-800/20 ${!worker.active ? 'opacity-40' : ''}`}>
                <td className="px-6 py-4 whitespace-nowrap">
                  {photoUrl[worker.id] ? (
                    <img src={photoUrl[worker.id]} alt={worker.full_name} className="w-10 h-10 rounded-full object-cover border border-slate-800" />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-200 text-sm font-bold">
                      {worker.full_name.charAt(0)}
                    </div>
                  )}
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm font-bold text-white">{worker.full_name}</td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-400 font-mono tracking-wider">{worker.pin_code ?? '—'}</td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-400">{worker.phone ?? '—'}</td>
                <td className="px-6 py-4 whitespace-nowrap">
                  <span
                    className={`px-3 py-1 text-xs rounded-full font-bold border ${
                      worker.active
                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                        : 'bg-slate-800 text-slate-400 border border-slate-700'
                    }`}
                  >
                    {worker.active ? 'Ativo' : 'Inativo'}
                  </span>
                </td>
                <td className="px-6 py-4 whitespace-nowrap space-x-2">
                  {worker.active && (
                    <>
                      <button onClick={() => onEditSchedule(worker)} className={secondaryButton}>Jornada</button>
                      <button onClick={() => onJustify(worker)} className={secondaryButton}>Justificar falta</button>
                    </>
                  )}
                  <button onClick={() => onChangePin(worker)} className={secondaryButton}>Trocar PIN</button>
                  <button
                    onClick={() => onToggleActive(worker.id, !worker.active)}
                    className={`text-xs font-bold px-3 py-1.5 rounded-lg border transition-all cursor-pointer ${
                      worker.active
                        ? 'text-rose-400 hover:bg-rose-500/10 border-rose-500/20'
                        : 'text-emerald-450 hover:bg-emerald-500/10 border-emerald-500/20'
                    }`}
                  >
                    {worker.active ? 'Desativar' : 'Ativar'}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {workers.length === 0 && (
        <div className="text-center py-16 text-slate-500 font-medium">Nenhum colaborador cadastrado</div>
      )}
    </div>
  );
}

