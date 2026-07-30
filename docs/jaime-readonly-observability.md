# Integração Jaime read-only para Ponto Home

## Veredito

Sim, a integração é viável e faz sentido.

A forma segura não é dar ao Jaime acesso livre ao banco nem permitir SQL arbitrário. A integração deve expor apenas consultas parametrizadas de observabilidade em cima de views/RPCs read-only.

## Objetivo

Permitir que Jaime responda perguntas como:

- Quem fez hora extra esta semana?
- Em quais datas houve hora extra?
- Qual funcionário esqueceu de bater saída?
- Quais dias têm inconsistência de almoço?
- Quantas horas cada funcionário trabalhou no período?
- Quais padrões de presença aparecem no mês?

## Arquitetura recomendada

```text
Jaime/Hermes
  -> script/tool read-only: scripts/jaime/ponto_home_observer.py
    -> Supabase PostgREST/RPC
      -> views/RPCs seguras da migration 008
        -> public.time_logs / public.profiles com RLS
```

## Arquivos criados

- `supabase/migrations/008_jaime_observability_readonly.sql`
- `scripts/jaime/ponto_home_observer.py`
- `docs/jaime-readonly-observability.md`

## Por que essa abordagem

### Evita SQL arbitrário

A LLM não monta SQL em tempo real. Ela só chama comandos fechados:

- `workers`
- `attendance`
- `overtime`
- `inconsistent`

### Minimiza dados sensíveis

As views não expõem:

- `profiles.pin_code`
- `profiles.phone`
- `profiles.profile_photo_path`
- `time_logs.location_latitude`
- `time_logs.location_longitude`
- `time_logs.photo_path`
- `time_logs.qr_code_value`

Elas expõem apenas flags seguras, como `has_location` e `has_photo`.

### Mantém RLS

As views usam:

```sql
WITH (security_invoker = true)
```

Isso é importante no Supabase/Postgres porque evita que a view bypass RLS por rodar com privilégio do dono. O ideal é que Jaime chame essas views usando um JWT autenticado do Boss, não `service_role`.

## Migration criada

A migration `008_jaime_observability_readonly.sql` cria:

### `public.jaime_worker_observability`

Lista segura de colaboradores:

- worker_id
- boss_id
- worker_name
- active
- created_at
- updated_at

Não mostra PIN, telefone ou foto.

### `public.jaime_time_log_observability`

Lista segura de batidas:

- time_log_id
- worker_id
- boss_id
- worker_name
- log_type
- log_source
- logged_at
- log_date
- has_location
- location_accuracy_meters
- location_captured_at
- has_photo
- photo_skipped_reason
- synced
- created_at

Não mostra coordenada exata, QR code nem caminho de foto.

### `public.jaime_daily_attendance`

Resumo diário por funcionário:

- first_clock_in
- last_clock_out
- lunch start/end
- quantidade de batidas
- worked_minutes
- expected_minutes, por padrão 480 min / 8h
- balance_minutes
- overtime_minutes
- consistency_status

Status possíveis:

- `ok`
- `missing_clock_in`
- `missing_clock_out`
- `lunch_mismatch`
- `odd_number_of_logs`

### `public.jaime_attendance_report(...)`

RPC parametrizada para relatórios:

```sql
public.jaime_attendance_report(
  p_start_date date,
  p_end_date date,
  p_worker_id uuid default null,
  p_only_overtime boolean default false,
  p_only_inconsistent boolean default false
)
```

## Script para Jaime/Hermes

Arquivo:

```bash
scripts/jaime/ponto_home_observer.py
```

Variáveis necessárias no ambiente do profile Jaime:

```bash
PONTO_HOME_SUPABASE_URL=https://xxxx.supabase.co
PONTO_HOME_SUPABASE_ANON_KEY=...

# Use uma das duas opções:
PONTO_HOME_SUPABASE_JWT=...
# ou, melhor para operação recorrente:
PONTO_HOME_SUPABASE_REFRESH_TOKEN=...
```

Observação: o token deve representar um usuário autenticado com permissão de Boss, herdando RLS. Não usar `service_role` para Jaime.

## Comandos locais

Listar colaboradores sem PIN:

