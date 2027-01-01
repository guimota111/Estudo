// Motor de recomendação (seção 5). Funções puras: recebem o estado e devolvem o plano.
// A IA não participa destas decisões.
import { diaDaSemana, somarDias, diffDias } from './tempo.js';
import { minutosPlanejados } from './config.js';
import { horizonte, tetoIntervalo } from './espacamento.js';
import { ESTADOS_COM_REVISAO } from './estados.js';
import { ordemGlobal } from './edital.js';
import { ativos, folhasAtivas, pesosDasDisciplinas, dominioTema, coberturaPorDisciplina, prioridadeTema } from './prioridade.js';

export function minutosDisponiveis(dia, cfg) {
  return minutosPlanejados(dia, cfg, diaDaSemana);
}

function plural(n, um, varios) {
  return `${n} ${n === 1 ? um : varios}`;
}

function preparar({ temas, disciplinas, cfg, hoje }) {
  const folhas = folhasAtivas(temas);
  const discPorId = new Map(ativos(disciplinas).map((d) => [d.id, d]));
  const temaPorId = new Map((temas || []).map((t) => [t.id, t]));
  return {
    folhas: folhas.filter((t) => discPorId.has(t.disciplinaId)),
    discPorId,
    temaPorId,
    pesos: pesosDasDisciplinas(disciplinas, cfg),
    cobertura: coberturaPorDisciplina(temas),
    horizonte: horizonte(hoje, cfg),
    ordem: ordemGlobal(temas, disciplinas),
  };
}

function ultimaRecuperacao(tema) {
  const r = tema.revisoes || [];
  return r.length ? r[r.length - 1] : null;
}

/** Revisões pendentes em um dia: vencidas e, na reta final, todo tema estudado sem recuperação na janela. */
export function revisoesPendentes(ctx, dia, cfg) {
  const lista = [];
  const diasProva = ctx.horizonte.temData ? ctx.horizonte.dias - diffDias(ctx.hoje, dia) : null;
  const retaFinal = diasProva != null && diasProva >= 0 && diasProva <= cfg.retaFinalDias;
  const inicioJanela = retaFinal ? somarDias(cfg.dataProva, -cfg.retaFinalDias) : null;
  for (const t of ctx.folhas) {
    if (!ESTADOS_COM_REVISAO.includes(t.estado)) continue;
    const dominio = dominioTema(t, ctx.discPorId.get(t.disciplinaId));
    const vencida = t.venceEm && t.venceEm <= dia;
    const ultima = ultimaRecuperacao(t);
    const semRecuperacaoNaJanela = retaFinal && (!ultima || ultima.dia < inicioJanela);
    if (!vencida && !semRecuperacaoNaJanela) continue;
    const atraso = vencida ? diffDias(t.venceEm, dia) : 0;
    let motivo;
    if (vencida) {
      motivo = atraso > 0 ? `revisão vencida há ${plural(atraso, 'dia', 'dias')}` : 'revisão vence hoje';
    } else {
      motivo = `reta final: sem recuperação nos últimos ${cfg.retaFinalDias} dias`;
    }
    if (ultima && ultima.pct != null) motivo += ` · último resultado ${Math.round(ultima.pct)}%`;
    lista.push({ tema: t, atraso, dominio: dominio.valor, motivo, retaFinal: !vencida });
  }
  // Mais fracos primeiro; depois, os mais atrasados.
  lista.sort((a, b) => a.dominio - b.dominio || b.atraso - a.atraso || (ctx.ordem.get(a.tema.id) ?? 0) - (ctx.ordem.get(b.tema.id) ?? 0));
  return { lista, retaFinal };
}

function candidatosNovos(ctx) {
  const lista = [];
  for (const t of ctx.folhas) {
    const estado = t.estado || 'nao_visto';
    if (estado !== 'nao_visto' && estado !== 'em_estudo') continue;
    const disc = ctx.discPorId.get(t.disciplinaId);
    const peso = ctx.pesos.get(disc.id)?.peso ?? 0;
    const cob = ctx.cobertura.get(disc.id)?.cobertura ?? 0;
    const p = prioridadeTema(t, disc, peso, cob);
    lista.push({ tema: t, disc, prioridade: p.valor, peso, cobertura: cob, emAndamento: estado === 'em_estudo' });
  }
  lista.sort((a, b) =>
    Number(b.emAndamento) - Number(a.emAndamento)
    || b.prioridade - a.prioridade
    || (a.disc.ordem ?? 0) - (b.disc.ordem ?? 0)
    || (ctx.ordem.get(a.tema.id) ?? 0) - (ctx.ordem.get(b.tema.id) ?? 0));
  return lista;
}

