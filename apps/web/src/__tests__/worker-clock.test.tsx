import { QR_CODE_VALUE } from '@ponto/shared';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WorkerClock from '@/pages/WorkerClock';

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  startCamera: vi.fn(),
  scan: undefined as ((text: string) => void) | undefined,
}));

vi.mock('@/lib/supabase', () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock('html5-qrcode', () => ({
  Html5Qrcode: class {
    isScanning = false;
    async start(_camera: unknown, _config: unknown, onScan: (text: string) => void) {
      await mocks.startCamera();
      this.isScanning = true;
      mocks.scan = onScan;
    }
    async stop() {
      this.isScanning = false;
    }
  },
}));

const getCurrentPosition = vi.fn();

function renderClock(url = '/worker/clock?type=clock_in') {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/worker" element={<p>tela do PIN</p>} />
        <Route path="/worker/home" element={<p>tela das ações</p>} />
        <Route path="/worker/clock" element={<WorkerClock />} />
      </Routes>
    </MemoryRouter>
  );
}

async function scan(text: string) {
  await waitFor(() => expect(mocks.scan).toBeDefined());
  await act(async () => mocks.scan!(text));
}

beforeEach(() => {
  mocks.scan = undefined;
  mocks.startCamera.mockReset().mockResolvedValue(undefined);
  mocks.rpc.mockReset().mockResolvedValue({ error: null });
  getCurrentPosition.mockReset().mockImplementation((ok: PositionCallback) =>
    ok({
      coords: { latitude: -8.05, longitude: -34.9, accuracy: 12 },
      timestamp: Date.parse('2026-05-05T11:00:00Z'),
    } as GeolocationPosition)
  );
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { geolocation: { getCurrentPosition } }));
  localStorage.setItem(
    'ponto_worker_session',
    JSON.stringify({ userId: 'w1', fullName: 'Ana', bossId: 'b1', pin: '1234' })
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('WorkerClock', () => {
  it('registers the clock-in with PIN, QR code and GPS', async () => {
    renderClock();
    await scan(QR_CODE_VALUE);
    expect(await screen.findByText('Entrada registrada')).toBeInTheDocument();
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('register_time_log_by_pin', {
      input_pin: '1234',
      input_log_type: 'clock_in',
      input_qr_code_value: QR_CODE_VALUE,
      input_location_latitude: -8.05,
      input_location_longitude: -34.9,
      input_location_accuracy_meters: 12,
      input_location_captured_at: '2026-05-05T11:00:00.000Z',
      input_notes: null,
    });
  });

  it('SPEC-005 CA-3: sends the note typed while the camera is open', async () => {
    renderClock();
    await waitFor(() => expect(mocks.scan).toBeDefined());
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Escrever um recado' }));
    await userEvent.type(screen.getByLabelText('Recado para o responsável'), 'Consulta médica');
    await scan(QR_CODE_VALUE);
    await screen.findByText('Entrada registrada');
    expect(mocks.rpc.mock.calls[0][1].input_notes).toBe('Consulta médica');
  });

  it('rejects a wrong QR code without registering anything', async () => {
    renderClock();
    await scan('outro-codigo');
    expect(await screen.findByText(/QR Code inválido/)).toBeInTheDocument();
    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('does not register when GPS permission is denied', async () => {
    getCurrentPosition.mockImplementation((_ok, fail) => fail({ code: 1, PERMISSION_DENIED: 1 }));
    renderClock();
    await scan(QR_CODE_VALUE);
    expect(await screen.findByText(/Você negou o acesso ao GPS/)).toBeInTheDocument();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('shows the server error and lets the worker try again', async () => {
    mocks.rpc.mockResolvedValueOnce({ error: { message: 'Invalid PIN' } });
    renderClock();
    await scan(QR_CODE_VALUE);
    expect(await screen.findByText('Invalid PIN')).toBeInTheDocument();

    mocks.scan = undefined;
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await scan(QR_CODE_VALUE);
    expect(await screen.findByText('Entrada registrada')).toBeInTheDocument();
  });

  it.each([
    ['clock_in', 'Entrada registrada'],
    ['clock_out', 'Saída registrada'],
    ['lunch_start', 'Saída para o almoço registrada'],
    ['lunch_end', 'Volta do almoço registrada'],
  ])('SPEC-005 CA-4: %s shows what was saved and the time until "Pronto" is tapped', async (type, title) => {
    vi.useFakeTimers({ now: new Date('2026-05-05T10:58:00Z'), shouldAdvanceTime: true });
    renderClock(`/worker/clock?type=${type}`);
    await scan(QR_CODE_VALUE);
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.getByText('07:58')).toBeInTheDocument();
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(screen.getByText(title)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pronto' }));
    expect(await screen.findByText('tela das ações')).toBeInTheDocument();
  });

  it('SPEC-005 CA-5: says the punch was not saved, or that it could not be confirmed when offline', async () => {
    mocks.rpc.mockResolvedValueOnce({ error: { message: 'Invalid PIN' } });
    renderClock();
    await scan(QR_CODE_VALUE);
    expect(await screen.findByText('O ponto não foi registrado')).toBeInTheDocument();

    mocks.rpc.mockResolvedValueOnce({ error: { message: 'TypeError: Failed to fetch' } });
    mocks.scan = undefined;
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await scan(QR_CODE_VALUE);
    expect(await screen.findByText('Não deu para confirmar')).toBeInTheDocument();
    expect(screen.queryByText('O ponto não foi registrado')).not.toBeInTheDocument();
  });

  it('SPEC-002 CA-9: explains when the PIN is no longer valid', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: [] });
    renderClock();
    await scan(QR_CODE_VALUE);
    expect(await screen.findByText('PIN inválido. Saia e entre de novo com o seu PIN.')).toBeInTheDocument();
    expect(screen.queryByText('Entrada registrada')).not.toBeInTheDocument();
  });

  it('explains when the camera cannot be opened', async () => {
    mocks.startCamera.mockRejectedValue(new Error('NotAllowedError'));
    renderClock();
    expect(await screen.findByText(/Não foi possível acessar a câmera/)).toBeInTheDocument();
  });

  it.each([
    ['there is no worker session', () => localStorage.clear(), '/worker/clock?type=clock_in'],
    ['the action is missing', () => {}, '/worker/clock'],
  ])('goes back to the PIN screen when %s', async (_name, arrange, url) => {
    arrange();
    renderClock(url);
    expect(await screen.findByText('tela do PIN')).toBeInTheDocument();
  });
});
