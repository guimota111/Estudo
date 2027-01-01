// Estados do tema e regras de transição (seções 3.3 e 4).
import { diaSP, somarDias, paraData } from './tempo.js';
import { NOTA, notaDePercentual, revisarCartao } from './fsrs.js';
import { horizonte, tetoIntervalo } from './espacamento.js';

export const ESTADOS = ['nao_visto', 'em_estudo', 'estudado', 'em_revisao', 'consolidado'];
export const ROTULO_ESTADO = {
  nao_visto: 'Não visto',
  em_estudo: 'Em estudo',
  estudado: 'Estudado',
  em_revisao: 'Em revisão',
  consolidado: 'Consolidado',
};
export const ESTADOS_COM_REVISAO = ['estudado', 'em_revisao', 'consolidado'];

/** Faixas de autoavaliação da recordação, com o percentual representativo de cada uma. */
export const FAIXAS = [
  { id: 'again', rotulo: 'Menos de 60%', descricao: 'Lembrei pouco', pct: 40 },
  { id: 'hard', rotulo: '60 a 74%', descricao: 'Lembrei com esforço', pct: 67 },
  { id: 'good', rotulo: '75 a 89%', descricao: 'Lembrei bem', pct: 82 },
  { id: 'easy', rotulo: '90% ou mais', descricao: 'Lembrei quase tudo', pct: 95 },
];

/** Percentual de uma recuperação: questões (acertos/total) têm prioridade sobre a faixa. */
export function percentualDaRecuperacao({ acertos, total, faixa, pct }) {
  if (Number(total) > 0) return (Number(acertos) / Number(total)) * 100;
  if (faixa) return FAIXAS.find((f) => f.id === faixa)?.pct ?? null;
  return pct ?? null;
}

/** Dias distintos (fuso de São Paulo) com recuperação bem-sucedida. A recuperação logo após a teoria não conta. */
export function diasComSucesso(revisoes, cfg) {
  const dias = new Set();
  for (const r of revisoes || []) {
    if (r.modo === 'pos_teoria' || r.semNota) continue;
    if (r.pct != null && r.pct >= cfg.consolidacao.sucessoPct) dias.add(r.dia || diaSP(r.em));
  }
  return [...dias].sort();
}

/**
 * Acerto nas últimas N questões do tema. Usa as contagens registradas nas revisões
 * (e, a partir da Fase 2, as tentativas do banco de questões, mais recentes por último).
 */
export function acertoRecente(revisoes, cfg, tentativas = []) {
  const n = cfg.consolidacao.ultimasQuestoes;
  const eventos = [];
  for (const r of revisoes || []) {
    if (Number(r.total) > 0) eventos.push({ em: r.em, acertos: Number(r.acertos), total: Number(r.total) });
  }
  for (const t of tentativas) eventos.push({ em: t.em, acertos: t.acertou ? 1 : 0, total: 1 });
  eventos.sort((a, b) => (a.em < b.em ? 1 : -1)); // mais recentes primeiro
  let acertos = 0, total = 0;
  for (const e of eventos) {
    if (total >= n) break;
    const usar = Math.min(e.total, n - total);
    acertos += e.acertos * (usar / e.total); // proporcional quando o registro passa de N
    total += usar;
  }
  return { acertos, total, suficiente: total >= n, pct: total > 0 ? acertos / total : null };
}

