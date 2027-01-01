// Tela Configurações: rotina, prova, parâmetros da seção 3, aparência, backup e restauração.
import { h, campo, seletor, segmentado, torrada, abrirDialogo, confirmar, numeroBR } from './dom.js';
import { dados } from './comum.js';
import { tentar } from './acoes.js';
import { PADRAO, ESQUEMA, mesclar } from '../core/config.js';
import { exportarBackup, restaurarBackup, lerTudo } from '../data/repositorio.js';
import { validarBackup, contarDocumentos, planoDeRestauracao } from '../core/backup.js';
import { migrar, MIGRACOES } from '../core/migracoes.js';
import { duracaoBR, dataBR, diaSP } from '../core/tempo.js';

const DIAS = [[1, 'seg'], [2, 'ter'], [3, 'qua'], [4, 'qui'], [5, 'sex'], [6, 'sáb'], [0, 'dom']];

const ler = (obj, caminho) => caminho.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
function escrever(obj, caminho, valor) {
  const partes = caminho.split('.');
  let o = obj;
  for (const k of partes.slice(0, -1)) o = (o[k] = o[k] ?? {});
  o[partes.at(-1)] = valor;
}

/** Campos declarativos: { c: caminho, r: rótulo, t: int | num | pct | bool | data, min, max, h: heurística, a: ajuda }. */
function formulario(app, cfg, titulo, descricao, campos, { prefixo }) {
  const entradas = [];
  const grade = h('div', { class: 'campos' });
  for (const f of campos) {
    const valor = ler(cfg, f.c);
    const id = `${prefixo}-${f.c.replace(/\./g, '-')}`;
    let entrada;
    if (f.t === 'bool') {
      entrada = h('input', { type: 'checkbox', id, checked: Boolean(valor) });
      grade.append(h('label', { class: 'marcar', style: { 'align-self': 'end' } }, entrada, h('span', null, f.r, f.h ? [' ', h('span', { class: 'heuristica' }, 'heurística')] : null)));
    } else if (f.t === 'opcao') {
      entrada = seletor(id, f.opcoes, valor, null);
      grade.append(campo(f.r, entrada, f.a));
    } else {
      const mostrado = f.t === 'pct' ? Math.round(valor * 1000) / 10 : valor;
      entrada = h('input', { type: 'number', id, inputmode: 'decimal', min: f.min ?? 0, max: f.max ?? null, step: f.t === 'int' ? 1 : 'any', value: mostrado });
      grade.append(h('label', { class: 'campo' },
        h('span', null, f.r, f.t === 'pct' ? ' (%)' : '', f.h ? [' ', h('span', { class: 'heuristica' }, 'heurística')] : null),
        entrada, f.a ? h('small', null, f.a) : null));
    }
    entradas.push({ f, entrada });
  }
  const coletar = () => {
    const novo = {};
    for (const { f, entrada } of entradas) {
      let v;
      if (f.t === 'bool') v = entrada.checked;
      else if (f.t === 'opcao') v = f.numero ? Number(entrada.value) : entrada.value;
      else {
        if (entrada.value === '') throw new Error(`Preencha "${f.r}".`);
        v = Number(entrada.value);
        if (!Number.isFinite(v)) throw new Error(`"${f.r}" precisa ser um número.`);
        if (f.t === 'int' && !Number.isInteger(v)) throw new Error(`"${f.r}" precisa ser um número inteiro.`);
        const min = f.min ?? 0, max = f.max ?? Infinity;
        if (v < min || v > max) throw new Error(`"${f.r}" precisa estar entre ${min} e ${max === Infinity ? 'qualquer valor maior' : max}.`);
        if (f.t === 'pct') v /= 100;
      }
      escrever(novo, f.c, v);
    }
    return novo;
  };
  return { grade, coletar, titulo, descricao };
}

function secao(app, cfg, form, { validar = null, extra = null, restaurar = null } = {}) {
  const salvar = async () => {
    let novo;
    try {
      novo = form.coletar();
      // Cada bloco de primeiro nível é gravado inteiro, mesclado com o que já vale.
      const parcial = {};
      for (const k of Object.keys(novo)) parcial[k] = typeof novo[k] === 'object' && novo[k] !== null ? mesclar(cfg[k], novo[k]) : novo[k];
      if (validar) validar(mesclar(cfg, parcial));
      novo = parcial;
    } catch (e) { return torrada(e.message, 'erro'); }
    return tentar(() => app.store.salvarConfig(novo), 'Configurações salvas.');
  };
  return h('section', { class: 'cartao pilha' },
    h('div', null, h('h2', null, form.titulo), form.descricao ? h('p', { class: 'suave pequeno' }, form.descricao) : null),
    extra, form.grade,
    h('div', { class: 'fila' },
      h('button', { class: 'botao primario', type: 'button', onclick: salvar }, 'Salvar'),
      restaurar ? h('button', { class: 'botao', type: 'button', onclick: restaurar }, 'Voltar aos padrões') : null));
}

