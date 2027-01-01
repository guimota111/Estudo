// Tela Estatísticas (Fase 1): tempo, planejado contra realizado, cobertura e previsão de revisões.
import { h, vazio, segmentado, torrada, numeroBR } from './dom.js';
import { dados } from './comum.js';
import { graficoBarras } from './graficos.js';
import { agrupar, planejadoRealizado, proporcaoRecuperacao, metaDeRecuperacao, coberturaDoEdital, ROTULO_TIPO, paraCSV, minutosDaSessao } from '../core/stats.js';
import { cargaDeRevisoes } from '../core/plano.js';
import { ESTADOS, ROTULO_ESTADO } from '../core/estados.js';
import { somarDias, dataBR, duracaoBR, inicioDaSemana, mesDe, nomeMes, diaSP, horaSP, nomeDia } from '../core/tempo.js';
import { agruparAcerto, calibracao, indicadorDePreparo, primeiras } from '../core/acerto.js';
import { ORIGENS, ROTULO_ORIGEM, ROTULO_CONFIANCA, ROTULO_MOTIVO } from '../core/questoes.js';

const ui = { periodo: 30, origem: 'prova_real' };
const horas = (min) => `${numeroBR(min / 60, Number.isInteger(min / 60) ? 0 : 1)}h`;
// Topo do eixo em horas pares (ou 1h), para a linha do meio cair em hora cheia ou meia hora.
const topoEmHoras = (min) => { const hs = Math.ceil(min / 60); return (hs > 1 && hs % 2 ? hs + 1 : hs) * 60; };
const topoPar = (n) => { const t = Math.ceil(n); return t % 2 ? t + 1 : t; };

function tabela(cab, linhas) {
  return h('div', { class: 'rolagem' }, h('table', null,
    h('thead', null, h('tr', null, cab.map((c) => h('th', { class: c.n ? 'n' : null }, c.t)))),
    h('tbody', null, linhas.map((l) => h('tr', null, l.map((v, i) => h('td', { class: cab[i].n ? 'n' : null }, v)))))));
}

function medida(rot, valor, nota) {
  return h('div', { class: 'medida' }, h('span', { class: 'rot' }, rot), h('span', { class: 'valor' }, valor), nota ? h('span', { class: 'nota' }, nota) : null);
}

async function exportarCSV(app, d) {
  const downloads = window.claude?.use ? await window.claude.use('downloads') : null;
  const linhas = [['dia', 'inicio', 'minutos', 'tipo', 'disciplinas', 'temas', 'material', 'notas', 'origem']];
  for (const s of [...d.sessoes].sort((a, b) => (a.inicio < b.inicio ? -1 : 1))) {
    const temas = (s.temaIds || []).map((id) => d.temaPorId.get(id)).filter(Boolean);
    linhas.push([diaSP(s.inicio), horaSP(s.inicio), Math.round(minutosDaSessao(s)), ROTULO_TIPO[s.tipo] || s.tipo,
      [...new Set(temas.map((t) => d.discPorId.get(t.disciplinaId)?.nome))].join(' | '), temas.map((t) => t.titulo).join(' | '), s.material || '', s.notas || '', s.origem || '']);
  }
  const csv = '\ufeff' + paraCSV(linhas);
  if (!downloads) {
    try { await navigator.clipboard.writeText(csv); torrada('Download indisponível aqui. O CSV foi copiado para a área de transferência.'); }
    catch (e) { torrada('Download indisponível nesta visualização.', 'erro'); }
    return;
  }
  try {
    await downloads.save({ filename: `sessoes-${d.hoje}.csv`, data: csv });
    torrada('CSV salvo.');
  } catch (e) {
    if (e.code !== 'declined') torrada(e.code === 'host_unavailable' ? 'Este aplicativo não salva arquivos. Abra o artefato no navegador ou no computador.' : 'Não foi possível salvar o CSV.', 'erro');
  }
}