/** Regra 3.3: sucesso em 3 dias diferentes e acerto mínimo nas últimas questões. */
export function avaliarConsolidacao(tema, cfg, tentativas = []) {
  const dias = diasComSucesso(tema.revisoes, cfg);
  const acerto = acertoRecente(tema.revisoes, cfg, tentativas);
  const faltas = [];
  if (dias.length < cfg.consolidacao.diasDistintos) {
    faltas.push(`recuperação bem-sucedida em ${dias.length} de ${cfg.consolidacao.diasDistintos} dias diferentes`);
  }
  if (!acerto.suficiente) {
    faltas.push(`${Math.floor(acerto.total)} de ${cfg.consolidacao.ultimasQuestoes} questões registradas`);
  } else if (acerto.pct < cfg.consolidacao.acertoMinimo) {
    faltas.push(`acerto de ${Math.round(acerto.pct * 100)}% nas últimas ${cfg.consolidacao.ultimasQuestoes} questões (mínimo ${Math.round(cfg.consolidacao.acertoMinimo * 100)}%)`);
  }
  return { ok: faltas.length === 0, dias, acerto, faltas };
}

function comEstado(tema, para, agora, { manual = false, motivo = '' } = {}) {
  if (tema.estado === para && !manual) return tema;
  const em = paraData(agora).toISOString();
  return {
    ...tema,
    estado: para,
    estadoManual: manual,
    estadoEm: em,
    historico: [...(tema.historico || []), { em, de: tema.estado || 'nao_visto', para, manual, motivo }],
  };
}

/** Começar a estudar um tema: não visto → em estudo. */
export function iniciarEstudo(tema, agora) {
  if ((tema.estado || 'nao_visto') !== 'nao_visto') return tema;
  return comEstado(tema, 'em_estudo', agora, { motivo: 'sessão iniciada' });
}

function anexarRevisao(tema, registro, agora, cfg, opcoes) {
  const instante = paraData(agora);
  const dia = opcoes.hoje || diaSP(instante);
  const pct = percentualDaRecuperacao(registro);
  let nota = notaDePercentual(pct, cfg);
  // Logo após a leitura a lembrança é inflada: a nota não passa de Good (heurística).
  if (registro.modo === 'pos_teoria') nota = Math.min(nota, NOTA.GOOD);
  const agendamento = revisarCartao(tema.cartao || null, nota, instante, cfg, { hoje: dia, fuzz: opcoes.fuzz });
  const revisao = {
    em: instante.toISOString(),
    dia,
    modo: registro.modo || 'recordacao',
    pct: Math.round(pct * 10) / 10,
    acertos: Number(registro.total) > 0 ? Number(registro.acertos) : null,
    total: Number(registro.total) > 0 ? Number(registro.total) : null,
    faixa: registro.faixa || null,
    nota,
    sessaoId: registro.sessaoId || null,
  };
  return {
    tema: {
      ...tema,
      revisoes: [...(tema.revisoes || []), revisao],
      cartao: agendamento.cartao,
      venceEm: agendamento.venceEm,
      intervaloDias: agendamento.intervaloDias,
    },
    nota,
    agendamento,
  };
}

/**
 * Registra uma recuperação (recordar de memória ou responder questões) e aplica as transições:
 * qualquer estado → em revisão; em revisão → consolidado quando a regra 3.3 é cumprida;
 * consolidado → em revisão se o desempenho cair.
 */
export function registrarRevisao(tema, registro, agora, cfg, opcoes = {}) {
  const { tema: comRevisao, nota, agendamento } = anexarRevisao(tema, registro, agora, cfg, opcoes);
  const avaliacao = avaliarConsolidacao(comRevisao, cfg, opcoes.tentativas || []);
  const anterior = tema.estado || 'nao_visto';
  let novo = comRevisao;
  if (anterior === 'consolidado') {
    const caiu = nota === NOTA.AGAIN || (avaliacao.acerto.suficiente && avaliacao.acerto.pct < cfg.consolidacao.acertoMinimo);
    if (caiu) novo = comEstado(comRevisao, 'em_revisao', agora, { motivo: 'desempenho caiu' });
  } else if (avaliacao.ok) {
    novo = comEstado(comRevisao, 'consolidado', agora, { motivo: 'recuperação bem-sucedida em dias diferentes e acerto mínimo' });
  } else if (anterior !== 'em_revisao') {
    novo = comEstado(comRevisao, 'em_revisao', agora, { motivo: 'recuperação registrada' });
  }
  return { tema: novo, nota, agendamento, avaliacao };
}

