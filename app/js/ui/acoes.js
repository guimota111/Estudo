// Ações do usuário que gravam dados: cronômetro, sessões e estados dos temas.
import { h, abrirDialogo, confirmar, torrada, campo, segmentado, seletor } from './dom.js';
import { dados, blocoResultados, erroNosResultados, escolherTemas, tituloDosTemas, pilulaEstado, textoVencimento } from './comum.js';
import { novoCronometro, pausar, retomar, encerrarLeitura, reabrir, decorridoMin, sessaoDoCronometro, sessaoManual, aplicarSessaoAosTemas, novoId, fecharSessao } from '../core/sessao.js';
import { ESTADOS, ROTULO_ESTADO, mudarEstadoManual, avaliarConsolidacao } from '../core/estados.js';
import { TIPOS, ROTULO_TIPO } from '../core/stats.js';
import { NOME_NOTA } from '../core/fsrs.js';
import { diaSP, horaSP, dataBR, duracaoBR, instanteSP, paraData, MS_MIN } from '../core/tempo.js';
import { materiaisDoTema } from '../core/biblioteca.js';
import { adicionarPar, removerPar, paresDoTema } from '../core/geracao.js';

const OPCOES_TIPO = TIPOS.map((t) => ({ valor: t, rotulo: ROTULO_TIPO[t] }));

export async function tentar(fn, mensagemOk = null) {
  try {
    const r = await fn();
    if (mensagemOk) torrada(mensagemOk);
    return r;
  } catch (e) {
    torrada(e.message || String(e), 'erro');
    return null;
  }
}

export async function iniciarCronometro(app, { tipo = 'teoria', temaIds = [], material = '', notas = '' } = {}) {
  if (app.store.cronometro()) {
    torrada('Já há uma sessão em andamento. Conclua ou descarte antes de iniciar outra.', 'erro');
    app.ir('sessao');
    return;
  }
  const ok = await tentar(() => app.store.salvarCronometro(novoCronometro({ tipo, temaIds, material, notas }, app.agora())));
  if (ok !== null) app.ir('sessao');
}

export const pausarCronometro = (app) => tentar(() => app.store.salvarCronometro(pausar(app.store.cronometro(), app.agora())));
export const retomarCronometro = (app) => tentar(() => app.store.salvarCronometro(retomar(app.store.cronometro(), app.agora())));
export const atualizarCronometro = (app, parcial) => tentar(() => app.store.salvarCronometro({ ...app.store.cronometro(), ...parcial }));

export async function descartarCronometro(app) {
  const c = app.store.cronometro();
  if (!c) return;
  const min = Math.round(decorridoMin(c, app.agora()));
  if (await confirmar('Descartar a sessão?', `O tempo contado (${duracaoBR(min)}) será perdido e nada será registrado.`, { rotulo: 'Descartar', perigo: true })) {
    await tentar(() => app.store.apagarCronometro(), 'Sessão descartada.');
  }
}

async function gravarSessao(app, sessao, { resultados, marcarEstudado }, mesAnterior = null) {
  const d = dados(app);
  const mudados = aplicarSessaoAosTemas(sessao, { resultados, marcarEstudado }, d.temas, d.cfg);
  const lista = Object.entries(resultados || {})
    .filter(([, r]) => Number(r.total) > 0 || r.faixa)
    .map(([temaId, r]) => ({ temaId, faixa: r.faixa || null, acertos: Number(r.total) > 0 ? Number(r.acertos) : null, total: Number(r.total) > 0 ? Number(r.total) : null }));
  await app.store.salvarSessao({ ...sessao, resultados: lista }, mesAnterior);
  for (const t of mudados) await app.store.salvarTema(t);
  return mudados;
}

