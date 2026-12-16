// @ts-check
/**
 * Os gestos da pessoa, traduzidos em eventos. A tela chama estas funções;
 * elas devolvem a lista de eventos a gravar (nunca gravam nada sozinhas).
 */
import { criarEvento } from './eventos.js';

/** @typedef {import('./eventos.js').Evento} Evento */
/** @typedef {{relogio:{marcar():string}, casa:string, autor:string}} Contexto */

/** @param {unknown} v */
function centavosValidos(v) {
  if (!Number.isSafeInteger(v) || /** @type {number} */ (v) <= 0) throw new RangeError(`valor inválido em centavos: ${v}`);
  return /** @type {number} */ (v);
}
/** @param {unknown} d */
function diaValido(d) {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new RangeError(`dia inválido: ${d}`);
  return d;
}

/**
 * Gasto ou entrada comum.
 * @param {Contexto} cx
 * No cartão: `cartao` (id) e, se parcelado, `parcelas` (2 a 48). O valor é sempre o TOTAL da compra.
 * `quem`: id da pessoa da casa de quem saiu (ou para quem entrou) o dinheiro; sem ele, é dinheiro da casa.
 * @param {{tipo:'entrada'|'saida', valor:number, dia:string, categoria?:string, nota?:string, fixa?:string, cartao?:string, parcelas?:number, quem?:string}} l
 * @returns {Evento[]}
 */
export function lancar(cx, l) {
  if (l.parcelas != null && (!Number.isInteger(l.parcelas) || l.parcelas < 1 || l.parcelas > 48)) throw new RangeError(`parcelas inválidas: ${l.parcelas}`);
  if (l.parcelas && l.parcelas > 1 && !l.cartao) throw new RangeError('parcelar pede um cartão');
  return [criarEvento({ ...cx, entidade: 'lancamento', dados: {
    tipo: l.tipo, valor: centavosValidos(l.valor), dia: diaValido(l.dia), natureza: 'consumo',
    ...(l.categoria && { categoria: l.categoria }), ...(l.nota && { nota: l.nota }), ...(l.fixa && { fixa: l.fixa }),
    ...(l.cartao && { cartao: l.cartao }), ...(l.parcelas && l.parcelas > 1 && { parcelas: l.parcelas }), ...(l.quem && { quem: l.quem }),
  } })];
}

/**
 * Cartão de crédito novo (ou mudado): dia em que a fatura fecha e dia em que vence.
 * @param {Contexto} cx @param {{id?:string, nome:string, fechaDia:number, venceDia:number}} c
 */
export function cartao(cx, c) {
  for (const d of [c.fechaDia, c.venceDia]) if (!Number.isInteger(d) || d < 1 || d > 31) throw new RangeError(`dia inválido no cartão: ${d}`);
  if (!c.nome.trim()) throw new RangeError('cartão sem nome');
  return [criarEvento({ ...cx, entidade: 'cartao', alvo: c.id, dados: { nome: c.nome.trim(), fechaDia: c.fechaDia, venceDia: c.venceDia } })];
}

/**
 * Pagar a fatura (toda ou parte). O dinheiro sai do banco; o gasto já tinha contado no dia de cada compra.
 * @param {Contexto} cx @param {{cartao:string, nome:string, fatura:string, valor:number, dia:string}} p
 */
export function pagarFatura(cx, p) {
  if (!/^\d{4}-\d{2}$/.test(p.fatura)) throw new RangeError(`fatura inválida: ${p.fatura}`);
  return [criarEvento({ ...cx, entidade: 'lancamento', dados: {
    tipo: 'saida', valor: centavosValidos(p.valor), dia: diaValido(p.dia), natureza: 'fatura', cartao: p.cartao, fatura: p.fatura, categoria: `Fatura ${p.nome}`,
  } })];
}

