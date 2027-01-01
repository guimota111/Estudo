// Inicialização, navegação e moldura do app.
import { h, icone, limpar, haDialogoAberto, aoFecharDialogo } from './ui/dom.js';
import { criarStore } from './data/store.js';
import { adaptadorDb, adaptadorMemoria } from './data/adaptadores.js';
import { criarArquivos } from './data/arquivos.js';
import { decorridoMin } from './core/sessao.js';
import * as hoje from './ui/hoje.js';
import * as cronograma from './ui/cronograma.js';
import * as sessao from './ui/sessao.js';
import * as edital from './ui/edital.js';
import * as estatisticas from './ui/estatisticas.js';
import * as configuracoes from './ui/configuracoes.js';
import * as biblioteca from './ui/biblioteca.js';
import * as gerar from './ui/gerar.js';
import * as questoes from './ui/questoes.js';

const ROTAS = [
  { id: 'hoje', rotulo: 'Hoje', vista: hoje },
  { id: 'cronograma', rotulo: 'Cronograma', vista: cronograma },
  { id: 'sessao', rotulo: 'Sessão', vista: sessao },
  { id: 'edital', rotulo: 'Edital', vista: edital },
  { id: 'biblioteca', rotulo: 'Biblioteca', vista: biblioteca },
  { id: 'questoes', rotulo: 'Questões', vista: questoes },
  { id: 'estatisticas', rotulo: 'Estatísticas', vista: estatisticas },
  { id: 'configuracoes', rotulo: 'Configurações', vista: configuracoes },
];
const PRINCIPAIS = ['hoje', 'cronograma', 'sessao', 'edital'];

const el = {
  lateral: document.getElementById('lateral'),
  inferior: document.getElementById('inferior'),
  topo: document.getElementById('topo'),
  avisos: document.getElementById('avisos'),
  vista: document.getElementById('vista'),
};

const app = {
  store: null,
  rota: 'hoje',
  modoLocal: false,
  agora: () => new Date(),
  ir(rota) {
    if (location.hash.slice(1) === rota) { app.rota = rota; desenhar(true); }
    else location.hash = rota;
  },
  redesenhar: () => desenhar(false),
};

function rotaAtual() {
  const id = location.hash.slice(1);
  return ROTAS.find((r) => r.id === id) ? id : 'hoje';
}

function tempoDoCronometro(c) {
  const seg = Math.floor(decorridoMin(c, app.agora()) * 60);
  const hh = Math.floor(seg / 3600), mm = Math.floor((seg % 3600) / 60), ss = seg % 60;
  return `${hh ? `${hh}:` : ''}${String(mm).padStart(hh ? 2 : 1, '0')}:${String(ss).padStart(2, '0')}`;
}
app.tempoDoCronometro = tempoDoCronometro;

function itemNav(r, curto = false) {
  return h('a', { class: 'nav-item', href: `#${r.id}`, 'aria-current': app.rota === r.id ? 'page' : null, onclick: (e) => { e.preventDefault(); app.ir(r.id); } }, icone(r.id, curto ? 22 : 20), h('span', null, r.rotulo));
}

function desenharNavegacao() {
  limpar(el.lateral).append(
    h('div', { class: 'marca' }, 'Estudos PCDF', h('small', null, 'Perito Médico-Legista')),
    ...ROTAS.slice(0, 4).map((r) => itemNav(r)),
    h('div', { class: 'separador' }),
    ...ROTAS.slice(4).map((r) => itemNav(r)));
  const emMais = !PRINCIPAIS.includes(app.rota);
  limpar(el.inferior).append(
    ...ROTAS.filter((r) => PRINCIPAIS.includes(r.id)).map((r) => itemNav(r, true)),
    h('a', { class: 'nav-item', href: '#mais', 'aria-current': emMais ? 'page' : null, onclick: (e) => { e.preventDefault(); abrirMais(); } }, icone('mais', 22), h('span', null, 'Mais')));
}

function abrirMais() {
  app.rota = 'mais';
  desenhar(true);
}

function vistaMais() {
  return h('div', { class: 'cartao justo' }, h('ul', { class: 'lista' }, ROTAS.filter((r) => !PRINCIPAIS.includes(r.id)).map((r) =>
    h('li', null, itemNav(r)))));
}

