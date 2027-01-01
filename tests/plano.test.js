import test from 'node:test';
import assert from 'node:assert/strict';
import { montarPlanoDoDia, planejarPeriodo, redistribuirFixados, cargaDeRevisoes, minutosDisponiveis } from '../app/js/core/plano.js';
import { pesosDasDisciplinas, prioridadeTema, folhasAtivas, dominioTema } from '../app/js/core/prioridade.js';
import { registrarRevisao } from '../app/js/core/estados.js';
import { somarDias, instanteSP } from '../app/js/core/tempo.js';
import { cfgPadrao, disciplinasDeTeste, temasDeTeste } from './ajuda.js';

const hoje = '2027-03-10';

function aleatorio(semente) {
  let s = semente;
  return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
}

/** Estado variado: temas em todos os estados, com vencimentos espalhados. */
function estadoVariado(semente, atrasoMax = 20) {
  const rnd = aleatorio(semente);
  const estados = ['nao_visto', 'em_estudo', 'estudado', 'em_revisao', 'consolidado'];
  return temasDeTeste(12).map((t) => {
    const estado = estados[Math.floor(rnd() * estados.length)];
    const comRevisao = ['estudado', 'em_revisao', 'consolidado'].includes(estado);
    return {
      ...t, estado,
      venceEm: comRevisao ? somarDias(hoje, Math.floor(rnd() * (atrasoMax + 10)) - atrasoMax) : null,
      intervaloDias: comRevisao ? 1 + Math.floor(rnd() * 10) : null,
      revisoes: comRevisao && rnd() > 0.4 ? [{ em: '2027-02-01T12:00:00Z', dia: '2027-02-01', pct: Math.round(rnd() * 100) }] : [],
    };
  });
}

test('o plano diário nunca passa do tempo disponível', () => {
  const disciplinas = disciplinasDeTeste();
  for (let semente = 1; semente <= 60; semente++) {
    for (const minutos of [0, 5, 10, 25, 45, 60, 120, 240, 600]) {
      for (const feitos of [0, 15, 90]) {
        const cfg = cfgPadrao({ minutosPorDia: Array(7).fill(minutos), dataProva: semente % 3 === 0 ? somarDias(hoje, 10) : null });
        const agenda = [{ id: 'a1', data: hoje, tipo: 'revisao', temaIds: ['d-esp1-t0'], minutos: 15 }];
        const erros = semente % 2 ? [{ temaIds: ['d-esp1-t1'], confianca: 'certeza' }, { temaIds: ['d-ger1-t1'], confianca: 'chute' }] : [];
        const plano = montarPlanoDoDia({ hoje, temas: estadoVariado(semente), disciplinas, cfg, minutosFeitos: feitos, agenda, erros });
        const soma = plano.itens.reduce((s, i) => s + i.minutos, 0);
        assert.ok(soma <= Math.max(0, minutos - feitos), `semente ${semente}: ${soma} min planejados para ${minutos - feitos} disponíveis`);
        assert.equal(plano.usado, soma);
        assert.ok(plano.itens.every((i) => i.minutos > 0 && i.motivo));
      }
    }
  }
});

test('revisões vencidas ocupam no máximo 50% do tempo quando a fila cabe no teto', () => {
  const cfg = cfgPadrao();
  const temas = temasDeTeste(10).map((t, i) => (i < 3 ? { ...t, estado: 'em_revisao', venceEm: somarDias(hoje, -1), intervaloDias: 3 } : t));
  const plano = montarPlanoDoDia({ hoje, temas, disciplinas: disciplinasDeTeste(), cfg });
  const revisao = plano.itens.filter((i) => i.tipo === 'revisao').reduce((s, i) => s + i.minutos, 0);
  assert.equal(revisao, 45);
  assert.ok(revisao <= 60);
  assert.equal(plano.adiadas, 0);
  assert.ok(plano.itens.some((i) => i.tipo === 'teoria'));
  assert.equal(plano.itens[0].tipo, 'revisao'); // revisões vêm antes de tema novo
  assert.match(plano.itens[0].motivo, /revisão vencida há 1 dia/);
});

test('fila acima do teto: reduz temas novos, avisa e adia o excedente', () => {
  const cfg = cfgPadrao();
  const temas = temasDeTeste(10).map((t, i) => (i < 20 ? { ...t, estado: 'em_revisao', venceEm: somarDias(hoje, -3), intervaloDias: 3 } : t));
  const plano = montarPlanoDoDia({ hoje, temas, disciplinas: disciplinasDeTeste(), cfg });
  const revisao = plano.itens.filter((i) => i.tipo === 'revisao').reduce((s, i) => s + i.minutos, 0);
  assert.ok(revisao <= 120 * cfg.plano.tetoRevisaoComAtraso);
  assert.ok(plano.itens.filter((i) => i.tipo === 'teoria').length <= 1); // reduzido: no máximo um, no tempo que sobra
  assert.ok(plano.itens.filter((i) => i.tipo === 'teoria').reduce((s, i) => s + i.minutos, 0) <= 120 - revisao);
  assert.ok(!plano.itens.some((i) => i.intercalada));
  assert.ok(plano.adiadas > 0);
  assert.ok(plano.avisos.length > 0);
});

