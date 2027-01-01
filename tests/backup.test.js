import test from 'node:test';
import assert from 'node:assert/strict';
import { adaptadorMemoria } from '../app/js/data/adaptadores.js';
import { exportarBackup, restaurarBackup, lerTudo, colecaoDoMes } from '../app/js/data/repositorio.js';
import { validarBackup, iguais, contarDocumentos } from '../app/js/core/backup.js';
import { migrar, situacaoDoEsquema } from '../app/js/core/migracoes.js';
import { sessaoManual, aplicarSessaoAosTemas } from '../app/js/core/sessao.js';
import { documentosDoEdital } from '../app/js/core/edital.js';
import { cfgPadrao, disciplinasDeTeste, temasDeTeste } from './ajuda.js';

async function bancoComDados() {
  const a = adaptadorMemoria();
  const cfg = cfgPadrao();
  await a.gravar('config', 'meta', { esquema: 1, criadoEm: '2027-01-01T12:00:00.000Z' });
  await a.gravar('config', 'app', { minutosPorDia: [120, 120, 120, 120, 120, 120, 120], provisorio: false, dataProva: null });
  await a.gravar('config', 'cronometro', { estado: 'pausado', tipo: 'teoria', temaIds: ['d-esp1-t0'], segmentos: [{ inicio: '2027-02-02T12:00:00.000Z', fim: '2027-02-02T12:30:00.000Z' }] });
  await a.gravar('editais', 'e', { id: 'e', nome: 'Edital de teste', provisorio: true });
  for (const d of disciplinasDeTeste()) await a.gravar('disciplinas', d.id, d);
  let temas = temasDeTeste(4);
  const sessoes = [
    sessaoManual({ id: 's1', dia: '2027-01-31', hora: '23:30', minutos: 90, tipo: 'teoria', temaIds: ['d-esp1-t0'], notas: 'Cruza o mês' }, '2027-02-01T05:00:00Z'),
    sessaoManual({ id: 's2', dia: '2027-02-03', hora: '08:00', minutos: 40, tipo: 'revisao', temaIds: ['d-esp1-t0'] }, '2027-02-03T12:00:00Z'),
  ];
  const mudados = [
    ...aplicarSessaoAosTemas(sessoes[0], { resultados: { 'd-esp1-t0': { acertos: 4, total: 5 } }, marcarEstudado: { 'd-esp1-t0': true } }, temas, cfg, { fuzz: false }),
  ];
  temas = temas.map((t) => mudados.find((m) => m.id === t.id) || t);
  const mudados2 = aplicarSessaoAosTemas(sessoes[1], { resultados: { 'd-esp1-t0': { faixa: 'good' } } }, temas, cfg, { fuzz: false });
  temas = temas.map((t) => mudados2.find((m) => m.id === t.id) || t);
  for (const t of temas) await a.gravar('temas', t.id, t);
  for (const s of sessoes) {
    await a.gravar('sessoes', s.mes, { mes: s.mes });
    await a.gravar(colecaoDoMes(s.mes), s.id, s);
  }
  await a.gravar('agenda', 'a1', { id: 'a1', data: '2027-02-10', tipo: 'revisao', temaIds: ['d-esp1-t1'], minutos: 15 });
  // Fase 2: caderno com questões, tentativas por dia e um treino em andamento.
  await a.gravar('cadernos', 'c1', { id: 'c1', nome: 'Prova de teste', tipo: 'prova', provaAssetId: 'asset-da-prova' });
  await a.gravar('cadernos/c1/questoes', 'q1', { id: 'q1', cadernoId: 'c1', enunciado: 'Item de teste', gabarito: 'C', resumo: { tentativas: 1 } });
  await a.gravar('cadernos/c1/questoes', 'q2', { id: 'q2', cadernoId: 'c1', enunciado: 'Outro item', gabarito: null });
  await a.gravar('tentativas', '2027-02', { mes: '2027-02' });
  await a.gravar('tentativas/2027-02/dias', '2027-02-03', { dia: '2027-02-03', mes: '2027-02', itens: [{ id: 't1-0', qid: 'q1', acertou: true }] });
  await a.gravar('config', 'treino', { id: 't2', atual: 'q2', fila: [], respostas: [] });
  return a;
}

test('backup seguido de restauração devolve os mesmos dados', async () => {
  const origem = await bancoComDados();
  const backup = await exportarBackup(origem, { agora: '2027-02-05T10:00:00Z' });
  // O backup passa por arquivo: precisa sobreviver a JSON.
  const doArquivo = JSON.parse(JSON.stringify(backup));
  assert.equal(validarBackup(doArquivo).ok, true);

  // Restaurar em um banco vazio.
  const vazio = adaptadorMemoria();
  await restaurarBackup(vazio, doArquivo);
  assert.deepEqual(vazio.despejar(), origem.despejar());
  assert.ok(iguais((await exportarBackup(vazio, { agora: '2027-02-05T10:00:00Z' })), backup));

  // Restaurar por cima de um banco que mudou depois do backup: volta exatamente ao que era.
  await origem.gravar('temas', 'intruso', { id: 'intruso', titulo: 'Criado depois do backup' });
  await origem.apagar('disciplinas', 'd-ger1');
  await origem.gravar('config', 'app', { minutosPorDia: [0, 0, 0, 0, 0, 0, 0] });
  await origem.gravar(colecaoDoMes('2027-03'), 's9', { id: 's9', mes: '2027-03' });
  await origem.gravar('sessoes', '2027-03', { mes: '2027-03' });
  const r = await restaurarBackup(origem, doArquivo);
  assert.ok(r.gravados >= 2 && r.apagados >= 3);
  assert.deepEqual(origem.despejar(), vazio.despejar());
  assert.deepEqual(await lerTudo(origem), doArquivo.colecoes);
});