function resumoDasMudancas(mudados, d) {
  const partes = mudados.map((t) => {
    const antes = d.temaPorId.get(t.id)?.estado || 'nao_visto';
    const venc = t.venceEm ? `, revisar em ${dataBR(t.venceEm)}` : '';
    return antes !== t.estado ? `${t.titulo}: ${ROTULO_ESTADO[t.estado]}${venc}` : (t.venceEm ? `${t.titulo}: revisar em ${dataBR(t.venceEm)}` : null);
  }).filter(Boolean);
  return partes.length ? `Sessão salva. ${partes.slice(0, 2).join('; ')}${partes.length > 2 ? '…' : ''}` : 'Sessão salva.';
}

/** Concluir a sessão do cronômetro: recuperação (regra 3.1), resultados e gravação. */
export async function concluirSessao(app) {
  let c = app.store.cronometro();
  if (!c) return;
  if (c.estado !== 'finalizando') {
    c = encerrarLeitura(c, app.agora());
    if ((await tentar(() => app.store.salvarCronometro(c))) === null) return;
  }
  const d = dados(app);
  const cfg = d.cfg;
  const teoria = c.tipo === 'teoria';
  const saida = { resultados: {}, marcarEstudado: {} };
  const minEstudo = decorridoMin(c, app.agora());
  const temaIds = (c.temaIds || []).filter((id) => d.temaPorId.has(id));
  const recordacao = h('textarea', { id: 'recordacao', rows: 5, placeholder: 'Sem consultar o material: conceitos, classificações, diferenças, exemplos…' });
  const notas = h('textarea', { id: 'notas-fim', rows: 2 }, c.notas || '');
  notas.value = c.notas || '';
  const relogio = h('strong', { class: 'mono' }, '');
  const alvoSeg = cfg.recuperacao.minutosRecordacao * 60;
  const inicioRec = Date.now();
  const tique = () => {
    const resta = Math.max(0, alvoSeg - Math.floor((Date.now() - inicioRec) / 1000));
    relogio.textContent = resta > 0 ? `${Math.floor(resta / 60)}:${String(resta % 60).padStart(2, '0')}` : 'tempo sugerido concluído';
  };
  tique();
  const intervalo = teoria ? setInterval(tique, 1000) : null;

  const temRecuperacao = () => Object.values(saida.resultados).some((r) => r.faixa || Number(r.total) > 0);
  const corpo = [
    h('p', null, h('strong', null, ROTULO_TIPO[c.tipo]), ` · ${duracaoBR(minEstudo)} de estudo · `, tituloDosTemas(temaIds, d)),
  ];
  if (teoria) {
    corpo.push(h('div', { class: 'aviso info' }, h('div', { class: 'cresce' },
      h('strong', null, 'Antes de salvar, recupere. '),
      `Escreva de memória o que você lembra por ${cfg.recuperacao.minutosRecordacao} minutos e depois responda ${cfg.recuperacao.questoesPosTeoria} questões do tema, se tiver.`),
    relogio));
    corpo.push(campo('O que eu lembro (de memória)', recordacao));
  }
  if (temaIds.length) {
    corpo.push(blocoResultados(temaIds, d, saida, { comEstudado: teoria, sugestaoQuestoes: cfg.recuperacao.questoesPosTeoria, aoMudar: () => atualizarRotulo() }));
  } else {
    corpo.push(h('p', { class: 'aviso' }, 'Sessão sem tema: o tempo conta, mas nenhum tema muda de estado.'));
  }
  corpo.push(campo('Notas', notas));
  const semRec = h('p', { class: 'pequeno suave' }, teoria ? 'Sem recuperação registrada, o tema não conta como revisado.' : 'Sem resultado registrado, a sessão conta só o tempo.');
  corpo.push(semRec);
  let botaoSalvar = null;
  function atualizarRotulo() {
    semRec.hidden = temRecuperacao() || !temaIds.length;
    if (botaoSalvar) botaoSalvar.textContent = teoria && temaIds.length && !temRecuperacao() ? 'Salvar sem recuperação' : 'Salvar sessão';
  }

  const promessa = abrirDialogo({
    titulo: 'Concluir sessão',
    corpo,
    acoes: [
      { rotulo: 'Voltar ao cronômetro', valor: 'voltar' },
      {
        rotulo: 'Salvar sessão', classe: 'primario', valor: 'salvo',
        aoClicar: async () => {
          const erro = erroNosResultados(saida.resultados);
          if (erro) throw new Error(erro);
          const agora = app.agora();
          const atual = app.store.cronometro() || c;
          const fezRec = teoria && (temRecuperacao() || recordacao.value.trim().length > 0);
          const minRec = fezRec ? Math.min(20, (paraData(agora) - paraData(atual.fimLeitura)) / MS_MIN) : 0;
          const sessao = { ...sessaoDoCronometro({ ...atual, notas: notas.value.trim() }, { agora, minutosRecuperacao: minRec }), recordacao: recordacao.value.trim() };
          if (sessao.minutos < 0.5) throw new Error('A sessão tem menos de um minuto. Volte ao cronômetro ou descarte.');
          const antes = dados(app);
          const mudados = await gravarSessao(app, sessao, saida);
          await app.store.apagarCronometro();
          torrada(resumoDasMudancas(mudados, antes));
        },
      },
    ],
  });
  botaoSalvar = document.querySelector('dialog:last-of-type .dlg-pe .botao.primario');
  atualizarRotulo();
  const r = await promessa;
  if (intervalo) clearInterval(intervalo);
  if (r === 'voltar') await tentar(() => app.store.salvarCronometro(reabrir(app.store.cronometro(), app.agora())));
}

