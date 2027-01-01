// Geração de questões por IA, revisão dos rascunhos, contestação e autoexplicação.
// Toda chamada à IA parte de um clique. Cada questão nasce como rascunho e só entra no treino se você aprovar.
import { h, vazio, campo, seletor, torrada, confirmar, abrirDialogo, haDialogoAberto } from './dom.js';
import { dados, tituloDosTemas } from './comum.js';
import { tentar } from './acoes.js';
import { pedirTexto, obterIA } from './ia.js';
import { carregarTexto, carregarTrechos } from './textos.js';
import { selecao, referencias } from './selecao.js';
import { novaQuestao, ROTULO_FORMATO, ROTULO_SITUACAO } from '../core/questoes.js';
import { extrairJSONTolerante } from '../core/importacao.js';
import { temasDoTrecho, materiaisDoTema, trechosDoTema } from '../core/biblioteca.js';
import {
  agruparTrechos, promptGerar, validarQuestaoGerada, detectarPistas, equilibrio, promptVerificar, compararVerificacao, situacaoAposVerificar,
  promptContestar, extrairObjetoJSON, validarContestacao, ROTULO_VEREDITO, MOTIVO_DESCARTE, DIFICULDADES, ROTULO_DIFICULDADE, ESTILOS, ROTULO_ESTILO,
  TIPOS_QUESTAO, ROTULO_TIPO_QUESTAO, perguntaDeAutoexplicacao, promptAutoexplicacao, validarAutoexplicacao,
} from '../core/geracao.js';
import { novoId } from '../core/sessao.js';

const LIMITE_POR_PEDIDO = 12000;
const MAX_POR_CADERNO = 250;
export const opcoes = { quantidade: 5, formato: null, dificuldade: 'media', estilo: 'neutro', tipo: 'literal', par: '' };
const estado = { rodando: false, etapa: '', erro: null, ultimo: null };
export const revisao = { indice: 0, fonte: new Map(), carregando: new Set() };
let iaDisponivel = null;
obterIA().then((ia) => { iaDisponivel = Boolean(ia); });

const rascunhosDe = (d) => d.questoes.filter((q) => q.origem === 'ia' && (q.situacao === 'rascunho' || q.situacao === 'suspeita')).sort((a, b) => (a.criadaEm < b.criadaEm ? -1 : 1) || (a.id < b.id ? -1 : 1));
export const contarRascunhos = (d) => rascunhosDe(d).length;

/** Trechos ligados a um ou dois temas, até o limite de um pedido. */
export async function trechosDosTemas(app, d, temaIds, limite = LIMITE_POR_PEDIDO) {
  const saida = [];
  let tamanho = 0;
  for (const temaId of temaIds) {
    const cota = limite / temaIds.length;
    let usado = 0;
    for (const m of materiaisDoTema(d.materiais, temaId)) {
      let texto;
      try { texto = await carregarTexto(app, m); } catch (e) { continue; }
      for (const t of trechosDoTema(m, texto.trechos, temaId)) {
        if (saida.some((x) => x.id === t.id)) continue;
        if (usado + t.texto.length > cota && usado > 0) break;
        saida.push({ ...t, materialId: m.id, materialTitulo: m.titulo });
        usado += t.texto.length;
        tamanho += t.texto.length;
      }
      if (usado >= cota) break;
    }
  }
  return { trechos: saida, tamanho };
}

async function cadernoDaIA(app) {
  const d = dados(app);
  const mes = d.hoje.slice(0, 7);
  for (let n = 1; n < 50; n++) {
    const id = n === 1 ? `ia-${mes}` : `ia-${mes}-${n}`;
    const existe = app.store.estado.colecoes.cadernos[id];
    if (!existe) {
      await app.store.salvarCaderno({ id, nome: `Questões geradas por IA, ${mes.slice(5)}/${mes.slice(0, 4)}${n > 1 ? ` (${n})` : ''}`, tipo: 'ia', criadoEm: app.agora().toISOString() });
      return id;
    }
    if (d.questoes.filter((q) => q.cadernoId === id).length < MAX_POR_CADERNO) return id;
  }
  throw new Error('Há cadernos de IA demais neste mês.');
}

