// Telas das próximas fases: por enquanto só o estado vazio, sem dados inventados.
import { h, vazio } from './dom.js';

const PROVAS = [
  ['PCDF, Perito Médico-Legista 2014 (Fundação Universa)', null],
  ['PC-MG 2025 (FGV)', 'https://www.pciconcursos.com.br/provas/download/medico-legista-policia-civil-mg-fgv-2025'],
  ['PC-PI 2025 (FGV)', 'https://www.pciconcursos.com.br/provas/download/perito-medico-legista-policia-civil-do-piaui-fgv-2025'],
  ['GO 2024, Anatomia Patológica (Iades)', 'https://www.pciconcursos.com.br/provas/download/medico-legista-de-3-classe-especialista-em-anatomia-patologica-sead-go-iades-2024'],
  ['PC-MA 2018 (Cebraspe)', 'https://www.pciconcursos.com.br/provas/download/medico-legista-policia-civil-ma-cebraspe-2018'],
  ['Polícia Científica-GO 2010 (Fundação Universa)', 'https://www.pciconcursos.com.br/provas/download/medico-legista-policia-cientifica-go-fundacao-universa-2010'],
];

export const biblioteca = {
  render() {
    return h('div', { class: 'pilha' }, vazio('Biblioteca chega na Fase 3',
      'Aqui entram seus arquivos (.md, .txt e .pdf) por tema, com busca no texto e leitura. Nada foi enviado ainda.'));
  },
};

export const questoes = {
  render() {
    return h('div', { class: 'pilha' },
      vazio('Banco de questões chega na Fase 2', 'Questões manuais, importação de provas, treino com confiança e registro de erros. O app não traz nenhuma questão pronta: o banco começa vazio.'),
      h('section', { class: 'cartao pilha-curta' },
        h('h2', null, 'Provas para baixar e importar primeiro'),
        h('p', { class: 'suave pequeno' }, 'O app não baixa nada sozinho. Baixe a prova e o gabarito pelos links; a importação entra na Fase 2.'),
        h('ul', { style: { margin: 0, 'padding-left': '18px' } }, PROVAS.map(([nome, url]) => h('li', null,
          url ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, nome) : `${nome}: sem link; se você conseguir o arquivo, ele entra por envio.`)))));
  },
};
