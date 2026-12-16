// @ts-check
/**
 * UM NÚMERO, UMA FONTE. Esta é a única função do app que produz totais.
 * Nenhuma tela soma nada por conta própria: todas leem o retorno de calcular().
 * Regras: skill `financas-da-casa` §1 (conservadora de propósito).
 */
import { somar } from './dinheiro.js';
import { mesDe, fimDoMes, diasRestantes, somarDias, vencimentoNoMes, partes, diasNoMes, diferenca, somarMeses } from './datas.js';

/**
 * @typedef {'entrada'|'saida'} Tipo
 * @typedef {'consumo'|'transferencia'|'guardado'|'ajuste'|'fatura'} Natureza
 *   fatura = pagamento da fatura do cartão: o dinheiro sai do banco, mas o gasto já contou no dia da compra (não conta de novo)
 *   transferência = dinheiro que muda de bolso (empréstimo, devolução): sai do livre, nunca do limite do dia
 *   guardado = foi para uma caixinha (saída) ou voltou dela (entrada): não é gasto nem renda, mas sai do livre
 *   ajuste = acerto com o banco (o que não foi anotado): entra no livre, nunca no limite do dia
 * @typedef {{id:string, tipo:Tipo, valor:number, dia:string, natureza?:Natureza, categoria?:string, nota?:string, conta?:string, fixa?:string, emprestimo?:string, caixinha?:string, cartao?:string, parcelas?:number, fatura?:string, parcela?:number, parcelaDe?:string, quem?:string}} Lancamento
 * @typedef {{id:string, nome:string, valor:number, diaVence:number, ativa?:boolean}} Fixa
 * @typedef {{id:string, direcao:'emprestei'|'peguei', pessoa:string, valor:number, dia:string, prometidoPara?:string, estado?:'aberto'|'perdoado'}} Emprestimo
 * @typedef {{id:string, nome:string, fechaDia:number, venceDia:number}} Cartao
 * @typedef {{id:string, nome:string, meta?:number}} Caixinha
 * @typedef {{id:string, nome:string, trabalho?:boolean, _hlc?:string}} Categoria
 * @typedef {{id:string, nome:string}} Membro  pessoa que mora na casa (não confundir com quem pega emprestado)  assunto marcado (ex.: Gasolina = custo do trabalho)  dinheiro separado para um fim (reserva, IPVA)
 * @typedef {{id:string, dia:string, banco:number, app:number, _hlc?:string}} Conferencia  o saldo do banco num momento, e o que o app achava
 * @typedef {{lancamentos:Lancamento[], fixas:Fixa[], emprestimos:Emprestimo[], caixinhas?:Caixinha[], conferencias?:Conferencia[], cartoes?:Cartao[], categorias?:Categoria[], membros?:Membro[]}} Estado
 * @typedef {{folgaPct?:number, arredondar?:number}} Config
 * @typedef {{tipo:'fixa'|'devo'|'receber'|'fatura', id:string, nome:string, valor:number, dia:string, atrasada:boolean, fatura?:string}} Proximo
 */

/** @type {Required<Config>} */
export const PADRAO = { folgaPct: 10, arredondar: 500 };

/**
 * Quanto falta de um empréstimo: valor − devoluções ligadas a ele.
 * Emprestei: devolução é ENTRADA. Peguei: devolução é SAÍDA.
 * A saída inicial do "emprestei" (e a entrada inicial do "peguei") não conta como devolução:
 * é o lançamento do mesmo dia, mesmo valor, com a direção oposta à devolução.
 * @param {Emprestimo} e @param {Lancamento[]} ls
 */
export function faltaDoEmprestimo(e, ls) {
  const tipoDevolucao = e.direcao === 'emprestei' ? 'entrada' : 'saida';
  const devolvido = somar(ls.filter((l) => l.emprestimo === e.id && l.tipo === tipoDevolucao).map((l) => l.valor));
  return Math.max(0, e.valor - devolvido);
}

/** Valor de cada parcela: a primeira leva os centavos que sobram da divisão. @param {number} valor @param {number} n */
export function dividir(valor, n) {
  const base = Math.floor(valor / n);
  return Array.from({ length: n }, (_, i) => base + (i === 0 ? valor - base * n : 0));
}

