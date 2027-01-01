// Tela Edital: árvore disciplina > tema > subtema, editável, com estados, progresso e filtros.
import { h, vazio, abrirDialogo, confirmar, torrada, campo, seletor } from './dom.js';
import { dados, pilulaEstado, textoVencimento } from './comum.js';
import { dialogoTema, tentar } from './acoes.js';
import { montarArvore, contarEstados, folhasDoTema, folhasDaDisciplina, documentosDoEdital, temaNovo } from '../core/edital.js';
import { ESTADOS, ROTULO_ESTADO } from '../core/estados.js';
import { pesosDasDisciplinas } from '../core/prioridade.js';
import { novoId } from '../core/sessao.js';
import { numeroBR } from './dom.js';
import * as troca from './troca.js';

const ui = { abertas: new Set(), estado: '', conferir: false, busca: '', editando: false, arquivados: false, trocando: false };
const normal = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function barraEstados(contagem) {
  if (!contagem.total) return h('div', { class: 'barra-estados' });
  const rotulo = ESTADOS.filter((e) => contagem[e]).map((e) => `${ROTULO_ESTADO[e]}: ${contagem[e]}`).join(', ');
  return h('div', { class: 'barra-estados', role: 'img', 'aria-label': rotulo, title: rotulo },
    ESTADOS.filter((e) => contagem[e]).map((e) => h('i', { style: { flex: String(contagem[e]), background: `var(--e-${e})` } })));
}

function legenda(contagem) {
  return h('div', { class: 'legenda' }, ESTADOS.map((e) => h('span', null, h('i', { style: { background: `var(--e-${e})` } }), `${ROTULO_ESTADO[e]} ${contagem[e]}`)));
}

function pedirTexto(titulo, rotulo, valor = '', extra = null) {
  const entrada = h('input', { type: 'text', id: 'texto-dialogo', value: valor, maxlength: 300 });
  return abrirDialogo({
    titulo,
    corpo: [campo(rotulo, entrada), extra],
    acoes: [{ rotulo: 'Cancelar', valor: null }, { rotulo: 'Salvar', classe: 'primario', aoClicar: () => { const v = entrada.value.trim(); if (!v) throw new Error('Escreva um nome.'); return v; } }],
  });
}

async function mover(app, irmaos, item, delta, salvar) {
  const i = irmaos.findIndex((x) => x.id === item.id);
  const j = i + delta;
  if (j < 0 || j >= irmaos.length) return;
  const ordem = irmaos.map((x) => x.id);
  [ordem[i], ordem[j]] = [ordem[j], ordem[i]];
  await tentar(async () => {
    for (let k = 0; k < ordem.length; k++) {
      const alvo = irmaos.find((x) => x.id === ordem[k]);
      if ((alvo.ordem ?? -1) !== k) await salvar({ ...semDerivados(alvo), ordem: k });
    }
  });
}

// Remove os campos montados só para a árvore antes de gravar.
function semDerivados(x) {
  const { temas, subtemas, ...resto } = x;
  return resto;
}

