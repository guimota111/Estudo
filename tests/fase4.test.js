import test from 'node:test';
import assert from 'node:assert/strict';
import { simuladoDeCaderno, montarSimulado, novoSimulado, responderSimulado, corrigirSimulado, tempoRestanteMin, tentativasDoSimulado, registroDoSimulado } from '../app/js/core/simulado.js';
import { contarLinhas, cortarNoLimite, validarCorrecaoDaIA, notaDaCorrecao, promptCorrigirDiscursiva } from '../app/js/core/discursiva.js';
import { estruturarPorNumeracao, validarArvoreDaIA, comIds, folhasComCaminho, correspondenciaPorTitulo, validarCorrespondencia, planejarTroca, fundirHistoricos, mapaDeSubstituicao, reescreverIds, promptCorresponder } from '../app/js/core/troca.js';
import { novaQuestao, registrarTentativaNaQuestao } from '../app/js/core/questoes.js';
import { documentosDoEdital } from '../app/js/core/edital.js';
import { registrarRevisao } from '../app/js/core/estados.js';
import { agruparAcerto } from '../app/js/core/acerto.js';
import { instanteSP } from '../app/js/core/tempo.js';
import { cfgPadrao, disciplinasDeTeste, temasDeTeste } from './ajuda.js';

const cfg = cfgPadrao();
const agora = instanteSP('2027-03-10', '09:00');
const questao = (id, tema, extra = {}) => ({ ...novaQuestao({ id, cadernoId: 'c1', origem: 'prova_real', formato: 'certo_errado', enunciado: `Item ${id}`, gabarito: 'C', situacao: 'aprovada', temas: [tema] }, agora), ...extra });

test('simulado completo: 80 acertos, 20 erros, 20 em branco e nenhuma anulada = 60 pontos', () => {
  const qs = Array.from({ length: 120 }, (_, i) => questao(`q${i}`, 'd-esp1-t0', { numero: i + 1 }));
  const montado = simuladoDeCaderno(qs, 'c1');
  assert.equal(montado.ids.length, 120);
  let sim = novoSimulado({ id: 's1', ids: montado.ids, anuladas: montado.anuladas, duracaoMin: 240 }, agora);
  qs.forEach((q, i) => { if (i < 80) sim = responderSimulado(sim, q.id, 'C', agora); else if (i < 100) sim = responderSimulado(sim, q.id, 'E', agora); });
  const r = corrigirSimulado(sim, new Map(qs.map((q) => [q.id, q])), cfg);
  assert.deepEqual([r.acertos, r.erros, r.brancos, r.anuladas], [80, 20, 20, 0]);
  assert.equal(r.nota, 60);
  assert.equal(r.valorItem, 1);
  assert.equal(r.eliminado, false);
});

test('simulado de prova com anuladas: cada item vale 120 ÷ (120 − anulados)', () => {
  const qs = [...Array.from({ length: 117 }, (_, i) => questao(`q${i}`, 'd-esp1-t0', { numero: i + 1 })),
    ...Array.from({ length: 3 }, (_, i) => questao(`x${i}`, 'd-esp1-t0', { situacao: 'anulada', gabarito: null, numero: 118 + i }))];
  const montado = simuladoDeCaderno(qs, 'c1');
  assert.deepEqual([montado.ids.length, montado.anuladas], [117, 3]);
  let sim = novoSimulado({ id: 's1', ids: montado.ids, anuladas: 3, duracaoMin: 240 }, agora);
  for (const id of montado.ids.slice(0, 39)) sim = responderSimulado(sim, id, 'C', agora);
  for (const id of montado.ids.slice(39, 42)) sim = responderSimulado(sim, id, 'E', agora);
  const r = corrigirSimulado(sim, new Map(qs.map((q) => [q.id, q])), cfg);
  assert.ok(Math.abs(r.valorItem - 120 / 117) < 1e-12);
  assert.ok(Math.abs(r.nota - 36 * (120 / 117)) < 1e-9); // 39 acertos − 3 erros
  assert.equal(r.eliminado, false);
  assert.equal(corrigirSimulado(novoSimulado({ id: 's2', ids: montado.ids, anuladas: 3, duracaoMin: 240 }, agora), new Map(qs.map((q) => [q.id, q])), cfg).eliminado, true); // tudo em branco: zero
});

