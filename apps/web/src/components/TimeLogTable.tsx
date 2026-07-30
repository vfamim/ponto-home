import type { TimeLog } from '@ponto/shared';
import { LOG_TYPE_LABELS } from '@ponto/shared';
import { supabase } from '@/lib/supabase';
import { useState } from 'react';
import { PhotoModal } from './PhotoModal';

interface TimeLogTableProps {
  logs: TimeLog[];
  onExportCsv: () => void;
}

export function TimeLogTable({ logs, onExportCsv }: TimeLogTableProps) {
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);

  const viewPhoto = async (photoPath: string) => {
    const { data } = supabase.storage.from('time-photos').getPublicUrl(photoPath);
    setPhotoUrl(data?.publicUrl ?? null);
  };

  return (
    <div>
      <div className="flex justify-between items-center mb-6 px-6 pt-5">
        <h2 className="text-xl font-bold text-white">Lista de Registros</h2>
        <button
          onClick={onExportCsv}
          className="bg-emerald-400 hover:bg-emerald-555 text-slate-950 px-4 py-2.5 rounded-xl font-extrabold text-xs shadow-md shadow-emerald-400/5 transition-all cursor-pointer"
        >
          Exportar CSV
        </button>
      </div>

      <div className="overflow-x-auto bg-slate-900/20 border-t border-slate-800">
        <table className="min-w-full divide-y divide-slate-800">
          <thead className="bg-slate-900/60">
            <tr>
              <th className="px-6 py-4 text-left text-xs font-bold text-slate-450 uppercase tracking-wider border-b border-slate-800">Colaborador ID</th>
              <th className="px-6 py-4 text-left text-xs font-bold text-slate-450 uppercase tracking-wider border-b border-slate-800">Tipo</th>
              <th className="px-6 py-4 text-left text-xs font-bold text-slate-450 uppercase tracking-wider border-b border-slate-800">Data/Hora</th>
              <th className="px-6 py-4 text-left text-xs font-bold text-slate-450 uppercase tracking-wider border-b border-slate-800">Fonte</th>
              <th className="px-6 py-4 text-left text-xs font-bold text-slate-450 uppercase tracking-wider border-b border-slate-800">Observação / Justificativa</th>
              <th className="px-6 py-4 text-left text-xs font-bold text-slate-450 uppercase tracking-wider border-b border-slate-800">Foto / Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80 bg-slate-900/10">
            {logs.map((log) => (
              <tr key={log.id} className="hover:bg-slate-800/10 transition-colors">
                <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-350 font-mono">{log.worker_id.slice(0, 8)}...</td>
                <td className="px-6 py-4 whitespace-nowrap text-sm">
                  <span className="px-3 py-1 rounded-full text-xs font-bold bg-slate-800 border border-slate-700/80 text-slate-300">
                    {LOG_TYPE_LABELS[log.log_type]}
                  </span>
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-400">
                  {new Date(log.logged_at).toLocaleString('pt-BR')}
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-400 uppercase tracking-wider font-bold text-xs">{log.log_source}</td>
                <td className="px-6 py-4 text-sm text-slate-300 max-w-xs truncate">
                  {log.notes ? (
                    <span className="bg-slate-800/80 border border-slate-700/60 rounded-lg px-2.5 py-1 text-xs text-amber-300/90 font-medium inline-block">
                      💬 {log.notes}
                    </span>
                  ) : (
                    <span className="text-slate-600 text-xs italic">-</span>
                  )}
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm">
                  {log.photo_path ? (
                    <button
                      onClick={() => viewPhoto(log.photo_path!)}
                      className="text-emerald-400 hover:text-emerald-300 underline font-bold cursor-pointer transition-colors"
                    >
                      Ver foto
                    </button>
                  ) : (
                    <span className="text-slate-500 text-xs italic">Sem foto (GPS)</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {logs.length === 0 && (
          <div className="text-center py-16 text-slate-500 font-medium">Nenhum registro de ponto encontrado</div>
        )}
      </div>

      {photoUrl && <PhotoModal url={photoUrl} onClose={() => setPhotoUrl(null)} />}
    </div>
  );
}

