import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PinPanel } from '@/components/PinPanel';
import { useAuth } from '@/hooks/useAuth';
import { useWorkers } from '@/hooks/useWorkers';
import NewPasswordPage from '@/pages/NewPassword';
import SettingsPage from '@/pages/Settings';
import type { Profile } from '@ponto/shared';

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  updateUser: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  rpc: vi.fn(),
  invoke: vi.fn(),
  update: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: mocks.getSession,
      updateUser: mocks.updateUser,
      resetPasswordForEmail: mocks.resetPasswordForEmail,
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
    rpc: mocks.rpc,
    functions: { invoke: mocks.invoke },
    from: () => {
      const query = {
        select: () => query,
        order: () => Promise.resolve({ data: [], error: null }),
        eq: () => query,
        in: () => Promise.resolve({ data: [], error: null }),
        update: (values: unknown) => ({ eq: () => mocks.update(values) }),
      };
      return query;
    },
  },
}));

const PIN_TAKEN = { code: '23505', message: 'duplicate key value violates unique constraint "profiles_active_pin_key"' };

beforeEach(() => {
  Object.values(mocks).forEach((mock) => mock.mockReset());
  mocks.getSession.mockResolvedValue({ data: { session: { user: { email: 'bia@exemplo.com' } } } });
  mocks.updateUser.mockResolvedValue({ error: null });
  mocks.resetPasswordForEmail.mockResolvedValue({ error: null });
});
afterEach(cleanup);

function renderNewPassword() {
  render(
    <MemoryRouter initialEntries={['/nova-senha']}>
      <Routes>
        <Route path="/nova-senha" element={<NewPasswordPage />} />
        <Route path="/admin" element={<p>painel</p>} />
      </Routes>
    </MemoryRouter>
  );
}

async function fillPassword(first: string, second: string) {
  await userEvent.type(await screen.findByLabelText('Nova senha'), first);
  await userEvent.type(screen.getByLabelText('Repita a nova senha'), second);
  await userEvent.click(screen.getByRole('button', { name: 'Salvar senha' }));
}

describe('SPEC-004 CA-5 e CA-6: nova senha', () => {
  it('salva a senha e abre o painel', async () => {
    renderNewPassword();
    await fillPassword('uma-senha-boa', 'uma-senha-boa');
    expect(await screen.findByText('painel')).toBeInTheDocument();
    expect(mocks.updateUser).toHaveBeenCalledWith({ password: 'uma-senha-boa' });
  });

  it.each([
    ['curta', 'curta', /pelo menos 8/],
    ['uma-senha-boa', 'outra-senha', /diferentes/],
  ])('não envia senha curta nem diferente', async (first, second, message) => {
    renderNewPassword();
    await fillPassword(first, second);
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });

  it('explica quando o servidor recusa a senha', async () => {
    mocks.updateUser.mockResolvedValue({ error: { code: 'same_password', message: 'x' } });
    renderNewPassword();
    await fillPassword('uma-senha-boa', 'uma-senha-boa');
    expect(await screen.findByText('Escolha uma senha diferente da atual.')).toBeInTheDocument();
  });

  it('SPEC-004 CA-6: quem está logado chega à troca de senha por Configurações', async () => {
    render(
      <MemoryRouter initialEntries={['/admin/settings']}>
        <Routes>
          <Route path="/admin/settings" element={<SettingsPage />} />
          <Route path="/nova-senha" element={<NewPasswordPage />} />
        </Routes>
      </MemoryRouter>
    );
    await userEvent.click(await screen.findByRole('link', { name: 'Trocar minha senha' }));
    expect(await screen.findByLabelText('Nova senha')).toBeInTheDocument();
  });

  it('link vencido mostra como pedir outro', async () => {
    mocks.getSession.mockResolvedValue({ data: { session: null } });
    renderNewPassword();
    expect(await screen.findByText(/venceu ou já foi usado/)).toBeInTheDocument();
    expect(screen.getByRole('link')).toHaveAttribute('href', '/login');
  });

  it('o e-mail de recuperação leva para a tela de nova senha', async () => {
    function Reset() {
      const { resetPassword } = useAuth();
      return <button onClick={() => resetPassword('bia@exemplo.com')}>pedir</button>;
    }
    render(<Reset />);
    await userEvent.click(screen.getByText('pedir'));
    expect(mocks.resetPasswordForEmail).toHaveBeenCalledWith('bia@exemplo.com', {
      redirectTo: `${window.location.origin}/nova-senha`,
    });
  });
});

function Harness({ action }: { action: (api: ReturnType<typeof useWorkers>) => Promise<unknown> }) {
  const api = useWorkers();
  return (
    <button onClick={(e) => {
      const button = e.currentTarget;
      action(api).then(() => 'ok', (error: Error) => error.message).then((text) => { button.title = text; });
    }}>agir</button>
  );
}

async function run(action: (api: ReturnType<typeof useWorkers>) => Promise<unknown>) {
  render(<Harness action={action} />);
  const button = screen.getByText('agir');
  await userEvent.click(button);
  await waitFor(() => expect(button.title).not.toBe(''));
  return button.title;
}

describe('SPEC-004 CA-1 e CA-2: recusas do banco', () => {
  const ana = { full_name: 'Ana', pin_code: '1111', phone: '' };

  it('PIN em uso vira pedido de outro PIN, sem segunda tentativa', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: PIN_TAKEN });
    expect(await run((api) => api.createWorker(ana))).toBe('Este PIN não está disponível. Escolha outro.');
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('limite aparece com o texto do banco ao cadastrar e ao reativar', async () => {
    const limit = { code: '23514', message: 'Limite de 3 funcionárias ativas. Desative uma para continuar.' };
    mocks.rpc.mockResolvedValue({ data: null, error: limit });
    expect(await run((api) => api.createWorker(ana))).toBe(limit.message);
    cleanup();
    mocks.update.mockResolvedValue({ error: limit });
    expect(await run((api) => api.toggleWorkerActive('w1', true))).toBe(limit.message);
  });
});

describe('SPEC-004 CA-4: trocar PIN', () => {
  const worker = { id: 'w1', full_name: 'Ana' } as Profile;

  it('só aceita 4 números', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<PinPanel worker={worker} onSave={onSave} onClose={() => {}} />);
    const input = screen.getByLabelText(/Novo PIN/);
    await userEvent.type(input, '12a');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar PIN' }));
    expect(screen.getByRole('alert')).toHaveTextContent('4 números');
    expect(onSave).not.toHaveBeenCalled();
    await userEvent.type(input, '78');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar PIN' }));
    expect(onSave).toHaveBeenCalledWith('1278');
  });

  it('mostra a recusa e deixa tentar de novo', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('Este PIN não está disponível. Escolha outro.'));
    render(<PinPanel worker={worker} onSave={onSave} onClose={() => {}} />);
    await userEvent.type(screen.getByLabelText(/Novo PIN/), '1111');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar PIN' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Escolha outro');
    expect(screen.getByRole('button', { name: 'Salvar PIN' })).toBeEnabled();
  });
});