test('simulado curto sai na escala da prova e soma por grupo e disciplina', () => {
  const temas = temasDeTeste(2);
  const discs = disciplinasDeTeste();
  const qs = [questao('a', 'd-ger1-t0'), questao('b', 'd-ger1-t0'), questao('c', 'd-esp1-t0'), questao('d', 'd-esp1-t0')];
  let sim = novoSimulado({ id: 's', ids: qs.map((q) => q.id), duracaoMin: 8 }, agora);
  sim = responderSimulado(sim, 'a', 'C', agora); sim = responderSimulado(sim, 'b', 'E', agora); sim = responderSimulado(sim, 'c', 'C', agora);
  const r = corrigirSimulado(sim, new Map(qs.map((q) => [q.id, q])), cfg, { temaPorId: new Map(temas.map((t) => [t.id, t])), discPorId: new Map(discs.map((d) => [d.id, d])) });
  assert.equal(r.valorItem, 30); // 120 pontos ÷ 4 itens
  assert.equal(r.nota, 30); // 2 acertos − 1 erro
  assert.deepEqual([r.porGrupo.gerais.pontos, r.porGrupo.especificos.pontos], [0, 30]);
  assert.deepEqual(r.porDisciplina.get('d-esp1'), { acertos: 1, erros: 0, brancos: 1, pontos: 30 });
  assert.deepEqual(r.porTema.get('d-ger1-t0'), { acertos: 1, total: 2 });
  // Limpar a resposta volta a questão para "em branco".
  assert.equal(corrigirSimulado(responderSimulado(sim, 'b', null, agora), new Map(qs.map((q) => [q.id, q])), cfg).brancos, 2);
});

test('depois do tempo a folha de respostas não muda', () => {
  const sim = novoSimulado({ id: 's', ids: ['a'], duracaoMin: 10 }, agora);
  assert.equal(tempoRestanteMin(sim, instanteSP('2027-03-10', '09:04')), 6);
  assert.deepEqual(responderSimulado(sim, 'a', 'C', instanteSP('2027-03-10', '09:09')).respostas, { a: 'C' });
  assert.deepEqual(responderSimulado(sim, 'a', 'C', instanteSP('2027-03-10', '09:10')).respostas, {});
});

test('simulado montado segue os pesos das disciplinas e informa o que faltou', () => {
  const temas = temasDeTeste(2);
  const temaPorId = new Map(temas.map((t) => [t.id, t]));
  const qs = [
    ...Array.from({ length: 30 }, (_, i) => questao(`e${i}`, 'd-esp1-t0')),
    ...Array.from({ length: 10 }, (_, i) => questao(`g${i}`, 'd-ger1-t0')),
    ...Array.from({ length: 2 }, (_, i) => questao(`h${i}`, 'd-ger2-t0')),
    questao('ia1', 'd-ger2-t0', { origem: 'ia' }), questao('rasc', 'd-ger2-t0', { situacao: 'rascunho' }),
  ];
  // Pesos de teste: gerais 25 + 25, específica 70 → em 24 questões: 5, 5 e 14.
  const m = montarSimulado({ questoes: qs, disciplinas: disciplinasDeTeste(), temaPorId, cfg, tamanho: 24, origem: 'prova_real' });
  const conta = (p) => m.ids.filter((id) => id.startsWith(p)).length;
  assert.deepEqual([conta('g'), conta('h'), conta('e')], [5, 2, 14]);
  assert.deepEqual(m.faltas, [{ disciplinaId: 'd-ger2', pedidas: 5, faltam: 3 }]);
  assert.ok(!m.ids.includes('ia1') && !m.ids.includes('rasc')); // origem filtrada; rascunho nunca entra
  assert.deepEqual(m.ids.slice(0, 7).map((id) => id[0]), ['g', 'g', 'g', 'g', 'g', 'h', 'h']); // gerais antes das específicas
});

test('tentativas do simulado entram no acerto sem confiança; acerto não cria cartão, erro cria', () => {
  const qs = [questao('a', 'd-esp1-t0'), questao('b', 'd-esp1-t0')];
  const porId = new Map(qs.map((q) => [q.id, q]));
  let sim = novoSimulado({ id: 's', ids: ['a', 'b'], duracaoMin: 10 }, agora);
  sim = responderSimulado(sim, 'a', 'C', agora); sim = responderSimulado(sim, 'b', 'E', agora);
  const r = corrigirSimulado(sim, porId, cfg);
  const tent = tentativasDoSimulado(sim, r, porId, agora);
  assert.equal(tent.length, 2);
  assert.ok(tent.every((t) => t.simulado && !t.repeticao && t.confianca === null));
  assert.equal(agruparAcerto(tent, { origem: 'prova_real', por: 'geral', cfg })[0].total, 2);
  assert.equal(registrarTentativaNaQuestao(qs[0], { acertou: true, branco: false, confianca: null }, agora, cfg, { fuzz: false }).questao.cartao, null);
  assert.ok(registrarTentativaNaQuestao(qs[1], { acertou: false, branco: false, confianca: null }, agora, cfg, { fuzz: false }).questao.cartao);
  const reg = registroDoSimulado(sim, r, instanteSP('2027-03-10', '09:30'));
  assert.equal(reg.minutos, 10); // não passa da duração prevista
  assert.equal(reg.itens.length, 2);
});

