// @ts-check
/**
 * Anotar escrevendo como se fala: "padaria 12,50", "recebi 3000", "paguei a luz", "emprestei 50 pro Beto ontem".
 * Não grava nada: devolve o que entendeu, para a tela mostrar ANTES de anotar (a pessoa confere e aperta Enter).
 * Sem internet e sem IA: regras simples, previsíveis e testadas.
 */
import { lerValor } from './dinheiro.js';
import { somarDias, partes, diasNoMes } from './datas.js';

/**
 * @typedef {'lancar'|'pagar'|'emprestei'|'peguei'|'devolveu'|'guardar'|'tirar'} Acao
 * @typedef {{acao:Acao, tipo:'entrada'|'saida', valor:number|null, dia:string, categoria?:string, nota?:string,
 *   fixa?:{id:string, nome:string}, pessoa?:string, emprestimo?:string, caixinha?:{id?:string, nome:string},
 *   cartao?:{id:string, nome:string}, parcelas?:number, quem?:{id:string, nome:string}, falta:string[]}} Leitura
 */

const tira = (/** @type {string} */ s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const ENTRADA = new Set(['entrou', 'recebi', 'ganhei', 'salario', 'bico', 'caiu', 'vendi', 'renda', 'pagamento']);
const VAZIAS = new Set(['gastei', 'paguei', 'comprei', 'no', 'na', 'nos', 'nas', 'de', 'do', 'da', 'dos', 'das', 'em', 'com', 'o', 'a', 'os', 'as',
  'um', 'uma', 'r$', 'reais', 'real', 'hoje', 'ontem', 'anteontem', 'pro', 'pra', 'para', 'ao', 'dia', 'e', 'foi', 'conta', 'mais']);
const SEMANA = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
const GUARDAR = new Set(['guardei', 'guardar', 'separei', 'reservei']);
const TIRAR = new Set(['tirei', 'resgatei', 'saquei']);
const DINHEIRO = /^(r\$)?-?\d[\d.]*(,\d{1,2})?$/i;
const maiuscula = (/** @type {string} */ s) => s.charAt(0).toLocaleUpperCase('pt-BR') + s.slice(1);

/**
 * @param {string} texto
 * @param {string} hoje "AAAA-MM-DD"
 * @param {{fixas?:{id:string,nome:string,valor:number}[], emprestimos?:{id:string,pessoa:string,direcao:string}[], caixinhas?:{id:string,nome:string}[], cartoes?:{id:string,nome:string}[], membros?:{id:string,nome:string}[]}} [contexto]
 * @returns {Leitura}
 */
export function lerFrase(texto, hoje, contexto = {}) {
  const palavras = texto.trim().split(/\s+/).filter(Boolean);
  const chaves = palavras.map(tira);
  /** @type {Set<number>} índices já usados */
  const usadas = new Set();

  // Valor: o primeiro pedaço que parece dinheiro (aceita "R$ 12,50" separado).
  let valor = null;
  for (let i = 0; i < chaves.length; i++) {
    const k = chaves[i] === 'r$' && chaves[i + 1] ? chaves[i + 1] : chaves[i];
    if (DINHEIRO.test(k) && /\d/.test(k)) {
      const v = lerValor(k);
      if (v != null && v > 0) { valor = v; usadas.add(i); if (k !== chaves[i]) usadas.add(i + 1); break; }
    }
  }

  // Dia: hoje, ontem, anteontem, 12/11, 12/11/2026, "dia 3", ou o nome do dia da semana (o último que passou).
  let dia = hoje;
  chaves.forEach((k, i) => {
    if (k === 'ontem') { dia = somarDias(hoje, -1); usadas.add(i); }
    else if (k === 'anteontem') { dia = somarDias(hoje, -2); usadas.add(i); }
    else if (k === 'hoje') usadas.add(i);
    else if (/^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/.test(k)) {
      const [d, m, a0] = k.split('/').map(Number);
      const { a } = partes(hoje);
      const ano = a0 ? (a0 < 100 ? 2000 + a0 : a0) : a;
      if (m >= 1 && m <= 12 && d >= 1 && d <= diasNoMes(ano, m)) { dia = `${ano}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; usadas.add(i); }
    } else if (k === 'dia' && /^\d{1,2}$/.test(chaves[i + 1] ?? '')) {
      const d = Number(chaves[i + 1]); const { a, m } = partes(hoje);
      if (d >= 1 && d <= diasNoMes(a, m)) { dia = `${hoje.slice(0, 8)}${String(d).padStart(2, '0')}`; usadas.add(i); usadas.add(i + 1); }
    } else {
      const s = SEMANA.indexOf(k.replace(/-feira$/, ''));
      if (s >= 0) {
        const hojeSem = new Date(`${hoje}T12:00`).getDay();
        dia = somarDias(hoje, -(((hojeSem - s) + 7) % 7 || 7)); usadas.add(i);
      }
    }
  });

  // Cartão e parcelas: "tv 1200 em 10x no nubank", "mercado 300 no cartão", "geladeira 2400 em 12 vezes".
  let parcelas = 1, querCartao = false;
  /** @type {{id:string, nome:string}|undefined} */
  let cartao;
  chaves.forEach((k, i) => {
    const x = /^(\d{1,2})x$/.exec(k);
    if (x) { parcelas = Number(x[1]); usadas.add(i); }
    else if (/^\d{1,2}$/.test(k) && (chaves[i + 1] === 'vezes' || chaves[i + 1] === 'parcelas') && !usadas.has(i)) { parcelas = Number(k); usadas.add(i); usadas.add(i + 1); }
    else if (k === 'cartao' || k === 'credito') { querCartao = true; usadas.add(i); }
    else { const c = (contexto.cartoes ?? []).find((c) => tira(c.nome) === k); if (c) { cartao = { id: c.id, nome: c.nome }; usadas.add(i); } }
  });
  if (parcelas > 1 || querCartao) querCartao = true;
  if (querCartao && !cartao && (contexto.cartoes ?? []).length === 1) cartao = { id: /** @type {any} */ (contexto.cartoes)[0].id, nome: /** @type {any} */ (contexto.cartoes)[0].nome };
  if (cartao) querCartao = true;

  // Quem pagou (pessoa da casa): "rafa mercado 80", "mercado 80 da carla". Depois de pro/pra é empréstimo, não dona.
  /** @type {{id:string, nome:string}|undefined} */
  let quem;
  chaves.forEach((k, i) => {
    if (quem || usadas.has(i) || ['pro', 'pra', 'para', 'ao', 'com'].includes(chaves[i - 1] ?? '')) return;
    const m = (contexto.membros ?? []).find((x) => tira(x.nome) === k);
    if (m) { quem = { id: m.id, nome: m.nome }; usadas.add(i); }
  });

  // Pessoa: depois de pro/pra/para/ao/com/do/da, ou um nome que já está nos empréstimos.
  const conhecidas = (contexto.emprestimos ?? []).map((e) => e.pessoa);
  const achaPessoa = () => {
    for (let i = 0; i < palavras.length; i++) {
      const c = conhecidas.find((p) => tira(p) === chaves[i]);
      if (c) { usadas.add(i); return c; }
    }
    for (let i = 0; i < chaves.length - 1; i++) {
      if (['pro', 'pra', 'para', 'ao', 'a', 'com', 'do', 'da'].includes(chaves[i]) && !usadas.has(i + 1) && !DINHEIRO.test(chaves[i + 1])) {
        usadas.add(i); usadas.add(i + 1); return maiuscula(palavras[i + 1]);
      }
    }
    return undefined;
  };

  /** @type {Leitura} */
  let r;
  const iGuarda = chaves.findIndex((k) => GUARDAR.has(k) || TIRAR.has(k));
  if (iGuarda >= 0) {
    // "guardei 200 na reserva", "tirei 100 da reserva": a caixinha é o que sobra da frase.
    usadas.add(iGuarda);
    const tirar = TIRAR.has(chaves[iGuarda]);
    const nome = palavras.filter((_, i) => !usadas.has(i) && !VAZIAS.has(chaves[i]) && !DINHEIRO.test(chaves[i])).join(' ');
    const lista = contexto.caixinhas ?? [];
    const achada = nome ? lista.find((c) => tira(c.nome) === tira(nome)) : lista.length === 1 ? lista[0] : undefined;
    const caixinha = achada ? { id: achada.id, nome: achada.nome } : nome && !tirar ? { nome: maiuscula(nome) } : undefined;
    r = { acao: tirar ? 'tirar' : 'guardar', tipo: tirar ? 'entrada' : 'saida', valor, dia, caixinha, falta: caixinha ? [] : ['caixinha'] };
    if (r.valor == null) r.falta.unshift('valor');
    return r;
  }
  if (chaves.includes('emprestei')) {
    usadas.add(chaves.indexOf('emprestei'));
    r = { acao: 'emprestei', tipo: 'saida', valor, dia, pessoa: achaPessoa(), falta: [] };
  } else if (chaves.includes('peguei') || chaves.includes('emprestado')) {
    for (const p of ['peguei', 'emprestado']) if (chaves.includes(p)) usadas.add(chaves.indexOf(p));
    r = { acao: 'peguei', tipo: 'entrada', valor, dia, pessoa: achaPessoa(), falta: [] };
  } else if (chaves.some((k) => k === 'devolveu' || k === 'devolvi' || k === 'pagou')) {
    const i = chaves.findIndex((k) => k === 'devolveu' || k === 'devolvi' || k === 'pagou'); usadas.add(i);
    const pessoa = achaPessoa();
    const emp = (contexto.emprestimos ?? []).find((e) => e.pessoa === pessoa && (chaves[i] === 'devolvi' ? e.direcao === 'peguei' : e.direcao === 'emprestei'));
    r = { acao: 'devolveu', tipo: chaves[i] === 'devolvi' ? 'saida' : 'entrada', valor, dia, pessoa, emprestimo: emp?.id, falta: emp ? [] : ['empréstimo'] };
  } else {
    // Conta fixa pelo nome: "paguei a luz", "aluguel 1500".
    const fixa = (contexto.fixas ?? []).find((f) => chaves.some((k, i) => !usadas.has(i) && k === tira(f.nome)));
    if (fixa) {
      chaves.forEach((k, i) => { if (k === tira(fixa.nome)) usadas.add(i); });
      r = { acao: 'pagar', tipo: 'saida', valor: valor ?? fixa.valor, dia, fixa: { id: fixa.id, nome: fixa.nome }, categoria: fixa.nome, falta: [] };
    } else {
      const entrada = chaves.some((k) => ENTRADA.has(k));
      chaves.forEach((k, i) => { if (ENTRADA.has(k) && k !== 'salario' && k !== 'bico') usadas.add(i); });
      r = { acao: 'lancar', tipo: entrada ? 'entrada' : 'saida', valor, dia, falta: [] };
    }
  }

  // O que sobrou vira o assunto (1ª palavra) e a descrição (todas).
  const resto = palavras.filter((_, i) => !usadas.has(i) && !VAZIAS.has(chaves[i]) && !DINHEIRO.test(chaves[i]));
  if (r.acao === 'lancar' && resto.length) {
    r.categoria = maiuscula(resto[0].toLocaleLowerCase('pt-BR'));
    if (resto.length > 1) r.nota = maiuscula(resto.join(' '));
  } else if (r.acao === 'lancar' && r.tipo === 'entrada') r.categoria = 'Entrada';
  if (querCartao && r.acao === 'lancar' && r.tipo === 'saida') {
    if (cartao) r.cartao = cartao; else r.falta.push('cartão');
    if (parcelas > 1) r.parcelas = parcelas;
  }
  if (quem && (r.acao === 'lancar' || r.acao === 'pagar')) r.quem = quem;
  if (r.valor == null) r.falta.unshift('valor');
  if ((r.acao === 'emprestei' || r.acao === 'peguei') && !r.pessoa) r.falta.push('pessoa');
  return r;
}
