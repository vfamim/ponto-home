import type { LogType } from '@ponto/shared';
import { Avatar, StatusPill, ui } from '@/components/ui';
import type { WorkerDay } from '@/lib/logs';

const STEPS: [LogType, string][] = [
  ['clock_in', 'Entrada'],
  ['lunch_start', 'Almoço'],
  ['lunch_end', 'Volta'],
  ['clock_out', 'Saída'],
];

export function DaySteps({ times }: { times: WorkerDay['times'] }) {
  return (
    <dl className="grid grid-cols-4 gap-1.5">
      {STEPS.map(([type, name]) => (
        <div key={type} className={`border-t-4 pt-2 ${times[type] ? 'border-brand' : 'border-line'}`}>
          <dt className="text-[0.8125rem] text-sub">{name}</dt>
          <dd className="font-semibold tabular-nums">{times[type] ?? '–'}</dd>
        </div>
      ))}
    </dl>
  );
}

export function WorkerDayCard({ day }: { day: WorkerDay }) {
  return (
    <article className={`${ui.card} space-y-4 p-4`}>
      <div className="flex flex-wrap items-center gap-3">
        <Avatar worker={day.profile} />
        <h3 className="min-w-28 flex-1 text-lg font-semibold">{day.profile.full_name}</h3>
        <StatusPill status={day.status} />
      </div>
      {Object.keys(day.times).length > 0 && <DaySteps times={day.times} />}
    </article>
  );
}
