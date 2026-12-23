---
name: spec
description: Escreve ou implementa uma spec do Ponto Home em docs/specs. Use quando pedirem uma funcionalidade nova, uma mudança de comportamento ou "criar/implementar a spec".
---

Leia `docs/specs/README.md` e siga o fluxo descrito lá.

**Para escrever:** leia os requisitos afetados em `docs/01-REQUIREMENTS` e o código atual antes de propor. Copie `docs/specs/TEMPLATE.md` com o próximo número livre e status `rascunho`. Pergunte só o que muda a solução e não dá para descobrir no repositório. Termine mostrando os critérios de aceite e pedindo aprovação; só a pessoa aprova.

**Para implementar:** confirme que o status é `aprovada`. Escreva o teste de cada critério antes do código, com `SPEC-NNN CA-N` no nome. Se descobrir que a spec está errada, pare e proponha a mudança nela. No fim, rode `pnpm verify`, atualize os requisitos afetados e mude o status para `implementada`.
