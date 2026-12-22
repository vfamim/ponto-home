// Testes da logica do servidor MCP. Rodam em Node (node --test) sem Deno.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BackendError,
  extractToken,
  handleHttp,
  handleRpcMessage,
  parseListInput,
  parseRegisterInput,
  routeOf,
  sha256Hex,
  type Backend,
  type RegisterInput,
} from './handler.ts';

const TOKEN = 'ph_' + 'a'.repeat(64);

function fakeBackend(overrides: Partial<Backend> = {}) {
  const calls: { fn: string; tokenHash: string; input?: unknown }[] = [];
  const backend: Backend = {
    async whoami(tokenHash) {
      calls.push({ fn: 'whoami', tokenHash });
      return { worker_name: 'Maria', sites: [{ name: 'Casa da vovo' }] };
    },
    async registerTimeLog(tokenHash, input) {
      calls.push({ fn: 'register', tokenHash, input });
      return { time_log_id: 'x', log_type: input.log_type, flagged: false, flag_reasons: [] };
    },
    async listTimeLogs(tokenHash, input) {
      calls.push({ fn: 'list', tokenHash, input });
      return { logs: [] };
    },
    ...overrides,
  };
  return { backend, calls };
}

function rest(method: string, path: string, body?: unknown, token: string | null = TOKEN) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request(`https://example.test/functions/v1/ponto-mcp${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function post(body: unknown, token: string | null = TOKEN) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request('https://example.test/functions/v1/ponto-mcp', {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

test('extractToken aceita so Bearer ph_ com 64 hex', () => {
  assert.equal(extractToken(`Bearer ${TOKEN}`), TOKEN);
  assert.equal(extractToken(`bearer ${TOKEN.toUpperCase().replace('PH_', 'ph_')}`), TOKEN);
  assert.equal(extractToken('Bearer ph_123'), null);
  assert.equal(extractToken('Basic abc'), null);
  assert.equal(extractToken(null), null);
});

test('sha256Hex bate com o digest do Postgres', async () => {
  // echo -n abc | sha256sum
  assert.equal(await sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('initialize negocia a versao do protocolo', async () => {
  const { backend } = fakeBackend();
  const res = (await handleRpcMessage(
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
    backend, 'h',
  )) as { result: { protocolVersion: string; capabilities: unknown; serverInfo: { name: string } } };
  assert.equal(res.result.protocolVersion, '2025-06-18');
  assert.deepEqual(res.result.capabilities, { tools: { listChanged: false } });
  assert.equal(res.result.serverInfo.name, 'ponto-home');

  const other = (await handleRpcMessage(
    { jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } },
    backend, 'h',
  )) as { result: { protocolVersion: string } };
  assert.equal(other.result.protocolVersion, '2025-11-25');
});

test('notificacao nao tem resposta', async () => {
  const { backend } = fakeBackend();
  assert.equal(await handleRpcMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, backend, 'h'), null);
});

test('tools/list traz as tres ferramentas', async () => {
  const { backend } = fakeBackend();
  const res = (await handleRpcMessage({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, backend, 'h')) as {
    result: { tools: { name: string }[] };
  };
  assert.deepEqual(res.result.tools.map((t) => t.name), ['registrar_ponto', 'consultar_minhas_batidas', 'quem_sou_eu']);
});

test('registrar_ponto repassa os dados ao banco sem decidir nada', async () => {
  const { backend, calls } = fakeBackend();
  const res = (await handleRpcMessage({
    jsonrpc: '2.0', id: 4, method: 'tools/call',
    params: {
      name: 'registrar_ponto',
      arguments: { log_type: 'clock_in', qr_code_value: ' CASA_1 ', latitude: -9.39, longitude: -40.5, accuracy_meters: 12 },
    },
  }, backend, 'hash123')) as { result: { isError: boolean; structuredContent: { log_type: string } } };
  assert.equal(res.result.isError, false);
  assert.equal(res.result.structuredContent.log_type, 'clock_in');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].tokenHash, 'hash123');
  assert.deepEqual(calls[0].input, {
    log_type: 'clock_in', qr_code_value: 'CASA_1', latitude: -9.39, longitude: -40.5, accuracy_meters: 12,
  } satisfies RegisterInput);
});

test('registrar_ponto recusa formato errado sem chamar o banco', async () => {
  const { backend, calls } = fakeBackend();
  for (const args of [
    { log_type: 'entrada', qr_code_value: 'X' },
    { log_type: 'clock_in' },
    { log_type: 'clock_in', qr_code_value: 'X', latitude: 10 },
    { log_type: 'clock_in', qr_code_value: 'X', latitude: 100, longitude: 0 },
    { log_type: 'clock_in', qr_code_value: 'X', worker_id: 'outra-pessoa' },
  ]) {
    const res = (await handleRpcMessage(
      { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'registrar_ponto', arguments: args } },
      backend, 'h',
    )) as { result: { isError: boolean } };
    assert.equal(res.result.isError, true, JSON.stringify(args));
  }
  assert.equal(calls.length, 0);
});

test('erro de negocio do banco vira erro da ferramenta', async () => {
  const { backend } = fakeBackend({
    async registerTimeLog() { throw new BackendError('QR Code nao reconhecido'); },
  });
  const res = (await handleRpcMessage({
    jsonrpc: '2.0', id: 6, method: 'tools/call',
    params: { name: 'registrar_ponto', arguments: { log_type: 'clock_out', qr_code_value: 'ERRADO' } },
  }, backend, 'h')) as { result: { isError: boolean; content: { text: string }[] } };
  assert.equal(res.result.isError, true);
  assert.equal(res.result.content[0].text, 'QR Code nao reconhecido');
});

test('ferramenta e metodo desconhecidos', async () => {
  const { backend } = fakeBackend();
  const a = (await handleRpcMessage(
    { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'apagar_tudo', arguments: {} } }, backend, 'h',
  )) as { error: { code: number } };
  assert.equal(a.error.code, -32602);
  const b = (await handleRpcMessage({ jsonrpc: '2.0', id: 8, method: 'resources/list' }, backend, 'h')) as {
    error: { code: number };
  };
  assert.equal(b.error.code, -32601);
});

test('parseListInput valida datas', () => {
  assert.deepEqual(parseListInput({}), {});
  assert.deepEqual(parseListInput({ from: '2026-12-01', to: '2026-12-22' }), { from: '2026-12-01', to: '2026-12-22' });
  assert.equal(typeof parseListInput({ from: '22/12/2026' }), 'string');
  assert.equal(typeof parseListInput({ worker: 'x' }), 'string');
});

test('parseRegisterInput ignora observacao vazia', () => {
  assert.deepEqual(parseRegisterInput({ log_type: 'lunch_end', qr_code_value: 'Q', notes: '  ' }), {
    log_type: 'lunch_end', qr_code_value: 'Q',
  });
});

test('HTTP: sem chave da 401 e nao chama o banco', async () => {
  const { backend, calls } = fakeBackend();
  const res = await handleHttp(post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, null), backend);
  assert.equal(res.status, 401);
  assert.equal(calls.length, 0);
});

test('HTTP: chave revogada da 401', async () => {
  const { backend } = fakeBackend({
    async whoami() { throw new BackendError('Chave de acesso invalida ou revogada', true); },
  });
  const res = await handleHttp(post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }), backend);
  assert.equal(res.status, 401);
});

test('HTTP: passa o hash da chave, nunca a chave', async () => {
  const { backend, calls } = fakeBackend();
  const res = await handleHttp(post({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'quem_sou_eu', arguments: {} } }), backend);
  assert.equal(res.status, 200);
  const expected = await sha256Hex(TOKEN);
  assert.ok(calls.every((c) => c.tokenHash === expected));
  const body = await res.json();
  assert.equal(body.result.structuredContent.worker_name, 'Maria');
});

test('HTTP: notificacao recebe 202 sem corpo', async () => {
  const { backend } = fakeBackend();
  const res = await handleHttp(post({ jsonrpc: '2.0', method: 'notifications/initialized' }), backend);
  assert.equal(res.status, 202);
});

test('HTTP: JSON quebrado da 400 e GET da 405', async () => {
  const { backend } = fakeBackend();
  assert.equal((await handleHttp(post('{nope'), backend)).status, 400);
  const get = await handleHttp(new Request('https://example.test/', { method: 'GET' }), backend);
  assert.equal(get.status, 405);
});

test('HTTP: lote devolve lista', async () => {
  const { backend } = fakeBackend();
  const res = await handleHttp(post([
    { jsonrpc: '2.0', id: 1, method: 'ping' },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
  ]), backend);
  const body = await res.json();
  assert.ok(Array.isArray(body));
  assert.equal(body.length, 2);
});

test('routeOf pega o caminho depois de /ponto-mcp', () => {
  assert.equal(routeOf('https://x.supabase.co/functions/v1/ponto-mcp'), '');
  assert.equal(routeOf('https://x.supabase.co/functions/v1/ponto-mcp/'), '');
  assert.equal(routeOf('https://x.supabase.co/functions/v1/ponto-mcp/mcp'), '/mcp');
  assert.equal(routeOf('https://x.supabase.co/functions/v1/ponto-mcp/api/batidas?from=2026-12-01'), '/api/batidas');
});

test('REST: registrar batida pelo POST /api/batidas', async () => {
  const { backend, calls } = fakeBackend();
  const res = await handleHttp(rest('POST', '/api/batidas', { log_type: 'clock_in', qr_code_value: 'CASA_1', latitude: -9.39, longitude: -40.5 }), backend);
  assert.equal(res.status, 201);
  assert.equal((await res.json()).log_type, 'clock_in');
  assert.equal(calls.at(-1)?.fn, 'register');
});

test('REST: formato errado da 400 e regra do banco da 422', async () => {
  const { backend } = fakeBackend({
    async registerTimeLog() { throw new BackendError('QR Code nao reconhecido'); },
  });
  assert.equal((await handleHttp(rest('POST', '/api/batidas', { log_type: 'x', qr_code_value: 'Q' }), backend)).status, 400);
  const res = await handleHttp(rest('POST', '/api/batidas', { log_type: 'clock_out', qr_code_value: 'ERRADO' }), backend);
  assert.equal(res.status, 422);
  assert.equal((await res.json()).error, 'QR Code nao reconhecido');
});

test('REST: consultar batidas e quem sou eu', async () => {
  const { backend, calls } = fakeBackend();
  const list = await handleHttp(rest('GET', '/api/batidas?from=2026-12-01&to=2026-12-22'), backend);
  assert.equal(list.status, 200);
  assert.deepEqual(calls.at(-1)?.input, { from: '2026-12-01', to: '2026-12-22' });
  const eu = await handleHttp(rest('GET', '/api/eu'), backend);
  assert.equal((await eu.json()).worker_name, 'Maria');
  assert.equal((await handleHttp(rest('GET', '/api/batidas?from=ontem'), backend)).status, 400);
});

test('REST: sem chave da 401 e rota desconhecida da 404', async () => {
  const { backend, calls } = fakeBackend();
  assert.equal((await handleHttp(rest('GET', '/api/eu', undefined, null), backend)).status, 401);
  assert.equal(calls.length, 0);
  assert.equal((await handleHttp(rest('DELETE', '/api/batidas'), backend)).status, 404);
  assert.equal((await handleHttp(rest('GET', '/outra'), backend)).status, 404);
});
