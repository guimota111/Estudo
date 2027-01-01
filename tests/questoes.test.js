import test from 'node:test';
import assert from 'node:assert/strict';
import { novaQuestao, validarQuestao, incompleta, treinavel, corrigir, alertaLegislacao, registrarTentativaNaQuestao, marcarQuestao, questoesParaRefazer } from '../app/js/core/questoes.js';
import { montarFila, novoTreino, responder, definirMotivo, proxima, terminou, resumoDoTreino, aplicarTreinoAosTemas, tentativasDoTreino } from '../app/js/core/treino.js';
import { agruparAcerto, calibracao, indicadorDePreparo, primeiras } from '../app/js/core/acerto.js';
import { instanteSP, somarDias } from '../app/js/core/tempo.js';
import { cfgPadrao, disciplinasDeTeste, temasDeTeste } from './ajuda.js';

const cfg = cfgPadrao();
const agora = instanteSP('2027-03-10', '10:00');
const hoje = '2027-03-10';
const q = (id, extra = {}) => ({
  ...novaQuestao({ id, cadernoId: 'c1', origem: 'prova_real', formato: 'certo_errado', enunciado: `Item ${id}`, gabarito: 'C', situacao: 'aprovada', temas: ['d-esp1-t0'], banca: 'Banca X', ano: 2018 }, agora),
  ...extra,
});

test('questão sem gabarito fica incompleta e não entra em treino; anulada também não', () => {
  assert.equal(incompleta(q('a', { gabarito: null })), true);
  assert.equal(treinavel(q('a', { gabarito: null })), false);
  assert.equal(treinavel(q('a', { situacao: 'anulada', gabarito: null })), false);
  assert.equal(incompleta(q('a', { situacao: 'anulada', gabarito: null })), false);
  assert.equal(treinavel(q('a', { situacao: 'rascunho' })), false);
  assert.equal(treinavel(q('a', { situacao: 'suspeita' })), false);
  assert.equal(treinavel(q('a')), true);
});

test('validação: múltipla escolha precisa de alternativas e gabarito coerente', () => {
  const me = q('m', { formato: 'multipla_escolha', alternativas: [{ letra: 'A', texto: 'um' }, { letra: 'B', texto: 'dois' }], gabarito: 'B' });
  assert.deepEqual(validarQuestao(me), []);
  assert.ok(validarQuestao({ ...me, gabarito: 'D' }).length);
  assert.ok(validarQuestao({ ...me, alternativas: [{ letra: 'A', texto: 'um' }] }).length);
  assert.ok(validarQuestao(q('x', { enunciado: '  ' })).length);
  assert.ok(validarQuestao(q('x', { gabarito: 'A' })).length); // certo/errado só aceita C ou E
});

test('correção: acerto, erro e branco', () => {
  assert.deepEqual(corrigir(q('a'), 'C'), { branco: false, acertou: true });
  assert.deepEqual(corrigir(q('a'), 'E'), { branco: false, acertou: false });
  assert.deepEqual(corrigir(q('a'), null), { branco: true, acertou: false });
});

test('questão de direito de prova antiga recebe o alerta de legislação', () => {
  const temas = temasDeTeste(2);
  const discs = disciplinasDeTeste().map((d) => (d.id === 'd-esp1' ? { ...d, nome: 'Noções de Direito Penal' } : d));
  const ctx = { temaPorId: new Map(temas.map((t) => [t.id, t])), discPorId: new Map(discs.map((d) => [d.id, d])), anoAtual: 2027 };
  assert.equal(alertaLegislacao(q('a'), ctx), true);
  assert.equal(alertaLegislacao(q('a', { ano: 2027 }), ctx), false);
  assert.equal(alertaLegislacao(q('a', { origem: 'manual' }), ctx), false);
  assert.equal(alertaLegislacao(q('a', { temas: ['d-ger1-t0'] }), ctx), false);
  assert.equal(alertaLegislacao(q('a', { conferirLegislacao: false }), ctx), false);
});

