import { useState, type ReactNode } from 'react';
import type { LogSource, TimeLog } from '@ponto/shared';
import { PhotoModal } from '@/components/PhotoModal';
import { Icon, Section, ui } from '@/components/ui';
import { LOG_INFO, dayTitle, formatTime, groupByDay, shortDay } from '@/lib/logs';
import { todayInBrasilia } from '@/lib/schedule';
import { supabase } from '@/lib/supabase';

type Names = Record<string, string>;
const nameOf = (names: Names, log: TimeLog) => names[log.worker_id] ?? 'Pessoa não encontrada';

// A batida comum vem do app e não precisa de aviso.
const SOURCE: Partial<Record<LogSource, string>> = { manual: 'Lançado à mão', offline_sync: 'Enviado sem internet' };
const detailsOf = (log: TimeLog) => [SOURCE[log.log_source], log.notes].filter(Boolean).join(' · ');

export function LogList({ logs, names, photo }: { logs: TimeLog[]; names: Names; photo?: (log: TimeLog) => ReactNode }) {
  return (
    <ul className={`${ui.card} divide-y divide-line`}>
      {logs.map((log) => {
        const { label, icon, color } = LOG_INFO[log.log_type];
        const details = detailsOf(log);
        return (
          <li key={log.id} className="flex min-h-16 items-center gap-3 px-4 py-2.5">
            <Icon name={icon} className={`size-6.5 ${color}`} strokeWidth={2.3} />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{nameOf(names, log)}</p>
              <p className="text-[0.9375rem] wrap-anywhere text-sub">{label}{details && ` · ${details}`}</p>
              {photo?.(log)}
            </div>
            <time dateTime={log.logged_at} className="text-lg font-semibold tabular-nums">{formatTime(log.logged_at)}</time>
          </li>
        );
      })}
    </ul>
  );
}

export function TimeLogTable({ logs, names }: { logs: TimeLog[]; names: Names }) {
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);

  const photo = (log: TimeLog) =>
    log.photo_path && (
      <button type="button" className={ui.link}
        onClick={() => setPhotoUrl(supabase.storage.from('time-photos').getPublicUrl(log.photo_path!).data.publicUrl)}>
        Ver foto
      </button>
    );

  if (logs.length === 0) return <p className={`${ui.card} p-6 text-center text-sub`}>Nenhum registro encontrado.</p>;

  return (
    <>
      <div className="space-y-6 lg:hidden">
        {groupByDay(logs).map((group) => (
          <Section key={group.day} title={dayTitle(group.day)}>
            <LogList logs={group.logs} names={names} photo={photo} />
          </Section>
        ))}
      </div>

      <table className={`${ui.card} hidden w-full text-left lg:table`}>
        <thead className="text-[0.9375rem] text-sub">
          <tr>
            {['Nome', 'Batida', 'Dia', 'Hora', 'Recado'].map((title) => (
              <th key={title} scope="col" className="h-12 px-4 font-semibold">{title}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {logs.map((log) => {
            const { label, icon, color } = LOG_INFO[log.log_type];
            return (
              <tr key={log.id} className="h-14 border-t border-line">
                <th scope="row" className="px-4 py-2 font-semibold">{nameOf(names, log)}</th>
                <td className="px-4 py-2">
                  <span className="flex items-center gap-2"><Icon name={icon} className={`size-5.5 ${color}`} strokeWidth={2.3} />{label}</span>
                </td>
                <td className="px-4 py-2 whitespace-nowrap">{shortDay(todayInBrasilia(new Date(log.logged_at)))}</td>
                <td className="px-4 py-2 font-semibold tabular-nums">{formatTime(log.logged_at)}</td>
                <td className="px-4 py-2 wrap-anywhere text-sub">
                  <span className="block">{detailsOf(log)}</span>
                  {photo(log)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {photoUrl && <PhotoModal url={photoUrl} onClose={() => setPhotoUrl(null)} />}
    </>
  );
}