export function render(app) {
  const d = dados(app);
  const st = app.store.estado;
  const primeiroDia = d.sessoes.length ? d.sessoes.map((s) => diaSP(s.inicio)).sort()[0] : d.hoje;
  const de = ui.periodo === 'tudo' ? primeiroDia : somarDias(d.hoje, -(ui.periodo - 1));
  const ate = d.hoje;
  const filtro = { de, ate, temaPorId: d.temaPorId, inicioSemana: d.cfg.inicioSemana };
  const serie = planejadoRealizado(d.sessoes, de, ate, d.cfg);
  const total = serie.reduce((s, x) => s + x.realizado, 0);
  const planejado = serie.reduce((s, x) => s + x.planejado, 0);
  const diasComEstudo = serie.filter((x) => x.realizado > 0).length;
  const nSessoes = agrupar(d.sessoes, 'tipo', filtro).reduce((s, x) => s + x.sessoes, 0);

  const partes = [
    h('div', { class: 'fila entre' },
      segmentado([{ valor: 7, rotulo: '7 dias' }, { valor: 30, rotulo: '30 dias' }, { valor: 90, rotulo: '90 dias' }, { valor: 'tudo', rotulo: 'Tudo' }], ui.periodo, (v) => { ui.periodo = v; app.redesenhar(); }, 'Período'),
      h('button', { class: 'botao', type: 'button', disabled: !d.sessoes.length, onclick: () => exportarCSV(app, d) }, 'Exportar sessões (CSV)')),
  ];
  if (!st.historicoCarregado && Object.keys(st.colecoes.sessoes).length > 2) {
    partes.push(h('div', { class: 'aviso info' }, 'Carregando os meses anteriores. Os totais de períodos longos podem estar incompletos por alguns segundos.'));
  }

  partes.push(h('section', { class: 'cartao' }, h('div', { class: 'resumo-dia' },
    medida('Tempo estudado', duracaoBR(total), `${dataBR(de)} a ${dataBR(ate)}`),
    medida('Planejado', duracaoBR(planejado), planejado ? `${Math.round((total / planejado) * 100)}% realizado` : 'sem tempo planejado'),
    medida('Dias com estudo', `${diasComEstudo} de ${serie.length}`, null),
    medida('Sessões', String(nSessoes), nSessoes ? `média de ${duracaoBR(total / nSessoes)}` : null))));

  if (!d.sessoes.length) {
    partes.push(vazio('Nenhuma sessão registrada', 'Os gráficos e tabelas de tempo aparecem depois da primeira sessão salva.', h('a', { class: 'botao', href: '#sessao' }, 'Abrir Sessão')));
  } else {
    // Planejado contra realizado: por dia até 45 dias; acima disso, por semana.
    const porSemana = serie.length > 45;
    let itens;
    if (porSemana) {
      const mapa = new Map();
      for (const x of serie) {
        const k = inicioDaSemana(x.dia, d.cfg.inicioSemana);
        const a = mapa.get(k) || { dia: k, planejado: 0, realizado: 0 };
        a.planejado += x.planejado; a.realizado += x.realizado;
        mapa.set(k, a);
      }
      itens = [...mapa.values()].map((x) => ({ rotulo: dataBR(x.dia), valor: x.realizado, meta: x.planejado, dica: `Semana de ${dataBR(x.dia)}: ${duracaoBR(x.realizado)} de ${duracaoBR(x.planejado)} planejados` }));
    } else {
      itens = serie.map((x) => ({ rotulo: dataBR(x.dia), valor: x.realizado, meta: x.planejado, dica: `${nomeDia(x.dia)} ${dataBR(x.dia)}: ${duracaoBR(x.realizado)} de ${duracaoBR(x.planejado)} planejados` }));
    }
    partes.push(h('section', { class: 'cartao pilha-curta' },
      h('h2', null, `Planejado contra realizado, por ${porSemana ? 'semana' : 'dia'}`),
      graficoBarras(itens, { formatar: horas, maximo: topoEmHoras, rotuloA11y: 'Tempo realizado em barras e tempo planejado em traços' }),
      h('div', { class: 'legenda' }, h('span', null, h('i', { style: { background: 'var(--serie)' } }), 'realizado'),
        h('span', null, h('i', { style: { background: 'var(--texto)', height: '2px' } }), 'planejado'))));

    const porTipo = agrupar(d.sessoes, 'tipo', filtro).sort((a, b) => b.minutos - a.minutos);
    const porDisc = agrupar(d.sessoes, 'disciplina', filtro).sort((a, b) => b.minutos - a.minutos);
    const porTema = agrupar(d.sessoes, 'tema', filtro).sort((a, b) => b.minutos - a.minutos);
    const porSem = agrupar(d.sessoes, 'semana', filtro).sort((a, b) => (a.chave < b.chave ? 1 : -1));
    const porMes = agrupar(d.sessoes, 'mes', filtro).sort((a, b) => (a.chave < b.chave ? 1 : -1));
    const pct = (m) => (total ? `${Math.round((m / total) * 100)}%` : '');
    const planejadoEm = (deDia, ateDia) => planejadoRealizado([], deDia < de ? de : deDia, ateDia > ate ? ate : ateDia, d.cfg).reduce((s, x) => s + x.planejado, 0);
    partes.push(h('div', { class: 'grade-2' },
      h('section', { class: 'cartao' }, h('h2', null, 'Por disciplina'),
        tabela([{ t: 'Disciplina' }, { t: 'Tempo', n: 1 }, { t: 'Parte', n: 1 }], porDisc.map((x) => [x.chave === 'sem_tema' ? 'Sem tema' : (d.discPorId.get(x.chave)?.nome || 'Disciplina removida'), duracaoBR(x.minutos), pct(x.minutos)]))),
      h('section', { class: 'cartao' }, h('h2', null, 'Por tipo'),
        tabela([{ t: 'Tipo' }, { t: 'Tempo', n: 1 }, { t: 'Sessões', n: 1 }], porTipo.map((x) => [ROTULO_TIPO[x.chave] || x.chave, duracaoBR(x.minutos), String(x.sessoes)]))),
      h('section', { class: 'cartao' }, h('h2', null, 'Por semana'),
        tabela([{ t: 'Semana de' }, { t: 'Realizado', n: 1 }, { t: 'Planejado', n: 1 }], porSem.slice(0, 12).map((x) => [dataBR(x.chave, true), duracaoBR(x.minutos), duracaoBR(planejadoEm(x.chave, somarDias(x.chave, 6)))]))),
      h('section', { class: 'cartao' }, h('h2', null, 'Por mês'),
        tabela([{ t: 'Mês' }, { t: 'Tempo', n: 1 }, { t: 'Sessões', n: 1 }], porMes.map((x) => [nomeMes(x.chave), duracaoBR(x.minutos), String(x.sessoes)]))),
      h('section', { class: 'cartao' }, h('h2', null, 'Por tema'),
        tabela([{ t: 'Tema' }, { t: 'Tempo', n: 1 }], porTema.slice(0, 15).map((x) => [x.chave === 'sem_tema' ? 'Sem tema' : (d.temaPorId.get(x.chave)?.titulo || 'Tema removido'), duracaoBR(x.minutos)])),
        porTema.length > 15 ? h('p', { class: 'suave pequeno' }, `Mostrando os 15 maiores de ${porTema.length}.`) : null),
      h('section', { class: 'cartao' }, h('h2', null, 'Por dia'),
        tabela([{ t: 'Dia' }, { t: 'Realizado', n: 1 }, { t: 'Planejado', n: 1 }], [...serie].reverse().slice(0, 14).map((x) => [`${nomeDia(x.dia)} ${dataBR(x.dia)}`, duracaoBR(x.realizado), duracaoBR(x.planejado)])))));
  }

  // Recuperação × leitura na semana atual
  const prop = proporcaoRecuperacao(d.sessoes, d.hoje, d.cfg);
  const meta = metaDeRecuperacao(d.horizonte.dias, d.cfg);
  partes.push(h('section', { class: 'cartao pilha-curta' },
    h('h2', null, 'Recuperação e leitura nesta semana'),
    prop.proporcao == null ? h('p', { class: 'suave' }, 'Sem sessões nesta semana.') : h('div', { class: 'pilha-curta' },
      h('div', { class: 'medidor', role: 'img', 'aria-label': `Recuperação ${Math.round(prop.proporcao * 100)}% do tempo` }, h('i', { style: { width: `${prop.proporcao * 100}%` } }), h('b', { style: { left: `${meta * 100}%` } })),
      h('p', null, `${duracaoBR(prop.recuperacao)} de recuperação (${Math.round(prop.proporcao * 100)}%) e ${duracaoBR(prop.leitura)} de leitura.`)),
    h('p', { class: 'suave pequeno' }, `Meta atual: ${Math.round(meta * 100)}% (traço). Ela sobe de ${Math.round(d.cfg.recuperacao.metaInicio * 100)}% para ${Math.round(d.cfg.recuperacao.metaFim * 100)}% perto da prova; os dois números são escolhas de projeto, ajustáveis nas Configurações. Recuperação = revisão, questões, discursiva, simulado e a recordação ao fim da teoria.`)));

  // Cobertura do edital
  const cob = coberturaDoEdital(d.temas);
  if (cob.total) {
    partes.push(h('section', { class: 'cartao pilha-curta' },
      h('h2', null, 'Cobertura do edital'),
      h('div', { class: 'barra-estados', role: 'img', 'aria-label': ESTADOS.map((e) => `${ROTULO_ESTADO[e]}: ${cob[e]}`).join(', ') },
        ESTADOS.filter((e) => cob[e]).map((e) => h('i', { style: { flex: String(cob[e]), background: `var(--e-${e})` } }))),
      tabela([{ t: 'Estado' }, { t: 'Temas', n: 1 }, { t: 'Parte', n: 1 }], ESTADOS.map((e) => [
        h('span', { class: 'pilula' }, h('i', { class: 'ponto', style: { '--cor': `var(--e-${e})` } }), ROTULO_ESTADO[e]), String(cob[e]), `${Math.round((cob[e] / cob.total) * 100)}%`]))));
    const carga = cargaDeRevisoes({ temas: d.temas, hoje: d.hoje, dias: 30, cfg: d.cfg });
    const totalRev = carga.reduce((s, x) => s + x.revisoes, 0);
    partes.push(h('section', { class: 'cartao pilha-curta' },
      h('h2', null, 'Revisões previstas para 30 dias'),
      totalRev ? graficoBarras(carga.map((x) => ({ rotulo: dataBR(x.dia), valor: x.revisoes, dica: `${nomeDia(x.dia)} ${dataBR(x.dia)}: ${x.revisoes} ${x.revisoes === 1 ? 'revisão' : 'revisões'} (${duracaoBR(x.minutos)})` })),
        { altura: 150, maximo: topoPar, formatar: (v) => (Number.isInteger(v) ? String(v) : ''), rotuloA11y: 'Número de revisões que vencem em cada dia' })
        : h('p', { class: 'suave' }, 'Nenhuma revisão agendada ainda.'),
      h('p', { class: 'suave pequeno' }, 'Conta as revisões já agendadas; as vencidas aparecem em hoje. Cada revisão feita gera outra mais adiante, então a carga real tende a ser maior.')));
  }

  partes.push(secaoAcerto(app, d, de, ate));
  partes.push(secaoProvas(app, d));
  return h('div', { class: 'pilha' }, partes);
}