function desenharTopo() {
  const st = app.store.estado;
  const rota = ROTAS.find((r) => r.id === app.rota);
  const c = app.store.cronometro();
  let sinc;
  if (st.semBanco) sinc = h('span', { class: 'chip-sinc erro' }, h('i'), 'Sem banco de dados');
  else if (st.erroAoSalvar) sinc = h('span', { class: 'chip-sinc erro', title: st.erroAoSalvar }, h('i'), 'Erro ao salvar');
  else if (st.salvando > 0) sinc = h('span', { class: 'chip-sinc salvando' }, h('i'), 'Salvando…');
  else if (!st.pronto) sinc = h('span', { class: 'chip-sinc salvando' }, h('i'), 'Carregando…');
  else sinc = h('span', { class: 'chip-sinc' }, h('i'), app.modoLocal ? 'Modo local (teste)' : 'Salvo');
  const chip = c && app.rota !== 'sessao' ? h('a', { class: ['chip-cronometro', c.estado !== 'rodando' ? 'pausado' : ''], href: '#sessao', onclick: (e) => { e.preventDefault(); app.ir('sessao'); } },
    h('span', { class: 'mono', id: 'chip-tempo' }, tempoDoCronometro(c)),
    c.estado === 'rodando' ? 'em andamento' : (c.estado === 'pausado' ? 'pausado' : 'aguardando registro')) : null;
  limpar(el.topo).append(...[h('h1', null, rota ? rota.rotulo : 'Mais'), chip, sinc].filter(Boolean));
}

function desenharAvisos() {
  const st = app.store.estado;
  const avisos = [];
  if (st.semBanco) avisos.push(h('div', { class: 'aviso critico' }, 'Esta visualização não tem acesso ao banco de dados, então nada pode ser lido nem gravado. Abra o artefato na sua conta do Claude.'));
  else if (st.erro) avisos.push(h('div', { class: 'aviso critico' }, 'A conexão com o banco de dados foi encerrada. Recarregue a página para continuar.'));
  else if (st.lento && !st.pronto) avisos.push(h('div', { class: 'aviso' }, 'O servidor ainda não confirmou os dados. O que aparece pode estar desatualizado, e gravar fica bloqueado até a confirmação.'));
  const esquema = app.store.esquema();
  if (esquema.situacao === 'migrar') avisos.push(h('div', { class: 'aviso' }, h('span', { class: 'cresce' }, 'Os dados estão em um formato anterior. Faça o backup e migre para voltar a gravar.'), h('a', { class: 'botao pequeno', href: '#configuracoes' }, 'Abrir Configurações')));
  if (esquema.situacao === 'app_antigo') avisos.push(h('div', { class: 'aviso critico' }, 'Os dados foram gravados por uma versão mais nova do app. Recarregue a página; gravar está bloqueado.'));
  if (st.erroAoSalvar) avisos.push(h('div', { class: 'aviso critico' }, st.erroAoSalvar));
  limpar(el.avisos).append(...avisos);
}

let pendente = false;
let apertando = false;
function campoEmFoco() {
  const a = document.activeElement;
  return a && el.vista.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !/^(checkbox|radio|button)$/.test(a.type || '');
}

/** Redesenha a tela. Com um campo em foco ou um diálogo aberto, espera para não perder o que está sendo digitado. */
function desenhar(forcar = false) {
  desenharTopo();
  desenharAvisos();
  desenharNavegacao();
  // Com um botão sendo apertado, redesenhar trocaria o botão de lugar e o clique se perderia.
  if (!forcar && (haDialogoAberto() || campoEmFoco() || apertando)) { pendente = true; return; }
  pendente = false;
  const rolagem = el.vista.scrollTop;
  const rota = ROTAS.find((r) => r.id === app.rota);
  let conteudo;
  try {
    conteudo = rota ? rota.vista.render(app) : vistaMais();
  } catch (e) {
    console.error(e);
    conteudo = h('div', { class: 'aviso critico' }, `Esta tela falhou ao abrir: ${e.message}`);
  }
  limpar(el.vista).append(...[conteudo].flat().filter(Boolean));
  // Sugestões para o campo "Material" das sessões: os títulos da biblioteca.
  let sugestoes = document.getElementById('lista-materiais');
  if (!sugestoes) { sugestoes = h('datalist', { id: 'lista-materiais' }); document.body.append(sugestoes); }
  sugestoes.replaceChildren(...app.store.materiais().filter((m) => m.situacao !== 'arquivado').map((m) => h('option', { value: m.titulo })));
  el.vista.scrollTop = forcar ? 0 : rolagem;
}

function aoTrocarRota() {
  app.rota = rotaAtual();
  desenhar(true);
  if (app.rota === 'estatisticas') app.store.carregarHistorico();
}

