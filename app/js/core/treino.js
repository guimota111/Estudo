// Treino com questões: ordem das questões, reaprendizagem na sessão (regra 3.3) e resumo.
// O estado do treino fica em config/treino, como o cronômetro: sobrevive a fechar a página.
import { paraData, diaSP } from './tempo.js';
import { treinavel } from './questoes.js';
import { registrarRevisao, registrarContagem, ESTADOS_COM_REVISAO } from './estados.js';
import { notaLiquida, chanceMinimaParaResponder } from './pontuacao.js';

/**
 * Escolhe e ordena as questões.
 * Prioridade: cartões vencidos (erros com certeza primeiro), depois nunca respondidas, depois as vistas há mais tempo.
 * Ordem: uma disciplina por vez (nunca misturadas ao acaso). Dentro dela, tema em primeiro contato
 * vai em bloco; temas já estudados são intercalados entre si (regra 3.4).
 */
export function montarFila(questoes, { quantidade = 10, hoje, temaPorId = new Map(), discPorId = new Map(), soVencidas = false } = {}) {
  const grupo = (q) => {
    const vencida = q.cartao && q.venceEm && q.venceEm <= hoje;
    if (vencida) return 0;
    if (!q.resumo || !q.resumo.tentativas) return 1;
    return 2;
  };
  let pool = questoes.filter(treinavel);
  if (soVencidas) pool = pool.filter((q) => grupo(q) === 0);
  const erroComCerteza = (q) => { const u = q.resumo?.ultima; return u && !u.acertou && !u.branco && u.confianca === 'certeza'; };
  const chave = (q) => [grupo(q), erroComCerteza(q) ? 0 : 1, q.resumo?.ultima?.em || q.venceEm || '', String(q.numero ?? '').padStart(6, '0'), q.id];
  pool.sort((a, b) => { const x = chave(a), y = chave(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; return 0; });
  const escolhidas = pool.slice(0, quantidade);

  const temaDe = (q) => (q.temas || []).find((id) => temaPorId.has(id)) || null;
  const discDe = (q) => temaPorId.get(temaDe(q))?.disciplinaId || 'sem_disciplina';
  const porDisc = new Map();
  for (const q of escolhidas) porDisc.set(discDe(q), [...(porDisc.get(discDe(q)) || []), q]);
  const ordemDisc = [...porDisc.keys()].sort((a, b) => (discPorId.get(a)?.ordem ?? 999) - (discPorId.get(b)?.ordem ?? 999));
  const fila = [];
  for (const d of ordemDisc) {
    const porTema = new Map();
    for (const q of porDisc.get(d)) { const t = temaDe(q) || 'sem_tema'; porTema.set(t, [...(porTema.get(t) || []), q]); }
    const emBloco = [], intercalar = [];
    for (const [t, lista] of porTema) {
      const estado = temaPorId.get(t)?.estado || 'nao_visto';
      (ESTADOS_COM_REVISAO.includes(estado) ? intercalar : emBloco).push(lista);
    }
    for (const lista of emBloco) fila.push(...lista);
    for (let i = 0; intercalar.some((l) => i < l.length); i++) for (const l of intercalar) if (i < l.length) fila.push(l[i]);
  }
  return fila.map((q) => q.id);
}

export function novoTreino({ id, fila, modo = 'treino', descricao = '' }, agora) {
  return {
    id, modo, descricao,
    inicio: paraData(agora).toISOString(),
    fila: fila.slice(1),
    atual: fila[0] || null,
    total: fila.length,
    respostas: [],
    tentativas: {},
  };
}

/**
 * Registra a resposta da questão atual. Errada ou em branco: a questão volta depois de outras,
 * até 1 acerto, com no máximo cfg.reaprender.maxTentativas tentativas.
 */
export function responder(treino, { resposta, acertou, branco, confianca }, agora, cfg) {
  const qid = treino.atual;
  if (!qid) return treino;
  const n = (treino.tentativas[qid] || 0) + 1;
  const registro = {
    qid, em: paraData(agora).toISOString(), resposta: branco ? null : resposta, acertou, branco,
    confianca: branco ? null : confianca, motivo: null, tentativa: n, repeticao: n > 1,
  };
  let fila = treino.fila;
  const volta = !acertou && n < cfg.reaprender.maxTentativas;
  if (volta) {
    const pos = Math.min(fila.length, cfg.treino.espacoParaRefazer);
    fila = [...fila.slice(0, pos), qid, ...fila.slice(pos)];
  }
  return {
    ...treino, fila,
    respostas: [...treino.respostas, registro],
    tentativas: { ...treino.tentativas, [qid]: n },
    respondida: true, // aguardando "próxima"
    volta,
  };
}

/** Motivo do erro da última resposta. */
export function definirMotivo(treino, motivo) {
  if (!treino.respostas.length) return treino;
  const respostas = treino.respostas.slice();
  respostas[respostas.length - 1] = { ...respostas[respostas.length - 1], motivo };
  return { ...treino, respostas };
}

export function proxima(treino) {
  const [atual, ...fila] = treino.fila;
  return { ...treino, atual: atual || null, fila, respondida: false, volta: false };
}

export const terminou = (treino) => !treino.atual || (treino.respondida && treino.fila.length === 0);

/** Resumo do treino. Só a primeira tentativa de cada questão conta para acerto e nota. */
export function resumoDoTreino(treino, questaoPorId, cfg) {
  const primeiras = treino.respostas.filter((r) => !r.repeticao);
  const conta = (lista) => ({
    acertos: lista.filter((r) => r.acertou).length,
    erros: lista.filter((r) => !r.acertou && !r.branco).length,
    brancos: lista.filter((r) => r.branco).length,
    total: lista.length,
  });
  const geral = conta(primeiras);
  const porConfianca = {};
  for (const c of ['certeza', 'duvida', 'chute']) porConfianca[c] = conta(primeiras.filter((r) => r.confianca === c));
  const porTema = new Map();
  for (const r of primeiras) {
    for (const t of questaoPorId.get(r.qid)?.temas || []) {
      const a = porTema.get(t) || { acertos: 0, total: 0 };
      a.total += 1;
      if (r.acertou) a.acertos += 1;
      porTema.set(t, a);
    }
  }
  const recuperadas = new Set(treino.respostas.filter((r) => r.repeticao && r.acertou).map((r) => r.qid));
  const erradas = new Set(primeiras.filter((r) => !r.acertou).map((r) => r.qid));
  // Nota líquida do conjunto, na escala da prova (só para referência).
  const liquida = geral.total ? notaLiquida({ ...geral, anuladas: 0 }, { ...cfg.prova, itens: geral.total, pontosTotal: geral.total, minimoObjetiva: 0 }) : null;
  return {
    ...geral, porConfianca, porTema,
    erradas: erradas.size, recuperadas: [...erradas].filter((q) => recuperadas.has(q)).length,
    liquido: liquida ? liquida.nota : null,
    chanceMinima: chanceMinimaParaResponder(cfg.prova),
    fim: treino.respostas.length ? treino.respostas[treino.respostas.length - 1].em : treino.inicio,
  };
}

/**
 * Aplica o treino aos temas. Com questões suficientes do tema, vira uma revisão com nota FSRS;
 * com poucas, só a contagem. Devolve os temas que mudaram.
 */
export function aplicarTreinoAosTemas(resumo, temas, agora, cfg, opcoes = {}) {
  const instante = paraData(agora);
  const hoje = opcoes.hoje || diaSP(instante);
  const mudados = [];
  for (const [temaId, r] of resumo.porTema) {
    const tema = temas.find((t) => t.id === temaId);
    if (!tema || !r.total) continue;
    const novo = r.total >= cfg.treino.minimoParaNotaDoTema
      ? registrarRevisao(tema, { acertos: r.acertos, total: r.total, modo: 'questoes' }, instante, cfg, { hoje, fuzz: opcoes.fuzz }).tema
      : registrarContagem(tema, { acertos: r.acertos, total: r.total }, instante, cfg, { hoje }).tema;
    mudados.push(novo);
  }
  return mudados;
}

/** Registros de tentativa para a coleção de tentativas (um por resposta, inclusive as repetições). */
export function tentativasDoTreino(treino, questaoPorId, jaGravadas = 0) {
  return treino.respostas.slice(jaGravadas).map((r, i) => {
    const q = questaoPorId.get(r.qid) || {};
    return {
      id: `${treino.id}-${jaGravadas + i}`,
      em: r.em, dia: diaSP(r.em), treinoId: treino.id, qid: r.qid, cadernoId: q.cadernoId || null,
      temaIds: q.temas || [], origem: q.origem || 'manual', banca: q.banca || '', formato: q.formato || '',
      acertou: r.acertou, branco: r.branco, confianca: r.confianca, motivo: r.motivo, repeticao: r.repeticao,
    };
  });
}

/**
 * Tempo do treino como segmentos de sessão: do início até a última resposta, sem contar
 * intervalos longos entre respostas (página fechada no meio).
 */
export function segmentosDoTreino(treino, limiteMin = 10) {
  const instantes = [treino.inicio, ...treino.respostas.map((r) => r.em)].map((x) => paraData(x).getTime());
  const segmentos = [];
  let inicio = instantes[0], fim = instantes[0];
  for (const t of instantes.slice(1)) {
    if (t - fim > limiteMin * 60_000) {
      if (fim > inicio) segmentos.push({ inicio, fim });
      inicio = t - 60_000; // a resposta depois do intervalo conta um minuto
    }
    fim = t;
  }
  if (fim > inicio) segmentos.push({ inicio, fim });
  return segmentos.map((s) => ({ inicio: new Date(s.inicio).toISOString(), fim: new Date(s.fim).toISOString() }));
}
