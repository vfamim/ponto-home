---
id: SPEC-002
status: implementada
requisitos: RF-008
---
# Limite de tentativas de PIN

## Problema

O RF-008 pede bloqueio de 15 minutos depois de 5 PINs errados. A contagem atual não atende: é feita por PIN digitado, e não por quem digita, e não se mantém entre uma tentativa e outra. Bater ponto também confere o PIN, sem limite nenhum. Como o PIN tem só 4 dígitos, o limite é a principal proteção de quem bate ponto.

## Fora de escopo

- PINs repetidos entre funcionários ativos.
- PIN maior, vínculo com o aparelho ou outra forma de login. Um ataque a partir de muitos IPs ainda é possível, só que bem mais lento; resolver isso exige mudar o login.
- Tela para o responsável ver ou desfazer bloqueios. Por enquanto, desbloqueia-se pelo SQL Editor.

## Critérios de aceite

"Origem" é o endereço IP de quem chama. Numa casa com Wi-Fi, todos os aparelhos têm a mesma origem.

- **CA-1** Depois de 5 PINs errados em 15 minutos, a origem é bloqueada, mesmo que o próximo PIN esteja certo ou que as tentativas cheguem juntas. A pessoa vê "Muitos PINs errados. Espere 15 minutos e tente de novo."
- **CA-2** Passados 15 minutos, a pessoa volta a entrar sem ajuda de ninguém.
- **CA-3** Com 20 PINs errados em 24 horas, a origem fica bloqueada até os erros completarem um dia, com a mensagem "Muitos PINs errados hoje. Fale com o responsável."
- **CA-4** Bater ponto usa a mesma contagem, e com PIN errado nenhuma batida é gravada.
- **CA-5** O bloqueio de uma origem não atinge as outras. Trocar de endereço dentro da mesma rede IPv6 não zera a contagem.
- **CA-6** Nenhuma forma de chamar a API revela se um PIN está certo sem que o erro seja contado.
- **CA-7** O app já instalado nos celulares continua entrando e batendo ponto sem atualização, e PIN errado nunca aparece como sucesso.
- **CA-8** Os IPs não podem ser lidos nem apagados de fora, e são descartados depois de 24 horas, na próxima tentativa errada.
- **CA-9** Se o PIN deixar de valer com a sessão aberta, a tela de bater ponto diz "PIN inválido. Saia e entre de novo com o seu PIN."

## Plano

1. **Banco:** `supabase/migrations/014_pin_lockout.sql` cria a tabela `pin_attempts` e refaz `verify_pin` e `register_time_log_by_pin`. Também remove a versão antiga, de 7 parâmetros, da segunda.
2. **Testes:** `pnpm test:db` sobe Postgres e PostgREST descartáveis e cobre CA-1 a CA-8. Incluir no CI como job próprio.
3. **App (CA-9):** em `apps/web/src/pages/WorkerClock.tsx`, mostrar o texto quando o erro vier sem mensagem. Sem isso, a tela de erro aparece sem explicação, mas nada é gravado.
4. **RF-008:** atualizar com o limite diário e a contagem por origem.

### Aplicação em produção

Quem aplica é o dono do banco, pelo SQL Editor, de preferência fora do horário de entrada e saída. O app pode ir antes ou depois.

1. Rodar o arquivo inteiro. Ele é uma transação só: se algo falhar, nada muda.
2. No celular, **fora do Wi-Fi da casa**, errar o PIN uma vez e depois entrar com o certo.
3. Conferir a origem gravada: `SELECT client_key, attempted_at FROM pin_attempts ORDER BY id DESC LIMIT 5;`. Tem que ser o IP público do celular. Se aparecer `sem-ip` ou um IP igual para todo mundo, **desfazer**: um bloqueio pararia todos os funcionários.
4. Bater um ponto real e conferir no painel.

**Desbloquear alguém:** `DELETE FROM pin_attempts WHERE client_key = '<ip>';`

**Desfazer:** remover as duas funções com `DROP FUNCTION` e rodar de novo a `003_verify_pin_rpc.sql` e a parte da função na `013_add_notes_to_time_logs.sql`. A tabela pode ficar.

## Dúvidas em aberto

1. O limite diário de 20 é razoável? Quanto menor, mais seguro, mas uma casa com vários funcionários divide a mesma contagem.
2. A migration 014 do PR #3 usa o mesmo número. O segundo a entrar na `main` precisa virar 015.
