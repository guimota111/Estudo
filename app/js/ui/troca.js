// Troca de edital: colar o texto novo, estruturar, ver a correspondência proposta entre temas antigos e novos,
// revisar e confirmar. O histórico acompanha os temas correspondentes; os removidos ficam arquivados.
import { h, campo, seletor, torrada, confirmar, segmentado } from './dom.js';
import { dados, pilulaEstado } from './comum.js';
import { lerArquivoDeTexto } from './pdf.js';
import { pedirTexto, obterIA } from './ia.js';
import { exportarBackup } from '../data/repositorio.js';
import { dividirEmBlocos, extrairJSONTolerante } from '../core/importacao.js';
import { documentosDoEdital } from '../core/edital.js';
import { estruturarPorNumeracao, promptEstruturar, validarArvoreDaIA, comIds, folhasComCaminho, correspondenciaPorTitulo, promptCorresponder, validarCorrespondencia, planejarTroca, reescreverIds, mudou, temHistorico } from '../core/troca.js';
import { ESQUEMA } from '../core/config.js';
import { diaSP } from '../core/tempo.js';

const POR_PAGINA = 30;
const LOTE = 90;
function novo() {
  return { passo: 1, nome: '', banca: '', texto: '', info: '', lendo: false, arvore: null, origem: null, estruturando: { rodando: false, erro: null },
    json: null, docs: null, mapa: new Map(), correspondendo: { rodando: false, feito: 0, total: 0, erro: null }, filtro: 'todos', pagina: 0, aplicando: null, backupAntes: true };
}
let tr = novo();
let iaDisponivel = null;
obterIA().then((ia) => { iaDisponivel = Boolean(ia); });

export const emAndamento = () => tr.passo > 1 || tr.texto.trim().length > 0;
export const reiniciar = () => { tr = novo(); };

function juntarDisciplinas(listas) {
  const porNome = new Map();
  for (const d of listas.flat()) {
    const atual = porNome.get(d.nome);
    if (!atual) porNome.set(d.nome, { ...d, temas: [...d.temas] });
    else { atual.temas.push(...d.temas.filter((t) => !atual.temas.some((x) => x.titulo === t.titulo))); if (!atual.grupo) atual.grupo = d.grupo; }
  }
  return { disciplinas: [...porNome.values()] };
}

async function estruturarComIA(app) {
  if (tr.estruturando.rodando) return;
  tr.estruturando = { rodando: true, erro: null, feito: 0 };
  app.redesenhar();
  try {
    const blocos = dividirEmBlocos(tr.texto, { tamanho: 14000, sobreposicao: 0 });
    tr.estruturando.total = blocos.length;
    const partes = [];
    for (const b of blocos) {
      const { texto } = await pedirTexto(promptEstruturar(b.texto));
      partes.push(validarArvoreDaIA(extrairJSONTolerante(texto).itens, tr.texto).disciplinas);
      tr.estruturando.feito += 1;
      app.redesenhar();
    }
    const arvore = juntarDisciplinas(partes);
    if (!arvore.disciplinas.length) throw new Error('A IA não devolveu nenhuma disciplina válida para este texto.');
    tr.arvore = arvore;
    tr.origem = 'ia';
    tr.passo = 2;
    tr.estruturando = { rodando: false, erro: null };
  } catch (e) {
    tr.estruturando = { rodando: false, erro: e.cancelado ? null : e.message };
  }
  app.redesenhar();
}

function estruturarSemIA(app) {
  const arvore = estruturarPorNumeracao(tr.texto);
  if (!arvore.disciplinas.length) return torrada('Não reconheci disciplinas neste texto. O formato esperado é "NOME DA DISCIPLINA: 1 Tema. 1.1 Subtema…". Tente com a IA.', 'erro');
  tr.arvore = arvore;
  tr.origem = 'numeracao';
  tr.passo = 2;
  return app.redesenhar();
}

function antigasDe(d) {
  return folhasComCaminho(d.disciplinas.filter((x) => !x.arquivado), d.temas.filter((t) => !t.arquivado));
}

