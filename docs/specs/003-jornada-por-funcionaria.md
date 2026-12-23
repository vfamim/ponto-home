---
id: SPEC-003
status: implementada
requisitos: RF-004, RF-006, RF-007
---
# Jornada de cada funcionária

## Problema

O responsável não consegue confiar no saldo de horas nem saber quem faltou:

- O relatório espera 8 horas de todo mundo, em qualquer dia. Quem combinou 6 horas ou sábado curto aparece com saldo errado.
- Só aparecem dias com alguma batida. Falta e folga ficam iguais: não aparecem.
- Um dia sem a batida de saída entra na conta com menos horas do que a pessoa trabalhou.
- O dia vira às 21h de Brasília, porque o relatório usa o horário UTC. Batidas depois disso caem no dia seguinte.

"Relatório" aqui é a consulta de presença do banco: quem vai usá-la é o futuro connector de IA. O assistente Jaime, que usava a versão antiga, será desligado.

## Fora de escopo

- Connector de IA, convites e separação entre famílias. Terão specs próprias.
- Tela de fechamento do mês e correção de batidas pelo painel.
- Valores em dinheiro, adicionais e regras trabalhistas. O sistema mostra horas, não quanto pagar.
- Turno que atravessa a meia-noite e dois turnos no mesmo dia.
- Avisos automáticos de atraso ou falta.

## Critérios de aceite

"Jornada" são os dias da semana combinados e, em cada um, entrada, saída e minutos de almoço.

Princípio: **o sistema aponta, o responsável decide.** Nenhuma batida que falta é suposta, preenchida ou descontada sozinha.

### Cadastro

- **CA-1** Ao cadastrar ou editar uma funcionária, o responsável marca os dias de trabalho e informa os horários de cada dia. Pode repetir o mesmo horário em todos os dias marcados sem digitar de novo.
- **CA-2** Saída antes da entrada, ou almoço maior que o período, não é salvo, e a tela diz qual dia corrigir.
- **CA-3** Toda mudança de jornada tem uma data de início. Os dias anteriores continuam calculados pela jornada antiga. Uma jornada cadastrada por engano pode ser excluída.
- **CA-4** O responsável só vê e altera a jornada das próprias funcionárias. Sem login, ninguém lê jornadas.

### Relatório

- **CA-5** O saldo do dia é o tempo trabalhado menos o tempo combinado para aquele dia. Exemplo: combinado das 8h às 15h com 1h de almoço são 6h; quem trabalhou 7h tem 1h extra.
- **CA-6** Dia combinado, já encerrado, sem batida e sem justificativa aparece como falta, com saldo negativo do dia inteiro.
- **CA-7** Falta justificada aparece como justificada e não gera saldo negativo.
- **CA-8** Dia não combinado e sem batida é folga, nunca falta. Se houve trabalho, todo o tempo é extra.
- **CA-9** Dia encerrado com batida faltando, repetida ou fora de ordem aparece como incompleto e fica fora do saldo até ser corrigido. O relatório diz qual é o problema, para a IA avisar o responsável. Vale também para o almoço previsto na jornada e não batido: o sistema não desconta nem conta esse tempo como trabalho.
- **CA-10** Entrada depois do combinado, além da tolerância, aparece como atraso. O responsável escolhe a tolerância na jornada de cada funcionária; o campo vem preenchido com 10 minutos. Ela só muda esse aviso; o saldo usa os minutos reais.
- **CA-11** Hoje e dias futuros nunca aparecem como falta nem como incompletos, e não entram no saldo.
- **CA-12** Dia sem jornada cadastrada mostra as horas trabalhadas, sem saldo e com o aviso "jornada não cadastrada". O sistema não supõe mais 8 horas.
- **CA-13** Uma batida às 22h de Brasília pertence ao mesmo dia, não ao seguinte.
- **CA-14** Desativar uma funcionária encerra a jornada dela naquele dia: não surgem faltas depois, e o histórico não muda. Ao reativar, o painel pede a nova jornada.

### Painel e desligamento do Jaime

- **CA-15** No Painel de Hoje, quem está de folga e não bateu ponto aparece como "Folga", e não como "Ausente".
- **CA-16** A conta, os acessos e as consultas do Jaime deixam de existir. Nenhuma funcionária, batida ou justificativa é apagada junto.
- **CA-17** O botão "Justificar falta" registra data e motivo, e a pessoa pode excluir uma justificativa errada. O responsável vê também as que o Jaime registrou.

## Plano

1. **Banco:** `supabase/migrations/015_work_schedules.sql` (jornada) e `016_remove_jaime.sql` (desligamento).
   - Tabela de jornadas por funcionária, com data de início, e outra com os dias de cada jornada. RLS nas duas: cada responsável só acessa as próprias funcionárias.
   - Função para salvar a jornada inteira de uma vez, com as validações do CA-2.
   - View `attendance_days`, que monta o calendário até hoje, aplica a jornada válida em cada dia e usa o fuso `America/Sao_Paulo`. O connector vai ler dela.
   - Toda justificativa passa a pertencer ao responsável da funcionária. As antigas, gravadas em nome do Jaime, são corrigidas.
   - A desativação encerra a jornada no próprio banco, para valer por qualquer caminho.
2. **App:** campos de jornada em `WorkerForm.tsx`, botões "Jornada" e "Justificar falta" em `WorkerTable.tsx`, "Folga" em `Dashboard.tsx`. O almoço começa preenchido com `lunch_break_minutes`.
3. **Jaime:** apagar o script e o documento dele do repositório. As migrations 008, 009 e 011 ficam, porque já foram publicadas; a 009 criou as justificativas, que continuam em uso.
4. **Testes:** cálculo e permissões em `supabase/tests`, com o banco descartável da SPEC-002; telas no Vitest.
5. **Requisitos:** atualizar RF-004, RF-006 e RF-007.

### Aplicação em produção

1. O dono do banco roda a 015 pelo SQL Editor. Nenhuma batida é alterada; as justificativas antigas mudam de dono (CA-17).
2. Publicar o app só depois da migration, porque a tela nova depende dela.
3. Cadastrar a jornada de quem já trabalha, com a data em que o combinado começou. Até lá, o relatório mostra "jornada não cadastrada".
4. Conferir uma semana já conhecida de cada funcionária antes de confiar no saldo.
5. Desligar o Jaime onde ele roda e só então rodar a 016. Ela para, sem mudar nada, se ainda houver funcionária, batida ou justificativa em nome dele.

**Desfazer:** a 015, voltando o app; as tabelas novas e a correção das justificativas podem ficar. A 016 não tem volta para a conta: seria preciso criar outra e rodar de novo a 008 e a 011.

## Decisões

- **Feriados:** o sistema não os reconhece. Um feriado sem batida aparece como falta até alguém registrar a justificativa. O futuro connector orienta a IA a perguntar quando a data parecer feriado.
- **Almoço não batido:** o dia fica incompleto, e o responsável decide.
