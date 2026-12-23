import { useState } from 'react';
import type { Profile } from '@ponto/shared';
import { useWorkers } from '@/hooks/useWorkers';
import { JustifyPanel } from '@/components/JustifyPanel';
import { PinPanel } from '@/components/PinPanel';
import { SchedulePanel } from '@/components/SchedulePanel';
import { WorkerForm } from '@/components/WorkerForm';
import { WorkerTable } from '@/components/WorkerTable';

type Panel = { kind: 'new' } | { kind: 'schedule' | 'justify' | 'pin'; worker: Profile } | null;

export default function WorkersPage() {
  const { workers, loading, createWorker, updateWorker, toggleWorkerActive } = useWorkers();
  const [panel, setPanel] = useState<Panel>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [starting, setStarting] = useState(true);

  // Só na primeira carga: recarregar a lista não pode fechar um formulário aberto.
  if (starting && !loading) setStarting(false);
  if (starting) {
    return (
      <div className="flex justify-center py-12">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-400" />
      </div>
    );
  }

  const open = (next: Panel) => {
    setNotice(null);
    setPanel(next);
  };

  const handleCreate = async (worker: Parameters<typeof createWorker>[0]) => {
    const { scheduleError } = await createWorker(worker);
    open(null);
    if (scheduleError) {
      setNotice(`${worker.full_name} foi cadastrada, mas a jornada não foi salva (${scheduleError}). Abra "Jornada" para tentar de novo.`);
    }
  };

  const handleToggle = async (id: string, active: boolean) => {
    try {
      await toggleWorkerActive(id, active);
    } catch (err: unknown) {
      open(null);
      setNotice(err instanceof Error ? err.message : 'Não foi possível salvar. Tente de novo.');
      return;
    }
    const worker = workers.find((w) => w.id === id);
    open(active && worker ? { kind: 'schedule', worker: { ...worker, active } } : null);
    if (active) setNotice('Reativada. Informe a nova jornada: a anterior foi encerrada na desativação.');
  };

  return (
    <div className="space-y-8">
      <div className="flex justify-between items-end">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white">Colaboradores</h1>
          <p className="text-slate-400 text-sm mt-1">Gerencie os perfis, PINs, jornadas e faltas dos colaboradores.</p>
        </div>
        <button
          onClick={() => open(panel?.kind === 'new' ? null : { kind: 'new' })}
          className="bg-emerald-400 hover:bg-emerald-555 text-slate-950 px-5 py-2.5 rounded-xl transition-colors font-bold text-sm shadow-md shadow-emerald-400/10 cursor-pointer"
        >
          {panel?.kind === 'new' ? 'Cancelar' : 'Novo Colaborador'}
        </button>
      </div>

      {notice && (
        <p role="status" className="bg-amber-500/10 border border-amber-500/20 text-amber-400 px-4 py-3 rounded-xl text-sm font-semibold">
          {notice}
        </p>
      )}

      {panel?.kind === 'new' && <WorkerForm onSubmit={handleCreate} onCancel={() => open(null)} />}
      {panel?.kind === 'schedule' && (
        <SchedulePanel key={panel.worker.id} worker={panel.worker} onClose={() => open(null)} />
      )}
      {panel?.kind === 'justify' && (
        <JustifyPanel key={panel.worker.id} worker={panel.worker} onClose={() => open(null)} />
      )}

      {panel?.kind === 'pin' && (
        <PinPanel
          key={panel.worker.id}
          worker={panel.worker}
          onSave={async (pin) => {
            await updateWorker(panel.worker.id, { pin_code: pin });
            open(null);
            setNotice(`PIN de ${panel.worker.full_name} trocado.`);
          }}
          onClose={() => open(null)}
        />
      )}

      <div className="bg-slate-900/40 border border-slate-800/80 rounded-2xl overflow-hidden shadow-sm">
        <WorkerTable
          workers={workers}
          onToggleActive={handleToggle}
          onEditSchedule={(worker) => open({ kind: 'schedule', worker })}
          onJustify={(worker) => open({ kind: 'justify', worker })}
          onChangePin={(worker) => open({ kind: 'pin', worker })}
        />
      </div>
    </div>
  );
}
