// Tela Questões: treinar, banco de questões e importação de provas.
import { h, vazio, campo, seletor, segmentado, torrada, confirmar, abrirDialogo } from './dom.js';
import { dados, escolherTemas, tituloDosTemas } from './comum.js';
import { tentar } from './acoes.js';
import * as treino from './treino.js';
import * as importar from './importar.js';
import * as gerar from './gerar.js';
import * as simulado from './simulado.js';
import * as discursiva from './discursiva.js';
import { novaQuestao, validarQuestao, incompleta, treinavel, marcarQuestao, alertaLegislacao, FORMATOS, ROTULO_FORMATO, ORIGENS, ROTULO_ORIGEM, SITUACOES, ROTULO_SITUACAO, ROTULO_CONFIANCA, LETRAS } from '../core/questoes.js';
import { novoId } from '../core/sessao.js';
import { dataBR } from '../core/tempo.js';

export const ui = { aba: 'treinar', busca: '', origem: '', situacao: '', cadernoId: '', disciplinaId: '', pagina: 0 };
const POR_PAGINA = 25;
const normal = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Abre a aba de treino já com um filtro (usado pelo plano de Hoje). */
export function abrirTreino(app, predefinicao = {}) {
  Object.assign(treino.filtro, { origem: '', disciplinaId: '', cadernoId: '', temaIds: [], soVencidas: false }, predefinicao);
  ui.aba = 'treinar';
  app.ir('questoes');
}

async function cadernoManual(app) {
  const ano = dados(app).hoje.slice(0, 4);
  const id = `manual-${ano}`;
  if (!app.store.estado.colecoes.cadernos[id]) {
    await app.store.salvarCaderno({ id, nome: `Questões manuais de ${ano}`, tipo: 'manual', criadoEm: app.agora().toISOString() });
  }
  return id;
}

