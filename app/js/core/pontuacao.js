// Pontuação das provas (seção 2). Todos os números vêm da configuração.

/** Valor de cada item: pontosTotal ÷ (itens − anulados). */
export function valorDoItem(cfgProva, anuladas = 0) {
  const validos = cfgProva.itens - anuladas;
  if (validos <= 0) return 0;
  return cfgProva.pontosTotal / validos;
}

/** Nota líquida: acerto soma, erro subtrai (× descontoErro), branco vale zero. */
export function notaLiquida({ acertos, erros, brancos = 0, anuladas = 0 }, cfgProva) {
  const valor = valorDoItem(cfgProva, anuladas);
  const nota = (acertos - erros * cfgProva.descontoErro) * valor;
  return {
    nota,
    valorItem: valor,
    acertos, erros, brancos, anuladas,
    eliminado: nota < cfgProva.minimoObjetiva,
    minimo: cfgProva.minimoObjetiva,
  };
}

/**
 * Chance mínima de acerto para que responder compense. Em certo/errado com desconto igual: 50%.
 * Em múltipla escolha sem desconto: 0 (sempre compensa).
 */
export function chanceMinimaParaResponder(cfgProva) {
  const d = cfgProva.descontoErro;
  return d / (1 + d);
}

/** Nota da discursiva: soma dos critérios menos (erros ÷ linhas) × desconto, nunca abaixo de zero. */
export function notaDiscursiva({ criterios, erros = 0, linhas = 0 }, cfgDisc) {
  let conteudo = 0;
  for (const c of cfgDisc.criterios) {
    conteudo += Math.min(c.max, Math.max(0, Number(criterios?.[c.id]) || 0));
  }
  const desconto = linhas > 0 ? (erros / linhas) * cfgDisc.descontoPorErro : 0;
  const nota = Math.max(0, conteudo - desconto);
  return { nota, conteudo, desconto, eliminado: nota < cfgDisc.minimo };
}
