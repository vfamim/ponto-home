import { StatusBanner } from '@/components/StatusBanner';
import { LogList } from '@/components/TimeLogTable';
import { WorkerDayCard } from '@/components/WorkerDayCard';
import { Section, Spinner, ui } from '@/components/ui';
import { useToday } from '@/hooks/useToday';
import { longDate, type WorkerDay } from '@/lib/logs';
import { todayInBrasilia } from '@/lib/schedule';

const GROUPS: { title: string; statuses: WorkerDay['status'][] }[] = [
  { title: 'Em serviço', statuses: ['clocked_in', 'on_lunch'] },
  { title: 'Sem registro hoje', statuses: ['absent'] },
  { title: 'Já saiu', statuses: ['clocked_out'] },
  { title: 'De folga', statuses: ['day_off'] },
];

export default function DashboardPage() {
  const { days, logs, loading, failed } = useToday();
  if (loading) return <Spinner />;

  const names = Object.fromEntries(days.map(({ profile }) => [profile.id, profile.full_name]));

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sub">{longDate(todayInBrasilia())}</p>
        <h1 className={ui.title}>Hoje</h1>
      </div>

      {failed ? (
        <StatusBanner type="error" message="Não foi possível carregar o dia. Confira a internet e abra de novo." />
      ) : (
        <>
          {days.length === 0 && <p className={`${ui.card} p-6 text-center text-sub`}>Nenhum funcionário ativo. Cadastre em Funcionários.</p>}
          {GROUPS.map(({ title, statuses }) => {
            const group = days.filter((day) => statuses.includes(day.status));
            return group.length > 0 && (
              <Section key={title} title={title}>
                <div className="grid gap-3 lg:grid-cols-2 lg:gap-4">
                  {group.map((day) => <WorkerDayCard key={day.profile.id} day={day} />)}
                </div>
              </Section>
            );
          })}
          {logs.length > 0 && (
            <div className="hidden lg:block">
              <Section title="Últimas batidas"><LogList logs={logs.slice(0, 6)} names={names} /></Section>
            </div>
          )}
        </>
      )}
    </div>
  );
}
