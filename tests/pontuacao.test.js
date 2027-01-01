import test from 'node:test';
import assert from 'node:assert/strict';
import { notaLiquida, valorDoItem, chanceMinimaParaResponder, notaDiscursiva } from '../app/js/core/pontuacao.js';
import { cfgPadrao } from './ajuda.js';

const cfg = cfgPadrao();

test('nota líquida: 80 acertos, 20 erros, 20 em branco e nenhuma anulada = 60 pontos', () => {
  const r = notaLiquida({ acertos: 80, erros: 20, brancos: 20, anuladas: 0 }, cfg.prova);
  assert.equal(r.nota, 60);
  assert.equal(r.valorItem, 1);
  assert.equal(r.eliminado, false);
});

test('itens anulados aumentam o valor de cada item: 120 ÷ (120 − anulados)', () => {
  assert.equal(valorDoItem(cfg.prova, 20), 1.2);
  const r = notaLiquida({ acertos: 60, erros: 20, brancos: 20, anuladas: 20 }, cfg.prova);
  assert.ok(Math.abs(r.nota - 48) < 1e-9);
});

test('eliminação abaixo de 36 pontos', () => {
  assert.equal(notaLiquida({ acertos: 60, erros: 25, brancos: 35 }, cfg.prova).eliminado, true); // 35
  assert.equal(notaLiquida({ acertos: 60, erros: 24, brancos: 36 }, cfg.prova).eliminado, false); // 36
});

test('em certo/errado com desconto igual, responder só compensa acima de 50%', () => {
  assert.equal(chanceMinimaParaResponder(cfg.prova), 0.5);
  assert.equal(chanceMinimaParaResponder({ ...cfg.prova, descontoErro: 0 }), 0);
});

test('o formato é configurável: múltipla escolha sem desconto', () => {
  const prova = { ...cfg.prova, formato: 'multipla_escolha', itens: 80, pontosTotal: 100, descontoErro: 0, minimoObjetiva: 50 };
  const r = notaLiquida({ acertos: 40, erros: 40 }, prova);
  assert.equal(r.nota, 50);
  assert.equal(r.eliminado, false);
});

test('discursiva: critérios 1+3+3+3 e desconto por erros de português', () => {
  const r = notaDiscursiva({ criterios: { tema: 1, argumentacao: 2.5, coerencia: 2, critica: 2 }, erros: 6, linhas: 30 }, cfg.discursiva);
  assert.equal(r.conteudo, 7.5);
  assert.ok(Math.abs(r.nota - 7.1) < 1e-9); // 7,5 − (6 ÷ 30) × 2
  assert.equal(r.eliminado, false);
  assert.equal(notaDiscursiva({ criterios: { tema: 9 }, erros: 0, linhas: 30 }, cfg.discursiva).conteudo, 1); // respeita o máximo do critério
  assert.equal(notaDiscursiva({ criterios: {}, erros: 50, linhas: 10 }, cfg.discursiva).nota, 0);
});