/**
 * Os lançamentos como o dinheiro é VIVIDO: compra parcelada no cartão vira uma parcela por mês.
 * A 1ª parcela fica no dia da compra (é gasto do dia a dia); as seguintes caem no dia 1 do mês delas,
 * como compromisso já assumido (igual a conta fixa: o mês já começa sabendo). À vista no cartão conta inteira no dia.
 * Idempotente: parcela gerada não se divide de novo.
 * @param {Estado} estado @returns {Lancamento[]}
 */
export function movimentos(estado) {
  /** @type {Lancamento[]} */
  const out = [];
  for (const l of estado.lancamentos) {
    const n = l.parcelas ?? 1;
    if (!l.cartao || l.natureza === 'fatura' || l.parcelaDe || n <= 1) { out.push(l); continue; }
    dividir(l.valor, n).forEach((v, i) => out.push({
      ...l, id: i === 0 ? l.id : `${l.id}#${i + 1}`, valor: v,
      dia: i === 0 ? l.dia : `${somarMeses(l.dia, i).slice(0, 8)}01`, parcela: i + 1, parcelaDe: l.id,
    }));
  }
  return out;
}
const chave = (/** @type {string|undefined} */ s) => (s ?? '').normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
/**
 * Assuntos marcados como custo do trabalho (gasolina do entregador, material do autônomo).
 * Só muda a LEITURA (ganho de verdade, ritmo do trabalho): o dinheiro continua saindo do "sobrou".
 * Se dois aparelhos marcarem o mesmo nome, vale a marca mais recente.
 * @param {Estado} estado @returns {Set<string>}
 */
export function doTrabalho(estado) {
  /** @type {Map<string, Categoria>} */
  const ult = new Map();
  for (const c of estado.categorias ?? []) {
    const k = chave(c.nome); const a = ult.get(k);
    if (!a || (c._hlc ?? '') > (a._hlc ?? '')) ult.set(k, c);
  }
  return new Set([...ult].filter(([, c]) => c.trabalho).map(([k]) => k));
}
/** @param {Lancamento} l */
const consumo = (l) => (l.natureza ?? 'consumo') === 'consumo';

/** Parcela 2 em diante: compromisso de compra antiga, não gasto do dia a dia. @param {Lancamento} l */
const parcelaAntiga = (l) => (l.parcela ?? 1) > 1;
/** Pagamento de fatura e guardar na caixinha ficam fora de entrou/saiu. @param {Lancamento} l */
const foraDoGasto = (l) => l.natureza === 'guardado' || l.natureza === 'fatura';

/**
 * @param {Estado} estado
 * @param {string} hoje "AAAA-MM-DD" local
 * @param {Config} [config]
 */