function irParaCorrespondencia(app) {
  const d = dados(app);
  if (!tr.nome.trim()) return torrada('Dê um nome ao edital novo.', 'erro');
  if (tr.arvore.disciplinas.some((x) => !x.grupo)) return torrada('Escolha o grupo (gerais ou específicos) de todas as disciplinas.', 'erro');
  const ano = d.hoje.slice(0, 4);
  const id = `e${ano}${Date.now().toString(36).slice(-4)}`;
  const json = comIds(tr.arvore, { id, nome: tr.nome.trim(), banca: tr.banca.trim(), fonte: 'Texto colado na troca de edital' });
  const { erros, docs } = documentosDoEdital(json);
  if (erros.length) return torrada(`A árvore nova tem problemas: ${erros.slice(0, 2).join(' ')}`, 'erro');
  tr.json = json;
  tr.docs = docs;
  tr.mapa = correspondenciaPorTitulo(antigasDe(d), folhasComCaminho(docs.disciplinas, docs.temas));
  tr.passo = 3;
  tr.pagina = 0;
  return app.ir('edital');
}

/** Um clique: a IA propõe a correspondência dos temas antigos que ainda não têm par. */
async function proporComIA(app) {
  if (tr.correspondendo.rodando) return;
  const d = dados(app);
  const novas = folhasComCaminho(tr.docs.disciplinas, tr.docs.temas);
  const pendentes = antigasDe(d).filter((a) => !tr.mapa.has(a.id));
  if (!pendentes.length) return;
  const idsNovos = new Set(novas.map((n) => n.id));
  tr.correspondendo = { rodando: true, feito: 0, total: Math.ceil(pendentes.length / LOTE), erro: null };
  app.redesenhar();
  try {
    for (let i = 0; i < pendentes.length; i += LOTE) {
      const lote = pendentes.slice(i, i + LOTE);
      const { texto } = await pedirTexto(promptCorresponder(lote, novas));
      const proposta = validarCorrespondencia(extrairJSONTolerante(texto).itens, new Set(lote.map((a) => a.id)), idsNovos);
      for (const [antigo, v] of proposta) if (!tr.mapa.has(antigo)) tr.mapa.set(antigo, v);
      tr.correspondendo.feito += 1;
      app.redesenhar();
    }
    tr.correspondendo = { rodando: false, feito: 0, total: 0, erro: null };
  } catch (e) {
    tr.correspondendo = { ...tr.correspondendo, rodando: false, erro: e.cancelado ? null : e.message };
  }
  app.redesenhar();
}

function planoAtual(d) {
  const antigoEdital = d.editais.find((e) => !e.arquivado) || { id: 'sem-edital', nome: 'edital anterior' };
  const mapa = new Map([...tr.mapa].map(([a, v]) => [a, v.novo]));
  return planejarTroca({
    editalAntigo: antigoEdital,
    disciplinasAntigas: d.disciplinas.filter((x) => !x.arquivado),
    temasAntigos: d.temas.filter((t) => !t.arquivado),
    docsNovos: tr.docs, mapa, agora: new Date(),
  });
}