/** Lançamento manual ou edição de uma sessão já salva. */
export async function dialogoSessao(app, { sessao = null, tipo = 'teoria', temaIds = [], minutos = 50 } = {}) {
  const d = dados(app);
  const editando = Boolean(sessao);
  const agora = app.agora();
  const f = editando
    ? { dia: diaSP(sessao.inicio), hora: horaSP(sessao.inicio), minutos: Math.round(sessao.minutos), tipo: sessao.tipo, temaIds: [...(sessao.temaIds || [])], material: sessao.material || '', notas: sessao.notas || '' }
    : { dia: d.hoje, hora: horaSP(new Date(paraData(agora).getTime() - minutos * MS_MIN)), minutos, tipo, temaIds: [...temaIds], material: '', notas: '' };
  const saida = { resultados: {}, marcarEstudado: {} };
  const etiquetas = h('div', { class: 'etiquetas' });
  const caixaResultados = h('div');
  const inMin = h('input', { type: 'number', id: 'man-min', min: 1, max: 1440, inputmode: 'numeric', value: f.minutos, oninput: (e) => { f.minutos = Number(e.target.value); } });
  function desenharTemas() {
    etiquetas.replaceChildren(...f.temaIds.filter((id) => d.temaPorId.has(id)).map((id) =>
      h('span', { class: 'etiqueta' }, h('span', null, d.temaPorId.get(id).titulo),
        h('button', { type: 'button', 'aria-label': `Remover ${d.temaPorId.get(id).titulo}`, onclick: () => { f.temaIds = f.temaIds.filter((x) => x !== id); desenharTemas(); } }, '×'))));
    if (!f.temaIds.length) etiquetas.append(h('span', { class: 'suave pequeno' }, 'Nenhum tema'));
    caixaResultados.replaceChildren();
    if (!editando && f.temaIds.length) {
      for (const id of Object.keys(saida.resultados)) if (!f.temaIds.includes(id)) delete saida.resultados[id];
      caixaResultados.append(blocoResultados(f.temaIds, d, saida, { comEstudado: f.tipo === 'teoria', sugestaoQuestoes: d.cfg.recuperacao.questoesPosTeoria }));
    }
  }
  desenharTemas();
  const corpo = [
    h('div', { class: 'campos' },
      campo('Dia', h('input', { type: 'date', id: 'man-dia', value: f.dia, max: d.hoje, oninput: (e) => { f.dia = e.target.value; } })),
      campo('Início', h('input', { type: 'time', id: 'man-hora', value: f.hora, oninput: (e) => { f.hora = e.target.value; } })),
      campo('Duração (min)', inMin)),
    h('div', { class: 'fila' }, [25, 50, 90, 120].map((m) => h('button', { type: 'button', class: 'botao pequeno', onclick: () => { f.minutos = m; inMin.value = m; } }, duracaoBR(m)))),
    h('div', { class: 'pilha-curta' }, h('span', { class: 'rotulo' }, 'Tipo'), segmentado(OPCOES_TIPO, f.tipo, (v) => { f.tipo = v; desenharTemas(); }, 'Tipo de sessão')),
    h('div', { class: 'pilha-curta' }, h('span', { class: 'rotulo' }, 'Temas'), etiquetas,
      h('div', null, h('button', { type: 'button', class: 'botao pequeno', onclick: async () => { const r = await escolherTemas(app, f.temaIds); if (r) { f.temaIds = r; desenharTemas(); } } }, 'Escolher temas'))),
    campo('Material', h('input', { type: 'text', id: 'man-material', value: f.material, placeholder: 'Livro, aula, PDF…', list: 'lista-materiais', oninput: (e) => { f.material = e.target.value; } })),
    campo('Notas', h('textarea', { id: 'man-notas', rows: 2, oninput: (e) => { f.notas = e.target.value; } }, f.notas)),
    caixaResultados,
    editando ? h('p', { class: 'pequeno suave' }, 'Editar muda o tempo e os detalhes. Estados e revisões já registrados nos temas não são refeitos.') : null,
  ];
  return abrirDialogo({
    titulo: editando ? 'Editar sessão' : 'Lançar sessão',
    corpo,
    acoes: [
      { rotulo: 'Cancelar', valor: null },
      {
        rotulo: editando ? 'Salvar alterações' : 'Salvar sessão', classe: 'primario',
        aoClicar: async () => {
          if (!f.dia || !/^\d{4}-\d{2}-\d{2}$/.test(f.dia)) throw new Error('Informe o dia.');
          if (!/^\d{2}:\d{2}/.test(f.hora || '')) throw new Error('Informe a hora de início.');
          if (!(f.minutos >= 1 && f.minutos <= 1440)) throw new Error('A duração precisa estar entre 1 e 1440 minutos.');
          if (instanteSP(f.dia, f.hora.slice(0, 5)) > paraData(app.agora())) throw new Error('A sessão começa no futuro. Confira o dia e a hora.');
          const erro = erroNosResultados(saida.resultados);
          if (erro) throw new Error(erro);
          const base = sessaoManual({ ...f, hora: f.hora.slice(0, 5), notas: f.notas.trim(), material: f.material.trim(), id: editando ? sessao.id : novoId('s') }, app.agora());
          if (editando) {
            const nova = fecharSessao({ ...sessao, ...base, origem: sessao.origem, criadaEm: sessao.criadaEm, minutosRecuperacao: Math.min(sessao.minutosRecuperacao || 0, base.minutos), recordacao: sessao.recordacao || '', resultados: sessao.resultados || [], editadaEm: paraData(app.agora()).toISOString() }, app.agora());
            await app.store.salvarSessao(nova, sessao.mes);
            torrada('Sessão atualizada.');
          } else {
            const antes = dados(app);
            const mudados = await gravarSessao(app, base, saida);
            torrada(resumoDasMudancas(mudados, antes));
          }
        },
      },
    ],
  });
}

