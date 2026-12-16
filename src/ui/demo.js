// @ts-check
/**
 * Três meses e meio de uma casa inventada (out → 15 dez), para os três caminhos de cara.
 * Nada da vida real de ninguém. Sorteio fixo: a mesma semente dá sempre os mesmos números.
 */
import * as A from '../dados/acoes.js';
import { somarDias, partes, diasNoMes } from '../nucleo/datas.js';

/** @param {import('../dados/acoes.js').Contexto} cx @param {string} hoje */
export function semearDemo(cx, hoje) {
  let s = 7;
  const sorte = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const entre = (a, b) => Math.round((a + sorte() * (b - a)) / 10) * 10; // centavos, de 10 em 10

  const ev = [];
  const aluguel = A.fixa(cx, { nome: 'Aluguel', valor: 150000, diaVence: 20 });
  const internet = A.fixa(cx, { nome: 'Internet', valor: 9990, diaVence: 17 });
  const luz = A.fixa(cx, { nome: 'Luz', valor: 18740, diaVence: 22 });
  ev.push(...aluguel, ...internet, ...luz);

  const { a: ano, m: mesHoje, d: diaHoje } = partes(hoje);
  const oleo = { 10: 749, 11: 849, 12: 899 };
  for (const m of [10, 11, 12]) {
    const dd = (n) => `${ano}-${String(m).padStart(2, '0')}-${String(n).padStart(2, '0')}`;
    const ultimo = m === mesHoje ? diaHoje : diasNoMes(ano, m);
    ev.push(...A.lancar(cx, { tipo: 'entrada', valor: 560000, dia: dd(5), categoria: 'Salário' }));
    if (m !== mesHoje) {
      ev.push(...A.lancar(cx, { tipo: 'saida', valor: 150000, dia: dd(20), categoria: 'Aluguel', fixa: aluguel[0].alvo }));
      ev.push(...A.lancar(cx, { tipo: 'saida', valor: 9990, dia: dd(17), categoria: 'Internet', fixa: internet[0].alvo }));
      ev.push(...A.lancar(cx, { tipo: 'saida', valor: entre(17000, 19500), dia: dd(22), categoria: 'Luz', fixa: luz[0].alvo }));
      ev.push(...A.lancar(cx, { tipo: 'entrada', valor: entre(30000, 52000), dia: dd(24), categoria: 'Bico' }));
    }
    for (let d = 1; d <= ultimo; d++) {
      const dia = dd(d);
      if (sorte() < 0.72) ev.push(...A.lancar(cx, { tipo: 'saida', valor: entre(900, 2600), dia, categoria: 'Padaria', nota: 'Pão e leite' }));
      if (d % 7 === 3) ev.push(...A.lancar(cx, { tipo: 'saida', valor: entre(14000, 26000), dia, categoria: 'Mercado', nota: 'Compra da semana' }));
      if (d === 9) ev.push(...A.lancar(cx, { tipo: 'saida', valor: oleo[m], dia, categoria: 'Mercado', nota: 'Óleo de soja' }));
      if (d === 2 || d === 16) ev.push(...A.lancar(cx, { tipo: 'saida', valor: 18000, dia, categoria: 'Gasolina' }));
      if (d % 6 === 1 && sorte() < 0.6) ev.push(...A.lancar(cx, { tipo: 'saida', valor: entre(1800, 3400), dia, categoria: 'Lanche', nota: 'Lanche na rua' }));
      if (d === 14 && m !== 11) ev.push(...A.lancar(cx, { tipo: 'saida', valor: entre(3500, 8900), dia, categoria: 'Farmácia' }));
    }
  }
  const [emp, saida] = A.emprestimo(cx, { direcao: 'emprestei', pessoa: 'Beto', valor: 50000, dia: somarDias(hoje, -3), prometidoPara: somarDias(hoje, 3) });
  ev.push(emp, saida, ...A.devolucao(cx, { id: emp.alvo, direcao: 'emprestei' }, { valor: 10000, dia: hoje }));
  const carla = A.emprestimo(cx, { direcao: 'peguei', pessoa: 'Carla', valor: 30000, dia: `${ano}-12-06`, prometidoPara: `${ano}-12-28` });
  const junior = A.emprestimo(cx, { direcao: 'emprestei', pessoa: 'Júnior', valor: 15000, dia: `${ano}-10-10`, prometidoPara: `${ano}-10-30` });
  ev.push(...carla, ...junior, ...A.devolucao(cx, { id: junior[0].alvo, direcao: 'emprestei' }, { valor: 15000, dia: `${ano}-10-29` }));
  // A gasolina é custo do trabalho (vai e volta do serviço): aparece à parte, continua saindo do que sobrou.
  ev.push(...A.marcarTrabalho(cx, { nome: 'Gasolina', trabalho: true }));
  // Cartão: fecha dia 12, vence dia 19. Fogão em 3x (out), celular em 10x (nov), roupa e presente em dezembro.
  const nubank = A.cartao(cx, { nome: 'Nubank', fechaDia: 12, venceDia: 19 });
  const k = nubank[0].alvo;
  ev.push(...nubank,
    ...A.lancar(cx, { tipo: 'saida', valor: 90000, dia: `${ano}-10-28`, categoria: 'Casa', nota: 'Fogão', cartao: k, parcelas: 3 }),
    ...A.lancar(cx, { tipo: 'saida', valor: 120000, dia: `${ano}-11-20`, categoria: 'Celular', cartao: k, parcelas: 10 }),
    ...A.lancar(cx, { tipo: 'saida', valor: 15000, dia: `${ano}-12-08`, categoria: 'Roupa', cartao: k }),
    ...A.lancar(cx, { tipo: 'saida', valor: 8000, dia: `${ano}-12-14`, categoria: 'Presente', cartao: k }),
    ...A.pagarFatura(cx, { cartao: k, nome: 'Nubank', fatura: `${ano}-11`, valor: 30000, dia: `${ano}-11-19` }));
  // Dinheiro guardado: reserva todo dia 6, e o IPVA com meta.
  const reserva = A.guardar(cx, { sentido: 'guardar', nome: 'Reserva', valor: 30000, dia: `${ano}-10-06` });
  const ipva = A.guardar(cx, { sentido: 'guardar', nome: 'IPVA', meta: 120000, valor: 15000, dia: `${ano}-10-06` });
  ev.push(...reserva, ...ipva);
  for (const m of ['11', '12']) {
    ev.push(...A.guardar(cx, { sentido: 'guardar', caixinha: reserva[0].alvo, valor: 30000, dia: `${ano}-${m}-06` }));
    ev.push(...A.guardar(cx, { sentido: 'guardar', caixinha: ipva[0].alvo, valor: 15000, dia: `${ano}-${m}-06` }));
  }
  // Conferido com o banco no fim de novembro (ponto de partida: já havia R$ 850 antes do app).
  const fimNov = `${ano}-11-30`;
  const app = ev.filter((e) => e.entidade === 'lancamento' && /** @type {string} */ (e.dados.dia) <= fimNov)
    .reduce((t, e) => t + (e.dados.tipo === 'entrada' ? 1 : -1) * /** @type {number} */ (e.dados.valor), 0);
  ev.push(...A.conferir(cx, { dia: fimNov, banco: app + 85000, app, esperado: null }));
  // Duas pessoas na casa (nomes inventados). O salário e a gasolina saem do Rafa; o bico, o mercado e a farmácia, da Bia;
  // contas fixas e o resto ficam como dinheiro da casa. Só muda a leitura "quem pôs e quem tirou", nunca os totais.
  const mRafa = A.membro(cx, { nome: "Rafa" }), mBia = A.membro(cx, { nome: "Bia" });
  /** @type {Record<string, string>} */
  const de = { Salário: mRafa[0].alvo, Gasolina: mRafa[0].alvo, Padaria: mRafa[0].alvo, Bico: mBia[0].alvo, Mercado: mBia[0].alvo, Farmácia: mBia[0].alvo, Roupa: mBia[0].alvo };
  for (const e of ev) if (e.entidade === 'lancamento' && !e.dados.fixa && de[/** @type {string} */ (e.dados.categoria)]) e.dados.quem = de[/** @type {string} */ (e.dados.categoria)];
  ev.unshift(...mRafa, ...mBia);
  return ev;
}