async function aplicar(app, aoConcluir) {
  const d = dados(app);
  if (d.cronometro || d.treino || d.simulado || app.store.rascunhoDiscursiva()) return torrada('Conclua ou descarte a sessão, o treino, o simulado ou a discursiva em andamento antes de trocar de edital.', 'erro');
  const plano = planoAtual(d);
  const ok = await confirmar('Trocar de edital?',
    `${plano.resumo.temasNovos} temas novos entram; ${plano.resumo.comHistorico} já chegam com histórico. ${plano.resumo.mapeados} temas antigos têm correspondência e ${plano.resumo.removidos} ficam arquivados sem par${plano.resumo.removidosComHistorico ? ` (${plano.resumo.removidosComHistorico} deles com histórico, que fica guardado no tema arquivado)` : ''}. Nada é apagado.`,
    { rotulo: 'Trocar de edital' });
  if (!ok) return null;
  tr.aplicando = { feito: 0, total: 0, etapa: 'Preparando…' };
  app.redesenhar();
  const passo = (etapa) => { tr.aplicando.etapa = etapa; const el = document.getElementById('troca-progresso'); if (el) el.textContent = `${etapa} (${tr.aplicando.feito} gravações)`; };
  const grava = async (fn) => { await fn(); tr.aplicando.feito += 1; if (tr.aplicando.feito % 10 === 0) passo(tr.aplicando.etapa); };
  try {
    if (tr.backupAntes) {
      passo('Gerando o backup…');
      const backup = await exportarBackup(app.store.adaptador, { agora: app.agora(), esquema: ESQUEMA });
      const downloads = window.claude?.use ? await window.claude.use('downloads') : null;
      if (!downloads) throw new Error('O download do backup não está disponível nesta visualização. Faça o backup em Configurações (ou desmarque a opção) e tente de novo.');
      try { await downloads.save({ filename: `estudos-pcdf-backup-${diaSP(app.agora())}-antes-da-troca-de-edital.json`, data: JSON.stringify(backup, null, 1) }); }
      catch (e) { throw new Error('O backup não foi salvo. Salve-o, ou desmarque a opção para trocar sem ele.'); }
    }
    const st = app.store;
    // 1. O que é novo entra primeiro (nada antigo é tocado ainda).
    passo('Gravando o edital novo…');
    await grava(() => st.salvarEdital(plano.edital));
    for (const x of plano.disciplinasNovas) await grava(() => st.salvarDisciplina(x));
    for (const t of plano.temasNovos) await grava(() => st.salvarTema(t));
    // 2. Referências vivas passam a apontar para os temas novos.
    passo('Atualizando questões, materiais e agenda…');
    const subst = new Map([...tr.mapa].filter(([, v]) => v.novo).map(([a, v]) => [a, v.novo]));
    for (const q of d.questoes) { const temas = reescreverIds(q.temas, subst); if (mudou(temas, q.temas)) await grava(() => st.salvarQuestao({ ...q, temas })); }
    for (const m of d.materiais) {
      const temas = reescreverIds(m.temas, subst);
      const porTrecho = Object.fromEntries(Object.entries(m.temasPorTrecho || {}).map(([k, v]) => [k, reescreverIds(v, subst)]));
      const sugestoes = Object.fromEntries(Object.entries(m.sugestoes || {}).map(([k, v]) => [k, reescreverIds(v, subst)]));
      if (mudou(temas, m.temas) || JSON.stringify(porTrecho) !== JSON.stringify(m.temasPorTrecho || {}) || JSON.stringify(sugestoes) !== JSON.stringify(m.sugestoes || {})) await grava(() => st.salvarMaterial({ ...m, temas, temasPorTrecho: porTrecho, sugestoes }));
    }
    for (const a of d.agenda) { const temaIds = reescreverIds(a.temaIds, subst); if (mudou(temaIds, a.temaIds)) await grava(() => st.salvarAgenda({ ...a, temaIds })); }
    if (d.confusoes.length) {
      const pares = d.confusoes.map((p) => ({ ...p, a: subst.get(p.a) || p.a, b: subst.get(p.b) || p.b })).filter((p) => p.a !== p.b);
      await grava(() => st.salvarConfusoes(pares));
    }
    // 3. Por último, o edital antigo é arquivado (com todo o histórico dentro).
    passo('Arquivando o edital anterior…');
    for (const t of plano.temasArquivados) await grava(() => st.salvarTema(t));
    for (const x of plano.disciplinasArquivadas) await grava(() => st.salvarDisciplina(x));
    if (plano.editalAntigo.id !== 'sem-edital') await grava(() => st.salvarEdital(plano.editalAntigo));
    torrada(`Edital trocado: ${plano.resumo.temasNovos} temas novos, ${plano.resumo.comHistorico} com histórico. Confira em Configurações o formato da prova e, aqui, os pesos das disciplinas.`);
    tr = novo();
    aoConcluir();
  } catch (e) {
    tr.aplicando = null;
    torrada(`A troca parou: ${e.message} Se algo ficou pela metade, restaure o backup em Configurações.`, 'erro');
    app.redesenhar();
  }
  return null;
}

