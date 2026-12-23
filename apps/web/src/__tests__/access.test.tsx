import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import WorkerPinLogin from '@/pages/WorkerPinLogin';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), getSession: vi.fn() }));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: mocks.rpc,
    auth: {
      getSession: mocks.getSession,
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  },
}));

function renderAt(url: string) {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/login" element={<p>tela de login</p>} />
        <Route path="/admin" element={<ProtectedRoute><p>painel</p></ProtectedRoute>} />
        <Route path="/worker" element={<WorkerPinLogin />} />
        <Route path="/worker/home" element={<p>tela inicial</p>} />
      </Routes>
    </MemoryRouter>
  );
}

async function typePin(pin: string) {
  for (const digit of pin) await userEvent.click(screen.getByRole('button', { name: digit }));
}

beforeEach(() => {
  mocks.rpc.mockReset();
  mocks.getSession.mockReset();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('ProtectedRoute', () => {
  it('sends visitors without a session to the login page', async () => {
    mocks.getSession.mockResolvedValue({ data: { session: null } });
    renderAt('/admin');
    expect(await screen.findByText('tela de login')).toBeInTheDocument();
    expect(screen.queryByText('painel')).not.toBeInTheDocument();
  });

  it('shows the panel to a signed-in boss', async () => {
    mocks.getSession.mockResolvedValue({ data: { session: { user: { id: 'b1' } } } });
    renderAt('/admin');
    expect(await screen.findByText('painel')).toBeInTheDocument();
  });
});

describe('WorkerPinLogin', () => {
  it('checks the PIN on the fourth digit and opens the worker home', async () => {
    mocks.rpc.mockResolvedValue({ data: [{ user_id: 'w1', full_name: 'Ana', boss_id: 'b1' }], error: null });
    renderAt('/worker');
    await typePin('123');
    expect(mocks.rpc).not.toHaveBeenCalled();
    await typePin('4');
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('verify_pin', { input_pin: '1234' });
    expect(await screen.findByText('tela inicial')).toBeInTheDocument();
  });

  it.each([
    ['the server rejects it', { data: null, error: { message: 'Invalid PIN' } }, 'Invalid PIN'],
    ['no worker matches', { data: [], error: null }, 'PIN inválido'],
  ])('stays on the screen without a session when %s', async (_name, response, message) => {
    mocks.rpc.mockResolvedValue(response);
    renderAt('/worker');
    await typePin('9999');
    expect(await screen.findByText(message)).toBeInTheDocument();
    await waitFor(() => expect(localStorage.getItem('ponto_worker_session')).toBeNull());
  });
});
