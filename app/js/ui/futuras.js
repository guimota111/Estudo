// Telas das próximas fases: por enquanto só o estado vazio, sem dados inventados.
import { h, vazio } from './dom.js';

export const biblioteca = {
  render() {
    return h('div', { class: 'pilha' }, vazio('Biblioteca chega na Fase 3',
      'Aqui entram seus arquivos (.md, .txt e .pdf) por tema, com busca no texto e leitura. Nada foi enviado ainda.'));
  },
};