test('uma semana sem estudar gera um plano viável', () => {
  const cfg = cfgPadrao();
  const disciplinas = disciplinasDeTeste();
  // 24 temas com revisão vencida durante a semana parada (1 a 7 dias de atraso) e o resto não visto.
  const temas = temasDeTeste(12).map((t, i) => (i < 24
    ? { ...t, estado: i % 2 ? 'em_revisao' : 'estudado', venceEm: somarDias(hoje, -1 - (i % 7)), intervaloDias: 2 + (i % 5) }
    : t));
  const atrasadasNoInicio = temas.filter((t) => t.venceEm && t.venceEm <= hoje).length;
  assert.equal(atrasadasNoInicio, 24);

  const { dias } = planejarPeriodo({ hoje, dias: 7, temas, disciplinas, cfg });
  assert.equal(dias.length, 7);
  for (const d of dias) {
    assert.ok(d.usado <= minutosDisponiveis(d.dia, cfg), `${d.dia}: ${d.usado} min`);
    assert.ok(d.usado > 0);
  }
  // O primeiro dia não tenta zerar a fila: respeita o teto e adia o resto, com aviso.
  const revisoesDia1 = dias[0].itens.filter((i) => i.tipo === 'revisao').length;
  assert.ok(revisoesDia1 * cfg.plano.minutosRevisao <= 120 * cfg.plano.tetoRevisaoComAtraso);
  assert.ok(dias[0].adiadas > 0 && dias[0].avisos.length > 0);
  // Cada revisão atrasada é feita uma vez dentro da semana, e a fila zera.
  const feitas = new Set();
  for (const d of dias.slice(0, 5)) for (const i of d.itens) if (i.tipo === 'revisao') feitas.add(i.temaIds[0]);
  const originais = new Set(temas.filter((t) => t.venceEm && t.venceEm <= hoje).map((t) => t.id));
  assert.ok([...originais].every((id) => feitas.has(id)), 'toda revisão atrasada entra em até 5 dias');
  assert.equal(dias[6].adiadas, 0);
  // E volta a haver tema novo na mesma semana.
  assert.ok(dias.some((d) => d.itens.some((i) => i.tipo === 'teoria')));
});

test('a fila atrasada é distribuída por prioridade: os mais fracos primeiro', () => {
  const cfg = cfgPadrao({ minutosPorDia: Array(7).fill(60) });
  const temas = temasDeTeste(4).slice(0, 4).map((t, i) => ({
    ...t, estado: 'em_revisao', venceEm: somarDias(hoje, -2), intervaloDias: 3,
    revisoes: [{ em: '2027-03-01T12:00:00Z', dia: '2027-03-01', pct: [90, 40, 70, 55][i] }],
  }));
  const plano = montarPlanoDoDia({ hoje, temas, disciplinas: disciplinasDeTeste(), cfg });
  const ordem = plano.itens.filter((i) => i.tipo === 'revisao').map((i) => i.temaIds[0]);
  assert.deepEqual(ordem, [temas[1].id, temas[3].id, temas[2].id]);
  assert.equal(plano.adiadas, 1);
});

test('reta final: todo tema estudado ganha uma recuperação, começando pelos mais fracos', () => {
  const cfg = cfgPadrao({ dataProva: somarDias(hoje, 10) });
  const temas = temasDeTeste(3).slice(0, 3).map((t, i) => ({
    ...t, estado: 'consolidado', venceEm: null, intervaloDias: 20,
    revisoes: [{ em: '2027-01-15T12:00:00Z', dia: '2027-01-15', pct: [95, 60, 80][i] }],
  }));
  const plano = montarPlanoDoDia({ hoje, temas, disciplinas: disciplinasDeTeste(), cfg });
  const revisoes = plano.itens.filter((i) => i.tipo === 'revisao');
  assert.equal(revisoes.length, 3);
  assert.equal(revisoes[0].temaIds[0], temas[1].id);
  assert.match(revisoes[0].motivo, /reta final/);
  // Depois de uma recuperação dentro da janela, o tema sai da lista.
  const feito = registrarRevisao(temas[1], { faixa: 'good' }, instanteSP(hoje, '10:00'), cfg, { fuzz: false }).tema;
  const depois = montarPlanoDoDia({ hoje: somarDias(hoje, 1), temas: [feito, temas[0], temas[2]], disciplinas: disciplinasDeTeste(), cfg });
  assert.ok(!depois.itens.some((i) => i.tipo === 'revisao' && i.temaIds[0] === temas[1].id && /reta final/.test(i.motivo)));
});