/**
 * Fim de uma sessão de teoria. Com recuperação registrada e marcarEstudado, o tema vira "estudado"
 * e ganha a primeira revisão agendada. Sem recuperação, a revisão fica para o dia seguinte.
 */
export function concluirTeoria(tema, { recuperacao = null, marcarEstudado = false }, agora, cfg, opcoes = {}) {
  const instante = paraData(agora);
  const hoje = opcoes.hoje || diaSP(instante);
  let novo = iniciarEstudo(tema, instante);
  let nota = null;
  if (recuperacao) {
    const r = anexarRevisao(novo, { ...recuperacao, modo: 'pos_teoria' }, instante, cfg, { ...opcoes, hoje });
    novo = r.tema;
    nota = r.nota;
  }
  if (marcarEstudado && ['nao_visto', 'em_estudo'].includes(novo.estado)) {
    novo = comEstado(novo, 'estudado', instante, {
      motivo: recuperacao ? 'teoria concluída e recuperação feita' : 'teoria concluída (sem recuperação)',
    });
    if (!novo.venceEm) novo = { ...novo, venceEm: somarDias(hoje, 1), intervaloDias: 1 };
  }
  return { tema: novo, nota };
}

/**
 * Poucas questões de um tema em um treino: guarda a contagem (vale para o acerto nas últimas N questões),
 * mas não gera nota FSRS nem conta como dia de recuperação bem-sucedida.
 */
export function registrarContagem(tema, { acertos, total, sessaoId = null }, agora, cfg, opcoes = {}) {
  const instante = paraData(agora);
  const dia = opcoes.hoje || diaSP(instante);
  const revisao = {
    em: instante.toISOString(), dia, modo: 'questoes', semNota: true,
    pct: Math.round((acertos / total) * 1000) / 10, acertos, total, faixa: null, nota: null, sessaoId,
  };
  let novo = iniciarEstudo({ ...tema, revisoes: [...(tema.revisoes || []), revisao] }, instante);
  const avaliacao = avaliarConsolidacao(novo, cfg, opcoes.tentativas || []);
  if (novo.estado === 'consolidado') {
    if (avaliacao.acerto.suficiente && avaliacao.acerto.pct < cfg.consolidacao.acertoMinimo) {
      novo = comEstado(novo, 'em_revisao', instante, { motivo: 'desempenho caiu' });
    }
  } else if (avaliacao.ok && novo.estado === 'em_revisao') {
    novo = comEstado(novo, 'consolidado', instante, { motivo: 'recuperação bem-sucedida em dias diferentes e acerto mínimo' });
  }
  return { tema: novo, avaliacao };
}

/** Mudança manual de estado: sempre registrada como manual. */
export function mudarEstadoManual(tema, estado, agora, cfg, opcoes = {}) {
  if (!ESTADOS.includes(estado)) throw new Error(`Estado desconhecido: ${estado}`);
  const instante = paraData(agora);
  const hoje = opcoes.hoje || diaSP(instante);
  let novo = comEstado(tema, estado, instante, { manual: true, motivo: 'alterado manualmente' });
  if (ESTADOS_COM_REVISAO.includes(estado)) {
    if (!novo.venceEm) {
      // Sem histórico: estudado/em revisão entram na fila amanhã; consolidado, no teto atual.
      const h = horizonte(hoje, cfg);
      const dias = estado === 'consolidado' && !(h.temData && h.dias <= 0)
        ? Math.min(tetoIntervalo(h.dias, cfg), h.temData ? h.dias : Infinity)
        : 1;
      novo = { ...novo, venceEm: somarDias(hoje, dias), intervaloDias: dias };
    }
  } else {
    novo = { ...novo, venceEm: null, intervaloDias: null };
  }
  return novo;
}
