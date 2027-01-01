// Configuração padrão. Nada aqui é gravado ao carregar a página: os valores só vão
// para o banco quando o usuário salva em Configurações.
// Campos marcados como heurística são escolhas de projeto (seção 3), não resultados de estudo.

export const ESQUEMA = 1;

export const PADRAO = Object.freeze({
  provisorio: true, // vira false quando o usuário salva as próprias horas
  // Minutos por dia da semana, índice 0 = domingo. Padrão provisório: 10 horas por semana.
  minutosPorDia: [60, 90, 90, 90, 90, 90, 90],
  // Histórico das horas planejadas, para "planejado contra realizado" não mudar o passado.
  historicoHoras: [],
  dataProva: null, // 'AAAA-MM-DD' ou null
  horizonteSemData: 180, // heurística
  inicioSemana: 1, // segunda-feira
  prova: {
    formato: 'certo_errado', // certo_errado | multipla_escolha
    itens: 120,
    itensGerais: 50,
    itensEspecificos: 70,
    pontosTotal: 120,
    duracaoMin: 240,
    descontoErro: 1, // erro subtrai descontoErro × valor do item
    minimoObjetiva: 36,
    alternativas: 5,
  },
  discursiva: {
    linhas: 30,
    notaMaxima: 10,
    minimo: 6,
    descontoPorErro: 2, // NPD = ND − (erros ÷ linhas) × 2 (edital de 2014, item 8.5.14)
    minutos: 60, // tempo sugerido para escrever (heurística: o edital de 2014 não separa o tempo da discursiva)
    caracteresPorLinha: 65, // para estimar as linhas de um texto digitado (heurística)
    criterios: [
      { id: 'tema', nome: 'Adequação ao tema', max: 1 },
      { id: 'argumentacao', nome: 'Argumentação', max: 3 },
      { id: 'coerencia', nome: 'Coerência argumentativa', max: 3 },
      { id: 'critica', nome: 'Elaboração crítica', max: 3 },
    ],
  },
  fsrs: { retencao: 0.9, fuzz: true },
  teto: { diasCurto: 30, fracaoCurto: 0.2, diasLongo: 365, fracaoLongo: 0.1 }, // heurística baseada em Cepeda 2008
  retaFinalDias: 14, // heurística
  recuperacao: {
    minutosRecordacao: 3, // heurística
    questoesPosTeoria: 5, // heurística
    metaInicio: 0.5, // heurística
    metaFim: 0.7, // heurística
    diasMetaInicio: 180,
    diasMetaFim: 30,
  },
  reaprender: { maxTentativas: 3 }, // heurística
  consolidacao: {
    diasDistintos: 3,
    acertoMinimo: 0.8, // heurística
    ultimasQuestoes: 10, // heurística
    sucessoPct: 75, // recuperação conta como bem-sucedida a partir deste percentual (heurística)
  },
  notas: { again: 60, hard: 75, good: 90 }, // heurística: <60 Again, 60–74 Hard, 75–89 Good, ≥90 Easy
  plano: {
    tetoRevisao: 0.5, // heurística
    tetoRevisaoComAtraso: 0.8, // heurística: quando as revisões passam do teto
    minutosRevisao: 15,
    minutosTeoria: 50,
    minutosQuestoes: 20,
    blocoMinimo: 10,
    maxTemasNovosPorDia: 2,
  },
  poucosDados: 10,
  treino: {
    quantidadePadrao: 10,
    espacoParaRefazer: 3, // questão errada volta depois de tantas outras (heurística)
    minimoParaNotaDoTema: 3, // com menos questões do tema no treino, conta o acerto mas não gera nota FSRS do tema (heurística)
  },
});

function ehObjeto(v) {
  return v && typeof v === 'object' && !Array.isArray(v);
}

/** Mescla em profundidade; arrays e escalares do segundo substituem os do primeiro. */
export function mesclar(base, extra) {
  if (!ehObjeto(extra)) return structuredClone(base);
  const saida = {};
  for (const k of new Set([...Object.keys(base), ...Object.keys(extra)])) {
    const a = base[k], b = extra[k];
    if (b === undefined) saida[k] = ehObjeto(a) || Array.isArray(a) ? structuredClone(a) : a;
    else if (ehObjeto(a) && ehObjeto(b)) saida[k] = mesclar(a, b);
    else saida[k] = ehObjeto(b) || Array.isArray(b) ? structuredClone(b) : b;
  }
  return saida;
}

/** Configuração efetiva: padrões + o que está salvo. */
export function configEfetiva(salva) {
  return mesclar(PADRAO, salva || {});
}

/** Minutos planejados para um dia, respeitando o histórico de horas. */
export function minutosPlanejados(chaveDia, cfg, diaDaSemanaFn) {
  let minutos = cfg.minutosPorDia;
  const hist = [...(cfg.historicoHoras || [])].sort((a, b) => (a.desde < b.desde ? -1 : 1));
  if (hist.length) {
    // Antes do primeiro registro vale o primeiro; depois, o último registro com desde ≤ dia.
    minutos = hist[0].minutosPorDia;
    for (const h of hist) if (h.desde <= chaveDia) minutos = h.minutosPorDia;
  }
  return Math.max(0, Number(minutos[diaDaSemanaFn(chaveDia)]) || 0);
}