test('discursiva: linhas estimadas e corte no limite de 30 linhas', () => {
  assert.equal(contarLinhas('a'.repeat(65), 65), 1);
  assert.equal(contarLinhas('a'.repeat(66), 65), 2);
  assert.equal(contarLinhas(`${'a'.repeat(130)}\n\n${'b'.repeat(10)}`, 65), 3);
  assert.equal(contarLinhas('', 65), 0);
  const longo = Array.from({ length: 8 }, (_, i) => `${i}`.repeat(65 * 5)).join('\n'); // 8 parágrafos de 5 linhas
  const c = cortarNoLimite(longo, 30, 65);
  assert.equal(contarLinhas(c.dentro, 65), 30);
  assert.equal(contarLinhas(c.fora, 65), 10);
  assert.equal(cortarNoLimite('curto', 30, 65).fora, '');
});

test('discursiva: nota da IA é limitada aos máximos e erro de língua só conta se existir no texto', () => {
  const texto = 'A pericia medico-legal é essencial. Os peritos trabalha com método, e o laudo registra os achados.';
  const r = validarCorrecaoDaIA({
    criterios: { tema: 5, argumentacao: 2.26, coerencia: -1, critica: 3 },
    comentarios: { tema: 'ok' },
    erros: [{ trecho: 'A pericia medico-legal', tipo: 'acentuação', correcao: 'A perícia médico-legal' }, { trecho: 'Os peritos trabalha', tipo: 'concordância', correcao: 'trabalham' }, { trecho: 'os peritos trabalha', tipo: 'repetido' }, { trecho: 'trecho que não está no texto', tipo: 'inventado' }],
    conteudo: [], pontos_fortes: ['clareza'], melhorar: ['revisar'],
  }, texto, cfg.discursiva);
  assert.deepEqual(r.criterios, { tema: 1, argumentacao: 2.3, coerencia: 0, critica: 3 });
  assert.equal(r.erros.length, 2);
  assert.equal(r.errosDescartados, 1);
  const nota = notaDaCorrecao(r, 10, cfg.discursiva);
  assert.ok(Math.abs(nota.nota - (6.3 - (2 / 10) * 2)) < 1e-9); // ND − (NE ÷ TL) × 2
  assert.equal(nota.eliminado, true); // abaixo de 6
  assert.equal(validarCorrecaoDaIA({ criterios: { tema: 1 } }, texto, cfg.discursiva), null); // faltam critérios
  assert.match(promptCorrigirDiscursiva({ tema: 'T', texto, cfgDisc: cfg.discursiva }), /Seja exigente como uma banca/);
});

// Trecho do Anexo I do Edital nº 01/2014 (documento público), como sai da extração do PDF.
const ANEXO = `ANEXO I – CONTEÚDO PROGRAMÁTICO
CONHECIMENTOS GERAIS
LÍNGUA PORTUGUESA: 1 Compreensão e interpretação de textos de gêneros variados. 2
Reconhecimento de tipos e gêneros textuais. 3 Domínio da ortografia oficial. 3.1 Emprego das
letras. 3.2 Emprego da acentuação gráfica. 4 Domínio dos mecanismos de coesão textual.
ATUALIDADES: 1. Domínio de tópicos atuais e relevantes de diversas áreas. 2. Atualidades e contextos
históricos referentes ao Distrito Federal. 3. Noções de cidadania.
CONHECIMENTOS ESPECÍFICOS
MEDICINA LEGAL: 1 Antropologia forense: identidade, identificação, identidades médico
legal e judiciária. 2 Sexologia forense: a himeneologia, diagnóstico da gravidez. 3 Traumatologia forense: lesões produzidas por instrumentos contundentes.
NOÇÕES DE CRIMINALÍSTICA: 1 Histórico e doutrina da Criminalística; 2. Postulados da criminalística; 3. Noções e princípios da Criminalística; 7. Classificação dos locais de crime: 7.1. Quanto
à natureza do fato; 7.2. Quanto à natureza da área.`;

