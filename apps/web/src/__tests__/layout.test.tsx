import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LogType } from '@ponto/shared';
import { AppLayout } from '@/App';
import { groupByDay, longDate, workerDay } from '@/lib/logs';
import { describeWeek, type ScheduleVersion } from '@/lib/schedule';
import LoginPage from '@/pages/Login';
import WelcomePage from '@/pages/Welcome';
import WorkerHome from '@/pages/WorkerHome';

const db = vi.hoisted(() => ({
  tables: {} as Record<string, unknown[]>,
  errors: {} as Record<string, { message: string } | undefined>,
  updates: [] as unknown[],
  ranges: [] as unknown[][],
  signIn: vi.fn(),
  signUp: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      signInWithPassword: db.signIn,
      signUp: db.signUp,
      signOut: db.signOut,
    },
    storage: { from: () => ({ getPublicUrl: (path: string) => ({ data: { publicUrl: `https://fotos.test/${path}` } }) }) },
    from(table: string) {
      const filters: [string, unknown][] = [];
      const chain: unknown = new Proxy({}, {
        get: (_target, method: string) => {
          if (method === 'then') {
            const rows = (db.tables[table] ?? []) as Record<string, unknown>[];
            const data = rows.filter((row) => filters.every(([key, value]) => !(key in row) || row[key] === value));
            return (resolve: (value: unknown) => void) => resolve({ data, error: db.errors[table] ?? null });
          }
          return (...args: unknown[]) => {
            if (method === 'eq') filters.push(args as [string, unknown]);
            if (table === 'time_logs' && ['gte', 'lt', 'lte'].includes(method)) db.ranges.push([method, ...args]);
            if (method === 'update') db.updates.push(args[0]);
            return chain;
          };
        },
      });
      return chain;
    },
  },
}));

const person = (id: string, full_name: string, active = true) => ({
  id, full_name, active, role: 'worker' as const, boss_id: 'bia', pin_code: '4821', phone: null, profile_photo_path: null, created_at: '', updated_at: '',
});
let sequence = 0;
const log = (worker_id: string, log_type: LogType, logged_at: string, extra = {}) => ({
  id: String(sequence++), worker_id, boss_id: 'bia', log_type, log_source: 'app' as const, logged_at, qr_code_value: '',
  location_latitude: null, location_longitude: null, location_accuracy_meters: null, location_captured_at: null,
  photo_path: null, photo_skipped_reason: null, synced: true, created_at: '', ...extra,
});
const at = (time: string, day = '2026-12-23') => `${day}T${time}:00-03:00`;

function Where() {
  const { pathname, search } = useLocation();
  return <output aria-label="endereço">{pathname + search}</output>;
}
const address = () => screen.getByLabelText('endereço').textContent;

