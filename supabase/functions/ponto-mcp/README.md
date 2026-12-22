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

Pelo que se le em guias de terceiros (nao conferido no app), o Muse adiciona
servidores MCP remotos por "streamable HTTP" e pede o cabecalho de
autenticacao num campo seguro. No Muse do funcionario:

1. Pedir para adicionar uma integracao/conector MCP personalizado.
2. URL: a do conector acima.
3. Autenticacao: cabecalho `Authorization: Bearer <chave do funcionario>`.
4. Testar com "quem sou eu no Ponto Home?".

Pontos a confirmar antes de levar para as casas: se conectores personalizados
funcionam dentro do WhatsApp (e nao so no app do Muse), se o Muse esta
disponivel no Brasil e se ele repassa a localizacao compartilhada no WhatsApp.

## Testes

```bash
pnpm test:mcp                                  # logica do servidor (Node 22+)
# migration num Postgres local (ver job mcp-connector no CI):
psql -d teste -f supabase/tests/agent_mcp_bootstrap.sql
psql -d teste -f supabase/migrations/014_agent_mcp_clock.sql
psql -d teste -f supabase/tests/agent_mcp_test.sql
```
