# Ponto Home

Controle de ponto para funcionários domésticos. Um único app web (PWA) atende dois públicos:

- **Responsável ("boss")**: `/admin`, login por e-mail e senha (Supabase Auth). Cadastra funcionários e vê as batidas.
- **Funcionário ("worker")**: `/worker`, sem conta. Digita o PIN de 4 dígitos, escolhe a ação, lê o QR Code e o GPS é capturado.

O sistema está **em produção, com batidas reais**, e este repositório é **público**.

## Mapa

| Onde | O quê |
|---|---|
| `apps/web/src/pages` | Telas. O fluxo de batida está em `apps/web/src/pages/WorkerClock.tsx` |
| `apps/web/src/hooks` | Acesso ao Supabase pelo painel |
| `packages/shared/src` | Tipos e constantes usados pelo app |
| `supabase` | Migrations e Edge Functions. Leia `supabase/AGENTS.md` antes de mexer |
| `scripts/gates` | Quality gates do CI |
| `scripts/jaime` | Consulta só de leitura usada pelo agente Jaime |
| `docs/01-REQUIREMENTS` | O que o produto deve fazer (RF e RNF) |
| `docs/specs` | Specs: o que cada mudança altera e como se verifica |

## Comandos

- `pnpm verify`: tudo o que dá para checar localmente. Rode antes de dizer que terminou.
- `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm gates`: partes isoladas.
- `pnpm dev:web`: app local. Atenção: o `.env` normalmente aponta para o banco de **produção**.

## Como trabalhar

1. **Mudou comportamento? Comece pela spec.** Siga `docs/specs/README.md`. Correção pequena, dependência ou refactor dispensa spec, mas o PR diz o motivo.
2. **Teste o código real.** Importe a função ou tela; não copie a lógica para dentro do teste.
3. **Cobertura só sobe.** Os mínimos estão em `apps/web/vitest.config.ts`. Não reduza para fazer o CI passar.
4. **Texto de tela em português.** Quem usa `/worker` pode ter pouca familiaridade com tecnologia: frases curtas e botões grandes.

## Limites

- Não aplique migrations, não publique funções e não grave no Supabase sem pedido explícito.
- Não escreva segredos, dados de funcionários ou falhas de segurança abertas em arquivos, commits ou PRs: tudo aqui é público.
- PIN, telefone, coordenadas e fotos são dados pessoais. Não os coloque em logs nem em relatórios.

## Armadilhas

- `PRODUCAO.md` é histórico: o app Expo, a selfie e o modo offline que ele descreve não existem mais.
- O leitor de QR guarda o callback de quando a câmera abriu. Estado do React lido dentro dele fica velho; use `ref`.
- `logged_at` é `TIMESTAMP` sem fuso, enquanto `created_at` tem fuso. Cuidado ao comparar os dois.
