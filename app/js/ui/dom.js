// Utilitários de interface. Todo texto entra por textContent: nada vindo de dados vira HTML.
const SVG_NS = 'http://www.w3.org/2000/svg';

function aplicar(el, attrs, svg) {
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.setAttribute('class', Array.isArray(v) ? v.filter(Boolean).join(' ') : v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'style' && typeof v === 'object') for (const [p, val] of Object.entries(v)) el.style.setProperty(p, val);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (!svg && k in el && !['list', 'form', 'type'].includes(k) && typeof v !== 'string') el[k] = v;
    else if (!svg && k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
}

function anexar(el, filhos) {
  for (const f of filhos.flat(Infinity)) {
    if (f == null || f === false || f === '') continue;
    el.append(f instanceof Node ? f : document.createTextNode(String(f)));
  }
}

/** Cria um elemento HTML. Filhos que são texto viram nós de texto. */
export function h(tag, attrs, ...filhos) {
  const el = document.createElement(tag);
  aplicar(el, attrs, false);
  anexar(el, filhos);
  return el;
}

/** Cria um elemento SVG. */
export function s(tag, attrs, ...filhos) {
  const el = document.createElementNS(SVG_NS, tag);
  aplicar(el, attrs, true);
  anexar(el, filhos);
  return el;
}

export function limpar(el) {
  el.replaceChildren();
  return el;
}

const ICONES = {
  hoje: 'M4 6h12M4 10h12M4 14h7',
  cronograma: 'M4 5h12v11H4zM4 8.5h12M7.5 3v3M12.5 3v3',
  sessao: 'M10 6v4.5l3 1.8M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14z',
  edital: 'M5 4h4M5 4v12M5 9h5M5 16h5M12 4h3M13 9h2M13 16h2',
  biblioteca: 'M4 4h3.5v12H4zM8.5 4H12v12H8.5zM13 5.2l3-.8 2.4 11-3 .7z',
  questoes: 'M7.6 7.6a2.5 2.5 0 1 1 3.6 2.2c-.8.5-1.2 1-1.2 2M10 14.6v.2M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14z',
  estatisticas: 'M4 16V9M8 16V4M12 16v-5M16 16V7',
  configuracoes: 'M4 6h8M15 6h1M4 14h1M8 14h8M13.5 4.5v3M6.5 12.5v3',
  mais: 'M5 10h.01M10 10h.01M15 10h.01',
};

export function icone(nome, tamanho = 20) {
  return s('svg', { width: tamanho, height: tamanho, viewBox: '0 0 20 20', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
    s('path', { d: ICONES[nome] || '' }));
}

export function torrada(mensagem, tipo = '') {
  const caixa = document.getElementById('torradas');
  const el = h('div', { class: ['torrada', tipo], role: tipo === 'erro' ? 'alert' : 'status' }, mensagem);
  caixa.append(el);
  setTimeout(() => el.remove(), tipo === 'erro' ? 8000 : 3500);
}

let dialogosAbertos = 0;
const aoFecharDialogos = new Set();
export const haDialogoAberto = () => dialogosAbertos > 0;
export function aoFecharDialogo(fn) { aoFecharDialogos.add(fn); }

/**
 * Abre um diálogo modal. corpo: nó ou lista de nós. acoes: [{ rotulo, classe, valor, aoClicar }].
 * aoClicar pode devolver false (ou lançar erro) para manter o diálogo aberto.
 * Resolve com o valor da ação escolhida, ou null se foi fechado.
 */
export function abrirDialogo({ titulo, corpo, acoes = [], largo = false }) {
  return new Promise((resolver) => {
    let resultado = null;
    const erro = h('p', { class: 'aviso critico', hidden: true, role: 'alert' });
    const pe = h('div', { class: 'dlg-pe' });
    const dlg = h('dialog', { 'aria-label': titulo, style: largo ? { width: 'min(860px, calc(100vw - 24px))' } : null },
      h('div', { class: 'dlg' },
        h('div', { class: 'dlg-cab' }, h('h2', null, titulo),
          h('button', { class: 'botao fantasma pequeno', type: 'button', onclick: () => dlg.close(), 'aria-label': 'Fechar' }, 'Fechar')),
        h('div', { class: 'dlg-corpo' }, corpo, erro),
        pe));
    for (const a of acoes) {
      const b = h('button', { class: ['botao', a.classe], type: 'button' }, a.rotulo);
      b.addEventListener('click', async () => {
        erro.hidden = true;
        b.disabled = true;
        try {
          const r = a.aoClicar ? await a.aoClicar() : undefined;
          if (r === false) return;
          resultado = a.valor !== undefined ? a.valor : (r === undefined ? true : r);
          dlg.close();
        } catch (e) {
          erro.textContent = e.message || String(e);
          erro.hidden = false;
        } finally {
          b.disabled = false;
        }
      });
      pe.append(b);
    }
    dlg.addEventListener('close', () => {
      dlg.remove();
      dialogosAbertos -= 1;
      resolver(resultado);
      if (dialogosAbertos === 0) for (const fn of aoFecharDialogos) fn();
    });
    document.body.append(dlg);
    dialogosAbertos += 1;
    dlg.showModal();
  });
}

export function confirmar(titulo, mensagem, { rotulo = 'Confirmar', perigo = false } = {}) {
  return abrirDialogo({
    titulo,
    corpo: h('p', null, mensagem),
    acoes: [
      { rotulo: 'Cancelar', valor: false },
      { rotulo, classe: perigo ? 'perigo' : 'primario', valor: true },
    ],
  }).then(Boolean);
}

/** Campo com rótulo. */
export function campo(rotulo, controle, ajuda = null) {
  return h('label', { class: 'campo' }, h('span', null, rotulo), controle, ajuda ? h('small', null, ajuda) : null);
}

export function seletor(id, opcoes, valor, aoMudar) {
  const el = h('select', { id, onchange: (e) => aoMudar && aoMudar(e.target.value) },
    opcoes.map((o) => h('option', { value: o.valor, selected: String(o.valor) === String(valor) }, o.rotulo)));
  el.value = String(valor ?? '');
  return el;
}

export function segmentado(opcoes, valor, aoMudar, rotulo = '') {
  const grupo = h('div', { class: 'segmentado', role: 'group', 'aria-label': rotulo });
  for (const o of opcoes) {
    grupo.append(h('button', {
      type: 'button', 'aria-pressed': String(o.valor === valor),
      onclick: () => {
        for (const b of grupo.children) b.setAttribute('aria-pressed', 'false');
        grupo.querySelector(`[data-v="${CSS.escape(String(o.valor))}"]`).setAttribute('aria-pressed', 'true');
        aoMudar(o.valor);
      },
      dataset: { v: String(o.valor) },
    }, o.rotulo));
  }
  return grupo;
}

export function vazio(titulo, texto, ...acoes) {
  return h('div', { class: 'vazio' }, h('strong', null, titulo), h('p', null, texto), acoes.length ? h('div', { class: 'fila' }, acoes) : null);
}

export function numeroBR(n, casas = 0) {
  return Number(n).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
}
