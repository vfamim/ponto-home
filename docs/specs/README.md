# Specs

Uma spec descreve **uma mudança**: o problema, como saber que ficou pronto e o plano. Os requisitos em `docs/01-REQUIREMENTS` descrevem **o produto como ele deve ser hoje**.

## Fluxo

| Status | Significa | Quem muda |
|---|---|---|
| `rascunho` | Em discussão. O gate só confere nome, id e status | Autor |
| `aprovada` | Critérios fechados; pode implementar | Responsável pelo projeto |
| `implementada` | Todo critério tem evidência | Autor, no mesmo PR do código |
| `cancelada` | Não vai acontecer. Fica pelo histórico | Qualquer um |

1. Copie `TEMPLATE.md` para `NNN-titulo-curto.md`, com o próximo número.
2. Preencha e peça aprovação. Numa mudança pequena, a spec pode ir no mesmo PR do código.
3. Implemente citando o critério no nome do teste: `it('SPEC-002 CA-1: ...')`.
4. O que só dá para verificar à mão leva a evidência no próprio critério: `(manual: testado num Android 12 em 10/01)`.
5. Atualize os RF/RNF afetados e mude o status para `implementada`.
6. Na descrição do PR, escreva `Spec: SPEC-NNN`.

## Quando não precisa

Correção que devolve o comportamento esperado, atualização de dependência, refactor e texto. O PR leva `Sem spec: motivo`.

## Bons critérios

- Dizem o que se observa de fora, não como o código faz.
- Podem falhar. "Funciona bem" não é critério; "PIN errado não cria sessão" é.
- Incluem o caminho de erro: sem GPS, sem rede, PIN inválido.
