# ponto-mcp: conector MCP do Ponto Home para agentes de IA

Servidor MCP remoto (transporte "streamable HTTP", sem estado) para que um
agente de IA, como o Muse no WhatsApp, registre batidas de ponto. O agente so
repassa dados; quem decide se a batida vale e o Postgres
(`supabase/migrations/014_agent_mcp_clock.sql`).

## Ferramentas

| Ferramenta | O que faz |
|---|---|
| `registrar_ponto` | Registra entrada, almoco ou saida com o texto do QR Code e a localizacao. |
| `consultar_minhas_batidas` | Lista as batidas do proprio funcionario (padrao: hoje; ate 31 dias). |
| `quem_sou_eu` | Mostra o nome do funcionario e as casas cadastradas. |

## Regras (no banco)

- **Identidade:** cada funcionario tem uma chave pessoal (`ph_` + 64 hex),
  gerada pelo administrador. O agente manda `Authorization: Bearer ph_...`.
  So o hash SHA-256 fica salvo. Chave revogada ou funcionario inativo = 401.
- **QR Code:** precisa ser de uma casa ativa do administrador
  (`clock_sites`). Enquanto nenhuma casa for cadastrada, vale o QR global
  antigo (`app_config.kitchen_qr_code`). QR errado e recusado.
- **Nao bloqueia, marca:** a batida entra com `flagged = true` e o motivo em
  `flag_reasons` quando: `no_location`, `low_accuracy` (> 200 m),
  `stale_location` (> 10 min), `outside_radius` (fora do raio da casa) ou
  `out_of_sequence` (ex.: duas entradas seguidas no dia, fuso America/Recife).
- **Repeticao:** a mesma batida em ate 2 minutos devolve a que ja existe.
- Batidas entram com `log_source = 'agent'` e sem foto.

## Publicar (so quando o dono do projeto aprovar)

```bash
# 1. Aplicar a migration 014 no banco (SQL Editor ou CLI)
supabase db push            # ou colar o arquivo no SQL Editor

# 2. Publicar a funcao SEM verificacao de JWT: a autenticacao e a chave pessoal
supabase functions deploy ponto-mcp --no-verify-jwt
```

URL do conector: `https://<project-ref>.supabase.co/functions/v1/ponto-mcp`

## Cadastrar uma casa e gerar a chave de um funcionario

Logado como administrador (SQL Editor com `auth.uid()` do administrador, ou
pelo app web numa tela futura):

```sql
INSERT INTO public.clock_sites (boss_id, name, qr_code_value, latitude, longitude, radius_meters)
VALUES (auth.uid(), 'Casa da vovo', 'CASA_VOVO_01', -9.3891, -40.5030, 150);

-- Mostra a chave UMA vez. Entregue ao funcionario por um canal seguro.
SELECT public.create_agent_token('<id do funcionario>', 'WhatsApp da Maria');

-- Revogar (celular perdido, funcionario saiu):
SELECT public.revoke_agent_token('<id da chave>');
```

## Conectar no Muse

O Muse foi lancado no Brasil em 3 de dezembro de 2026, inclusive no WhatsApp,
para maiores de 18 anos. A ajuda da Meta diz que da para pedir um conector
personalizado conversando com o Muse, e que as credenciais ficam no cofre
seguro dele. A Meta nao documenta MCP no app; guias de terceiros dizem que o
Muse monta o cliente sozinho. Por isso a funcao fala os dois jeitos:

| Jeito | URL |
|---|---|
| Servidor MCP (streamable HTTP) | `https://<project-ref>.supabase.co/functions/v1/ponto-mcp` |
| API REST | `GET /api/eu`, `POST /api/batidas`, `GET /api/batidas?from=AAAA-MM-DD&to=AAAA-MM-DD` |

Os dois usam o cabecalho `Authorization: Bearer <chave da funcionaria>`.
Erros da API: 400 formato errado, 401 chave invalida, 422 regra do banco
(ex.: QR nao reconhecido).

No Muse de cada funcionaria (uma vez):

1. Pedir: "Conecte o Ponto Home. E um servidor MCP neste endereco [URL]. Cada
   chamada precisa do cabecalho Authorization: Bearer com a minha chave.
   Teste com quem_sou_eu e salve como habilidade."
2. Colar a chave no pedido seguro de credencial, nunca na conversa.
3. Na chegada: "cheguei", com a foto do QR e a localizacao atual.

A conferir no teste real: se o Muse no WhatsApp le o texto do QR pela foto e
se ele repassa a localizacao compartilhada.

## Testes

```bash
pnpm test:mcp                                  # logica do servidor (Node 22+)
# migration num Postgres local (ver job mcp-connector no CI):
psql -d teste -f supabase/tests/agent_mcp_bootstrap.sql
psql -d teste -f supabase/migrations/014_agent_mcp_clock.sql
psql -d teste -f supabase/tests/agent_mcp_test.sql
```