function secaoRotina(app, cfg) {
  const entradas = new Map();
  const total = h('strong', { class: 'num' });
  const somar = () => {
    let s = 0;
    for (const e of entradas.values()) s += Math.max(0, Number(e.value) || 0);
    total.textContent = `${numeroBR(s, s % 1 ? 2 : 0)} horas por semana`;
  };
  const grade = h('div', { class: 'campos-dias' }, DIAS.map(([i, nome]) => {
    const e = h('input', { type: 'number', id: `horas-${i}`, min: 0, max: 24, step: 0.25, inputmode: 'decimal', value: Math.round((cfg.minutosPorDia[i] / 60) * 100) / 100, oninput: somar });
    entradas.set(i, e);
    return campo(nome, e);
  }));
  somar();
  const semana = seletor('inicio-semana', [{ valor: 1, rotulo: 'Segunda-feira' }, { valor: 0, rotulo: 'Domingo' }], cfg.inicioSemana, null);
  const salvar = () => {
    const minutos = Array(7).fill(0);
    for (const [i, e] of entradas) {
      const v = Number(e.value);
      if (e.value === '' || !Number.isFinite(v) || v < 0 || v > 24) return torrada('As horas de cada dia precisam estar entre 0 e 24.', 'erro');
      minutos[i] = Math.round(v * 60);
    }
    return tentar(() => app.store.salvarConfig({ minutosPorDia: minutos, inicioSemana: Number(semana.value) }), 'Rotina salva.');
  };
  return h('section', { class: 'cartao pilha' },
    h('div', null, h('h2', null, 'Rotina'), h('p', { class: 'suave pequeno' }, 'Horas disponíveis em cada dia da semana. O plano do dia nunca passa desse tempo.')),
    cfg.provisorio ? h('div', { class: 'aviso' }, 'Valor provisório: 10 horas por semana. Salve para confirmar as suas horas.') : null,
    grade,
    h('div', { class: 'fila entre' }, total, h('div', { style: { 'min-width': '180px' } }, campo('A semana começa em', semana))),
    h('div', null, h('button', { class: 'botao primario', type: 'button', onclick: salvar }, 'Salvar rotina')));
}