/** Simulados (nota líquida pela regra do edital) e discursivas. */
function secaoProvas(app, d) {
  const sims = app.store.simulados().sort((a, b) => (a.inicio < b.inicio ? -1 : 1));
  const discs = app.store.discursivas().sort((a, b) => (a.inicio < b.inicio ? -1 : 1));
  const partes = [];
  if (!sims.length) partes.push(vazio('Simulados', 'Nenhum simulado feito. A nota líquida de cada um aparece aqui, pela regra do edital.', h('a', { class: 'botao', href: '#questoes' }, 'Abrir Questões')));
  else {
    const topo = (v) => { const t = Math.max(d.cfg.prova.minimoObjetiva, Math.ceil(v / 20) * 20); return t; };
    partes.push(h('section', { class: 'cartao pilha-curta' },
      h('h2', null, 'Simulados: nota líquida'),
      sims.length > 1 ? graficoBarras(sims.map((s) => ({ rotulo: dataBR(s.dia), valor: Math.max(0, s.nota), meta: s.minimo, fraco: s.total + s.anuladas < d.cfg.prova.itens, dica: `${dataBR(s.dia, true)}: ${numeroBR(s.nota, 1)} pontos em ${s.total} itens (mínimo ${s.minimo})` })),
        { altura: 160, maximo: topo, formatar: (v) => String(Math.round(v)), rotuloA11y: 'Nota líquida de cada simulado, com o mínimo para não ser eliminado', cadaRotulo: Math.ceil(sims.length / 8) }) : null,
      sims.length > 1 ? h('div', { class: 'legenda' }, h('span', null, h('i', { style: { background: 'var(--serie)' } }), 'prova inteira'), h('span', null, h('i', { style: { background: 'var(--serie-suave)' } }), 'simulado menor que a prova'), h('span', null, h('i', { style: { background: 'var(--texto)', height: '2px' } }), 'mínimo')) : null,
      tabela([{ t: 'Dia' }, { t: 'Simulado' }, { t: 'Itens', n: 1 }, { t: 'Acertos', n: 1 }, { t: 'Erros', n: 1 }, { t: 'Brancos', n: 1 }, { t: 'Nota líquida', n: 1 }],
        [...sims].reverse().map((s) => [dataBR(s.dia, true), s.descricao, String(s.total), String(s.acertos), String(s.erros), String(s.brancos), `${numeroBR(s.nota, 1)}${s.eliminado ? ' (abaixo do mínimo)' : ''}`])),
      h('p', { class: 'suave pequeno' }, `Nota = (acertos − erros × ${d.cfg.prova.descontoErro}) × valor do item, na escala de ${d.cfg.prova.pontosTotal} pontos. Nota negativa aparece como zero no gráfico.`)));
  }
  if (discs.length) {
    partes.push(h('section', { class: 'cartao pilha-curta' }, h('h2', null, 'Discursivas'),
      tabela([{ t: 'Dia' }, { t: 'Tema' }, { t: 'Linhas', n: 1 }, { t: 'Estimativa da IA', n: 1 }, { t: 'Minha nota', n: 1 }],
        [...discs].reverse().map((x) => [dataBR(x.dia, true), x.tema.length > 70 ? `${x.tema.slice(0, 70)}…` : x.tema, String(x.linhas), x.correcaoIA ? numeroBR(x.correcaoIA.nota, 1) : 'sem estimativa', x.minhaCorrecao ? numeroBR(x.minhaCorrecao.nota, 1) : 'sem nota'])),
      h('p', { class: 'suave pequeno' }, 'A estimativa da IA não é nota de banca.')));
  }
  return h('div', { class: 'pilha' }, partes);
}

