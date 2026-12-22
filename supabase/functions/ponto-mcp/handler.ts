// Servidor MCP (Model Context Protocol) do Ponto Home, sem estado, via HTTP
// "streamable", mais uma API REST equivalente, para os responsaveis: cada
// chave pertence a um responsavel e so enxerga as funcionarias dele. Ele
// consulta marcacoes, horas e inconsistencias e cadastra ou desativa as
// proprias funcionarias. Nada aqui grava, edita ou apaga batidas. Este arquivo nao depende de Deno nem do Supabase:
// recebe um `Backend` que fala com o banco, o que deixa a logica testavel.
//
// Toda regra (quem ve o que, calculo de horas) fica no Postgres
// (funcoes agent_* da migration 014).

export const SERVER_NAME = 'ponto-home';
export const SERVER_VERSION = '0.2.0';

export const SUPPORTED_PROTOCOL_VERSIONS = [
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
];

export interface PeriodInput {
  funcionaria_id?: string;
  de?: string;
  ate?: string;
}

export interface HoursInput extends PeriodInput {
  jornada_diaria_minutos?: number;
}

export interface CreateWorkerInput {
  nome: string;
  pin?: string;
  telefone?: string;
}

export interface SetActiveInput {
  funcionaria_id: string;
  ativa: boolean;
}

/** Erro de negocio vindo do banco (periodo invalido, chave revogada, etc.). */
export class BackendError extends Error {
  readonly unauthorized: boolean;
  constructor(message: string, unauthorized = false) {
    super(message);
    this.name = 'BackendError';
    this.unauthorized = unauthorized;
  }
}

export interface Backend {
  whoami(tokenHash: string): Promise<unknown>;
  listWorkers(tokenHash: string): Promise<unknown>;
  listTimeLogs(tokenHash: string, input: PeriodInput): Promise<unknown>;
  hoursSummary(tokenHash: string, input: HoursInput): Promise<unknown>;
  inconsistencies(tokenHash: string, input: PeriodInput): Promise<unknown>;
  createWorker(tokenHash: string, input: CreateWorkerInput): Promise<unknown>;
  setWorkerActive(tokenHash: string, input: SetActiveInput): Promise<unknown>;
}

/** Resultado de whoami usado para decidir quais ferramentas mostrar. */
export function canManage(whoami: unknown): boolean {
  return typeof whoami === 'object' && whoami !== null && (whoami as Record<string, unknown>).pode_gerenciar === true;
}

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

type JsonRpcId = string | number | null;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const PERIOD_PROPS = {
        funcionaria_id: { type: 'string', description: 'Id vindo de listar_funcionarias. Sem ele, todas as suas.' },
        de: { type: 'string', format: 'date', description: 'Data inicial AAAA-MM-DD.' },
        ate: { type: 'string', format: 'date', description: 'Data final AAAA-MM-DD.' },
      };