function secaoProva(app, cfg, d) {
  const data = h('input', { type: 'date', id: 'data-prova', value: cfg.dataProva || '', min: d.hoje });
  const form = formulario(app, cfg, 'Prova', 'Base: Edital nº 01/2014. Tudo aqui muda quando sair o edital novo.', [
    { c: 'horizonteSemData', r: 'Horizonte sem data (dias)', t: 'int', min: 14, max: 2000, h: true, a: 'Usado enquanto não há data de prova.' },
    { c: 'prova.formato', r: 'Formato', t: 'opcao', opcoes: [{ valor: 'certo_errado', rotulo: 'Certo ou errado' }, { valor: 'multipla_escolha', rotulo: 'Múltipla escolha' }] },
    { c: 'prova.alternativas', r: 'Alternativas (múltipla escolha)', t: 'int', min: 2, max: 6 },
    { c: 'prova.itens', r: 'Itens da prova', t: 'int', min: 1, max: 1000 },
    { c: 'prova.itensGerais', r: 'Itens de conhecimentos gerais', t: 'int', min: 0, max: 1000 },
    { c: 'prova.itensEspecificos', r: 'Itens de conhecimentos específicos', t: 'int', min: 0, max: 1000 },
    { c: 'prova.pontosTotal', r: 'Pontos da prova', t: 'num', min: 1, max: 10000 },
    { c: 'prova.descontoErro', r: 'Desconto por erro (× valor do item)', t: 'num', min: 0, max: 5, a: '1 = um erro anula um acerto. 0 = erro não desconta.' },
    { c: 'prova.minimoObjetiva', r: 'Mínimo na objetiva (pontos)', t: 'num', min: 0, max: 10000 },
    { c: 'prova.duracaoMin', r: 'Duração (min)', t: 'int', min: 10, max: 1000 },
    { c: 'discursiva.linhas', r: 'Discursiva: linhas', t: 'int', min: 1, max: 300 },
    { c: 'discursiva.minimo', r: 'Discursiva: nota mínima', t: 'num', min: 0, max: 100 },
    { c: 'discursiva.descontoPorErro', r: 'Discursiva: desconto por erro de português', t: 'num', min: 0, max: 20, a: 'Nota = conteúdo − (erros ÷ linhas) × este valor.' },
    { c: 'discursiva.minutos', r: 'Discursiva: tempo sugerido (min)', t: 'int', min: 5, max: 300, h: true },
    { c: 'discursiva.caracteresPorLinha', r: 'Discursiva: caracteres por linha', t: 'int', min: 30, max: 120, h: true, a: 'Para estimar as linhas de um texto digitado.' },
  ], { prefixo: 'prova' });
  const coletarOriginal = form.coletar;
  form.coletar = () => {
    const novo = coletarOriginal();
    if (data.value && data.value < d.hoje) throw new Error('A data da prova está no passado.');
    novo.dataProva = data.value || null;
    return novo;
  };
  const extra = h('div', { class: 'campos' },
    campo('Data da prova', data, cfg.dataProva ? null : `Sem data: o app usa um horizonte móvel de ${cfg.horizonteSemData} dias e avisa que é provisório.`),
    h('div', { style: { 'align-self': 'center' } }, h('button', { class: 'botao', type: 'button', onclick: () => { data.value = ''; } }, 'Limpar data')));
  return secao(app, cfg, form, {
    extra,
    validar: (c) => { if (c.prova.itensGerais + c.prova.itensEspecificos !== c.prova.itens) throw new Error(`Gerais (${c.prova.itensGerais}) + específicos (${c.prova.itensEspecificos}) precisa dar o total de itens (${c.prova.itens}).`); },
  });
}

