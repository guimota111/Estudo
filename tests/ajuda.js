// Fábricas de dados para os testes. Nada aqui é dado real do usuário.
import { configEfetiva } from '../app/js/core/config.js';
import { temaNovo } from '../app/js/core/edital.js';

export const cfgPadrao = (extra = {}) => configEfetiva({ minutosPorDia: [120, 120, 120, 120, 120, 120, 120], ...extra });

export function disciplinasDeTeste() {
  return [
    { id: 'd-ger1', editalId: 'e', nome: 'Geral Um', grupo: 'gerais', ordem: 0, peso: null, autoavaliacao: null, arquivado: false },
    { id: 'd-ger2', editalId: 'e', nome: 'Geral Dois', grupo: 'gerais', ordem: 1, peso: null, autoavaliacao: null, arquivado: false },
    { id: 'd-esp1', editalId: 'e', nome: 'Específica Um', grupo: 'especificos', ordem: 2, peso: null, autoavaliacao: null, arquivado: false },
  ];
}

export function temasDeTeste(porDisciplina = 10) {
  const temas = [];
  for (const d of disciplinasDeTeste()) {
    for (let i = 0; i < porDisciplina; i++) {
      temas.push(temaNovo({ id: `${d.id}-t${i}`, editalId: 'e', disciplinaId: d.id, titulo: `Tema ${i} de ${d.nome}`, ordem: i }));
    }
  }
  return temas;
}