export function calcular(estado, hoje, config = {}) {
  const { folgaPct, arredondar } = { ...PADRAO, ...config };
  const mes = mesDe(hoje);
  const fim = fimDoMes(hoje);
  const ls = movimentos(estado);
  const doMes = ls.filter((l) => mesDe(l.dia) === mes && l.dia <= hoje);

  const { entrou: entradasMes, saiu: saidasMes, guardou: guardouMes } = resumoEntre(estado, `${mes}-01`, hoje);

  // Contas fixas: paga no mês = existe lançamento ligado a ela no mês (qualquer valor).
  const fixas = estado.fixas.filter((f) => f.ativa !== false);
  // Só conta como paga se o pagamento já aconteceu (dia <= hoje): pagamento agendado para depois ainda é dinheiro reservado.
  const pagasNoMes = new Set(ls.filter((l) => l.fixa && mesDe(l.dia) === mes && l.dia <= hoje).map((l) => l.fixa));
  const fixasAbertas = fixas.filter((f) => !pagasNoMes.has(f.id));
  const fixasPorPagar = somar(fixasAbertas.map((f) => f.valor));

  // Empréstimos em aberto.
  const abertos = estado.emprestimos
    .filter((e) => e.estado !== 'perdoado')
    .map((e) => ({ e, falta: faltaDoEmprestimo(e, ls) }))
    .filter((x) => x.falta > 0);
  // O que EU devo e prometi devolver até o fim do mês (ou sem data) sai do livre.
  const euDevoNoMes = somar(abertos
    .filter((x) => x.e.direcao === 'peguei' && (!x.e.prometidoPara || x.e.prometidoPara <= fim))
    .map((x) => x.falta));
  // O que me devem NUNCA entra no livre: aparece à parte.
  const aReceber = somar(abertos.filter((x) => x.e.direcao === 'emprestei').map((x) => x.falta));

  // Guardar numa caixinha não é gasto, mas o dinheiro deixa de estar livre (e tirar de lá devolve).
  const livre = entradasMes - saidasMes - guardouMes - fixasPorPagar - euDevoNoMes;

  // Limite do dia, congelado no início do dia: devolve ao livre o que saiu HOJE
  // (menos pagamento de fixa, que já estava reservado) e reparte pelos dias que faltam.
  const saidasHoje = ls.filter((l) => l.dia === hoje && l.tipo === 'saida' && !l.fixa && l.natureza !== 'fatura');
  const baseDoDia = livre + somar(saidasHoje.map((l) => l.valor));
  const dias = diasRestantes(hoje);
  const limiteDia = baseDoDia <= 0 ? 0
    : Math.floor((baseDoDia * (100 - folgaPct)) / (100 * dias * arredondar)) * arredondar;
  const gastoHoje = somar(saidasHoje.filter((l) => (l.natureza ?? 'consumo') === 'consumo').map((l) => l.valor));
  const sobraHoje = limiteDia - gastoHoje;

  // Próximos 7 dias + atrasados, atrasados primeiro.
  const ate = somarDias(hoje, 7);
  /** @type {Proximo[]} */
  const proximos = [];
  for (const f of fixasAbertas) {
    const dia = vencimentoNoMes(hoje, f.diaVence);
    if (dia <= ate) proximos.push({ tipo: 'fixa', id: f.id, nome: f.nome, valor: f.valor, dia, atrasada: dia < hoje });
  }
  for (const { e, falta } of abertos) {
    if (!e.prometidoPara || e.prometidoPara > ate) continue;
    proximos.push({
      tipo: e.direcao === 'peguei' ? 'devo' : 'receber', id: e.id, nome: e.pessoa,
      valor: falta, dia: e.prometidoPara, atrasada: e.prometidoPara < hoje,
    });
  }
  for (const c of faturas(estado, hoje)) {
    for (const f of c.faturas) {
      if (f.falta <= 0 || f.vence > ate) continue;
      proximos.push({ tipo: 'fatura', id: c.cartao.id, nome: `Fatura ${c.cartao.nome}`, valor: f.falta, dia: f.vence, atrasada: f.vence < hoje, fatura: f.chave });
    }
  }
  proximos.sort((a, b) => Number(b.atrasada) - Number(a.atrasada) || a.dia.localeCompare(b.dia));

  return {
    hoje, mes, entradasMes, saidasMes, guardouMes, fixasPorPagar, euDevoNoMes, aReceber,
    livre, limiteDia, gastoHoje, sobraHoje, diasRestantes: dias, proximos,
  };
}

/**
 * Resumo de um período (de..ate, inclusive). É a MESMA régua do mês em calcular(): Início e Painel nunca divergem.
 * saiu = fixas + dia a dia + parcelas de compras antigas + mudou de bolso (empréstimos e devoluções) + acerto com o banco.
 * Pagar a fatura do cartão também fica fora (o gasto contou no dia da compra).
 * trabalho = parte do que saiu que é custo do trabalho (já está dentro de saiu); ganhou = o que entrou sem contar empréstimo.
 * Guardar numa caixinha NÃO entra em entrou/saiu (não é gasto nem renda): vai em `guardou`, o líquido do período.
 * @param {Estado} estado @param {string} de @param {string} ate
 */