test('peso inicial: itens do grupo divididos por igual entre as disciplinas, editável', () => {
  const cfg = cfgPadrao();
  const disciplinas = disciplinasDeTeste();
  const pesos = pesosDasDisciplinas(disciplinas, cfg);
  assert.equal(pesos.get('d-ger1').peso, 25);
  assert.equal(pesos.get('d-esp1').peso, 70);
  disciplinas[0].peso = 10;
  assert.equal(pesosDasDisciplinas(disciplinas, cfg).get('d-ger1').peso, 10);
  assert.equal(pesosDasDisciplinas(disciplinas, cfg).get('d-ger1').manual, true);
});

test('prioridade = peso × (1 − domínio) × fator de cobertura; sem dados, domínio é zero', () => {
  const [d] = disciplinasDeTeste();
  const [t] = temasDeTeste(1);
  assert.deepEqual(dominioTema(t, d), { valor: 0, fonte: 'sem_dados', n: 0 });
  assert.equal(prioridadeTema(t, d, 20, 0.25).valor, 20 * 1 * 0.75);
  assert.equal(dominioTema(t, { ...d, autoavaliacao: 4 }).valor, 0.8); // autoavaliação não é medida: limite de 0,8
  const comDados = { ...t, revisoes: [{ pct: 50 }, { pct: 100 }] };
  assert.ok(Math.abs(dominioTema(comDados, d).valor - (1 * 3 + 0.5 * 2) / 5) < 1e-9);
});

test('tema novo sai da disciplina de maior prioridade e segue a ordem do edital', () => {
  const cfg = cfgPadrao();
  const plano = montarPlanoDoDia({ hoje, temas: temasDeTeste(5), disciplinas: disciplinasDeTeste(), cfg });
  const teoria = plano.itens.filter((i) => i.tipo === 'teoria');
  assert.equal(teoria.length, 2);
  assert.deepEqual(teoria.map((i) => i.temaIds[0]), ['d-esp1-t0', 'd-esp1-t1']);
  assert.match(teoria[0].motivo, /Específica Um tem peso 70/);
});

test('subtemas são as folhas; tema arquivado sai do plano', () => {
  const temas = temasDeTeste(2);
  temas.push({ ...temas[0], id: 'filho', paiId: temas[0].id, titulo: 'Subtema' });
  temas[1] = { ...temas[1], arquivado: true };
  const ids = folhasAtivas(temas).map((t) => t.id);
  assert.ok(ids.includes('filho'));
  assert.ok(!ids.includes(temas[0].id));
  assert.ok(!ids.includes(temas[1].id));
});

test('item fixado em outro dia não entra hoje; fixados atrasados são redistribuídos', () => {
  const cfg = cfgPadrao({ minutosPorDia: Array(7).fill(30) });
  const temas = temasDeTeste(3).map((t, i) => (i === 0 ? { ...t, estado: 'em_revisao', venceEm: hoje, intervaloDias: 2 } : t));
  const amanha = somarDias(hoje, 1);
  const agenda = [{ id: 'a1', data: amanha, tipo: 'revisao', temaIds: [temas[0].id], minutos: 15 }];
  const planoHoje = montarPlanoDoDia({ hoje, temas, disciplinas: disciplinasDeTeste(), cfg, agenda });
  assert.ok(!planoHoje.itens.some((i) => i.tipo === 'revisao'));
  const planoAmanha = montarPlanoDoDia({ hoje, dia: amanha, temas, disciplinas: disciplinasDeTeste(), cfg, agenda });
  assert.equal(planoAmanha.itens[0].fixado, true);

  const atrasados = [
    { id: 'p1', data: somarDias(hoje, -3), tipo: 'teoria', temaIds: ['x'], minutos: 20 },
    { id: 'p2', data: somarDias(hoje, -2), tipo: 'teoria', temaIds: ['y'], minutos: 20 },
  ];
  const mudancas = redistribuirFixados({ agenda: atrasados, hoje, cfg });
  assert.deepEqual(mudancas.map((m) => m.para), [hoje, amanha]); // 30 min por dia: um em cada
});

test('carga de revisões dos próximos 30 dias: vencidas contam em hoje', () => {
  const cfg = cfgPadrao();
  const temas = temasDeTeste(2).map((t, i) => ({ ...t, estado: 'em_revisao', venceEm: somarDias(hoje, [-4, 0, 3, 3, 29, 45][i]) }));
  const carga = cargaDeRevisoes({ temas, hoje, dias: 30, cfg });
  assert.equal(carga.length, 30);
  assert.equal(carga[0].revisoes, 2);
  assert.equal(carga[3].revisoes, 2);
  assert.equal(carga[29].revisoes, 1);
  assert.equal(carga.reduce((s, d) => s + d.revisoes, 0), 5);
});