export async function apagarSessao(app, sessao) {
  const ok = await confirmar('Apagar a sessão?', `Sessão de ${duracaoBR(sessao.minutos)} em ${dataBR(diaSP(sessao.inicio), true)}. O tempo sai das estatísticas; os estados dos temas não mudam.`, { rotulo: 'Apagar', perigo: true });
  if (ok) await tentar(() => app.store.apagarSessao(sessao), 'Sessão apagada.');
}

/** Parte do diálogo do tema: materiais ligados, pares "confundo" e autoexplicação. */
function blocoMaterialEConfusoes(app, d, tema) {
  const fechar = (e) => e.currentTarget.closest('dialog').close();
  const materiais = materiaisDoTema(d.materiais, tema.id);
  const confundidos = paresDoTema(d.confusoes, tema.id).filter((id) => d.temaPorId.has(id));
  const ultima = (tema.explicacoes || []).at(-1);
  return h('div', { class: 'pilha' },
    h('div', { class: 'pilha-curta' },
      h('h3', null, `Material deste tema (${materiais.length})`),
      materiais.length ? h('div', { class: 'fila' }, materiais.slice(0, 6).map((m) => h('button', { class: 'botao pequeno', type: 'button', onclick: (e) => { fechar(e); app.abrirMaterial(m.id); } }, m.titulo)))
        : h('p', { class: 'suave pequeno' }, 'Nenhum material ligado. Na Biblioteca, ligue o material ou trechos a este tema.'),
      h('p', { class: 'suave pequeno' }, 'Abrir o material é leitura. Só conta como revisão o que você recupera antes: recordar de memória ou responder questões.')),
    h('div', { class: 'pilha-curta' },
      h('h3', null, 'Confundo com'),
      confundidos.length ? h('div', { class: 'etiquetas' }, confundidos.map((id) => h('span', { class: 'etiqueta' },
        h('span', null, d.temaPorId.get(id).titulo),
        h('button', { type: 'button', title: 'Diferenciar os dois com as minhas palavras', onclick: (e) => { fechar(e); app.autoexplicar(tema.id, id); } }, 'diferenciar'),
        h('button', { type: 'button', 'aria-label': `Desfazer o par com ${d.temaPorId.get(id).titulo}`, onclick: (e) => { fechar(e); tentar(() => app.store.salvarConfusoes(removerPar(app.store.confusoes(), tema.id, id)), 'Par desfeito.'); } }, '×'))))
        : h('p', { class: 'suave pequeno' }, 'Nenhum par marcado. Marque os temas que você troca entre si: eles passam a ser intercalados e podem virar questões de comparação.'),
      h('div', null, h('button', { class: 'botao pequeno', type: 'button', onclick: async (e) => {
        fechar(e);
        const r = await escolherTemas(app, [], { titulo: `Temas que você confunde com "${tema.titulo}"` });
        if (!r) return;
        let pares = app.store.confusoes();
        for (const id of r) pares = adicionarPar(pares, tema.id, id, app.agora());
        if (pares !== app.store.confusoes()) tentar(() => app.store.salvarConfusoes(pares), 'Par marcado como "confundo".');
      } }, 'Marcar tema que confundo'))),
    h('div', { class: 'pilha-curta' },
      h('h3', null, 'Autoexplicação'),
      h('p', { class: 'suave pequeno' }, ultima ? `Última em ${dataBR(diaSP(ultima.em), true)}${ultima.lacunas != null ? `: ${ultima.lacunas} lacunas e ${ultima.erros} erros apontados` : ' (sem comparação com o material)'}.` : 'Explique o tema com as suas palavras; a IA compara com o material da biblioteca e aponta lacunas.'),
      h('div', null, h('button', { class: 'botao pequeno', type: 'button', onclick: (e) => { fechar(e); app.autoexplicar(tema.id); } }, 'Explicar com as minhas palavras'))));
}

