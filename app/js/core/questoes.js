// Modelo de questão (seção 7). Cada questão é um documento em cadernos/<caderno>/questoes/<id>.
// O documento guarda também o cartão FSRS da questão e um resumo das tentativas.
import { paraData, diaSP } from './tempo.js';
import { NOTA, notaDeQuestao, revisarCartao } from './fsrs.js';

export const FORMATOS = ['certo_errado', 'multipla_escolha', 'discursiva'];
export const ROTULO_FORMATO = { certo_errado: 'Certo ou errado', multipla_escolha: 'Múltipla escolha', discursiva: 'Discursiva' };
export const ORIGENS = ['prova_real', 'ia', 'manual'];
export const ROTULO_ORIGEM = { prova_real: 'Prova real', ia: 'IA', manual: 'Manual' };
export const SITUACOES = ['rascunho', 'aprovada', 'suspeita', 'anulada', 'desatualizada'];
export const ROTULO_SITUACAO = { rascunho: 'Rascunho', aprovada: 'Aprovada', suspeita: 'Suspeita', anulada: 'Anulada', desatualizada: 'Desatualizada' };
export const CONFIANCAS = ['certeza', 'duvida', 'chute'];
export const ROTULO_CONFIANCA = { certeza: 'Certeza', duvida: 'Dúvida', chute: 'Chute' };
export const MOTIVOS = ['nao_sabia', 'confundi', 'li_mal', 'chutei'];
export const ROTULO_MOTIVO = { nao_sabia: 'Não sabia', confundi: 'Confundi', li_mal: 'Li mal', chutei: 'Chutei' };
export const LETRAS = ['A', 'B', 'C', 'D', 'E', 'F'];

export function novaQuestao(campos, agora) {
  return {
    id: campos.id,
    cadernoId: campos.cadernoId,
    origem: campos.origem || 'manual',
    formato: campos.formato || 'certo_errado',
    textoBase: campos.textoBase || '',
    enunciado: campos.enunciado || '',
    alternativas: campos.alternativas || [],
    gabarito: campos.gabarito ?? null,
    explicacao: campos.explicacao || '',
    explicacaoPorIA: Boolean(campos.explicacaoPorIA),
    temas: campos.temas || [],
    banca: campos.banca || '',
    orgao: campos.orgao || '',
    cargo: campos.cargo || '',
    ano: campos.ano ?? null,
    numero: campos.numero ?? null,
    trechosFonte: campos.trechosFonte || [],
    situacao: campos.situacao || 'rascunho',
    conferirLegislacao: campos.conferirLegislacao ?? null, // null = automático
    marcada: false,
    cartao: null,
    venceEm: null,
    resumo: { tentativas: 0, acertos: 0, erros: 0, brancos: 0, ultima: null },
    criadaEm: paraData(agora).toISOString(),
  };
}

export function respostasPossiveis(q) {
  if (q.formato === 'certo_errado') return ['C', 'E'];
  if (q.formato === 'multipla_escolha') return (q.alternativas || []).map((a) => a.letra);
  return [];
}

/** Erros de preenchimento, em português. Lista vazia = pode salvar. */
export function validarQuestao(q) {
  const erros = [];
  if (!FORMATOS.includes(q.formato)) erros.push('Formato inválido.');
  if (!ORIGENS.includes(q.origem)) erros.push('Origem inválida.');
  if (!SITUACOES.includes(q.situacao)) erros.push('Situação inválida.');
  if (!String(q.enunciado || '').trim()) erros.push('Escreva o enunciado.');
  if (q.formato === 'multipla_escolha') {
    const alts = (q.alternativas || []).filter((a) => String(a.texto || '').trim());
    if (alts.length < 2) erros.push('Múltipla escolha precisa de pelo menos duas alternativas.');
    if (new Set(alts.map((a) => a.letra)).size !== alts.length) erros.push('Há letras de alternativa repetidas.');
  }
  if (q.gabarito != null && q.gabarito !== '' && q.formato !== 'discursiva' && !respostasPossiveis(q).includes(q.gabarito)) {
    erros.push('O gabarito não corresponde a nenhuma resposta possível.');
  }
  if (q.ano != null && q.ano !== '' && !(Number(q.ano) >= 1950 && Number(q.ano) <= 2100)) erros.push('Ano inválido.');
  return erros;
}