/**
 * Emprestei ou peguei: cria o empréstimo E o movimento de dinheiro do mesmo dia.
 * Emprestei = sai na hora; peguei = entra na hora. É transferência: não come o limite do dia.
 * @param {Contexto} cx
 * `quem`: a carteira (pessoa da casa) de onde saiu ou para onde entrou o dinheiro.
 * @param {{direcao:'emprestei'|'peguei', pessoa:string, valor:number, dia:string, prometidoPara?:string, quem?:string|null}} p
 */
export function emprestimo(cx, p) {
  const ev = criarEvento({ ...cx, entidade: 'emprestimo', dados: {
    direcao: p.direcao, pessoa: p.pessoa.trim(), valor: centavosValidos(p.valor), dia: diaValido(p.dia),
    estado: 'aberto', ...(p.prometidoPara && { prometidoPara: diaValido(p.prometidoPara) }), ...(p.quem && { quem: p.quem }),
  } });
  const mov = criarEvento({ ...cx, entidade: 'lancamento', dados: {
    tipo: p.direcao === 'emprestei' ? 'saida' : 'entrada', valor: p.valor, dia: p.dia,
    natureza: 'transferencia', emprestimo: ev.alvo, ...(p.quem && { quem: p.quem }),
  } });
  return [ev, mov];
}

/**
 * Devolução (parcial ou total) de um empréstimo.
 * @param {Contexto} cx
 * @param {{id:string, direcao:'emprestei'|'peguei', quem?:string|null}} emp
 * @param {{valor:number, dia:string}} d
 */
export function devolucao(cx, emp, d) {
  return [criarEvento({ ...cx, entidade: 'lancamento', dados: {
    tipo: emp.direcao === 'emprestei' ? 'entrada' : 'saida', valor: centavosValidos(d.valor), dia: diaValido(d.dia),
    natureza: 'transferencia', emprestimo: emp.id, ...(emp.quem && { quem: emp.quem }),
  } })];
}

/** "Deixa pra lá": fecha sem mexer no saldo. @param {Contexto} cx @param {string} id */
export const perdoar = (cx, id) => [criarEvento({ ...cx, entidade: 'emprestimo', alvo: id, dados: { estado: 'perdoado' } })];

/**
 * Conta fixa nova ou mudada.
 * `quem`: de qual carteira é a conta (sem ele, é conta da casa).
 * @param {Contexto} cx @param {{id?:string, nome:string, valor:number, diaVence:number, quem?:string|null}} f
 */
export function fixa(cx, f) {
  if (!Number.isInteger(f.diaVence) || f.diaVence < 1 || f.diaVence > 31) throw new RangeError(`dia de vencimento inválido: ${f.diaVence}`);
  return [criarEvento({ ...cx, entidade: 'fixa', alvo: f.id, dados: {
    nome: f.nome.trim(), valor: centavosValidos(f.valor), diaVence: f.diaVence, ativa: true, ...(f.quem && { quem: f.quem }),
  } })];
}

/**
 * Mudar campos de um registro (ex.: corrigir valor).
 * @param {Contexto} cx @param {import('./eventos.js').Entidade} entidade @param {string} id @param {Record<string, unknown>} campos
 */
export const mudar = (cx, entidade, id, campos) => [criarEvento({ ...cx, entidade, alvo: id, dados: campos })];

/** Apagar = marcar. @param {Contexto} cx @param {import('./eventos.js').Entidade} entidade @param {string} id */
export const apagar = (cx, entidade, id) => mudar(cx, entidade, id, { apagado: true });

/** Desfazer um apagar = desmarcar (evento novo, carimbo mais novo vence). @param {Contexto} cx @param {import('./eventos.js').Entidade} entidade @param {string} id */
export const restaurar = (cx, entidade, id) => mudar(cx, entidade, id, { apagado: false });

/** @param {unknown} v inteiro em centavos, pode ser zero ou negativo (conta no vermelho) */
function centavosInteiros(v) {
  if (!Number.isSafeInteger(v)) throw new RangeError(`valor inválido em centavos: ${v}`);
  return /** @type {number} */ (v);
}