/** Um clique: gera, valida as citações por código, verifica com uma segunda chamada e salva como rascunho. */
async function gerar(app) {
  if (estado.rodando) return;
  const d = dados(app);
  const formato = opcoes.formato || d.cfg.prova.formato;
  const par = opcoes.par ? d.confusoes.find((p) => `${p.a}|${p.b}` === opcoes.par) : null;
  estado.rodando = true;
  estado.erro = null;
  estado.ultimo = null;
  estado.etapa = 'Lendo os trechos…';
  app.redesenhar();
  const resultado = { salvas: 0, suspeitas: 0, naoVerificadas: 0, descartes: {}, gabaritos: {}, pedidos: 0, cortadas: 0 };
  try {
    let trechos = await carregarTrechos(app, d.materiais, referencias());
    if (!trechos.length && par) trechos = (await trechosDosTemas(app, d, [par.a, par.b])).trechos;
    if (!trechos.length) throw new Error(par ? 'Não há trechos da biblioteca ligados aos dois temas do par. Ligue trechos a esses temas ou escolha trechos à mão.' : 'Escolha ao menos um trecho na Biblioteca.');
    const materialPorId = new Map(d.materiais.map((m) => [m.id, m]));
    const grupos = agruparTrechos(trechos, LIMITE_POR_PEDIDO);
    const porGrupo = Math.max(1, Math.ceil(opcoes.quantidade / grupos.length));
    const parNomes = par ? { a: d.temaPorId.get(par.a)?.titulo || 'tema A', b: d.temaPorId.get(par.b)?.titulo || 'tema B' } : null;
    for (const [g, grupo] of grupos.entries()) {
      estado.etapa = `Gerando: pedido ${g + 1} de ${grupos.length}…`;
      app.redesenhar();
      const { texto, truncado } = await pedirTexto(promptGerar({ trechos: grupo, quantidade: porGrupo, formato, dificuldade: opcoes.dificuldade, estilo: opcoes.estilo, tipo: opcoes.tipo, par: parNomes }));
      resultado.pedidos += 1;
      const { itens, truncado: cortado } = extrairJSONTolerante(texto);
      if (truncado || cortado) resultado.cortadas += 1;
      const porId = new Map(grupo.map((t) => [t.id, t]));
      const aceitas = [];
      for (const item of itens) {
        const v = validarQuestaoGerada(item, porId, { formato });
        if (v.ok) aceitas.push(v.questao); else resultado.descartes[v.motivo] = (resultado.descartes[v.motivo] || 0) + 1;
      }
      if (!aceitas.length) continue;
      // Segunda chamada, independente: responde sem ver o gabarito.
      estado.etapa = `Verificando ${aceitas.length} ${aceitas.length === 1 ? 'questão' : 'questões'} (pedido ${g + 1} de ${grupos.length})…`;
      app.redesenhar();
      let verificacoes = aceitas.map(() => ({ verificada: false, divergiu: false, resposta: null, resolvivel: null }));
      let erroDaVerificacao = null;
      try {
        const v = await pedirTexto(promptVerificar(aceitas, grupo));
        resultado.pedidos += 1;
        verificacoes = compararVerificacao(aceitas, extrairJSONTolerante(v.texto).itens);
      } catch (e) { erroDaVerificacao = e; }
      estado.etapa = 'Salvando os rascunhos…';
      app.redesenhar();
      const cadernoId = await cadernoDaIA(app);
      for (const [i, q] of aceitas.entries()) {
        const trecho = porId.get(q.trechoId);
        const material = materialPorId.get(trecho.materialId);
        const v = verificacoes[i];
        const situacao = situacaoAposVerificar(v);
        const temas = par ? [par.a, par.b].filter((id) => d.temaPorId.has(id)) : (material ? temasDoTrecho(material, trecho.id).filter((id) => d.temaPorId.has(id)) : []);
        await app.store.salvarQuestao({
          ...novaQuestao({
            id: novoId('q'), cadernoId, origem: 'ia', formato: q.formato, enunciado: q.enunciado, alternativas: q.alternativas, gabarito: q.gabarito,
            explicacao: q.explicacao, explicacaoPorIA: true, temas, ano: Number(d.hoje.slice(0, 4)), situacao,
            trechosFonte: [{ materialId: trecho.materialId, trechoId: trecho.id, titulo: trecho.titulo, pagina: trecho.pagina ?? null, materialTitulo: trecho.materialTitulo, citacao: q.citacao }],
          }, app.agora()),
          geracao: { dificuldade: opcoes.dificuldade, estilo: opcoes.estilo, tipo: opcoes.tipo, par: par ? [par.a, par.b] : null },
          verificacao: v,
          pistas: detectarPistas(q),
        });
        resultado.salvas += 1;
        if (situacao === 'suspeita') resultado.suspeitas += 1;
        if (!v.verificada) resultado.naoVerificadas += 1;
        resultado.gabaritos[q.gabarito] = (resultado.gabaritos[q.gabarito] || 0) + 1;
      }
      if (erroDaVerificacao) throw new Error(`As questões deste pedido foram salvas sem verificação. ${erroDaVerificacao.message}`);
    }
  } catch (e) {
    estado.erro = e.cancelado ? 'Geração interrompida.' : e.message;
  } finally {
    estado.rodando = false;
    estado.etapa = '';
    estado.ultimo = resultado;
    app.redesenhar();
  }
}