function linhaTema(app, d, disc, tema, irmaos, ehSub) {
  const folha = !(tema.subtemas && tema.subtemas.length);
  const venc = folha ? textoVencimento(tema, d.hoje) : null;
  const vencida = folha && tema.venceEm && tema.venceEm <= d.hoje;
  const nRev = (tema.revisoes || []).length;
  const info = [];
  if (tema.conferir) info.push(h('span', { class: 'pilula alerta', title: tema.conferir.motivo || '' }, 'conferir atualização'));
  if (tema.conferir?.motivo) info.push(h('span', null, tema.conferir.motivo));
  if (venc) info.push(h('span', { class: vencida ? 'pilula critico' : null }, venc));
  if (nRev) info.push(h('span', null, `${nRev} ${nRev === 1 ? 'recuperação' : 'recuperações'}`));
  if (!folha) {
    const c = contarEstados(tema.subtemas);
    info.push(h('span', null, `${c.total - c.nao_visto} de ${c.total} subtemas vistos`));
  }
  const acoes = [];
  if (folha && !tema.arquivado) acoes.push(pilulaEstado(tema.estado, { botao: true, manual: tema.estadoManual, aoClicar: () => dialogoTema(app, tema.id) }));
  if (ui.editando) {
    const salvar = (t) => app.store.salvarTema(t);
    acoes.push(
      h('button', { class: 'botao pequeno', type: 'button', 'aria-label': 'Mover para cima', onclick: () => mover(app, irmaos, tema, -1, salvar) }, '↑'),
      h('button', { class: 'botao pequeno', type: 'button', 'aria-label': 'Mover para baixo', onclick: () => mover(app, irmaos, tema, 1, salvar) }, '↓'),
      h('button', { class: 'botao pequeno', type: 'button', onclick: async () => {
        const v = await pedirTexto('Renomear', 'Nome', tema.titulo);
        if (v) tentar(() => salvar({ ...semDerivados(tema), titulo: v }));
      } }, 'Renomear'));
    if (!ehSub) acoes.push(h('button', { class: 'botao pequeno', type: 'button', onclick: async () => {
      const aviso = folha && ((tema.revisoes || []).length || (tema.estado && tema.estado !== 'nao_visto'))
        ? h('p', { class: 'aviso' }, 'Este tema já tem histórico. Com um subtema, o estudo passa a ser registrado nos subtemas; o histórico do tema continua guardado.') : null;
      const v = await pedirTexto('Novo subtema', 'Nome do subtema', '', aviso);
      if (v) tentar(() => salvar(temaNovo({ id: novoId('t'), editalId: tema.editalId, disciplinaId: tema.disciplinaId, paiId: tema.id, titulo: v, ordem: (tema.subtemas || []).length })));
    } }, 'Subtema +'));
    acoes.push(h('button', { class: 'botao pequeno', type: 'button', onclick: async () => {
      if (tema.arquivado) return tentar(() => salvar({ ...semDerivados(tema), arquivado: false }), 'Tema restaurado.');
      if (await confirmar('Arquivar o tema?', `"${tema.titulo}" sai do plano e das contagens. O histórico fica guardado e você pode restaurar depois.`, { rotulo: 'Arquivar' })) {
        tentar(() => salvar({ ...semDerivados(tema), arquivado: true }), 'Tema arquivado.');
      }
    } }, tema.arquivado ? 'Restaurar' : 'Arquivar'));
  }
  return h('li', { class: ['tema', ehSub ? 'sub' : '', folha ? '' : 'pai', tema.arquivado ? 'arquivado' : ''] },
    h('span', { class: 'cod' }, tema.codigo || ''),
    h('span', { class: 'tit' }, tema.titulo),
    h('span', { class: 'acoes' }, acoes),
    info.length ? h('span', { class: 'info' }, info) : null);
}

function passaNoFiltro(tema, q, pai, disc) {
  if (ui.estado && (tema.estado || 'nao_visto') !== ui.estado) return false;
  if (ui.conferir && !(tema.conferir || pai?.conferir || disc.conferir)) return false;
  if (q && !normal(`${pai ? `${pai.codigo} ${pai.titulo}` : ''} ${tema.codigo} ${tema.titulo}`).includes(q)) return false;
  return true;
}