export function resumoEntre(estado, de, ate) {
  const ls = movimentos(estado).filter((l) => l.dia >= de && l.dia <= ate);
  const guardados = ls.filter((l) => l.natureza === 'guardado');
  const movs = ls.filter((l) => !foraDoGasto(l));
  const entrou = somar(movs.filter((l) => l.tipo === 'entrada').map((l) => l.valor));
  const saidas = movs.filter((l) => l.tipo === 'saida');
  const saiu = somar(saidas.map((l) => l.valor));
  const fixas = somar(saidas.filter((l) => l.fixa).map((l) => l.valor));
  const diaADia = somar(saidas.filter((l) => !l.fixa && !parcelaAntiga(l) && (l.natureza ?? 'consumo') === 'consumo').map((l) => l.valor));
  const acerto = somar(saidas.filter((l) => l.natureza === 'ajuste').map((l) => l.valor));
  const parcelas = somar(saidas.filter(parcelaAntiga).map((l) => l.valor));
  const guardou = somar(guardados.map((l) => (l.tipo === 'saida' ? l.valor : -l.valor)));
  const trab = doTrabalho(estado);
  const trabalho = somar(saidas.filter((l) => consumo(l) && trab.has(chave(l.categoria))).map((l) => l.valor));
  const ganhou = somar(movs.filter((l) => l.tipo === 'entrada' && consumo(l)).map((l) => l.valor));
  return { entrou, saiu, diferenca: entrou - saiu, fixas, diaADia, acerto, parcelas, deBolso: saiu - fixas - diaADia - acerto - parcelas, guardou, trabalho, ganhou };
}

/**
 * Caixinhas com o saldo de cada uma (guardado − tirado), maiores primeiro.
 * @param {Estado} estado
 */
export function caixinhas(estado) {
  const ls = estado.lancamentos.filter((l) => l.natureza === 'guardado');
  return (estado.caixinhas ?? []).map((c) => {
    const mov = ls.filter((l) => l.caixinha === c.id);
    const saldo = somar(mov.map((l) => (l.tipo === 'saida' ? l.valor : -l.valor)));
    return { ...c, saldo, vezes: mov.length, ultimo: mov.map((l) => l.dia).sort().at(-1) };
  }).sort((a, b) => b.saldo - a.saldo || a.nome.localeCompare(b.nome));
}

/**
 * Saldo da conta segundo o app: tudo que entrou − tudo que saiu, desde sempre.
 * Guardar numa caixinha conta como sair da conta (a caixinha é outro lugar).
 * Lançamento com data futura (agendado) ainda não saiu do banco: só conta quando o dia chega.
 * @param {Estado} estado @param {string} hoje
 */
export function saldoDoApp(estado, hoje) {
  // Compra no cartão não sai do banco no dia: sai quando a fatura é paga.
  return somar(estado.lancamentos.filter((l) => l.dia <= hoje && !(l.cartao && l.natureza !== 'fatura')).map((l) => (l.tipo === 'entrada' ? l.valor : -l.valor)));
}

/**
 * Bater com o banco. A primeira conferência é o ponto de partida (o app não sabe o que havia antes).
 * Depois, o esperado = o banco da última conferência + o que mudou no app desde ela (pela hora em que foi anotado,
 * não pela data do gasto: assim um gasto antigo anotado depois não escapa).
 * @param {Estado} estado @param {string} hoje
 * @returns {{ultima: Conferencia|null, esperado: number|null, app: number}}
 */
export function conferencia(estado, hoje) {
  const app = saldoDoApp(estado, hoje);
  const cs = [...(estado.conferencias ?? [])].sort((a, b) => a.dia.localeCompare(b.dia) || String(a._hlc ?? '').localeCompare(String(b._hlc ?? '')));
  const ultima = cs.at(-1) ?? null;
  return { ultima, esperado: ultima ? ultima.banco + (app - ultima.app) : null, app };
}

/**
 * Fim do mês em FAIXA, nunca um número só (decisão de 12/12; ⚠️ nenhum estudo testa previsão para renda irregular).
 *  - pior: nada mais entra e o dia a dia segue no ritmo deste mês;
 *  - provável: o pior + o que costuma entrar do dia seguinte até o fim do mês, pela média dos meses anteriores
 *    em que o app já estava em uso (serve para salário, vale do dia 20 e diária de autônomo, sem perguntar qual).
 * O que te devem nunca entra aqui (regra da casa).
 * @param {Estado} estado @param {string} hoje @param {Config} [config]
 */
