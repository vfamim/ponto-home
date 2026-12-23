# CI/CD e quality gates

## Do PR à produção

1. **PR aberto:** o GitHub roda os checks abaixo e a Vercel publica um preview.
2. **Merge na `main`:** a Vercel publica em produção. Ela **não espera o CI**, por isso os checks precisam ser obrigatórios antes do merge.
3. **Publicado:** o workflow `production-smoke` abre o site e confere rotas, bundle e manifest. Se falhar, o GitHub avisa por e-mail.

**Para desfazer:** na Vercel, *Deployments > versão anterior > Instant Rollback*. Depois reverta o commit na `main`.

## Checks

| Check | Barra quando |
|---|---|
| `lint-typecheck-build` | Tipos, lint, testes, cobertura mínima ou build falham, ou há vulnerabilidade alta em dependência de produção |
| `gates` | Contexto desatualizado, spec incompleta, PR de produto sem spec, migration fora das regras ou segredo no histórico |

Localmente, `pnpm verify` roda quase tudo. Ficam só no CI: auditoria de dependências, busca de segredos, a regra da descrição do PR e a de migration já publicada.

## Cobertura

Os mínimos ficam em `apps/web/vitest.config.ts`: um geral, baixo, e um alto para os arquivos críticos. Ao testar uma tela nova, suba o geral e inclua o arquivo na lista crítica se for o caso.

## Banco e Edge Functions: à mão

Não há publicação automática, de propósito. O banco de produção é compartilhado com outro sistema e o histórico de migrations não corresponde ao deste repositório; veja `supabase/AGENTS.md`.

1. O PR diz o que precisa ser aplicado, em "Depois do merge".
2. Aplique a migration **antes** de publicar código que dependa dela. Se o app antigo quebraria com ela, divida em duas etapas.
3. Rode o arquivo no SQL Editor e confira o resultado.
4. Funções: `supabase functions deploy <nome> --project-ref <ref>`.

## Se o gate de segredos falhar

Apagar o arquivo não basta: o repositório é público. Revogue a chave primeiro. Depois, registre o achado em `.gitleaksignore` com o motivo.

## Configuração do repositório

Em *Settings > Rules > Rulesets*, para a `main`: exigir PR e os checks `lint-typecheck-build` e `gates`; bloquear force push e exclusão.