function blocoDisciplina(app, d, disc, pesos, todas) {
  const q = normal(ui.busca.trim());
  const filtrando = Boolean(ui.estado || ui.conferir || q);
  const folhas = folhasDaDisciplina(disc).filter((t) => !t.arquivado);
  const contagem = contarEstados(folhas);
  const linhas = [];
  for (const t of disc.temas) {
    const temSubs = t.subtemas.length > 0;
    const subs = filtrando ? t.subtemas.filter((x) => passaNoFiltro(x, q, t, disc)) : t.subtemas;
    if (filtrando && (temSubs ? !subs.length : !passaNoFiltro(t, q, null, disc))) continue;
    linhas.push(linhaTema(app, d, disc, t, disc.temas, false));
    for (const x of subs) linhas.push(linhaTema(app, d, disc, x, t.subtemas, true));
  }
  if (filtrando && !linhas.length) return null;
  const p = pesos.get(disc.id) || { peso: 0, padrao: 0, manual: false };
  const aberta = ui.abertas.has(disc.id) || filtrando;
  const salvarDisc = (x) => app.store.salvarDisciplina(x);
  const inPeso = h('input', { type: 'number', id: `peso-${disc.id}`, min: 0, step: 0.5, inputmode: 'decimal', value: disc.peso ?? '', placeholder: numeroBR(p.padrao, 1),
    onchange: (e) => { const v = e.target.value === '' ? null : Number(e.target.value); if (v == null || v >= 0) tentar(() => salvarDisc({ ...semDerivados(disc), peso: v })); } });
  const ferramentas = h('div', { class: 'ferramentas-disc' },
    campo('Peso (itens esperados)', inPeso, `Vazio usa a divisão igual do grupo: ${numeroBR(p.padrao, 1)}.`),
    campo('Autoavaliação (provisória)', seletor(`auto-${disc.id}`, [
      { valor: '', rotulo: 'Sem avaliação' }, { valor: 0, rotulo: '0 · nunca estudei' }, { valor: 1, rotulo: '1 · lembro pouco' },
      { valor: 2, rotulo: '2 · base razoável' }, { valor: 3, rotulo: '3 · domino a maior parte' }, { valor: 4, rotulo: '4 · domino' },
    ], disc.autoavaliacao ?? '', (v) => tentar(() => salvarDisc({ ...semDerivados(disc), autoavaliacao: v === '' ? null : Number(v) }))),
    'Só ordena temas novos até haver resultados medidos.'),
    ui.editando ? h('div', { class: 'fila' },
      h('button', { class: 'botao pequeno', type: 'button', onclick: async () => {
        const v = await pedirTexto('Novo tema', 'Nome do tema');
        if (v) tentar(() => app.store.salvarTema(temaNovo({ id: novoId('t'), editalId: disc.editalId, disciplinaId: disc.id, titulo: v, ordem: disc.temas.length })));
      } }, 'Tema +'),
      h('button', { class: 'botao pequeno', type: 'button', onclick: async () => { const v = await pedirTexto('Renomear disciplina', 'Nome', disc.nome); if (v) tentar(() => salvarDisc({ ...semDerivados(disc), nome: v })); } }, 'Renomear'),
      h('button', { class: 'botao pequeno', type: 'button', 'aria-label': 'Mover disciplina para cima', onclick: () => mover(app, todas, disc, -1, salvarDisc) }, '↑'),
      h('button', { class: 'botao pequeno', type: 'button', 'aria-label': 'Mover disciplina para baixo', onclick: () => mover(app, todas, disc, 1, salvarDisc) }, '↓'),
      h('button', { class: 'botao pequeno', type: 'button', onclick: async () => {
        if (disc.arquivado) return tentar(() => salvarDisc({ ...semDerivados(disc), arquivado: false }), 'Disciplina restaurada.');
        if (await confirmar('Arquivar a disciplina?', `"${disc.nome}" e seus temas saem do plano. O histórico fica guardado.`, { rotulo: 'Arquivar' })) tentar(() => salvarDisc({ ...semDerivados(disc), arquivado: true }), 'Disciplina arquivada.');
      } }, disc.arquivado ? 'Restaurar' : 'Arquivar')) : null);
  return h('details', { class: 'disciplina', open: aberta, ontoggle: (e) => { e.target.open ? ui.abertas.add(disc.id) : ui.abertas.delete(disc.id); } },
    h('summary', null,
      h('div', null,
        h('h3', null, disc.nome, disc.arquivado ? ' (arquivada)' : ''),
        h('div', { class: 'suave pequeno', style: { 'padding-left': '16px' } },
          `${disc.grupo === 'gerais' ? 'Conhecimentos gerais' : 'Conhecimentos específicos'} · peso ${numeroBR(p.peso, 1)}${p.manual ? ' (definido por você)' : ''} · ${contagem.total - contagem.nao_visto} de ${contagem.total} vistos`,
          disc.conferir ? h('span', { class: 'pilula alerta', style: { 'margin-left': '8px' }, title: disc.conferir.motivo || '' }, 'conferir atualização') : null)),
      barraEstados(contagem)),
    ferramentas,
    h('ul', { class: 'temas' }, linhas.length ? linhas : h('li', { class: 'tema' }, h('span'), h('span', { class: 'suave' }, 'Nenhum tema.'))));
}

