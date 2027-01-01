// Prioridade dos temas (seção 5): peso da disciplina × (1 − domínio estimado) × fator de cobertura.

export function ativos(lista) {
  return (lista || []).filter((x) => !x.arquivado);
}

/** Folhas: temas ou subtemas sem filhos ativos. São as unidades que se estuda e se revisa. */
export function folhasAtivas(temas) {
  const vivos = ativos(temas);
  const comFilhos = new Set(vivos.filter((t) => t.paiId).map((t) => t.paiId));
  return vivos.filter((t) => !comFilhos.has(t.id));
}

/**
 * Peso da disciplina em itens esperados de prova. Sem peso definido, divide por igual
 * os itens do grupo (gerais ou específicos) entre as disciplinas ativas do grupo.
 */
export function pesosDasDisciplinas(disciplinas, cfg) {
  const vivas = ativos(disciplinas);
  const porGrupo = { gerais: 0, especificos: 0 };
  for (const d of vivas) porGrupo[d.grupo] = (porGrupo[d.grupo] || 0) + 1;
  const itens = { gerais: cfg.prova.itensGerais, especificos: cfg.prova.itensEspecificos };
  const pesos = new Map();
  for (const d of vivas) {
    const padrao = porGrupo[d.grupo] ? (itens[d.grupo] || 0) / porGrupo[d.grupo] : 0;
    pesos.set(d.id, { peso: d.peso != null ? Number(d.peso) : padrao, padrao, manual: d.peso != null });
  }
  return pesos;
}

/**
 * Domínio estimado do tema (0–1). Com revisões: média ponderada dos 3 últimos resultados.
 * Sem revisões: a autoavaliação da disciplina (0–4), limitada a 0,8 por não ser medida. Sem nada: 0.
 */
export function dominioTema(tema, disciplina) {
  const rev = (tema.revisoes || []).filter((r) => r.pct != null);
  if (rev.length) {
    const ultimas = rev.slice(-3).reverse();
    const pesos = [3, 2, 1];
    let soma = 0, total = 0;
    ultimas.forEach((r, i) => { soma += (r.pct / 100) * pesos[i]; total += pesos[i]; });
    return { valor: soma / total, fonte: 'revisoes', n: rev.length };
  }
  if (disciplina && disciplina.autoavaliacao != null) {
    return { valor: Math.min(0.8, Number(disciplina.autoavaliacao) * 0.2), fonte: 'autoavaliacao', n: 0 };
  }
  return { valor: 0, fonte: 'sem_dados', n: 0 };
}

/** Cobertura por disciplina: fração das folhas que já saíram de "não visto". */
export function coberturaPorDisciplina(temas) {
  const mapa = new Map();
  for (const t of folhasAtivas(temas)) {
    const c = mapa.get(t.disciplinaId) || { total: 0, vistos: 0, cobertura: 0 };
    c.total += 1;
    if ((t.estado || 'nao_visto') !== 'nao_visto') c.vistos += 1;
    mapa.set(t.disciplinaId, c);
  }
  for (const c of mapa.values()) c.cobertura = c.total ? c.vistos / c.total : 0;
  return mapa;
}

/** Fator de cobertura: quanto menos coberta a disciplina, maior a prioridade (heurística; mínimo 0,1). */
export function fatorCobertura(cobertura) {
  return Math.max(0.1, 1 - cobertura);
}

export function prioridadeTema(tema, disciplina, peso, cobertura) {
  const dominio = dominioTema(tema, disciplina);
  const fator = fatorCobertura(cobertura);
  return { valor: peso * (1 - dominio.valor) * fator, peso, dominio, fator };
}
