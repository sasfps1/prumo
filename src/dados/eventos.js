// @ts-check
/**
 * O REGISTRO. Ninguém edita nada: cada gesto vira um evento imutável.
 * O estado do app é a dobra dos eventos, campo a campo, e o carimbo mais novo vence.
 *
 * Propriedades que os testes provam:
 *  - ordem de chegada não importa (dois aparelhos chegam ao mesmo estado);
 *  - repetir um evento é inofensivo (união por id);
 *  - apagar é um campo (`apagado: true`) e desfazer é outro evento;
 *  - o histórico de quem mudou o quê sai do próprio registro.
 */

/** @typedef {'lancamento'|'fixa'|'emprestimo'|'caixinha'|'conferencia'|'cartao'|'categoria'|'membro'} Entidade */
/**
 * @typedef {{id:string, casa:string, entidade:Entidade, alvo:string, dados:Record<string, unknown>, hlc:string, autor:string}} Evento
 */

export const ENTIDADES = /** @type {const} */ (['lancamento', 'fixa', 'emprestimo', 'caixinha', 'conferencia', 'cartao', 'categoria', 'membro']);

/** @param {Evento} a @param {Evento} b */
const ordem = (a, b) => (a.hlc < b.hlc ? -1 : a.hlc > b.hlc ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Cria um evento. `dados` é um remendo: só os campos que mudaram.
 * @param {{relogio:{marcar():string}, casa:string, autor:string, entidade:Entidade, alvo?:string, dados:Record<string, unknown>}} p
 * @returns {Evento}
 */
export function criarEvento({ relogio, casa, autor, entidade, alvo, dados }) {
  if (!ENTIDADES.includes(entidade)) throw new Error(`entidade desconhecida: ${entidade}`);
  return { id: crypto.randomUUID(), casa, entidade, alvo: alvo ?? crypto.randomUUID(), dados, hlc: relogio.marcar(), autor };
}

/**
 * Une listas de eventos sem repetir (por id).
 * @param {...Evento[]} listas
 */
export function unir(...listas) {
  /** @type {Map<string, Evento>} */
  const m = new Map();
  for (const l of listas) for (const e of l) if (!m.has(e.id)) m.set(e.id, e);
  return [...m.values()];
}

/**
 * Dobra os eventos em registros. Campo a campo, o carimbo mais novo vence.
 * @param {Evento[]} eventos
 * @returns {Record<Entidade, Map<string, Record<string, any>>>}
 */
export function dobrar(eventos) {
  /** @type {Record<string, Map<string, Record<string, any>>>} */
  const out = { lancamento: new Map(), fixa: new Map(), emprestimo: new Map(), caixinha: new Map(), conferencia: new Map(), cartao: new Map(), categoria: new Map(), membro: new Map() };
  for (const e of [...eventos].sort(ordem)) {
    const tabela = out[e.entidade];
    if (!tabela) continue; // entidade de uma versão futura: ignora sem quebrar
    const atual = tabela.get(e.alvo) ?? { id: e.alvo };
    tabela.set(e.alvo, { ...atual, ...e.dados, id: e.alvo, _autor: e.autor, _hlc: e.hlc });
  }
  return /** @type {any} */ (out);
}

/**
 * Estado vivo (sem os apagados), pronto para o calcular().
 * @param {Evento[]} eventos
 */
export function estadoDe(eventos) {
  const d = dobrar(eventos);
  /** @param {Map<string, Record<string, any>>} m */
  const vivos = (m) => [...m.values()].filter((r) => !r.apagado);
  return {
    lancamentos: /** @type {any[]} */ (vivos(d.lancamento)),
    fixas: /** @type {any[]} */ (vivos(d.fixa)),
    emprestimos: /** @type {any[]} */ (vivos(d.emprestimo)),
    caixinhas: /** @type {any[]} */ (vivos(d.caixinha)),
    conferencias: /** @type {any[]} */ (vivos(d.conferencia)),
    cartoes: /** @type {any[]} */ (vivos(d.cartao)),
    categorias: /** @type {any[]} */ (vivos(d.categoria)),
    membros: /** @type {any[]} */ (vivos(d.membro)),
  };
}

/**
 * Histórico de um registro: quem mudou o quê, em ordem.
 * @param {Evento[]} eventos @param {string} alvo
 */
export function historico(eventos, alvo) {
  return eventos.filter((e) => e.alvo === alvo).sort(ordem)
    .map((e) => ({ autor: e.autor, hlc: e.hlc, mudou: e.dados }));
}
