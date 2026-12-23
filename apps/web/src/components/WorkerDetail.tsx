import { useState } from 'react';
import type { Profile } from '@ponto/shared';
import { DaySteps } from '@/components/WorkerDayCard';
import { Avatar, Icon, StatusPill, ui, type IconName } from '@/components/ui';
import type { WorkerDay } from '@/lib/logs';

export type WorkerPanel = 'schedule' | 'justify' | 'pin';

interface WorkerDetailProps {
  worker: Profile;
  day?: WorkerDay;
  schedule: string;
  onOpen: (panel: WorkerPanel) => void;
  onToggleActive: () => void;
}

function Action({ icon, title, detail, onClick }: { icon: IconName; title: string; detail: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={ui.row}>
      <Icon name={icon} className="size-6 text-brand" />
      <span className="flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="block text-[0.9375rem] text-sub">{detail}</span>
      </span>
      <Icon name="right" className="size-5 text-sub" />
    </button>
  );
}

export function WorkerDetail({ worker, day, schedule, onOpen, onToggleActive }: WorkerDetailProps) {
  const [showPin, setShowPin] = useState(false);
  const firstName = worker.full_name.split(' ')[0];

  const handleToggle = () => {
    const question = `Desativar ${worker.full_name}? O PIN para de funcionar e a jornada é encerrada.`;
    if (!worker.active || window.confirm(question)) onToggleActive();
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-4">
        <Avatar worker={worker} large />
        <div className="min-w-0">
          <h2 className="text-[1.75rem] leading-tight font-bold">{worker.full_name}</h2>
          <p className="text-sub">{worker.phone || 'Sem telefone'}</p>
        </div>
      </div>

      {day && (
        <section className={`${ui.card} space-y-3.5 p-4`}>
          <div className="flex items-center justify-between gap-3">
            <h3 className={ui.heading}>Hoje</h3>
            <StatusPill status={day.status} />
          </div>
          <DaySteps times={day.times} />
        </section>
      )}

      <div className={`${ui.card} divide-y divide-line overflow-hidden`}>
        {worker.active && (
          <>
            <Action icon="clock" title="Jornada" detail={schedule} onClick={() => onOpen('schedule')} />
            <Action icon="calendar" title="Justificar falta" detail="Feriado, consulta, folga combinada" onClick={() => onOpen('justify')} />
          </>
        )}
        <Action icon="lock" title="Trocar PIN" detail="O PIN antigo para de funcionar" onClick={() => onOpen('pin')} />
        {worker.pin_code && (
          <div className="flex min-h-16 items-center justify-between gap-3 px-4 py-2.5">
            <span className="font-semibold">PIN atual{showPin && <span className="ml-3 text-xl tracking-widest tabular-nums">{worker.pin_code}</span>}</span>
            <button type="button" onClick={() => setShowPin(!showPin)} className={ui.link}>{showPin ? 'Esconder PIN' : 'Mostrar PIN'}</button>
          </div>
        )}
      </div>

      <button type="button" onClick={handleToggle} className={`${worker.active ? ui.danger : ui.primary} w-full lg:w-auto`}>
        {worker.active ? `Desativar ${firstName}` : `Ativar ${firstName}`}
      </button>
    </div>
  );
}