/** Sem gabarito, a questão objetiva fica incompleta (não entra em treino). */
export function incompleta(q) {
  return q.formato !== 'discursiva' && !q.gabarito && q.situacao !== 'anulada';
}

/** Só questões aprovadas, objetivas e com gabarito entram em treino. */
export function treinavel(q) {
  return q.situacao === 'aprovada' && q.formato !== 'discursiva' && !incompleta(q);
}

/** Corrige uma resposta. Resposta vazia = em branco. */
export function corrigir(q, resposta) {
  if (resposta == null || resposta === '') return { branco: true, acertou: false };
  return { branco: false, acertou: resposta === q.gabarito };
}

/** Questão de direito de prova antiga: alerta "conferir legislação atual". */
export function alertaLegislacao(q, { temaPorId, discPorId, anoAtual }) {
  if (q.conferirLegislacao === true) return true;
  if (q.conferirLegislacao === false) return false;
  if (q.origem !== 'prova_real' || !q.ano || Number(q.ano) >= anoAtual) return false;
  return (q.temas || []).some((id) => {
    const disc = discPorId.get(temaPorId.get(id)?.disciplinaId);
    return disc && /direito|legisla/i.test(disc.nome);
  });
}

/**
 * Atualiza a questão depois de uma primeira tentativa no treino: resumo e cartão FSRS.
 * Errada ou em branco = Again; acerto com chute ou dúvida = Hard; com certeza = Good.
 * Questão acertada com certeza não vira cartão (a menos que já tenha um ou esteja marcada).
 */
export function registrarTentativaNaQuestao(q, { acertou, branco, confianca, motivo = null }, agora, cfg, opcoes = {}) {
  const instante = paraData(agora);
  const dia = opcoes.hoje || diaSP(instante);
  const r = q.resumo || { tentativas: 0, acertos: 0, erros: 0, brancos: 0, ultima: null };
  const resumo = {
    tentativas: r.tentativas + 1,
    acertos: r.acertos + (acertou ? 1 : 0),
    erros: r.erros + (!acertou && !branco ? 1 : 0),
    brancos: r.brancos + (branco ? 1 : 0),
    ultima: { em: instante.toISOString(), dia, acertou, branco, confianca: branco ? null : confianca, motivo },
  };
  // Em simulado não há registro de confiança: o acerto só atualiza um cartão que já exista.
  const nota = branco ? NOTA.AGAIN : (acertou && confianca == null ? NOTA.GOOD : notaDeQuestao({ acertou, confianca }));
  const novo = { ...q, resumo };
  if (!q.cartao && nota === NOTA.GOOD && !q.marcada) return { questao: novo, nota, virouCartao: false };
  const ag = revisarCartao(q.cartao || null, nota, instante, cfg, { hoje: dia, fuzz: opcoes.fuzz });
  return { questao: { ...novo, cartao: ag.cartao, venceEm: ag.venceEm }, nota, virouCartao: !q.cartao };
}

/** Marcar para revisão: a questão ganha um cartão que vence amanhã, mesmo tendo sido acertada. */
export function marcarQuestao(q, marcada, agora, cfg, opcoes = {}) {
  if (!marcada) return { ...q, marcada: false };
  if (q.cartao) return { ...q, marcada: true };
  const ag = revisarCartao(null, NOTA.HARD, agora, cfg, { hoje: opcoes.hoje, fuzz: false });
  return { ...q, marcada: true, cartao: ag.cartao, venceEm: ag.venceEm };
}

/**
 * Questões para refazer: têm cartão vencido. Primeiro os erros cometidos com certeza.
 * Devolve no formato que o plano do dia espera em "erros".
 */
export function questoesParaRefazer(questoes, hoje) {
  return questoes
    .filter((q) => treinavel(q) && q.cartao && q.venceEm && q.venceEm <= hoje)
    .map((q) => {
      const u = q.resumo?.ultima;
      return { questaoId: q.id, temaIds: q.temas || [], confianca: u && !u.acertou && !u.branco ? u.confianca : null, venceEm: q.venceEm };
    })
    .sort((a, b) => Number(b.confianca === 'certeza') - Number(a.confianca === 'certeza') || (a.venceEm < b.venceEm ? -1 : 1));
}