function passo1(app, aoCancelar) {
  const arquivo = h('input', { type: 'file', id: 'troca-arquivo', accept: '.pdf,.txt,.md,application/pdf,text/plain', hidden: true, onchange: async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    tr.lendo = true; tr.info = `Lendo ${f.name}…`; app.redesenhar();
    try { const r = await lerArquivoDeTexto(f); tr.texto = r.texto; tr.info = r.escaneado ? 'Este PDF quase não tem texto: parece escaneado. Cole o texto do conteúdo programático.' : `${f.name}: ${r.paginas.length} páginas. Apague do texto o que não for conteúdo programático, se quiser reduzir os pedidos.`; }
    catch (erro) { tr.info = ''; torrada(erro.message, 'erro'); }
    tr.lendo = false; app.redesenhar();
  } });
  const temTexto = () => tr.texto.trim().length > 200;
  const nPedidos = () => dividirEmBlocos(tr.texto, { tamanho: 14000, sobreposicao: 0 }).length;
  const bIA = iaDisponivel === false ? null : h('button', { class: 'botao primario', type: 'button', disabled: !temTexto() || tr.estruturando.rodando, onclick: () => estruturarComIA(app) }, tr.estruturando.rodando ? `Estruturando: pedido ${(tr.estruturando.feito || 0) + 1} de ${tr.estruturando.total || '?'}…` : 'Estruturar com a IA');
  const bNum = h('button', { class: 'botao', type: 'button', disabled: !temTexto() || tr.estruturando.rodando, onclick: () => estruturarSemIA(app) }, 'Estruturar pela numeração, sem IA');
  const ajuda = h('p', { class: 'suave pequeno' });
  const atualizar = () => { if (bIA) bIA.disabled = !temTexto() || tr.estruturando.rodando; bNum.disabled = !temTexto() || tr.estruturando.rodando; ajuda.textContent = temTexto() ? `Com a IA: ${nPedidos()} ${nPedidos() === 1 ? 'pedido' : 'pedidos'} do seu plano Claude. Os títulos são conferidos com o texto; o que não bater vem marcado.` : 'Cole o conteúdo programático (o anexo com as disciplinas e os temas).'; };
  atualizar();
  return h('div', { class: 'pilha' },
    h('section', { class: 'cartao pilha' },
      h('div', { class: 'fila entre' }, h('div', null, h('h2', null, 'Trocar de edital: texto novo'),
        h('p', { class: 'suave pequeno' }, 'O edital atual continua valendo até você confirmar no último passo. Nada é gravado antes disso.')),
        h('button', { class: 'botao', type: 'button', onclick: aoCancelar }, 'Cancelar')),
      h('div', { class: 'campos' },
        campo('Nome do edital novo', h('input', { type: 'text', id: 'troca-nome', value: tr.nome, placeholder: 'Edital PCDF 2027', oninput: (e) => { tr.nome = e.target.value; } })),
        campo('Banca', h('input', { type: 'text', id: 'troca-banca', value: tr.banca, oninput: (e) => { tr.banca = e.target.value; } }))),
      h('div', { class: 'fila' }, h('button', { class: 'botao', type: 'button', disabled: tr.lendo, onclick: () => arquivo.click() }, 'Enviar PDF ou texto'), h('span', { class: 'pequeno' }, tr.info)),
      h('textarea', { id: 'troca-texto', rows: 10, 'aria-label': 'Conteúdo programático do edital novo', placeholder: 'Ou cole aqui o conteúdo programático', oninput: (e) => { tr.texto = e.target.value; atualizar(); } }, tr.texto),
      ajuda,
      tr.estruturando.erro ? h('div', { class: 'aviso critico' }, tr.estruturando.erro) : null,
      h('div', { class: 'fila' }, bIA, bNum), arquivo));
}