test('edital novo sem IA: disciplinas, grupos, temas e subtemas pela numeração', () => {
  const { disciplinas } = estruturarPorNumeracao(ANEXO);
  assert.deepEqual(disciplinas.map((d) => [d.nome, d.grupo, d.temas.length]), [
    ['Língua Portuguesa', 'gerais', 4], ['Atualidades', 'gerais', 3], ['Medicina Legal', 'especificos', 3], ['Noções de Criminalística', 'especificos', 3],
  ]);
  const lp = disciplinas[0];
  assert.equal(lp.temas[0].titulo, 'Compreensão e interpretação de textos de gêneros variados');
  assert.deepEqual(lp.temas[2].subtemas.map((s) => [s.codigo, s.titulo]), [['3.1', 'Emprego das letras'], ['3.2', 'Emprego da acentuação gráfica']]);
  assert.equal(disciplinas[2].temas[0].titulo, 'Antropologia forense: identidade, identificação, identidades médico legal e judiciária');
  assert.equal(disciplinas[3].temas[1].titulo, 'Postulados da criminalística');
});

test('árvore vinda da IA: títulos fora do texto são marcados; ids ficam únicos', () => {
  const arvore = validarArvoreDaIA([{ nome: 'Medicina Legal', grupo: 'especificos', temas: [
    { codigo: '1', titulo: 'Antropologia forense: identidade, identificação, identidades médico legal e judiciária', subtemas: [] },
    { codigo: '2', titulo: 'Tema que a IA inventou e que não existe no edital', subtemas: [{ codigo: '2.1', titulo: 'Sexologia forense: a himeneologia, diagnóstico da gravidez' }] },
  ] }, { nome: '', temas: [] }, 'lixo'], ANEXO);
  assert.equal(arvore.disciplinas.length, 1);
  assert.deepEqual(arvore.disciplinas[0].temas.map((t) => t.literal), [true, false]);
  assert.equal(arvore.disciplinas[0].temas[1].subtemas[0].literal, true);
  const json = comIds({ disciplinas: [...arvore.disciplinas, ...arvore.disciplinas] }, { id: 'e2027', nome: 'Edital 2027' });
  const { erros, docs } = documentosDoEdital(json);
  assert.deepEqual(erros, []);
  assert.equal(new Set(docs.temas.map((t) => t.id)).size, docs.temas.length);
  assert.ok(docs.temas.every((t) => t.estado === 'nao_visto'));
});

function cenarioDeTroca() {
  const op = { fuzz: false };
  let temas = temasDeTeste(3).filter((t) => t.disciplinaId === 'd-esp1'); // t0, t1, t2
  const rev = (t, dia, acertos, total) => registrarRevisao(t, { acertos, total }, instanteSP(dia, '10:00'), cfg, op).tema;
  temas[0] = rev(rev(rev(temas[0], '2027-02-01', 5, 5), '2027-02-03', 5, 5), '2027-02-08', 5, 5); // consolidado
  temas[1] = rev(temas[1], '2027-02-05', 3, 5); // em revisão
  const novoJson = comIds({ disciplinas: [{ nome: 'Específica Nova', grupo: 'especificos', temas: [{ codigo: '1', titulo: 'Tema A novo', subtemas: [] }, { codigo: '2', titulo: 'Tema B novo', subtemas: [] }, { codigo: '3', titulo: 'Tema inédito', subtemas: [] }] }] }, { id: 'e2', nome: 'Edital novo' });
  const docsNovos = documentosDoEdital(novoJson).docs;
  return { temas, docsNovos };
}

test('troca de edital: o histórico acompanha o tema correspondente e o removido fica arquivado', () => {
  const { temas, docsNovos } = cenarioDeTroca();
  const [nA, nB, nInedito] = docsNovos.temas.map((t) => t.id);
  const mapa = new Map([[temas[0].id, nA], [temas[1].id, nB], [temas[2].id, null]]);
  const plano = planejarTroca({ editalAntigo: { id: 'e1', nome: 'Edital antigo' }, disciplinasAntigas: disciplinasDeTeste(), temasAntigos: temas, docsNovos, mapa, agora });
  const novo = (id) => plano.temasNovos.find((t) => t.id === id);
  assert.equal(novo(nA).estado, 'consolidado');
  assert.equal(novo(nA).revisoes.length, 3);
  assert.equal(novo(nA).venceEm, temas[0].venceEm);
  assert.deepEqual(novo(nA).migradoDe, [temas[0].id]);
  assert.match(novo(nA).historico.at(-1).motivo, /histórico trazido de Edital antigo/);
  assert.equal(novo(nB).estado, 'em_revisao');
  assert.equal(novo(nInedito).estado, 'nao_visto');
  assert.equal(novo(nInedito).revisoes.length, 0);
  // Os antigos continuam existindo, arquivados, com todo o histórico.
  assert.ok(plano.temasArquivados.every((t) => t.arquivado));
  assert.equal(plano.temasArquivados[0].substituidoPor, nA);
  assert.equal(plano.temasArquivados[0].revisoes.length, 3);
  assert.equal(plano.temasArquivados[2].removidoNaTroca, true);
  assert.equal(plano.editalAntigo.arquivado, true);
  assert.ok(plano.disciplinasArquivadas.every((d) => d.arquivado));
  assert.deepEqual(plano.resumo, { temasNovos: 3, comHistorico: 2, mapeados: 2, removidos: 1, removidosComHistorico: 0 });
});

