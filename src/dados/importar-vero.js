// @ts-check
/**
 * Trazer do Vero: lê a cópia que o Vero baixa (Ajustes → Seus dados → Baixar uma cópia) e vira eventos do Prumo.
 *
 * O Vero baixa dois arquivos: o .json (tudo: lançamentos, contas fixas, empréstimos) e o .csv (planilha).
 * O .json guarda a carteira de cada registro só por um código; o NOME da carteira só aparece na planilha.
 * Por isso a leitura aceita os dois: com a planilha, o nome de cada carteira já vem sugerido; sem ela, a pessoa escreve.
 *
 * Regras:
 * - Só ACRESCENTA. Cada registro trazido leva `origem: 'vero:<id>'`; trazer a mesma cópia de novo não duplica nada.
 * - O lançamento que o Vero cria junto com um empréstimo não entra: o empréstimo do Prumo já cria o dele.
 * - Lembretes da agenda e a marca "necessário/emoção" ficam de fora (o Prumo ainda não tem); a tela diz quantos.
 * - Conta dividida entra com a parte de quem é a conta (o valor que o Vero guarda como dela).
 */
import * as A from './acoes.js';

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const valorOk = (/** @type {unknown} */ n) => Number.isInteger(n) && /** @type {number} */ (n) > 0 && /** @type {number} */ (n) < 100000000;
const limpo = (/** @type {unknown} */ t) => String(t ?? '').replace(/[;\n\r]/g, ' ').trim();
const SEM = '_';

/**
 * @typedef {{chave:string, lancamentos:number, primeiro:string|null, ultimo:string|null, exemplos:string[], nome:string}} Grupo
 * @typedef {{lancs:any[], contas:any[], emps:any[], origemDe:Set<string>, grupos:Grupo[], agenda:number, ignorados:number}} Copia
 */

/**
 * @param {string} json texto do .json do Vero
 * @param {string} [csv] texto do .csv do Vero (opcional: dá o nome de cada carteira)
 * @returns {Copia|null} null se o arquivo não for uma cópia do Vero
 */
export function lerCopiaVero(json, csv) {
  let d;
  try { d = JSON.parse(json); } catch { return null; }
  if (!d || typeof d !== 'object' || !Array.isArray(d.lancamentos)) return null;
  const lancs = d.lancamentos.filter((/** @type {any} */ l) => l && l.id && DIA.test(l.data) && valorOk(l.centavos) && (l.tipo === 'entrada' || l.tipo === 'saida'));
  const contas = (Array.isArray(d.contas) ? d.contas : []).filter((/** @type {any} */ c) => c && c.id && c.nome && valorOk(c.centavos) && c.dia >= 1 && c.dia <= 31);
  const emps = (Array.isArray(d.emprestimos) ? d.emprestimos : []).filter((/** @type {any} */ e) => e && e.id && e.pessoa && valorOk(e.centavos) && DIA.test(e.data) && (e.direcao === 'emprestei' || e.direcao === 'peguei'));

  // O lançamento que nasceu com o empréstimo (o Vero acha pelo `origem`, ou pela nota + valor + dia).
  const origemDe = new Set();
  for (const l of lancs) {
    if (l.emprestimo) continue;
    const e = emps.find((/** @type {any} */ x) => (l.origem ? x.id === l.origem
      : l.nota === (x.direcao === 'emprestei' ? 'Emprestei a ' : 'Peguei com ') + x.pessoa && l.centavos === x.centavos && l.data === x.data));
    if (e) origemDe.add(l.id);
  }

  // Planilha: data;tipo;valor;categoria;no que foi;de quem → o nome da carteira de cada lançamento.
  /** @type {Map<string, string>} */
  const nomeDaLinha = new Map();
  if (csv) {
    for (const linha of csv.replace(/^﻿/, '').split(/\r?\n/).slice(1)) {
      const [data, tipo, valor, , nota, quem] = linha.split(';');
      if (!data || !quem?.trim()) continue;
      const cent = Math.round(Number(String(valor).replace(/\./g, '').replace(',', '.')) * 100);
      nomeDaLinha.set(`${data}|${tipo}|${cent}|${limpo(nota)}`, quem.trim());
    }
  }

  /** @type {Map<string, Grupo & {votos: Map<string, number>}>} */
  const g = new Map();
  const grupo = (/** @type {string|undefined} */ vaga) => {
    const k = vaga || SEM;
    if (!g.has(k)) g.set(k, { chave: k, lancamentos: 0, primeiro: null, ultimo: null, exemplos: [], nome: '', votos: new Map() });
    return /** @type {Grupo & {votos: Map<string, number>}} */ (g.get(k));
  };
  for (const l of lancs) {
    if (origemDe.has(l.id)) { grupo(l.vaga); continue; }
    const x = grupo(l.vaga);
    x.lancamentos++;
    if (!x.primeiro || l.data < x.primeiro) x.primeiro = l.data;
    if (!x.ultimo || l.data > x.ultimo) x.ultimo = l.data;
    const nota = limpo(l.nota || l.categoria);
    if (nota && x.exemplos.length < 3 && !x.exemplos.includes(nota)) x.exemplos.push(nota);
    const nome = nomeDaLinha.get(`${l.data}|${l.tipo}|${l.centavos}|${limpo(l.nota)}`);
    if (nome) x.votos.set(nome, (x.votos.get(nome) ?? 0) + 1);
  }
  for (const c of [...contas, ...emps]) grupo(c.vaga);
  const grupos = [...g.values()].map(({ votos, ...x }) => ({ ...x, nome: [...votos].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '' }))
    .sort((a, b) => b.lancamentos - a.lancamentos);
  return { lancs, contas, emps, origemDe, grupos, agenda: Array.isArray(d.agenda) ? d.agenda.length : 0, ignorados: d.lancamentos.length - lancs.length };
}

