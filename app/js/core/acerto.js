// Estatísticas de acerto. Regras fixas:
// - só a primeira tentativa de cada questão em um treino conta;
// - toda taxa vem com o número de questões; abaixo do mínimo, "poucos dados";
// - questões de IA e de provas reais nunca se misturam; o indicador de preparo usa só provas reais.
import { pesosDasDisciplinas } from './prioridade.js';
import { chanceMinimaParaResponder } from './pontuacao.js';

export const primeiras = (tentativas) => tentativas.filter((t) => !t.repeticao);

function vazio(chave) {
  return { chave, acertos: 0, erros: 0, brancos: 0 };
}

/** Fecha um agregado: respondidas, total, taxa (acertos ÷ respondidas) e o aviso de poucos dados. */
export function fechar(a, cfg) {
  const respondidas = a.acertos + a.erros;
  const total = respondidas + a.brancos;
  const poucos = respondidas < cfg.poucosDados;
  return {
    ...a, respondidas, total, poucosDados: poucos,
    taxa: respondidas ? a.acertos / respondidas : null,
    // Saldo por questão com o desconto da prova: (acertos − erros × desconto) ÷ total.
    liquido: total ? (a.acertos - a.erros * cfg.prova.descontoErro) / total : null,
  };
}

/**
 * Agrupa as primeiras tentativas de UMA origem por disciplina, tema, banca, confiança ou motivo do erro.
 * Uma questão com vários temas conta em cada um deles.
 */
export function agruparAcerto(tentativas, { origem, por, temaPorId = new Map(), cfg, de = null, ate = null }) {
  const mapa = new Map();
  const somar = (chave, t) => {
    const a = mapa.get(chave) || vazio(chave);
    if (t.branco) a.brancos += 1; else if (t.acertou) a.acertos += 1; else a.erros += 1;
    mapa.set(chave, a);
  };
  for (const t of primeiras(tentativas)) {
    if (t.origem !== origem) continue;
    if ((de && t.dia < de) || (ate && t.dia > ate)) continue;
    if (por === 'geral') somar('geral', t);
    else if (por === 'banca') somar(t.banca || 'sem_banca', t);
    else if (por === 'confianca') { if (!t.branco) somar(t.confianca || 'sem_registro', t); }
    else if (por === 'motivo') { if (!t.acertou && !t.branco) somar(t.motivo || 'sem_registro', t); }
    else if (por === 'tema' || por === 'disciplina') {
      const ids = (t.temaIds || []).filter((id) => temaPorId.has(id));
      const chaves = por === 'tema' ? ids : [...new Set(ids.map((id) => temaPorId.get(id).disciplinaId))];
      if (!chaves.length) somar('sem_tema', t);
      for (const c of chaves) somar(c, t);
    }
  }
  return [...mapa.values()].map((a) => fechar(a, cfg));
}

/** Acerto real por nível de confiança, com a orientação para prova que desconta erro. */
export function calibracao(tentativas, { origem, cfg, de = null, ate = null }) {
  const limiar = chanceMinimaParaResponder(cfg.prova);
  const grupos = agruparAcerto(tentativas, { origem, por: 'confianca', cfg, de, ate });
  return ['certeza', 'duvida', 'chute'].map((nivel) => {
    const g = grupos.find((x) => x.chave === nivel) || fechar(vazio(nivel), cfg);
    let conselho = null;
    if (!g.poucosDados && limiar > 0) conselho = g.taxa > limiar ? 'responder compensa' : 'deixar em branco compensa';
    return { ...g, limiar, conselho };
  });
}

/**
 * Indicador de preparo: só provas reais. Projeta a nota líquida da prova somando, por disciplina,
 * (saldo por questão × peso da disciplina). Disciplinas com poucos dados ficam de fora e são listadas.
 * É uma estimativa, não uma previsão.
 */
export function indicadorDePreparo(tentativas, { disciplinas, temaPorId, cfg, de = null, ate = null }) {
  const pesos = pesosDasDisciplinas(disciplinas, cfg);
  const porDisc = agruparAcerto(tentativas, { origem: 'prova_real', por: 'disciplina', temaPorId, cfg, de, ate });
  const totalPesos = [...pesos.values()].reduce((s, p) => s + p.peso, 0);
  const valorItem = totalPesos ? cfg.prova.pontosTotal / totalPesos : 0;
  let nota = 0, pesoCoberto = 0, questoes = 0;
  const semDados = [];
  for (const [id, p] of pesos) {
    const g = porDisc.find((x) => x.chave === id);
    if (!g || g.poucosDados) { semDados.push(id); continue; }
    nota += g.liquido * p.peso * valorItem;
    pesoCoberto += p.peso;
    questoes += g.total;
  }
  return {
    nota: pesoCoberto ? nota : null,
    // Projeção proporcional para a prova inteira, só quando todas as disciplinas têm dados.
    completa: semDados.length === 0 && pesoCoberto > 0,
    pesoCoberto, totalPesos, questoes, semDados,
    pontosCobertos: pesoCoberto * valorItem,
    minimo: cfg.prova.minimoObjetiva,
  };
}
