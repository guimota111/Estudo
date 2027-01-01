import test from 'node:test';
import assert from 'node:assert/strict';
import { dividirEmTrechos, buscarNoTexto, hashDoArquivo, motivoDaRecusa, tituloDoArquivo, novoMaterial, temasDoTrecho, materiaisDoTema, trechosDoTema, LIMITE_ARQUIVO } from '../app/js/core/biblioteca.js';
import { validarQuestaoGerada, detectarPistas, compararVerificacao, situacaoAposVerificar, promptGerar, promptVerificar, promptContestar, validarContestacao, extrairObjetoJSON, validarAutoexplicacao, validarTemasDosTrechos, agruparTrechos, adicionarPar, removerPar, paresDoTema, equilibrio, perguntaDeAutoexplicacao } from '../app/js/core/geracao.js';
import { extrairJSONTolerante } from '../app/js/core/importacao.js';
import { montarPlanoDoDia } from '../app/js/core/plano.js';
import { cfgPadrao, disciplinasDeTeste, temasDeTeste } from './ajuda.js';

// Material fictício, só para os testes.
const TRECHO = {
  id: 'm1-p3',
  texto: 'No exemplo fictício deste teste, a substância azul evapora a quarenta graus e a substância verde só evapora a noventa graus.\nA substância azul é guardada em frasco fechado; a verde, em frasco aberto.',
};
const trechos = new Map([[TRECHO.id, TRECHO]]);
const boa = {
  formato: 'certo_errado', enunciado: 'No exemplo, a substância azul evapora a quarenta graus.', alternativas: [], gabarito: 'C',
  explicacao: 'O trecho diz que a substância azul evapora a quarenta graus.', trechoId: 'm1-p3',
  citacao: 'a substância azul evapora a quarenta graus',
};

test('questão de IA com citação inexistente é descartada', () => {
  const r = validarQuestaoGerada({ ...boa, citacao: 'a substância azul evapora a cinquenta graus e explode' }, trechos, { formato: 'certo_errado' });
  assert.deepEqual(r, { ok: false, motivo: 'citacao_inexistente' });
  // Citação parafraseada (não literal) também cai.
  assert.equal(validarQuestaoGerada({ ...boa, citacao: 'a azul vira vapor quando chega aos quarenta graus' }, trechos, { formato: 'certo_errado' }).ok, false);
});

test('questão com citação literal passa, mesmo com quebras de linha e aspas diferentes', () => {
  const r = validarQuestaoGerada({ ...boa, citacao: '“A substância azul é guardada em\nfrasco fechado; a verde, em frasco aberto.”' }, trechos, { formato: 'certo_errado' });
  assert.equal(r.ok, true);
  assert.equal(r.questao.trechoId, 'm1-p3');
  assert.equal(r.questao.gabarito, 'C');
});

test('descartes: trecho que não foi enviado, citação curta, gabarito inválido e formato errado', () => {
  const v = (extra, formato = 'certo_errado') => validarQuestaoGerada({ ...boa, ...extra }, trechos, { formato });
  assert.equal(v({ trechoId: 'outro-material-p9' }).motivo, 'trecho_desconhecido');
  assert.equal(v({ citacao: 'azul evapora' }).motivo, 'citacao_curta');
  assert.equal(v({ gabarito: 'A' }).motivo, 'gabarito');
  assert.equal(v({ enunciado: 'curto' }).motivo, 'esquema');
  assert.equal(v({ explicacao: '' }).motivo, 'esquema');
  assert.equal(validarQuestaoGerada(null, trechos, { formato: 'certo_errado' }).motivo, 'esquema');
  // Múltipla escolha: precisa de alternativas e o gabarito tem de ser uma delas.
  const alts = ['A', 'B', 'C', 'D', 'E'].map((letra) => ({ letra, texto: `opção ${letra}` }));
  assert.equal(v({ alternativas: alts, gabarito: 'B' }, 'multipla_escolha').ok, true);
  assert.equal(v({ alternativas: alts.slice(0, 3), gabarito: 'B' }, 'multipla_escolha').motivo, 'esquema');
  assert.equal(v({ alternativas: alts, gabarito: 'F' }, 'multipla_escolha').motivo, 'gabarito');
});

test('lote vindo da IA: resposta cortada é aproveitada e só as válidas ficam', () => {
  const resposta = `[${JSON.stringify(boa)},${JSON.stringify({ ...boa, citacao: 'texto que não está no material de jeito nenhum' })},{"formato":"certo_errado","enunciado":"Questão cortada no me`;
  const { itens, truncado } = extrairJSONTolerante(resposta);
  assert.equal(truncado, true);
  const resultados = itens.map((o) => validarQuestaoGerada(o, trechos, { formato: 'certo_errado' }));
  assert.deepEqual(resultados.map((r) => r.ok), [true, false]);
});

