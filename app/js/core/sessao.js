// Sessões de estudo e cronômetro. O cronômetro vive no banco (config/cronometro): por isso
// sobrevive a fechar a página e aparece em outro aparelho. Nada aqui depende do relógio do sistema:
// "agora" é sempre passado como argumento.
import { paraData, diaSP, mesDe, instanteSP, duracaoMin, MS_MIN } from './tempo.js';
import { concluirTeoria, registrarRevisao, iniciarEstudo } from './estados.js';

export function novoId(prefixo = '') {
  const t = Date.now().toString(36);
  const r = Math.random().toString(36).slice(2, 8);
  return `${prefixo}${t}${r}`;
}

export function novoCronometro({ tipo = 'teoria', temaIds = [], material = '', notas = '' }, agora) {
  const inicio = paraData(agora).toISOString();
  return { estado: 'rodando', tipo, temaIds, material, notas, inicio, segmentos: [{ inicio, fim: null }], fimLeitura: null };
}

export function pausar(c, agora) {
  if (c.estado !== 'rodando') return c;
  const fim = paraData(agora).toISOString();
  return { ...c, estado: 'pausado', segmentos: c.segmentos.map((s) => (s.fim ? s : { ...s, fim })) };
}

export function retomar(c, agora) {
  if (c.estado !== 'pausado') return c;
  return { ...c, estado: 'rodando', segmentos: [...c.segmentos, { inicio: paraData(agora).toISOString(), fim: null }] };
}

/** Fim do estudo em si; a partir daqui conta o tempo de recuperação até salvar. */
export function encerrarLeitura(c, agora) {
  if (c.estado === 'finalizando') return c;
  const fechado = pausar(c, agora);
  return { ...fechado, estado: 'finalizando', fimLeitura: paraData(agora).toISOString() };
}

/** Volta ao cronômetro (desistiu de concluir): o tempo entre encerrar e voltar não conta. */
export function reabrir(c, agora) {
  if (c.estado !== 'finalizando') return c;
  return retomar({ ...c, estado: 'pausado', fimLeitura: null }, agora);
}

export function decorridoMin(c, agora) {
  return duracaoMin(c.segmentos, agora);
}

/**
 * Transforma o cronômetro em sessão. minutosRecuperacao (recordar de memória + questões ao final)
 * entra como um segmento extra depois do fim da leitura.
 */
export function sessaoDoCronometro(c, { agora, minutosRecuperacao = 0, id = novoId('s') }) {
  const fechado = c.estado === 'finalizando' ? c : encerrarLeitura(c, agora);
  const segmentos = fechado.segmentos.filter((s) => s.fim && s.fim > s.inicio).map((s) => ({ inicio: s.inicio, fim: s.fim }));
  const rec = Math.max(0, Math.round(minutosRecuperacao * 10) / 10);
  if (rec > 0) {
    const ini = paraData(fechado.fimLeitura);
    segmentos.push({ inicio: ini.toISOString(), fim: new Date(ini.getTime() + rec * MS_MIN).toISOString() });
  }
  return fecharSessao({
    id, tipo: fechado.tipo, temaIds: fechado.temaIds || [], material: fechado.material || '', notas: fechado.notas || '',
    segmentos, minutosRecuperacao: rec, origem: 'cronometro',
  }, agora);
}

/** Lançamento manual: dia e hora de início em São Paulo, mais a duração. */
export function sessaoManual({ dia, hora = '12:00', minutos, tipo = 'teoria', temaIds = [], material = '', notas = '', id = novoId('s') }, agora) {
  const inicio = instanteSP(dia, hora);
  const fim = new Date(inicio.getTime() + Math.max(1, Number(minutos)) * MS_MIN);
  return fecharSessao({
    id, tipo, temaIds, material, notas,
    segmentos: [{ inicio: inicio.toISOString(), fim: fim.toISOString() }],
    minutosRecuperacao: 0, origem: 'manual',
  }, agora);
}

export function fecharSessao(s, agora) {
  const segmentos = s.segmentos;
  const inicio = segmentos.length ? segmentos[0].inicio : paraData(agora).toISOString();
  const fim = segmentos.length ? segmentos[segmentos.length - 1].fim : inicio;
  return {
    recordacao: '', resultados: [],
    ...s,
    inicio, fim,
    minutos: Math.round(duracaoMin(segmentos) * 10) / 10,
    mes: mesDe(diaSP(inicio)),
    criadaEm: s.criadaEm || paraData(agora).toISOString(),
  };
}

/**
 * Aplica uma sessão aos temas e devolve só os temas que mudaram.
 * resultados: { [temaId]: { acertos, total, faixa } } — recuperação registrada por tema.
 * marcarEstudado: { [temaId]: true } — só para teoria.
 */
export function aplicarSessaoAosTemas(sessao, { resultados = {}, marcarEstudado = {} }, temas, cfg, opcoes = {}) {
  const quando = paraData(sessao.fim);
  const hoje = diaSP(quando);
  const mudados = [];
  for (const id of sessao.temaIds || []) {
    const tema = temas.find((t) => t.id === id);
    if (!tema) continue;
    const r = resultados[id];
    const temResultado = r && (Number(r.total) > 0 || r.faixa);
    let novo;
    if (sessao.tipo === 'teoria') {
      novo = concluirTeoria(tema, {
        recuperacao: temResultado ? { ...r, sessaoId: sessao.id } : null,
        marcarEstudado: Boolean(marcarEstudado[id]),
      }, quando, cfg, { hoje, fuzz: opcoes.fuzz }).tema;
    } else if (temResultado) {
      const modo = Number(r.total) > 0 ? 'questoes' : 'recordacao';
      novo = registrarRevisao(tema, { ...r, modo, sessaoId: sessao.id }, quando, cfg, { hoje, fuzz: opcoes.fuzz }).tema;
    } else {
      novo = iniciarEstudo(tema, quando);
    }
    if (novo !== tema) mudados.push(novo);
  }
  return mudados;
}