function secaoAprendizagem(app, cfg) {
  const form = formulario(app, cfg, 'Regras de aprendizagem',
    'Os campos marcados como heurística são escolhas de projeto, não resultados de estudo. Mude se a sua experiência indicar outro valor.', [
      { c: 'fsrs.retencao', r: 'Retenção desejada no FSRS', t: 'pct', min: 70, max: 99 },
      { c: 'fsrs.fuzz', r: 'Variar um pouco os intervalos (fuzz)', t: 'bool' },
      { c: 'teto.diasCurto', r: 'Teto: prazo curto (dias)', t: 'int', min: 1, max: 365, h: true },
      { c: 'teto.fracaoCurto', r: 'Teto no prazo curto', t: 'pct', min: 1, max: 100, h: true, a: 'Intervalo máximo como fração dos dias até a prova.' },
      { c: 'teto.diasLongo', r: 'Teto: prazo longo (dias)', t: 'int', min: 2, max: 3650, h: true },
      { c: 'teto.fracaoLongo', r: 'Teto no prazo longo', t: 'pct', min: 1, max: 100, h: true },
      { c: 'retaFinalDias', r: 'Reta final (dias)', t: 'int', min: 0, max: 90, h: true, a: 'Nesse período, todo tema estudado ganha ao menos uma recuperação.' },
      { c: 'recuperacao.minutosRecordacao', r: 'Recordação após a teoria (min)', t: 'int', min: 1, max: 30, h: true },
      { c: 'recuperacao.questoesPosTeoria', r: 'Questões após a teoria', t: 'int', min: 0, max: 50, h: true },
      { c: 'recuperacao.metaInicio', r: 'Meta de recuperação no começo', t: 'pct', min: 0, max: 100, h: true },
      { c: 'recuperacao.metaFim', r: 'Meta de recuperação perto da prova', t: 'pct', min: 0, max: 100, h: true },
      { c: 'reaprender.maxTentativas', r: 'Tentativas por questão errada na sessão', t: 'int', min: 1, max: 10, h: true },
      { c: 'consolidacao.diasDistintos', r: 'Dias diferentes para consolidar', t: 'int', min: 1, max: 10 },
      { c: 'consolidacao.sucessoPct', r: 'Recuperação bem-sucedida a partir de (%)', t: 'num', min: 1, max: 100, h: true },
      { c: 'consolidacao.acertoMinimo', r: 'Acerto mínimo para consolidar', t: 'pct', min: 1, max: 100, h: true },
      { c: 'consolidacao.ultimasQuestoes', r: 'Últimas questões consideradas', t: 'int', min: 1, max: 100, h: true },
      { c: 'notas.again', r: 'Abaixo de (%) = Again', t: 'num', min: 1, max: 100, h: true },
      { c: 'notas.hard', r: 'Abaixo de (%) = Hard', t: 'num', min: 1, max: 100, h: true },
      { c: 'notas.good', r: 'Abaixo de (%) = Good; acima, Easy', t: 'num', min: 1, max: 100, h: true },
      { c: 'plano.tetoRevisao', r: 'Revisões: teto do tempo do dia', t: 'pct', min: 10, max: 100, h: true },
      { c: 'plano.tetoRevisaoComAtraso', r: 'Revisões: teto com fila atrasada', t: 'pct', min: 10, max: 100, h: true },
      { c: 'plano.minutosRevisao', r: 'Minutos por revisão', t: 'int', min: 5, max: 120, h: true },
      { c: 'plano.minutosTeoria', r: 'Minutos por bloco de teoria', t: 'int', min: 10, max: 240, h: true },
      { c: 'plano.minutosQuestoes', r: 'Minutos por bloco de questões', t: 'int', min: 5, max: 240, h: true },
      { c: 'plano.blocoMinimo', r: 'Menor bloco do plano (min)', t: 'int', min: 5, max: 60, h: true },
      { c: 'plano.maxTemasNovosPorDia', r: 'Temas novos por dia (máximo)', t: 'int', min: 0, max: 10, h: true },
      { c: 'poucosDados', r: '"Poucos dados" abaixo de (questões)', t: 'int', min: 1, max: 100, h: true },
    ], { prefixo: 'apr' });
  return secao(app, cfg, form, {
    validar: (c) => {
      if (!(c.notas.again < c.notas.hard && c.notas.hard < c.notas.good)) throw new Error('As faixas de nota precisam crescer: Again < Hard < Good.');
      if (c.teto.diasCurto >= c.teto.diasLongo) throw new Error('O prazo curto do teto precisa ser menor que o longo.');
      if (c.plano.tetoRevisaoComAtraso < c.plano.tetoRevisao) throw new Error('O teto com fila atrasada não pode ser menor que o teto normal.');
    },
    restaurar: async () => {
      if (!(await confirmar('Voltar aos padrões?', 'As regras de aprendizagem voltam aos valores iniciais. Horas, data da prova e formato da prova não mudam.', { rotulo: 'Voltar aos padrões' }))) return;
      const chaves = ['fsrs', 'teto', 'retaFinalDias', 'recuperacao', 'reaprender', 'consolidacao', 'notas', 'plano', 'poucosDados'];
      tentar(() => app.store.salvarConfig(Object.fromEntries(chaves.map((k) => [k, structuredClone(PADRAO[k])]))), 'Padrões restaurados.');
    },
  });
}

async function obterDownloads() {
  try { return window.claude?.use ? await window.claude.use('downloads') : null; } catch (e) { return null; }
}

async function salvarArquivo(nome, texto) {
  const downloads = await obterDownloads();
  if (!downloads) throw new Error('O download não está disponível nesta visualização. Use "Copiar backup".');
  try {
    await downloads.save({ filename: nome, data: texto });
    return true;
  } catch (e) {
    if (e.code === 'declined') return false;
    if (e.code === 'host_unavailable') throw new Error('Este aplicativo não salva arquivos. Abra o artefato no navegador ou no computador, ou use "Copiar backup".');
    if (e.code === 'rate_limited') throw new Error('Há outro download aguardando confirmação. Confirme ou espere um pouco.');
    throw new Error('Não foi possível salvar o arquivo.');
  }
}

async function gerarBackup(app) {
  if (!app.store.adaptador) throw new Error('Sem acesso ao banco de dados nesta visualização.');
  const backup = await exportarBackup(app.store.adaptador, { agora: app.agora(), esquema: ESQUEMA });
  return { backup, texto: JSON.stringify(backup, null, 1), nome: `estudos-pcdf-backup-${diaSP(app.agora())}.json` };
}

async function baixarBackup(app) {
  const r = await tentar(async () => {
    const { texto, nome, backup } = await gerarBackup(app);
    const salvo = await salvarArquivo(nome, texto);
    return salvo ? contarDocumentos(backup.colecoes).total : false;
  });
  if (r) torrada(`Backup salvo: ${r} documentos.`);
  return Boolean(r);
}

async function copiarBackup(app) {
  await tentar(async () => {
    const { texto } = await gerarBackup(app);
    await navigator.clipboard.writeText(texto);
  }, 'Backup copiado. Cole em um arquivo .json e guarde.');
}