test('FSRS por questão: errada = Again; chute ou dúvida = Hard; certeza = Good e não vira cartão', () => {
  const errada = registrarTentativaNaQuestao(q('a'), { acertou: false, branco: false, confianca: 'certeza', motivo: 'confundi' }, agora, cfg, { fuzz: false });
  assert.equal(errada.nota, 1);
  assert.equal(errada.questao.venceEm, somarDias(hoje, 1));
  assert.equal(errada.questao.resumo.ultima.motivo, 'confundi');
  const chute = registrarTentativaNaQuestao(q('b'), { acertou: true, branco: false, confianca: 'chute' }, agora, cfg, { fuzz: false });
  assert.equal(chute.nota, 2);
  assert.ok(chute.questao.cartao);
  const certeza = registrarTentativaNaQuestao(q('c'), { acertou: true, branco: false, confianca: 'certeza' }, agora, cfg, { fuzz: false });
  assert.equal(certeza.nota, 3);
  assert.equal(certeza.questao.cartao, null);
  assert.equal(certeza.questao.resumo.acertos, 1);
  // Com cartão já existente (ou marcada), o acerto com certeza atualiza o cartão.
  const depois = registrarTentativaNaQuestao(errada.questao, { acertou: true, branco: false, confianca: 'certeza' }, instanteSP('2027-03-11', '10:00'), cfg, { fuzz: false });
  assert.ok(depois.questao.venceEm > '2027-03-11');
  const marcada = marcarQuestao(q('d'), true, agora, cfg, { hoje });
  assert.ok(marcada.cartao && marcada.marcada);
  const branco = registrarTentativaNaQuestao(q('e'), { acertou: false, branco: true, confianca: null }, agora, cfg, { fuzz: false });
  assert.equal(branco.nota, 1);
  assert.equal(branco.questao.resumo.brancos, 1);
});

test('erro com certeza sobe na fila de questões para refazer', () => {
  const erro = (id, confianca, venceEm) => q(id, { cartao: { due: 'x' }, venceEm, resumo: { tentativas: 1, acertos: 0, erros: 1, brancos: 0, ultima: { em: '2027-03-01T12:00:00Z', acertou: false, branco: false, confianca } } });
  const lista = questoesParaRefazer([erro('a', 'chute', '2027-03-05'), erro('b', 'certeza', '2027-03-09'), erro('c', 'duvida', '2027-03-20'), q('d')], hoje);
  assert.deepEqual(lista.map((x) => x.questaoId), ['b', 'a']);
  const fila = montarFila([erro('a', 'chute', '2027-03-05'), erro('b', 'certeza', '2027-03-09'), q('d')], { quantidade: 3, hoje });
  assert.deepEqual(fila, ['b', 'a', 'd']);
});

test('questão errada volta na mesma sessão, depois de outras, até 1 acerto', () => {
  let t = novoTreino({ id: 't1', fila: ['q1', 'q2', 'q3', 'q4', 'q5', 'q6'] }, agora);
  assert.equal(t.atual, 'q1');
  t = responder(t, { resposta: 'E', acertou: false, branco: false, confianca: 'certeza' }, agora, cfg);
  assert.equal(t.volta, true);
  assert.deepEqual(t.fila, ['q2', 'q3', 'q4', 'q1', 'q5', 'q6']); // volta depois de 3 outras
  t = definirMotivo(t, 'confundi');
  assert.equal(t.respostas[0].motivo, 'confundi');
  for (let i = 0; i < 3; i++) { t = proxima(t); t = responder(t, { resposta: 'C', acertou: true, branco: false, confianca: 'duvida' }, agora, cfg); }
  t = proxima(t);
  assert.equal(t.atual, 'q1');
  t = responder(t, { resposta: 'C', acertou: true, branco: false, confianca: 'duvida' }, agora, cfg);
  assert.equal(t.volta, false); // acertou: não volta mais
  assert.equal(t.respostas.at(-1).repeticao, true);
  assert.ok(!t.fila.includes('q1'));
});

test('no máximo 3 tentativas por questão na sessão', () => {
  let t = novoTreino({ id: 't1', fila: ['q1', 'q2'] }, agora);
  let tentativasDeQ1 = 0;
  for (let passo = 0; passo < 20 && t.atual; passo++) {
    const errar = t.atual === 'q1';
    if (errar) tentativasDeQ1 += 1;
    t = responder(t, { resposta: 'E', acertou: !errar, branco: false, confianca: 'chute' }, agora, cfg);
    if (terminou(t)) break;
    t = proxima(t);
  }
  assert.equal(tentativasDeQ1, 3);
  assert.equal(t.tentativas.q1, 3);
  assert.equal(terminou(t), true);
});

test('com poucas questões na fila, a errada volta assim mesmo (no fim)', () => {
  let t = novoTreino({ id: 't1', fila: ['q1'] }, agora);
  t = responder(t, { resposta: 'E', acertou: false, branco: false, confianca: 'chute' }, agora, cfg);
  assert.deepEqual(t.fila, ['q1']);
  assert.equal(terminou(t), false);
});