/** Contestar: a IA reavalia com base no trecho de origem e pode admitir que o material não resolve. */
export async function contestar(app, q) {
  const d = dados(app);
  let trechos = [];
  try { trechos = await carregarTrechos(app, d.materiais, (q.trechosFonte || []).map((t) => ({ materialId: t.materialId, trechoId: t.trechoId }))); } catch (e) { return torrada(e.message, 'erro'); }
  if (!trechos.length) return torrada('O trecho de origem desta questão não está mais na biblioteca; não há material para a IA reavaliar.', 'erro');
  torrada('Pedindo a reavaliação à IA…');
  let parecer;
  try {
    const { texto } = await pedirTexto(promptContestar(q, trechos));
    parecer = validarContestacao(extrairObjetoJSON(texto), trechos);
    if (!parecer) throw new Error('A IA não devolveu um parecer no formato esperado. Tente de novo.');
  } catch (e) {
    if (!e.cancelado) torrada(e.message, 'erro');
    return null;
  }
  const atual = dados(app).questaoPorId.get(q.id) || q;
  const abalou = parecer.veredito !== 'gabarito_correto';
  await tentar(() => app.store.salvarQuestao({ ...atual, contestacao: { ...parecer, em: app.agora().toISOString() }, situacao: abalou && atual.situacao !== 'rascunho' ? 'suspeita' : (abalou ? 'suspeita' : atual.situacao) }));
  const r = await abrirDialogo({
    titulo: 'Reavaliação pela IA',
    corpo: [
      h('div', { class: ['resultado', abalou ? 'alerta' : 'ok'] }, h('strong', null, ROTULO_VEREDITO[parecer.veredito])),
      parecer.justificativa ? h('p', { class: 'texto-questao' }, parecer.justificativa) : null,
      parecer.citacao ? h('blockquote', { class: 'citacao' }, parecer.citacao) : h('p', { class: 'suave pequeno' }, 'A IA não apontou um trecho literal do material que decida a questão.'),
      h('p', { class: 'suave pequeno' }, abalou ? 'A questão foi marcada como suspeita e sai dos treinos até você revisar. A reavaliação também é da IA: confira no material.' : 'A reavaliação também é da IA e pode estar errada: confira a citação no material.'),
    ],
    acoes: [{ rotulo: 'Fechar', valor: null }, { rotulo: 'Editar questão', valor: 'editar' }, { rotulo: 'Descartar questão', classe: 'perigo', valor: 'descartar' }],
  });
  if (r === 'editar') await app.editarQuestao(dados(app).questaoPorId.get(q.id));
  if (r === 'descartar') await tentar(() => app.store.apagarQuestao(dados(app).questaoPorId.get(q.id)), 'Questão descartada.');
  return parecer;
}

