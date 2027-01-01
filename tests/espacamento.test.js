import test from 'node:test';
import assert from 'node:assert/strict';
import { fracaoTeto, tetoIntervalo, limitarIntervalo, horizonte } from '../app/js/core/espacamento.js';
import { revisarCartao, notaDePercentual, notaDeQuestao, NOTA } from '../app/js/core/fsrs.js';
import { somarDias, diffDias } from '../app/js/core/tempo.js';
import { cfgPadrao } from './ajuda.js';

const cfg = cfgPadrao();

test('teto: 20% com 30 dias até a prova', () => {
  assert.equal(fracaoTeto(30, cfg), 0.2);
  assert.equal(tetoIntervalo(30, cfg), 6);
});

test('teto: 10% com 365 dias', () => {
  assert.equal(fracaoTeto(365, cfg), 0.1);
  assert.equal(tetoIntervalo(365, cfg), 36);
  assert.equal(tetoIntervalo(1000, cfg), 100);
});

test('teto: valor intermediário com 180 dias', () => {
  const f = fracaoTeto(180, cfg);
  assert.ok(f > 0.1 && f < 0.2, `fração ${f}`);
  assert.ok(Math.abs(f - (0.2 - (150 / 335) * 0.1)) < 1e-12);
  assert.equal(tetoIntervalo(180, cfg), 27);
});

test('teto: cresce de forma monótona com o prazo e nunca fica abaixo de 1 dia', () => {
  let anterior = 0;
  for (let d = 0; d <= 800; d++) {
    const t = tetoIntervalo(d, cfg);
    assert.ok(t >= 1, `teto ${t} com ${d} dias`);
    assert.ok(t >= anterior, `teto caiu de ${anterior} para ${t} com ${d} dias`);
    anterior = t;
  }
  assert.equal(tetoIntervalo(2, cfg), 1);
});

test('intervalo limitado: nunca abaixo de 1 dia nem depois da prova', () => {
  const hoje = '2027-03-01';
  for (const diasAteProva of [1, 2, 3, 7, 30, 90, 180, 365, 700]) {
    const c = cfgPadrao({ dataProva: somarDias(hoje, diasAteProva) });
    for (const proposto of [0, 0.3, 1, 5, 40, 400, 5000]) {
      const r = limitarIntervalo(proposto, hoje, c);
      assert.ok(r.dias >= 1, `intervalo ${r.dias}`);
      assert.ok(r.dias <= diasAteProva, `intervalo ${r.dias} passa da prova em ${diasAteProva} dias`);
      assert.ok(r.dias <= tetoIntervalo(diasAteProva, c));
    }
  }
});

test('com a prova hoje ou no passado não há novo agendamento', () => {
  assert.equal(limitarIntervalo(10, '2027-03-01', cfgPadrao({ dataProva: '2027-03-01' })).dias, null);
  assert.equal(limitarIntervalo(10, '2027-03-01', cfgPadrao({ dataProva: '2027-02-01' })).dias, null);
});

test('sem data de prova vale o horizonte móvel de 180 dias, marcado como provisório', () => {
  const h = horizonte('2027-03-01', cfg);
  assert.deepEqual(h, { dias: 180, temData: false });
  assert.equal(limitarIntervalo(400, '2027-03-01', cfg).dias, 27);
});

test('FSRS: o vencimento respeita o teto e a data da prova, mesmo com fuzz', () => {
  const hoje = '2027-03-01';
  const agora = new Date('2027-03-01T15:00:00Z');
  for (const diasAteProva of [3, 30, 180, 365]) {
    const c = cfgPadrao({ dataProva: somarDias(hoje, diasAteProva) });
    const teto = tetoIntervalo(diasAteProva, c);
    for (let rodada = 0; rodada < 20; rodada++) {
      let cartao = null;
      let dia = hoje;
      let instante = agora;
      for (let i = 0; i < 8; i++) {
        const r = revisarCartao(cartao, NOTA.EASY, instante, c, { hoje: dia });
        if (r.venceEm == null) break;
        const intervalo = diffDias(dia, r.venceEm);
        assert.ok(intervalo >= 1);
        assert.ok(intervalo <= tetoIntervalo(diffDias(dia, c.dataProva), c), `intervalo ${intervalo} acima do teto`);
        assert.ok(r.venceEm <= c.dataProva, 'vencimento depois da prova');
        assert.ok(intervalo <= Math.max(teto, 1));
        cartao = r.cartao;
        dia = r.venceEm;
        instante = new Date(instante.getTime() + intervalo * 86_400_000);
      }
    }
  }
});

test('FSRS: usa retenção 0,9 e intervalos em dias; Again volta em 1 dia', () => {
  const r = revisarCartao(null, NOTA.AGAIN, new Date('2027-03-01T15:00:00Z'), cfg, { fuzz: false });
  assert.equal(r.intervaloDias, 1);
  assert.equal(r.venceEm, '2027-03-02');
  const bom = revisarCartao(null, NOTA.GOOD, new Date('2027-03-01T15:00:00Z'), cfg, { fuzz: false });
  assert.ok(bom.intervaloDias > 1);
  assert.equal(typeof bom.cartao.due, 'string');
});

test('conversão de desempenho para nota FSRS', () => {
  assert.equal(notaDePercentual(59.9, cfg), NOTA.AGAIN);
  assert.equal(notaDePercentual(60, cfg), NOTA.HARD);
  assert.equal(notaDePercentual(74, cfg), NOTA.HARD);
  assert.equal(notaDePercentual(75, cfg), NOTA.GOOD);
  assert.equal(notaDePercentual(89, cfg), NOTA.GOOD);
  assert.equal(notaDePercentual(90, cfg), NOTA.EASY);
  assert.equal(notaDeQuestao({ acertou: false, confianca: 'certeza' }), NOTA.AGAIN);
  assert.equal(notaDeQuestao({ acertou: true, confianca: 'chute' }), NOTA.HARD);
  assert.equal(notaDeQuestao({ acertou: true, confianca: 'duvida' }), NOTA.HARD);
  assert.equal(notaDeQuestao({ acertou: true, confianca: 'certeza' }), NOTA.GOOD);
});
