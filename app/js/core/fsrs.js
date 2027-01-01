// FSRS por tema (e, na Fase 2, por questão), usando ts-fsrs.
import { fsrs, generatorParameters, createEmptyCard } from '../vendor/ts-fsrs.js';
import { limitarIntervalo, horizonte, tetoIntervalo } from './espacamento.js';
import { diaSP, somarDias, inicioDoDia, paraData } from './tempo.js';

export const NOTA = Object.freeze({ AGAIN: 1, HARD: 2, GOOD: 3, EASY: 4 });
export const NOME_NOTA = { 1: 'Again', 2: 'Hard', 3: 'Good', 4: 'Easy' };

/** Conversão de desempenho no tema para nota FSRS (heurística da seção 5). */
export function notaDePercentual(pct, cfg) {
  const { again, hard, good } = cfg.notas;
  if (pct < again) return NOTA.AGAIN;
  if (pct < hard) return NOTA.HARD;
  if (pct < good) return NOTA.GOOD;
  return NOTA.EASY;
}

/** Conversão por questão: errada = Again; acerto com chute ou dúvida = Hard; com certeza = Good. */
export function notaDeQuestao({ acertou, confianca }) {
  if (!acertou) return NOTA.AGAIN;
  return confianca === 'certeza' ? NOTA.GOOD : NOTA.HARD;
}

function agendador(cfg, teto, fuzz) {
  return fsrs(generatorParameters({
    request_retention: cfg.fsrs.retencao,
    enable_fuzz: fuzz ?? cfg.fsrs.fuzz,
    enable_short_term: false, // intervalos sempre em dias
    maximum_interval: Math.max(1, teto),
  }));
}

function serializar(c) {
  return {
    due: paraData(c.due).toISOString(),
    stability: c.stability,
    difficulty: c.difficulty,
    elapsed_days: c.elapsed_days,
    scheduled_days: c.scheduled_days,
    learning_steps: c.learning_steps ?? 0,
    reps: c.reps,
    lapses: c.lapses,
    state: c.state,
    last_review: c.last_review ? paraData(c.last_review).toISOString() : null,
  };
}

function desserializar(c) {
  return {
    ...c,
    due: new Date(c.due),
    last_review: c.last_review ? new Date(c.last_review) : undefined,
  };
}

/**
 * Aplica uma revisão a um cartão (ou cria um novo) e devolve o cartão serializado
 * e o dia de vencimento já limitado pelo teto e pela data da prova.
 */
export function revisarCartao(cartao, nota, agora, cfg, opcoes = {}) {
  const instante = paraData(agora);
  const hoje = opcoes.hoje || diaSP(instante);
  const h = horizonte(hoje, cfg);
  const teto = h.temData && h.dias <= 0 ? 1 : tetoIntervalo(h.dias, cfg);
  const f = agendador(cfg, teto, opcoes.fuzz);
  const atual = cartao ? desserializar(cartao) : createEmptyCard(instante);
  const { card } = f.next(atual, instante, nota);
  const limite = limitarIntervalo(card.scheduled_days, hoje, cfg);
  const novo = serializar(card);
  let venceEm = null;
  if (limite.dias != null) {
    venceEm = somarDias(hoje, limite.dias);
    novo.due = inicioDoDia(venceEm).toISOString();
    novo.scheduled_days = limite.dias;
  }
  return {
    cartao: novo,
    venceEm,
    intervaloDias: limite.dias,
    teto: limite.teto,
    limitado: limite.limitado,
    horizonteProvisorio: !h.temData,
  };
}

/** Probabilidade estimada de lembrar agora (0–1), ou null sem cartão revisado. */
export function retencaoEstimada(cartao, agora, cfg) {
  if (!cartao || !cartao.last_review) return null;
  const f = agendador(cfg, 36500, false);
  const r = f.get_retrievability(desserializar(cartao), paraData(agora), false);
  return Number.isFinite(r) ? r : null;
}