/** Autoexplicação (regra 3.7): você escreve de memória; a IA compara com o material e aponta lacunas. */
export async function autoexplicar(app, temaId, outroId = null) {
  const d = dados(app);
  const tema = d.temaPorId.get(temaId), outro = outroId ? d.temaPorId.get(outroId) : null;
  if (!tema) return;
  const pergunta = perguntaDeAutoexplicacao(tema.titulo, outro?.titulo || null);
  const area = h('textarea', { id: 'autoexplicacao', rows: 8, placeholder: 'Escreva sem consultar o material.' });
  const saida = h('div', { class: 'pilha' });
  let comparada = null;
  const ids = outro ? [tema.id, outro.id] : [tema.id];
  const temMaterial = ids.some((id) => materiaisDoTema(d.materiais, id).length > 0);
  const comparar = async (botao) => {
    const resposta = area.value.trim();
    if (resposta.length < 40) { torrada('Escreva um pouco mais antes de comparar (pelo menos umas duas frases).', 'erro'); return; }
    botao.disabled = true;
    saida.replaceChildren(h('p', { class: 'carregando' }, 'Lendo o material e comparando…'));
    try {
      const { trechos } = await trechosDosTemas(app, dados(app), ids);
      if (!trechos.length) throw new Error('Não há trechos da biblioteca ligados a este tema. Sem material, a IA não compara.');
      const { texto } = await pedirTexto(promptAutoexplicacao({ pergunta, resposta, trechos }));
      const r = validarAutoexplicacao(extrairObjetoJSON(texto), trechos);
      if (!r) throw new Error('A IA não devolveu a comparação no formato esperado. Tente de novo.');
      comparada = r;
      const citacao = (x) => (x.citacao ? h('blockquote', { class: 'citacao' }, x.citacao, x.citacaoConferida ? null : h('span', { class: 'pilula alerta' }, 'citação não encontrada no material')) : null);
      saida.replaceChildren(
        r.materialInsuficiente ? h('div', { class: 'aviso' }, 'A IA avisou que o material ligado ao tema não cobre bem esta pergunta. Leia o resultado com reserva.') : null,
        h('div', { class: 'pilha-curta' }, h('h3', null, `O que bate com o material (${r.acertos.length})`), r.acertos.length ? h('ul', { class: 'lista-simples' }, r.acertos.map((a) => h('li', null, a))) : h('p', { class: 'suave' }, 'Nada apontado.')),
        h('div', { class: 'pilha-curta' }, h('h3', null, `Lacunas (${r.lacunas.length})`), r.lacunas.length ? h('ul', { class: 'lista-simples' }, r.lacunas.map((x) => h('li', null, x.ponto, citacao(x)))) : h('p', { class: 'suave' }, 'Nenhuma lacuna apontada.')),
        h('div', { class: 'pilha-curta' }, h('h3', null, `Pontos que o material contradiz (${r.erros.length})`), r.erros.length ? h('ul', { class: 'lista-simples' }, r.erros.map((x) => h('li', null, h('strong', null, x.afirmacao), x.correcao ? ` ${x.correcao}` : '', citacao(x)))) : h('p', { class: 'suave' }, 'Nenhum apontado.')),
        h('p', { class: 'suave pequeno' }, `Comparação feita pela IA com ${trechos.length} ${trechos.length === 1 ? 'trecho' : 'trechos'} da biblioteca. As citações marcadas foram conferidas por código no material; o julgamento é da IA e pode falhar.`));
    } catch (e) {
      saida.replaceChildren(e.cancelado ? '' : h('div', { class: 'aviso critico' }, e.message));
    } finally { botao.disabled = false; }
  };
  const botaoComparar = h('button', { class: 'botao', type: 'button', disabled: !temMaterial || iaDisponivel === false, onclick: (e) => comparar(e.currentTarget) }, 'Comparar com o material (1 pedido à IA)');
  await abrirDialogo({
    titulo: 'Autoexplicação',
    largo: true,
    corpo: [
      h('p', { class: 'texto-questao enunciado' }, pergunta),
      campo('Sua explicação, de memória', area),
      h('div', { class: 'fila' }, botaoComparar,
        !temMaterial ? h('span', { class: 'suave pequeno' }, 'Sem material deste tema na biblioteca: dá para escrever e guardar, mas a IA não compara sem material.') : null),
      saida,
    ],
    acoes: [{ rotulo: 'Fechar sem guardar', valor: null }, { rotulo: 'Guardar no tema', classe: 'primario', aoClicar: async () => {
      const texto = area.value.trim();
      if (!texto) throw new Error('Não há texto para guardar.');
      const atual = dados(app).temaPorId.get(tema.id);
      const registro = { em: app.agora().toISOString(), pergunta, texto: texto.slice(0, 4000), comOutro: outro?.id || null, lacunas: comparada ? comparada.lacunas.length : null, erros: comparada ? comparada.erros.length : null };
      await app.store.salvarTema({ ...atual, explicacoes: [...(atual.explicacoes || []), registro].slice(-5) });
      torrada('Autoexplicação guardada no tema.');
    } }],
  });
}