test('o backup inclui sessões de todos os meses e o estado dos temas', async () => {
  const backup = await exportarBackup(await bancoComDados());
  assert.deepEqual(Object.keys(backup.colecoes).filter((c) => c.startsWith('sessoes/')), ['sessoes/2027-01/itens', 'sessoes/2027-02/itens']);
  const tema = backup.colecoes.temas['d-esp1-t0'];
  assert.equal(tema.estado, 'em_revisao');
  assert.equal(tema.revisoes.length, 2);
  assert.equal(contarDocumentos(backup.colecoes).porColecao.sessoes, 4); // 2 meses + 2 sessões
  assert.equal(contarDocumentos(backup.colecoes).porColecao.cadernos, 3); // 1 caderno + 2 questões
  assert.equal(backup.colecoes['cadernos/c1/questoes'].q1.gabarito, 'C');
  assert.equal(backup.colecoes['tentativas/2027-02/dias']['2027-02-03'].itens.length, 1);
  assert.deepEqual(backup.arquivos, [{ id: 'asset-da-prova', de: 'cadernos/c1', campo: 'provaAssetId' }]);
  assert.equal(backup.esquema, 1);
});

test('arquivo que não é backup é recusado sem alterar nada', async () => {
  const banco = await bancoComDados();
  const antes = banco.despejar();
  for (const ruim of [null, {}, { app: 'outro', esquema: 1, colecoes: {} }, { app: 'estudo-pcdf', esquema: 99, colecoes: {} }, { app: 'estudo-pcdf', esquema: 1, colecoes: { temas: { a: 'texto' } } }]) {
    assert.equal(validarBackup(ruim).ok, false);
    await assert.rejects(() => restaurarBackup(banco, ruim));
  }
  assert.deepEqual(banco.despejar(), antes);
});

test('leitura não confirmada pelo servidor não gera backup parcial', async () => {
  const banco = await bancoComDados();
  const incerto = { ...banco, lerColecao: async (c) => ({ ...(await banco.lerColecao(c)), confirmado: false }) };
  await assert.rejects(() => exportarBackup(incerto), /confirmar os dados/);
});

test('migração: aplica em sequência, não altera a entrada e recusa salto sem caminho', () => {
  const lista = [
    { de: 1, para: 2, descricao: 'renomeia campo', aplicar: (c) => { for (const t of Object.values(c.temas)) { t.nome = t.titulo; delete t.titulo; } return c; } },
    { de: 2, para: 3, descricao: 'marca versão', aplicar: (c) => { c.config.meta.esquema = 3; return c; } },
  ];
  const dados = { config: { meta: { esquema: 1 } }, temas: { a: { titulo: 'A' } } };
  const r = migrar(dados, 1, 3, lista);
  assert.equal(r.versao, 3);
  assert.deepEqual(r.colecoes.temas.a, { nome: 'A' });
  assert.equal(r.colecoes.config.meta.esquema, 3);
  assert.deepEqual(dados.temas.a, { titulo: 'A' }); // a entrada fica intacta
  assert.throws(() => migrar(dados, 1, 5, lista), /Não há migração/);
  assert.equal(situacaoDoEsquema(null).situacao, 'novo');
  assert.equal(situacaoDoEsquema({ esquema: 1 }, 1).situacao, 'ok');
  assert.equal(situacaoDoEsquema({ esquema: 1 }, 2).situacao, 'migrar');
  assert.equal(situacaoDoEsquema({ esquema: 3 }, 2).situacao, 'app_antigo');
});

test('edital em JSON vira documentos, com ids únicos e temas em "não visto"', () => {
  const json = {
    edital: { id: 'e1', nome: 'Edital X', provisorio: true },
    disciplinas: [{ id: 'e1-a', nome: 'A', grupo: 'gerais', temas: [{ id: 'e1-a-1', codigo: '1', titulo: 'T1', subtemas: [{ id: 'e1-a-1-1', codigo: '1.1', titulo: 'S1' }] }] }],
  };
  const { erros, docs } = documentosDoEdital(json);
  assert.deepEqual(erros, []);
  assert.equal(docs.temas.length, 2);
  assert.equal(docs.temas[1].paiId, 'e1-a-1');
  assert.ok(docs.temas.every((t) => t.estado === 'nao_visto' && t.revisoes.length === 0));
  json.disciplinas[0].temas[0].subtemas.push({ id: 'e1-a-1', titulo: 'repetido' });
  assert.ok(documentosDoEdital(json).erros.some((e) => /repetido/.test(e)));
});
