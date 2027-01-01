// Dados derivados e peças de interface usadas por várias telas.
import { h, abrirDialogo, campo } from './dom.js';
import { diaSP, diffDias, dataBR } from '../core/tempo.js';
import { ROTULO_ESTADO, FAIXAS } from '../core/estados.js';
import { ROTULO_TIPO, minutosNoDia } from '../core/stats.js';
import { montarArvore, caminhoDoTema, folhasDoTema } from '../core/edital.js';
import { horizonte } from '../core/espacamento.js';
import { mapaDeSubstituicao } from '../core/troca.js';

/**
 * Mapa id → tema. Depois de uma troca de edital, o id de um tema antigo leva ao tema novo
 * correspondente: assim sessões, tentativas e simulados antigos contam no tema atual.
 */
export function mapaDeTemas(temas) {
  const mapa = new Map(temas.map((t) => [t.id, t]));
  for (const [antigo, novo] of mapaDeSubstituicao(temas)) if (mapa.has(novo)) mapa.set(antigo, mapa.get(novo));
  return mapa;
}

/** Fotografia dos dados para uma renderização. */
export function dados(app) {
  const st = app.store;
  const cfg = st.cfg();
  const temas = st.temas();
  const disciplinas = st.disciplinas();
  const hoje = diaSP(app.agora());
  const sessoes = st.sessoes();
  const questoes = st.questoes();
  return {
    cfg, hoje, temas, disciplinas, sessoes, questoes,
    questaoPorId: new Map(questoes.map((q) => [q.id, q])),
    cadernos: st.cadernos(),
    materiais: st.materiais(),
    confusoes: st.confusoes(),
    treino: st.treino(),
    agenda: st.agenda(),
    editais: st.editais().sort((x, y) => Number(Boolean(x.arquivado)) - Number(Boolean(y.arquivado))),
    simulado: st.simulado(),
    temaPorId: mapaDeTemas(temas),
    discPorId: new Map(disciplinas.map((d) => [d.id, d])),
    cronometro: st.cronometro(),
    horizonte: horizonte(hoje, cfg),
    feitoHoje: minutosNoDia(sessoes, hoje),
  };
}

export function tituloDosTemas(ids, d, { max = 3 } = {}) {
  const nomes = (ids || []).map((id) => d.temaPorId.get(id)?.titulo).filter(Boolean);
  if (!nomes.length) return 'Sem tema';
  if (nomes.length <= max) return nomes.join(' · ');
  return `${nomes.slice(0, max).join(' · ')} e mais ${nomes.length - max}`;
}

export function contextoDoTema(id, d) {
  const t = d.temaPorId.get(id);
  if (!t) return '';
  const disc = d.discPorId.get(t.disciplinaId)?.nome || '';
  const pai = t.paiId ? d.temaPorId.get(t.paiId)?.titulo : null;
  return pai ? `${disc} › ${pai}` : disc;
}

export function pilulaTipo(tipo) {
  return h('span', { class: ['pilula', `tipo-${tipo}`] }, ROTULO_TIPO[tipo] || tipo);
}

export function pilulaEstado(estado, { botao = false, aoClicar = null, manual = false } = {}) {
  const e = estado || 'nao_visto';
  return h(botao ? 'button' : 'span', {
    class: 'pilula', type: botao ? 'button' : null, onclick: aoClicar,
    title: manual ? 'Estado definido manualmente' : null,
  }, h('i', { class: 'ponto', style: { '--cor': `var(--e-${e})` } }), ROTULO_ESTADO[e], manual ? ' (manual)' : null);
}

export function textoDaProva(d) {
  if (d.horizonte.temData) {
    const n = d.horizonte.dias;
    if (n > 0) return { valor: `${n} ${n === 1 ? 'dia' : 'dias'}`, nota: `prova em ${dataBR(d.cfg.dataProva, true)}` };
    if (n === 0) return { valor: 'Hoje', nota: `prova em ${dataBR(d.cfg.dataProva, true)}` };
    return { valor: 'Passou', nota: `prova foi em ${dataBR(d.cfg.dataProva, true)}` };
  }
  return { valor: 'Sem data', nota: `horizonte móvel de ${d.cfg.horizonteSemData} dias (provisório)` };
}

export function textoVencimento(tema, hoje) {
  if (!tema.venceEm) return null;
  const n = diffDias(hoje, tema.venceEm);
  if (n < 0) return `revisão vencida há ${-n} ${n === -1 ? 'dia' : 'dias'}`;
  if (n === 0) return 'revisão vence hoje';
  return `revisar em ${dataBR(tema.venceEm)}`;
}

