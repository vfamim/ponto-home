// Testes da logica do conector. Rodam em Node (node --test) sem Deno.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BackendError,
  extractToken,
  handleHttp,
  handleRpcMessage,
  parseHoursInput,
  parsePeriodInput,
  routeOf,
  sha256Hex,
  MANAGE_TOOLS,
  parseCreateWorkerInput,
  parseSetActiveInput,
  TOOLS,
  type Backend,
} from './handler.ts';

const TOKEN = 'ph_' + 'a'.repeat(64);
const WORKER = '00000000-0000-0000-0000-0000000000a1';

function fakeBackend(overrides: Partial<Backend> = {}, manage = true) {
  const calls: { fn: string; tokenHash: string; input?: unknown }[] = [];
  const backend: Backend = {
    async whoami(tokenHash) {
      calls.push({ fn: 'whoami', tokenHash });
      return { responsavel: 'Vinicius', pode_gerenciar: manage };
    },
    async listWorkers(tokenHash) {
      calls.push({ fn: 'workers', tokenHash });
      return { funcionarias: [{ funcionaria_id: WORKER, nome: 'Maria' }] };
    },
    async listTimeLogs(tokenHash, input) {
      calls.push({ fn: 'logs', tokenHash, input });
      return { marcacoes: [] };
    },
    async hoursSummary(tokenHash, input) {
      calls.push({ fn: 'hours', tokenHash, input });
      return { funcionarias: [] };
    },
    async inconsistencies(tokenHash, input) {
      calls.push({ fn: 'incons', tokenHash, input });
      return { inconsistencias: [] };
    },
    async createWorker(tokenHash, input) {
      calls.push({ fn: 'create', tokenHash, input });
      return { funcionaria_id: WORKER, nome: input.nome, pin: input.pin ?? '5821' };
    },
    async setWorkerActive(tokenHash, input) {
      calls.push({ fn: 'active', tokenHash, input });
      return { funcionaria_id: input.funcionaria_id, ativa: input.ativa };
    },
    ...overrides,
  };
  return { backend, calls };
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

function rest(method: string, path: string, token: string | null = TOKEN, body?: unknown) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request(`https://example.test/functions/v1/ponto-mcp${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function call(backend: Backend, name: string, args: Record<string, unknown> = {}, manage = true) {
  return (await handleRpcMessage(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, backend, 'h', manage,
  )) as { result: { isError: boolean; content: { text: string }[]; structuredContent?: unknown }; error?: { code: number } };
}

test('extractToken aceita so Bearer ph_ com 64 hex', () => {
  assert.equal(extractToken(`Bearer ${TOKEN}`), TOKEN);
  assert.equal(extractToken('Bearer ph_123'), null);
  assert.equal(extractToken('Basic abc'), null);
  assert.equal(extractToken(null), null);
});

test('sha256Hex bate com o digest do Postgres', async () => {
  assert.equal(await sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('initialize negocia a versao do protocolo', async () => {
  const { backend } = fakeBackend();
  const res = (await handleRpcMessage(
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, backend, 'h',
  )) as { result: { protocolVersion: string; serverInfo: { name: string } } };
  assert.equal(res.result.protocolVersion, '2025-06-18');
  assert.equal(res.result.serverInfo.name, 'ponto-home');
  const other = (await handleRpcMessage(
    { jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } }, backend, 'h',
  )) as { result: { protocolVersion: string } };
  assert.equal(other.result.protocolVersion, '2025-11-25');
});

test('notificacao nao tem resposta', async () => {
  const { backend } = fakeBackend();
  assert.equal(await handleRpcMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, backend, 'h'), null);
});

test('tools/list: consulta para todos, gerenciar so com a chave que permite', async () => {
  const { backend } = fakeBackend();
  type List = { result: { tools: { name: string }[] } };
  const ler = (await handleRpcMessage({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, backend, 'h', false)) as List;
  assert.deepEqual(ler.result.tools.map((t) => t.name), [
    'quem_sou_eu', 'listar_funcionarias', 'consultar_marcacoes', 'resumo_de_horas', 'listar_inconsistencias',
  ]);
  const tudo = (await handleRpcMessage({ jsonrpc: '2.0', id: 4, method: 'tools/list' }, backend, 'h', true)) as List;
  assert.deepEqual(tudo.result.tools.map((t) => t.name).slice(5), ['cadastrar_funcionaria', 'alterar_situacao_funcionaria']);
  assert.ok(TOOLS.every((t) => t.annotations.readOnlyHint === true));
  assert.ok(MANAGE_TOOLS.every((t) => t.annotations.destructiveHint === false));
});

test('cadastrar e desativar repassam ao banco', async () => {
  const { backend, calls } = fakeBackend();
  const res = await call(backend, 'cadastrar_funcionaria', { nome: '  Priscila ', telefone: '(87) 99999-0000' });
  assert.equal(res.result.isError, false);
  assert.deepEqual(calls[0].input, { nome: 'Priscila', telefone: '(87) 99999-0000' });
  await call(backend, 'alterar_situacao_funcionaria', { funcionaria_id: WORKER, ativa: false });
  assert.deepEqual(calls[1].input, { funcionaria_id: WORKER, ativa: false });
});

test('chave so de consulta nao cadastra', async () => {
  const { backend, calls } = fakeBackend({}, false);
  const res = await call(backend, 'cadastrar_funcionaria', { nome: 'Priscila' }, false);
  assert.equal(res.result.isError, true);
  assert.equal(calls.length, 0);
});

test('parseCreateWorkerInput e parseSetActiveInput', () => {
  assert.equal(typeof parseCreateWorkerInput({ nome: 'A' }), 'string');
  assert.equal(typeof parseCreateWorkerInput({ nome: 'Ana', pin: '12a4' }), 'string');
  assert.equal(typeof parseCreateWorkerInput({ nome: 'Ana', boss_id: 'x' }), 'string');
  assert.equal(typeof parseCreateWorkerInput({ nome: 'Ana', telefone: 'abc' }), 'string');
  assert.deepEqual(parseCreateWorkerInput({ nome: 'Ana', pin: '0042' }), { nome: 'Ana', pin: '0042' });
  assert.deepEqual(parseSetActiveInput({ funcionaria_id: WORKER, ativa: 'true' }), { funcionaria_id: WORKER, ativa: true });
  assert.equal(typeof parseSetActiveInput({ funcionaria_id: WORKER }), 'string');
  assert.equal(typeof parseSetActiveInput({ funcionaria_id: 'Maria', ativa: false }), 'string');
});

test('nao existe ferramenta que grava', async () => {
  const { backend, calls } = fakeBackend();
  const res = await call(backend, 'registrar_ponto', { log_type: 'clock_in', qr_code_value: 'X' });
  assert.equal(res.error?.code, -32602);
  assert.equal(calls.length, 0);
});

test('consultar_marcacoes repassa periodo e funcionaria ao banco', async () => {
  const { backend, calls } = fakeBackend();
  const res = await call(backend, 'consultar_marcacoes', { funcionaria_id: WORKER.toUpperCase(), de: '2026-12-01', ate: '2026-12-22' });
  assert.equal(res.result.isError, false);
  assert.deepEqual(calls[0].input, { funcionaria_id: WORKER, de: '2026-12-01', ate: '2026-12-22' });
});

test('resumo_de_horas aceita jornada e recusa fora da faixa', async () => {
  const { backend, calls } = fakeBackend();
  await call(backend, 'resumo_de_horas', { jornada_diaria_minutos: 440 });
  assert.deepEqual(calls[0].input, { jornada_diaria_minutos: 440 });
  const bad = await call(backend, 'resumo_de_horas', { jornada_diaria_minutos: 5000 });
  assert.equal(bad.result.isError, true);
  assert.equal(calls.length, 1);
});

test('formato errado nao chama o banco', async () => {
  const { backend, calls } = fakeBackend();
  for (const [name, args] of [
    ['consultar_marcacoes', { de: '22/12/2026' }],
    ['consultar_marcacoes', { funcionaria_id: 'Maria' }],
    ['listar_inconsistencias', { boss_id: 'outro' }],
    ['quem_sou_eu', { x: 1 }],
  ] as const) {
    const res = await call(backend, name, args as Record<string, unknown>);
    assert.equal(res.result.isError, true, `${name} ${JSON.stringify(args)}`);
  }
  assert.equal(calls.length, 0);
});

test('erro de negocio do banco vira erro da ferramenta', async () => {
  const { backend } = fakeBackend({
    async listTimeLogs() { throw new BackendError('Funcionaria nao encontrada entre as suas'); },
  });
  const res = await call(backend, 'consultar_marcacoes', { funcionaria_id: WORKER });
  assert.equal(res.result.isError, true);
  assert.equal(res.result.content[0].text, 'Funcionaria nao encontrada entre as suas');
});

test('parsePeriodInput e parseHoursInput', () => {
  assert.deepEqual(parsePeriodInput({}), {});
  assert.deepEqual(parsePeriodInput({ de: '', ate: null }), {});
  assert.equal(typeof parsePeriodInput({ jornada_diaria_minutos: 480 }), 'string');
  assert.deepEqual(parseHoursInput({ jornada_diaria_minutos: '480' }), { jornada_diaria_minutos: 480 });
  assert.equal(typeof parseHoursInput({ jornada_diaria_minutos: 7.5 }), 'string');
});

test('routeOf pega o caminho depois de /ponto-mcp', () => {
  assert.equal(routeOf('https://x.supabase.co/functions/v1/ponto-mcp'), '');
  assert.equal(routeOf('https://x.supabase.co/functions/v1/ponto-mcp/'), '');
  assert.equal(routeOf('https://x.supabase.co/functions/v1/ponto-mcp/mcp'), '/mcp');
  assert.equal(routeOf('https://x.supabase.co/functions/v1/ponto-mcp/api/horas?de=2026-12-01'), '/api/horas');
});

test('HTTP: sem chave da 401 e nao chama o banco', async () => {
  const { backend, calls } = fakeBackend();
  assert.equal((await handleHttp(post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, null), backend)).status, 401);
  assert.equal((await handleHttp(rest('GET', '/api/eu', null), backend)).status, 401);
  assert.equal(calls.length, 0);
});

test('HTTP: chave revogada da 401', async () => {
  const { backend } = fakeBackend({
    async whoami() { throw new BackendError('Chave de acesso invalida ou revogada', true); },
  });
  assert.equal((await handleHttp(post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }), backend)).status, 401);
});

test('HTTP: passa o hash da chave, nunca a chave', async () => {
  const { backend, calls } = fakeBackend();
  const res = await handleHttp(post({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'listar_funcionarias', arguments: {} } }), backend);
  assert.equal(res.status, 200);
  const expected = await sha256Hex(TOKEN);
  assert.ok(calls.every((c) => c.tokenHash === expected));
  const body = await res.json();
  assert.equal(body.result.structuredContent.funcionarias[0].nome, 'Maria');
});

test('HTTP: notificacao 202, JSON quebrado 400, GET no MCP 405', async () => {
  const { backend } = fakeBackend();
  assert.equal((await handleHttp(post({ jsonrpc: '2.0', method: 'notifications/initialized' }), backend)).status, 202);
  assert.equal((await handleHttp(post('{nope'), backend)).status, 400);
  assert.equal((await handleHttp(rest('GET', ''), backend)).status, 405);
});

test('HTTP: lote devolve lista', async () => {
  const { backend } = fakeBackend();
  const res = await handleHttp(post([
    { jsonrpc: '2.0', id: 1, method: 'ping' },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
  ]), backend);
  const body = await res.json();
  assert.equal(body.length, 2);
});

test('REST: rotas de leitura', async () => {
  const { backend, calls } = fakeBackend();
  assert.equal((await handleHttp(rest('GET', '/api/eu'), backend)).status, 200);
  assert.equal((await handleHttp(rest('GET', '/api/funcionarias'), backend)).status, 200);
  assert.equal((await handleHttp(rest('GET', `/api/marcacoes?funcionaria_id=${WORKER}&de=2026-12-01&ate=2026-12-22`), backend)).status, 200);
  assert.equal((await handleHttp(rest('GET', '/api/horas?jornada_diaria_minutos=440'), backend)).status, 200);
  assert.equal((await handleHttp(rest('GET', '/api/inconsistencias'), backend)).status, 200);
  assert.deepEqual(calls.find((c) => c.fn === 'hours')?.input, { jornada_diaria_minutos: 440 });
});

test('REST: cadastrar e desativar', async () => {
  const { backend, calls } = fakeBackend();
  const res = await handleHttp(rest('POST', '/api/funcionarias', TOKEN, { nome: 'Priscila' }), backend);
  assert.equal(res.status, 201);
  assert.equal((await res.json()).pin, '5821');
  assert.equal((await handleHttp(rest('POST', '/api/funcionarias/situacao', TOKEN, { funcionaria_id: WORKER, ativa: false }), backend)).status, 200);
  assert.equal((await handleHttp(rest('POST', '/api/funcionarias', TOKEN, { nome: 'P' }), backend)).status, 400);
  assert.equal(calls.filter((c) => c.fn === 'create').length, 1);
  const so = fakeBackend({}, false);
  assert.equal((await handleHttp(rest('POST', '/api/funcionarias', TOKEN, { nome: 'Priscila' }), so.backend)).status, 403);
  assert.equal(so.calls.some((c) => c.fn === 'create'), false);
});

test('REST: erros com codigo certo', async () => {
  const { backend } = fakeBackend({
    async hoursSummary() { throw new BackendError('Periodo maximo de 93 dias'); },
  });
  assert.equal((await handleHttp(rest('POST', '/api/marcacoes'), backend)).status, 405);
  assert.equal((await handleHttp(rest('DELETE', '/api/marcacoes'), backend)).status, 405);
  assert.equal((await handleHttp(rest('GET', '/api/marcacoes?de=ontem'), backend)).status, 400);
  assert.equal((await handleHttp(rest('GET', '/api/horas?de=2026-01-01&ate=2026-12-01'), backend)).status, 422);
  assert.equal((await handleHttp(rest('GET', '/api/batidas'), backend)).status, 404);
  assert.equal((await handleHttp(rest('GET', '/outra'), backend)).status, 404);
});
