---
id: SPEC-004
status: implementada
requisitos: RF-007, RF-008
---
# Contas de responsável para a família

## Problema

Mais pessoas da família vão usar o sistema, cada uma com as próprias funcionárias. Hoje o painel aceita um PIN que já existe em outra casa, e a batida pode cair na pessoa errada. Não há limite de funcionárias por responsável. Quem esquece a senha recebe o e-mail, mas não encontra onde criar outra.

## Fora de escopo

- Dois responsáveis acompanhando a mesma funcionária.
- QR Code por casa e código da casa no login.
- Convite pelo painel. As contas são criadas pelo dono do projeto.

## Critérios de aceite

- **CA-1** Duas funcionárias ativas nunca têm o mesmo PIN, mesmo de responsáveis diferentes e por qualquer caminho. A tela pede outro PIN.
- **CA-2** Cada responsável tem no máximo 3 funcionárias ativas. Ao cadastrar ou reativar a quarta, a tela explica que é preciso desativar uma. Desativadas não contam.
- **CA-3** Quem já está cadastrada continua funcionando, mesmo que a conta esteja no limite.
- **CA-4** O responsável troca o PIN de uma funcionária no painel. O PIN antigo deixa de valer.
- **CA-5** O link de "Esqueci minha senha" abre uma tela para criar a nova senha. Link vencido ou já usado mostra o que fazer.
- **CA-6** Quem está logado troca a própria senha em Configurações, por exemplo a provisória que recebeu.

## Plano

1. **Banco:** `supabase/migrations/017_family_accounts.sql`, com índice único de PIN entre ativas e gatilho do limite.
2. **App:** painel "Trocar PIN" em Funcionários, tela `/nova-senha` e link em Configurações.
3. **Testes:** `supabase/tests/family-accounts.test.mjs` e `apps/web/src/__tests__/family-accounts.test.tsx`.

### Aplicação em produção

1. Conferir que não há PIN repetido entre ativas. Se houver, a migration para sem mudar nada.
2. Rodar a 017 antes de publicar o app. O app atual continua funcionando com ela.
3. No Supabase, em *Authentication > URL Configuration*, incluir `https://ponto-home.vercel.app/nova-senha` nos endereços permitidos.
4. Criar as contas da família e depois desligar novos cadastros em *Authentication*.

**Desfazer:** `DROP INDEX profiles_active_pin_key; DROP TRIGGER limit_active_workers ON profiles;`