function numero(n) {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ',');
}

/**
 * Plano de um dia. Nunca passa do tempo disponível.
 * Ordem: itens fixados por você, revisões vencidas (até o teto), erros recentes,
 * tema novo por prioridade e, com o tempo restante, recuperação intercalada.
 */
export function montarPlanoDoDia({ hoje, dia = hoje, temas, disciplinas, cfg, minutosFeitos = 0, agenda = [], erros = [], confusoes = [] }) {
  const ctx = { ...preparar({ temas, disciplinas, cfg, hoje }), hoje };
  const disponivel = minutosDisponiveis(dia, cfg);
  const orcamento = Math.max(0, Math.floor(disponivel - minutosFeitos));
  const p = cfg.plano;
  const itens = [];
  const avisos = [];
  let resta = orcamento;

  const usados = new Set();
  const incluir = (item) => {
    if (item.minutos < 1 || item.minutos > resta) return false;
    itens.push(item);
    resta -= item.minutos;
    for (const id of item.temaIds) usados.add(`${item.tipo}:${id}`);
    return true;
  };

  // 0. Itens que você fixou neste dia. Os fixados em outro dia futuro não entram aqui.
  const fixadosFora = new Set();
  for (const a of agenda) {
    if (a.data === dia) continue;
    if (a.data > dia) for (const id of a.temaIds || []) fixadosFora.add(`${a.tipo}:${id}`);
  }
  for (const a of agenda.filter((x) => x.data === dia)) {
    const temaIds = (a.temaIds || []).filter((id) => ctx.temaPorId.has(id));
    if (!temaIds.length) continue;
    const minutos = Math.min(a.minutos || p.minutosRevisao, resta);
    if (minutos < Math.min(p.blocoMinimo, a.minutos || p.blocoMinimo)) {
      avisos.push('Um item fixado não coube no tempo de hoje.');
      continue;
    }
    incluir({
      chave: `fixo:${a.id}`, tipo: a.tipo, temaIds,
      disciplinaId: ctx.temaPorId.get(temaIds[0]).disciplinaId,
      minutos, motivo: 'fixado por você neste dia', fixado: true, agendaId: a.id,
    });
  }

  // 1. Revisões vencidas, até o teto do tempo.
  const { lista: pendentes, retaFinal } = revisoesPendentes(ctx, dia, cfg);
  const filaRevisao = pendentes.filter((r) => !usados.has(`revisao:${r.tema.id}`) && !fixadosFora.has(`revisao:${r.tema.id}`));
  const naFila = new Set(pendentes.map((r) => r.tema.id));
  const cargaRevisao = filaRevisao.length * p.minutosRevisao;
  const tetoNormal = Math.floor(orcamento * p.tetoRevisao);
  const acimaDoTeto = cargaRevisao > tetoNormal;
  const teto = retaFinal ? orcamento : Math.floor(orcamento * (acimaDoTeto ? p.tetoRevisaoComAtraso : p.tetoRevisao));
  let gastoRevisao = 0;
  let adiadas = 0;
  for (const r of filaRevisao) {
    if (gastoRevisao + p.minutosRevisao > teto || p.minutosRevisao > resta) { adiadas += 1; continue; }
    incluir({
      chave: `revisao:${r.tema.id}`, tipo: 'revisao', temaIds: [r.tema.id], disciplinaId: r.tema.disciplinaId,
      minutos: p.minutosRevisao, motivo: r.motivo, atraso: r.atraso,
    });
    gastoRevisao += p.minutosRevisao;
  }
  if (adiadas > 0) {
    avisos.push(`${plural(adiadas, 'revisão ficou', 'revisões ficaram')} para os próximos dias: a fila passa do tempo de hoje. Temas novos foram reduzidos.`);
  }

  // 2. Erros recentes (Fase 2): primeiro os cometidos com certeza.
  const filaErros = [...erros].sort((a, b) => Number(b.confianca === 'certeza') - Number(a.confianca === 'certeza'));
  if (filaErros.length && resta >= p.blocoMinimo) {
    const minutos = Math.min(resta, p.minutosQuestoes, Math.max(p.blocoMinimo, filaErros.length * 2));
    const comCerteza = filaErros.filter((e) => e.confianca === 'certeza').length;
    incluir({
      chave: 'erros', tipo: 'erros', temaIds: [...new Set(filaErros.flatMap((e) => e.temaIds || []))].slice(0, 6),
      disciplinaId: null, minutos,
      motivo: `${plural(filaErros.length, 'erro recente', 'erros recentes')}${comCerteza ? `, ${comCerteza} com certeza` : ''}`,
    });
  }

  // 3. Tema novo, pela prioridade. Com a fila de revisão acima do teto, no máximo um, no tempo que sobrar.
  const maxNovos = acimaDoTeto ? Math.min(1, p.maxTemasNovosPorDia) : p.maxTemasNovosPorDia;
  let novos = 0;
  for (const c of candidatosNovos(ctx)) {
    if (novos >= maxNovos) break;
    if (usados.has(`teoria:${c.tema.id}`) || fixadosFora.has(`teoria:${c.tema.id}`)) continue;
    const minutos = Math.min(p.minutosTeoria, resta);
    if (minutos < Math.max(p.blocoMinimo, Math.min(20, p.minutosTeoria))) break;
    const motivo = c.emAndamento
      ? 'tema em andamento'
      : `tema novo: ${c.disc.nome} tem peso ${numero(c.peso)} e cobertura de ${Math.round(c.cobertura * 100)}%`;
    incluir({ chave: `teoria:${c.tema.id}`, tipo: 'teoria', temaIds: [c.tema.id], disciplinaId: c.disc.id, minutos, motivo });
    novos += 1;
  }

  // 4. Tempo restante: recuperação intercalada de temas parecidos da mesma disciplina (nunca ao acaso).
  if (resta >= p.blocoMinimo) {
    const porDisc = new Map();
    for (const t of ctx.folhas) {
      if (!ESTADOS_COM_REVISAO.includes(t.estado)) continue;
      // Temas com revisão pendente seguem pela fila de revisões, não por aqui.
      if (usados.has(`revisao:${t.id}`) || naFila.has(t.id)) continue;
      const grupo = porDisc.get(t.disciplinaId) || [];
      grupo.push(t);
      porDisc.set(t.disciplinaId, grupo);
    }
    let melhor = null;
    // Pares que você marcou como "confundo" têm preferência, se os dois temas já foram estudados.
    const disponiveis = new Map([...porDisc.values()].flat().map((t) => [t.id, t]));
    for (const par of confusoes) {
      const a = disponiveis.get(par.a), b = disponiveis.get(par.b);
      if (!a || !b || a.disciplinaId !== b.disciplinaId) continue;
      const peso = ctx.pesos.get(a.disciplinaId)?.peso ?? 0;
      const valor = peso * 2; // acima de qualquer conjunto comum da mesma disciplina
      if (!melhor || valor > melhor.valor) melhor = { discId: a.disciplinaId, conjunto: [a, b], valor, par: true };
    }
    if (!melhor) for (const [discId, grupo] of porDisc) {
      if (grupo.length < 2) continue;
      // Preferir irmãos (mesmo tema-pai): são os mais confundíveis.
      const porPai = new Map();
      for (const t of grupo) {
        const k = t.paiId || `raiz:${discId}`;
        porPai.set(k, [...(porPai.get(k) || []), t]);
      }
      let conjunto = [...porPai.values()].sort((a, b) => b.length - a.length)[0];
      if (conjunto.length < 2) conjunto = grupo;
      conjunto = [...conjunto]
        .sort((a, b) => dominioTema(a, ctx.discPorId.get(discId)).valor - dominioTema(b, ctx.discPorId.get(discId)).valor)
        .slice(0, 3);
      const peso = ctx.pesos.get(discId)?.peso ?? 0;
      const media = conjunto.reduce((s, t) => s + dominioTema(t, ctx.discPorId.get(discId)).valor, 0) / conjunto.length;
      const valor = peso * (1 - media);
      if (!melhor || valor > melhor.valor) melhor = { discId, conjunto, valor };
    }
    if (melhor) {
      incluir({
        chave: `intercalada:${melhor.discId}`, tipo: 'questoes', temaIds: melhor.conjunto.map((t) => t.id),
        disciplinaId: melhor.discId, minutos: Math.min(resta, p.minutosQuestoes * 2), intercalada: true,
        motivo: melhor.par ? 'par que você marcou como "confundo": compare os dois' : `recuperação intercalada de temas parecidos de ${ctx.discPorId.get(melhor.discId).nome}`,
      });
    }
  }

  const usado = itens.reduce((s, i) => s + i.minutos, 0);
  return {
    dia, disponivel, minutosFeitos, orcamento, usado, livre: orcamento - usado,
    itens, avisos, adiadas, retaFinal,
    pendentes: pendentes.length,
    horizonte: ctx.horizonte,
  };
}