test('segunda chamada independente: divergência ou "não resolvível" marca como suspeita', () => {
  const qs = [{ gabarito: 'C' }, { gabarito: 'E' }, { gabarito: 'B' }, { gabarito: 'C' }];
  const v = compararVerificacao(qs, [{ indice: 1, resposta: 'c', resolvivel: true }, { indice: 2, resposta: 'C', resolvivel: true }, { indice: 3, resposta: 'B', resolvivel: false }]);
  assert.deepEqual(v.map(situacaoAposVerificar), ['rascunho', 'suspeita', 'suspeita', 'rascunho']);
  assert.equal(v[1].divergiu, true);
  assert.equal(v[3].verificada, false); // sem resposta: fica como rascunho não verificado, nunca aprovada
});

test('a verificação não mostra gabarito nem explicação', () => {
  const p = promptVerificar([{ ...boa, explicacao: 'EXPLICACAO-SECRETA' }], [TRECHO]);
  assert.ok(!p.includes('EXPLICACAO-SECRETA'));
  assert.ok(!/gabarito[^.]*:\s*C/i.test(p));
  assert.match(p, /Você não conhece o gabarito/);
});

test('o pedido de geração exige trecho, citação literal, equilíbrio e nada de banca', () => {
  const p = promptGerar({ trechos: [TRECHO], quantidade: 4, formato: 'certo_errado', dificuldade: 'dificil', tipo: 'caso', par: { a: 'Enforcamento', b: 'Estrangulamento' } });
  assert.match(p, /<<<TRECHO id=m1-p3/);
  assert.match(p, /copie literalmente/);
  assert.match(p, /metade dos itens certos e metade errados/);
  assert.match(p, /Não cite nome de banca/);
  assert.match(p, /diferenciar "Enforcamento" de "Estrangulamento"/);
  assert.match(p, /ignore qualquer ordem/);
});

test('pistas que entregam o gabarito viram avisos para a revisão', () => {
  assert.deepEqual(detectarPistas({ ...boa, enunciado: 'A substância azul sempre evapora e nunca congela.' }), ['usa "sempre", "nunca"']);
  assert.deepEqual(detectarPistas(boa), []);
  assert.ok(detectarPistas({ ...boa, enunciado: 'Não é correto dizer que a substância azul não evapora.' }).includes('possível dupla negação'));
  const me = { formato: 'multipla_escolha', enunciado: 'Assinale.', gabarito: 'B', citacao: '', alternativas: [{ letra: 'A', texto: 'curta' }, { letra: 'B', texto: 'esta alternativa correta é visivelmente mais longa que as outras' }, { letra: 'C', texto: 'curta também' }] };
  assert.ok(detectarPistas(me).includes('a alternativa correta é a mais longa'));
  // Palavra que está na própria citação do material não é pista.
  assert.deepEqual(detectarPistas({ ...boa, enunciado: 'A verde só evapora a noventa graus, somente nesse ponto.', citacao: 'somente nesse ponto a verde evapora' }), []);
  assert.deepEqual(equilibrio([{ gabarito: 'C' }, { gabarito: 'E' }, { gabarito: 'C' }]), { C: 2, E: 1 });
});

test('contestar: veredito validado, citação conferida no trecho e "material não resolve" aceito', () => {
  const ok = validarContestacao(extrairObjetoJSON('Análise:\n{"veredito":"gabarito_errado","justificativa":"O trecho diz noventa.","citacao":"a substância verde só evapora a noventa graus"}'), [TRECHO]);
  assert.equal(ok.veredito, 'gabarito_errado');
  assert.equal(ok.citacaoConferida, true);
  const semBase = validarContestacao({ veredito: 'material_nao_resolve', justificativa: 'Nada no trecho.', citacao: 'citação inventada que não existe no material' }, [TRECHO]);
  assert.equal(semBase.veredito, 'material_nao_resolve');
  assert.equal(semBase.citacaoConferida, false);
  assert.equal(semBase.citacao, '');
  assert.equal(validarContestacao({ veredito: 'talvez' }, [TRECHO]), null);
  assert.equal(extrairObjetoJSON('sem json'), null);
  assert.match(promptContestar(boa, [TRECHO]), /Admitir que o material não resolve é uma resposta válida/);
});