/** Taxa com o número de questões; abaixo do mínimo, "poucos dados". */
function celulaTaxa(g) {
  if (!g.respondidas) return 'sem respostas';
  return g.poucosDados ? `poucos dados (${g.respondidas})` : `${Math.round(g.taxa * 100)}%`;
}
const saldo = (g) => (g.poucosDados || g.liquido == null ? '' : numeroBR(g.liquido, 2));

function secaoAcerto(app, d, de, ate) {
  const tentativas = app.store.tentativas();
  const base = { origem: ui.origem, cfg: d.cfg, temaPorId: d.temaPorId, de, ate };
  const [geral] = agruparAcerto(tentativas, { ...base, por: 'geral' });
  const porOrigem = ORIGENS.map((o) => [o, primeiras(tentativas).filter((t) => t.origem === o && t.dia >= de && t.dia <= ate).length]);
  const cab = h('div', { class: 'pilha-curta' },
    h('h2', null, 'Acerto em questões'),
    h('p', { class: 'suave pequeno' }, `Só a primeira tentativa de cada questão em um treino conta. Cada origem é mostrada sozinha: acerto em questões de IA nunca entra na conta das provas reais. Abaixo de ${d.cfg.poucosDados} questões respondidas, o app não mostra porcentagem.`),
    segmentado(ORIGENS.map((o) => ({ valor: o, rotulo: `${ROTULO_ORIGEM[o]} (${porOrigem.find(([x]) => x === o)[1]})` })), ui.origem, (v) => { ui.origem = v; app.redesenhar(); }, 'Origem das questões'));
  if (!geral) {
    return h('section', { class: 'cartao pilha' }, cab,
      vazio('Sem tentativas neste período', `Nenhuma questão de origem "${ROTULO_ORIGEM[ui.origem]}" respondida entre ${dataBR(de)} e ${dataBR(ate)}.`, h('a', { class: 'botao', href: '#questoes' }, 'Abrir Questões')));
  }
  const nome = { disciplina: (c) => (c === 'sem_tema' ? 'Sem tema' : d.discPorId.get(c)?.nome || 'Disciplina removida'), tema: (c) => (c === 'sem_tema' ? 'Sem tema' : d.temaPorId.get(c)?.titulo || 'Tema removido'), banca: (c) => (c === 'sem_banca' ? 'Sem banca' : c) };
  const tabelaPor = (por, titulo, limite = 0) => {
    let linhas = agruparAcerto(tentativas, { ...base, por }).sort((a, b) => b.total - a.total);
    const total = linhas.length;
    if (limite) linhas = linhas.slice(0, limite);
    return h('section', { class: 'cartao' }, h('h2', null, titulo),
      tabela([{ t: titulo.replace('Por ', '').replace(/^./, (c) => c.toUpperCase()) }, { t: 'Questões', n: 1 }, { t: 'Acerto', n: 1 }, { t: 'Brancos', n: 1 }, { t: 'Saldo', n: 1 }],
        linhas.map((g) => [nome[por](g.chave), String(g.total), celulaTaxa(g), String(g.brancos), saldo(g)])),
      limite && total > limite ? h('p', { class: 'suave pequeno' }, `Mostrando os ${limite} com mais questões, de ${total}.`) : null);
  };
  const cal = calibracao(tentativas, base);
  const motivos = agruparAcerto(tentativas, { ...base, por: 'motivo' }).sort((a, b) => b.erros - a.erros);
  const totalErros = motivos.reduce((s, g) => s + g.erros, 0);
  const partes = [h('section', { class: 'cartao pilha' }, cab,
    h('div', { class: 'resumo-dia' },
      medida('Acerto', geral.poucosDados ? 'Poucos dados' : `${Math.round(geral.taxa * 100)}%`, `${geral.acertos} acertos em ${geral.respondidas} respondidas`),
      medida('Questões', String(geral.total), `${geral.erros} erros · ${geral.brancos} em branco`),
      medida('Saldo por questão', geral.poucosDados ? 'Poucos dados' : numeroBR(geral.liquido, 2), 'acertos menos erros com desconto, dividido pelo total')))];

  if (ui.origem === 'prova_real') {
    const ind = indicadorDePreparo(tentativas, { disciplinas: d.disciplinas, temaPorId: d.temaPorId, cfg: d.cfg, de, ate });
    const faltam = ind.semDados.map((id) => d.discPorId.get(id)?.nome).filter(Boolean);
    partes.push(h('section', { class: 'cartao pilha-curta' },
      h('h2', null, 'Indicador de preparo'),
      ind.nota == null
        ? h('p', null, `Ainda não há ${d.cfg.poucosDados} questões de prova real respondidas em nenhuma disciplina.`)
        : h('div', { class: 'resumo-dia' },
          medida(ind.completa ? 'Nota líquida estimada' : 'Nota líquida parcial', `${numeroBR(ind.nota, 1)} pontos`, ind.completa ? `de ${d.cfg.prova.pontosTotal}; mínimo para não ser eliminado: ${d.cfg.prova.minimoObjetiva}` : `em ${numeroBR(ind.pontosCobertos, 1)} dos ${d.cfg.prova.pontosTotal} pontos da prova`),
          medida('Base', `${ind.questoes} questões`, 'só de provas reais, primeira tentativa')),
      faltam.length ? h('p', { class: 'pequeno' }, `Sem dados suficientes em: ${faltam.join(', ')}. Essas disciplinas ficam fora da conta.`) : null,
      h('p', { class: 'suave pequeno' }, 'É uma estimativa, não uma previsão: soma, por disciplina, o saldo por questão multiplicado pelo peso da disciplina. Depende de as questões respondidas representarem a prova e muda com poucos treinos.')));
  }
  partes.push(h('div', { class: 'grade-larga' },
    tabelaPor('disciplina', 'Por disciplina'),
    h('section', { class: 'cartao' }, h('h2', null, 'Por confiança'),
      tabela([{ t: 'Confiança' }, { t: 'Respondidas', n: 1 }, { t: 'Acerto', n: 1 }, { t: 'Na prova' }],
        cal.map((g) => [ROTULO_CONFIANCA[g.chave], String(g.respondidas), celulaTaxa(g), g.conselho || (g.limiar > 0 ? 'poucos dados' : 'erro não desconta')])),
      h('p', { class: 'suave pequeno' }, cal[0].limiar > 0
        ? `Com o desconto atual, responder compensa acima de ${Math.round(cal[0].limiar * 100)}% de acerto. A confiança serve para decidir quando deixar em branco; ela não mede memória.`
        : 'Sem desconto por erro, responder sempre compensa.')),
    tabelaPor('tema', 'Por tema', 20),
    tabelaPor('banca', 'Por banca'),
    h('section', { class: 'cartao' }, h('h2', null, 'Motivo dos erros'),
      totalErros ? tabela([{ t: 'Motivo' }, { t: 'Erros', n: 1 }, { t: 'Parte', n: 1 }],
        motivos.map((g) => [g.chave === 'sem_registro' ? 'Sem registro' : ROTULO_MOTIVO[g.chave] || g.chave, String(g.erros), `${Math.round((g.erros / totalErros) * 100)}%`]))
        : h('p', { class: 'suave' }, 'Nenhum erro registrado neste período.'))));
  return h('div', { class: 'pilha' }, partes);
}