async function restaurar(app, arquivo) {
  let obj;
  try { obj = JSON.parse(await arquivo.text()); } catch (e) { return torrada('O arquivo não é um JSON válido.', 'erro'); }
  const v = validarBackup(obj);
  if (!v.ok) return torrada(v.erros.join(' '), 'erro');
  let atual;
  try { atual = await lerTudo(app.store.adaptador); } catch (e) { return torrada(e.message, 'erro'); }
  const plano = planoDeRestauracao(atual, obj.colecoes);
  const agora = contarDocumentos(atual);
  const linhas = [...new Set([...Object.keys(v.resumo.porColecao), ...Object.keys(agora.porColecao)])].sort();
  const antes = h('input', { type: 'checkbox', id: 'backup-antes', checked: true });
  const progresso = h('p', { class: 'suave pequeno', hidden: true });
  await abrirDialogo({
    titulo: 'Restaurar backup',
    corpo: [
      h('p', null, `Backup de ${v.exportadoEm ? dataBR(diaSP(v.exportadoEm), true) : 'data desconhecida'}, esquema ${v.esquema}.`),
      h('div', { class: 'rolagem' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, 'Coleção'), h('th', { class: 'n' }, 'Agora'), h('th', { class: 'n' }, 'No backup'))),
        h('tbody', null, linhas.map((c) => h('tr', null, h('td', null, c), h('td', { class: 'n' }, String(agora.porColecao[c] || 0)), h('td', { class: 'n' }, String(v.resumo.porColecao[c] || 0))))))),
      h('div', { class: 'aviso critico' }, `Restaurar substitui tudo: ${plano.gravar.length} documentos serão gravados e ${plano.apagar.length} apagados. O que foi feito depois do backup se perde.`),
      h('label', { class: 'marcar' }, antes, h('span', null, 'Antes de restaurar, baixar um backup do estado atual')),
      progresso,
    ],
    acoes: [
      { rotulo: 'Cancelar', valor: null },
      {
        rotulo: 'Restaurar', classe: 'perigo',
        aoClicar: async () => {
          if (antes.checked && agora.total > 0) {
            const { texto, nome } = await gerarBackup(app);
            const salvo = await salvarArquivo(nome.replace('.json', '-antes-de-restaurar.json'), texto);
            if (!salvo) throw new Error('O backup do estado atual não foi salvo. Salve-o, ou desmarque a opção para restaurar sem ele.');
          }
          progresso.hidden = false;
          const r = await restaurarBackup(app.store.adaptador, obj, { aoProgredir: (n, total) => { progresso.textContent = `Gravando ${n} de ${total}…`; } });
          torrada(`Backup restaurado: ${r.gravados} gravados, ${r.apagados} apagados. Recarregue a página se algo não atualizar.`);
        },
      },
    ],
  });
}

async function migrarDados(app) {
  const esquema = app.store.esquema();
  await tentar(async () => {
    const { texto, nome } = await gerarBackup(app);
    const salvo = await salvarArquivo(nome.replace('.json', `-esquema-${esquema.versao}.json`), texto);
    if (!salvo) throw new Error('A migração só roda depois de o backup ser salvo.');
    const atual = await lerTudo(app.store.adaptador);
    const r = migrar(atual, esquema.versao, ESQUEMA, MIGRACOES);
    r.colecoes.config = { ...(r.colecoes.config || {}), meta: { ...(r.colecoes.config?.meta || {}), esquema: ESQUEMA, migradoEm: app.agora().toISOString() } };
    const plano = planoDeRestauracao(atual, r.colecoes);
    for (const g of plano.gravar) await app.store.adaptador.gravar(g.colecao, g.id, g.doc);
    for (const a of plano.apagar) await app.store.adaptador.apagar(a.colecao, a.id);
  }, 'Dados migrados.');
}