export function previsao(estado, hoje, config = {}) {
  const r = calcular(estado, hoje, config);
  const { a, m, d } = partes(hoje);
  const diasDepois = diferenca(hoje, fimDoMes(hoje));
  const { diaADia } = resumoEntre(estado, `${r.mes}-01`, hoje);
  const ritmo = Math.round(diaADia / d);
  const gastoAFrente = ritmo * diasDepois;
  const pior = r.livre - gastoAFrente;

  const inicioDoUso = estado.lancamentos.reduce((min, l) => (l.dia < min ? l.dia : min), '9999-12-31');
  /** @type {{mes:string, entrou:number}[]} */
  const meses = [];
  for (let k = 1; k <= 3; k++) {
    const t = new Date(Date.UTC(a, m - 1 - k, 1));
    const ma = t.getUTCFullYear(), mm = t.getUTCMonth() + 1, ms = `${ma}-${String(mm).padStart(2, '0')}`;
    const n = diasNoMes(ma, mm);
    const de = d + 1 > n ? null : `${ms}-${String(d + 1).padStart(2, '0')}`;
    if (!de || inicioDoUso >= de) continue; // o app ainda não estava em uso: não é "zero", é "não se sabe"
    const entrou = somar(estado.lancamentos
      .filter((l) => l.tipo === 'entrada' && (l.natureza ?? 'consumo') === 'consumo' && l.dia >= de && l.dia <= `${ms}-${n}`)
      .map((l) => l.valor));
    meses.push({ mes: ms, entrou });
  }
  const costume = meses.length ? Math.round(somar(meses.map((x) => x.entrou)) / meses.length) : 0;
  return { pior, provavel: pior + costume, costume, meses, ritmo, gastoAFrente, diasDepois, livre: r.livre };
}

/**
 * Para onde foi: gastos de consumo por assunto (categoria) entre dois dias, maiores primeiro.
 * Também é a régua do vazamento: "vezes" alto com valor pequeno = o que some no pequeno.
 * @param {Estado} estado @param {string} de @param {string} ate
 * @returns {{assunto:string, total:number, vezes:number}[]}
 */
export function assuntos(estado, de, ate) {
  /** @type {Map<string, {assunto:string, total:number, vezes:number}>} */
  const m = new Map();
  for (const l of movimentos(estado)) {
    if (l.tipo !== 'saida' || l.fixa || parcelaAntiga(l) || (l.natureza ?? 'consumo') !== 'consumo' || l.dia < de || l.dia > ate) continue;
    const k = l.categoria ?? 'Sem assunto';
    const x = m.get(k) ?? { assunto: k, total: 0, vezes: 0 };
    x.total = somar([x.total, l.valor]); x.vezes++;
    m.set(k, x);
  }
  return [...m.values()].sort((a, b) => b.total - a.total);
}

/**
 * A mesma coisa ao longo do tempo (busca por nota ou assunto), do mais antigo ao mais novo.
 * @param {Estado} estado @param {string} termo
 */
