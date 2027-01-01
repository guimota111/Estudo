import test from 'node:test';
import assert from 'node:assert/strict';
import { registrarRevisao, concluirTeoria, mudarEstadoManual, avaliarConsolidacao, iniciarEstudo, acertoRecente } from '../app/js/core/estados.js';
import { temaNovo } from '../app/js/core/edital.js';
import { instanteSP } from '../app/js/core/tempo.js';
import { cfgPadrao } from './ajuda.js';

const cfg = cfgPadrao();
const tema = () => temaNovo({ id: 't1', editalId: 'e', disciplinaId: 'd', titulo: 'Asfixiologia' });
const op = { fuzz: false };

test('três acertos no mesmo dia não consolidam o tema', () => {
  let t = tema();
  for (const hora of ['08:00', '13:00', '21:00']) {
    t = registrarRevisao(t, { acertos: 5, total: 5 }, instanteSP('2027-02-01', hora), cfg, op).tema;
  }
  assert.equal(t.estado, 'em_revisao');
  const a = avaliarConsolidacao(t, cfg);
  assert.equal(a.ok, false);
  assert.deepEqual(a.dias, ['2027-02-01']);
  assert.equal(a.acerto.pct, 1); // o acerto mínimo está cumprido; o que falta são os dias
});

test('acertos em três dias diferentes consolidam, se o acerto mínimo também for cumprido', () => {
  let t = tema();
  for (const dia of ['2027-02-01', '2027-02-03', '2027-02-08']) {
    t = registrarRevisao(t, { acertos: 4, total: 5 }, instanteSP(dia, '10:00'), cfg, op).tema;
  }
  assert.equal(t.estado, 'consolidado');
  assert.equal(t.estadoManual, false);
  assert.equal(t.revisoes.length, 3);
});

test('três dias diferentes sem o acerto mínimo nas últimas 10 questões não consolidam', () => {
  let t = tema();
  // 75% conta como recuperação bem-sucedida, mas fica abaixo dos 80% exigidos nas últimas 10 questões.
  for (const dia of ['2027-02-01', '2027-02-03', '2027-02-08']) {
    t = registrarRevisao(t, { acertos: 3, total: 4 }, instanteSP(dia, '10:00'), cfg, op).tema;
  }
  assert.equal(t.estado, 'em_revisao');
  const a = avaliarConsolidacao(t, cfg);
  assert.equal(a.dias.length, 3);
  assert.equal(a.acerto.suficiente, true);
  assert.ok(a.acerto.pct < 0.8);
});

test('três dias diferentes só com recordação (sem questões registradas) não consolidam', () => {
  let t = tema();
  for (const dia of ['2027-02-01', '2027-02-03', '2027-02-08']) {
    t = registrarRevisao(t, { faixa: 'easy' }, instanteSP(dia, '10:00'), cfg, op).tema;
  }
  assert.equal(t.estado, 'em_revisao');
  assert.equal(avaliarConsolidacao(t, cfg).acerto.suficiente, false);
});

test('a virada do dia segue São Paulo: 23h e 00h30 são dias diferentes', () => {
  let t = tema();
  t = registrarRevisao(t, { acertos: 5, total: 5 }, instanteSP('2027-02-01', '23:00'), cfg, op).tema;
  t = registrarRevisao(t, { acertos: 5, total: 5 }, instanteSP('2027-02-02', '00:30'), cfg, op).tema;
  assert.deepEqual(avaliarConsolidacao(t, cfg).dias, ['2027-02-01', '2027-02-02']);
});

test('tema consolidado volta para "em revisão" se o desempenho cair', () => {
  let t = tema();
  for (const dia of ['2027-02-01', '2027-02-03', '2027-02-08']) {
    t = registrarRevisao(t, { acertos: 5, total: 5 }, instanteSP(dia, '10:00'), cfg, op).tema;
  }
  assert.equal(t.estado, 'consolidado');
  t = registrarRevisao(t, { acertos: 2, total: 5 }, instanteSP('2027-02-20', '10:00'), cfg, op).tema;
  assert.equal(t.estado, 'em_revisao');
  assert.equal(t.historico.at(-1).motivo, 'desempenho caiu');
});

test('teoria concluída com recuperação sugere "estudado" e agenda a primeira revisão', () => {
  let t = iniciarEstudo(tema(), instanteSP('2027-02-01', '09:00'));
  assert.equal(t.estado, 'em_estudo');
  const r = concluirTeoria(t, { recuperacao: { acertos: 5, total: 5 }, marcarEstudado: true }, instanteSP('2027-02-01', '10:00'), cfg, op);
  assert.equal(r.tema.estado, 'estudado');
  assert.equal(r.nota, 3); // logo após a leitura a nota não passa de Good
  assert.ok(r.tema.venceEm > '2027-02-01');
  assert.equal(r.tema.revisoes[0].modo, 'pos_teoria');
  // A recuperação logo após a teoria não conta como um dos três dias.
  assert.deepEqual(avaliarConsolidacao(r.tema, cfg).dias, []);
});

test('teoria sem recuperação não vira "estudado" sozinha; marcada à mão, revisa no dia seguinte', () => {
  const agora = instanteSP('2027-02-01', '10:00');
  assert.equal(concluirTeoria(tema(), {}, agora, cfg, op).tema.estado, 'em_estudo');
  const marcado = concluirTeoria(tema(), { marcarEstudado: true }, agora, cfg, op).tema;
  assert.equal(marcado.estado, 'estudado');
  assert.equal(marcado.venceEm, '2027-02-02');
});

test('mudança manual de estado fica registrada como manual', () => {
  const t = mudarEstadoManual(tema(), 'consolidado', instanteSP('2027-02-01', '10:00'), cfg);
  assert.equal(t.estado, 'consolidado');
  assert.equal(t.estadoManual, true);
  assert.equal(t.historico.at(-1).manual, true);
  assert.equal(t.venceEm, '2027-02-28'); // teto de 27 dias no horizonte de 180
  const volta = mudarEstadoManual(t, 'nao_visto', instanteSP('2027-02-02', '10:00'), cfg);
  assert.equal(volta.venceEm, null);
  assert.equal(volta.historico.length, 2);
});

test('acerto recente usa só as últimas 10 questões', () => {
  const revisoes = [
    { em: '2027-01-01T12:00:00Z', acertos: 0, total: 10, pct: 0 },
    { em: '2027-01-05T12:00:00Z', acertos: 6, total: 6, pct: 100 },
    { em: '2027-01-09T12:00:00Z', acertos: 4, total: 4, pct: 100 },
  ];
  const a = acertoRecente(revisoes, cfg);
  assert.equal(a.total, 10);
  assert.equal(a.pct, 1);
});