// ---------- Aba "Gerar com IA" ----------

export function renderGerar(app) {
  const d = dados(app);
  const refs = referencias();
  const materialPorId = new Map(d.materiais.map((m) => [m.id, m]));
  const formato = opcoes.formato || d.cfg.prova.formato;
  const paresValidos = d.confusoes.filter((p) => d.temaPorId.has(p.a) && d.temaPorId.has(p.b));
  if (opcoes.par && !paresValidos.some((p) => `${p.a}|${p.b}` === opcoes.par)) opcoes.par = '';
  const u = estado.ultimo;
  const escolhidos = h('section', { class: 'cartao pilha' },
    h('div', { class: 'fila entre' },
      h('div', null, h('h2', null, `Trechos escolhidos: ${refs.length}`),
        h('p', { class: 'suave pequeno' }, 'A IA só vê estes trechos. Cada questão precisa citar um deles, com uma citação literal que o app confere por código.')),
      h('div', { class: 'fila' },
        refs.length ? h('button', { class: 'botao pequeno fantasma', type: 'button', onclick: () => { selecao.clear(); app.redesenhar(); } }, 'Limpar') : null,
        h('a', { class: 'botao', href: '#biblioteca' }, 'Escolher na Biblioteca'))),
    refs.length ? h('ul', { class: 'lista-simples' }, refs.slice(0, 40).map((r) => h('li', null,
      `${materialPorId.get(r.materialId)?.titulo || 'Material removido'} · ${r.trechoId.replace(`${r.materialId}-`, '').replace(/^p/, 'página ').replace(/^s/, 'trecho ')} `,
      h('button', { class: 'botao pequeno fantasma', type: 'button', onclick: () => { selecao.delete(r.trechoId); app.redesenhar(); } }, 'tirar'))))
      : h('p', { class: 'suave' }, d.materiais.length ? 'Nenhum trecho escolhido. Abra um material na Biblioteca e marque os trechos.' : 'A biblioteca está vazia. Envie um material para gerar questões a partir dele.'),
    refs.length > 40 ? h('p', { class: 'suave pequeno' }, `E mais ${refs.length - 40}.`) : null);

  const form = h('section', { class: 'cartao pilha' },
    h('h2', null, 'Opções'),
    h('div', { class: 'campos' },
      campo('Quantidade', seletor('ger-qtd', [3, 5, 10, 15].map((n) => ({ valor: n, rotulo: `${n} questões` })), opcoes.quantidade, (v) => { opcoes.quantidade = Number(v); })),
      campo('Formato', seletor('ger-formato', ['certo_errado', 'multipla_escolha'].map((f) => ({ valor: f, rotulo: ROTULO_FORMATO[f] })), formato, (v) => { opcoes.formato = v; })),
      campo('Dificuldade', seletor('ger-dif', DIFICULDADES.map((x) => ({ valor: x, rotulo: ROTULO_DIFICULDADE[x] })), opcoes.dificuldade, (v) => { opcoes.dificuldade = v; })),
      campo('Tipo', seletor('ger-tipo', TIPOS_QUESTAO.map((x) => ({ valor: x, rotulo: ROTULO_TIPO_QUESTAO[x] })), opcoes.tipo, (v) => { opcoes.tipo = v; }))),
    campo('Estilo', seletor('ger-estilo', ESTILOS.map((x) => ({ valor: x, rotulo: ROTULO_ESTILO[x] })), opcoes.estilo, (v) => { opcoes.estilo = v; }), 'É só o jeito de escrever. A questão nunca é atribuída a uma banca real e leva sempre o selo "IA".'),
    paresValidos.length ? campo('Comparar um par que eu confundo', seletor('ger-par', [{ valor: '', rotulo: 'Não' }, ...paresValidos.map((p) => ({ valor: `${p.a}|${p.b}`, rotulo: `${d.temaPorId.get(p.a).titulo} × ${d.temaPorId.get(p.b).titulo}` }))], opcoes.par, (v) => { opcoes.par = v; app.redesenhar(); }),
      'Sem trechos escolhidos, o app usa os trechos da biblioteca ligados aos dois temas.') : null,
    estado.rodando ? h('div', { class: 'aviso info' }, estado.etapa) : null,
    estado.erro ? h('div', { class: 'aviso critico' }, estado.erro) : null,
    h('div', { class: 'fila' },
      h('button', { class: 'botao grande primario', type: 'button', disabled: estado.rodando || iaDisponivel === false || (!refs.length && !opcoes.par) || !app.store.podeGravar(), onclick: () => gerar(app) }, estado.rodando ? 'Gerando…' : 'Gerar questões'),
      h('span', { class: 'suave pequeno' }, iaDisponivel === false ? 'A IA não está disponível nesta visualização.' : 'Cada grupo de trechos usa dois pedidos do seu plano Claude: um para escrever e outro, independente, para responder sem ver o gabarito.')));

  const relatorio = u && (u.pedidos || u.salvas) ? h('section', { class: 'cartao pilha-curta' },
    h('h2', null, 'Última geração'),
    h('p', null, `${u.salvas} ${u.salvas === 1 ? 'questão salva' : 'questões salvas'} como rascunho em ${u.pedidos} ${u.pedidos === 1 ? 'pedido' : 'pedidos'}. ${u.suspeitas} ${u.suspeitas === 1 ? 'marcada' : 'marcadas'} como suspeita pela verificação${u.naoVerificadas ? `; ${u.naoVerificadas} sem verificação` : ''}.`),
    Object.keys(u.descartes).length ? h('p', null, `Descartadas por código: ${Object.entries(u.descartes).map(([m, n]) => `${n} (${MOTIVO_DESCARTE[m] || m})`).join('; ')}.`) : h('p', { class: 'suave' }, 'Nenhuma questão descartada por código.'),
    u.salvas ? h('p', { class: 'suave pequeno' }, `Gabaritos: ${Object.entries(u.gabaritos).sort().map(([g, n]) => `${g} ${n}`).join(', ')}.${u.cortadas ? ` ${u.cortadas} ${u.cortadas === 1 ? 'resposta veio cortada' : 'respostas vieram cortadas'}.` : ''}`) : null,
    u.salvas ? h('div', null, h('button', { class: 'botao', type: 'button', onclick: () => app.abrirRascunhos() }, 'Revisar os rascunhos')) : null) : null;
  return h('div', { class: 'pilha' }, escolhidos, form, relatorio);
}

