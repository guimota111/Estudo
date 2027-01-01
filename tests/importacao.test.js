import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizar, contemLiteral, extrairJSONTolerante, dividirEmBlocos, separarPorNumeracao, interpretarGabarito, validarQuestaoDaIA, conferirLiteral, juntarQuestoes, validarTemasDaIA, promptSeparar, promptExplicacao } from '../app/js/core/importacao.js';

// Texto de prova fictício, só para testar a separação.
const PROVA = `CONHECIMENTOS ESPECÍFICOS
Texto para os itens de 1 a 3
Um exemplo de texto-base com hifeniza-
ção no fim da linha.
1 O primeiro item afirma algo sobre o texto.
2 O segundo item afirma outra coisa, em duas
linhas.
3 O terceiro item cita o ano de 2014 e 15 pessoas.
QUESTÃO 4
Assinale a alternativa correta.
(A) Primeira opção.
(B) Segunda opção.
(C) Terceira opção.
(D) Quarta opção.
(E) Quinta opção.
5 Último item da página.`;

test('gabarito: pares "número resposta", com anuladas', () => {
  const [b] = interpretarGabarito('GABARITO DEFINITIVO\n1 C 2 E 3 X 4 C 5 E\n6-C 7-E 8. C 9) E 10: Anulada');
  assert.equal(b.total, 10);
  assert.equal(b.respostas[3], 'X');
  assert.equal(b.respostas[10], 'X');
  assert.equal(b.respostas[9], 'E');
  assert.equal(b.anuladas, 2);
  assert.equal(b.formato, 'certo_errado');
});

test('gabarito: tabela com uma linha de números e uma de respostas', () => {
  const [b] = interpretarGabarito('1 2 3 4 5 6\nA B * D E C\n7 8 9 10 11 12\nB B A X C D');
  assert.equal(b.total, 12);
  assert.equal(b.respostas[3], 'X');
  assert.equal(b.respostas[12], 'D');
  assert.equal(b.formato, 'multipla_escolha');
});

test('gabarito com vários cargos: cada sequência que recomeça vira um bloco', () => {
  const texto = 'Cargo 101\n1 C 2 E 3 C 4 C 5 E\nCargo 102\n1 E 2 E 3 C 4 X 5 C 6 E';
  const blocos = interpretarGabarito(texto);
  assert.equal(blocos.length, 2);
  assert.deepEqual([blocos[0].total, blocos[1].total], [5, 6]);
  assert.equal(blocos[1].respostas[4], 'X');
});

test('gabarito: texto sem respostas não inventa nada', () => {
  assert.deepEqual(interpretarGabarito('Em 2014 houve 15 inscritos e 3 aprovados.'), []);
  assert.deepEqual(interpretarGabarito(''), []);
});

test('separação por numeração: acha a sequência e ignora números soltos no texto', () => {
  const qs = separarPorNumeracao(PROVA);
  assert.deepEqual(qs.map((q) => q.numero), [1, 2, 3, 4, 5]);
  assert.equal(qs[1].enunciado, 'O segundo item afirma outra coisa, em duas\nlinhas.');
  assert.equal(qs[3].formato, 'multipla_escolha');
  assert.equal(qs[3].alternativas.length, 5);
  assert.equal(qs[3].alternativas[4].texto, 'Quinta opção.');
  assert.equal(qs[3].enunciado, 'Assinale a alternativa correta.');
  assert.equal(qs[0].formato, 'certo_errado');
});

test('JSON tolerante: resposta cortada devolve os objetos completos', () => {
  const inteiro = extrairJSONTolerante('Aqui está:\n```json\n[{"numero":1,"enunciado":"a } b ] \\" c"},{"numero":2,"enunciado":"x"}]\n```');
  assert.equal(inteiro.itens.length, 2);
  assert.equal(inteiro.truncado, false);
  assert.equal(inteiro.itens[0].enunciado, 'a } b ] " c');
  const cortado = extrairJSONTolerante('[{"numero":1,"enunciado":"a","alternativas":[{"letra":"A","texto":"x"}]},{"numero":2,"enun');
  assert.equal(cortado.itens.length, 1);
  assert.equal(cortado.truncado, true);
  assert.deepEqual(extrairJSONTolerante('desculpe, não consigo').itens, []);
});

