// Datas e dias no fuso America/Sao_Paulo. Um "dia" é sempre uma chave 'AAAA-MM-DD' nesse fuso.
export const FUSO = 'America/Sao_Paulo';
export const MS_MIN = 60_000;
export const MS_DIA = 86_400_000;

const fmtPartes = new Intl.DateTimeFormat('en-CA', {
  timeZone: FUSO, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
});

function partes(data) {
  const p = {};
  for (const { type, value } of fmtPartes.formatToParts(data)) p[type] = value;
  return p;
}

export function paraData(v) {
  return v instanceof Date ? v : new Date(v);
}

/** Dia (AAAA-MM-DD) em São Paulo para um instante. */
export function diaSP(instante) {
  const p = partes(paraData(instante));
  return `${p.year}-${p.month}-${p.day}`;
}

/** Hora local HH:MM em São Paulo. */
export function horaSP(instante) {
  const p = partes(paraData(instante));
  return `${p.hour}:${p.minute}`;
}

/** Diferença (ms) entre a hora de parede de São Paulo e o UTC naquele instante. */
function deslocamentoMs(instante) {
  const d = paraData(instante);
  const p = partes(d);
  const comoUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return comoUtc - Math.floor(d.getTime() / 1000) * 1000;
}

/** Instante (Date) de uma hora de parede em São Paulo. */
export function instanteSP(chave, hora = '00:00') {
  const [a, m, d] = chave.split('-').map(Number);
  const [h, mi] = hora.split(':').map(Number);
  const parede = Date.UTC(a, m - 1, d, h, mi);
  let t = parede - deslocamentoMs(parede);
  t = parede - deslocamentoMs(t); // segunda passada: correto mesmo se houver horário de verão
  return new Date(t);
}

export function inicioDoDia(chave) {
  return instanteSP(chave, '00:00');
}

/** Soma dias de calendário a uma chave de dia. */
export function somarDias(chave, n) {
  const [a, m, d] = chave.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Dias de calendário de a até b (b − a). */
export function diffDias(a, b) {
  const t = (c) => { const [y, m, d] = c.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((t(b) - t(a)) / MS_DIA);
}

/** 0 = domingo … 6 = sábado. */
export function diaDaSemana(chave) {
  const [a, m, d] = chave.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d)).getUTCDay();
}

/** Primeiro dia da semana que contém a chave (padrão: segunda-feira). */
export function inicioDaSemana(chave, primeiroDia = 1) {
  const recuo = (diaDaSemana(chave) - primeiroDia + 7) % 7;
  return somarDias(chave, -recuo);
}

export function mesDe(chave) {
  return chave.slice(0, 7);
}

export function somarMeses(mes, n) {
  const [a, m] = mes.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7);
}

export function diasDoMes(mes) {
  const [a, m] = mes.split('-').map(Number);
  const n = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${mes}-${String(i + 1).padStart(2, '0')}`);
}

/** Divide um intervalo [inicio, fim) nos dias de São Paulo que ele cruza. */
export function dividirPorDia(inicio, fim) {
  let t0 = paraData(inicio).getTime();
  const t1 = paraData(fim).getTime();
  const saida = [];
  while (t0 < t1) {
    const dia = diaSP(t0);
    const fimDoDia = inicioDoDia(somarDias(dia, 1)).getTime();
    const ate = Math.min(t1, fimDoDia);
    saida.push({ dia, minutos: (ate - t0) / MS_MIN });
    t0 = ate;
  }
  return saida;
}

/** Minutos por dia (Map dia → minutos) de uma lista de segmentos {inicio, fim}. */
export function minutosPorDia(segmentos) {
  const mapa = new Map();
  for (const s of segmentos || []) {
    if (!s || !s.inicio || !s.fim) continue;
    for (const { dia, minutos } of dividirPorDia(s.inicio, s.fim)) {
      mapa.set(dia, (mapa.get(dia) || 0) + minutos);
    }
  }
  return mapa;
}

export function duracaoMin(segmentos, agora = null) {
  let total = 0;
  for (const s of segmentos || []) {
    const fim = s.fim ? paraData(s.fim).getTime() : (agora ? paraData(agora).getTime() : null);
    if (fim == null) continue;
    total += Math.max(0, fim - paraData(s.inicio).getTime());
  }
  return total / MS_MIN;
}

const DIAS_CURTOS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const DIAS_LONGOS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export function nomeDia(chave, longo = false) {
  return (longo ? DIAS_LONGOS : DIAS_CURTOS)[diaDaSemana(chave)];
}
export function nomeMes(mes) {
  const [a, m] = mes.split('-').map(Number);
  return `${MESES[m - 1]} de ${a}`;
}
/** 'AAAA-MM-DD' → 'DD/MM' ou 'DD/MM/AAAA'. */
export function dataBR(chave, comAno = false) {
  if (!chave) return '';
  const [a, m, d] = chave.split('-');
  return comAno ? `${d}/${m}/${a}` : `${d}/${m}`;
}
/** Minutos → '1h 20min' / '45 min'. */
export function duracaoBR(minutos) {
  const total = Math.round(minutos || 0);
  const h = Math.floor(total / 60), m = total % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h}h` : `${h}h ${String(m).padStart(2, '0')}min`;
}

export function maiuscula(texto) {
  return texto ? texto.charAt(0).toUpperCase() + texto.slice(1) : texto;
}