/** Editor de questão (nova ou existente). */
export async function editarQuestao(app, existente = null) {
  const d = dados(app);
  const q = existente ? structuredClone(existente) : novaQuestao({ id: novoId('q'), cadernoId: null, origem: 'manual', formato: d.cfg.prova.formato, situacao: 'aprovada' }, app.agora());
  const nAlt = Math.max(5, (q.alternativas || []).length);
  const alts = Array.from({ length: nAlt }, (_, i) => (q.alternativas || [])[i] || { letra: LETRAS[i], texto: '' });
  const areaAlts = h('div', { class: 'pilha-curta' });
  const caixaGabarito = h('div');
  const etiquetas = h('div');
  const desenharGabarito = () => {
    const opcoes = q.formato === 'certo_errado' ? [['C', 'Certo'], ['E', 'Errado']] : (q.formato === 'multipla_escolha' ? alts.filter((a) => a.texto.trim()).map((a) => [a.letra, a.letra]) : []);
    caixaGabarito.replaceChildren(q.formato === 'discursiva'
      ? h('p', { class: 'suave pequeno' }, 'Questão discursiva não tem gabarito objetivo; use a explicação como padrão de resposta.')
      : campo('Gabarito', seletor('q-gabarito', [{ valor: '', rotulo: 'Sem gabarito (incompleta)' }, ...opcoes.map(([v, r]) => ({ valor: v, rotulo: r }))], opcoes.some(([v]) => v === q.gabarito) ? q.gabarito : '', (v) => { q.gabarito = v || null; })));
  };
  const desenharAlts = () => {
    areaAlts.hidden = q.formato !== 'multipla_escolha';
    areaAlts.replaceChildren(h('span', { class: 'rotulo' }, 'Alternativas'), ...alts.map((a, i) => h('div', { class: 'fila' },
      h('strong', { style: { width: '18px' } }, a.letra),
      h('input', { type: 'text', id: `q-alt-${i}`, class: 'cresce', value: a.texto, oninput: (e) => { a.texto = e.target.value; }, onchange: desenharGabarito }))));
  };
  const desenharTemas = () => {
    etiquetas.replaceChildren(h('span', { class: q.temas.length ? null : 'suave pequeno' }, q.temas.length ? tituloDosTemas(q.temas, d, { max: 4 }) : 'Sem tema'));
  };
  desenharAlts(); desenharGabarito(); desenharTemas();
  const importada = existente && existente.origem !== 'manual';
  const corpo = [
    h('div', { class: 'campos' },
      campo('Formato', seletor('q-formato', FORMATOS.map((f) => ({ valor: f, rotulo: ROTULO_FORMATO[f] })), q.formato, (v) => { q.formato = v; if (!['C', 'E'].includes(q.gabarito) && v === 'certo_errado') q.gabarito = null; desenharAlts(); desenharGabarito(); })),
      campo('Situação', seletor('q-situacao', SITUACOES.map((x) => ({ valor: x, rotulo: ROTULO_SITUACAO[x] })), q.situacao, (v) => { q.situacao = v; })),
      campo('Origem', importada ? h('input', { type: 'text', id: 'q-origem', value: ROTULO_ORIGEM[q.origem], disabled: true }) : h('input', { type: 'text', id: 'q-origem', value: 'Manual', disabled: true }), importada ? 'A origem de questão importada ou gerada não muda.' : null)),
    campo('Texto-base (opcional)', h('textarea', { id: 'q-base', rows: 3, oninput: (e) => { q.textoBase = e.target.value; } }, q.textoBase || '')),
    campo('Enunciado', h('textarea', { id: 'q-enunciado', rows: 4, oninput: (e) => { q.enunciado = e.target.value; } }, q.enunciado || '')),
    areaAlts, caixaGabarito,
    campo('Explicação', h('textarea', { id: 'q-explicacao', rows: 4, oninput: (e) => { q.explicacao = e.target.value; q.explicacaoPorIA = false; } }, q.explicacao || ''),
      q.explicacaoPorIA ? 'Esta explicação veio da IA. Se você editar, o selo sai.' : 'Por que cada alternativa ou item está certo ou errado.'),
    h('div', { class: 'pilha-curta' }, h('span', { class: 'rotulo' }, 'Temas'), etiquetas,
      h('div', null, h('button', { class: 'botao pequeno', type: 'button', onclick: async () => { const r = await escolherTemas(app, q.temas); if (r) { q.temas = r; desenharTemas(); } } }, 'Escolher temas'))),
    h('div', { class: 'campos' },
      campo('Banca', h('input', { type: 'text', id: 'q-banca', value: q.banca || '', oninput: (e) => { q.banca = e.target.value; } })),
      campo('Órgão', h('input', { type: 'text', id: 'q-orgao', value: q.orgao || '', oninput: (e) => { q.orgao = e.target.value; } })),
      campo('Cargo', h('input', { type: 'text', id: 'q-cargo', value: q.cargo || '', oninput: (e) => { q.cargo = e.target.value; } })),
      campo('Ano', h('input', { type: 'number', id: 'q-ano', value: q.ano ?? '', min: 1950, max: 2100, inputmode: 'numeric', oninput: (e) => { q.ano = e.target.value === '' ? null : Number(e.target.value); } })),
      campo('Número', h('input', { type: 'number', id: 'q-numero', value: q.numero ?? '', min: 1, inputmode: 'numeric', oninput: (e) => { q.numero = e.target.value === '' ? null : Number(e.target.value); } })),
      campo('Alerta de legislação', seletor('q-lei', [{ valor: '', rotulo: 'Automático' }, { valor: 'sim', rotulo: 'Mostrar' }, { valor: 'nao', rotulo: 'Não mostrar' }], q.conferirLegislacao == null ? '' : (q.conferirLegislacao ? 'sim' : 'nao'), (v) => { q.conferirLegislacao = v === '' ? null : v === 'sim'; }))),
  ];
  return abrirDialogo({
    titulo: existente ? 'Editar questão' : 'Nova questão',
    largo: true,
    corpo,
    acoes: [
      { rotulo: 'Cancelar', valor: null },
      { rotulo: 'Salvar questão', classe: 'primario', aoClicar: async () => {
        q.alternativas = q.formato === 'multipla_escolha' ? alts.filter((a) => a.texto.trim()).map((a) => ({ letra: a.letra, texto: a.texto.trim() })) : [];
        q.enunciado = (q.enunciado || '').trim();
        q.textoBase = (q.textoBase || '').trim();
        q.explicacao = (q.explicacao || '').trim();
        if (q.formato === 'discursiva') q.gabarito = null;
        const erros = validarQuestao(q);
        if (erros.length) throw new Error(erros.join(' '));
        if (!q.cadernoId) q.cadernoId = await cadernoManual(app);
        await app.store.salvarQuestao(q);
        torrada(existente ? 'Questão atualizada.' : 'Questão salva.');
      } },
    ],
  });
}

