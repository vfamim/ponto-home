// Servidor MCP (Model Context Protocol) do Ponto Home, sem estado, via HTTP
// "streamable". Este arquivo nao depende de Deno nem do Supabase: recebe um
// `Backend` que fala com o banco, o que deixa a logica testavel em Node.
//
// O agente (ex.: Muse) so repassa dados. Toda regra fica no Postgres
// (funcoes agent_* da migration 014).

export const SERVER_NAME = 'ponto-home';
export const SERVER_VERSION = '0.1.0';

export const SUPPORTED_PROTOCOL_VERSIONS = [
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
];

export type LogType = 'clock_in' | 'clock_out' | 'lunch_start' | 'lunch_end';

export interface RegisterInput {
  log_type: LogType;
  qr_code_value: string;
  latitude?: number;
  longitude?: number;
  accuracy_meters?: number;
  captured_at?: string;
  notes?: string;
}

export interface ListInput {
  from?: string;
  to?: string;
}

/** Erro de negocio vindo do banco (QR errado, chave revogada, etc.). */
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
  registerTimeLog(tokenHash: string, input: RegisterInput): Promise<unknown>;
  listTimeLogs(tokenHash: string, input: ListInput): Promise<unknown>;
}

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

type JsonRpcId = string | number | null;

const LOG_TYPES: LogType[] = ['clock_in', 'clock_out', 'lunch_start', 'lunch_end'];

