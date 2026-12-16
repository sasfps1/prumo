// @ts-check
/**
 * Relógio lógico híbrido (HLC, Kulkarni et al. 2014).
 * Dá a cada evento um carimbo que (1) segue a hora real quando os relógios batem,
 * (2) nunca anda para trás mesmo se o celular estiver com a hora errada, e
 * (3) desempata entre aparelhos. Comparar dois carimbos = comparar o texto.
 * Formato: "000001734300000000-00000-<aparelho>".
 */

/** @param {number} ms @param {number} c @param {string} aparelho */
const fmt = (ms, c, aparelho) => `${String(ms).padStart(15, '0')}-${String(c).padStart(5, '0')}-${aparelho}`;

/** @param {string} hlc */
export function lerCarimbo(hlc) {
  const [ms, c] = hlc.split('-');
  return { ms: Number(ms), c: Number(c) };
}

/**
 * @param {string} aparelho id curto e único do aparelho
 * @param {() => number} [agora]
 */
export function criarRelogio(aparelho, agora = () => Date.now()) {
  let ultimo = 0;
  let contador = 0;
  return {
    /** Carimbo para um evento novo, criado aqui. */
    marcar() {
      const ms = agora();
      if (ms > ultimo) { ultimo = ms; contador = 0; } else { contador += 1; }
      return fmt(ultimo, contador, aparelho);
    },
    /** Ver um carimbo que veio de outro aparelho (mantém este relógio à frente dele). @param {string} hlc */
    receber(hlc) {
      const r = lerCarimbo(hlc);
      const ms = agora();
      const max = Math.max(ms, ultimo, r.ms);
      if (max === ultimo && max === r.ms) contador = Math.max(contador, r.c) + 1;
      else if (max === ultimo) contador += 1;
      else if (max === r.ms) contador = r.c + 1;
      else contador = 0;
      ultimo = max;
    },
  };
}