export const TOOLS = [
  {
    name: 'quem_sou_eu',
    title: 'Quem sou eu',
    description: 'Mostra o nome do responsavel dono desta conexao e o tipo de acesso (somente leitura).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: READ_ONLY,
  },
  {
    name: 'listar_funcionarias',
    title: 'Listar funcionarias',
    description: 'Lista as funcionarias deste responsavel, com o id usado nas outras ferramentas.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: READ_ONLY,
  },
  {
    name: 'consultar_marcacoes',
    title: 'Consultar marcacoes',
    description:
      'Lista as batidas (entrada, almoco, saida) num periodo, em horario de Recife. ' +
      'Padrao: hoje. Maximo de 93 dias.',
    inputSchema: { type: 'object', properties: PERIOD_PROPS, additionalProperties: false },
    annotations: READ_ONLY,
  },
  {
    name: 'resumo_de_horas',
    title: 'Resumo de horas e extras',
    description:
      'Soma as horas trabalhadas e as extras por funcionaria e por dia. Padrao: do dia 1 do mes ate hoje. ' +
      'Horas do dia = ultima saida - primeira entrada - almoco. Extra = o que passa da jornada diaria ' +
      '(padrao 480 minutos). Dias sem entrada ou sem saida ficam sem calculo.',
    inputSchema: {
      type: 'object',
      properties: {
        ...PERIOD_PROPS,
        jornada_diaria_minutos: {
          type: 'integer', minimum: 60, maximum: 720,
          description: 'Jornada diaria em minutos. Padrao 480 (8 horas).',
        },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: 'listar_inconsistencias',
    title: 'Listar inconsistencias',
    description:
      'Dias com algo fora do normal: sem entrada, sem saida, almoco sem volta, batida repetida, ' +
      'batida sem localizacao ou com localizacao imprecisa. Traz tambem as faltas justificadas. ' +
      'Padrao: ultimos 7 dias.',
    inputSchema: { type: 'object', properties: PERIOD_PROPS, additionalProperties: false },
    annotations: READ_ONLY,
  },
];

const WRITE_SAFE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

export const MANAGE_TOOLS = [
  {
    name: 'cadastrar_funcionaria',
    title: 'Cadastrar funcionaria',
    description:
      'Cadastra uma funcionaria nova para este responsavel, para ela bater o ponto no app. ' +
      'O PIN de 4 digitos e opcional: sem ele, o sistema gera um livre. Devolve o PIN, que deve ' +
      'ser passado so para a propria funcionaria. Confirme o nome com o responsavel antes de chamar.',
    inputSchema: {
      type: 'object',
      properties: {
        nome: { type: 'string', minLength: 2, maxLength: 100, description: 'Nome completo da funcionaria.' },
        pin: { type: 'string', pattern: '^[0-9]{4}$', description: 'PIN de 4 digitos. Opcional.' },
        telefone: { type: 'string', description: 'Telefone da funcionaria. Opcional.' },
      },
      required: ['nome'],
      additionalProperties: false,
    },
    annotations: WRITE_SAFE,
  },
  {
    name: 'alterar_situacao_funcionaria',
    title: 'Desativar ou reativar funcionaria',
    description:
      'Desativa (ativa = false) ou reativa (ativa = true) uma funcionaria deste responsavel. ' +
      'Desativada, ela nao consegue mais bater o ponto; as batidas antigas continuam guardadas. ' +
      'Confirme com o responsavel antes de chamar.',
    inputSchema: {
      type: 'object',
      properties: {
        funcionaria_id: { type: 'string', description: 'Id vindo de listar_funcionarias.' },
        ativa: { type: 'boolean' },
      },
      required: ['funcionaria_id', 'ativa'],
      additionalProperties: false,
    },
    annotations: { ...WRITE_SAFE, idempotentHint: true },
  },
];

const INSTRUCTIONS =
  'Ponto Home: consulta do ponto das funcionarias domesticas deste responsavel e cadastro delas. ' +
  'Nao da para registrar, editar ou apagar batidas por aqui; elas batem o ponto no app. ' +
  'Horarios em America/Recife. Antes de cadastrar ou desativar alguem, confirme com o responsavel. ' +
  'Para falar de uma funcionaria, use listar_funcionarias e passe o funcionaria_id.';

function rpcResult(id: JsonRpcId, result: unknown) {
  return { jsonrpc: '2.0' as const, id, result };
}

function rpcError(id: JsonRpcId, code: number, message: string) {
  return { jsonrpc: '2.0' as const, id, error: { code, message } };
}

function toolText(payload: unknown, isError = false) {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2);
  const result: Record<string, unknown> = { content: [{ type: 'text', text }], isError };
  if (!isError && payload !== null && typeof payload === 'object') {
    result.structuredContent = payload;
  }
  return result;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Valida formato apenas. Regras (quem ve o que, limite do periodo) ficam no banco. */
export function parsePeriodInput(args: Record<string, unknown>, extra: string[] = []): PeriodInput | string {
  const allowed = new Set(['funcionaria_id', 'de', 'ate', ...extra]);
  for (const key of Object.keys(args)) {
    if (!allowed.has(key)) return `Campo desconhecido: ${key}`;
  }
  const out: PeriodInput = {};
  const id = args.funcionaria_id;
  if (id !== undefined && id !== null && id !== '') {
    if (typeof id !== 'string' || !UUID_RE.test(id)) return 'funcionaria_id invalido: use o id de listar_funcionarias';
    out.funcionaria_id = id.toLowerCase();
  }
  for (const key of ['de', 'ate'] as const) {
    const v = args[key];
    if (v === undefined || v === null || v === '') continue;
    if (typeof v !== 'string' || !DATE_RE.test(v) || Number.isNaN(Date.parse(v))) {
      return `${key} deve ser uma data AAAA-MM-DD`;
    }
    out[key] = v;
  }
  return out;
}

export function parseHoursInput(args: Record<string, unknown>): HoursInput | string {
  const base = parsePeriodInput(args, ['jornada_diaria_minutos']);
  if (typeof base === 'string') return base;
  const out: HoursInput = { ...base };
  const j = args.jornada_diaria_minutos;
  if (j !== undefined && j !== null && j !== '') {
    const n = typeof j === 'string' ? Number(j) : j;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 60 || n > 720) {
      return 'jornada_diaria_minutos deve ser um inteiro entre 60 e 720';
    }
    out.jornada_diaria_minutos = n;
  }
  return out;
}

const PHONE_RE = /^\+?[0-9 ()-]{8,20}$/;

export function parseCreateWorkerInput(args: Record<string, unknown>): CreateWorkerInput | string {
  for (const key of Object.keys(args)) {
    if (!['nome', 'pin', 'telefone'].includes(key)) return `Campo desconhecido: ${key}`;
  }
  const { nome, pin, telefone } = args;
  if (typeof nome !== 'string' || nome.trim().length < 2 || nome.trim().length > 100) {
    return 'nome deve ter entre 2 e 100 caracteres';
  }
  const out: CreateWorkerInput = { nome: nome.trim() };
  if (pin !== undefined && pin !== null && pin !== '') {
    if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) return 'pin deve ter exatamente 4 digitos';
    out.pin = pin;
  }
  if (telefone !== undefined && telefone !== null && telefone !== '') {
    if (typeof telefone !== 'string' || !PHONE_RE.test(telefone.trim())) return 'telefone invalido';
    out.telefone = telefone.trim();
  }
  return out;
}