```bash
python scripts/jaime/ponto_home_observer.py workers
```

Relatório diário:

```bash
python scripts/jaime/ponto_home_observer.py attendance --start 2026-06-01 --end 2026-06-30
```

Somente horas extras:

```bash
python scripts/jaime/ponto_home_observer.py overtime --start 2026-06-01 --end 2026-06-30
```

Somente inconsistências:

```bash
python scripts/jaime/ponto_home_observer.py inconsistent --start 2026-06-01 --end 2026-06-30
```

Relatório bruto:

```bash
python scripts/jaime/ponto_home_observer.py attendance --start 2026-06-01 --end 2026-06-30 --raw
```

## Como plugar no Hermes/Jaime

Há duas opções.

### Opção A: tool/script simples

Mais rápida.

1. Aplicar a migration no Supabase.
2. Colocar as variáveis no `.env` do profile Jaime.
3. Criar uma tool Hermes que chama o script com comandos whitelisted.
4. Dar ao Jaime instruções para nunca consultar SQL diretamente.

Atalho ainda mais simples enquanto a tool formal não existe: Jaime pode chamar diretamente o script `scripts/jaime/ponto_home_observer.py` via terminal, desde que o profile tenha as variáveis `PONTO_HOME_SUPABASE_URL`, `PONTO_HOME_SUPABASE_ANON_KEY` e um JWT/refresh token de Boss.

### Opção B: MCP server

Melhor se a integração crescer.

Criar um MCP com tools:

- `ponto_home_workers()`
- `ponto_home_attendance(start, end, worker_id?)`
- `ponto_home_overtime(start, end, worker_id?)`
- `ponto_home_inconsistencies(start, end, worker_id?)`

No momento, a opção A é suficiente.

## Prompts úteis para Jaime

### Hora extra

```text
Consulte o Ponto Home entre 2026-06-01 e 2026-06-30 e me diga quais funcionários fizeram hora extra, em quais datas, quantos minutos por dia e o total no período.
```

### Inconsistências

```text
Consulte o Ponto Home desta semana e liste dias com batida incompleta: sem saída, almoço inconsistente ou número ímpar de registros.
```

### Padrão de presença

```text
Analise o Ponto Home no mês atual e resuma padrões de presença por funcionário: dias trabalhados, média de minutos por dia, horas extras e inconsistências recorrentes.
```

## Riscos e mitigação

### PIN em texto claro

O schema atual tem `profiles.pin_code`. Jaime não deve ter acesso à tabela raw `profiles`. Use apenas `jaime_worker_observability`.

### GPS e foto

Localização exata e fotos são dados sensíveis. Jaime deve receber apenas flags (`has_location`, `has_photo`) e não coordenadas ou paths.

### `service_role`

Não usar `service_role` no Jaime. Se for inevitável em uma Edge Function futura, a função precisa continuar expondo só dados agregados e nunca queries livres.

### RLS em views

Views precisam de `security_invoker = true`. Sem isso, há risco de bypass de RLS dependendo da versão/configuração do Postgres.

## Testes mínimos antes de considerar pronto

1. Aplicar migration em ambiente de teste.
2. Criar dois bosses com workers diferentes.
3. Rodar relatório com JWT do Boss A.
4. Verificar que não aparecem workers do Boss B.
5. Confirmar que `pin_code`, telefone, coordenadas e `photo_path` não aparecem em nenhum JSON.
6. Criar dia com batidas 08:00, 12:00, 13:00, 17:00.
7. Esperar `worked_minutes = 480`, `balance_minutes = 0`, `overtime_minutes = 0`.
8. Criar dia 08:00, 12:00, 13:00, 18:30.
9. Esperar `worked_minutes = 570`, `overtime_minutes = 90`.
10. Criar dia sem `clock_out`.
11. Esperar `consistency_status = missing_clock_out`.

## Pendências antes de produção

- Decidir como Jaime obterá/renovará o JWT autenticado do Boss.
- Validar a migration contra o Supabase real.
- Ajustar jornada esperada se não for sempre 8h/dia.
- Definir se sábado/domingo contam como ausência ou não.
- Criar ferramenta Hermes formal ou MCP se a automação virar rotina.
