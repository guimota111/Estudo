import test from 'node:test';
import assert from 'node:assert/strict';
import { diaSP, inicioDoDia, instanteSP, somarDias, diffDias, inicioDaSemana, dividirPorDia, diaDaSemana, horaSP } from '../app/js/core/tempo.js';
import { tempoPorDia, agrupar, proporcaoRecuperacao } from '../app/js/core/stats.js';
import { sessaoManual, novoCronometro, pausar, retomar, sessaoDoCronometro, decorridoMin } from '../app/js/core/sessao.js';
import { cfgPadrao } from './ajuda.js';

test('o dia segue America/Sao_Paulo, não o UTC', () => {
  // 02:30 UTC de 2 de janeiro ainda é 23:30 de 1º de janeiro em São Paulo.
  assert.equal(diaSP('2027-01-02T02:30:00Z'), '2027-01-01');
  assert.equal(diaSP('2027-01-02T03:00:00Z'), '2027-01-02');
  assert.equal(horaSP('2027-01-02T02:30:00Z'), '23:30');
});

test('início do dia e hora de parede em São Paulo', () => {
  assert.equal(inicioDoDia('2027-01-02').toISOString(), '2027-01-02T03:00:00.000Z');
  assert.equal(instanteSP('2027-03-10', '21:15').toISOString(), '2027-03-11T00:15:00.000Z');
});

test('o fuso vale também para datas com horário de verão histórico', () => {
  // Em janeiro de 2018 São Paulo estava em UTC−2.
  assert.equal(inicioDoDia('2018-01-15').toISOString(), '2018-01-15T02:00:00.000Z');
  assert.equal(diaSP('2018-01-15T01:59:00Z'), '2018-01-14');
});

test('aritmética de dias e semanas', () => {
  assert.equal(somarDias('2027-02-27', 2), '2027-03-01');
  assert.equal(diffDias('2027-01-01', '2028-01-01'), 365);
  assert.equal(diaDaSemana('2027-01-01'), 5); // sexta-feira
  assert.equal(inicioDaSemana('2027-01-01', 1), '2026-12-28'); // segunda
  assert.equal(inicioDaSemana('2027-01-03', 1), '2026-12-28'); // domingo ainda é da mesma semana
  assert.equal(inicioDaSemana('2027-01-03', 0), '2027-01-03');
});

test('sessão que cruza a meia-noite é dividida entre os dois dias de São Paulo', () => {
  const partes = dividirPorDia(instanteSP('2027-01-03', '23:30'), instanteSP('2027-01-04', '00:45'));
  assert.deepEqual(partes, [{ dia: '2027-01-03', minutos: 30 }, { dia: '2027-01-04', minutos: 45 }]);
});

test('sessão que cruza a meia-noite de domingo cai em duas semanas diferentes', () => {
  const s = sessaoManual({ dia: '2027-01-03', hora: '23:00', minutos: 120, tipo: 'teoria', temaIds: [] }, new Date('2027-01-04T05:00:00Z'));
  const porDia = tempoPorDia([s]);
  assert.equal(porDia.get('2027-01-03'), 60);
  assert.equal(porDia.get('2027-01-04'), 60);
  const semanas = agrupar([s], 'semana', { inicioSemana: 1 }).sort((a, b) => (a.chave < b.chave ? -1 : 1));
  assert.deepEqual(semanas.map((x) => [x.chave, x.minutos]), [['2026-12-28', 60], ['2027-01-04', 60]]);
  assert.equal(semanas.reduce((n, x) => n + x.sessoes, 0), 1); // a sessão é contada uma vez só
});

test('sessão às 22h UTC−3 não vaza para o dia seguinte por causa do UTC', () => {
  const s = sessaoManual({ dia: '2027-05-10', hora: '22:00', minutos: 90, tipo: 'questoes' }, new Date());
  assert.deepEqual([...tempoPorDia([s])], [['2027-05-10', 90]]);
  assert.equal(s.mes, '2027-05');
});

test('cronômetro: pausa não conta e o tempo é recuperado a partir dos instantes gravados', () => {
  let c = novoCronometro({ tipo: 'teoria', temaIds: ['t1'] }, '2027-01-05T13:00:00Z');
  c = pausar(c, '2027-01-05T13:20:00Z');
  // "Fechar a página" = só sobrou o documento gravado. Reabrindo 40 min depois, a pausa não conta.
  c = JSON.parse(JSON.stringify(c));
  assert.equal(decorridoMin(c, '2027-01-05T14:00:00Z'), 20);
  c = retomar(c, '2027-01-05T14:00:00Z');
  assert.equal(decorridoMin(JSON.parse(JSON.stringify(c)), '2027-01-05T14:10:00Z'), 30);
  const s = sessaoDoCronometro(c, { agora: '2027-01-05T14:25:00Z', minutosRecuperacao: 5 });
  assert.equal(s.minutos, 50); // 20 + 25 de estudo + 5 de recuperação
  assert.equal(s.minutosRecuperacao, 5);
  assert.equal(s.segmentos.length, 3);
});

test('proporção semanal entre recuperação e leitura', () => {
  const cfg = cfgPadrao();
  const agora = new Date('2027-01-08T12:00:00Z');
  const teoria = { ...sessaoManual({ dia: '2027-01-04', hora: '09:00', minutos: 60, tipo: 'teoria' }, agora), minutosRecuperacao: 10 };
  const revisao = sessaoManual({ dia: '2027-01-05', hora: '09:00', minutos: 30, tipo: 'revisao' }, agora);
  const outraSemana = sessaoManual({ dia: '2027-01-12', hora: '09:00', minutos: 500, tipo: 'teoria' }, agora);
  const p = proporcaoRecuperacao([teoria, revisao, outraSemana], '2027-01-06', cfg);
  assert.equal(p.recuperacao, 40);
  assert.equal(p.leitura, 50);
  assert.ok(Math.abs(p.proporcao - 40 / 90) < 1e-9);
});