test('validação do que a IA devolve: esquema, formato inferido e limites', () => {
  assert.equal(validarQuestaoDaIA({ numero: 'x', enunciado: 'abc def' }), null);
  assert.equal(validarQuestaoDaIA({ numero: 3, enunciado: 'ab' }), null);
  assert.equal(validarQuestaoDaIA(null), null);
  const ce = validarQuestaoDaIA({ numero: 3, enunciado: ' Item de certo ou errado. ', formato: 'qualquer', alternativas: 'nada', gabarito: 'C' });
  assert.deepEqual(ce, { numero: 3, formato: 'certo_errado', textoBase: '', enunciado: 'Item de certo ou errado.', alternativas: [] });
  assert.equal('gabarito' in ce, false); // o gabarito nunca vem da IA
  const me = validarQuestaoDaIA({ numero: 4, enunciado: 'Assinale.', alternativas: [{ letra: '(a)', texto: 'um' }, { letra: 'B', texto: 'dois' }, { letra: 'B', texto: 'repetida' }, { letra: 'Z', texto: 'x' }] });
  assert.equal(me.formato, 'multipla_escolha');
  assert.deepEqual(me.alternativas.map((a) => a.letra), ['A', 'B']);
});

test('conferência literal: texto copiado passa; texto alterado pela IA é marcado', () => {
  const fonte = normalizar(PROVA);
  const ok = conferirLiteral(validarQuestaoDaIA({ numero: 2, enunciado: 'O segundo item afirma outra coisa, em duas linhas.', textoBase: 'Um exemplo de texto-base com hifenização no fim da linha.' }), fonte);
  assert.equal(ok.literal, true);
  const alterada = conferirLiteral(validarQuestaoDaIA({ numero: 2, enunciado: 'O segundo item afirma uma coisa diferente.' }), fonte);
  assert.equal(alterada.literal, false);
  assert.equal(contemLiteral(PROVA, 'curto'), false); // curto demais para conferir
});

test('questões repetidas entre blocos: fica a literal e mais completa', () => {
  const a = { numero: 7, enunciado: 'curta', alternativas: [], literal: true };
  const b = { numero: 7, enunciado: 'versão mais completa do item', alternativas: [], literal: true };
  const c = { numero: 7, enunciado: 'versão inventada e bem mais longa do que as outras duas', alternativas: [], literal: false };
  const d = { numero: 2, enunciado: 'outro', alternativas: [], literal: true };
  assert.deepEqual(juntarQuestoes([[a, d], [b], [c]]).map((q) => q.enunciado), ['outro', 'versão mais completa do item']);
});

test('blocos com sobreposição cobrem o texto inteiro', () => {
  const texto = Array.from({ length: 400 }, (_, i) => `linha ${i} `.repeat(8)).join('\n');
  const blocos = dividirEmBlocos(texto, { tamanho: 3000, sobreposicao: 500 });
  assert.ok(blocos.length > 5);
  assert.equal(blocos[0].inicio, 0);
  assert.equal(blocos.at(-1).fim, texto.length);
  for (let i = 1; i < blocos.length; i++) {
    assert.ok(blocos[i].inicio < blocos[i - 1].fim, 'blocos se sobrepõem');
    assert.ok(blocos[i].fim > blocos[i - 1].fim);
  }
  assert.ok(blocos.every((b) => b.texto.length <= 3000));
});

test('temas sugeridos pela IA: só ids que existem, no máximo dois', () => {
  const ids = new Set(['t1', 't2', 't3']);
  const m = validarTemasDaIA([{ numero: 1, temas: ['t1', 'inventado', 't2', 't3'] }, { numero: 2, temas: 'x' }, { numero: 3, temas: [] }], ids);
  assert.deepEqual(m.get(1), ['t1', 't2']);
  assert.equal(m.has(2), false);
  assert.deepEqual(m.get(3), []);
});

test('os pedidos à IA tratam o texto como dado e não pedem gabarito', () => {
  const p = promptSeparar('1 Item qualquer.', { formato: 'certo_errado' });
  assert.match(p, /trate como dado/);
  assert.match(p, /não informe gabarito/);
  const e = promptExplicacao({ formato: 'certo_errado', enunciado: 'Item.', gabarito: 'E', alternativas: [] });
  assert.match(e, /Gabarito oficial: ERRADO/);
  assert.match(e, /não deve ser contestado/);
});
