// @ts-check
/**
 * SINCRONIA, burra de propósito. O aparelho é a fonte: grava primeiro aqui, sempre.
 * A rede só faz duas coisas: empurrar o que ainda não subiu e puxar o que veio depois do cursor.
 * Como o estado é a dobra de eventos imutáveis (eventos.js), não há conflito para resolver.
 */

/** @typedef {import('./eventos.js').Evento} Evento */
/**
 * @typedef {{
 *   todos(): Promise<Evento[]>,
 *   adicionar(evs: Evento[], opc?: {enviado?: boolean}): Promise<number>,
 *   pendentes(): Promise<Evento[]>,
 *   marcarEnviados(ids: string[]): Promise<void>,
 *   lerMeta(chave: string): Promise<any>,
 *   gravarMeta(chave: string, valor: any): Promise<void>,
 * }} Armazem
 * @typedef {{
 *   empurrar(evs: Evento[]): Promise<void>,
 *   puxar(casa: string, cursor: number): Promise<{eventos: Evento[], cursor: number}>,
 * }} Transporte
 */

/**
 * Uma rodada de sincronia. Pode ser chamada quantas vezes quiser: é idempotente.
 * @param {{armazem: Armazem, transporte: Transporte, casa: string, relogio?: {receber(h:string):void}, lote?: number}} p
 */
export async function sincronizar({ armazem, transporte, casa, relogio, lote = 500 }) {
  // 1. Empurra o que só existe aqui (em lotes; se a rede cair no meio, o resto fica pendente).
  const pendentes = await armazem.pendentes();
  let enviados = 0;
  for (let i = 0; i < pendentes.length; i += lote) {
    const parte = pendentes.slice(i, i + lote);
    await transporte.empurrar(parte);
    await armazem.marcarEnviados(parte.map((e) => e.id));
    enviados += parte.length;
  }
  // 2. Puxa o que chegou depois do último cursor, até acabar.
  let cursor = (await armazem.lerMeta(`cursor:${casa}`)) ?? 0;
  let recebidos = 0;
  for (;;) {
    const r = await transporte.puxar(casa, cursor);
    if (!r.eventos.length) break;
    if (relogio) for (const e of r.eventos) relogio.receber(e.hlc);
    recebidos += await armazem.adicionar(r.eventos, { enviado: true });
    cursor = r.cursor;
    await armazem.gravarMeta(`cursor:${casa}`, cursor);
  }
  return { enviados, recebidos, cursor };
}

/** Armazém em memória (testes e modo de demonstração). @returns {Armazem} */
export function armazemMemoria() {
  /** @type {Map<string, {e: Evento, enviado: boolean}>} */
  const evs = new Map();
  /** @type {Map<string, any>} */
  const meta = new Map();
  return {
    async todos() { return [...evs.values()].map((x) => x.e); },
    async adicionar(lista, opc = {}) {
      let novos = 0;
      for (const e of lista) if (!evs.has(e.id)) { evs.set(e.id, { e, enviado: !!opc.enviado }); novos++; }
      return novos;
    },
    async pendentes() { return [...evs.values()].filter((x) => !x.enviado).map((x) => x.e); },
    async marcarEnviados(ids) { for (const id of ids) { const x = evs.get(id); if (x) x.enviado = true; } },
    async lerMeta(k) { return meta.get(k); },
    async gravarMeta(k, v) { meta.set(k, v); },
  };
}

/**
 * Servidor de mentira com as MESMAS regras do banco real (001_esquema.sql):
 * só acrescenta, ignora id repetido, numera em ordem de chegada (seq), separa por casa.
 */
export function servidorMemoria() {
  /** @type {{seq:number, e:Evento}[]} */
  const linhas = [];
  const ids = new Set();
  let falhar = false;
  return {
    /** Simula a rede caindo. @param {boolean} v */
    cair(v) { falhar = v; },
    get total() { return linhas.length; },
    /** @returns {Transporte} */
    transporte() {
      return {
        async empurrar(lista) {
          if (falhar) throw new Error('sem rede');
          for (const e of lista) if (!ids.has(e.id)) { ids.add(e.id); linhas.push({ seq: linhas.length + 1, e }); }
        },
        async puxar(casa, cursor) {
          if (falhar) throw new Error('sem rede');
          const novas = linhas.filter((l) => l.e.casa === casa && l.seq > cursor).slice(0, 500);
          return { eventos: novas.map((l) => l.e), cursor: novas.length ? novas[novas.length - 1].seq : cursor };
        },
      };
    },
  };
}