function secaoDados(app, d) {
  const esquema = app.store.esquema();
  const arquivo = h('input', { type: 'file', id: 'arquivo-backup', accept: '.json,application/json', hidden: true, onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) restaurar(app, f); } });
  const total = d.temas.length + d.disciplinas.length + d.sessoes.length + d.agenda.length + d.editais.length;
  const texto = { novo: 'Nenhum dado gravado ainda.', ok: `Esquema dos dados: versão ${esquema.versao} (atual).`, migrar: `Os dados estão na versão ${esquema.versao}; o app usa a ${esquema.atual}.`, app_antigo: `Os dados estão na versão ${esquema.versao}, mais nova que a deste app (${esquema.atual}). Recarregue a página.` }[esquema.situacao];
  return h('section', { class: 'cartao pilha' },
    h('div', null, h('h2', null, 'Dados'),
      h('p', { class: 'suave pequeno' }, 'Os dados ficam no banco deste artefato, na sua conta do Claude, e aparecem iguais no celular e no computador. O backup leva todos os documentos em um arquivo JSON.')),
    h('p', null, texto, ' ', h('span', { class: 'suave' }, `${total} documentos carregados.`)),
    esquema.situacao === 'migrar' ? h('div', { class: 'aviso' }, h('span', { class: 'cresce' }, 'A migração baixa um backup antes e só então converte os dados.'),
      h('button', { class: 'botao primario', type: 'button', onclick: () => migrarDados(app) }, 'Baixar backup e migrar')) : null,
    h('div', { class: 'fila' },
      h('button', { class: 'botao primario', type: 'button', onclick: () => baixarBackup(app) }, 'Baixar backup (JSON)'),
      h('button', { class: 'botao', type: 'button', onclick: () => copiarBackup(app) }, 'Copiar backup'),
      h('button', { class: 'botao perigo', type: 'button', disabled: !app.store.adaptador, onclick: () => arquivo.click() }, 'Restaurar de um arquivo…')),
    h('p', { class: 'suave pequeno' }, 'A exportação das sessões em CSV fica em Estatísticas.'),
    arquivo);
}

function secaoAparencia(app) {
  let atual = 'auto';
  try { atual = localStorage.getItem('estudo.tema') || 'auto'; } catch (e) { /* sem armazenamento local */ }
  return h('section', { class: 'cartao pilha' },
    h('div', null, h('h2', null, 'Aparência'), h('p', { class: 'suave pequeno' }, 'A escolha vale só neste aparelho.')),
    segmentado([{ valor: 'auto', rotulo: 'Seguir o Claude' }, { valor: 'claro', rotulo: 'Claro' }, { valor: 'escuro', rotulo: 'Escuro' }], atual, (v) => app.aplicarTema(v), 'Tema'));
}

const FONTES = [
  ['Dunlosky et al., 2013: técnicas de estudo', 'https://pubmed.ncbi.nlm.nih.gov/26173288/'],
  ['Rowland, 2014: efeito do teste', 'https://doi.org/10.1037/a0037559'],
  ['Cepeda et al., 2008: espaçamento e prazo', 'https://pubmed.ncbi.nlm.nih.gov/19076480/'],
  ['Repetição espaçada em médicos, 2025', 'https://pubmed.ncbi.nlm.nih.gov/39250798/'],
  ['Rawson e Dunlosky, 2022: reaprendizagem sucessiva', 'https://journals.sagepub.com/doi/full/10.1177/09637214221100484'],
  ['Critério inicial e reaprendizagem sucessiva', 'https://link.springer.com/10.3758/s13421-016-0606-y'],
  ['Brunmair e Richter, 2019: intercalação', 'https://pubmed.ncbi.nlm.nih.gov/31556629/'],
  ['Butler e Roediger, 2008: feedback', 'https://pubmed.ncbi.nlm.nih.gov/18491500/'],
  ['Artsi et al., 2024: questões geradas por IA', 'https://doi.org/10.1186/s12909-024-05239-y'],
];

export function render(app) {
  const d = dados(app);
  const cfg = d.cfg;
  const bloqueio = app.store.motivoSemGravar();
  return h('div', { class: 'pilha' },
    bloqueio && app.store.estado.pronto ? h('div', { class: 'aviso' }, bloqueio) : null,
    secaoRotina(app, cfg),
    secaoProva(app, cfg, d),
    secaoAprendizagem(app, cfg),
    secaoAparencia(app),
    secaoDados(app, d),
    h('section', { class: 'cartao pilha-curta' },
      h('h2', null, 'Fontes das regras'),
      h('p', { class: 'suave pequeno' }, 'As recomendações do app seguem estas referências. O cronograma é calculado por regras fixas e testadas; a IA não decide o que estudar.'),
      h('ol', { class: 'pequeno', style: { margin: 0, 'padding-left': '20px' } }, FONTES.map(([nome, url]) => h('li', null, h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, nome)))),
      h('p', { class: 'suave pequeno' }, `Fases 1 a 4 · esquema de dados ${ESQUEMA} · repetição espaçada com ts-fsrs 5.4.2 · dias e semanas em America/Sao_Paulo`)));
}