export function mesmaCoisa(estado, termo) {
  const tira = (/** @type {string|undefined} */ s) => (s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const t = tira(termo);
  return estado.lancamentos.filter((l) => tira(l.nota).includes(t) || tira(l.categoria) === t).sort((a, b) => a.dia.localeCompare(b.dia));
}

/**
 * Gasto do dia a dia acumulado em um mês, dia a dia (sem contas fixas e sem empréstimos).
 * Serve para comparar o ritmo deste mês com o do mês passado no mesmo dia.
 * @param {Estado} estado @param {string} mes "AAAA-MM" @param {number} ateDia
 * @returns {number[]} índice 0 = dia 1
 */
export function acumuladoDoMes(estado, mes, ateDia) {
  const porDia = new Array(ateDia).fill(0);
  for (const l of movimentos(estado)) {
    if (l.tipo !== 'saida' || l.fixa || parcelaAntiga(l) || (l.natureza ?? 'consumo') !== 'consumo' || !l.dia.startsWith(mes)) continue;
    const d = Number(l.dia.slice(8, 10));
    if (d <= ateDia) porDia[d - 1] = somar([porDia[d - 1], l.valor]);
  }
  for (let i = 1; i < porDia.length; i++) porDia[i] = somar([porDia[i], porDia[i - 1]]);
  return porDia;
}

/**
 * Faturas de cada cartão. A compra do dia D entra na fatura que fecha no "dia de fechar" daquele mês
 * (ou do mês seguinte, se D já passou do fechamento); a parcela k cai k−1 faturas depois.
 * Vencimento no mês do fechamento se venceDia > fechaDia; senão, no mês seguinte.
 * A chave da fatura é o mês do vencimento ("AAAA-MM"). Pago = pagamentos ligados a ela.
 * @param {Estado} estado @param {string} hoje
 */
export function faturas(estado, hoje) {
  return (estado.cartoes ?? []).map((c) => {
    /** @type {Map<string, {chave:string, fecha:string, vence:string, total:number, pago:number, falta:number, itens:{id:string, nome:string, valor:number, parcela:number, de:number}[]}>} */
    const m = new Map();
    const pegar = (/** @type {string} */ mesFecha) => {
      const fecha = vencimentoNoMes(`${mesFecha}-01`, c.fechaDia);
      const vence = vencimentoNoMes(c.venceDia > c.fechaDia ? fecha : somarMeses(`${mesFecha}-01`, 1), c.venceDia);
      const chave = vence.slice(0, 7);
      if (!m.has(chave)) m.set(chave, { chave, fecha, vence, total: 0, pago: 0, falta: 0, itens: [] });
      return /** @type {any} */ (m.get(chave));
    };
    for (const l of estado.lancamentos) {
      if (l.cartao !== c.id || l.natureza === 'fatura' || l.tipo !== 'saida') continue;
      const primeira = l.dia <= vencimentoNoMes(l.dia, c.fechaDia) ? mesDe(l.dia) : mesDe(somarMeses(`${mesDe(l.dia)}-01`, 1));
      const n = l.parcelas ?? 1;
      dividir(l.valor, n).forEach((v, i) => {
        const f = pegar(mesDe(somarMeses(`${primeira}-01`, i)));
        f.total = somar([f.total, v]);
        f.itens.push({ id: l.id, nome: l.nota ?? l.categoria ?? 'Compra', valor: v, parcela: i + 1, de: n });
      });
    }
    for (const l of estado.lancamentos) {
      if (l.cartao !== c.id || l.natureza !== 'fatura' || !l.fatura) continue;
      const f = m.get(l.fatura) ?? (() => { const x = { chave: l.fatura, fecha: '', vence: `${l.fatura}-${String(c.venceDia).padStart(2, '0')}`, total: 0, pago: 0, falta: 0, itens: [] }; m.set(l.fatura, x); return x; })();
      f.pago = somar([f.pago, l.valor]);
    }
    const lista = [...m.values()].sort((a, b) => a.chave.localeCompare(b.chave));
    for (const f of lista) f.falta = Math.max(0, f.total - f.pago);
    return { cartao: c, faturas: lista };
  });
}

/**
 * Cobrir a casa: as contas do mês (fixas pagas + por pagar + o que eu devo devolver no mês) contra o dinheiro do mês.
 * falta = quanto ainda precisa entrar para fechar o mês com as contas pagas (= −livre, nunca negativo).
 * "A receber" não conta (regra da casa). Ritmo do trabalho: só para renda que vem em muitos dias
 * (6 ou mais dias com entrada nos últimos 60): ganho de verdade (entrou − custo do trabalho) ÷ dias que entrou dinheiro.
 * Para quem recebe salário uma vez por mês o ritmo não existe (seria "1 dia de trabalho", que não é verdade).
 * @param {Estado} estado @param {string} hoje @param {Config} [config]
 */
export function cobertura(estado, hoje, config) {
  const r = calcular(estado, hoje, config);
  const pagas = resumoEntre(estado, `${mesDe(hoje)}-01`, hoje).fixas;
  const casa = pagas + r.fixasPorPagar + r.euDevoNoMes;
  const falta = Math.max(0, -r.livre);
  const coberto = Math.max(0, casa - falta);
  const de = somarDias(hoje, -59);
  const ls = movimentos(estado).filter((l) => l.dia >= de && l.dia <= hoje && consumo(l) && !foraDoGasto(l));
  const dias = new Set(ls.filter((l) => l.tipo === 'entrada').map((l) => l.dia)).size;
  const trab = doTrabalho(estado);
  const ganho = somar(ls.filter((l) => l.tipo === 'entrada').map((l) => l.valor)) - somar(ls.filter((l) => l.tipo === 'saida' && trab.has(chave(l.categoria))).map((l) => l.valor));
  const porDia = dias >= 6 && ganho > 0 ? Math.floor(ganho / dias) : null;
  // antesDasContas = o que sobra do que entrou depois do resto dos gastos, antes de pagar a casa (livre + casa).
  return { casa, pagas, coberto, falta, antesDasContas: r.livre + casa, porDia, diasComEntrada: dias, diasParaCobrir: porDia && falta ? Math.ceil(falta / porDia) : 0 };
}

/**
 * A carteira escolhida ("Ver os números de"): o mesmo estado, só com o que é daquela pessoa.
 * 'todos' (ou nada) = a casa inteira, sem filtro. 'casa' = o dinheiro sem dono.
 * Lançamentos, contas fixas e empréstimos seguem o `quem`; pessoa que saiu da casa conta como "Da casa".
 * Bater com o banco é da conta inteira, então fica só no Total. Cartões ficam (a compra de cada um conta para ele);
 * a fatura é paga com dinheiro da casa, e a tela mostra fatura só no Total.
 * Como todo o resto do motor lê deste estado, "pode gastar", "sobrou", Painel e previsão passam a ser daquela carteira.
 * @param {Estado} estado @param {string|null|undefined} v
 * @returns {Estado}
 */
export function daVista(estado, v) {
  if (!v || v === 'todos') return estado;
  const ids = new Set((estado.membros ?? []).map((m) => m.id));
  const de = (/** @type {string|null|undefined} */ q) => (q && ids.has(q) ? q : 'casa');
  return {
    ...estado,
    lancamentos: estado.lancamentos.filter((l) => de(l.quem) === v),
    fixas: estado.fixas.filter((f) => de(/** @type {any} */ (f).quem) === v),
    emprestimos: estado.emprestimos.filter((e) => de(/** @type {any} */ (e).quem) === v),
    conferencias: [],
  };
}

/**
 * Quem pôs e quem tirou: o entrou e o saiu do período divididos por pessoa da casa.
 * `quem` = de quem saiu o dinheiro (ou para quem entrou). Sem `quem`, ou com uma pessoa que já saiu da casa,
 * fica em "Da casa" (o dinheiro comum). É a MESMA régua de resumoEntre: a soma das linhas bate com entrou e saiu.
 * @param {Estado} estado @param {string} de @param {string} ate
 */
export function porQuem(estado, de, ate) {
  const ms = estado.membros ?? [];
  const ids = new Set(ms.map((m) => m.id));
  /** @type {{id:string|null, nome:string, entrou:number, saiu:number}[]} */
  const linhas = [...ms.map((m) => ({ id: m.id, nome: m.nome, entrou: 0, saiu: 0 })), { id: null, nome: 'Da casa', entrou: 0, saiu: 0 }];
  for (const l of movimentos(estado)) {
    if (l.dia < de || l.dia > ate || foraDoGasto(l)) continue;
    const x = /** @type {any} */ (linhas.find((y) => y.id === (l.quem && ids.has(l.quem) ? l.quem : null)));
    if (l.tipo === 'entrada') x.entrou = somar([x.entrou, l.valor]); else x.saiu = somar([x.saiu, l.valor]);
  }
  return linhas.filter((x) => x.id !== null || x.entrou || x.saiu);
}