test('resumo do treino: só a primeira tentativa conta; acerto por confiança', () => {
  const questoes = new Map([['q1', q('q1')], ['q2', q('q2')], ['q3', q('q3', { temas: ['d-esp1-t1'] })]]);
  let t = novoTreino({ id: 't1', fila: ['q1', 'q2', 'q3'] }, agora);
  t = responder(t, { resposta: 'E', acertou: false, branco: false, confianca: 'certeza' }, agora, cfg); t = proxima(t);
  t = responder(t, { resposta: 'C', acertou: true, branco: false, confianca: 'chute' }, agora, cfg); t = proxima(t);
  t = responder(t, { resposta: null, acertou: false, branco: true, confianca: null }, agora, cfg); t = proxima(t);
  t = responder(t, { resposta: 'C', acertou: true, branco: false, confianca: 'certeza' }, agora, cfg); // q1 de novo
  const r = resumoDoTreino(t, questoes, cfg);
  assert.deepEqual([r.acertos, r.erros, r.brancos, r.total], [1, 1, 1, 3]);
  assert.deepEqual(r.porConfianca.certeza, { acertos: 0, erros: 1, brancos: 0, total: 1 });
  assert.deepEqual(r.porConfianca.chute, { acertos: 1, erros: 0, brancos: 0, total: 1 });
  assert.equal(r.liquido, 0); // 1 acerto − 1 erro; o branco vale zero
  assert.deepEqual(r.porTema.get('d-esp1-t0'), { acertos: 1, total: 2 });
  assert.equal(r.chanceMinima, 0.5);
  const tentativas = tentativasDoTreino(t, questoes);
  assert.equal(tentativas.length, 4);
  assert.equal(primeiras(tentativas).length, 3);
  assert.equal(tentativas[0].origem, 'prova_real');
});

test('treino atualiza os temas: com 3 ou mais questões vira revisão com nota; com menos, só a contagem', () => {
  const temas = temasDeTeste(3).map((t) => (t.id.startsWith('d-esp1') ? { ...t, estado: 'estudado', venceEm: hoje } : t));
  const resumo = { porTema: new Map([['d-esp1-t0', { acertos: 4, total: 5 }], ['d-esp1-t1', { acertos: 1, total: 2 }]]) };
  const mudados = aplicarTreinoAosTemas(resumo, temas, agora, cfg, { fuzz: false });
  const a = mudados.find((t) => t.id === 'd-esp1-t0'), b = mudados.find((t) => t.id === 'd-esp1-t1');
  assert.equal(a.estado, 'em_revisao');
  assert.equal(a.revisoes.at(-1).nota, 3);
  assert.ok(a.venceEm > hoje);
  assert.equal(b.revisoes.at(-1).semNota, true);
  assert.equal(b.venceEm, hoje); // sem nota: a revisão do tema continua vencida
  assert.equal(b.estado, 'estudado');
});

test('a ordem do treino não mistura disciplinas e intercala temas já estudados', () => {
  const temas = temasDeTeste(3).map((t) => (t.id.startsWith('d-esp1') ? { ...t, estado: 'em_revisao' } : t));
  const temaPorId = new Map(temas.map((t) => [t.id, t]));
  const discPorId = new Map(disciplinasDeTeste().map((d) => [d.id, d]));
  const questoes = [
    q('e1', { temas: ['d-esp1-t0'], numero: 1 }), q('e2', { temas: ['d-esp1-t0'], numero: 2 }),
    q('e3', { temas: ['d-esp1-t1'], numero: 3 }), q('e4', { temas: ['d-esp1-t1'], numero: 4 }),
    q('g1', { temas: ['d-ger1-t0'], numero: 5 }), q('g2', { temas: ['d-ger1-t1'], numero: 6 }), q('g3', { temas: ['d-ger1-t0'], numero: 7 }),
  ];
  const fila = montarFila(questoes, { quantidade: 10, hoje, temaPorId, discPorId });
  // Gerais (primeiro contato): em bloco por tema. Específicas (em revisão): intercaladas.
  assert.deepEqual(fila, ['g1', 'g3', 'g2', 'e1', 'e3', 'e2', 'e4']);
});

// Tentativas de exemplo para as estatísticas
function tentativa(i, { origem = 'prova_real', acertou = true, branco = false, confianca = 'certeza', tema = 'd-esp1-t0', banca = 'Banca X', repeticao = false, motivo = null } = {}) {
  return { id: `t${i}`, em: '2027-03-01T12:00:00Z', dia: '2027-03-01', qid: `q${i}`, temaIds: [tema], origem, banca, acertou, branco, confianca: branco ? null : confianca, motivo, repeticao };
}

test('abaixo de 10 questões respondidas a estatística diz "poucos dados"', () => {
  const temaPorId = new Map(temasDeTeste(2).map((t) => [t.id, t]));
  const nove = Array.from({ length: 9 }, (_, i) => tentativa(i));
  const [g9] = agruparAcerto(nove, { origem: 'prova_real', por: 'disciplina', temaPorId, cfg });
  assert.equal(g9.poucosDados, true);
  assert.equal(g9.respondidas, 9);
  const [g10] = agruparAcerto([...nove, tentativa(9, { acertou: false })], { origem: 'prova_real', por: 'disciplina', temaPorId, cfg });
  assert.equal(g10.poucosDados, false);
  assert.equal(g10.taxa, 0.9);
  // Brancos não contam como respondidas.
  const comBrancos = [...nove, tentativa(20, { branco: true }), tentativa(21, { branco: true })];
  assert.equal(agruparAcerto(comBrancos, { origem: 'prova_real', por: 'geral', cfg })[0].poucosDados, true);
});

