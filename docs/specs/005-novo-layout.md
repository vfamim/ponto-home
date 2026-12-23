---
id: SPEC-005
status: implementada
requisitos: RF-001, RF-002, RF-004, RF-006, RF-007, RNF-001
---
# Novo layout

## Problema

No painel, os títulos são brancos sobre fundo quase branco, os quatro contadores do dia mostram sempre zero e os registros trazem um código no lugar do nome. No celular, o menu e as tabelas ficam cortados. Quem bate ponto encontra quatro botões com o mesmo texto de apoio e uma confirmação que some em 3 segundos sem dizer a hora.

O desenho segue as [diretrizes de layout da Apple](https://developer.apple.com/design/human-interface-guidelines/layout): o mais importante primeiro, itens relacionados juntos, detalhes aos poucos e adaptação ao tamanho da tela.

## Fora de escopo

- Tema escuro.
- Banco, permissões e regras de jornada: nada muda.
- Sugerir a próxima batida para a funcionária, o que exigiria uma consulta nova no banco.

## Critérios de aceite

- **CA-1** Na tela inicial, "Bater meu ponto" vem antes de "Sou responsável".
- **CA-2** Depois do PIN, a funcionária vê dois grupos, Trabalho e Almoço, com duas ações cada, e cada ação abre a câmera para a batida certa.
- **CA-3** A câmera ocupa a tela e lê o QR Code, com a imagem em pé ou deitada (manual: QR Code real lido em 23/12/2026 no Chrome com câmera simulada, em seis combinações de tela e vídeo). O recado opcional só aparece ao tocar em "Escrever um recado".
- **CA-4** Depois de salvar, a tela mostra qual batida foi feita e a hora, e só sai quando a pessoa toca em "Pronto".
- **CA-5** Se algo falhar, a tela diz que o ponto não foi registrado e oferece "Tentar de novo". Se a internet cair no envio, diz que não deu para confirmar, porque a batida pode ter entrado.
- **CA-6** "Hoje" mostra cada pessoa ativa em um grupo (em serviço, sem registro, já saiu ou de folga), com os horários do dia.
- **CA-7** Os registros mostram o nome da pessoa, agrupados por dia no celular e em tabela no computador. Foto antiga e lançamento manual continuam identificados.
- **CA-8** A lista de funcionários não mostra PIN. Jornada, falta, PIN e desativar ficam na tela da pessoa, e o PIN só aparece ao tocar em "Mostrar PIN".
- **CA-9** Desativar pede confirmação; sem ela, nada muda.
- **CA-10** O menu fica embaixo no celular e ao lado no computador, com as mesmas quatro seções.
- **CA-11** Em telas de 360 px ou mais, nada fica cortado na lateral e botões e campos têm pelo menos 44 px de altura. (manual: medido em 23/12/2026 no Chrome, com dados fictícios, em 360, 390, 1024 e 1280 px, em todas as telas e painéis)

## Plano

1. Cores em `apps/web/src/index.css`; ícones e peças comuns em `apps/web/src/components/ui.tsx`.
2. Telas da funcionária: início, PIN, ações e batida.
3. Painel: menu, Hoje, Funcionários com `/admin/workers/:workerId`, Registros e Ajustes.
4. Sem migration nem Edge Function. Para desfazer, Instant Rollback na Vercel e reverter o commit.
