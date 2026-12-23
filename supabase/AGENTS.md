# Supabase

## O banco é compartilhado

O projeto de produção também guarda as tabelas de outro sistema (PulseLab). O histórico de migrations do servidor **não corresponde** aos arquivos desta pasta: várias foram aplicadas pelo SQL Editor.

- **Nunca** rode `supabase db push`, `db reset` ou `migration repair` contra produção.
- Cada migration é aplicada à mão, uma por vez, por quem é dono do banco.
- Toque só nos objetos do Ponto Home: `profiles`, `time_logs`, `app_config`, `justifications`, `pin_attempts`, `work_schedules`, `work_schedule_days`, `attendance_days`.

## Regras para migrations

O gate `scripts/gates/migrations.mjs` cobra as quatro primeiras.

1. Nome `NNN_descricao.sql`, com o próximo número da sequência.
2. Migration que já está na `main` não muda. Para corrigir, crie outra.
3. Tabela nova: `ENABLE ROW LEVEL SECURITY` no mesmo arquivo, com as policies.
4. Função `SECURITY DEFINER`: sempre com `SET search_path`.
5. Função nova: `REVOKE ALL ... FROM PUBLIC, anon, authenticated` e depois `GRANT` só para quem precisa. O Supabase libera execução para todos por padrão.
6. Escreva para poder rodar duas vezes (`IF NOT EXISTS`, `CREATE OR REPLACE`, `DROP POLICY IF EXISTS`).

## Acesso aos dados

- O funcionário não tem sessão no Supabase Auth: ele entra como `anon` e só passa pelas RPCs `verify_pin` e `register_time_log_by_pin`.
- O responsável entra como `authenticated`, e o RLS limita tudo a `boss_id = auth.uid()`.
- `service_role` ignora RLS. Só dentro de Edge Functions, nunca no app.
