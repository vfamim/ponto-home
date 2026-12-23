---
id: SPEC-001
status: implementada
requisitos: RF-001, RF-008
---
# Contexto, specs e quality gates

## Problema

O CI da `main` estava quebrado e ninguém era avisado: a Vercel publica mesmo assim. Os testes não rodavam no CI, e o fluxo de batida, que é o coração do produto, não tinha nenhum. A documentação descrevia um app mobile que não existe mais, o que induz pessoas e agentes ao erro.

## Fora de escopo

- Aplicar migrations ou publicar Edge Functions automaticamente. O banco é compartilhado com outro sistema e o histórico de migrations não corresponde ao deste repositório.
- Testes de ponta a ponta em navegador real.

## Critérios de aceite

- **CA-1** Se `AGENTS.md` ou `CLAUDE.md` citar um caminho ou comando que não existe, ou crescer demais, o CI falha.
- **CA-2** Uma spec aprovada com campos vazios, sem critérios ou com id errado faz o CI falhar.
- **CA-3** Uma spec só pode ser marcada como implementada se cada critério tiver um teste ou uma verificação manual anotada.
- **CA-4** Um PR que muda o produto falha se não citar uma spec aprovada nem justificar a ausência.
- **CA-5** Uma migration nova sem RLS, sem `search_path` ou fora da sequência falha, assim como alterar uma já publicada.
- **CA-6** O fluxo de batida e o acesso têm testes, e a cobertura desses arquivos não pode cair abaixo do mínimo.
  (manual: `pnpm test:coverage` com os mínimos de `apps/web/vitest.config.ts`)
- **CA-7** Depois de cada publicação, uma verificação confirma que o site no ar abre e está configurado.
  (manual: `node scripts/smoke.mjs` executado contra produção em 23/12/2026)

## Plano

1. Corrigir o CI e rodar nele testes, cobertura e auditoria de dependências.
2. Escrever os gates em `scripts/gates`, sem dependências, para rodarem também localmente.
3. Criar `AGENTS.md`, este diretório e o modelo de PR; corrigir a documentação vencida.
4. Exigir os checks no GitHub (configuração do repositório, descrita em `docs/04-OPERATIONS/ci-cd.md`).