function resumoDaQuestao(q) {
  const r = q.resumo;
  if (!r || !r.tentativas) return 'Nunca respondida';
  const u = r.ultima;
  const ultima = u ? (u.branco ? 'em branco' : `${u.acertou ? 'acertou' : 'errou'}${u.confianca ? ` com ${ROTULO_CONFIANCA[u.confianca].toLowerCase()}` : ''}`) : '';
  return `${r.tentativas} ${r.tentativas === 1 ? 'tentativa' : 'tentativas'}, ${r.acertos} ${r.acertos === 1 ? 'acerto' : 'acertos'}${ultima ? ` · última: ${ultima} em ${dataBR(u.dia)}` : ''}${q.venceEm ? ` · refazer em ${dataBR(q.venceEm)}` : ''}`;
}

function abaBanco(app, d) {
  const q0 = normal(ui.busca.trim());
  const ctx = { temaPorId: d.temaPorId, discPorId: d.discPorId, anoAtual: Number(d.hoje.slice(0, 4)) };
  const filtradas = d.questoes.filter((q) => {
    if (ui.origem && q.origem !== ui.origem) return false;
    if (ui.situacao === 'incompleta' ? !incompleta(q) : (ui.situacao && q.situacao !== ui.situacao)) return false;
    if (ui.cadernoId && q.cadernoId !== ui.cadernoId) return false;
    if (ui.disciplinaId && !(q.temas || []).some((t) => d.temaPorId.get(t)?.disciplinaId === ui.disciplinaId)) return false;
    if (q0 && !normal(`${q.enunciado} ${q.textoBase} ${q.banca} ${q.orgao}`).includes(q0)) return false;
    return true;
  }).sort((a, b) => (a.cadernoId === b.cadernoId ? (a.numero ?? 1e9) - (b.numero ?? 1e9) : (a.cadernoId < b.cadernoId ? -1 : 1)) || (a.criadaEm < b.criadaEm ? -1 : 1));
  const paginas = Math.max(1, Math.ceil(filtradas.length / POR_PAGINA));
  ui.pagina = Math.min(ui.pagina, paginas - 1);
  const visiveis = filtradas.slice(ui.pagina * POR_PAGINA, (ui.pagina + 1) * POR_PAGINA);
  const mudar = (campoUi) => (v) => { ui[campoUi] = v; ui.pagina = 0; app.redesenhar(); };

  const filtros = h('section', { class: 'cartao pilha' },
    h('div', { class: 'fila entre' }, h('h2', null, `Banco: ${d.questoes.length} ${d.questoes.length === 1 ? 'questão' : 'questões'}`),
      h('button', { class: 'botao primario', type: 'button', onclick: () => editarQuestao(app) }, 'Nova questão')),
    h('div', { class: 'campos' },
      campo('Buscar', h('input', { type: 'search', id: 'bq-busca', value: ui.busca, placeholder: 'Texto do enunciado, banca', oninput: (e) => { ui.busca = e.target.value; }, onchange: () => { ui.pagina = 0; app.redesenhar(); }, onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); } })),
      campo('Origem', seletor('bq-origem', [{ valor: '', rotulo: 'Todas' }, ...ORIGENS.map((o) => ({ valor: o, rotulo: ROTULO_ORIGEM[o] }))], ui.origem, mudar('origem'))),
      campo('Situação', seletor('bq-situacao', [{ valor: '', rotulo: 'Todas' }, ...SITUACOES.map((x) => ({ valor: x, rotulo: ROTULO_SITUACAO[x] })), { valor: 'incompleta', rotulo: 'Incompleta (sem gabarito)' }], ui.situacao, mudar('situacao'))),
      campo('Caderno', seletor('bq-caderno', [{ valor: '', rotulo: 'Todos' }, ...d.cadernos.map((c) => ({ valor: c.id, rotulo: c.nome }))], ui.cadernoId, mudar('cadernoId'))),
      campo('Disciplina', seletor('bq-disc', [{ valor: '', rotulo: 'Todas' }, ...d.disciplinas.filter((x) => !x.arquivado).sort((a, b) => a.ordem - b.ordem).map((x) => ({ valor: x.id, rotulo: x.nome }))], ui.disciplinaId, mudar('disciplinaId')))));

  let lista;
  if (!d.questoes.length) {
    lista = app.store.estado.questoesCarregadas || !d.cadernos.length
      ? vazio('O banco está vazio', 'Cadastre uma questão à mão ou importe uma prova com o gabarito. O app não traz questões prontas.',
        h('button', { class: 'botao', type: 'button', onclick: () => { ui.aba = 'importar'; app.redesenhar(); } }, 'Importar prova'))
      : h('p', { class: 'carregando' }, 'Carregando questões…');
  } else if (!visiveis.length) lista = vazio('Nada encontrado', 'Nenhuma questão combina com os filtros.');
  else {
    lista = h('section', { class: 'cartao justo' }, h('ul', { class: 'lista' }, visiveis.map((q) => h('li', { class: 'item-questao' },
      h('div', { class: 'cresce pilha-curta' },
        h('div', { class: 'fila' }, treino.seloOrigem(q),
          h('span', { class: ['pilula', q.situacao === 'aprovada' ? 'ok' : (q.situacao === 'rascunho' ? '' : 'alerta')] }, ROTULO_SITUACAO[q.situacao]),
          incompleta(q) ? h('span', { class: 'pilula critico' }, 'incompleta: sem gabarito') : null,
          q.explicacao && q.explicacaoPorIA ? h('span', { class: 'pilula alerta' }, 'explicação por IA') : null,
          alertaLegislacao(q, ctx) ? h('span', { class: 'pilula alerta' }, 'conferir legislação atual') : null,
          h('span', { class: 'suave pequeno' }, [ROTULO_FORMATO[q.formato], q.banca, q.orgao, q.ano, q.numero != null ? `nº ${q.numero}` : null].filter(Boolean).join(' · '))),
        h('p', { class: 'previa' }, q.enunciado),
        h('div', { class: 'suave pequeno' }, `${tituloDosTemas(q.temas, d)} · ${resumoDaQuestao(q)}`)),
      h('div', { class: 'fila' },
        h('button', { class: 'botao pequeno', type: 'button', 'aria-label': q.marcada ? 'Remover marca' : 'Marcar para revisar', 'aria-pressed': String(Boolean(q.marcada)), disabled: !treinavel(q),
          onclick: () => tentar(() => app.store.salvarQuestao(marcarQuestao(q, !q.marcada, app.agora(), d.cfg))) }, q.marcada ? '★' : '☆'),
        h('button', { class: 'botao pequeno', type: 'button', onclick: () => editarQuestao(app, q) }, 'Editar'),
        h('button', { class: 'botao pequeno perigo', type: 'button', onclick: async () => {
          if (await confirmar('Apagar a questão?', 'A questão sai do banco. As tentativas já feitas continuam nas estatísticas.', { rotulo: 'Apagar', perigo: true })) tentar(() => app.store.apagarQuestao(q), 'Questão apagada.');
        } }, 'Apagar'))))));
  }
  const paginacao = paginas > 1 ? h('div', { class: 'fila' },
    h('button', { class: 'botao pequeno', type: 'button', disabled: ui.pagina === 0, onclick: () => { ui.pagina -= 1; app.redesenhar(); } }, '‹ Anterior'),
    h('span', { class: 'suave pequeno num' }, `${ui.pagina * POR_PAGINA + 1} a ${Math.min(filtradas.length, (ui.pagina + 1) * POR_PAGINA)} de ${filtradas.length}`),
    h('button', { class: 'botao pequeno', type: 'button', disabled: ui.pagina >= paginas - 1, onclick: () => { ui.pagina += 1; app.redesenhar(); } }, 'Próxima ›')) : null;

  const cadernos = d.cadernos.length ? h('section', { class: 'cartao pilha-curta' },
    h('h2', null, 'Cadernos'),
    h('div', { class: 'rolagem' }, h('table', null,
      h('thead', null, h('tr', null, h('th', null, 'Caderno'), h('th', null, 'Origem'), h('th', { class: 'n' }, 'Questões'), h('th', { class: 'n' }, 'Prontas'), h('th', null, ''))),
      h('tbody', null, d.cadernos.map((c) => {
        const qs = d.questoes.filter((q) => q.cadernoId === c.id);
        return h('tr', null, h('td', null, c.nome), h('td', null, { prova: 'Prova real', manual: 'Manual', ia: 'IA' }[c.tipo] || c.tipo),
          h('td', { class: 'n' }, String(qs.length)), h('td', { class: 'n' }, String(qs.filter(treinavel).length)),
          h('td', null, h('button', { class: 'botao pequeno perigo', type: 'button', onclick: async () => {
            if (await confirmar('Apagar o caderno?', `"${c.nome}" e suas ${qs.length} questões saem do banco. As tentativas já feitas continuam nas estatísticas.`, { rotulo: 'Apagar caderno', perigo: true })) tentar(() => app.store.apagarCaderno(c.id), 'Caderno apagado.');
          } }, 'Apagar')));
      }))))) : null;
  return h('div', { class: 'pilha' }, filtros, lista, paginacao, cadernos);
}