async function importarEdital(app, arquivo) {
  let json;
  try { json = JSON.parse(await arquivo.text()); } catch (e) { return torrada('O arquivo não é um JSON válido.', 'erro'); }
  const { erros, docs } = documentosDoEdital(json);
  if (erros.length) return torrada(`Edital inválido: ${erros.slice(0, 3).join(' ')}`, 'erro');
  const d = dados(app);
  const existentes = new Set([...d.temas.map((t) => t.id), ...d.disciplinas.map((x) => x.id), ...d.editais.map((x) => x.id)]);
  const novos = { editais: docs.editais.filter((x) => !existentes.has(x.id)), disciplinas: docs.disciplinas.filter((x) => !existentes.has(x.id)), temas: docs.temas.filter((x) => !existentes.has(x.id)) };
  const pulados = docs.disciplinas.length + docs.temas.length - novos.disciplinas.length - novos.temas.length;
  const ok = await confirmar('Gravar este edital?',
    `${docs.editais[0].nome}: ${novos.disciplinas.length} disciplinas e ${novos.temas.length} temas novos.${pulados ? ` ${pulados} itens já existem e não serão alterados.` : ''}`,
    { rotulo: 'Gravar edital' });
  if (!ok) return null;
  return tentar(async () => {
    for (const e of novos.editais) await app.store.salvarEdital(e);
    for (const x of novos.disciplinas) await app.store.salvarDisciplina(x);
    for (const t of novos.temas) await app.store.salvarTema(t);
  }, 'Edital gravado.');
}

