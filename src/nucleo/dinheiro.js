// @ts-check
/**
 * Dinheiro: SEMPRE centavos inteiros. Nenhum valor em reais com vírgula
 * atravessa o app; a conversão só acontece na entrada (teclado) e na saída (tela).
 */

const MILHAR = /^\d{1,3}(\.\d{3})+(,\d{0,2})?$/; // 1.234 · 1.234,5 · 1.234,56
const VIRGULA = /^\d+(,\d{0,2})?$/;              // 12 · 12, · 12,5 · 12,50
const PONTO = /^\d+\.\d{1,2}$/;                  // 12.5 · 12.50 (quem digita com ponto)

/**
 * Lê o que a pessoa digitou e devolve centavos, ou null se não for valor.
 * @param {string|number|null|undefined} entrada
 * @returns {number|null}
 */
export function lerValor(entrada) {
  if (entrada == null) return null;
  if (typeof entrada === 'number') {
    return Number.isFinite(entrada) ? Math.round(entrada * 100) : null;
  }
  let s = String(entrada).trim().replace(/^R\$\s*/i, '').replace(/\s+/g, '');
  let negativo = false;
  if (s.startsWith('-')) { negativo = true; s = s.slice(1); }
  if (!s) return null;

  let inteiro, fracao;
  if (PONTO.test(s)) {
    [inteiro, fracao] = s.split('.');
  } else if (MILHAR.test(s) || VIRGULA.test(s)) {
    const [a, b = ''] = s.split(',');
    inteiro = a.replace(/\./g, '');
    fracao = b;
  } else {
    return null;
  }
  const c = Number(inteiro) * 100 + Number((fracao + '00').slice(0, 2));
  if (!Number.isSafeInteger(c)) return null;
  return negativo ? -c : c;
}

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/**
 * Centavos → "R$ 1.234,56" (com espaço normal, não o invisível do Intl).
 * @param {number} centavos
 */
export function formatar(centavos) {
  return BRL.format(centavos / 100).replace(/ /g, ' ');
}

/**
 * Soma segura de centavos (falha alto se alguém deixar entrar um decimal).
 * @param {number[]} valores
 */
export function somar(valores) {
  let total = 0;
  for (const v of valores) {
    if (!Number.isInteger(v)) throw new TypeError(`valor não inteiro em centavos: ${v}`);
    total += v;
  }
  return total;
}