function passo2(app) {
  const a = tr.arvore;
  const naoLiterais = a.disciplinas.reduce((s, d) => s + d.temas.reduce((x, t) => x + (t.literal === false ? 1 : 0) + t.subtemas.filter((k) => k.literal === false).length, 0), 0);
  const folhas = a.disciplinas.reduce((s, d) => s + d.temas.reduce((x, t) => x + (t.subtemas.length || 1), 0), 0);
  return h('div', { class: 'pilha' },
    h('section', { class: 'cartao pilha' },
      h('div', { class: 'fila entre' }, h('div', null, h('h2', null, `Árvore do edital novo: ${a.disciplinas.length} disciplinas, ${folhas} unidades de estudo`),
        h('p', { class: 'suave pequeno' }, `Estruturada ${tr.origem === 'ia' ? 'pela IA' : 'pela numeração'}. Confira os nomes e os grupos; você poderá editar a árvore depois, na tela Edital.`)),
        h('button', { class: 'botao', type: 'button', onclick: () => { tr.passo = 1; app.redesenhar(); } }, 'Voltar ao texto')),
      naoLiterais ? h('div', { class: 'aviso critico' }, `${naoLiterais} ${naoLiterais === 1 ? 'título não está' : 'títulos não estão'} literalmente no texto colado. Eles aparecem marcados: confira ou remova.`) : null),
    h('section', { class: 'cartao justo' }, a.disciplinas.map((d, i) => h('details', { class: 'disciplina', open: a.disciplinas.length <= 3 },
      h('summary', null, h('div', null, h('h3', null, d.nome), h('div', { class: 'suave pequeno', style: { 'padding-left': '16px' } }, `${d.temas.length} temas · ${d.grupo === 'gerais' ? 'Conhecimentos gerais' : d.grupo === 'especificos' ? 'Conhecimentos específicos' : 'grupo a definir'}`)), h('span')),
      h('div', { class: 'ferramentas-disc' },
        campo('Nome', h('input', { type: 'text', id: `troca-disc-${i}`, value: d.nome, oninput: (e) => { d.nome = e.target.value; } })),
        campo('Grupo', seletor(`troca-grupo-${i}`, [{ valor: '', rotulo: 'Escolha' }, { valor: 'gerais', rotulo: 'Conhecimentos gerais' }, { valor: 'especificos', rotulo: 'Conhecimentos específicos' }], d.grupo || '', (v) => { d.grupo = v || null; app.redesenhar(); })),
        h('button', { class: 'botao pequeno perigo', type: 'button', onclick: () => { a.disciplinas.splice(i, 1); app.redesenhar(); } }, 'Remover disciplina')),
      h('ul', { class: 'temas' }, d.temas.flatMap((t, j) => [
        h('li', { class: ['tema', t.subtemas.length ? 'pai' : ''] }, h('span', { class: 'cod' }, t.codigo), h('span', { class: 'tit' }, t.titulo),
          h('span', { class: 'acoes' }, t.literal === false ? h('span', { class: 'pilula critico' }, 'não está no texto') : null,
            h('button', { class: 'botao pequeno', type: 'button', 'aria-label': `Remover ${t.titulo}`, onclick: () => { d.temas.splice(j, 1); app.redesenhar(); } }, 'Remover'))),
        ...t.subtemas.map((s, k) => h('li', { class: 'tema sub' }, h('span', { class: 'cod' }, s.codigo), h('span', { class: 'tit' }, s.titulo),
          h('span', { class: 'acoes' }, s.literal === false ? h('span', { class: 'pilula critico' }, 'não está no texto') : null,
            h('button', { class: 'botao pequeno', type: 'button', 'aria-label': `Remover ${s.titulo}`, onclick: () => { t.subtemas.splice(k, 1); app.redesenhar(); } }, 'Remover')))),
      ]))))),
    h('div', { class: 'fila' }, h('button', { class: 'botao grande primario', type: 'button', onclick: () => irParaCorrespondencia(app) }, 'Seguir para a correspondência de temas')));
}