export function render(app) {
  const d = dados(app);
  const nRascunhos = gerar.contarRascunhos(d);
  const abas = segmentado([
    { valor: 'treinar', rotulo: 'Treinar' }, { valor: 'simulado', rotulo: 'Simulado' }, { valor: 'discursiva', rotulo: 'Discursiva' },
    { valor: 'banco', rotulo: 'Banco' }, { valor: 'importar', rotulo: 'Importar prova' },
    { valor: 'gerar', rotulo: 'Gerar com IA' }, { valor: 'rascunhos', rotulo: `Rascunhos (${nRascunhos})` },
  ], ui.aba, (v) => { ui.aba = v; app.ir('questoes'); }, 'Seção de questões');
  let conteudo;
  // Durante um simulado ou uma discursiva, a tela fica só com a prova.
  if (d.simulado) return h('div', { class: 'pilha' }, simulado.render(app));
  if (app.store.rascunhoDiscursiva()) return h('div', { class: 'pilha' }, discursiva.render(app));
  if (ui.aba === 'banco') conteudo = abaBanco(app, d);
  else if (ui.aba === 'simulado') conteudo = simulado.render(app);
  else if (ui.aba === 'discursiva') conteudo = discursiva.render(app);
  else if (ui.aba === 'gerar') conteudo = gerar.renderGerar(app);
  else if (ui.aba === 'rascunhos') conteudo = gerar.renderRascunhos(app);
  else if (ui.aba === 'importar') conteudo = importar.render(app, { aoSalvar: (cadernoId) => { ui.aba = 'banco'; ui.cadernoId = cadernoId; ui.situacao = ''; ui.origem = ''; ui.busca = ''; app.redesenhar(); } });
  else conteudo = treino.render(app);
  return h('div', { class: 'pilha' }, abas, conteudo);
}