/**
 * Guardar numa caixinha (ou tirar dela). Se a caixinha não existe, nasce com o nome dado.
 * Não é gasto: é dinheiro que sai do livre e fica separado para um fim.
 * @param {Contexto} cx
 * @param {{sentido:'guardar'|'tirar', caixinha?:string, nome?:string, meta?:number, valor:number, dia:string, quem?:string|null}} g
 */
export function guardar(cx, g) {
  /** @type {Evento[]} */
  const evs = [];
  let id = g.caixinha;
  if (!id) {
    const nome = (g.nome ?? '').trim();
    if (!nome) throw new RangeError('caixinha sem nome');
    const c = criarEvento({ ...cx, entidade: 'caixinha', dados: { nome, ...(g.meta && { meta: centavosValidos(g.meta) }) } });
    evs.push(c); id = c.alvo;
  }
  evs.push(criarEvento({ ...cx, entidade: 'lancamento', dados: {
    tipo: g.sentido === 'guardar' ? 'saida' : 'entrada', valor: centavosValidos(g.valor), dia: diaValido(g.dia),
    natureza: 'guardado', caixinha: id, ...(g.quem && { quem: g.quem }),
  } }));
  return evs;
}

/**
 * Conferir com o banco. `esperado` = o que o app acha que há na conta (null na primeira vez: ponto de partida).
 * Com `acertar`, a diferença vira um lançamento "Acerto com o banco" e a conferência fica zerada.
 * Sem diferença, ou na primeira vez, só registra a conferência.
 * @param {Contexto} cx
 * @param {{dia:string, banco:number, app:number, esperado:number|null, acertar?:boolean}} c
 */
export function conferir(cx, c) {
  const banco = centavosInteiros(c.banco);
  const dif = c.esperado == null ? 0 : banco - c.esperado;
  /** @type {Evento[]} */
  const evs = [];
  let app = c.app;
  if (dif !== 0) {
    if (!c.acertar) throw new RangeError('há diferença: acertar ou procurar antes de registrar');
    evs.push(criarEvento({ ...cx, entidade: 'lancamento', dados: {
      tipo: dif > 0 ? 'entrada' : 'saida', valor: Math.abs(dif), dia: diaValido(c.dia), natureza: 'ajuste', categoria: 'Acerto com o banco',
    } }));
    app += dif;
  }
  evs.push(criarEvento({ ...cx, entidade: 'conferencia', dados: { dia: diaValido(c.dia), banco, app } }));
  return evs;
}

/**
 * Marca (ou desmarca) um assunto como custo do trabalho. Usa o mesmo registro se o assunto já foi marcado antes.
 * @param {Contexto} cx @param {{id?:string, nome:string, trabalho:boolean}} c
 */
export function marcarTrabalho(cx, c) {
  if (!c.nome.trim()) throw new RangeError('assunto sem nome');
  return [criarEvento({ ...cx, entidade: 'categoria', alvo: c.id, dados: { nome: c.nome.trim(), trabalho: !!c.trabalho } })];
}

/**
 * Pessoa que mora na casa (nova ou renomeada). Sair da casa = apagar (os lançamentos dela voltam para "Da casa").
 * @param {Contexto} cx @param {{id?:string, nome:string}} m
 */
export function membro(cx, m) {
  const nome = m.nome.trim();
  if (!nome || nome.length > 30) throw new RangeError('nome da pessoa: de 1 a 30 letras');
  return [criarEvento({ ...cx, entidade: 'membro', alvo: m.id, dados: { nome } })];
}

/** Trocar de quem é um lançamento (null = da casa). @param {Contexto} cx @param {string} id @param {string|null} quem */
export const mudarQuem = (cx, id, quem) => mudar(cx, 'lancamento', id, { quem: quem ?? null });
