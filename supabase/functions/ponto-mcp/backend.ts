// Backend real: chama as funcoes agent_* do Postgres pelo PostgREST,
// usando a service role (so a edge function tem essa chave).
import {
  BackendError,
  type Backend,
  type CreateWorkerInput,
  type HoursInput,
  type PeriodInput,
  type SetActiveInput,
} from './handler.ts';

interface RpcClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{
    data: unknown;
    error: { code?: string; message: string } | null;
  }>;
}

// Codigos SQLSTATE usados nas funcoes da migration 014.
const UNAUTHORIZED = '28000';
const INVALID_INPUT = '22023';

async function call(client: RpcClient, fn: string, args: Record<string, unknown>) {
  const { data, error } = await client.rpc(fn, args);
  if (error) {
    if (error.code === UNAUTHORIZED) throw new BackendError(error.message, true);
    if (error.code === INVALID_INPUT) throw new BackendError(error.message);
    throw new Error(`${fn} falhou: ${error.code ?? ''} ${error.message}`);
  }
  return data;
}

function period(tokenHash: string, input: PeriodInput) {
  return {
    input_token_hash: tokenHash,
    input_worker_id: input.funcionaria_id ?? null,
    input_from: input.de ?? null,
    input_to: input.ate ?? null,
  };
}

export function createSupabaseBackend(client: RpcClient): Backend {
  return {
    whoami: (tokenHash) => call(client, 'agent_whoami', { input_token_hash: tokenHash }),
    listWorkers: (tokenHash) => call(client, 'agent_list_workers', { input_token_hash: tokenHash }),
    listTimeLogs: (tokenHash, input: PeriodInput) => call(client, 'agent_list_time_logs', period(tokenHash, input)),
    hoursSummary: (tokenHash, input: HoursInput) =>
      call(client, 'agent_hours_summary', {
        ...period(tokenHash, input),
        input_daily_minutes: input.jornada_diaria_minutos ?? 480,
      }),
    inconsistencies: (tokenHash, input: PeriodInput) =>
      call(client, 'agent_inconsistencies', period(tokenHash, input)),
    createWorker: (tokenHash, input: CreateWorkerInput) =>
      call(client, 'agent_create_worker', {
        input_token_hash: tokenHash,
        input_full_name: input.nome,
        input_pin_code: input.pin ?? null,
        input_phone: input.telefone ?? null,
      }),
    setWorkerActive: (tokenHash, input: SetActiveInput) =>
      call(client, 'agent_set_worker_active', {
        input_token_hash: tokenHash,
        input_worker_id: input.funcionaria_id,
        input_active: input.ativa,
      }),
  };
}