function passo3(app, aoConcluir) {
  const d = dados(app);
  const antigas = antigasDe(d);
  const temaPorId = new Map(d.temas.map((t) => [t.id, t]));
  const novas = folhasComCaminho(tr.docs.disciplinas, tr.docs.temas);
  const opcoes = [{ valor: '', rotulo: 'Sem correspondência (arquivar)' }, ...novas.map((n) => ({ valor: n.id, rotulo: n.caminho.length > 110 ? `${n.caminho.slice(0, 110)}…` : n.caminho }))];
  const semPar = antigas.filter((a) => !tr.mapa.has(a.id));
  const comHist = antigas.filter((a) => temHistorico(temaPorId.get(a.id)));
  let lista = antigas;
  if (tr.filtro === 'historico') lista = comHist;
  if (tr.filtro === 'sem') lista = antigas.filter((a) => !tr.mapa.get(a.id)?.novo);
  const paginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  tr.pagina = Math.min(tr.pagina, paginas - 1);
  const resumo = planoAtual(d).resumo;
  const rotuloOrigem = (v) => (!v ? null : v.origem === 'titulo' ? ['título igual', 'ok'] : v.origem === 'voce' ? ['escolha sua', ''] : [`IA: confiança ${v.confianca === 'media' ? 'média' : v.confianca}`, v.confianca === 'alta' ? '' : 'alerta']);
  const navegacao = paginas > 1 ? h('div', { class: 'fila' },
    h('button', { class: 'botao pequeno', type: 'button', disabled: tr.pagina === 0, onclick: () => { tr.pagina -= 1; app.ir('edital'); } }, '‹ Anteriores'),
    h('span', { class: 'suave pequeno num' }, `${tr.pagina * POR_PAGINA + 1} a ${Math.min(lista.length, (tr.pagina + 1) * POR_PAGINA)} de ${lista.length}`),
    h('button', { class: 'botao pequeno', type: 'button', disabled: tr.pagina >= paginas - 1, onclick: () => { tr.pagina += 1; app.ir('edital'); } }, 'Próximos ›')) : null;
  return h('div', { class: 'pilha' },
    h('section', { class: 'cartao pilha' },
      h('div', { class: 'fila entre' }, h('div', null, h('h2', null, `Correspondência: ${d.editais.find((e) => !e.arquivado)?.nome || 'edital atual'} → ${tr.nome.trim()}`),
        h('p', { class: 'suave pequeno' }, 'Para cada tema antigo, escolha o tema novo que cobre o mesmo conteúdo. O histórico (estado, revisões, cartão) vai junto. Sem correspondência, o tema antigo fica arquivado, com o histórico guardado.')),
        h('button', { class: 'botao', type: 'button', disabled: Boolean(tr.aplicando), onclick: () => { tr.passo = 2; app.redesenhar(); } }, 'Voltar à árvore')),
      h('div', { class: 'resumo-dia' },
        h('div', { class: 'medida' }, h('span', { class: 'rot' }, 'Temas antigos'), h('span', { class: 'valor' }, String(antigas.length)), h('span', { class: 'nota' }, `${comHist.length} com histórico`)),
        h('div', { class: 'medida' }, h('span', { class: 'rot' }, 'Com correspondência'), h('span', { class: 'valor' }, String(resumo.mapeados)), h('span', { class: 'nota' }, `${semPar.length} ainda sem proposta`)),
        h('div', { class: 'medida' }, h('span', { class: 'rot' }, 'Ficam arquivados'), h('span', { class: 'valor' }, String(antigas.length - antigas.filter((a) => tr.mapa.get(a.id)?.novo).length)), h('span', { class: 'nota' }, resumo.removidosComHistorico ? `${resumo.removidosComHistorico} com histórico` : 'nenhum com histórico')),
        h('div', { class: 'medida' }, h('span', { class: 'rot' }, 'Temas novos'), h('span', { class: 'valor' }, String(novas.length)), h('span', { class: 'nota' }, `${resumo.comHistorico} chegam com histórico`))),
      tr.correspondendo.erro ? h('div', { class: 'aviso critico' }, tr.correspondendo.erro) : null,
      h('div', { class: 'fila' },
        iaDisponivel === false || !semPar.length ? null : h('button', { class: 'botao primario', type: 'button', disabled: tr.correspondendo.rodando, onclick: () => proporComIA(app) },
          tr.correspondendo.rodando ? `Propondo: pedido ${tr.correspondendo.feito + 1} de ${tr.correspondendo.total}…` : `Propor com a IA para ${semPar.length} ${semPar.length === 1 ? 'tema' : 'temas'} (${Math.ceil(semPar.length / LOTE)} ${Math.ceil(semPar.length / LOTE) === 1 ? 'pedido' : 'pedidos'})`),
        segmentado([{ valor: 'todos', rotulo: 'Todos' }, { valor: 'historico', rotulo: 'Com histórico' }, { valor: 'sem', rotulo: 'Sem correspondência' }], tr.filtro, (v) => { tr.filtro = v; tr.pagina = 0; app.redesenhar(); }, 'Filtro'))),
    navegacao,
    h('section', { class: 'cartao justo' }, lista.length ? h('ul', { class: 'lista' }, lista.slice(tr.pagina * POR_PAGINA, (tr.pagina + 1) * POR_PAGINA).map((a) => {
      const t = temaPorId.get(a.id);
      const v = tr.mapa.get(a.id);
      const o = rotuloOrigem(v);
      return h('li', { class: 'linha-troca' },
        h('div', { class: 'pilha-curta' }, h('span', null, a.caminho),
          h('div', { class: 'fila' }, pilulaEstado(t.estado, { manual: t.estadoManual }), (t.revisoes || []).length ? h('span', { class: 'suave pequeno' }, `${t.revisoes.length} ${t.revisoes.length === 1 ? 'recuperação' : 'recuperações'}`) : null)),
        h('div', { class: 'pilha-curta' },
          seletor(`troca-${a.id}`, opcoes, v?.novo || '', (valor) => { tr.mapa.set(a.id, { novo: valor || null, origem: 'voce' }); app.redesenhar(); }),
          h('div', { class: 'fila' }, !v ? h('span', { class: 'pilula alerta' }, 'sem proposta') : (o ? h('span', { class: ['pilula', o[1]] }, o[0]) : null),
            v && !v.novo ? h('span', { class: 'suave pequeno' }, 'será arquivado') : null)));
    })) : h('p', { class: 'suave', style: { padding: '16px' } }, 'Nenhum tema neste filtro.')),
    navegacao,
    h('section', { class: 'cartao pilha' },
      h('h2', null, 'Confirmar'),
      h('label', { class: 'marcar' }, h('input', { type: 'checkbox', id: 'troca-backup', checked: tr.backupAntes, onchange: (e) => { tr.backupAntes = e.target.checked; } }), h('span', null, 'Baixar um backup antes de trocar (recomendado: é o caminho de volta)')),
      h('p', { class: 'suave pequeno', id: 'troca-progresso' }, tr.aplicando ? `${tr.aplicando.etapa} (${tr.aplicando.feito} gravações)` : 'A troca grava primeiro o edital novo, depois atualiza questões, materiais e agenda, e por último arquiva o edital anterior. Sessões e tentativas antigas passam a contar nos temas novos correspondentes.'),
      h('div', { class: 'fila' },
        h('button', { class: 'botao grande primario', type: 'button', disabled: Boolean(tr.aplicando) || !app.store.podeGravar(), onclick: () => aplicar(app, aoConcluir) }, tr.aplicando ? 'Trocando…' : 'Trocar de edital'),
        h('button', { class: 'botao perigo', type: 'button', disabled: Boolean(tr.aplicando), onclick: async () => { if (await confirmar('Desistir da troca?', 'A árvore nova e a correspondência feitas até aqui se perdem. Nada foi gravado.', { rotulo: 'Desistir', perigo: true })) { tr = novo(); aoConcluir(); } } }, 'Desistir'))));
}

export function render(app, { aoSair }) {
  if (tr.passo === 3 && tr.docs) return passo3(app, aoSair);
  if (tr.passo === 2 && tr.arvore) return passo2(app);
  tr.passo = 1;
  return passo1(app, async () => { if (!emAndamento() || await confirmar('Cancelar a troca?', 'O texto colado se perde. Nada foi gravado.', { rotulo: 'Cancelar a troca', perigo: true })) { tr = novo(); aoSair(); } });
}
