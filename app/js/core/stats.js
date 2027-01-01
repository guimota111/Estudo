// Estatísticas de tempo. Dias e semanas seguem o fuso de São Paulo.
import { minutosPorDia, inicioDaSemana, mesDe, somarDias, diaDaSemana, diffDias } from './tempo.js';
import { minutosPlanejados } from './config.js';
import { folhasAtivas } from './prioridade.js';
import { contarEstados } from './edital.js';

export const TIPOS = ['teoria', 'questoes', 'revisao', 'discursiva', 'simulado'];
export const ROTULO_TIPO = {
  teoria: 'Teoria', questoes: 'Questões', revisao: 'Revisão', discursiva: 'Discursiva', simulado: 'Simulado', erros: 'Erros',
};
/** Tipos de sessão que são recuperação (regra 3.1). Teoria é leitura, salvo os minutos de recordação ao final. */
export const TIPOS_RECUPERACAO = ['questoes', 'revisao', 'discursiva', 'simulado'];

/** Minutos de uma sessão em cada dia de São Paulo (uma sessão pode cruzar a meia-noite). */
export function minutosDaSessaoPorDia(sessao) {
  return minutosPorDia(sessao.segmentos);
}

export function minutosDaSessao(sessao) {
  let total = 0;
  for (const m of minutosDaSessaoPorDia(sessao).values()) total += m;
  return total;
}

/** Map dia → minutos, somando todas as sessões. */
export function tempoPorDia(sessoes) {
  const mapa = new Map();
  for (const s of sessoes) {
    for (const [dia, min] of minutosDaSessaoPorDia(s)) mapa.set(dia, (mapa.get(dia) || 0) + min);
  }
  return mapa;
}

export function minutosNoDia(sessoes, dia) {
  return tempoPorDia(sessoes).get(dia) || 0;
}

/**
 * Agrupa minutos por dia, semana, mês, disciplina, tema ou tipo, dentro de [de, ate] (dias, inclusive).
 * Sessão com vários temas divide o tempo igualmente entre eles.
 */
export function agrupar(sessoes, por, { de = null, ate = null, temaPorId = new Map(), inicioSemana = 1 } = {}) {
  const mapa = new Map();
  const somar = (chave, min, n = 0) => {
    const atual = mapa.get(chave) || { chave, minutos: 0, sessoes: 0 };
    atual.minutos += min;
    atual.sessoes += n;
    mapa.set(chave, atual);
  };
  for (const s of sessoes) {
    let contou = false;
    for (const [dia, min] of minutosDaSessaoPorDia(s)) {
      if ((de && dia < de) || (ate && dia > ate)) continue;
      const n = contou ? 0 : 1;
      contou = true;
      if (por === 'dia') somar(dia, min, n);
      else if (por === 'semana') somar(inicioDaSemana(dia, inicioSemana), min, n);
      else if (por === 'mes') somar(mesDe(dia), min, n);
      else if (por === 'tipo') somar(s.tipo || 'teoria', min, n);
      else if (por === 'tema' || por === 'disciplina') {
        const ids = (s.temaIds || []).filter((id) => temaPorId.has(id));
        if (!ids.length) { somar('sem_tema', min, n); continue; }
        const chaves = por === 'tema' ? ids : ids.map((id) => temaPorId.get(id).disciplinaId);
        chaves.forEach((c, i) => somar(c, min / chaves.length, i === 0 ? n : 0));
      }
    }
  }
  return [...mapa.values()];
}

/** Série diária de planejado e realizado em [de, ate]. */
export function planejadoRealizado(sessoes, de, ate, cfg) {
  const feito = tempoPorDia(sessoes);
  const serie = [];
  for (let dia = de; dia <= ate; dia = somarDias(dia, 1)) {
    serie.push({ dia, planejado: minutosPlanejados(dia, cfg, diaDaSemana), realizado: feito.get(dia) || 0 });
  }
  return serie;
}

/** Proporção entre recuperação e leitura na semana que contém o dia (regra 3.1). */
export function proporcaoRecuperacao(sessoes, dia, cfg) {
  const de = inicioDaSemana(dia, cfg.inicioSemana);
  const ate = somarDias(de, 6);
  let recuperacao = 0, leitura = 0;
  for (const s of sessoes) {
    let naSemana = 0;
    for (const [d, min] of minutosDaSessaoPorDia(s)) if (d >= de && d <= ate) naSemana += min;
    if (!naSemana) continue;
    if (TIPOS_RECUPERACAO.includes(s.tipo)) recuperacao += naSemana;
    else {
      const rec = Math.min(naSemana, Number(s.minutosRecuperacao) || 0);
      recuperacao += rec;
      leitura += naSemana - rec;
    }
  }
  const total = recuperacao + leitura;
  return { de, ate, recuperacao, leitura, total, proporcao: total > 0 ? recuperacao / total : null };
}

/** Meta de recuperação: sobe de metaInicio para metaFim conforme a prova se aproxima (heurística). */
export function metaDeRecuperacao(diasAteProva, cfg) {
  const { metaInicio, metaFim, diasMetaInicio, diasMetaFim } = cfg.recuperacao;
  if (diasAteProva >= diasMetaInicio) return metaInicio;
  if (diasAteProva <= diasMetaFim) return metaFim;
  const t = (diasMetaInicio - diasAteProva) / (diasMetaInicio - diasMetaFim);
  return metaInicio + t * (metaFim - metaInicio);
}

/** Cobertura do edital: folhas por estado. */
export function coberturaDoEdital(temas) {
  return contarEstados(folhasAtivas(temas));
}

/** Linhas de CSV (RFC 4180) a partir de uma matriz. */
export function paraCSV(linhas) {
  const celula = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return linhas.map((l) => l.map(celula).join(',')).join('\r\n') + '\r\n';
}

export { diffDias };