// ---------- Aba "Rascunhos" ----------

async function aprovar(app, q) {
  if (q.situacao === 'suspeita') {
    const motivo = q.verificacao?.verificada ? (q.verificacao.resolvivel === false ? 'a segunda leitura disse que o trecho não permite decidir' : `a segunda leitura respondeu ${q.verificacao.resposta} e o gabarito é ${q.gabarito}`) : 'ela foi contestada ou marcada com problema';
    if (!(await confirmar('Aprovar uma questão suspeita?', `Esta questão está suspeita porque ${motivo}. Aprove só se você conferiu no material.`, { rotulo: 'Aprovar mesmo assim' }))) return;
  }
  await tentar(() => app.store.salvarQuestao({ ...q, situacao: 'aprovada' }), 'Questão aprovada.');
}
const descartar = (app, q) => tentar(() => app.store.apagarQuestao(q), 'Rascunho descartado.');

function trechoComCitacao(texto, citacao) {
  const pos = texto.indexOf(citacao);
  if (pos < 0) return h('p', { class: 'texto-questao texto-fonte' }, texto.length > 1400 ? `${texto.slice(0, 1400)}…` : texto);
  const ini = Math.max(0, pos - 500), fim = Math.min(texto.length, pos + citacao.length + 500);
  return h('p', { class: 'texto-questao texto-fonte' }, ini > 0 ? '…' : '', texto.slice(ini, pos), h('mark', null, citacao), texto.slice(pos + citacao.length, fim), fim < texto.length ? '…' : '');
}

