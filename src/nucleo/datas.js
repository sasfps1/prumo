// @ts-check
/**
 * Datas: SEMPRE o dia LOCAL como texto "AAAA-MM-DD". Nada de fuso, nada de hora.
 * As contas de dias usam UTC por dentro só para não tropeçar no horário de verão.
 */

/** @param {number} n */
const dois = (n) => String(n).padStart(2, '0');

/** Dia local de hoje (ou da data dada). @param {Date} [d] */
export function diaLocal(d = new Date()) {
  return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
}

/** @param {string} dia @returns {{a:number, m:number, d:number}} */
export function partes(dia) {
  const [a, m, d] = dia.split('-').map(Number);
  return { a, m, d };
}

/** @param {string} dia */
export const mesDe = (dia) => dia.slice(0, 7);

/** @param {number} a @param {number} m mês 1-12 */
export function diasNoMes(a, m) {
  return new Date(Date.UTC(a, m, 0)).getUTCDate();
}

/** Último dia do mês do dia dado. @param {string} dia */
export function fimDoMes(dia) {
  const { a, m } = partes(dia);
  return `${a}-${dois(m)}-${dois(diasNoMes(a, m))}`;
}

/** Quantos dias faltam no mês, contando hoje. @param {string} dia */
export function diasRestantes(dia) {
  const { a, m, d } = partes(dia);
  return diasNoMes(a, m) - d + 1;
}

/** @param {string} dia @param {number} n */
export function somarDias(dia, n) {
  const { a, m, d } = partes(dia);
  const t = new Date(Date.UTC(a, m - 1, d + n));
  return `${t.getUTCFullYear()}-${dois(t.getUTCMonth() + 1)}-${dois(t.getUTCDate())}`;
}

/** Dias de `de` até `ate` (positivo se `ate` vem depois). @param {string} de @param {string} ate */
export function diferenca(de, ate) {
  const p = partes(de), q = partes(ate);
  return Math.round((Date.UTC(q.a, q.m - 1, q.d) - Date.UTC(p.a, p.m - 1, p.d)) / 86400000);
}

/**
 * O dia em que uma conta de "dia N" vence no mês do dia dado.
 * Dia 31 num mês de 30 vence no dia 30 (nunca pula para o mês seguinte).
 * @param {string} dia @param {number} diaVence 1-31
 */
export function vencimentoNoMes(dia, diaVence) {
  const { a, m } = partes(dia);
  return `${a}-${dois(m)}-${dois(Math.min(diaVence, diasNoMes(a, m)))}`;
}

/** O mesmo dia N meses depois (ou antes); dia 31 em mês de 30 vira 30. @param {string} dia @param {number} n */
export function somarMeses(dia, n) {
  const { a, m, d } = partes(dia);
  const t = new Date(Date.UTC(a, m - 1 + n, 1));
  const aa = t.getUTCFullYear(), mm = t.getUTCMonth() + 1;
  return `${aa}-${dois(mm)}-${dois(Math.min(d, diasNoMes(aa, mm)))}`;
}
