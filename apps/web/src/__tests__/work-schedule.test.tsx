import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptySchedule, repeatFirstDay, todayInBrasilia, validateSchedule } from '@/lib/schedule';
import DashboardPage from '@/pages/Dashboard';
import WorkersPage from '@/pages/Workers';

type Call = { table: string; steps: [string, ...unknown[]][] };
const db = vi.hoisted(() => ({
  calls: [] as { table: string; steps: [string, ...unknown[]][] }[],
  tables: {} as Record<string, unknown>,
  errors: {} as Record<string, { message: string } | undefined>,
  rpc: vi.fn(),
}));

// Imita o encadeamento do supabase-js e guarda o que foi pedido.
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: db.rpc,
    from(table: string) {
      const call: Call = { table, steps: [] };
      db.calls.push(call);
      const chain: unknown = new Proxy({}, {
        get: (_target, method: string) =>
          method === 'then'
            ? (resolve: (value: unknown) => void) => resolve({ data: db.tables[table] ?? [], error: db.errors[table] ?? null })
            : (...args: unknown[]) => { call.steps.push([method, ...args]); return chain; },
      });
      return chain;
    },
  },
}));

const steps = (table: string, method: string) =>
  db.calls.filter((c) => c.table === table).flatMap((c) => c.steps).filter(([name]) => name === method);
const ana = { id: 'ana', full_name: 'Ana', role: 'worker', boss_id: 'bia', active: true, pin_code: null, phone: null, profile_photo_path: null };
const day = (weekday: number, starts_at: string, ends_at: string, break_minutes = 60) => ({ weekday, starts_at, ends_at, break_minutes });