test('troca de edital: dois temas antigos no mesmo tema novo juntam o histórico, pelo mais fraco', () => {
  const { temas, docsNovos } = cenarioDeTroca();
  const nA = docsNovos.temas[0].id;
  const plano = planejarTroca({ editalAntigo: { id: 'e1', nome: 'Edital antigo' }, disciplinasAntigas: [], temasAntigos: temas, docsNovos, mapa: new Map([[temas[0].id, nA], [temas[1].id, nA], [temas[2].id, nA]]), agora });
  const fundido = plano.temasNovos[0];
  assert.equal(fundido.revisoes.length, 4);
  assert.deepEqual(fundido.revisoes.map((r) => r.dia), ['2027-02-01', '2027-02-03', '2027-02-05', '2027-02-08']);
  assert.equal(fundido.estado, 'em_estudo'); // um dos três nunca foi visto: o tema novo não pode nascer "em revisão"
  assert.equal(fundido.venceEm, null);
  const doisComHistorico = fundirHistoricos(temas.slice(0, 2), agora, 'Edital antigo');
  assert.equal(doisComHistorico.estado, 'em_revisao'); // o menos avançado entre consolidado e em revisão
  assert.equal(doisComHistorico.venceEm, [temas[0].venceEm, temas[1].venceEm].sort()[0]);
  assert.equal(fundirHistoricos([temas[2]], agora, 'x'), null); // sem histórico não há o que trazer
});

test('troca de edital: correspondência por título, validação da IA e referências reescritas', () => {
  const antigas = [{ id: 'a1', titulo: 'Prisão em flagrante', disciplina: 'Processo Penal', caminho: '' }, { id: 'a2', titulo: 'Tema sem par', disciplina: 'X', caminho: '' }, { id: 'a3', titulo: 'Disposições gerais', disciplina: 'Poder Judiciário', caminho: '' }];
  const novas = [{ id: 'n1', titulo: 'PRISÃO EM FLAGRANTE.', disciplina: 'Direito Processual Penal', caminho: '' }, { id: 'n2', titulo: 'Disposições gerais', disciplina: 'Administração Pública', caminho: '' }, { id: 'n3', titulo: 'Disposições gerais', disciplina: 'Poder Judiciário', caminho: '' }];
  const porTitulo = correspondenciaPorTitulo(antigas, novas);
  assert.deepEqual([...porTitulo].map(([a, v]) => [a, v.novo]), [['a1', 'n1'], ['a3', 'n3']]); // título repetido: decide a disciplina
  const ia = validarCorrespondencia([{ antigo: 'a2', novo: 'id-inventado', confianca: 'alta' }, { antigo: 'fora-da-lista', novo: 'n1' }, { antigo: 'a1', novo: 'n2', confianca: 'xyz' }], new Set(['a1', 'a2']), new Set(['n1', 'n2']));
  assert.deepEqual(ia.get('a2'), { novo: null, origem: 'ia', confianca: 'alta' }); // id novo inventado vira "sem correspondência"
  assert.equal(ia.has('fora-da-lista'), false);
  assert.equal(ia.get('a1').confianca, 'baixa');
  assert.match(promptCorresponder(antigas, novas), /Não force correspondência/);
  const subst = mapaDeSubstituicao([{ id: 'a1', substituidoPor: 'b1' }, { id: 'b1', substituidoPor: 'c1' }, { id: 'z', substituidoPor: null }]);
  assert.equal(subst.get('a1'), 'c1'); // segue a cadeia de duas trocas
  assert.deepEqual(reescreverIds(['a1', 'b1', 'outro'], subst), ['c1', 'outro']);
  assert.deepEqual(folhasComCaminho(disciplinasDeTeste(), temasDeTeste(1)).map((f) => f.caminho)[0], 'Geral Um › Tema 0 de Geral Um');
});