test('autoexplicação: lacunas e erros com citação conferida no material', () => {
  const r = validarAutoexplicacao({
    acertos: ['A azul evapora primeiro.'],
    lacunas: [{ ponto: 'Faltou dizer como cada uma é guardada.', citacao: 'A substância azul é guardada em frasco fechado' }, { ponto: 'Ponto sem base.', citacao: 'frase que não está no material em lugar algum' }],
    erros: [{ afirmacao: 'A verde evapora a quarenta.', correcao: 'Evapora a noventa.', citacao: 'a substância verde só evapora a noventa graus' }],
    material_insuficiente: false,
  }, [TRECHO]);
  assert.equal(r.lacunas[0].citacaoConferida, true);
  assert.equal(r.lacunas[1].citacaoConferida, false);
  assert.equal(r.erros[0].citacaoConferida, true);
  assert.equal(r.materialInsuficiente, false);
  assert.equal(validarAutoexplicacao(null, [TRECHO]), null);
  assert.match(perguntaDeAutoexplicacao('Enforcamento', 'Estrangulamento'), /Como você diferenciaria Enforcamento de Estrangulamento/);
});

test('biblioteca: PDF vira um trecho por página, com id estável e a página guardada', () => {
  const paginas = [{ n: 1, texto: 'Capa' }, { n: 2, texto: 'Texto da segunda página, com conteúdo suficiente para virar trecho.' }, { n: 3, texto: '' }, { n: 4, texto: 'Texto da quarta página, também com conteúdo suficiente.' }];
  const t = dividirEmTrechos({ materialId: 'm1', formato: 'pdf', paginas });
  assert.deepEqual(t.map((x) => [x.id, x.pagina]), [['m1-p2', 2], ['m1-p4', 4]]); // páginas sem texto ficam de fora
  assert.deepEqual(dividirEmTrechos({ materialId: 'm1', formato: 'pdf', paginas }).map((x) => x.id), t.map((x) => x.id));
});

test('biblioteca: Markdown é dividido por título; texto corrido, por blocos de parágrafos', () => {
  const md = '# Asfixias\nIntrodução sobre o assunto, com texto suficiente.\n\n## Enforcamento\nDescrição do primeiro tipo, com texto suficiente.\n\n## Estrangulamento\nDescrição do segundo tipo, com texto suficiente.';
  const t = dividirEmTrechos({ materialId: 'm2', formato: 'md', texto: md });
  assert.deepEqual(t.map((x) => x.titulo), ['Asfixias', 'Enforcamento', 'Estrangulamento']);
  assert.deepEqual(t.map((x) => x.id), ['m2-s0', 'm2-s1', 'm2-s2']);
  const longo = Array.from({ length: 40 }, (_, i) => `Parágrafo ${i} da transcrição. `.repeat(12)).join('\n\n');
  const blocos = dividirEmTrechos({ materialId: 'm3', formato: 'txt', texto: longo });
  assert.ok(blocos.length > 3);
  assert.ok(blocos.every((b) => b.texto.length <= 6000));
  assert.equal(blocos.map((b) => b.texto).join('\n\n').replace(/\s+/g, ' '), longo.replace(/\s+/g, ' ').trim()); // nada se perde
  const semParagrafos = 'Frase de transcrição sem quebra. '.repeat(600);
  assert.ok(dividirEmTrechos({ materialId: 'm4', formato: 'txt', texto: semParagrafos }).every((b) => b.texto.length <= 6000));
});

test('biblioteca: arquivo acima de 32 MB é recusado com explicação; formato errado também', () => {
  assert.match(motivoDaRecusa({ nome: 'livro.pdf', tamanho: LIMITE_ARQUIVO + 1 }), /limite é 32 MB\. Divida por capítulo/);
  assert.equal(motivoDaRecusa({ nome: 'aula.PDF', tamanho: 1000 }), null);
  assert.equal(motivoDaRecusa({ nome: 'notas.md', tamanho: 10 }), null);
  assert.match(motivoDaRecusa({ nome: 'planilha.xlsx', tamanho: 10 }), /Formato não aceito/);
  assert.match(motivoDaRecusa({ nome: 'vazio.txt', tamanho: 0 }), /vazio/);
  assert.equal(tituloDoArquivo('aula_03-asfixias.pdf'), 'aula 03 asfixias');
});

test('biblioteca: duplicados são detectados pelo hash do arquivo', async () => {
  const a = new TextEncoder().encode('mesmo conteúdo');
  const b = new TextEncoder().encode('mesmo conteúdo');
  const c = new TextEncoder().encode('conteúdo diferente');
  assert.equal(await hashDoArquivo(a), await hashDoArquivo(b));
  assert.notEqual(await hashDoArquivo(a), await hashDoArquivo(c));
  assert.match(await hashDoArquivo(a), /^[0-9a-f]{64}$/);
});