beforeEach(() => {
  db.calls.length = 0;
  db.errors = {};
  db.tables = { profiles: [ana], app_config: { value: 45 } };
  db.rpc.mockReset().mockResolvedValue({ data: 'nova', error: null });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const renderWorkers = () => render(<MemoryRouter><WorkersPage /></MemoryRouter>);

async function openPanel(button: string) {
  renderWorkers();
  await userEvent.click(await screen.findByRole('button', { name: new RegExp(`^${button}`) }));
}
const setTime = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('regras da jornada', () => {
  it('SPEC-003 CA-1: repetir copia o primeiro dia marcado, a partir de segunda, e não marca outros', () => {
    const draft = emptySchedule();
    draft.days[0] = { ...draft.days[0], enabled: true, startsAt: '10:00' };
    draft.days[3] = { ...draft.days[3], enabled: true, startsAt: '07:00' };
    const { days } = repeatFirstDay(draft);
    expect(days[0].startsAt).toBe('07:00');
    expect(days.filter((d) => d.enabled)).toHaveLength(2);
  });

  it.each([
    ['sem dias', {}, /pelo menos um dia/],
    ['saída antes da entrada', { enabled: true, endsAt: '07:00' }, /^Terça: a saída/],
    ['horário vazio', { enabled: true, startsAt: '' }, /^Terça: a saída/],
    ['almoço maior que o período', { enabled: true, breakMinutes: '600' }, /^Terça: o almoço/],
    ['almoço vazio', { enabled: true, breakMinutes: '' }, /^Terça: o almoço/],
  ])('SPEC-003 CA-2: recusa %s', (_name, changes, message) => {
    const draft = emptySchedule();
    Object.assign(draft.days[2], changes);
    expect(validateSchedule(draft)).toMatch(message);
  });

  it('SPEC-003 CA-13: às 22h de Brasília ainda é o mesmo dia', () => {
    expect(todayInBrasilia(new Date('2026-03-03T01:00:00Z'))).toBe('2026-03-02');
  });
});

describe('cadastro', () => {
  const fillWorker = async () => {
    renderWorkers();
    await userEvent.click(await screen.findByRole('button', { name: 'Novo funcionário' }));
    const [name, pin] = screen.getAllByRole('textbox');
    await userEvent.type(name, 'Eva');
    await userEvent.type(pin, '1234');
  };

  it('SPEC-003 CA-1: cadastra a funcionária com a jornada, repetindo o horário', async () => {
    await fillWorker();
    await userEvent.click(screen.getByLabelText('Segunda'));
    await userEvent.click(screen.getByLabelText('Terça'));
    setTime('Segunda: saída', '15:00');
    await userEvent.click(screen.getByRole('button', { name: /Repetir/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Criar funcionário' }));
    expect(await screen.findByRole('button', { name: 'Novo funcionário' })).toBeInTheDocument();
    expect(db.rpc).toHaveBeenLastCalledWith('save_work_schedule', {
      p_worker_id: 'nova',
      p_starts_on: todayInBrasilia(),
      p_late_tolerance_minutes: 10,
      p_days: [1, 2].map((weekday) => ({ weekday, starts_at: '08:00', ends_at: '15:00', break_minutes: 45 })),
    });
  });

  it('SPEC-003 CA-2: jornada errada não cadastra nada', async () => {
    await fillWorker();
    await userEvent.click(screen.getByLabelText('Sexta'));
    setTime('Sexta: saída', '07:00');
    await userEvent.click(screen.getByRole('button', { name: 'Criar funcionário' }));
    expect(await screen.findByText(/Sexta: a saída deve ser depois da entrada/)).toBeInTheDocument();
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it('avisa quando a pessoa foi cadastrada, mas a jornada falhou', async () => {
    db.rpc.mockImplementation(async (fn: string) =>
      fn === 'save_work_schedule' ? { data: null, error: { message: 'sem rede' } } : { data: 'nova', error: null });
    await fillWorker();
    await userEvent.click(screen.getByLabelText('Segunda'));
    await userEvent.click(screen.getByRole('button', { name: 'Criar funcionário' }));
    expect(await screen.findByText(/Eva foi cadastrada, mas a jornada não foi salva \(sem rede\)/)).toBeInTheDocument();
  });
});

describe('edição da jornada', () => {
  beforeEach(() => {
    db.tables.work_schedules = [
      { id: 'fim', starts_on: '2026-04-01', late_tolerance_minutes: 10, work_schedule_days: [] },
      { id: 'v1', starts_on: '2026-03-02', late_tolerance_minutes: 5, work_schedule_days: [day(1, '09:00:00', '16:00:00')] },
    ];
  });

  it('SPEC-003 CA-1, CA-3 e CA-10: parte da jornada atual e grava outra data e tolerância', async () => {
    await openPanel('Jornada');
    expect(await screen.findByLabelText('Segunda: entrada')).toHaveValue('09:00');
    expect(screen.queryByText(/01\/04\/2026/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Vale a partir de'), { target: { value: '2026-05-04' } });
    fireEvent.change(screen.getByLabelText(/Avisar atraso/), { target: { value: '15' } });
    await userEvent.click(screen.getByRole('button', { name: 'Salvar jornada' }));
    expect(await screen.findByText('Jornada atualizada.')).toBeInTheDocument();
    expect(db.rpc).toHaveBeenCalledWith('save_work_schedule', expect.objectContaining({
      p_worker_id: 'ana', p_starts_on: '2026-05-04', p_late_tolerance_minutes: 15,
    }));
  });

  it('SPEC-003 CA-2: mostra o dia errado sem chamar o banco', async () => {
    await openPanel('Jornada');
    await screen.findByLabelText('Segunda: entrada');
    setTime('Segunda: saída', '08:00');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar jornada' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Segunda: a saída');
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it('SPEC-003 CA-3: exclui uma jornada cadastrada por engano', async () => {
    await openPanel('Jornada');
    await userEvent.click(await screen.findByRole('button', { name: 'Excluir jornada de 02/03/2026' }));
    expect(await screen.findByText('Jornada atualizada.')).toBeInTheDocument();
    expect(steps('work_schedules', 'delete')).toHaveLength(1);
    expect(steps('work_schedules', 'eq')).toContainEqual(['eq', 'id', 'v1']);
  });

  it('SPEC-003 CA-14: ao reativar, pede a nova jornada', async () => {
    db.tables.profiles = [{ ...ana, active: false }];
    renderWorkers();
    const button = await screen.findByRole('button', { name: 'Ativar Ana' });
    expect(screen.queryByRole('button', { name: /^Jornada/ })).not.toBeInTheDocument();
    await userEvent.click(button);
    expect(await screen.findByText(/Informe a nova jornada/)).toBeInTheDocument();
    expect(await screen.findByText('Jornada de Ana')).toBeInTheDocument();
  });
});

describe('justificar falta', () => {
  it('SPEC-003 CA-17: grava data e motivo, e permite excluir', async () => {
    db.tables.justifications = [{ id: 'j1', absence_date: '2026-12-25', reason: 'feriado' }];
    await openPanel('Justificar falta');
    fireEvent.change(screen.getByLabelText('Data'), { target: { value: '2026-12-24' } });
    await userEvent.type(screen.getByLabelText('Motivo'), 'médico');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar justificativa' }));
    expect(await screen.findByText('Falta de 24/12/2026 justificada.')).toBeInTheDocument();
    expect(steps('justifications', 'upsert')[0]).toEqual(['upsert',
      { worker_id: 'ana', boss_id: 'bia', absence_date: '2026-12-24', reason: 'médico' }, { onConflict: 'worker_id,absence_date' }]);
    await userEvent.click(screen.getByRole('button', { name: 'Excluir justificativa de 25/12/2026' }));
    expect(await screen.findByText('Justificativa excluída.')).toBeInTheDocument();
  });

  it('SPEC-003 CA-17: sem motivo não grava; erro do banco aparece', async () => {
    await openPanel('Justificar falta');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar justificativa' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Informe a data e o motivo.');
    expect(steps('justifications', 'upsert')).toHaveLength(0);
    db.errors.justifications = { message: 'sem rede' };
    await userEvent.type(screen.getByLabelText('Motivo'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar justificativa' }));
    expect(await screen.findByText('sem rede')).toBeInTheDocument();
  });
});

describe('painel de hoje', () => {
  it('SPEC-003 CA-15 e CA-13: folga não é ausência, e o dia é o de Brasília', async () => {
    vi.useFakeTimers({ now: new Date('2026-03-03T01:00:00Z'), toFake: ['Date'] });
    db.tables = {
      profiles: [ana, { ...ana, id: 'eva', full_name: 'Eva' }],
      attendance_days: [{ worker_id: 'ana' }],
    };
    render(<DashboardPage />);
    const status = async (name: string) => (await screen.findByText(name)).closest('article')!;
    expect(within(await status('Ana')).getByText('Folga')).toBeInTheDocument();
    expect(within(await status('Eva')).getByText('Ausente')).toBeInTheDocument();
    expect(steps('time_logs', 'gte')).toEqual([['gte', 'logged_at', '2026-03-02T00:00:00-03:00']]);
    expect(steps('attendance_days', 'eq')).toContainEqual(['eq', 'work_date', '2026-03-02']);
  });
});