export function parseSetActiveInput(args: Record<string, unknown>): SetActiveInput | string {
  for (const key of Object.keys(args)) {
    if (key !== 'funcionaria_id' && key !== 'ativa') return `Campo desconhecido: ${key}`;
  }
  const { funcionaria_id, ativa } = args;
  if (typeof funcionaria_id !== 'string' || !UUID_RE.test(funcionaria_id)) {
    return 'funcionaria_id invalido: use o id de listar_funcionarias';
  }
  const flag = ativa === 'true' ? true : ativa === 'false' ? false : ativa;
  if (typeof flag !== 'boolean') return 'ativa deve ser true ou false';
  return { funcionaria_id: funcionaria_id.toLowerCase(), ativa: flag };
}

function noArgs(args: Record<string, unknown>): string | null {
  return Object.keys(args).length > 0 ? 'Esta ferramenta nao recebe parametros' : null;
}

async function callTool(
  backend: Backend,
  tokenHash: string,
  name: unknown,
  args: Record<string, unknown>,
) {
  try {
    switch (name) {
      case 'quem_sou_eu': {
        const bad = noArgs(args);
        if (bad) return toolText(bad, true);
        return toolText(await backend.whoami(tokenHash));
      }
      case 'listar_funcionarias': {
        const bad = noArgs(args);
        if (bad) return toolText(bad, true);
        return toolText(await backend.listWorkers(tokenHash));
      }
      case 'consultar_marcacoes': {
        const input = parsePeriodInput(args);
        if (typeof input === 'string') return toolText(input, true);
        return toolText(await backend.listTimeLogs(tokenHash, input));
      }
      case 'resumo_de_horas': {
        const input = parseHoursInput(args);
        if (typeof input === 'string') return toolText(input, true);
        return toolText(await backend.hoursSummary(tokenHash, input));
      }
      case 'listar_inconsistencias': {
        const input = parsePeriodInput(args);
        if (typeof input === 'string') return toolText(input, true);
        return toolText(await backend.inconsistencies(tokenHash, input));
      }
      case 'cadastrar_funcionaria': {
        const input = parseCreateWorkerInput(args);
        if (typeof input === 'string') return toolText(input, true);
        return toolText(await backend.createWorker(tokenHash, input));
      }
      case 'alterar_situacao_funcionaria': {
        const input = parseSetActiveInput(args);
        if (typeof input === 'string') return toolText(input, true);
        return toolText(await backend.setWorkerActive(tokenHash, input));
      }
      default:
        return null;
    }
  } catch (err) {
    if (err instanceof BackendError && !err.unauthorized) return toolText(err.message, true);
    throw err;
  }
}

/**
 * Processa uma mensagem JSON-RPC. Devolve a resposta, ou null para
 * notificacoes (que nao tem resposta).
 */