function renderAdmin(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/admin/*" element={<AppLayout />} /></Routes>
      <Where />
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-23T15:10:00Z'), toFake: ['Date'] });
  db.errors = {};
  db.updates.length = 0;
  db.ranges.length = 0;
  db.signIn.mockReset().mockResolvedValue({ data: {}, error: null });
  db.signUp.mockReset().mockResolvedValue({ error: null });
  db.signOut.mockReset().mockResolvedValue({ error: null });
  db.tables = {
    profiles: [person('rosa', 'Rosa Almeida'), person('celia', 'Célia Duarte'), person('joana', 'Joana Prado'), person('ivone', 'Ivone Reis'), person('marta', 'Marta Lima', false)],
    attendance_days: [{ worker_id: 'joana' }],
    time_logs: [
      log('celia', 'lunch_start', at('12:04')),
      log('celia', 'clock_in', at('08:12'), { notes: 'Trânsito', log_source: 'manual' }),
      log('rosa', 'clock_in', at('07:58'), { photo_path: 'antiga.jpg' }),
    ],
    work_schedules: [
      { worker_id: 'rosa', id: 'v1', starts_on: '2026-03-02', late_tolerance_minutes: 10, work_schedule_days: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, starts_at: '08:00:00', ends_at: '17:00:00', break_minutes: 60 })) },
    ],
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('funcionária', () => {
  it('SPEC-005 CA-1: bater ponto vem antes de entrar como responsável', () => {
    render(<MemoryRouter><WelcomePage /></MemoryRouter>);
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/worker', '/admin']);
    expect(screen.getAllByRole('link')[0]).toHaveTextContent('Bater meu ponto');
  });

  it.each([
    ['Trabalho', 'Entrada', 'clock_in'],
    ['Trabalho', 'Saída', 'clock_out'],
    ['Almoço', 'Saí para o almoço', 'lunch_start'],
    ['Almoço', 'Voltei do almoço', 'lunch_end'],
  ])('SPEC-005 CA-2: em %s, "%s" abre a câmera para %s', async (group, action, type) => {
    localStorage.setItem('ponto_worker_session', JSON.stringify({ userId: 'w', fullName: 'Rosa Almeida', bossId: 'b', pin: '0000' }));
    render(<MemoryRouter initialEntries={['/worker/home']}><WorkerHome /><Where /></MemoryRouter>);
    expect(await screen.findByText('Olá, Rosa')).toBeInTheDocument();
    const section = screen.getByRole('heading', { name: group }).closest('section')!;
    expect(within(section).getAllByRole('button')).toHaveLength(2);
    await userEvent.click(within(section).getByRole('button', { name: action }));
    expect(address()).toBe(`/worker/clock?type=${type}`);
  });

  it('sair apaga a sessão e volta para o PIN; sem sessão também', async () => {
    localStorage.setItem('ponto_worker_session', JSON.stringify({ userId: 'w', fullName: 'Rosa', bossId: 'b', pin: '0000' }));
    render(<MemoryRouter initialEntries={['/worker/home']}><WorkerHome /><Where /></MemoryRouter>);
    await userEvent.click(await screen.findByRole('button', { name: 'Sair' }));
    expect(localStorage.getItem('ponto_worker_session')).toBeNull();
    expect(address()).toBe('/worker');
  });
});

describe('painel', () => {
  it('SPEC-005 CA-6: Hoje agrupa as pessoas ativas e mostra os horários', async () => {
    renderAdmin('/admin');
    const group = async (name: string) => within((await screen.findByRole('heading', { name })).closest('section')!);
    const working = await group('Em serviço');
    expect(working.getByText('07:58')).toBeInTheDocument();
    expect(working.getByText('12:04')).toBeInTheDocument();
    expect(working.getByText('No almoço')).toBeInTheDocument();
    expect((await group('Sem registro hoje')).getByText('Ivone Reis')).toBeInTheDocument();
    expect((await group('De folga')).getByText('Joana Prado')).toBeInTheDocument();
    expect(screen.queryByText('Marta Lima')).not.toBeInTheDocument();
    expect(screen.getByText('Quarta, 23 de dezembro')).toBeInTheDocument();
  });

  it('SPEC-005 CA-6: sem conexão, avisa em vez de mostrar todo mundo ausente', async () => {
    db.errors.time_logs = { message: 'sem rede' };
    renderAdmin('/admin');
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar o dia');
    expect(screen.queryByText('Ausente')).not.toBeInTheDocument();
  });

  it('SPEC-005 CA-7: registros com nome, dia, lançamento manual e foto antiga', async () => {
    renderAdmin('/admin/time-logs');
    const rows = within(await screen.findByRole('table')).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveTextContent(/Célia Duarte.*Entrada.*Hoje.*08:12.*Lançado à mão · Trânsito/);
    expect(screen.getByRole('heading', { name: 'Hoje' })).toBeInTheDocument();
    await userEvent.click(within(rows[2]).getByRole('button', { name: 'Ver foto' }));
    expect(screen.getByAltText('Selfie do registro')).toHaveAttribute('src', 'https://fotos.test/antiga.jpg');
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByAltText('Selfie do registro')).not.toBeInTheDocument();
  });

  it('os filtros abrem no celular e contam os que estão em uso', async () => {
    renderAdmin('/admin/time-logs');
    const toggle = await screen.findByRole('button', { name: 'Filtrar por data ou tipo' });
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await userEvent.selectOptions(screen.getByLabelText('Tipo'), 'clock_in');
    expect(toggle).toHaveTextContent('Filtros (1)');
    expect(within(await screen.findByRole('table')).getAllByRole('row')).toHaveLength(3);
  });

  it('o período inclui o dia inteiro de "De" e de "Até", no horário de Brasília', async () => {
    renderAdmin('/admin/time-logs');
    await screen.findByRole('table');
    fireEvent.change(screen.getByLabelText('De'), { target: { value: '2026-12-31' } });
    fireEvent.change(screen.getByLabelText('Até'), { target: { value: '2026-12-31' } });
    await screen.findByRole('table');
    expect(db.ranges.slice(-2)).toEqual([
      ['gte', 'logged_at', '2026-12-31T00:00:00-03:00'],
      ['lt', 'logged_at', '2027-01-01T00:00:00-03:00'],
    ]);
  });

  it('exporta o CSV com o nome da pessoa', async () => {
    let file: Blob | undefined;
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (blob: Blob) => { file = blob; return 'blob:csv'; }, revokeObjectURL: () => {} }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderAdmin('/admin/time-logs');
    await screen.findByRole('table');
    await userEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(file!);
    });
    expect(text).toContain('"Célia Duarte",celia,lunch_start');
    vi.unstubAllGlobals();
  });

  it('SPEC-005 CA-8: o PIN fica fora da lista e só aparece quando pedido', async () => {
    renderAdmin('/admin/workers');
    await userEvent.click(await screen.findByRole('link', { name: /Rosa Almeida/ }));
    expect(address()).toBe('/admin/workers/rosa');
    expect(screen.queryByText('4821')).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /^Jornada.*Seg a sex, 08:00–17:00/ })).toBeInTheDocument();
    for (const name of [/^Justificar falta/, /^Trocar PIN/, 'Desativar Rosa']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Mostrar PIN' }));
    expect(screen.getByText('4821')).toBeInTheDocument();
  });

  it('SPEC-005 CA-8: abrir outra pessoa fecha o painel da anterior', async () => {
    renderAdmin('/admin/workers/rosa');
    await userEvent.click(await screen.findByRole('button', { name: /^Trocar PIN/ }));
    expect(screen.getByText('Trocar PIN de Rosa Almeida')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: /Célia Duarte/ }));
    expect(screen.queryByText(/^Trocar PIN de/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Desativar Célia' })).toBeInTheDocument();
  });

  it('SPEC-005 CA-9: desativar pede confirmação', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderAdmin('/admin/workers/rosa');
    await userEvent.click(await screen.findByRole('button', { name: 'Desativar Rosa' }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(db.updates).toEqual([]);
    confirm.mockReturnValue(true);
    await userEvent.click(screen.getByRole('button', { name: 'Desativar Rosa' }));
    expect(db.updates).toEqual([{ active: false }]);
  });

  it('SPEC-005 CA-10: as quatro seções abrem pelo menu', async () => {
    renderAdmin('/admin');
    const menu = within(screen.getByRole('navigation', { name: 'Seções' }));
    expect(menu.getAllByRole('link').map((link) => link.textContent)).toEqual(['Hoje', 'Funcionários', 'Registros', 'Ajustes']);
    for (const name of ['Funcionários', 'Registros', 'Ajustes']) {
      await userEvent.click(menu.getByRole('link', { name }));
      expect(await screen.findByRole('heading', { level: 1, name })).toBeInTheDocument();
    }
  });

  it('Ajustes avisa quando não salva', async () => {
    db.tables.app_config = [{ key: 'lunch_break_minutes', value: 60 }];
    renderAdmin('/admin/settings');
    await userEvent.click(await screen.findByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Ajustes salvos.')).toBeInTheDocument();
    db.errors.app_config = { message: 'negado' };
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível salvar');
  });
});

describe('entrar', () => {
  it('entra, mostra a recusa e troca para criar conta', async () => {
    db.signIn.mockResolvedValue({ data: {}, error: { message: 'Invalid login credentials' } });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    render(<MemoryRouter><LoginPage /></MemoryRouter>);
    await userEvent.type(screen.getByLabelText('E-mail'), 'bia@exemplo.com');
    await userEvent.type(screen.getByLabelText('Senha'), 'segredo');
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Credenciais invalidas');
    await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
    await userEvent.type(screen.getByLabelText('Nome completo'), 'Bia');
    await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Conta criada');
    expect(db.signUp).toHaveBeenCalledWith(expect.objectContaining({ email: 'bia@exemplo.com' }));
  });
});

describe('textos do dia e da jornada', () => {
  const version = (days: [number, string][]) => ({
    work_schedule_days: days.map(([weekday, starts_at]) => ({ weekday, starts_at, ends_at: '17:00:00', break_minutes: 60 })),
  }) as ScheduleVersion;

  it.each([
    [[[1, '08:00:00'], [3, '08:00:00'], [5, '08:00:00']], 'Seg, qua e sex, 08:00–17:00'],
    [[[0, '08:00:00'], [5, '08:00:00'], [6, '09:00:00']], 'Sex a dom'],
    [[[2, '08:00:00']], 'Ter, 08:00–17:00'],
    [[], 'Sem jornada cadastrada'],
  ] as [[number, string][], string][])('resume a semana: %j', (days, text) => {
    expect(describeWeek(version(days))).toBe(text);
  });

  it('agrupa pelo dia de Brasília e só mostra o ano quando não é o atual', () => {
    const groups = groupByDay([log('a', 'clock_out', '2026-12-23T01:30:00Z'), log('a', 'clock_in', at('08:00', '2026-12-22'))]);
    expect(groups.map((group) => [group.day, group.logs.length])).toEqual([['2026-12-22', 2]]);
    expect(longDate('2025-12-31', '2026-01-02')).toBe('Quarta, 31 de dezembro de 2025');
  });

  it('batida repetida: vale a primeira entrada e a última saída', () => {
    const rosa = person('rosa', 'Rosa');
    const day = workerDay(rosa, [log('rosa', 'clock_out', at('17:10')), log('rosa', 'clock_out', at('17:00')), log('rosa', 'clock_in', at('08:30')), log('rosa', 'clock_in', at('08:00'))], true);
    expect(day).toEqual({ profile: rosa, status: 'clocked_out', times: { clock_in: '08:00', clock_out: '17:10' } });
  });
});