/**
 * Plano de vários dias a partir de hoje (simulação). Supõe que cada item planejado é feito
 * no dia e estima a próxima revisão; serve para o Cronograma e para replanejar após faltas.
 * É uma estimativa, não uma previsão exata.
 */
export function planejarPeriodo({ hoje, dias = 7, temas, disciplinas, cfg, minutosFeitosHoje = 0, agenda = [], erros = [], confusoes = [] }) {
  let simulados = (temas || []).map((t) => ({ ...t }));
  const saida = [];
  for (let i = 0; i < dias; i++) {
    const dia = somarDias(hoje, i);
    const plano = montarPlanoDoDia({
      hoje, dia, temas: simulados, disciplinas, cfg,
      minutosFeitos: i === 0 ? minutosFeitosHoje : 0,
      agenda, erros: i === 0 ? erros : [], confusoes,
    });
    saida.push(plano);
    const h = horizonte(dia, cfg);
    const teto = h.temData && h.dias <= 0 ? 1 : tetoIntervalo(h.dias, cfg);
    const feitos = new Map();
    for (const item of plano.itens) for (const id of item.temaIds) feitos.set(id, item.tipo);
    simulados = simulados.map((t) => {
      const tipo = feitos.get(t.id);
      if (!tipo) return t;
      if (tipo === 'teoria') {
        return { ...t, estado: 'estudado', venceEm: somarDias(dia, 2), intervaloDias: 2 };
      }
      const proximo = Math.max(1, Math.min(teto, Math.round((t.intervaloDias || 1) * 2)));
      return { ...t, venceEm: somarDias(dia, proximo), intervaloDias: proximo, revisoes: [...(t.revisoes || []), { dia, pct: null, simulada: true }] };
    });
  }
  const ultimo = saida[saida.length - 1];
  return { dias: saida, pendentesAoFim: ultimo ? ultimo.adiadas : 0 };
}