async function iniciar() {
  aplicarTema();
  let adaptador = null;
  // A conexão com o banco pode demorar: depois de 10 s, dizer isso em vez de parecer travado.
  const demora = setTimeout(() => { if (!app.store) el.vista.replaceChildren(h('p', { class: 'carregando' }, 'Ainda conectando ao banco de dados. Se demorar muito, confira a conexão e recarregue a página.')); }, 10_000);
  try {
    const db = window.claude?.use ? await window.claude.use('db') : null;
    if (db) adaptador = adaptadorDb(db);
  } catch (e) { adaptador = null; }
  // Fora do Claude (arquivo aberto no próprio computador): dados só em memória, para testar a interface.
  if (!adaptador && !window.claude && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
    adaptador = adaptadorMemoria(window.__DADOS_DE_TESTE__ || {});
    app.modoLocal = true;
  }
  clearTimeout(demora);
  app.arquivos = await criarArquivos({ local: app.modoLocal });
  app.store = criarStore(adaptador, { agora: app.agora });
  app.store.aoMudar(() => desenhar(false));
  app.rota = rotaAtual();
  app.store.iniciar();
  desenhar(true);
  addEventListener('hashchange', aoTrocarRota);
  el.vista.addEventListener('focusout', () => { if (pendente) setTimeout(() => { if (pendente) desenhar(false); }, 0); });
  // Enquanto o dedo ou o mouse está apertado, a tela não muda; o redesenho pendente roda depois do clique.
  const soltar = () => { apertando = false; if (pendente) setTimeout(() => { if (pendente && !apertando) desenhar(false); }, 0); };
  let seguranca = null;
  addEventListener('pointerdown', () => {
    apertando = true;
    // Se o dedo soltar fora da página, o "solta" não chega: a trava se desfaz sozinha.
    clearTimeout(seguranca);
    seguranca = setTimeout(soltar, 1500);
  }, true);
  addEventListener('blur', soltar);
  addEventListener('click', soltar);
  addEventListener('pointerup', () => setTimeout(soltar, 120), true);
  addEventListener('pointercancel', soltar, true);
  aoFecharDialogo(() => { if (pendente) desenhar(false); });
  // Relógio: atualiza só o texto do cronômetro; vira o dia à meia-noite de São Paulo.
  let diaVisto = null;
  setInterval(() => {
    const c = app.store.cronometro();
    if (c) for (const id of ['chip-tempo', 'relogio']) { const n = document.getElementById(id); if (n) n.textContent = tempoDoCronometro(c); }
    const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(app.agora());
    if (diaVisto && dia !== diaVisto) desenhar(false);
    diaVisto = dia;
  }, 1000);
  if (app.rota === 'estatisticas') app.store.carregarHistorico();
  // Atalhos entre telas, para os módulos não dependerem uns dos outros.
  app.abrirMaterial = (materialId, trechoId = null) => biblioteca.abrirMaterial(app, materialId, trechoId);
  app.abrirGerador = () => { questoes.ui.aba = 'gerar'; app.ir('questoes'); };
  app.abrirRascunhos = () => { questoes.ui.aba = 'rascunhos'; gerar.revisao.indice = 0; app.ir('questoes'); };
  app.editarQuestao = (q) => questoes.editarQuestao(app, q);
  app.autoexplicar = (temaId, outroId = null) => gerar.autoexplicar(app, temaId, outroId);
  app.contestar = (q) => gerar.contestar(app, q);
  gerar.registrarAtalhos(app, () => app.rota === 'questoes' && questoes.ui.aba === 'rascunhos');
  window.__app = app;
  // Numa atualização do app com a página aberta, o rascunho da próxima sessão é mantido.
  try {
    const quente = window.claude?.hot;
    if (quente?.snapshot) quente.snapshot(() => ({ rascunho: { ...sessao.rascunho } }));
    if (quente?.ready) quente.ready((salvo) => { if (salvo?.rascunho) { Object.assign(sessao.rascunho, salvo.rascunho); desenhar(false); } });
  } catch (e) { /* recurso opcional */ }
}

/** Tema: segue o Claude por padrão; a escolha manual vale só neste aparelho. */
export function aplicarTema(escolha) {
  let tema = escolha;
  try {
    if (tema === undefined) tema = localStorage.getItem('estudo.tema') || 'auto';
    else localStorage.setItem('estudo.tema', tema);
  } catch (e) { tema = tema || 'auto'; }
  const raiz = document.documentElement;
  if (raiz.dataset.temaDoHost === undefined) raiz.dataset.temaDoHost = raiz.dataset.theme || '';
  if (tema === 'claro') raiz.dataset.theme = 'light';
  else if (tema === 'escuro') raiz.dataset.theme = 'dark';
  else if (raiz.dataset.temaDoHost) raiz.dataset.theme = raiz.dataset.temaDoHost;
  else delete raiz.dataset.theme;
  return tema;
}
app.aplicarTema = aplicarTema;

iniciar();