export function renderRascunhos(app) {
  const d = dados(app);
  const lista = rascunhosDe(d);
  if (!lista.length) {
    return vazio('Nenhum rascunho para revisar', 'As questões geradas pela IA aparecem aqui antes de entrar no banco. Nada vai para o treino sem a sua aprovação.',
      h('button', { class: 'botao', type: 'button', onclick: () => app.abrirGerador() }, 'Gerar questões'));
  }
  revisao.indice = Math.min(Math.max(0, revisao.indice), lista.length - 1);
  const q = lista[revisao.indice];
  const fonteRef = (q.trechosFonte || [])[0];
  let fonte = null;
  if (fonteRef) {
    const chave = fonteRef.trechoId;
    if (revisao.fonte.has(chave)) {
      const t = revisao.fonte.get(chave);
      fonte = t ? trechoComCitacao(t.texto, fonteRef.citacao) : h('p', { class: 'suave' }, 'O material de origem não está mais na biblioteca. A citação guardada com a questão está acima.');
    } else {
      fonte = h('p', { class: 'carregando' }, 'Abrindo o trecho de origem…');
      if (!revisao.carregando.has(chave)) {
        revisao.carregando.add(chave);
        carregarTrechos(app, d.materiais, [{ materialId: fonteRef.materialId, trechoId: fonteRef.trechoId }])
          .then((r) => revisao.fonte.set(chave, r[0] || null), () => revisao.fonte.set(chave, null))
          .finally(() => { revisao.carregando.delete(chave); app.redesenhar(); });
      }
    }
  }
  const v = q.verificacao;
  const avisos = [];
  if (q.situacao === 'suspeita') avisos.push(h('div', { class: 'aviso critico' }, v?.verificada ? (v.resolvivel === false ? 'Suspeita: na segunda leitura, sem ver o gabarito, a IA disse que o trecho não permite decidir.' : `Suspeita: na segunda leitura, sem ver o gabarito, a IA respondeu ${v.resposta}; o gabarito é ${q.gabarito}.`) : 'Suspeita: contestada ou marcada com problema.'));
  else if (v && !v.verificada) avisos.push(h('div', { class: 'aviso' }, 'Esta questão não passou pela segunda leitura (a verificação falhou ou foi interrompida). Confira com mais cuidado.'));
  else if (v?.verificada) avisos.push(h('div', { class: 'aviso info' }, `Segunda leitura, sem ver o gabarito: a IA também respondeu ${v.resposta}. Isso reduz erros grosseiros, mas não garante a questão.`));
  if ((q.pistas || []).length) avisos.push(h('div', { class: 'aviso' }, `Possíveis pistas: ${q.pistas.join('; ')}.`));
  if (q.contestacao) avisos.push(h('div', { class: 'aviso' }, `Reavaliação anterior: ${ROTULO_VEREDITO[q.contestacao.veredito]}. ${q.contestacao.justificativa || ''}`));

  return h('div', { class: 'pilha' },
    h('div', { class: 'fila entre' },
      h('div', { class: 'fila' },
        h('button', { class: 'botao', type: 'button', disabled: revisao.indice === 0, 'aria-label': 'Anterior', onclick: () => { revisao.indice -= 1; app.redesenhar(); } }, '‹'),
        h('strong', { class: 'num' }, `Rascunho ${revisao.indice + 1} de ${lista.length}`),
        h('button', { class: 'botao', type: 'button', disabled: revisao.indice >= lista.length - 1, 'aria-label': 'Próximo', onclick: () => { revisao.indice += 1; app.redesenhar(); } }, '›')),
      h('span', { class: 'suave pequeno' }, 'Atalhos: A aprova, E edita, D descarta, C contesta, ← e → navegam')),
    h('section', { class: 'cartao pilha' },
      h('div', { class: 'fila' }, h('span', { class: 'pilula alerta' }, 'IA'), h('span', { class: ['pilula', q.situacao === 'suspeita' ? 'critico' : ''] }, ROTULO_SITUACAO[q.situacao]),
        h('span', { class: 'suave pequeno' }, [ROTULO_FORMATO[q.formato], q.geracao ? ROTULO_DIFICULDADE[q.geracao.dificuldade] : null, q.geracao ? ROTULO_TIPO_QUESTAO[q.geracao.tipo] : null].filter(Boolean).join(' · '))),
      h('div', { class: 'suave pequeno' }, tituloDosTemas(q.temas, d)),
      avisos,
      h('p', { class: 'texto-questao enunciado' }, q.enunciado),
      q.alternativas.length ? h('ul', { class: 'lista-simples' }, q.alternativas.map((a) => h('li', { class: a.letra === q.gabarito ? 'correta' : null }, h('strong', null, `${a.letra}) `), a.texto))) : null,
      h('div', { class: 'resultado ok' }, h('strong', null, `Gabarito: ${q.formato === 'certo_errado' ? (q.gabarito === 'C' ? 'Certo' : 'Errado') : q.gabarito}`)),
      h('div', { class: 'pilha-curta' }, h('div', { class: 'fila' }, h('h3', null, 'Explicação'), h('span', { class: 'pilula alerta' }, 'explicação por IA')), h('p', { class: 'texto-questao' }, q.explicacao)),
      fonteRef ? h('div', { class: 'pilha-curta' },
        h('div', { class: 'fila entre' }, h('h3', null, `Origem: ${fonteRef.materialTitulo || 'material'} · ${fonteRef.titulo || ''}`),
          d.materiais.some((m) => m.id === fonteRef.materialId) ? h('button', { class: 'botao pequeno', type: 'button', onclick: () => app.abrirMaterial(fonteRef.materialId, fonteRef.trechoId) }, 'Abrir na Biblioteca') : null),
        h('blockquote', { class: 'citacao' }, fonteRef.citacao),
        h('p', { class: 'suave pequeno' }, 'Citação conferida por código: ela existe, palavra por palavra, no trecho abaixo.'),
        fonte) : null,
      h('div', { class: 'fila entre' },
        h('div', { class: 'fila' },
          h('button', { class: 'botao perigo', type: 'button', onclick: () => descartar(app, q) }, 'Descartar'),
          h('button', { class: 'botao', type: 'button', onclick: () => app.editarQuestao(q) }, 'Editar'),
          iaDisponivel === false ? null : h('button', { class: 'botao', type: 'button', onclick: () => contestar(app, q) }, 'Contestar')),
        h('button', { class: 'botao grande primario', type: 'button', onclick: () => aprovar(app, q) }, 'Aprovar'))));
}

/** Atalhos da revisão de rascunhos. Só valem nessa aba, sem diálogo aberto e fora de campos de texto. */
export function registrarAtalhos(app, ativo) {
  document.addEventListener('keydown', (e) => {
    if (!ativo() || haDialogoAberto() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) return;
    const lista = rascunhosDe(dados(app));
    const q = lista[Math.min(revisao.indice, lista.length - 1)];
    if (!q) return;
    const tecla = e.key.toLowerCase();
    if (tecla === 'arrowright') { revisao.indice = Math.min(lista.length - 1, revisao.indice + 1); app.redesenhar(); }
    else if (tecla === 'arrowleft') { revisao.indice = Math.max(0, revisao.indice - 1); app.redesenhar(); }
    else if (tecla === 'a') aprovar(app, q);
    else if (tecla === 'd') descartar(app, q);
    else if (tecla === 'e') app.editarQuestao(q);
    else if (tecla === 'c') contestar(app, q);
    else return;
    e.preventDefault();
  });
}
