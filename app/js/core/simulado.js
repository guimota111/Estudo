// Simulado: montagem proporcional aos pesos, folha de respostas sem feedback e nota líquida (seção 2).
import { paraData, diaSP, MS_MIN } from './tempo.js';
import { treinavel, corrigir } from './questoes.js';
import { notaLiquida } from './pontuacao.js';
import { pesosDasDisciplinas } from './prioridade.js';

function aleatorio(semente) {
  let s = semente >>> 0 || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

/**
 * Simulado de um caderno (prova importada): todas as questões com gabarito, na ordem da prova.
 * As anuladas do caderno entram na conta do valor de cada item, como na prova real.
 */
export function simuladoDeCaderno(questoes, cadernoId) {
  const doCaderno = questoes.filter((q) => q.cadernoId === cadernoId);
  const ids = doCaderno.filter(treinavel).sort((a, b) => (a.numero ?? 1e9) - (b.numero ?? 1e9)).map((q) => q.id);
  return { ids, anuladas: doCaderno.filter((q) => q.situacao === 'anulada').length, faltas: [] };
}

/**
 * Simulado montado: o número de questões de cada disciplina segue o peso dela (maiores restos).
 * Dentro da disciplina entram primeiro as nunca respondidas e depois as vistas há mais tempo.
 * Se faltar questão em uma disciplina, o simulado sai menor e a falta é informada (não completa com outra).
 */
export function montarSimulado({ questoes, disciplinas, temaPorId, cfg, tamanho, origem = '', semente = 1 }) {
  const vivas = disciplinas.filter((d) => !d.arquivado).sort((a, b) => (a.grupo === b.grupo ? (a.ordem ?? 0) - (b.ordem ?? 0) : (a.grupo === 'gerais' ? -1 : 1)));
  const pesos = pesosDasDisciplinas(vivas, cfg);
  const total = [...pesos.values()].reduce((s, p) => s + p.peso, 0);
  if (!total) return { ids: [], anuladas: 0, faltas: [] };
  const cotas = vivas.map((d) => { const exato = (tamanho * pesos.get(d.id).peso) / total; return { d, n: Math.floor(exato), resto: exato - Math.floor(exato) }; });
  let sobra = tamanho - cotas.reduce((s, c) => s + c.n, 0);
  for (const c of [...cotas].sort((a, b) => b.resto - a.resto)) { if (sobra <= 0) break; c.n += 1; sobra -= 1; }
  const rnd = aleatorio(semente);
  const usadas = new Set();
  const ids = [], faltas = [];
  for (const { d, n } of cotas) {
    const pool = questoes.filter((q) => treinavel(q) && (!origem || q.origem === origem) && !usadas.has(q.id)
      && temaPorId.get((q.temas || []).find((t) => temaPorId.has(t)))?.disciplinaId === d.id)
      .map((q) => ({ q, ordem: [q.resumo?.tentativas ? 1 : 0, q.resumo?.ultima?.em || '', rnd()] }))
      .sort((a, b) => a.ordem[0] - b.ordem[0] || (a.ordem[1] < b.ordem[1] ? -1 : a.ordem[1] > b.ordem[1] ? 1 : a.ordem[2] - b.ordem[2]));
    const escolhidas = pool.slice(0, n).map((x) => x.q);
    for (const q of escolhidas) { usadas.add(q.id); ids.push(q.id); }
    if (escolhidas.length < n) faltas.push({ disciplinaId: d.id, pedidas: n, faltam: n - escolhidas.length });
  }
  return { ids, anuladas: 0, faltas };
}

export function novoSimulado({ id, ids, anuladas = 0, duracaoMin, descricao = '', cadernoId = null }, agora) {
  return { id, inicio: paraData(agora).toISOString(), duracaoMin, fila: ids, respostas: {}, marcadas: {}, anuladas, descricao, cadernoId, posicao: 0 };
}

export function tempoRestanteMin(sim, agora) {
  return sim.duracaoMin - (paraData(agora).getTime() - paraData(sim.inicio).getTime()) / MS_MIN;
}

/** Marca (ou limpa, com null) a resposta de uma questão. Depois do tempo, nada muda. */
export function responderSimulado(sim, qid, resposta, agora) {
  if (tempoRestanteMin(sim, agora) <= 0) return sim;
  const respostas = { ...sim.respostas };
  if (resposta == null || resposta === '') delete respostas[qid]; else respostas[qid] = resposta;
  return { ...sim, respostas };
}

/**
 * Corrige o simulado. Valor do item = pontos da prova ÷ (itens − anulados); acerto soma,
 * erro subtrai (× desconto), branco vale zero. A nota sai na escala da prova mesmo em simulado curto.
 */
export function corrigirSimulado(sim, questaoPorId, cfg, { temaPorId = new Map(), discPorId = new Map() } = {}) {
  const itens = [];
  const porDisciplina = new Map(), porTema = new Map();
  const porGrupo = { gerais: { acertos: 0, erros: 0, brancos: 0 }, especificos: { acertos: 0, erros: 0, brancos: 0 } };
  const somar = (a, r) => { if (r.branco) a.brancos += 1; else if (r.acertou) a.acertos += 1; else a.erros += 1; };
  for (const qid of sim.fila) {
    const q = questaoPorId.get(qid);
    if (!q) continue;
    const resposta = sim.respostas[qid] ?? null;
    const r = { qid, resposta, ...corrigir(q, resposta) };
    itens.push(r);
    const temas = (q.temas || []).filter((t) => temaPorId.has(t));
    const disc = discPorId.get(temaPorId.get(temas[0])?.disciplinaId);
    if (disc) {
      const a = porDisciplina.get(disc.id) || { acertos: 0, erros: 0, brancos: 0 };
      somar(a, r);
      porDisciplina.set(disc.id, a);
      if (porGrupo[disc.grupo]) somar(porGrupo[disc.grupo], r);
    }
    for (const t of temas) {
      const a = porTema.get(t) || { acertos: 0, total: 0 };
      a.total += 1;
      if (r.acertou) a.acertos += 1;
      porTema.set(t, a);
    }
  }
  const conta = { acertos: 0, erros: 0, brancos: 0 };
  for (const r of itens) somar(conta, r);
  const prova = { ...cfg.prova, itens: itens.length + sim.anuladas };
  const liquida = notaLiquida({ ...conta, anuladas: sim.anuladas }, prova);
  const pontos = (a) => (a.acertos - a.erros * cfg.prova.descontoErro) * liquida.valorItem;
  return {
    ...conta, total: itens.length, anuladas: sim.anuladas,
    nota: liquida.nota, valorItem: liquida.valorItem, eliminado: liquida.eliminado, minimo: cfg.prova.minimoObjetiva, pontosTotal: cfg.prova.pontosTotal,
    porGrupo: Object.fromEntries(Object.entries(porGrupo).map(([g, a]) => [g, { ...a, pontos: pontos(a) }])),
    porDisciplina: new Map([...porDisciplina].map(([id, a]) => [id, { ...a, pontos: pontos(a) }])),
    porTema, itens,
  };
}

/** Tentativas do simulado para as estatísticas de acerto (sem confiança; nunca são repetição). */
export function tentativasDoSimulado(sim, resultado, questaoPorId, agora) {
  const em = paraData(agora).toISOString();
  return resultado.itens.map((r, i) => {
    const q = questaoPorId.get(r.qid) || {};
    return {
      id: `${sim.id}-${i}`, em, dia: diaSP(em), treinoId: sim.id, simulado: true, qid: r.qid, cadernoId: q.cadernoId || null,
      temaIds: q.temas || [], origem: q.origem || 'manual', banca: q.banca || '', formato: q.formato || '',
      acertou: r.acertou, branco: r.branco, confianca: null, motivo: null, repeticao: false,
    };
  });
}

/** Documento do simulado concluído, para o histórico. */
export function registroDoSimulado(sim, resultado, agora) {
  const fim = paraData(agora);
  const minutos = Math.min(sim.duracaoMin, (fim.getTime() - paraData(sim.inicio).getTime()) / MS_MIN);
  return {
    id: sim.id, inicio: sim.inicio, fim: fim.toISOString(), dia: diaSP(sim.inicio), descricao: sim.descricao, cadernoId: sim.cadernoId,
    duracaoMin: sim.duracaoMin, minutos: Math.round(minutos * 10) / 10,
    total: resultado.total, acertos: resultado.acertos, erros: resultado.erros, brancos: resultado.brancos, anuladas: resultado.anuladas,
    nota: Math.round(resultado.nota * 100) / 100, valorItem: resultado.valorItem, eliminado: resultado.eliminado, minimo: resultado.minimo, pontosTotal: resultado.pontosTotal,
    porGrupo: resultado.porGrupo, porDisciplina: Object.fromEntries(resultado.porDisciplina),
    itens: resultado.itens.map((r) => ({ qid: r.qid, resposta: r.resposta, acertou: r.acertou, branco: r.branco })),
  };
}
