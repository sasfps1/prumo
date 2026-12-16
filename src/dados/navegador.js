// @ts-check
/**
 * As duas peças que só existem no navegador: o armazém no IndexedDB (o aparelho é a fonte)
 * e o transporte para o Supabase (REST, com as regras de 001_esquema.sql).
 */

/** @typedef {import('./eventos.js').Evento} Evento */
/** @typedef {import('./sincronia.js').Armazem} Armazem */
/** @typedef {import('./sincronia.js').Transporte} Transporte */

/** @param {IDBRequest} r */
const esperar = (r) => new Promise((ok, erro) => { r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error); });

/** Armazém no IndexedDB. @param {string} [nome] @returns {Promise<Armazem>} */
export async function armazemIDB(nome = 'casa-10x') {
  const abrir = indexedDB.open(nome, 1);
  abrir.onupgradeneeded = () => {
    const db = abrir.result;
    const ev = db.createObjectStore('eventos', { keyPath: 'e.id' });
    ev.createIndex('pendente', 'pendente');
    db.createObjectStore('meta');
  };
  /** @type {IDBDatabase} */
  const db = await esperar(abrir);
  /** @param {'readonly'|'readwrite'} modo @param {string} loja */
  const loja = (modo, l) => db.transaction(l, modo).objectStore(l);
  return {
    async todos() { return (await esperar(loja('readonly', 'eventos').getAll())).map((x) => x.e); },
    async adicionar(lista, opc = {}) {
      const t = db.transaction('eventos', 'readwrite'); const s = t.objectStore('eventos');
      let novos = 0;
      for (const e of lista) {
        if (await esperar(s.getKey(e.id))) continue;
        s.put({ e, pendente: opc.enviado ? 0 : 1 }); novos++;
      }
      await new Promise((ok, erro) => { t.oncomplete = ok; t.onerror = () => erro(t.error); });
      return novos;
    },
    async pendentes() {
      return (await esperar(loja('readonly', 'eventos').index('pendente').getAll(1))).map((x) => x.e);
    },
    async marcarEnviados(ids) {
      const t = db.transaction('eventos', 'readwrite'); const s = t.objectStore('eventos');
      for (const id of ids) { const x = await esperar(s.get(id)); if (x) s.put({ ...x, pendente: 0 }); }
      await new Promise((ok, erro) => { t.oncomplete = ok; t.onerror = () => erro(t.error); });
    },
    async lerMeta(k) { return esperar(loja('readonly', 'meta').get(k)); },
    async gravarMeta(k, v) { await esperar(loja('readwrite', 'meta').put(v, k)); },
  };
}

/**
 * Transporte Supabase pelo REST (PostgREST). `token()` devolve o JWT da sessão atual.
 * @param {{url:string, chavePublica:string, token:() => Promise<string>}} p
 * @returns {Transporte}
 */
export function transporteSupabase({ url, chavePublica, token }) {
  const base = `${url.replace(/\/$/, '')}/rest/v1/eventos`;
  const cab = async () => ({ apikey: chavePublica, Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' });
  return {
    async empurrar(lista) {
      const r = await fetch(`${base}?on_conflict=id`, {
        method: 'POST',
        headers: { ...(await cab()), Prefer: 'resolution=ignore-duplicates,return=minimal' },
        body: JSON.stringify(lista.map((e) => ({ id: e.id, casa_id: e.casa, entidade: e.entidade, alvo: e.alvo, dados: e.dados, hlc: e.hlc, autor: e.autor }))),
      });
      if (!r.ok) throw new Error(`empurrar: ${r.status} ${await r.text()}`);
    },
    async puxar(casa, cursor) {
      const q = `?select=seq,id,casa_id,entidade,alvo,dados,hlc,autor&casa_id=eq.${encodeURIComponent(casa)}&seq=gt.${cursor}&order=seq.asc&limit=500`;
      const r = await fetch(base + q, { headers: await cab() });
      if (!r.ok) throw new Error(`puxar: ${r.status} ${await r.text()}`);
      /** @type {any[]} */
      const linhas = await r.json();
      return {
        eventos: linhas.map((l) => ({ id: l.id, casa: l.casa_id, entidade: l.entidade, alvo: l.alvo, dados: l.dados, hlc: l.hlc, autor: l.autor })),
        cursor: linhas.length ? linhas[linhas.length - 1].seq : cursor,
      };
    },
  };
}