/** Itens fixados em dias passados vão para o primeiro dia, a partir de hoje, em que cabem. */
export function redistribuirFixados({ agenda, hoje, cfg, horizonteDias = 30 }) {
  const ocupacao = new Map();
  for (const a of agenda) if (a.data >= hoje) ocupacao.set(a.data, (ocupacao.get(a.data) || 0) + (a.minutos || 0));
  const mudancas = [];
  const atrasados = agenda.filter((a) => a.data < hoje).sort((a, b) => (a.data < b.data ? -1 : 1));
  for (const a of atrasados) {
    for (let i = 0; i < horizonteDias; i++) {
      const dia = somarDias(hoje, i);
      const livre = minutosDisponiveis(dia, cfg) - (ocupacao.get(dia) || 0);
      if ((a.minutos || 0) <= livre) {
        ocupacao.set(dia, (ocupacao.get(dia) || 0) + (a.minutos || 0));
        mudancas.push({ id: a.id, de: a.data, para: dia });
        break;
      }
    }
  }
  return mudancas;
}

/** Carga de revisões prevista por dia (as vencidas contam em hoje). Não simula reagendamentos. */
export function cargaDeRevisoes({ temas, hoje, dias = 30, cfg }) {
  const saida = Array.from({ length: dias }, (_, i) => ({ dia: somarDias(hoje, i), revisoes: 0, minutos: 0 }));
  const fim = somarDias(hoje, dias - 1);
  for (const t of folhasAtivas(temas)) {
    if (!ESTADOS_COM_REVISAO.includes(t.estado) || !t.venceEm || t.venceEm > fim) continue;
    const indice = Math.max(0, diffDias(hoje, t.venceEm));
    saida[indice].revisoes += 1;
    saida[indice].minutos += cfg.plano.minutosRevisao;
  }
  return saida;
}