export function render(app) {
  const d = dados(app);
  if (ui.trocando) return troca.render(app, { aoSair: () => { ui.trocando = false; ui.editando = false; app.ir('edital'); } });
  const arquivoJson = h('input', { type: 'file', id: 'arquivo-edital', accept: '.json,application/json', hidden: true, onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importarEdital(app, f); } });
  const botaoImportar = h('button', { class: 'botao', type: 'button', onclick: () => arquivoJson.click() }, 'Importar edital (JSON)');
  if (!d.disciplinas.length) {
    return h('div', { class: 'pilha' },
      vazio('Nenhum edital cadastrado',
        'A árvore do Edital nº 01/2014 (provisório) é gravada uma única vez, depois que você aprovar a quebra em temas e subtemas. Também dá para importar um edital em JSON.',
        botaoImportar),
      arquivoJson);
  }
  const arvore = montarArvore(d.disciplinas, d.temas, { incluirArquivados: ui.arquivados });
  const pesos = pesosDasDisciplinas(d.disciplinas, d.cfg);
  const todasFolhas = arvore.filter((x) => !x.arquivado).flatMap(folhasDaDisciplina).filter((t) => !t.arquivado);
  const geral = contarEstados(todasFolhas);
  const edital = d.editais.find((e) => !e.arquivado) || d.editais[0];
  const anteriores = d.editais.filter((e) => e.arquivado);
  const somaPesos = [...pesos.values()].reduce((s, p) => s + p.peso, 0);
  const blocos = arvore.map((disc) => blocoDisciplina(app, d, disc, pesos, arvore)).filter(Boolean);

  const cabecalho = h('section', { class: 'cartao pilha' },
    h('div', { class: 'fila entre' },
      h('div', null, h('h2', null, edital?.nome || 'Edital'),
        h('p', { class: 'suave pequeno' }, [edital?.provisorio ? 'Base provisória até sair o edital novo.' : null, edital?.fonte ? `Fonte: ${edital.fonte}` : null, anteriores.length ? `Editais anteriores, arquivados: ${anteriores.map((e) => e.nome).join('; ')}.` : null].filter(Boolean).join(' '))),
      h('div', { class: 'fila' },
        h('button', { class: ['botao', ui.editando ? 'primario' : ''], type: 'button', 'aria-pressed': String(ui.editando), onclick: () => { ui.editando = !ui.editando; if (!ui.editando) ui.arquivados = false; app.redesenhar(); } }, ui.editando ? 'Concluir edição' : 'Editar estrutura'))),
    h('div', { class: 'pilha-curta' },
      h('div', { class: 'fila entre' }, h('strong', null, `Cobertura: ${geral.total - geral.nao_visto} de ${geral.total} temas vistos`),
        h('span', { class: 'suave pequeno num' }, `Soma dos pesos: ${numeroBR(somaPesos, 1)} de ${d.cfg.prova.itens} itens`)),
      barraEstados(geral), legenda(geral)),
    h('div', { class: 'campos' },
      campo('Buscar', h('input', { type: 'search', id: 'filtro-busca', value: ui.busca, placeholder: 'Tema, lei, palavra', oninput: (e) => { ui.busca = e.target.value; }, onchange: () => app.redesenhar(), onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); } })),
      campo('Estado', seletor('filtro-estado', [{ valor: '', rotulo: 'Todos' }, ...ESTADOS.map((e) => ({ valor: e, rotulo: ROTULO_ESTADO[e] }))], ui.estado, (v) => { ui.estado = v; app.redesenhar(); })),
      h('div', { class: 'pilha-curta', style: { 'justify-content': 'flex-end' } },
        h('label', { class: 'marcar' }, h('input', { type: 'checkbox', id: 'filtro-conferir', checked: ui.conferir, onchange: (e) => { ui.conferir = e.target.checked; app.redesenhar(); } }), h('span', null, 'Só "conferir atualização"')),
        ui.editando ? h('label', { class: 'marcar' }, h('input', { type: 'checkbox', id: 'filtro-arquivados', checked: ui.arquivados, onchange: (e) => { ui.arquivados = e.target.checked; app.redesenhar(); } }), h('span', null, 'Mostrar arquivados')) : null)));

  const rodape = ui.editando ? h('div', { class: 'fila' },
    h('button', { class: 'botao', type: 'button', onclick: () => { ui.trocando = true; app.ir('edital'); } }, 'Trocar de edital…'),
    h('button', { class: 'botao', type: 'button', onclick: async () => {
      let grupo = 'especificos';
      const nome = await pedirTexto('Nova disciplina', 'Nome da disciplina', '',
        campo('Grupo', seletor('grupo-nova', [{ valor: 'especificos', rotulo: 'Conhecimentos específicos' }, { valor: 'gerais', rotulo: 'Conhecimentos gerais' }], grupo, (v) => { grupo = v; })));
      if (nome) tentar(() => app.store.salvarDisciplina({ id: novoId('d'), editalId: edital?.id || 'manual', nome, grupo, ordem: arvore.length, peso: null, autoavaliacao: null, conferir: null, arquivado: false }));
    } }, 'Disciplina +'),
    botaoImportar) : null;

  return h('div', { class: 'pilha' },
    cabecalho,
    blocos.length ? h('section', { class: 'cartao justo' }, blocos) : vazio('Nada encontrado', 'Nenhum tema combina com os filtros.'),
    rodape, arquivoJson);
}