export const TOOLS = [
  {
    name: 'registrar_ponto',
    title: 'Registrar batida de ponto',
    description:
      'Registra uma batida de ponto do funcionario dono desta conexao. ' +
      'Peca ao funcionario o texto do QR Code impresso da casa e a localizacao atual ' +
      '(compartilhada pelo WhatsApp). Nao invente valores: envie exatamente o que recebeu. ' +
      'O servidor decide se a batida vale; QR errado e recusado e localizacao estranha ' +
      'fica marcada para o administrador revisar.',
    inputSchema: {
      type: 'object',
      properties: {
        log_type: {
          type: 'string',
          enum: LOG_TYPES,
          description:
            'clock_in = entrada, lunch_start = saida para almoco, lunch_end = volta do almoco, clock_out = saida.',
        },
        qr_code_value: {
          type: 'string',
          description: 'Texto lido do QR Code impresso na casa.',
        },
        latitude: { type: 'number', minimum: -90, maximum: 90 },
        longitude: { type: 'number', minimum: -180, maximum: 180 },
        accuracy_meters: {
          type: 'number',
          minimum: 0,
          description: 'Precisao da localizacao em metros, se o aparelho informar.',
        },
        captured_at: {
          type: 'string',
          format: 'date-time',
          description: 'Quando a localizacao foi obtida (ISO 8601), se souber.',
        },
        notes: {
          type: 'string',
          maxLength: 500,
          description: 'Observacao ou justificativa do funcionario, opcional.',
        },
      },
      required: ['log_type', 'qr_code_value'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'consultar_minhas_batidas',
    title: 'Consultar minhas batidas',
    description:
      'Lista as batidas do proprio funcionario num periodo (padrao: hoje, fuso America/Recife). ' +
      'Maximo de 31 dias.',
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', format: 'date', description: 'Data inicial AAAA-MM-DD.' },
        to: { type: 'string', format: 'date', description: 'Data final AAAA-MM-DD.' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'quem_sou_eu',
    title: 'Quem sou eu',
    description: 'Mostra o nome do funcionario ligado a esta conexao e as casas cadastradas.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

const INSTRUCTIONS =
  'Ponto Home: registro de ponto de funcionarios domesticos. Voce so repassa dados. ' +
  'Para bater o ponto, peca a foto ou o texto do QR Code da casa e a localizacao atual, ' +
  'e chame registrar_ponto. Conte ao funcionario o horario registrado e, se a batida ' +
  'vier marcada (flagged), diga que o administrador vai revisar.';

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

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** Valida formato apenas. Regras de negocio ficam no banco. */
export function parseRegisterInput(args: Record<string, unknown>): RegisterInput | string {
  const allowed = new Set([
    'log_type', 'qr_code_value', 'latitude', 'longitude', 'accuracy_meters', 'captured_at', 'notes',
  ]);
  for (const key of Object.keys(args)) {
    if (!allowed.has(key)) return `Campo desconhecido: ${key}`;
  }
  const { log_type, qr_code_value, latitude, longitude, accuracy_meters, captured_at, notes } = args;
  if (typeof log_type !== 'string' || !LOG_TYPES.includes(log_type as LogType)) {
    return 'log_type deve ser clock_in, clock_out, lunch_start ou lunch_end';
  }
  if (typeof qr_code_value !== 'string' || qr_code_value.trim() === '' || qr_code_value.length > 200) {
    return 'qr_code_value e obrigatorio (texto do QR Code)';
  }
  if ((latitude === undefined) !== (longitude === undefined)) {
    return 'Envie latitude e longitude juntas';
  }
  if (latitude !== undefined && (!isFiniteNumber(latitude) || latitude < -90 || latitude > 90)) {
    return 'latitude invalida';
  }
  if (longitude !== undefined && (!isFiniteNumber(longitude) || longitude < -180 || longitude > 180)) {
    return 'longitude invalida';
  }
  if (accuracy_meters !== undefined && (!isFiniteNumber(accuracy_meters) || accuracy_meters < 0)) {
    return 'accuracy_meters invalido';
  }
  if (captured_at !== undefined && (typeof captured_at !== 'string' || Number.isNaN(Date.parse(captured_at)))) {
    return 'captured_at deve ser data e hora ISO 8601';
  }
  if (notes !== undefined && (typeof notes !== 'string' || notes.length > 500)) {
    return 'notes deve ser texto de ate 500 caracteres';
  }
  const input: RegisterInput = { log_type: log_type as LogType, qr_code_value: qr_code_value.trim() };
  if (latitude !== undefined) input.latitude = latitude as number;
  if (longitude !== undefined) input.longitude = longitude as number;
  if (accuracy_meters !== undefined) input.accuracy_meters = accuracy_meters as number;
  if (captured_at !== undefined) input.captured_at = captured_at as string;
  if (notes !== undefined && (notes as string).trim() !== '') input.notes = (notes as string).trim();
  return input;
}

export function parseListInput(args: Record<string, unknown>): ListInput | string {
  for (const key of Object.keys(args)) {
    if (key !== 'from' && key !== 'to') return `Campo desconhecido: ${key}`;
  }
  const out: ListInput = {};
  for (const key of ['from', 'to'] as const) {
    const v = args[key];
    if (v === undefined) continue;
    if (typeof v !== 'string' || !DATE_RE.test(v) || Number.isNaN(Date.parse(v))) {
      return `${key} deve ser uma data AAAA-MM-DD`;
    }
    out[key] = v;
  }
  return out;
}

async function callTool(
  backend: Backend,
  tokenHash: string,
  name: unknown,
  args: Record<string, unknown>,
) {
  try {
    switch (name) {
      case 'registrar_ponto': {
        const input = parseRegisterInput(args);
        if (typeof input === 'string') return toolText(input, true);
        return toolText(await backend.registerTimeLog(tokenHash, input));
      }
      case 'consultar_minhas_batidas': {
        const input = parseListInput(args);
        if (typeof input === 'string') return toolText(input, true);
        return toolText(await backend.listTimeLogs(tokenHash, input));
      }
      case 'quem_sou_eu':
        if (Object.keys(args).length > 0) return toolText('Esta ferramenta nao recebe parametros', true);
        return toolText(await backend.whoami(tokenHash));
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
      return rpcResult(id, { tools: TOOLS });
    case 'tools/call': {
      const args = params.arguments ?? {};
      if (typeof args !== 'object' || args === null || Array.isArray(args)) {
        return rpcError(id, -32602, 'arguments deve ser um objeto');
      }
      try {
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

async function authenticate(req: Request, backend: Backend): Promise<string | Response> {
  const token = extractToken(req.headers.get('Authorization'));
  const unauthorized = (message: string) =>
    jsonResponse(401, rpcError(null, -32001, message), { 'WWW-Authenticate': 'Bearer realm="ponto-home"' });
  if (!token) return unauthorized('Chave de acesso ausente ou invalida');
  const tokenHash = await sha256Hex(token);
  // Confere a chave antes de qualquer coisa: chave revogada nao ve nem a lista de ferramentas.
  try {
    await backend.whoami(tokenHash);
  } catch (err) {
    if (err instanceof BackendError && err.unauthorized) return unauthorized(err.message);
    throw err;
  }
  return tokenHash;
}

/**
 * API REST simples, para quando o agente prefere um "conector de API" a um
 * servidor MCP. Mesmas regras: o banco decide.
 *   GET  /api/eu                      -> quem_sou_eu
 *   POST /api/batidas  {log_type,...}  -> registrar_ponto
 *   GET  /api/batidas?from=&to=       -> consultar_minhas_batidas
 */
async function handleRest(req: Request, route: string, backend: Backend, tokenHash: string): Promise<Response> {
  const fail = (status: number, message: string) => jsonResponse(status, { error: message });
  try {
    if (route === '/api/eu' && req.method === 'GET') {
      return jsonResponse(200, await backend.whoami(tokenHash));
    }
    if (route === '/api/batidas' && req.method === 'GET') {
      const params = new URL(req.url).searchParams;
      const args: Record<string, unknown> = {};
      for (const key of ['from', 'to']) {
        const v = params.get(key);
        if (v !== null) args[key] = v;
      }
      const input = parseListInput(args);
      if (typeof input === 'string') return fail(400, input);
      return jsonResponse(200, await backend.listTimeLogs(tokenHash, input));
    }
    if (route === '/api/batidas' && req.method === 'POST') {
      let body: unknown;
      try {
        body = await req.json();
      } catch {
        return fail(400, 'JSON invalido');
      }
      if (body === null || typeof body !== 'object' || Array.isArray(body)) return fail(400, 'Envie um objeto JSON');
      const input = parseRegisterInput(body as Record<string, unknown>);
      if (typeof input === 'string') return fail(400, input);
      return jsonResponse(201, await backend.registerTimeLog(tokenHash, input));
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
  const tokenHash = auth;

  if (!isMcp) return handleRest(req, route, backend, tokenHash);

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
      const response = await handleRpcMessage(message, backend, tokenHash);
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