/**
 * Os eventos que põem a cópia no Prumo. Pula o que já foi trazido antes (pela `origem`).
 * @param {import('./eventos.js').Contexto} cx
 * @param {Copia} copia
 * @param {(chave:string) => string|undefined} quemDe a carteira (chave do Vero) → id da pessoa da casa (ou nada = da casa)
 * @param {Map<string, string>} jaTem origem → id do registro que o Prumo já tem
 * @returns {{eventos: import('./eventos.js').Evento[], novos: number}}
 */
export function eventosDaCopia(cx, copia, quemDe, jaTem) {
  /** @type {import('./eventos.js').Evento[]} */
  const eventos = [];
  let novos = 0;
  const marca = (/** @type {import('./eventos.js').Evento} */ e, /** @type {string} */ o) => { e.dados.origem = o; return e; };
  /** @type {Map<string, string>} */
  const idConta = new Map(), idEmp = new Map();

  for (const c of copia.contas) {
    const o = `vero:${c.id}`;
    if (jaTem.has(o)) { idConta.set(c.id, /** @type {string} */ (jaTem.get(o))); continue; }
    const [e] = A.fixa(cx, { nome: String(c.nome).slice(0, 40), valor: c.centavos, diaVence: c.dia, quem: quemDe(c.vaga || SEM) });
    if (c.ativa === false) e.dados.ativa = false;
    eventos.push(marca(e, o)); idConta.set(c.id, e.alvo); novos++;
  }
  for (const x of copia.emps) {
    const o = `vero:${x.id}`;
    if (jaTem.has(o)) { idEmp.set(x.id, /** @type {string} */ (jaTem.get(o))); continue; }
    const [e, mov] = A.emprestimo(cx, { direcao: x.direcao, pessoa: String(x.pessoa).slice(0, 40), valor: x.centavos, dia: x.data,
      ...(DIA.test(x.prometida ?? '') && { prometidoPara: x.prometida }), quem: quemDe(x.vaga || SEM) });
    if (x.estado === 'perdoado') e.dados.estado = 'perdoado';
    eventos.push(marca(e, o), marca(mov, `${o}:movimento`)); idEmp.set(x.id, e.alvo); novos++;
  }
  for (const l of copia.lancs) {
    const o = `vero:${l.id}`;
    if (copia.origemDe.has(l.id) || jaTem.has(o)) continue;
    const quem = quemDe(l.vaga || SEM);
    let e;
    if (l.emprestimo) {
      const id = idEmp.get(l.emprestimo);
      const emp = copia.emps.find((/** @type {any} */ x) => x.id === l.emprestimo);
      if (!id || !emp) continue; // devolução de um empréstimo que não veio na cópia
      [e] = A.devolucao(cx, { id, direcao: emp.direcao, quem }, { valor: l.centavos, dia: l.data });
    } else {
      const conta = l.conta ? copia.contas.find((/** @type {any} */ c) => c.id === l.conta) : null;
      const categoria = limpo(l.categoria || conta?.nome).slice(0, 40) || undefined;
      [e] = A.lancar(cx, { tipo: l.tipo, valor: l.centavos, dia: l.data, categoria, nota: limpo(l.nota).slice(0, 120) || undefined,
        fixa: conta ? idConta.get(conta.id) : undefined, quem });
    }
    eventos.push(marca(e, o)); novos++;
  }
  return { eventos, novos };
}

/**
 * O que o Prumo já trouxe do Vero antes: origem → id.
 * @param {{lancamentos:any[], fixas:any[], emprestimos:any[]}} estado
 */
export function jaTrazidos(estado) {
  /** @type {Map<string, string>} */
  const m = new Map();
  for (const x of [...estado.lancamentos, ...estado.fixas, ...estado.emprestimos]) if (typeof x.origem === 'string' && x.origem.startsWith('vero:')) m.set(x.origem, x.id);
  return m;
}