/** Diálogo para escolher temas (folhas), com busca. Resolve com a lista de ids ou null. */
export function escolherTemas(app, selecionados = [], { titulo = 'Escolher temas' } = {}) {
  const d = dados(app);
  const marcados = new Set(selecionados);
  const arvore = montarArvore(d.disciplinas, d.temas);
  const lista = h('div', { class: 'lista-escolha' });
  const busca = h('input', { type: 'search', id: 'busca-temas', placeholder: 'Buscar tema', 'aria-label': 'Buscar tema' });
  const normal = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  function desenhar() {
    const q = normal(busca.value.trim());
    lista.replaceChildren();
    let n = 0;
    for (const disc of arvore) {
      const linhas = [];
      for (const t of disc.temas) {
        for (const f of folhasDoTema(t)) {
          const rotulo = f.paiId ? `${t.titulo} › ${f.titulo}` : f.titulo;
          if (q && !normal(`${disc.nome} ${rotulo}`).includes(q)) continue;
          linhas.push(h('label', null,
            h('input', { type: 'checkbox', checked: marcados.has(f.id), onchange: (e) => { e.target.checked ? marcados.add(f.id) : marcados.delete(f.id); } }),
            h('span', null, rotulo)));
        }
      }
      if (linhas.length) { lista.append(h('div', { class: 'grupo' }, disc.nome), ...linhas); n += linhas.length; }
    }
    if (!n) lista.append(h('p', { class: 'suave', style: { padding: '12px' } }, arvore.length ? 'Nenhum tema encontrado.' : 'Nenhum edital cadastrado ainda.'));
  }
  busca.addEventListener('input', desenhar);
  desenhar();
  return abrirDialogo({
    titulo,
    corpo: [busca, lista],
    acoes: [{ rotulo: 'Cancelar', valor: null }, { rotulo: 'Usar selecionados', classe: 'primario', aoClicar: () => [...marcados] }],
  });
}

/**
 * Bloco para registrar a recuperação de cada tema: faixa de recordação ou acertos/total de questões.
 * Escreve em "saida.resultados[temaId]" e, se comEstudado, em "saida.marcarEstudado[temaId]".
 */
export function blocoResultados(temaIds, d, saida, { comEstudado = false, sugestaoQuestoes = 5, aoMudar = null } = {}) {
  saida.resultados = saida.resultados || {};
  saida.marcarEstudado = saida.marcarEstudado || {};
  const caixa = h('div', { class: 'pilha' });
  temaIds.forEach((id, i) => {
    const tema = d.temaPorId.get(id);
    if (!tema) return;
    const r = (saida.resultados[id] = saida.resultados[id] || { faixa: null, acertos: '', total: '' });
    const faixas = h('div', { class: 'opcoes-faixa', role: 'group', 'aria-label': 'Quanto você lembrou' });
    const marcar = comEstudado ? h('input', { type: 'checkbox', id: `estudado-${i}`, checked: Boolean(saida.marcarEstudado[id]), onchange: (e) => { saida.marcarEstudado[id] = e.target.checked; } }) : null;
    const registrou = () => {
      if (marcar && !marcar.dataset.tocado && (r.faixa || Number(r.total) > 0)) { marcar.checked = true; saida.marcarEstudado[id] = true; }
      if (aoMudar) aoMudar();
    };
    if (marcar) marcar.addEventListener('click', () => { marcar.dataset.tocado = '1'; });
    for (const f of FAIXAS) {
      faixas.append(h('button', {
        type: 'button', class: 'opcao-faixa', 'aria-pressed': String(r.faixa === f.id),
        onclick: (e) => {
          r.faixa = r.faixa === f.id ? null : f.id;
          for (const b of faixas.children) b.setAttribute('aria-pressed', 'false');
          if (r.faixa) e.currentTarget.setAttribute('aria-pressed', 'true');
          registrou();
        },
      }, h('strong', null, f.rotulo), h('small', null, f.descricao)));
    }
    const acertos = h('input', { type: 'number', id: `acertos-${i}`, min: 0, inputmode: 'numeric', value: r.acertos, oninput: (e) => { r.acertos = e.target.value; registrou(); } });
    const total = h('input', { type: 'number', id: `total-${i}`, min: 0, inputmode: 'numeric', value: r.total, placeholder: String(sugestaoQuestoes), oninput: (e) => { r.total = e.target.value; registrou(); } });
    caixa.append(h('div', { class: 'pilha-curta' },
      h('h3', null, tema.titulo),
      h('span', { class: 'rotulo' }, 'Quanto você lembrou sem consultar?'),
      faixas,
      h('div', { class: 'campos' },
        campo('Questões: acertos', acertos),
        campo('Questões: total', total, 'Se respondeu questões, vale a contagem.')),
      marcar ? h('label', { class: 'marcar' }, marcar, h('span', null, 'Marcar o tema como estudado')) : null));
  });
  return caixa;
}

/** Valida os resultados digitados; devolve mensagem de erro ou null. */
export function erroNosResultados(resultados) {
  for (const r of Object.values(resultados || {})) {
    const a = r.acertos === '' ? null : Number(r.acertos);
    const t = r.total === '' ? null : Number(r.total);
    if (t == null && a == null) continue;
    if (t == null || !Number.isFinite(t) || t <= 0) return 'Informe o total de questões (maior que zero) ou deixe os dois campos vazios.';
    if (a == null || !Number.isFinite(a) || a < 0 || a > t) return 'Os acertos precisam estar entre zero e o total de questões.';
  }
  return null;
}

export { caminhoDoTema };