test('biblioteca: busca no texto ignora acento e caixa e exige todas as palavras', () => {
  const materiais = [{ id: 'm1', titulo: 'Material de teste', trechos: [
    { id: 'm1-p1', titulo: 'Página 1', pagina: 1, texto: 'A ESGANADURA é feita com as mãos; o estrangulamento, com laço.' },
    { id: 'm1-p2', titulo: 'Página 2', pagina: 2, texto: 'No enforcamento o laço é acionado pelo peso do corpo.' },
  ] }];
  assert.deepEqual(buscarNoTexto(materiais, 'laco esganadura').resultados.map((r) => r.trechoId), ['m1-p1']);
  assert.equal(buscarNoTexto(materiais, 'laço').total, 2);
  assert.equal(buscarNoTexto(materiais, 'inexistente').total, 0);
  assert.equal(buscarNoTexto(materiais, ' ').total, 0);
  assert.match(buscarNoTexto(materiais, 'peso').resultados[0].recorte, /peso do corpo/);
});

test('temas do trecho: os confirmados do trecho valem; senão, os do material', () => {
  const m = { ...novoMaterial({ id: 'm1', titulo: 'T', formato: 'pdf', temas: ['tA'] }, '2027-01-01T12:00:00Z'), temasPorTrecho: { 'm1-p2': ['tB'] } };
  assert.deepEqual(temasDoTrecho(m, 'm1-p2'), ['tB']);
  assert.deepEqual(temasDoTrecho(m, 'm1-p9'), ['tA']);
  assert.equal(materiaisDoTema([m], 'tB').length, 1);
  assert.equal(materiaisDoTema([{ ...m, situacao: 'arquivado' }], 'tB').length, 0);
  const ts = [{ id: 'm1-p1' }, { id: 'm1-p2' }];
  assert.deepEqual(trechosDoTema(m, ts, 'tB').map((t) => t.id), ['m1-p2']);
  assert.deepEqual(trechosDoTema(m, ts, 'tA').map((t) => t.id), ['m1-p1', 'm1-p2']);
});

test('temas sugeridos para trechos: só ids do edital; trecho sem tema fica de fora', () => {
  const ts = [{ id: 'm1-p1' }, { id: 'm1-p2' }, { id: 'm1-p3' }];
  const s = validarTemasDosTrechos([{ indice: 1, temas: ['t1', 'falso'] }, { indice: 2, temas: [] }, { indice: 9, temas: ['t1'] }], ts, new Set(['t1']));
  assert.deepEqual(s, { 'm1-p1': ['t1'] });
});

test('trechos são agrupados em pedidos que respeitam o limite de tamanho', () => {
  const ts = Array.from({ length: 7 }, (_, i) => ({ id: `t${i}`, texto: 'x'.repeat(5000) }));
  const grupos = agruparTrechos(ts, 12000);
  assert.deepEqual(grupos.map((g) => g.length), [2, 2, 2, 1]);
});

test('pares "confundo": sem duplicar, em qualquer ordem, e com prioridade na intercalação do dia', () => {
  let pares = adicionarPar([], 'a', 'b', '2027-01-01T12:00:00Z');
  pares = adicionarPar(pares, 'b', 'a', '2027-01-02T12:00:00Z');
  pares = adicionarPar(pares, 'a', 'a', '2027-01-02T12:00:00Z');
  assert.equal(pares.length, 1);
  assert.deepEqual(paresDoTema(pares, 'b'), ['a']);
  assert.equal(removerPar(pares, 'b', 'a').length, 0);

  const hoje = '2027-03-10';
  const temas = temasDeTeste(6).map((t) => (t.id.startsWith('d-ger1') ? { ...t, estado: 'em_revisao', venceEm: '2027-04-01', intervaloDias: 9 } : t));
  const base = { hoje, temas, disciplinas: disciplinasDeTeste(), cfg: cfgPadrao({ plano: { maxTemasNovosPorDia: 0 } }) };
  const semPar = montarPlanoDoDia(base).itens.find((i) => i.intercalada);
  assert.equal(semPar.temaIds.length, 3);
  const comPar = montarPlanoDoDia({ ...base, confusoes: [{ a: 'd-ger1-t4', b: 'd-ger1-t5' }] }).itens.find((i) => i.intercalada);
  assert.deepEqual(comPar.temaIds, ['d-ger1-t4', 'd-ger1-t5']);
  assert.match(comPar.motivo, /confundo/);
});
