// Gráfico de barras em SVG, com um eixo só. Textos usam as cores de texto; a marca leva a cor da série.
import { h, s } from './dom.js';

function teto(valor) {
  if (valor <= 0) return 1;
  const base = 10 ** Math.floor(Math.log10(valor));
  for (const m of [1, 1.5, 2, 3, 4, 5, 6, 8, 10]) if (m * base >= valor) return m * base;
  return 10 * base;
}

/**
 * itens: [{ rotulo, valor, meta (opcional), dica, fraco (opcional) }]
 * formatar: valor → texto do eixo. rotuloA11y descreve o gráfico para leitores de tela.
 */
export function graficoBarras(itens, { altura = 180, formatar = (v) => String(v), rotuloA11y = '', cadaRotulo = null, maximo: maximoDado = null } = {}) {
  const L = 720, ME = 44, MD = 8, MT = 10, MB = 24;
  const largura = L - ME - MD, alt = altura - MT - MB;
  const maiorValor = Math.max(1, ...itens.map((i) => Math.max(i.valor || 0, i.meta || 0)));
  const maximo = maximoDado ? maximoDado(maiorValor) : teto(maiorValor);
  const passo = largura / Math.max(1, itens.length);
  const lb = Math.max(2, Math.min(28, passo - 2)); // 2px de respiro entre barras
  const y = (v) => MT + alt - (v / maximo) * alt;
  const svg = s('svg', { class: 'grafico', viewBox: `0 0 ${L} ${altura}`, role: 'img', 'aria-label': rotuloA11y });
  for (const fr of [0, 0.5, 1]) {
    const yy = y(maximo * fr);
    svg.append(s('line', { class: 'eixo', x1: ME, x2: L - MD, y1: yy, y2: yy, 'stroke-dasharray': fr === 0 ? null : '2 4' }),
      s('text', { x: ME - 6, y: yy + 4, 'text-anchor': 'end' }, formatar(maximo * fr)));
  }
  const cada = cadaRotulo || Math.ceil(itens.length / 8);
  const caixa = h('div', { class: 'caixa-grafico' }, svg);
  const dica = h('div', { class: 'dica', hidden: true });
  caixa.append(dica);
  itens.forEach((item, i) => {
    const x = ME + i * passo + (passo - lb) / 2;
    const hBarra = Math.max(0, (item.valor / maximo) * alt);
    if (hBarra > 0) {
      const r = Math.min(3, lb / 2, hBarra);
      const topo = y(item.valor), base = MT + alt;
      svg.append(s('path', { class: item.fraco ? 'barra-fraca' : 'barra', d: `M${x},${base}V${topo + r}q0,${-r} ${r},${-r}h${lb - 2 * r}q${r},0 ${r},${r}V${base}z` }));
    }
    if (item.meta != null && item.meta > 0) {
      const ym = y(item.meta);
      svg.append(s('line', { class: 'meta', x1: x - 1, x2: x + lb + 1, y1: ym, y2: ym }));
    }
    if (i % cada === 0) svg.append(s('text', { x: x + lb / 2, y: altura - 7, 'text-anchor': 'middle' }, item.rotulo));
    const alvo = s('rect', { class: 'alvo', x: ME + i * passo, y: MT, width: passo, height: alt, tabindex: 0, 'aria-label': item.dica });
    const mostrar = () => {
      dica.textContent = item.dica;
      dica.hidden = false;
      dica.style.left = `${Math.min(92, Math.max(8, ((x + lb / 2) / L) * 100))}%`;
      dica.style.top = `${(Math.min(y(item.valor), y(item.meta || 0)) / altura) * 100}%`;
    };
    alvo.addEventListener('pointerenter', mostrar);
    alvo.addEventListener('focus', mostrar);
    alvo.addEventListener('pointerleave', () => { dica.hidden = true; });
    alvo.addEventListener('blur', () => { dica.hidden = true; });
    svg.append(alvo);
  });
  return caixa;
}