test('acerto em questões de IA nunca se mistura com o de provas reais', () => {
  const temaPorId = new Map(temasDeTeste(2).map((t) => [t.id, t]));
  const reais = Array.from({ length: 12 }, (_, i) => tentativa(i, { acertou: i < 6 }));
  const ia = Array.from({ length: 30 }, (_, i) => tentativa(100 + i, { origem: 'ia', acertou: true }));
  const todas = [...reais, ...ia];
  assert.equal(agruparAcerto(todas, { origem: 'prova_real', por: 'geral', cfg })[0].taxa, 0.5);
  assert.equal(agruparAcerto(todas, { origem: 'ia', por: 'geral', cfg })[0].taxa, 1);
  assert.equal(agruparAcerto(todas, { origem: 'prova_real', por: 'geral', cfg })[0].total, 12);
  // O indicador de preparo ignora as 30 questões de IA.
  const ind = indicadorDePreparo(todas, { disciplinas: disciplinasDeTeste(), temaPorId, cfg });
  assert.equal(ind.questoes, 12);
  assert.equal(ind.nota, 0); // 6 acertos − 6 erros = saldo zero
  assert.equal(ind.completa, false);
  assert.deepEqual(ind.semDados.sort(), ['d-ger1', 'd-ger2']);
  const soIA = indicadorDePreparo(ia, { disciplinas: disciplinasDeTeste(), temaPorId, cfg });
  assert.equal(soIA.nota, null);
});

test('repetições dentro do treino não contam no acerto', () => {
  const lista = [...Array.from({ length: 10 }, (_, i) => tentativa(i, { acertou: false })), ...Array.from({ length: 10 }, (_, i) => tentativa(50 + i, { repeticao: true }))];
  const [g] = agruparAcerto(lista, { origem: 'prova_real', por: 'geral', cfg });
  assert.equal(g.taxa, 0);
  assert.equal(g.total, 10);
});

test('calibração: acerto real por nível de confiança e quando compensa responder', () => {
  const lista = [
    ...Array.from({ length: 10 }, (_, i) => tentativa(i, { confianca: 'certeza', acertou: i < 9 })),
    ...Array.from({ length: 10 }, (_, i) => tentativa(20 + i, { confianca: 'chute', acertou: i < 4 })),
    ...Array.from({ length: 4 }, (_, i) => tentativa(40 + i, { confianca: 'duvida', acertou: true })),
  ];
  const [certeza, duvida, chute] = calibracao(lista, { origem: 'prova_real', cfg });
  assert.equal(certeza.taxa, 0.9);
  assert.equal(certeza.conselho, 'responder compensa');
  assert.equal(chute.taxa, 0.4);
  assert.equal(chute.conselho, 'deixar em branco compensa'); // abaixo de 50% com desconto igual
  assert.equal(duvida.poucosDados, true);
  assert.equal(duvida.conselho, null);
  assert.equal(chute.limiar, 0.5);
});

test('erros agrupados pelo motivo', () => {
  const lista = [tentativa(1, { acertou: false, motivo: 'confundi' }), tentativa(2, { acertou: false, motivo: 'confundi' }), tentativa(3, { acertou: false, motivo: 'li_mal' }), tentativa(4)];
  const grupos = agruparAcerto(lista, { origem: 'prova_real', por: 'motivo', cfg });
  assert.deepEqual(grupos.map((g) => [g.chave, g.erros]).sort(), [['confundi', 2], ['li_mal', 1]]);
});

test('indicador de preparo completo: soma por disciplina, pelo peso', () => {
  const temaPorId = new Map(temasDeTeste(2).map((t) => [t.id, t]));
  const lista = [];
  let i = 0;
  // Gerais 1 e 2 (peso 25 cada): 8 acertos e 2 erros → saldo 0,6. Específica (peso 70): 10 acertos → saldo 1.
  for (const tema of ['d-ger1-t0', 'd-ger2-t0']) for (let k = 0; k < 10; k++) lista.push(tentativa(i++, { tema, acertou: k < 8 }));
  for (let k = 0; k < 10; k++) lista.push(tentativa(i++, { tema: 'd-esp1-t0' }));
  const ind = indicadorDePreparo(lista, { disciplinas: disciplinasDeTeste(), temaPorId, cfg });
  assert.equal(ind.completa, true);
  assert.ok(Math.abs(ind.nota - (0.6 * 25 + 0.6 * 25 + 1 * 70)) < 1e-9);
  assert.equal(ind.questoes, 30);
});
