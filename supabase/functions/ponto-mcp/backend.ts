// Backend real: chama as funcoes agent_* do Postgres pelo PostgREST,
// usando a service role (so a edge function tem essa chave).
import { BackendError, type Backend, type ListInput, type RegisterInput } from './handler.ts';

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

export function createSupabaseBackend(client: RpcClient): Backend {
  return {
    whoami: (tokenHash) => call(client, 'agent_whoami', { input_token_hash: tokenHash }),
    registerTimeLog: (tokenHash, input: RegisterInput) =>
      call(client, 'agent_register_time_log', {
        input_token_hash: tokenHash,
        input_log_type: input.log_type,
        input_qr_code_value: input.qr_code_value,
        input_location_latitude: input.latitude ?? null,
        input_location_longitude: input.longitude ?? null,
        input_location_accuracy_meters: input.accuracy_meters ?? null,
        input_location_captured_at: input.captured_at ?? null,
        input_notes: input.notes ?? null,
      }),
    listTimeLogs: (tokenHash, input: ListInput) =>
      call(client, 'agent_list_time_logs', {
        input_token_hash: tokenHash,
        input_from: input.from ?? null,
        input_to: input.to ?? null,
      }),
  };
}
