// Espaçamento conforme a distância até a prova (regra 3.2).
import { diffDias } from './tempo.js';

/** Dias até a prova. Sem data, usa o horizonte móvel (provisório). */
export function horizonte(hoje, cfg) {
  if (cfg.dataProva) {
    return { dias: diffDias(hoje, cfg.dataProva), temData: true };
  }
  return { dias: cfg.horizonteSemData, temData: false };
}

/** Fração do prazo usada como teto: 20% até 30 dias, 10% a partir de 365, linear no meio. */
export function fracaoTeto(dias, cfg) {
  const { diasCurto, fracaoCurto, diasLongo, fracaoLongo } = cfg.teto;
  if (dias <= diasCurto) return fracaoCurto;
  if (dias >= diasLongo) return fracaoLongo;
  const t = (dias - diasCurto) / (diasLongo - diasCurto);
  return fracaoCurto + t * (fracaoLongo - fracaoCurto);
}

/** Maior intervalo permitido (dias inteiros, mínimo 1) para um prazo em dias. */
export function tetoIntervalo(dias, cfg) {
  return Math.max(1, Math.floor(dias * fracaoTeto(dias, cfg) + 1e-9));
}

/**
 * Ajusta um intervalo proposto pelo FSRS: mínimo 1 dia, máximo o teto, nunca depois da prova.
 * Devolve dias = null quando a prova já chegou ou passou (não há mais o que agendar).
 */
export function limitarIntervalo(intervaloDias, hoje, cfg) {
  const h = horizonte(hoje, cfg);
  if (h.temData && h.dias <= 0) {
    return { dias: null, teto: 0, limitado: true, provaPassou: true, temData: true };
  }
  const teto = tetoIntervalo(h.dias, cfg);
  const proposto = Math.max(1, Math.round(Number(intervaloDias) || 1));
  let dias = Math.min(proposto, teto);
  if (h.temData) dias = Math.min(dias, h.dias);
  return { dias, teto, limitado: dias < proposto, provaPassou: false, temData: h.temData };
}