/** Detalhes de um tema: estado (com mudança manual), consolidação, histórico e revisões. */
export async function dialogoTema(app, temaId) {
  const d = dados(app);
  const tema = d.temaPorId.get(temaId);
  if (!tema) return;
  const disc = d.discPorId.get(tema.disciplinaId);
  const aval = avaliarConsolidacao(tema, d.cfg);
  let escolhido = tema.estado || 'nao_visto';
  const venc = textoVencimento(tema, d.hoje);
  const revisoes = [...(tema.revisoes || [])].reverse();
  const corpo = [
    h('p', { class: 'suave' }, [disc?.nome, tema.paiId ? d.temaPorId.get(tema.paiId)?.titulo : null].filter(Boolean).join(' › ')),
    h('div', { class: 'fila' }, pilulaEstado(tema.estado, { manual: tema.estadoManual }), venc ? h('span', { class: 'pequeno suave' }, venc) : null),
    tema.conferir ? h('p', { class: 'aviso' }, h('span', null, h('strong', null, 'Conferir atualização. '), tema.conferir.motivo || '')) : null,
    h('div', { class: 'pilha-curta' },
      h('span', { class: 'rotulo' }, 'Mudar o estado à mão (fica registrado como manual)'),
      segmentado(ESTADOS.map((e) => ({ valor: e, rotulo: ROTULO_ESTADO[e] })), escolhido, (v) => { escolhido = v; }, 'Estado do tema')),
    h('div', { class: 'pilha-curta' },
      h('h3', null, 'Para consolidar'),
      aval.ok ? h('p', null, 'Critérios cumpridos.') : h('ul', { style: { margin: 0, 'padding-left': '18px' } }, aval.faltas.map((f) => h('li', null, f))),
      h('p', { class: 'pequeno suave' }, `Regra: recuperação bem-sucedida (${d.cfg.consolidacao.sucessoPct}% ou mais) em ${d.cfg.consolidacao.diasDistintos} dias diferentes e ${Math.round(d.cfg.consolidacao.acertoMinimo * 100)}% de acerto nas últimas ${d.cfg.consolidacao.ultimasQuestoes} questões. A recuperação logo após a teoria não conta.`)),
    h('div', { class: 'pilha-curta' },
      h('h3', null, `Recuperações (${revisoes.length})`),
      revisoes.length ? h('div', { class: 'rolagem' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, 'Dia'), h('th', null, 'Modo'), h('th', { class: 'n' }, 'Resultado'), h('th', null, 'Nota FSRS'))),
        h('tbody', null, revisoes.slice(0, 12).map((r) => h('tr', null,
          h('td', null, dataBR(r.dia, true)),
          h('td', null, { pos_teoria: 'após a teoria', questoes: 'questões', recordacao: 'de memória' }[r.modo] || r.modo),
          h('td', { class: 'n' }, r.total ? `${r.acertos}/${r.total} (${Math.round(r.pct)}%)` : `cerca de ${Math.round(r.pct)}%`),
          h('td', null, NOME_NOTA[r.nota] || '')))))) : h('p', { class: 'suave' }, 'Nenhuma recuperação registrada.')),
    blocoMaterialEConfusoes(app, d, tema),
    (tema.historico || []).length ? h('div', { class: 'pilha-curta' },
      h('h3', null, 'Histórico de estados'),
      h('ul', { class: 'pequeno', style: { margin: 0, 'padding-left': '18px' } }, [...tema.historico].reverse().slice(0, 8).map((x) =>
        h('li', null, `${dataBR(diaSP(x.em), true)}: ${ROTULO_ESTADO[x.de]} → ${ROTULO_ESTADO[x.para]}${x.manual ? ' (manual)' : ''}${x.motivo && !x.manual ? ` · ${x.motivo}` : ''}`)))) : null,
  ];
  const r = await abrirDialogo({
    titulo: tema.titulo,
    corpo,
    acoes: [
      { rotulo: 'Iniciar teoria', valor: 'teoria' },
      { rotulo: 'Iniciar revisão', valor: 'revisao' },
      {
        rotulo: 'Salvar estado', classe: 'primario', valor: 'estado',
        aoClicar: async () => {
          if (escolhido === (tema.estado || 'nao_visto')) return;
          await app.store.salvarTema(mudarEstadoManual(tema, escolhido, app.agora(), d.cfg));
          torrada(`${tema.titulo}: ${ROTULO_ESTADO[escolhido]} (manual).`);
        },
      },
    ],
  });
  if (r === 'teoria' || r === 'revisao') await iniciarCronometro(app, { tipo: r, temaIds: [tema.id] });
}

export { OPCOES_TIPO, seletor };
