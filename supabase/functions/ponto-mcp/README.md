# ponto-mcp: conector de IA para os responsaveis

Cada responsavel liga este conector no agente de IA dele (ex.: Muse) e, pelo
chat, cadastra e desativa as proprias funcionarias e acompanha as marcacoes,
as horas e as inconsistencias delas, sem abrir o painel e sem pedir
relatorio. As funcionarias continuam batendo o ponto no app, como hoje.
**Nada aqui grava, edita ou apaga batidas.**

A mesma funcao responde de dois jeitos, com as mesmas regras:

| Jeito | Endereco |
|---|---|
| Servidor MCP (streamable HTTP, sem estado) | `https://<project-ref>.supabase.co/functions/v1/ponto-mcp` |
| API REST | `.../ponto-mcp/api/eu`, `/api/funcionarias`, `/api/funcionarias/situacao`, `/api/marcacoes`, `/api/horas`, `/api/inconsistencias` |

Autenticacao: cabecalho `Authorization: Bearer <chave do responsavel>`.

## Ferramentas

| Ferramenta MCP | Rota REST | O que faz |
|---|---|---|
| `quem_sou_eu` | `/api/eu` | Nome do responsavel e tipo de acesso |
| `listar_funcionarias` | `/api/funcionarias` | Funcionarias deste responsavel, com o id |
| `consultar_marcacoes` | `/api/marcacoes` | Batidas por periodo (padrao: hoje) |
| `resumo_de_horas` | `/api/horas` | Horas e extras por funcionaria e por dia (padrao: mes atual) |
| `listar_inconsistencias` | `/api/inconsistencias` | Dias com problema e faltas justificadas (padrao: 7 dias) |
| `cadastrar_funcionaria` | `POST /api/funcionarias` | Cadastra uma funcionaria deste responsavel; devolve o PIN |
| `alterar_situacao_funcionaria` | `POST /api/funcionarias/situacao` | Desativa ou reativa uma funcionaria deste responsavel |

As duas ultimas so aparecem para chaves com o escopo `equipe:gerenciar` (o
padrao). Uma chave criada com `input_can_manage = false` so consulta.

Parametros opcionais: `funcionaria_id`, `de` e `ate` (AAAA-MM-DD, ate 93
dias) e, nas horas, `jornada_diaria_minutos` (padrao 480).

## Regras (no banco, migration 014)

- **Escopo:** a chave pertence a um responsavel e so enxerga e mexe nas
  funcionarias com `boss_id` dele. Pedir uma funcionaria de outro
  responsavel da erro.
- **Cadastro:** nome de 2 a 100 caracteres, sem repetir entre as ativas do
  mesmo responsavel; PIN de 4 digitos que nao pode repetir entre as ativas
  de ninguem (o app identifica a funcionaria pelo PIN); sem PIN, o sistema
  gera um livre. Ate 20 funcionarias ativas por responsavel.
- **Desativar:** a funcionaria nao bate mais o ponto e o PIN dela fica livre;
  as batidas antigas continuam. Reativar falha se o PIN ja foi passado para
  outra pessoa.
- **Chave:** `ph_` + 64 hex, mostrada uma vez; so o hash SHA-256 fica salvo.
  Chave revogada ou responsavel inativo = 401.
- **Horas do dia:** ultima saida - primeira entrada - (volta do almoco - saida
  para o almoco). Extra = o que passa da jornada diaria. Dias sem entrada ou
  sem saida ficam sem calculo e aparecem como inconsistencia.
- **Inconsistencias:** sem entrada, sem saida (dias anteriores a hoje), almoco
  sem volta, volta sem saida para o almoco, batida repetida, saida antes da
  entrada, batida sem localizacao, localizacao com precisao pior que 200 m.
  Dias sem nenhuma batida nao aparecem, porque o sistema ainda nao sabe a
  escala de cada funcionaria.
- **Dia:** sempre no fuso America/Recife.

## Publicar (so quando o dono do projeto aprovar)

```bash
# 1. Aplicar a migration 014 no banco (SQL Editor ou CLI)
# 2. Publicar a funcao SEM verificacao de JWT: quem autentica e a chave
supabase functions deploy ponto-mcp --no-verify-jwt
```

## Primeiro acesso de um responsavel novo

1. Ele cria a conta no site do Ponto Home (a tela de cadastro ja existe e
   cria a conta como responsavel).
2. O administrador do projeto gera a chave dele (abaixo) e entrega por um
   canal seguro. Depois, um botao "Conectar IA" no painel pode fazer isso
   sozinho; ainda nao existe.
3. Ele liga o conector no app do Muse com a chave (secao "Ligar no Muse").
4. Pelo Muse, cadastra as funcionarias e passa a cada uma o PIN dela.

## Gerar a chave de um responsavel

No SQL Editor do Supabase (como administrador do projeto):

```sql
SELECT public.create_agent_token('Muse do Vinicius', '<id do responsavel>');
-- so consulta, sem cadastrar ou desativar:
SELECT public.create_agent_token('Muse so leitura', '<id do responsavel>', false);
-- revogar:
SELECT public.revoke_agent_token('<id da chave>');
```

Um responsavel logado no app tambem pode gerar a propria chave chamando
`create_agent_token('rotulo')`; ainda nao ha botao para isso no painel.

## Dados

Cada responsavel e quem decide sobre os dados das proprias funcionarias: so a
chave dele os enxerga, e ele pode revogar a chave quando quiser. O que o Muse
le passa pelos servidores da Meta, entao ligar o conector e uma escolha dele.

## Ligar no Muse

O Muse esta no Brasil desde 3 de dezembro de 2026. Conectores personalizados
se ligam pelo app do Muse, nao pelo WhatsApp. Falta conferir no teste se,
depois de ligado, o conector tambem responde nas conversas pelo WhatsApp.

No app do Muse do responsavel, uma vez:

1. Pedir: "Conecte o Ponto Home. E um servidor MCP neste endereco [URL]. Toda
   chamada precisa do cabecalho Authorization: Bearer com a minha chave.
   Teste com quem_sou_eu e salve como habilidade." Se o Muse preferir API,
   passe as rotas `/api/...` acima.
2. Colar a chave no pedido seguro de credencial, nunca na conversa.
3. Testar: "quantas horas extras a Priscila fez este mes?"

## Testes

```bash
pnpm test:mcp                                  # logica do conector (Node 22+)
# migration num Postgres local (ver job mcp-connector no CI):
psql -d teste -f supabase/tests/agent_mcp_bootstrap.sql
psql -d teste -f supabase/migrations/014_agent_connector_bosses.sql
psql -d teste -f supabase/tests/agent_mcp_test.sql
```
