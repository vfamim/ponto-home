import { useEffect, useState } from 'react';
import type { Profile } from '@ponto/shared';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { JustifyPanel } from '@/components/JustifyPanel';
import { PinPanel } from '@/components/PinPanel';
import { SchedulePanel } from '@/components/SchedulePanel';
import { StatusBanner } from '@/components/StatusBanner';
import { WorkerDetail, type WorkerPanel } from '@/components/WorkerDetail';
import { WorkerForm } from '@/components/WorkerForm';
import { Avatar, Icon, Section, Spinner, ui } from '@/components/ui';
import { useToday } from '@/hooks/useToday';
import { useWorkers } from '@/hooks/useWorkers';
import { describeWeek, type ScheduleVersion } from '@/lib/schedule';
import { fetchCurrentSchedules } from '@/lib/scheduleApi';

type Panel = 'new' | WorkerPanel | null;

export default function WorkersPage() {
  const { workers, loading, createWorker, updateWorker, toggleWorkerActive } = useWorkers();
  const { days } = useToday();
  const { workerId } = useParams();
  const navigate = useNavigate();
  const [panel, setPanel] = useState<Panel>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [starting, setStarting] = useState(true);
  const [schedules, setSchedules] = useState<Record<string, ScheduleVersion> | null>(null);

  // Ao fechar um painel, a jornada pode ter mudado.
  useEffect(() => {
    if (panel === null) fetchCurrentSchedules().then(setSchedules, () => setSchedules(null));
  }, [panel, workers]);

  // Trocar de pessoa (inclusive pelo botão voltar do aparelho) fecha o painel da anterior.
  useEffect(() => setPanel(null), [workerId]);

  // Só na primeira carga: recarregar a lista não pode fechar um formulário aberto.
  if (starting && !loading) setStarting(false);
  if (starting) return <Spinner />;

  const chosen = workers.find((worker) => worker.id === workerId);
  // No computador, lista e pessoa ficam lado a lado, e a primeira já vem aberta.
  const shown = chosen ?? workers.find((worker) => worker.active) ?? workers[0];
  const scheduleOf = (worker: Profile) => (schedules ? describeWeek(schedules[worker.id]) : 'Ver ou mudar');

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

  const handleToggle = async (worker: Profile) => {
    const active = !worker.active;
    try {
      await toggleWorkerActive(worker.id, active);
    } catch (err: unknown) {
      open(null);
      setNotice(err instanceof Error ? err.message : 'Não foi possível salvar. Tente de novo.');
      return;
    }
    open(active ? 'schedule' : null);
    if (active) setNotice('Reativada. Informe a nova jornada: a anterior foi encerrada na desativação.');
  };

  if (panel === 'new') {
    return (
      <div className="space-y-5">
        <button type="button" onClick={() => open(null)} className={`${ui.link} -ml-1.5`}><Icon name="left" />Funcionários</button>
        <h1 className={ui.title}>Novo funcionário</h1>
        <WorkerForm onSubmit={handleCreate} onCancel={() => open(null)} />
      </div>
    );
  }

  const list = (group: Profile[]) => (
    <ul className={`${ui.card} divide-y divide-line overflow-hidden`}>
      {group.map((worker) => (
        <li key={worker.id}>
          <Link to={`/admin/workers/${worker.id}`} onClick={() => setNotice(null)} className={`${ui.row} ${worker === shown ? 'lg:bg-tint' : ''}`}>
            <Avatar worker={worker} />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{worker.full_name}</span>
              <span className="block text-[0.9375rem] text-sub">
                {!worker.active ? 'Sem acesso ao ponto' : schedules ? describeWeek(schedules[worker.id]) : ''}
              </span>
            </span>
            <Icon name="right" className="size-5 text-sub lg:hidden" />
          </Link>
        </li>
      ))}
    </ul>
  );
  const active = workers.filter((worker) => worker.active);
  const inactive = workers.filter((worker) => !worker.active);

  return (
    <div className="space-y-5">
      <div className={`flex-wrap items-center justify-between gap-3 ${chosen ? 'hidden lg:flex' : 'flex'}`}>
        <h1 className={ui.title}>Funcionários</h1>
        <button type="button" onClick={() => open('new')} aria-label="Novo funcionário" className={`${ui.primary} max-sm:size-12 max-sm:rounded-full max-sm:px-0`}>
          <Icon name="plus" />
          <span className="max-sm:hidden">Novo funcionário</span>
        </button>
      </div>

      {notice && <StatusBanner type="warning" message={notice} />}

      {!shown ? (
        <p className={`${ui.card} p-6 text-center text-sub`}>Nenhum funcionário cadastrado.</p>
      ) : (
        <div className="lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start lg:gap-6">
          <div className={`space-y-6 ${chosen ? 'hidden lg:block' : ''}`}>
            {active.length > 0 && <Section title="Ativos">{list(active)}</Section>}
            {inactive.length > 0 && <Section title="Desativados">{list(inactive)}</Section>}
          </div>

          <div className={`space-y-3 ${chosen ? '' : 'hidden lg:block'}`}>
            <button type="button" onClick={() => (panel ? open(null) : navigate('/admin/workers'))}
              className={`${ui.link} -ml-1.5 ${panel ? '' : 'lg:hidden'}`}>
              <Icon name="left" />
              {panel ? shown.full_name : 'Funcionários'}
            </button>
            {panel === null && (
              <WorkerDetail key={shown.id} worker={shown} day={days.find((day) => day.profile.id === shown.id && shown.active)}
                schedule={scheduleOf(shown)} onOpen={open} onToggleActive={() => handleToggle(shown)} />
            )}
            {panel === 'schedule' && <SchedulePanel key={shown.id} worker={shown} onClose={() => open(null)} />}
            {panel === 'justify' && <JustifyPanel key={shown.id} worker={shown} onClose={() => open(null)} />}
            {panel === 'pin' && (
              <PinPanel
                key={shown.id}
                worker={shown}
                onSave={async (pin) => {
                  await updateWorker(shown.id, { pin_code: pin });
                  open(null);
                  setNotice(`PIN de ${shown.full_name} trocado.`);
                }}
                onClose={() => open(null)}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