export async function handleRpcMessage(
  message: unknown,
  backend: Backend,
  tokenHash: string,
  manage = false,
): Promise<object | null> {
  if (message === null || typeof message !== 'object' || Array.isArray(message)) {
    return rpcError(null, -32600, 'Invalid Request');
  }
  const req = message as Partial<JsonRpcRequest>;
  const id: JsonRpcId = req.id === undefined ? null : (req.id as JsonRpcId);
  const isNotification = req.id === undefined;

  if (req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
    return rpcError(id, -32600, 'Invalid Request');
  }

  if (isNotification) {
    // notifications/initialized, notifications/cancelled etc.: nada a fazer.
    return null;
  }

  const params = (req.params && typeof req.params === 'object' ? req.params : {}) as Record<string, unknown>;

  switch (req.method) {
    case 'initialize': {
      const requested = params.protocolVersion;
      const protocolVersion =
        typeof requested === 'string' && SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
          ? requested
          : SUPPORTED_PROTOCOL_VERSIONS[0];
      return rpcResult(id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVER_NAME, title: 'Ponto Home', version: SERVER_VERSION },
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping':
      return rpcResult(id, {});
    case 'tools/list':
      return rpcResult(id, { tools: manage ? [...TOOLS, ...MANAGE_TOOLS] : TOOLS });
    case 'tools/call': {
      const args = params.arguments ?? {};
      if (typeof args !== 'object' || args === null || Array.isArray(args)) {
        return rpcError(id, -32602, 'arguments deve ser um objeto');
      }
      try {
        if (!manage && MANAGE_TOOLS.some((t) => t.name === params.name)) {
          return rpcResult(id, toolText('Esta chave so permite consultas', true));
        }
        const result = await callTool(backend, tokenHash, params.name, args as Record<string, unknown>);
        if (result === null) return rpcError(id, -32602, `Ferramenta desconhecida: ${String(params.name)}`);
        return rpcResult(id, result);
      } catch (err) {
        if (err instanceof BackendError) throw err;
        console.error('tools/call failed', err);
        return rpcError(id, -32603, 'Erro interno');
      }
    }
    default:
      return rpcError(id, -32601, `Metodo nao suportado: ${req.method}`);
  }
}

/** Le a chave pessoal do cabecalho Authorization: Bearer ph_... */
export function extractToken(authorization: string | null): string | null {
  if (!authorization) return null;
  const match = /^Bearer\s+(ph_[0-9a-f]{64})\s*$/i.exec(authorization);
  return match ? match[1].toLowerCase() : null;
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

/**
 * Trata uma requisicao HTTP do transporte "streamable HTTP" do MCP, em modo
 * sem estado: cada POST traz uma mensagem (ou lote) e recebe JSON.
 */
function jsonResponse(status: number, payload: unknown, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(payload), { status, headers: { ...JSON_HEADERS, ...extra } });
}

/** Caminho depois de /ponto-mcp (ex.: "/api/batidas"); "" para a raiz. */
export function routeOf(url: string): string {
  const path = new URL(url).pathname.replace(/\/+$/, '');
  const at = path.indexOf('/ponto-mcp');
  return at >= 0 ? path.slice(at + '/ponto-mcp'.length) : path;
}

interface Auth {
  tokenHash: string;
  manage: boolean;
}

async function authenticate(req: Request, backend: Backend): Promise<Auth | Response> {
  const token = extractToken(req.headers.get('Authorization'));
  const unauthorized = (message: string) =>
    jsonResponse(401, rpcError(null, -32001, message), { 'WWW-Authenticate': 'Bearer realm="ponto-home"' });
  if (!token) return unauthorized('Chave de acesso ausente ou invalida');
  const tokenHash = await sha256Hex(token);
  // Confere a chave antes de qualquer coisa: chave revogada nao ve nem a lista de ferramentas.
  try {
    return { tokenHash, manage: canManage(await backend.whoami(tokenHash)) };
  } catch (err) {
    if (err instanceof BackendError && err.unauthorized) return unauthorized(err.message);
    throw err;
  }
}

/**
 * API REST simples, para quando o agente prefere um "conector de API" a um
 * servidor MCP. Mesmas regras e mesmo formato de resposta.
 *   GET  /api/eu
 *   GET  /api/funcionarias
 *   POST /api/funcionarias            {nome, pin?, telefone?}
 *   POST /api/funcionarias/situacao   {funcionaria_id, ativa}
 *   GET  /api/marcacoes?funcionaria_id=&de=&ate=
 *   GET  /api/horas?funcionaria_id=&de=&ate=&jornada_diaria_minutos=
 *   GET  /api/inconsistencias?funcionaria_id=&de=&ate=
 */
async function handleRest(req: Request, route: string, backend: Backend, auth: Auth): Promise<Response> {
  const { tokenHash } = auth;
  const fail = (status: number, message: string) => jsonResponse(status, { error: message });
  try {
    if (req.method === 'POST' && (route === '/api/funcionarias' || route === '/api/funcionarias/situacao')) {
      if (!auth.manage) return fail(403, 'Esta chave so permite consultas');
      let body: unknown;
      try {
        body = await req.json();
      } catch {
        return fail(400, 'JSON invalido');
      }
      if (body === null || typeof body !== 'object' || Array.isArray(body)) return fail(400, 'Envie um objeto JSON');
      const args = body as Record<string, unknown>;
      if (route === '/api/funcionarias') {
        const input = parseCreateWorkerInput(args);
        if (typeof input === 'string') return fail(400, input);
        return jsonResponse(201, await backend.createWorker(tokenHash, input));
      }
      const input = parseSetActiveInput(args);
      if (typeof input === 'string') return fail(400, input);
      return jsonResponse(200, await backend.setWorkerActive(tokenHash, input));
    }
    if (req.method !== 'GET') {
      return jsonResponse(405, { error: 'Metodo nao permitido nesta rota' }, { Allow: 'GET' });
    }
    const args: Record<string, unknown> = {};
    new URL(req.url).searchParams.forEach((value, key) => {
      args[key] = value;
    });
    switch (route) {
      case '/api/eu':
        return jsonResponse(200, await backend.whoami(tokenHash));
      case '/api/funcionarias':
        return jsonResponse(200, await backend.listWorkers(tokenHash));
      case '/api/marcacoes': {
        const input = parsePeriodInput(args);
        if (typeof input === 'string') return fail(400, input);
        return jsonResponse(200, await backend.listTimeLogs(tokenHash, input));
      }
      case '/api/horas': {
        const input = parseHoursInput(args);
        if (typeof input === 'string') return fail(400, input);
        return jsonResponse(200, await backend.hoursSummary(tokenHash, input));
      }
      case '/api/inconsistencias': {
        const input = parsePeriodInput(args);
        if (typeof input === 'string') return fail(400, input);
        return jsonResponse(200, await backend.inconsistencies(tokenHash, input));
      }
    }
  } catch (err) {
    if (err instanceof BackendError && !err.unauthorized) return fail(422, err.message);
    throw err;
  }
  return fail(404, 'Rota nao encontrada');
}

/**
 * Trata uma requisicao HTTP. Na raiz (ou /mcp), o transporte "streamable HTTP"
 * do MCP, em modo sem estado: cada POST traz uma mensagem (ou lote) e recebe
 * JSON. Em /api/..., a API REST equivalente.
 */
export async function handleHttp(req: Request, backend: Backend): Promise<Response> {
  const route = routeOf(req.url);
  const isMcp = route === '' || route === '/mcp';

  if (!isMcp && !route.startsWith('/api/')) {
    return jsonResponse(404, { error: 'Rota nao encontrada' });
  }

  if (isMcp && req.method !== 'POST') {
    // Sem sessao e sem stream do servidor para o cliente.
    return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  }

  const auth = await authenticate(req, backend);
  if (auth instanceof Response) return auth;
  const { tokenHash, manage } = auth;

  if (!isMcp) return handleRest(req, route, backend, auth);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonResponse(400, rpcError(null, -32700, 'Parse error'));
  }

  const messages = Array.isArray(body) ? body : [body];
  if (messages.length === 0 || messages.length > 20) {
    return jsonResponse(400, rpcError(null, -32600, 'Invalid Request'));
  }

  const responses: object[] = [];
  for (const message of messages) {
    try {
      const response = await handleRpcMessage(message, backend, tokenHash, manage);
      if (response) responses.push(response);
    } catch (err) {
      if (err instanceof BackendError && err.unauthorized) {
        return jsonResponse(401, rpcError(null, -32001, err.message), {
          'WWW-Authenticate': 'Bearer realm="ponto-home"',
        });
      }
      throw err;
    }
  }

  if (responses.length === 0) {
    return new Response(null, { status: 202 });
  }
  return jsonResponse(200, Array.isArray(body) ? responses : responses[0]);
}
