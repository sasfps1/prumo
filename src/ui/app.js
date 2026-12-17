// @ts-check
/**
 * Prumo — a tela. Só desenha o que o núcleo devolve (calcular, assuntos, mesmaCoisa, acumuladoDoMes):
 * nenhum total "de tela" mora aqui. Todo gesto vira evento, grava no aparelho primeiro e se desfaz.
 */
import { armazemIDB } from '../dados/navegador.js';
import { armazemMemoria } from '../dados/sincronia.js';
import { criarRelogio } from '../dados/relogio.js';
import { estadoDe, historico } from '../dados/eventos.js';
import * as A from '../dados/acoes.js';
import { calcular, assuntos, mesmaCoisa, acumuladoDoMes, faltaDoEmprestimo, resumoEntre, caixinhas, conferencia, previsao, faturas, dividir, cobertura, doTrabalho, porQuem, movimentos, daVista } from '../nucleo/calculo.js';
import { diaLocal, partes, somarDias, diasNoMes, diferenca, mesDe } from '../nucleo/datas.js';
import { formatar as fmt, somar, lerValor } from '../nucleo/dinheiro.js';
import { lerFrase } from '../nucleo/frase.js';
import { semearDemo } from './demo.js';
import { lerCopiaVero, eventosDaCopia, jaTrazidos } from '../dados/importar-vero.js';

const qs = new URLSearchParams(location.search);
const HOJE = qs.get('hoje') ?? diaLocal();
const DEMO = qs.has('demo');
const VERSAO = 'prumo-5';
/* Esconder os valores (o olho): só neste aparelho. Escondido, todo dinheiro da tela vira "R$ ••••". */
let OCULTO = localStorage.getItem('prumo.oculto') === '1';
const formatar = (/** @type {number} */ v) => (OCULTO ? 'R$ ••••' : fmt(v));
/* A folga do limite do dia (financas-da-casa §1): 10% de fábrica; a pessoa escolhe de 0 a 20% em Ajustes. */
const FOLGAS = [0, 5, 10, 15, 20];
const folga = () => { const g = localStorage.getItem('prumo.folga'); return g !== null && FOLGAS.includes(Number(g)) ? Number(g) : 10; };

function aparelho() {
  let id = localStorage.getItem('prumo.aparelho');
  if (!id) { id = crypto.randomUUID().slice(0, 8); localStorage.setItem('prumo.aparelho', id); }
  return id;
}
const relogio = criarRelogio(aparelho());
/* De quem é este aparelho (uma pessoa da casa). Guardado só neste aparelho: cada celular anota, por padrão, como sendo do seu dono. */
const dono = () => est.membros.find((m) => m.id === localStorage.getItem(DONO_CHAVE)) ?? (DEMO ? est.membros[0] : undefined);
/** De quem é um lançamento: id da pessoa da casa, ou 'casa'. @param {{quem?:string|null}} l */
const quemDe = (l) => (l.quem && est.membros.some((m) => m.id === l.quem) ? l.quem : 'casa');
const nomeQuem = (/** @type {string} */ q) => (q === 'casa' ? 'Da casa' : est.membros.find((m) => m.id === q)?.nome ?? 'Da casa');
const cx = { relogio, casa: 'local', autor: 'eu' };
const armazem = DEMO ? armazemMemoria() : await armazemIDB();
if (DEMO) await armazem.adicionar(semearDemo(cx, HOJE));
const DONO_CHAVE = 'prumo.dono';

/* ───────────── palavras e números ───────────── */
const MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const SEM = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const semana = (/** @type {string} */ d) => SEM[new Date(`${d}T12:00`).getDay()];
const mesNome = (/** @type {string} */ d) => MES[partes(d).m - 1];
/** "sex, 18 dez" */
const curto = (/** @type {string} */ d) => `${semana(d).slice(0, 3)}, ${partes(d).d} ${mesNome(d).slice(0, 3)}`;
/** com o ano sempre que não for deste ano */
const comAno = (/** @type {string} */ d) => `${curto(d)}${partes(d).a !== partes(HOJE).a ? ` ${partes(d).a}` : ''}`;
function quando(/** @type {string} */ d) {
  const n = diferenca(HOJE, d);
  if (n === 0) return 'hoje';
  if (n === 1) return 'amanhã';
  if (n === -1) return 'ontem';
  if (n > 1 && n < 7) return `em ${n} dias`;
  if (n < -1) return `há ${-n} dias`;
  return curto(d);
}
const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Dinheiro com centavos esmaecidos. */
function rs(/** @type {number} */ v, sinal = false) {
  if (OCULTO) return '<span class="rs">R$ ••••</span>';
  const t = formatar(Math.abs(v)); const i = t.lastIndexOf(',');
  const s = v < 0 ? '−' : sinal && v > 0 ? '+' : '';
  return `<span class="rs">${s}${t.slice(0, i)}<span class="ct">${t.slice(i)}</span></span>`;
}
const rs0 = (/** @type {number} */ v) => formatar(v).replace(/,\d\d$/, '');
const inicial = (/** @type {string} */ s) => esc((s || '?').trim().charAt(0).toUpperCase());

/* ───────────── estado ───────────── */
/** @type {import('../dados/eventos.js').Evento[]} */
let eventos = [];
/** @type {ReturnType<typeof estadoDe>} */
let est;
/** @type {ReturnType<typeof calcular>} */
let r;
/** A casa inteira, sem filtro de carteira (lista de pessoas, "Quem mora aqui"). */
let estTodo;
/* "Ver os números de": Total, uma pessoa da casa ou "Da casa". Fica guardado neste aparelho. */
const VISTA_CHAVE = 'prumo.vista';
let VISTA = 'todos';
async function carregar() {
  eventos = await armazem.todos(); estTodo = estadoDe(eventos);
  const v = localStorage.getItem(VISTA_CHAVE) ?? 'todos';
  VISTA = estTodo.membros.length && (v === 'casa' || estTodo.membros.some((m) => m.id === v)) ? v : 'todos';
  est = daVista(estTodo, VISTA); r = calcular(est, HOJE, { folgaPct: folga() });
  // Fatura do cartão é paga com dinheiro da casa: numa carteira só, ela não aparece como "por pagar".
  if (VISTA !== 'todos') r.proximos = r.proximos.filter((x) => x.tipo !== 'fatura');
}
/** De quem é o que se anota agora: o nome dito na frase; senão a carteira aberta; senão o dono do aparelho. */
const quemAgora = (/** @type {{id:string}|undefined} */ dito) => dito?.id ?? (VISTA === 'casa' ? undefined : VISTA !== 'todos' ? VISTA : dono()?.id);

/* ───────────── rotas ───────────── */
function rota() {
  const [caminho, busca = ''] = location.hash.replace(/^#\/?/, '').split('?');
  return { nome: caminho || 'inicio', p: new URLSearchParams(busca) };
}
const app = /** @type {HTMLElement} */ (document.getElementById('app'));

async function desenhar() {
  await carregar();
  const { nome, p } = rota();
  const nav = nome === 'dados' ? 'ajustes' : nome;
  for (const a of document.querySelectorAll('.lateral .nav[data-r]')) a.toggleAttribute('aria-current', a.getAttribute('data-r') === nav);
  const telas = { inicio, painel, historico: telaHistorico, contas, pessoas, trazer: telaTrazer, dados: telaAjustes, ajustes: telaAjustes };
  app.innerHTML = (telas[/** @type {keyof typeof telas} */ (nome)] ?? inicio)(p);
  app.dataset.tela = nome;
  seletorVista();
  if (nome === 'inicio' || !telas[/** @type {keyof typeof telas} */ (nome)]) ligarGrafico();
  document.documentElement.dataset.pronto = '1';
}

/** O seletor "Números de" no topo: só aparece quando a casa tem pessoas. */
function seletorVista() {
  const caixa = /** @type {HTMLElement} */ (document.getElementById('vista'));
  const sel = /** @type {HTMLSelectElement} */ (document.getElementById('vista-sel'));
  caixa.hidden = !estTodo.membros.length;
  if (caixa.hidden) return;
  const ops = [['todos', 'Total da casa'], ...estTodo.membros.map((m) => [m.id, m.nome]), ['casa', 'Só o da casa']];
  sel.innerHTML = ops.map(([v, t]) => `<option value="${v}"${v === VISTA ? ' selected' : ''}>${esc(t)}</option>`).join('');
  caixa.classList.toggle('on', VISTA !== 'todos');
}
document.getElementById('vista-sel')?.addEventListener('change', async (ev) => {
  const novo = /** @type {HTMLSelectElement} */ (ev.target).value, antes = VISTA;
  const por = (/** @type {string} */ v) => localStorage.setItem(VISTA_CHAVE, v);
  por(novo);
  await gravar([], novo === 'todos' ? 'Mostrando a casa inteira' : novo === 'casa' ? 'Mostrando só o dinheiro da casa, sem dono' : `Mostrando só os números de ${nomeQuem(novo)}`, () => { por(antes); return []; });
});

/* ═══════════ INÍCIO ═══════════ */
function inicio() {
  const vazio = r.entradasMes === 0 && r.saidasMes === 0 && r.fixasPorPagar === 0;
  const nDias = diasNoMes(partes(HOJE).a, partes(HOJE).m);
  const usado = vazio ? 0 : r.limiteDia ? Math.min(100, Math.round((r.gastoHoje / r.limiteDia) * 100)) : 100;
  // Todas as contas fixas ainda não pagas neste mês (não só as dos próximos 7 dias): é o que soma no 'Falta pagar'.
  const contasAbertas = est.fixas.filter((f) => f.ativa !== false && !est.lancamentos.some((l) => l.fixa === f.id && mesDe(l.dia) === mesDe(HOJE) && l.dia <= HOJE)).length;
  const abertos = (/** @type {string} */ dir) => est.emprestimos.filter((e) => e.direcao === dir && e.estado !== 'perdoado' && faltaDoEmprestimo(e, est.lancamentos) > 0);
  const devo = abertos('peguei');
  const receber = abertos('emprestei');
  const onde = assuntos(est, `${HOJE.slice(0, 8)}01`, HOJE).slice(0, 5);
  const topo = onde[0]?.total || 1;

  return `
  <h1 class="titulo-tela">${mesNome(HOJE)[0].toUpperCase() + mesNome(HOJE).slice(1)} <small>dia ${partes(HOJE).d} de ${nDias} · faltam ${r.diasRestantes} dias para virar o mês${lembrarCopia()}</small></h1>

  <section class="kpis">
    <article class="kpi destaque">
      <p class="k-rot">Pode gastar hoje</p>
      <p class="k-num" data-n="sobra">${r.sobraHoje < 0 ? rs(0) : rs(r.sobraHoje)}</p>
      <div class="medidor" role="img" aria-label="${usado}% do limite de hoje usado"><i style="width:${usado}%"></i></div>
      <p class="k-sub">${vazio ? 'Toque em <b>+ Anotar</b> e ponha o que entrou, ou escreva lá em cima: <b>recebi 3000</b>. O Prumo divide pelos dias que faltam.' : r.sobraHoje < 0 ? `Passou ${formatar(-r.sobraHoje)} do limite de hoje. Amanhã ele se ajusta sozinho.` : `Já foram ${formatar(r.gastoHoje)} dos ${rs0(r.limiteDia)}. O que sobrar passa para os próximos dias`}</p>
    </article>
    <article class="kpi">
      <p class="k-rot">Sobrou no mês</p>
      <p class="k-num" data-n="livre">${rs(r.livre)}</p>
      <p class="k-sub">Entrou ${rs0(r.entradasMes)}, saiu ${rs0(r.saidasMes)}${r.guardouMes > 0 ? `, guardou ${rs0(r.guardouMes)}` : ''}. Contas já descontadas</p>
    </article>
    <article class="kpi">
      <p class="k-rot">Falta pagar</p>
      <p class="k-num" data-n="fixas">${rs(r.fixasPorPagar + r.euDevoNoMes)}</p>
      <p class="k-sub">${contasAbertas} ${contasAbertas === 1 ? 'conta' : 'contas'}${devo.length ? ` e ${devo.length} ${devo.length === 1 ? 'empréstimo' : 'empréstimos'}` : ''} até o fim do mês${(() => {
        const k = cobertura(est, HOJE);
        return k.falta > 0 ? `. <a class="atencao" href="#/contas" data-n="falta-cobrir">Faltam entrar ${rs0(k.falta)}</a> para cobrir${k.diasParaCobrir ? `, uns ${k.diasParaCobrir} ${k.diasParaCobrir === 1 ? 'dia' : 'dias'} de trabalho` : ''}` : '';
      })()}</p>
    </article>
    <article class="kpi">
      <p class="k-rot">Te devem</p>
      <p class="k-num" data-n="receber">${rs(r.aReceber)}</p>
      <p class="k-sub">${receber.length ? `${esc(receber.map((e) => e.pessoa).join(', '))} · fora do que sobrou` : 'Ninguém te deve agora.'}</p>
    </article>
  </section>

  <section class="grade-inicio">
    <article class="cartao grafico-cartao">${grafico()}</article>
    <article class="cartao lado-inicio">
      <header class="c-topo"><h2>Próximos 7 dias</h2><a href="#/contas">${r.proximos.length > 3 ? `Ver os ${r.proximos.length}` : 'Ver contas'}</a></header>
      ${r.proximos.length ? `<ul class="lista">${r.proximos.slice(0, 3).map((x) => `
        <li>
          <span class="ic ${x.tipo === 'receber' ? 'ic-receber' : ''}">${inicial(x.nome)}</span>
          <span class="l-o"><b>${esc(x.nome)}</b><small>${x.atrasada ? `<strong>venceu ${quando(x.dia)}</strong>` : quando(x.dia)} · ${x.tipo === 'fixa' ? 'conta' : x.tipo === 'fatura' ? 'cartão' : x.tipo === 'devo' ? 'você devolve' : 'te devolve'}</small></span>
          <span class="l-v ${x.tipo === 'receber' ? 'entra' : ''}">${rs(x.valor, x.tipo === 'receber')}</span>
          ${x.tipo === 'fixa' ? `<button class="b-mini" data-acao="pagar" data-id="${x.id}">Paguei</button>`
            : x.tipo === 'fatura' ? `<button class="b-mini" data-acao="pagar-fatura" data-id="${x.id}" data-fatura="${x.fatura}">Paguei</button>` : '<span></span>'}
        </li>`).join('')}</ul>` : '<p class="nada">Nada vence nesta semana.</p>'}
      <header class="c-topo divide"><h2>Para onde foi</h2><a href="#/painel">Ver painel</a></header>
      ${onde.length ? '' : '<p class="nada">Nenhum gasto anotado neste mês.</p>'}
      <ul class="barras">${onde.slice(0, 3).map((x) => `
        <li><span>${esc(x.assunto)}</span><i><u style="width:${Math.max(2, Math.round((x.total / topo) * 100))}%"></u></i><b>${rs(x.total)}</b></li>`).join('')}</ul>
    </article>
  </section>
  ${cartaoUltimos()}`;
}

/* Os últimos registros: tocar num deles abre a folha de corrigir. */
function cartaoUltimos() {
  const ult = est.lancamentos.filter((l) => l.dia <= HOJE)
    .sort((a, b) => b.dia.localeCompare(a.dia) || String(/** @type {any} */ (b)._hlc ?? '').localeCompare(String(/** @type {any} */ (a)._hlc ?? ''))).slice(0, 5);
  return `<article class="cartao ultimos">
    <header class="c-topo"><h2>Últimos registros</h2><a href="#/historico">Ver todos</a></header>
    ${ult.length ? `<div class="lista-ult">${ult.map((l) => linhaLanc(l)).join('')}</div><p class="rodape">Toque num registro para corrigir ou apagar.</p>`
      : '<p class="nada">Nada anotado ainda. Toque em <b>+ Anotar</b> para pôr o primeiro.</p>'}
  </article>`;
}

/* Gráfico: gasto do dia a dia acumulado, este mês × mês passado. Uma escala só; legenda + rótulo direto. */
function grafico() {
  const { a, m, d } = partes(HOJE);
  const mesAnt = m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`;
  const nomeAnt = MES[Number(mesAnt.slice(5)) - 1];
  const nAnt = diasNoMes(Number(mesAnt.slice(0, 4)), Number(mesAnt.slice(5)));
  const nEste = diasNoMes(a, m);
  const n = Math.max(nEste, nAnt);
  const atual = acumuladoDoMes(est, mesDe(HOJE), d);
  const passado = acumuladoDoMes(est, mesAnt, nAnt);
  const W = 640, H = 210, E = 52, Dd = 14, T = 16, B = 28;
  const topo = Math.max(...atual, ...passado, 1);
  const passo = [10000, 20000, 50000, 100000, 200000, 500000].find((s) => topo / s <= 4) ?? 1000000;
  const yMax = Math.ceil(topo / passo) * passo;
  const x = (/** @type {number} */ i) => E + (i / (n - 1)) * (W - E - Dd);
  const y = (/** @type {number} */ v) => T + (1 - v / yMax) * (H - T - B);
  const linha = (/** @type {number[]} */ s) => s.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const grades = []; for (let v = 0; v <= yMax; v += passo) grades.push(v);
  const mesmoDia = passado[Math.min(d, nAnt) - 1] ?? 0;
  const diff = atual[d - 1] - mesmoDia;
  /** @type {any} */ (window).__serie = { atual, passado, nomeAtual: MES[m - 1], nomeAnt, W, E, Dd, n };
  return `
    <header class="c-topo"><div><h2>Gasto do dia a dia</h2>
      <p class="c-sub">${!atual[d - 1] && !mesmoDia ? 'Os gastos do dia a dia aparecem aqui, mês contra mês, assim que você anotar.' : `Até hoje, ${formatar(atual[d - 1])}. Em ${nomeAnt}, no mesmo dia, eram ${formatar(mesmoDia)}: <b>${rs0(Math.abs(diff))} ${diff <= 0 ? 'a menos' : 'a mais'}</b>.`}</p></div>
      <ul class="legenda"><li><i class="s1"></i>${MES[m - 1]}</li><li><i class="s2"></i>${nomeAnt}</li></ul>
    </header>
    <div class="grafico" id="grafico">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Gasto acumulado deste mês comparado ao mês passado">
        ${grades.map((v) => `<line class="g-grade" x1="${E}" x2="${W - Dd}" y1="${y(v)}" y2="${y(v)}"/><text class="g-eixo" x="${E - 8}" y="${y(v) + 4}" text-anchor="end">${v ? rs0(v).replace('R$ ', '') : '0'}</text>`).join('')}
        ${[1, 8, 15, 22, n].map((i) => `<text class="g-eixo" x="${x(i - 1)}" y="${H - 8}" text-anchor="middle">${i}</text>`).join('')}
        <path class="g-s2" d="${linha(passado)}"/>
        <path class="g-s1" d="${linha(atual)}"/>
        <circle class="g-ponto" cx="${x(d - 1)}" cy="${y(atual[d - 1])}" r="4.5"/>
        <text class="g-rotulo" x="${x(d - 1) + 9}" y="${y(atual[d - 1]) - 8}">${rs0(atual[d - 1])}</text>
        <text class="g-rotulo g-r2" x="${x(nAnt - 1)}" y="${y(passado[nAnt - 1]) - 8}" text-anchor="end">${rs0(passado[nAnt - 1])}</text>
        <line id="g-mira" class="g-mira" x1="0" x2="0" y1="${T}" y2="${H - B}" visibility="hidden"/>
        <rect id="g-alvo" x="${E}" y="0" width="${W - E - Dd}" height="${H}" fill="transparent"/>
      </svg>
      <div id="g-dica" class="g-dica" hidden></div>
    </div>`;
}
function ligarGrafico() {
  const alvo = document.getElementById('g-alvo'); const svg = /** @type {SVGGraphicsElement|null} */ (alvo)?.ownerSVGElement;
  const mira = document.getElementById('g-mira'); const dica = document.getElementById('g-dica');
  const s = /** @type {any} */ (window).__serie;
  if (!alvo || !svg || !mira || !dica || !s) return;
  alvo.addEventListener('pointermove', (ev) => {
    const caixa = svg.getBoundingClientRect(); const k = caixa.width / s.W;
    const xv = (ev.clientX - caixa.left) / k;
    const i = Math.max(0, Math.min(s.n - 1, Math.round(((xv - s.E) / (s.W - s.E - s.Dd)) * (s.n - 1))));
    const xx = s.E + (i / (s.n - 1)) * (s.W - s.E - s.Dd);
    mira.setAttribute('x1', String(xx)); mira.setAttribute('x2', String(xx)); mira.setAttribute('visibility', 'visible');
    dica.hidden = false;
    dica.style.left = `${Math.min(caixa.width - 180, xx * k + 12)}px`;
    dica.innerHTML = `<b>Dia ${i + 1}</b>
      <span><i class="s1"></i>${s.nomeAtual}<em>${s.atual[i] != null ? formatar(s.atual[i]) : '—'}</em></span>
      <span><i class="s2"></i>${s.nomeAnt}<em>${s.passado[i] != null ? formatar(s.passado[i]) : '—'}</em></span>`;
  });
  alvo.addEventListener('pointerleave', () => { mira.setAttribute('visibility', 'hidden'); dica.hidden = true; });
}


/* ═══════════ PAINEL ═══════════
   Para onde foi o dinheiro num período, sempre contra o período anterior ATÉ O MESMO PONTO
   (a comparação justa: dezembro até o dia 15 contra novembro até o dia 15). Tudo vem do núcleo. */
/** @param {string} per @param {string} d */
function periodo(per, d) {
  const { a, m } = partes(d);
  const doisD = (/** @type {number} */ n) => String(n).padStart(2, '0');
  if (per === 'semana') {
    const dow = (new Date(`${d}T12:00`).getDay() + 6) % 7;
    const de = somarDias(d, -dow), fim = somarDias(de, 6);
    const ate = fim < HOJE ? fim : HOJE;
    return { de, ate, fim, antDe: somarDias(de, -7), antAte: somarDias(ate, -7), nome: `semana de ${partes(de).d} ${mesNome(de).slice(0, 3)}`, antNome: 'a semana anterior', volta: somarDias(d, -7), vai: somarDias(d, 7) };
  }
  if (per === 'ano') {
    const de = `${a}-01-01`, fim = `${a}-12-31`; const ate = fim < HOJE ? fim : HOJE;
    return { de, ate, fim, antDe: `${a - 1}-01-01`, antAte: `${a - 1}${ate.slice(4)}`, nome: String(a), antNome: String(a - 1), volta: `${a - 1}-06-15`, vai: `${a + 1}-06-15` };
  }
  const de = `${a}-${doisD(m)}-01`, fim = `${a}-${doisD(m)}-${doisD(diasNoMes(a, m))}`; const ate = fim < HOJE ? fim : HOJE;
  const pa = m === 1 ? a - 1 : a, pm = m === 1 ? 12 : m - 1;
  const antAte = `${pa}-${doisD(pm)}-${doisD(Math.min(partes(ate).d, diasNoMes(pa, pm)))}`;
  const na = m === 12 ? a + 1 : a, nm = m === 12 ? 1 : m + 1;
  return { de, ate, fim, antDe: `${pa}-${doisD(pm)}-01`, antAte, nome: MES[m - 1], antNome: MES[pm - 1], volta: `${pa}-${doisD(pm)}-15`, vai: `${na}-${doisD(nm)}-15` };
}
/** Diferença contra o anterior, em palavras e sem tom de culpa. @param {number} agora @param {number} antes @param {string} nomeAnt @param {boolean} gasto */
function contra(agora, antes, nomeAnt, gasto) {
  const dif = agora - antes;
  if (!antes && !agora) return `<span class="cmp">igual a ${esc(nomeAnt)}</span>`;
  if (!antes) return `<span class="cmp">sem registros em ${esc(nomeAnt)} para comparar</span>`;
  if (Math.abs(dif) < 100) return `<span class="cmp">o mesmo que ${esc(nomeAnt)}</span>`;
  const mais = dif > 0;
  return `<span class="cmp ${gasto && mais ? 'atencao' : ''}">${rs0(Math.abs(dif))} ${mais ? 'a mais' : 'a menos'} que ${esc(nomeAnt)}</span>`;
}
/** @param {URLSearchParams} p */
/* Fim do mês em faixa (skill financas-da-casa §1): nunca um número só. */
function cartaoFimDoMes() {
  const v = previsao(est, HOJE);
  const fim = diasNoMes(partes(HOJE).a, partes(HOJE).m);
  // Em reais inteiros, arredondados ANTES de somar: assim pior + costume = provável na tela também (e "−R$ 0" não existe).
  const reais = (/** @type {number} */ x) => Math.round(x / 100) * 100;
  const pior = reais(v.pior), costume = reais(v.costume), provavel = pior + costume;
  const num = (/** @type {number} */ x) => `<span class="${x < 0 ? 'atencao' : ''}">${x < 0 ? '−' : ''}${rs0(Math.abs(x))}</span>`;
  const faixa = v.meses.length && v.costume > 0;
  const nomes = v.meses.map((x) => MES[Number(x.mes.slice(5)) - 1].slice(0, 3)).reverse().join(' e ');
  return `<article class="kpi"><p class="k-rot">Fim do mês · previsão</p>
    <p class="k-num k-faixa" data-n="p-fim">${faixa ? `${num(pior)} <small>a</small> ${num(provavel)}` : num(pior)}</p>
    <p class="k-sub" title="Média de ${nomes || 'nenhum mês'} entre o dia ${partes(HOJE).d + 1} e o dia ${fim}">${(faixa
      ? `Se nada mais entrar · se entrarem os ${rs0(costume)} de costume. Ritmo de ${rs0(v.ritmo)} por dia.`
      : `Se nada mais entrar (ainda não há meses anteriores para prever). Ritmo de ${rs0(v.ritmo)} por dia.`).replaceAll('R$ ', 'R$\u00a0')}</p></article>`;
}

function painel(p) {
  const per = ['semana', 'mes', 'ano'].includes(p.get('p') ?? '') ? /** @type {string} */ (p.get('p')) : 'mes';
  const d = p.get('d') ?? HOJE;
  const P = periodo(per, d);
  const futuro = P.de > HOJE;
  const ag = resumoEntre(est, P.de, P.ate), an = resumoEntre(est, P.antDe, P.antAte);
  const cats = assuntos(est, P.de, P.ate);
  const trabSet = doTrabalho(est);
  const catsAnt = new Map(assuntos(est, P.antDe, P.antAte).map((x) => [x.assunto, x.total]));
  const topo = cats[0]?.total || 1;
  const link = (/** @type {Record<string,string>} */ o) => `#/painel?${new URLSearchParams({ p: per, d, ...o })}`;
  const vista = est.membros.length && VISTA === 'todos' && p.get('v') === 'pessoas' ? 'pessoas' : 'meses';
  const trocaVista = est.membros.length && VISTA === 'todos' ? `<a class="troca-vista" href="${link({ v: 'pessoas' })}">Ver por pessoa ›</a>` : '';
  const chip = (/** @type {string} */ v, /** @type {string} */ t) => `<a class="chip ${per === v ? 'on' : ''}" href="#/painel?${new URLSearchParams({ p: v, d })}">${t}</a>`;
  const parcial = P.ate < P.fim ? ` · até ${partes(P.ate).d} ${mesNome(P.ate).slice(0, 3)}` : '';
  const fimDoMesAgora = per === 'mes' && P.de.slice(0, 7) === HOJE.slice(0, 7);

  // Entrou e saiu, mês a mês: os 6 meses que terminam no período (o ano inteiro, na visão Ano).
  const { a: ra, m: rm } = partes(P.ate);
  const nMeses = per === 'ano' ? 12 : 6;
  const meses = [];
  for (let i = nMeses - 1; i >= 0; i--) {
    let mm = (per === 'ano' ? 12 : rm) - i, aa = ra; while (mm < 1) { mm += 12; aa--; }
    const de = `${aa}-${String(mm).padStart(2, '0')}-01`; const fim = `${de.slice(0, 8)}${String(diasNoMes(aa, mm)).padStart(2, '0')}`;
    const x = de > HOJE ? null : resumoEntre(est, de, fim < HOJE ? fim : HOJE);
    meses.push({ nome: MES[mm - 1].slice(0, 3), de, x });
  }
  // Meses antes do primeiro registro não são "zero": são antes de começar. Ficam de fora (mínimo 3 barras).
  while (meses.length > 3 && (!meses[0].x || (meses[0].x.entrou === 0 && meses[0].x.saiu === 0))) meses.shift();
  const W = 520, H = est.membros.length ? 216 : 236, E = 44, T = 14, B = 26;
  const maxV = Math.max(1, ...meses.flatMap((m) => (m.x ? [m.x.entrou, m.x.saiu] : [0])));
  const passo = [10000, 20000, 50000, 100000, 200000, 500000, 1000000].find((s) => maxV / s <= 4) ?? 2000000;
  const yMax = Math.ceil(maxV / passo) * passo;
  const y = (/** @type {number} */ v) => T + (1 - v / yMax) * (H - T - B);
  const larg = (W - E - 6) / meses.length, bw = Math.min(20, larg * 0.32);
  const grades = []; for (let v = 0; v <= yMax; v += passo) grades.push(v);
  const barra = (/** @type {number} */ x0, /** @type {number} */ v, /** @type {string} */ c, /** @type {string} */ t) =>
    v > 0 ? `<path class="${c}" d="M${x0},${y(0)}V${y(v) + 4}q0,-4 4,-4h${bw - 8}q4,0 4,4V${y(0)}z"><title>${t}</title></path>` : '';

  return `
  <div class="painel-topo">
    <h1 class="titulo-tela">Painel <small>para onde foi o dinheiro</small></h1>
    <div class="periodo">
      <div class="chips">${chip('semana', 'Semana')}${chip('mes', 'Mês')}${chip('ano', 'Ano')}</div>
      <div class="navega"><a class="seta" href="#/painel?${new URLSearchParams({ p: per, d: P.volta })}" aria-label="Período anterior">‹</a>
        <b>${esc(P.nome)}</b>
        ${P.vai.slice(0, 7) <= HOJE.slice(0, 7) || per === 'semana' && P.vai <= HOJE ? `<a class="seta" href="#/painel?${new URLSearchParams({ p: per, d: P.vai })}" aria-label="Próximo período">›</a>` : '<span class="seta off">›</span>'}</div>
    </div>
  </div>
  ${futuro ? '<p class="nada cartao">Esse período ainda não chegou.</p>' : `
  <section class="kpis ${fimDoMesAgora ? 'quatro' : 'tres'}">
    <article class="kpi"><p class="k-rot">Entrou${parcial}</p><p class="k-num" data-n="p-entrou">${rs(ag.entrou)}</p><p class="k-sub">${contra(ag.entrou, an.entrou, P.antNome, false)}${ag.trabalho ? `<br>Ganho de verdade <b data-n="ganho" class="sem-quebra">${rs0(ag.ganhou - ag.trabalho)}</b>, sem ${ag.ganhou !== ag.entrou ? 'empréstimo nem ' : 'o '}custo do trabalho` : ''}</p></article>
    <article class="kpi"><p class="k-rot">Saiu${parcial}</p><p class="k-num" data-n="p-saiu">${rs(ag.saiu)}</p>
      <p class="k-sub">${rs0(ag.diaADia)} do dia a dia · ${ag.fixas ? `${rs0(ag.fixas)} de contas` : 'nenhuma conta paga'}${ag.parcelas ? ` · ${rs0(ag.parcelas)} de parcelas` : ''}${ag.deBolso ? ` · ${rs0(ag.deBolso)} de empréstimos` : ''}${ag.acerto ? ` · ${rs0(ag.acerto)} de acerto com o banco` : ''}</p></article>
    <article class="kpi"><p class="k-rot">Diferença</p><p class="k-num" data-n="p-dif">${rs(ag.diferenca)}</p><p class="k-sub">Entrou menos saiu.${ag.guardou > 0 ? ` Daí, ${rs0(ag.guardou)} foram guardados.` : ' O que ainda vai vencer não entra aqui.'}</p></article>
    ${fimDoMesAgora ? cartaoFimDoMes() : ''}
  </section>
  <section class="grade-painel">
    <article class="cartao">
      <header class="c-topo"><div><h2>Para onde foi</h2><p class="c-sub">Gasto do dia a dia: ${formatar(ag.diaADia)}. ${contra(ag.diaADia, an.diaADia, P.antNome, true)}.</p></div></header>
      ${cats.length ? `<ul class="assuntos">${cats.slice(0, 5).map((x) => {
        const antes = catsAnt.get(x.assunto) ?? 0;
        const pct = antes ? Math.round(((x.total - antes) / antes) * 100) : null;
        const pequeno = x.vezes >= 6 && x.total / x.vezes <= 2500;
        return `<li><a href="#/historico?${new URLSearchParams({ cat: x.assunto, de: P.de, ate: P.ate })}">
          <span class="a-nome"><b>${esc(x.assunto)}</b><small>${x.vezes}× ${pequeno ? '· <em>pequeno que soma</em>' : ''}${trabSet.has(chaveA(x.assunto)) ? '· trabalho' : ''}</small></span>
          <i><u style="width:${Math.max(2, Math.round((x.total / topo) * 100))}%"></u></i>
          <b class="a-v">${rs(x.total)}</b>
          <span class="a-cmp ${pct !== null && pct > 0 ? 'atencao' : ''}">${pct === null ? 'novo' : pct === 0 ? 'igual' : `${pct > 0 ? '+' : '−'}${Math.abs(pct)}%`}</span></a></li>`;
      }).join('')}</ul>${cats.length > 7 ? `<a class="mais-itens" href="#/historico?${new URLSearchParams({ de: P.de, ate: P.ate, so: 'dia' })}">e mais ${cats.length - 7} assuntos</a>` : ''}` : '<p class="nada">Nenhum gasto do dia a dia nesse período.</p>'}
      <p class="rodape-c">${cats.length > 5 ? `Os 5 maiores de ${cats.length} assuntos. ` : ''}Toque num assunto para ver cada lançamento. A % compara com ${esc(P.antNome)} até o mesmo ponto.</p>
    </article>
    ${vista === 'pessoas' ? cartaoPorPessoa(P, link, per) : `<article class="cartao">
      <header class="c-topo"><div><h2>Entrou e saiu, mês a mês</h2><p class="c-sub">${meses.length < nMeses ? `Desde ${MES[Number(meses[0].de.slice(5, 7)) - 1]}, quando começaram os registros` : per === 'ano' ? `O ano de ${esc(P.nome)}` : 'Os últimos 6 meses'}${meses.at(-1)?.de.slice(0, 7) === HOJE.slice(0, 7) ? '; o mês atual vai até hoje' : ''}.</p></div>
        <ul class="legenda"><li><i class="q q-entrou"></i>Entrou</li><li><i class="q q-saiu"></i>Saiu</li></ul></header>
      <svg class="g-meses" viewBox="0 0 ${W} ${H}" role="img" aria-label="Entrou e saiu em cada mês">
        ${grades.map((v) => `<line class="g-grade" x1="${E}" x2="${W - 6}" y1="${y(v)}" y2="${y(v)}"/><text class="g-eixo" x="${E - 8}" y="${y(v) + 4}" text-anchor="end">${v ? rs0(v).replace('R$ ', '') : '0'}</text>`).join('')}
        ${meses.map((m, i) => {
          const cx = E + larg * i + larg / 2;
          return `${m.x ? barra(cx - bw - 1, m.x.entrou, 'b-entrou', `${m.nome}: entrou ${formatar(m.x.entrou)}`) + barra(cx + 1, m.x.saiu, 'b-saiu', `${m.nome}: saiu ${formatar(m.x.saiu)}`) : ''}
            <text class="g-eixo ${m.de.slice(0, 7) === P.ate.slice(0, 7) ? 'g-forte' : ''}" x="${cx}" y="${H - 8}" text-anchor="middle">${m.nome}</text>`;
        }).join('')}
      </svg>
      ${trocaVista}
    </article>`}
  </section>`}`;
}

/** Quem pôs e quem tirou no período: barras por pessoa; tocar abre o Histórico daquela pessoa com o mesmo total. */
function cartaoPorPessoa(/** @type {any} */ P, /** @type {(o:Record<string,string>)=>string} */ link, /** @type {string} */ per) {
  const pq = porQuem(est, P.de, P.ate);
  const topo = Math.max(1, ...pq.flatMap((x) => [x.entrou, x.saiu]));
  const w = (/** @type {number} */ v) => Math.max(v ? 2 : 0, Math.round((v / topo) * 100));
  return `<article class="cartao por-pessoa">
    <header class="c-topo"><div><h2>Quem pôs e quem tirou</h2><p class="c-sub">${esc(P.nome)}${P.ate < P.fim ? ', até hoje' : ''}. "Da casa" é o dinheiro comum, sem dono.</p></div>
      <ul class="legenda"><li><i class="q q-entrou"></i>Pôs</li><li><i class="q q-saiu"></i>Tirou</li></ul></header>
    <ul class="pp">${pq.map((x) => `<li><a href="#/historico?${new URLSearchParams({ quem: x.id ?? 'casa', de: P.de, ate: P.ate })}" data-n="pp-${x.id ?? 'casa'}">
      <span class="avatar ${x.id ? '' : 'casa'}">${x.id ? inicial(x.nome) : '⌂'}</span><b class="pp-nome">${esc(x.nome)}</b>
      <span class="pp-b"><i class="b-entrou" style="width:${w(x.entrou)}%"></i><i class="b-saiu" style="width:${w(x.saiu)}%"></i></span>
      <span class="pp-v"><small>pôs</small> ${rs0(x.entrou)}<br><small>tirou</small> ${rs0(x.saiu)}</span></a></li>`).join('')}</ul>
    <p class="rodape-c">Toque numa pessoa para ver cada lançamento; lá dá para mudar de quem é. <a class="troca-vista" href="${link({ v: 'meses' })}">Ver mês a mês ›</a></p>
  </article>`;
}

/* ═══════════ HISTÓRICO ═══════════ */
/** @param {import('../nucleo/calculo.js').Lancamento} l */
function descricao(l) {
  if (l.emprestimo) {
    const e = est.emprestimos.find((x) => x.id === l.emprestimo);
    const comeco = e && l.dia === e.dia && l.valor === e.valor && (e.direcao === 'emprestei' ? l.tipo === 'saida' : l.tipo === 'entrada');
    if (comeco) return e.direcao === 'emprestei' ? `Emprestei para ${e.pessoa}` : `Peguei com ${e.pessoa}`;
    return l.tipo === 'entrada' ? `${e?.pessoa ?? 'Alguém'} devolveu` : `Devolvi para ${e?.pessoa ?? 'alguém'}`;
  }
  return l.nota ?? l.categoria ?? (l.tipo === 'entrada' ? 'Entrada' : 'Gasto');
}
/** @param {import('../nucleo/calculo.js').Lancamento} l */
function linhaLanc(l, sel = '') {
  const cart = l.cartao ? est.cartoes.find((c) => c.id === l.cartao)?.nome ?? 'cartão' : '';
  const sub = l.fixa ? 'conta da casa' : l.emprestimo ? 'empréstimo · não conta no limite'
    : l.natureza === 'fatura' ? 'pagamento da fatura · o gasto já contou nas compras'
    : l.natureza === 'guardado' ? 'caixinha · não é gasto' : l.natureza === 'ajuste' ? 'acerto com o banco'
    : l.cartao ? `${esc(cart)} · ${l.parcelas ? `${l.parcelas}× de ${formatar(dividir(l.valor, l.parcelas)[0])}` : 'à vista no cartão'}` : esc(l.categoria ?? '');
  const p = rota().p; p.set('id', l.id);
  return `<a class="lanc ${sel === l.id ? 'sel' : ''}" href="#/historico?${p}" data-lanc="${esc(/** @type {any} */ (l).parcelaDe ?? l.id)}">
    <span class="ic ${l.tipo === 'entrada' ? 'ic-receber' : ''}">${inicial(l.categoria ?? descricao(l))}</span>
    <span class="l-o"><b>${esc(descricao(l))}</b><small>${sub}${est.membros.length ? ` · ${esc(nomeQuem(quemDe(l)))}` : ''}</small></span>
    <span class="l-v ${l.tipo === 'entrada' ? 'entra' : ''}">${rs(l.tipo === 'entrada' ? l.valor : -l.valor, true)}</span>
  </a>`;
}
/** @param {URLSearchParams} p */
function telaHistorico(p) {
  const q = (p.get('q') ?? '').trim();
  const per = p.get('p') ?? (q ? 'tudo' : 'mes');
  const de = per === 'mes' ? `${HOJE.slice(0, 8)}01` : per === '3m' ? somarDias(HOJE, -92) : '0000-00-00';
  const cat = p.get('cat'); const fDe = p.get('de'), fAte = p.get('ate'); const so = p.get('so'); const quemF = p.get('quem');
  const filtrado = !!(cat || quemF || (fDe && fAte));
  // Filtrado vem do Painel: usa a MESMA régua (parcela por mês; guardar e pagar fatura fora), para o total bater com a barra.
  let lista = filtrado
    ? movimentos(est).filter((l) => l.dia >= /** @type {string} */ (fDe ?? '0000') && l.dia <= /** @type {string} */ (fAte ?? HOJE)
        && (quemF ? (l.natureza !== 'guardado' && l.natureza !== 'fatura' && quemDe(l) === quemF)
          : (!cat && so !== 'dia' || (l.tipo === 'saida' && !l.fixa && (l.parcela ?? 1) === 1 && (l.natureza ?? 'consumo') === 'consumo' && (!cat || (l.categoria ?? 'Sem assunto') === cat)))))
    : q ? mesmaCoisa(est, q).filter((l) => l.dia >= de) : est.lancamentos.filter((l) => l.dia >= de && l.dia <= HOJE);
  if (q && !lista.length) { const t = q.toLowerCase(); lista = est.lancamentos.filter((l) => l.dia >= de && descricao(l).toLowerCase().includes(t)); }
  lista = [...lista].sort((a, b) => b.dia.localeCompare(a.dia));
  const idSel = (p.get('id') ?? '').split('#')[0];
  const base = (/** @type {any} */ x) => (x ? est.lancamentos.find((l) => l.id === (x.parcelaDe ?? x.id)) ?? x : x);
  const sel = est.lancamentos.find((l) => l.id === idSel) ?? base(lista[0]);
  const saiu = somar(lista.filter((l) => l.tipo === 'saida').map((l) => l.valor));
  const entrou = somar(lista.filter((l) => l.tipo === 'entrada').map((l) => l.valor));
  /** @type {Map<string, import('../nucleo/calculo.js').Lancamento[]>} */
  const porDia = new Map();
  for (const l of lista.slice(0, 150)) { if (!porDia.has(l.dia)) porDia.set(l.dia, []); porDia.get(l.dia)?.push(l); }
  const chip = (/** @type {string} */ v, /** @type {string} */ t) => `<a class="chip ${per === v ? 'on' : ''}" href="#/historico?${new URLSearchParams({ q, p: v })}">${t}</a>`;

  return `
  <h1 class="titulo-tela">${filtrado ? esc(quemF ? nomeQuem(quemF) : cat ?? 'Dia a dia') : 'Histórico'} <small>${filtrado ? `${partes(/** @type {string} */ (fDe)).d} ${mesNome(/** @type {string} */ (fDe)).slice(0, 3)} a ${partes(/** @type {string} */ (fAte)).d} ${mesNome(/** @type {string} */ (fAte)).slice(0, 3)} · ` : ''}${lista.length} ${lista.length === 1 ? 'registro' : 'registros'} · saiu ${formatar(saiu)}${filtrado && !quemF ? '' : ` · entrou ${formatar(entrou)}`}</small></h1>
  ${filtrado ? `<p class="volta"><a href="javascript:history.back()">‹ Voltar ao painel</a> · <a href="#/historico">Ver o histórico inteiro</a></p>${cat ? botaoTrabalho(cat) : ''}` : `<div class="ferramentas">
    <label class="busca"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>
      <input id="busca" value="${esc(q)}" placeholder="Procure: óleo, padaria, aluguel, Beto…" aria-label="Procurar no histórico"></label>
    <div class="chips">${chip('mes', 'Este mês')}${chip('3m', '3 meses')}${chip('tudo', 'Tudo')}</div>
    <a class="b-sec trazer-link" href="#/ajustes">Seus dados</a>
  </div>`}
  <section class="grade-hist">
    <div class="cartao lista-hist">${[...porDia].map(([d, ls]) => `
      <h3 class="dia-cab"><span>${d === HOJE ? 'Hoje' : d === somarDias(HOJE, -1) ? 'Ontem' : comAno(d)}</span>
        <span>${formatar(somar(ls.filter((l) => l.tipo === 'saida' && !l.emprestimo).map((l) => l.valor)))}</span></h3>
      ${ls.map((l) => linhaLanc(l, sel?.id)).join('')}`).join('') || '<p class="nada">Nada encontrado. Tente outra palavra ou “Tudo”.</p>'}</div>
    ${sel ? detalhe(sel) : '<div></div>'}
  </section>`;
}
/** @param {import('../nucleo/calculo.js').Lancamento} l */
function detalhe(l) {
  const chave = l.nota ?? l.categoria ?? '';
  const mesma = chave && !l.emprestimo ? mesmaCoisa(est, chave).filter((x) => x.tipo === l.tipo) : [];
  const serie = mesma.slice(-10);
  const pMax = Math.max(...serie.map((x) => x.valor), 1);
  const p0 = mesma[0], p1 = mesma.at(-1);
  const variacao = p0 && p1 && mesma.length > 1 ? Math.round(((p1.valor - p0.valor) / p0.valor) * 100) : null;
  const media = mesma.length > 2 ? Math.round(diferenca(mesma[0].dia, mesma[mesma.length - 1].dia) / (mesma.length - 1)) : null;
  const rastro = historico(eventos, l.id);
  const hora = (/** @type {string} */ hlc) => new Date(Number(hlc.split('-')[0])).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  return `
  <aside class="cartao detalhe">
    <p class="k-rot">${l.tipo === 'entrada' ? 'Entrada' : l.fixa ? 'Conta paga' : 'Gasto'} · ${comAno(l.dia)}</p>
    <h2 class="d-tit">${esc(descricao(l))}</h2>
    <p class="d-valor ${l.tipo === 'entrada' ? 'entra' : ''}">${rs(l.tipo === 'entrada' ? l.valor : -l.valor, true)}</p>
    ${mesma.length > 1 ? `
      <h3 class="d-sec">A mesma coisa no tempo</h3>
      <p class="d-frase">${mesma.length} vezes${media ? `, uma a cada ${media} ${media === 1 ? 'dia' : 'dias'}` : ''}.${mesma.length <= 12 && variacao != null
        ? ` O preço ${variacao > 0 ? 'subiu' : variacao < 0 ? 'caiu' : 'não mudou'}${variacao ? ` <b>${Math.abs(variacao)}%</b>` : ''} desde ${comAno(p0.dia)}.`
        : ` No total, ${formatar(somar(mesma.map((x) => x.valor)))}.`}</p>
      <div class="degraus">${serie.map((x) => `<div class="degrau ${x.id === l.id ? 'este' : ''}" title="${comAno(x.dia)}: ${formatar(x.valor)}"><b>${(x.valor < 10000 ? formatar(x.valor) : rs0(x.valor)).replace('R$ ', '')}</b><i style="height:${Math.max(4, Math.round((x.valor / pMax) * 56))}px"></i><span>${partes(x.dia).d}/${partes(x.dia).m}</span></div>`).join('')}</div>` : ''}
    ${est.membros.length && !l.emprestimo ? `<h3 class="d-sec">${l.tipo === 'entrada' ? 'Entrou para' : 'Saiu de'}</h3>
      <div class="quem-chips">${[...est.membros.map((m) => m.id), 'casa'].map((q) => `<button class="chip ${quemDe(l) === q ? 'on' : ''}" data-acao="quem" data-id="${l.id}" data-quem="${q}">${esc(nomeQuem(q))}</button>`).join('')}</div>` : ''}
    <h3 class="d-sec">Rastro</h3>
    <ul class="rastro">${rastro.map((e, i) => `<li><span>${e.mudou.apagado ? 'Apagado' : e.mudou.apagado === false ? 'Recuperado' : i === 0 ? 'Anotado' : 'Mudado'} por ${e.autor === cx.autor ? 'você' : esc(e.autor)}</span><small>${hora(e.hlc)}</small></li>`).join('')}</ul>
    <div class="d-acoes"><button class="b-prim" data-acao="corrigir" data-id="${l.id}">Corrigir</button><button class="b-sec" data-acao="apagar" data-id="${l.id}">Apagar</button></div>
  </aside>`;
}

/* ═══════════ CONTAS ═══════════ */
function contas() {
  const mes = mesDe(HOJE);
  const meses = [-2, -1, 0].map((k) => { const { a, m } = partes(HOJE); const t = new Date(a, m - 1 + k, 1); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`; });
  const fixas = est.fixas.filter((f) => f.ativa !== false).sort((a, b) => a.diaVence - b.diaVence);
  const pagoNoMes = (/** @type {string} */ id, /** @type {string} */ ms) => est.lancamentos.filter((l) => l.fixa === id && mesDe(l.dia) === ms && l.dia <= HOJE);
  const pagas = somar(fixas.flatMap((f) => pagoNoMes(f.id, mes).map((l) => l.valor)));
  const total = pagas + r.fixasPorPagar;
  const pct = total ? Math.round((pagas / total) * 100) : 0;
  return `
  <h1 class="titulo-tela">Contas da casa <small>${mesNome(HOJE)}</small></h1>
  <section class="kpis tres">
    <article class="kpi"><p class="k-rot">A pagar em ${mesNome(HOJE)}</p><p class="k-num">${rs(r.fixasPorPagar)}</p><p class="k-sub">Já sai do que sobrou, antes mesmo de você pagar.</p></article>
    <article class="kpi"><p class="k-rot">Pago</p><p class="k-num">${rs(pagas)}</p><div class="medidor"><i style="width:${pct}%"></i></div><p class="k-sub">${pct}% das contas do mês</p></article>
    <article class="kpi"><p class="k-rot">Você deve a pessoas</p><p class="k-num">${rs(r.euDevoNoMes)}</p><p class="k-sub">Combinado para este mês. <a href="#/pessoas">Ver pessoas</a></p></article>
  </section>
  ${cartaoCobrir()}
  <article class="cartao">
    <header class="c-topo"><div><h2>Contas fixas</h2><p class="c-sub">Toque no nome de uma conta para mudar ou apagar.</p></div><button class="b-prim" data-acao="nova-fixa" data-n="nova-fixa">+ Nova conta</button></header>
    ${fixas.length ? '' : '<p class="nada">Nenhuma conta fixa ainda. Aluguel, luz, internet: ponha uma vez e o Prumo desconta todo mês.</p>'}
    <table class="tabela"${fixas.length ? '' : ' hidden'}>
      <thead><tr><th>Conta</th><th>Vence</th><th>Situação</th>${meses.map((ms) => `<th class="num">${MES[Number(ms.slice(5)) - 1].slice(0, 3)}</th>`).join('')}<th></th></tr></thead>
      <tbody>${fixas.map((f) => {
        const venc = `${HOJE.slice(0, 8)}${String(Math.min(f.diaVence, diasNoMes(partes(HOJE).a, partes(HOJE).m))).padStart(2, '0')}`;
        const paga = pagoNoMes(f.id, mes)[0];
        const n = diferenca(HOJE, venc);
        const sit = paga ? `<span class="selo ok">Paga ${quando(paga.dia)}</span>`
          : n < 0 ? `<span class="selo forte">Venceu ${quando(venc)}</span>`
          : n <= 3 ? `<span class="selo perto">Vence ${quando(venc)}</span>` : `<span class="selo">Vence ${curto(venc)}</span>`;
        return `<tr>
          <td><button class="t-nome t-nome-b" data-acao="editar-fixa" data-id="${f.id}" aria-label="Mudar a conta ${esc(f.nome)}"><span class="ic">${inicial(f.nome)}</span><b>${esc(f.nome)}</b></button></td>
          <td>todo dia ${f.diaVence}</td><td>${sit}</td>
          ${meses.map((ms) => { const ls = pagoNoMes(f.id, ms); return `<td class="num">${ls.length ? rs(somar(ls.map((l) => l.valor))) : ms === mes ? `<span class="previsto">${rs(f.valor)}</span>` : '—'}</td>`; }).join('')}
          <td class="acao">${paga ? '' : `<button class="b-mini" data-acao="pagar" data-id="${f.id}">Paguei</button>`}</td>
        </tr>`; }).join('')}</tbody>
    </table>
    <p class="rodape">Em itálico, o valor previsto, que ainda não foi pago.<span class="so-pc"> Os meses anteriores mostram quanto saiu de verdade.</span></p>
  </article>
  ${VISTA === 'todos' ? cartaoCartoes() : ''}
  <section class="grade-contas">${cartaoGuardado()}${VISTA === 'todos' ? cartaoBanco() : `<article class="cartao so-total"><h2>Cartão e banco</h2><p class="c-sub">A fatura do cartão e o saldo do banco são da casa inteira. Para ver e conferir, escolha <b>Total da casa</b> lá em cima.</p></article>`}</section>`;
}

const chaveA = (/** @type {string} */ s) => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
/** Marca um assunto como custo do trabalho (gasolina do entregador, material do autônomo). @param {string} cat */
function botaoTrabalho(cat) {
  const sim = doTrabalho(est).has(chaveA(cat));
  return `<p class="marca-trab">${sim
    ? `<b>${esc(cat)}</b> é custo do trabalho: aparece à parte no Painel e no ritmo do trabalho. Continua saindo do que sobrou. <button class="b-mini" data-acao="trabalho" data-cat="${esc(cat)}" data-sim="0">Não é do trabalho</button>`
    : `<button class="b-mini" data-acao="trabalho" data-cat="${esc(cat)}" data-sim="1">É custo do trabalho</button> Para gasolina de quem trabalha rodando, material de quem presta serviço.`}</p>`;
}

/* Cobrir a casa: as contas do mês contra o dinheiro do mês; para quem ganha por dia, em dias de trabalho. */
function cartaoCobrir() {
  const k = cobertura(est, HOJE);
  if (!k.casa) return '';
  const pct = Math.min(100, Math.round((k.coberto / k.casa) * 100));
  const trab = resumoEntre(est, `${mesDe(HOJE)}-01`, HOJE).trabalho;
  const ritmo = k.porDia ? `<p class="c-texto">No seu ritmo dos últimos 60 dias, entram <b>${rs0(k.porDia)}</b> por dia em que entra dinheiro${trab || doTrabalho(est).size ? ', já sem o custo do trabalho' : ''}.${k.falta ? ` São uns <b>${k.diasParaCobrir} ${k.diasParaCobrir === 1 ? 'dia' : 'dias'} de trabalho</b> para cobrir.` : ''}</p>` : '';
  return `<article class="cartao cobrir">
    <header class="c-topo"><div><h2>Cobrir a casa</h2><p class="c-sub">Contas da casa de ${mesNome(HOJE)}: ${rs0(k.casa)} (as fixas e o que você devolve no mês).</p></div>
      <p class="cb-num ${k.falta ? 'atencao' : ''}" data-n="cobrir">${k.falta ? `Faltam ${rs(k.falta)}` : 'Coberta'}</p></header>
    <div class="medidor grosso" role="img" aria-label="${pct}% coberto"><i style="width:${pct}%"></i></div>
    <p class="c-texto">${k.falta
      ? `${k.antesDasContas >= 0 ? `O que entrou até hoje, tirando o resto que já saiu, cobre ${rs0(k.coberto)} das contas.` : `Até hoje saiu ${rs0(-k.antesDasContas)} a mais do que entrou, fora as contas.`} <b>Faltam entrar ${rs0(k.falta)}</b> até o fim do mês para pagar tudo. O que te devem não entra nessa conta.`
      : `O que entrou já paga todas as contas do mês. O resto é o que sobrou para viver.`}</p>
    ${ritmo}
  </article>`;
}

/* Cartões: a fatura para pagar, a que está aberta e a escada das parcelas que já estão compradas. */
function cartaoCartoes() {
  const MESC = (/** @type {string} */ ch) => MES[Number(ch.slice(5)) - 1];
  const blocos = faturas(est, HOJE).map(({ cartao: c, faturas: fs }) => {
    const aPagar = fs.filter((f) => f.fecha && f.fecha <= HOJE && f.falta > 0);
    const paga = [...fs].reverse().find((f) => f.fecha && f.fecha <= HOJE && f.falta === 0 && f.total > 0);
    const aberta = fs.find((f) => f.fecha > HOJE);
    const depois = fs.filter((f) => aberta && f.chave > aberta.chave).slice(0, 8);
    const topo = Math.max(1, ...depois.map((f) => f.total));
    const linhaPagar = aPagar.map((f) => `<div class="fat">
        <span class="f-o"><b>Fatura de ${MESC(f.chave)}</b><small>${f.vence < HOJE ? `<strong>venceu ${quando(f.vence)}</strong>` : `fechou ${curto(f.fecha)} · vence ${quando(f.vence)}`}${f.pago ? ` · já pagou ${rs0(f.pago)}` : ''}</small></span>
        <span class="l-v">${rs(f.falta)}</span>
        <button class="b-mini" data-acao="pagar-fatura" data-id="${c.id}" data-fatura="${f.chave}">Paguei</button></div>`).join('');
    return `<div class="cartao-cc">
      <header class="cc-topo"><span class="ic">${inicial(c.nome)}</span><div><h3>${esc(c.nome)}</h3><small>fecha todo dia ${c.fechaDia} · vence todo dia ${c.venceDia}</small></div></header>
      ${linhaPagar || (paga ? `<div class="fat ok"><span class="f-o"><b>Fatura de ${MESC(paga.chave)}</b><small>paga · ${rs0(paga.total)}</small></span></div>` : '')}
      ${aberta ? `<div class="fat aberta"><span class="f-o"><b>Fatura aberta de ${MESC(aberta.chave)}</b><small>fecha ${curto(aberta.fecha)} · ${aberta.itens.length} ${aberta.itens.length === 1 ? 'compra' : 'compras'}</small></span><span class="l-v">${rs(aberta.total)}</span><span></span></div>` : ''}
      ${depois.length ? `<div class="escada" role="img" aria-label="Parcelas já compradas nos próximos meses">
        <p class="esc-tit">Parcelas que já estão compradas</p>
        <ol>${depois.map((f) => `<li title="${esc(f.itens.map((i) => `${i.nome} ${i.parcela}/${i.de}`).join(', '))}"><i style="height:${Math.max(4, Math.round((f.total / topo) * 38))}px"></i><b>${rs0(f.total)}</b><small>${MESC(f.chave).slice(0, 3)}</small></li>`).join('')}</ol></div>` : ''}
    </div>`;
  });
  const form = `<form class="f-cartao" data-form="cartao">
      <input name="nome" placeholder="Nome do cartão" autocomplete="off" aria-label="Nome do cartão">
      <label>fecha dia <input name="fecha" inputmode="numeric" maxlength="2" placeholder="3"></label>
      <label>vence dia <input name="vence" inputmode="numeric" maxlength="2" placeholder="10"></label>
      <button class="b-sec" type="submit">${blocos.length ? 'Adicionar outro' : 'Adicionar cartão'}</button></form>`;
  return `<article class="cartao cartoes">
    <header class="c-topo"><div><h2>Cartão de crédito</h2><p class="c-sub">A compra sai do que sobrou no dia em que é feita; parcelada, uma parcela por mês. Pagar a fatura não desconta de novo.</p></div></header>
    ${blocos.length ? `<div class="grade-cc">${blocos.join('')}</div>` : '<p class="nada">Nenhum cartão ainda. Depois de adicionar, anote assim: <b>tv 1.200 em 10x no cartão</b>.</p>'}
    ${form}
  </article>`;
}

/* Dinheiro guardado: separado para um fim. Não é gasto, mas já não está no que sobrou. */
function cartaoGuardado() {
  const cs = caixinhas(est);
  const total = somar(cs.map((c) => c.saldo));
  return `<article class="cartao guardado">
    <header class="c-topo"><div><h2>Dinheiro guardado</h2><p class="c-sub">Separado para um fim. Não é gasto, mas já não entra no que sobrou.</p></div><b class="c-total" data-n="guardado">${rs(total)}</b></header>
    ${cs.length ? `<ul class="lista caixinhas">${cs.map((c) => {
      const pct = c.meta ? Math.min(100, Math.round((Math.max(0, c.saldo) / c.meta) * 100)) : 0;
      return `<li>
        <span class="ic">${inicial(c.nome)}</span>
        <span class="l-o"><b>${esc(c.nome)}</b><small>${c.meta ? `${pct}% de ${rs0(c.meta)}` : c.ultimo ? `último movimento ${quando(c.ultimo)}` : 'vazia'}</small>
          ${c.meta ? `<span class="medidor fino"><i style="width:${pct}%"></i></span>` : ''}</span>
        <span class="l-v">${rs(c.saldo)}</span>
        <span class="cx-acoes"><button class="b-mini" data-acao="frase" data-frase="${esc(`guardei na ${c.nome} `)}">Guardar</button><button class="b-mini" data-acao="frase" data-frase="${esc(`tirei da ${c.nome} `)}">Tirar</button></span>
      </li>`; }).join('')}</ul>` : '<p class="nada">Nenhuma caixinha ainda.</p>'}
    <p class="rodape">Para começar outra, escreva lá em cima: <b>guardei 100 no IPVA</b>.</p>
  </article>`;
}

/* Bater com o banco: a 1ª vez é o ponto de partida; depois, a diferença vira acerto (ou a pessoa vai procurar). */
/** @type {number|null} */
let bancoDigitado = null;
function cartaoBanco() {
  const k = conferencia(est, HOJE);
  const campo = `<form class="f-banco" data-form="banco"><label for="banco">Quanto tem na conta agora?</label>
    <div class="f-linha"><input id="banco" inputmode="decimal" autocomplete="off" placeholder="R$ 0,00"><button class="b-prim" type="submit">Conferir</button></div></form>`;
  let corpo;
  if (k.esperado == null) {
    corpo = `<p class="c-texto">Abra o app do banco e escreva o saldo da conta, sem o que está guardado. Essa primeira vez vira o ponto de partida.</p>${campo}`;
  } else if (bancoDigitado != null && bancoDigitado !== k.esperado) {
    const dif = bancoDigitado - k.esperado;
    corpo = `<p class="c-texto">O banco tem <b class="${dif < 0 ? 'atencao' : ''}">${formatar(Math.abs(dif))} a ${dif < 0 ? 'menos' : 'mais'}</b> do que o anotado (${formatar(k.esperado)}).
      ${dif < 0 ? 'Pode ser um gasto que não foi anotado.' : 'Pode ser uma entrada que não foi anotada.'}</p>
      <div class="p-acoes"><button class="b-prim" data-acao="acertar">Anotar como acerto</button><button class="b-sec" data-acao="procurar">Vou procurar</button></div>
      <p class="rodape">O acerto ${dif < 0 ? 'sai do' : 'entra no'} que sobrou, mas não mexe no limite de hoje.</p>`;
  } else {
    corpo = `<p class="c-texto">Pelo que foi anotado desde a última conferência (${curto(/** @type {any} */ (k.ultima).dia)}), a conta deveria ter <b data-n="esperado">${formatar(k.esperado)}</b>.</p>${campo}`;
  }
  return `<article class="cartao banco"><header class="c-topo"><h2>Conferir com o banco</h2></header>${corpo}</article>`;
}

/* ═══════════ SEUS DADOS ═══════════ */
/* Os dados moram só neste aparelho (até haver sincronia). A cópia em arquivo é a garantia de quem usa: a posse é dela. */
const COPIA_CHAVE = 'prumo.copia';
const DIA_COPIA = /^\d{4}-\d{2}-\d{2}$/;
/** Lembrete calmo no Início: com dados de verdade e sem cópia há 30 dias. */
const lembrarCopia = () => { const d = diasSemCopia(); return !DEMO && eventos.length >= 30 && (d === null || d >= 30) ? ` · <a class="lembrete" href="#/dados">${d === null ? 'guarde uma cópia dos seus dados' : `última cópia há ${d} dias`}</a>` : ''; };
const diasSemCopia = () => { const u = localStorage.getItem(COPIA_CHAVE); return u ? diferenca(u, HOJE) : null; };
/* ═══════════ AJUSTES ═══════════
   Tudo o que se escolhe uma vez: de quem é o aparelho, aparência, esconder valores, a folga do limite e os dados.
   Fica neste aparelho (até haver sincronia); os registros da casa não mudam com nada daqui. */
function telaAjustes() {
  const u = localStorage.getItem(COPIA_CHAVE);
  const tema = localStorage.getItem('prumo.tema') ?? 'auto';
  const d = dono(); const fp = folga();
  const ch = (/** @type {boolean} */ on, /** @type {string} */ attrs, /** @type {string} */ t) => `<button class="chip ${on ? 'on' : ''}" ${attrs} aria-pressed="${on}">${t}</button>`;
  return `<h1 class="titulo-tela">Ajustes <small>valem para este aparelho</small></h1>
  <section class="grade-dados">
    <article class="cartao">
      <h2>Este aparelho</h2>
      <p class="c-sub">${estTodo.membros.length ? `O que você anota aqui sai, de começo, como de <b>${d ? esc(d.nome) : 'dinheiro da casa'}</b>. Na folha de anotar dá para trocar.` : 'Se mais de uma pessoa usa o dinheiro da casa, ponha os nomes em <a href="#/pessoas">Pessoas</a>.'}</p>
      ${estTodo.membros.length ? `<div class="chips">${estTodo.membros.map((m) => ch(d?.id === m.id, `data-acao="dono" data-id="${m.id}"`, esc(m.nome))).join('')}${ch(!d, 'data-acao="dono" data-id=""', 'Da casa')}</div>` : ''}
      <h3 class="a-sub">Esconder os valores</h3>
      <p class="c-sub">Para abrir o app perto de outras pessoas. Os números viram R$ ••••.</p>
      <div class="chips">${ch(!OCULTO, 'data-acao="olho" data-v="0"', 'Mostrar')}${ch(OCULTO, 'data-acao="olho" data-v="1"', 'Esconder')}</div>
    </article>
    <article class="cartao">
      <h2>Aparência</h2>
      <p class="c-sub">Automático segue o celular: claro de dia, escuro se ele estiver no escuro.</p>
      <div class="chips">${ch(tema === 'auto', 'data-acao="tema-escolher" data-v="auto"', 'Automático')}${ch(tema === 'claro', 'data-acao="tema-escolher" data-v="claro"', 'Claro')}${ch(tema === 'escuro', 'data-acao="tema-escolher" data-v="escuro"', 'Escuro')}</div>
      <h3 class="a-sub">Folga do limite do dia</h3>
      <p class="c-sub">Antes de dividir o que sobrou pelos dias, o Prumo guarda uma folga para o imprevisto. Hoje: <b data-n="folga">${fp}%</b>.</p>
      <div class="chips">${FOLGAS.map((n) => ch(fp === n, `data-acao="folga" data-v="${n}"`, `${n}%`)).join('')}</div>
    </article>
    <article class="cartao">
      <h2>Contas, cartões e pessoas</h2>
      <p class="c-sub">Conta fixa e cartão de crédito moram em Contas; empréstimos e quem mora na casa, em Pessoas.</p>
      <div class="t-acoes"><button class="b-sec" data-acao="nova-fixa">+ Nova conta fixa</button><a class="b-sec" href="#/contas">Ver contas e cartões</a><a class="b-sec" href="#/pessoas">Ver pessoas</a></div>
    </article>
    <article class="cartao">
      <h2>Cópia de tudo</h2>
      <p class="c-sub">${u ? `Última cópia em ${comAno(u)}.` : 'Nenhuma cópia ainda.'} Tudo mora neste aparelho. Se o celular quebrar ou o navegador limpar os dados, é com a cópia que tudo volta. Guarde no Drive ou mande para você no WhatsApp.</p>
      <div class="t-acoes"><button class="b-prim" data-acao="baixar-copia" data-n="baixar-copia">Guardar uma cópia</button>
        <label class="b-sec escolher">Restaurar uma cópia<input type="file" id="arquivo-copia" accept=".json,application/json" hidden></label></div>
      <p class="rodape-c">Restaurar só acrescenta o que falta. Nada é apagado nem trocado.</p>
    </article>
    <article class="cartao">
      <h2>Planilha e Vero</h2>
      <p class="c-sub">A planilha abre no Excel ou no Google Planilhas, com todos os registros. Vindo do Vero, traga o que você anotou lá sem digitar de novo.</p>
      <div class="t-acoes"><button class="b-sec" data-acao="baixar-planilha">Baixar planilha</button><a class="b-sec" href="#/trazer">Trazer do Vero</a></div>
    </article>
    <article class="cartao">
      <h2>Instalar</h2>
      <p class="c-sub">No iPhone: Safari, Compartilhar e "Adicionar à Tela de Início". No Android: Chrome, menu ⋮ e "Instalar app". Depois, abra sempre pelo ícone.</p>
      <p class="rodape-c">Versão ${VERSAO}</p>
    </article>
  </section>`;
}
/** Baixa um arquivo gerado aqui mesmo. @param {string} nome @param {string} texto @param {string} tipo */
function baixar(nome, texto, tipo) {
  const url = URL.createObjectURL(new Blob([texto], { type: tipo }));
  const a = document.createElement('a'); a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
}
async function baixarCopia() {
  const todos = await armazem.todos();
  baixar(`prumo-${HOJE}.json`, JSON.stringify({ app: 'prumo', formato: 1, em: HOJE, ...(localStorage.getItem(DONO_CHAVE) && { dono: localStorage.getItem(DONO_CHAVE) }), eventos: todos }), 'application/json');
  if (!DEMO) localStorage.setItem(COPIA_CHAVE, HOJE);
  await gravar([], `Cópia guardada: ${todos.length} registros no arquivo prumo-${HOJE}.json`);
}
/* Planilha (ponto e vírgula, como o Excel brasileiro abre). Célula que começa com = + - @ ganha um ' na frente, para não virar fórmula. */
async function baixarPlanilha() {
  const cel = (/** @type {unknown} */ v) => { const t0 = String(v ?? ''); const t = /^[=+\-@]/.test(t0) ? `'${t0}` : t0; return /[;"\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const ls = [...estTodo.lancamentos].sort((a, b) => a.dia.localeCompare(b.dia));
  const linhas = [['data', 'tipo', 'valor', 'assunto', 'o que foi', 'de quem'], ...ls.map((l) => [l.dia, l.tipo === 'entrada' ? 'entrada' : 'saída', fmt(l.valor).replace(/^R\$\s?/, ''), l.categoria ?? '', descricao(l) === l.categoria ? '' : descricao(l), nomeQuem(quemDe(l))])];
  baixar(`prumo-planilha-${HOJE}.csv`, `﻿${linhas.map((x) => x.map(cel).join(';')).join('\r\n')}`, 'text/csv');
  await gravar([], `Planilha baixada: ${ls.length} registros`);
}
app.addEventListener('change', async (ev) => {
  const campo = /** @type {HTMLInputElement} */ (ev.target);
  if (campo.id !== 'arquivo-copia' || !campo.files?.[0]) return;
  let d; try { d = JSON.parse(await campo.files[0].text()); } catch { d = null; }
  const ok = (/** @type {any} */ e) => e && typeof e.id === 'string' && typeof e.alvo === 'string' && typeof e.entidade === 'string' && typeof e.hlc === 'string' && e.dados && typeof e.dados === 'object';
  if (!d || d.app !== 'prumo' || !Array.isArray(d.eventos)) return gravar([], 'Esse arquivo não é uma cópia do Prumo');
  const n = await armazem.adicionar(d.eventos.filter(ok));
  // Quem restaurou de uma cópia tem uma cópia: o lembrete do Início conta a partir dela.
  if (n && !DEMO && !localStorage.getItem(COPIA_CHAVE) && DIA_COPIA.test(d.em ?? '')) localStorage.setItem(COPIA_CHAVE, d.em);
  // A cópia lembra de quem é o aparelho; só vale se este aparelho ainda não escolheu.
  if (typeof d.dono === 'string' && !localStorage.getItem(DONO_CHAVE) && d.eventos.some((/** @type {any} */ e) => e?.alvo === d.dono)) localStorage.setItem(DONO_CHAVE, d.dono);
  await gravar([], n ? `${n} ${n === 1 ? 'registro voltou' : 'registros voltaram'} da cópia` : 'Tudo dessa cópia já estava aqui');
});

/* ═══════════ TRAZER DO VERO ═══════════ */
/** A cópia lida, esperando a pessoa dar nome às carteiras. Só na memória: sai ao trazer ou ao recarregar. */
let copiaVero = /** @type {import('../dados/importar-vero.js').Copia|null} */ (null);
const dataCurta = (/** @type {string|null} */ d) => (d ? `${partes(d).d} ${mesNome(d).slice(0, 3)}${d.slice(0, 4) === HOJE.slice(0, 4) ? '' : ` ${d.slice(0, 4)}`}` : '');
function telaTrazer() {
  const escolher = (/** @type {string} */ t, /** @type {string} */ cls) => `<label class="${cls} escolher">${t}<input type="file" id="arquivo-vero" accept=".json,.csv,application/json,text/csv" multiple hidden></label>`;
  const topo = `<h1 class="titulo-tela">Trazer do Vero <small>o que você já anotou lá, sem digitar de novo</small></h1>`;
  const k = copiaVero;
  if (!k) return `${topo}
  <article class="cartao trazer">
    <ol class="passos">
      <li><b>No Vero, baixe uma cópia.</b> Abra <b>Ajustes</b>; em <b>Seus dados</b>, toque em <b>Baixar</b>. Saem dois arquivos: um terminado em <b>.json</b> e uma planilha <b>.csv</b>.</li>
      <li><b>Escolha os dois aqui.</b> A planilha traz o nome de cada carteira; sem ela, você escreve os nomes.</li>
      <li><b>Confira e traga.</b> Nada do que já está no Prumo é apagado ou trocado, e trazer a mesma cópia de novo não repete nada.</li>
    </ol>
    ${escolher('Escolher a cópia do Vero', 'b-prim')}
  </article>`;
  const ja = jaTrazidos(estTodo);
  const itens = [...k.contas.map((x) => x.id), ...k.emps.map((x) => x.id), ...k.lancs.filter((l) => !k.origemDe.has(l.id)).map((l) => l.id)];
  const novos = itens.filter((id) => !ja.has(`vero:${id}`)).length;
  const plural = (/** @type {number} */ n, /** @type {string} */ um, /** @type {string} */ v) => `${n} ${n === 1 ? um : v}`;
  const fora = [k.agenda && plural(k.agenda, 'lembrete da agenda', 'lembretes da agenda'), k.ignorados && plural(k.ignorados, 'registro sem valor ou data', 'registros sem valor ou data')].filter(Boolean);
  return `${topo}
  <article class="cartao trazer">
    <header class="c-topo"><div><h2>Achei na cópia</h2><p class="c-sub">${plural(k.lancs.length - k.origemDe.size, 'lançamento', 'lançamentos')}, ${plural(k.contas.length, 'conta fixa', 'contas fixas')} e ${plural(k.emps.length, 'empréstimo', 'empréstimos')}, de ${plural(k.grupos.length, 'carteira', 'carteiras')}.${fora.length ? ` Fica de fora: ${fora.join(' e ')}.` : ''}</p></div></header>
    <form data-form="trazer" class="grupos">
      <p class="c-sub">De quem é cada carteira? O nome vira uma pessoa da casa no Prumo. Deixe em branco para ficar como dinheiro da casa.</p>
      ${k.grupos.map((g) => `<label class="grupo"><span class="g-info"><b>${g.lancamentos ? plural(g.lancamentos, 'lançamento', 'lançamentos') : 'Só contas ou empréstimos'}</b>
          <small>${g.primeiro ? `de ${dataCurta(g.primeiro)} a ${dataCurta(g.ultimo)}` : ''}${g.exemplos.length ? ` · ${esc(g.exemplos.join(', '))}` : ''}</small></span>
        <input name="g:${esc(g.chave)}" value="${esc(g.nome)}" maxlength="30" placeholder="Nome (vazio = da casa)" autocomplete="off" aria-label="Nome desta carteira"></label>`).join('')}
      <div class="t-acoes">${novos ? `<button class="b-prim" type="submit" data-n="trazer">Trazer ${plural(novos, 'registro', 'registros')}</button>` : '<p class="nada">Tudo dessa cópia já está no Prumo.</p>'}
        ${escolher('Escolher outra cópia', 'b-sec')}</div>
    </form>
  </article>`;
}
app.addEventListener('change', async (ev) => {
  const campo = /** @type {HTMLInputElement} */ (ev.target);
  if (campo.id !== 'arquivo-vero' || !campo.files?.length) return;
  const arqs = [...campo.files];
  const json = arqs.find((a) => /\.json$/i.test(a.name) || a.type.includes('json'));
  const csv = arqs.find((a) => /\.csv$/i.test(a.name) || a.type.includes('csv'));
  if (!json) return gravar([], 'Falta o arquivo .json da cópia do Vero (a planilha sozinha não traz tudo)');
  const k = lerCopiaVero(await json.text(), csv ? await csv.text() : undefined);
  if (!k) return gravar([], 'Esse arquivo não é uma cópia do Vero. Use o .json que o Vero baixa');
  copiaVero = k; await desenhar();
});

/* ═══════════ PESSOAS ═══════════ */
/* Quem mora na casa: para saber de quem saiu cada gasto (meu, seu, da casa). Tudo é visível para todos da casa. */
function cartaoCasa() {
  const d = dono();
  const P = periodo('mes', HOJE);
  const pq = porQuem(estTodo, P.de, P.ate);
  const lin = est.membros.map((m) => {
    const x = pq.find((y) => y.id === m.id) ?? { entrou: 0, saiu: 0 };
    return `<li><span class="avatar">${inicial(m.nome)}</span>
      <span class="l-o"><b>${esc(m.nome)}${d?.id === m.id ? ' <em class="selo-dono">este aparelho</em>' : ''}</b><small>em ${mesNome(HOJE)}: pôs ${rs0(x.entrou)}, tirou ${rs0(x.saiu)}</small></span>
      <span class="cx-acoes">${d?.id === m.id ? '' : `<button class="b-mini" data-acao="dono" data-id="${m.id}">É meu aparelho</button>`}<button class="b-mini fraco" data-acao="sair-casa" data-id="${m.id}" aria-label="Tirar ${esc(m.nome)} da casa">Tirar</button></span></li>`;
  }).join('');
  return `<article class="cartao casa-quem">
    <header class="c-topo"><div><h2>Quem mora aqui</h2><p class="c-sub">${est.membros.length
      ? `Cada gasto sai de alguém ou do dinheiro da casa. ${d ? `O que você anotar neste aparelho sai como de <b>${esc(d.nome)}</b>; para outra pessoa, escreva o nome: <b>mercado 80 ${esc((est.membros.find((m) => m.id !== d.id) ?? d).nome.toLowerCase())}</b>.` : 'Diga de quem é este aparelho para anotar mais rápido.'} Todo mundo da casa vê tudo.`
      : 'Se mais de uma pessoa usa o dinheiro da casa, ponha os nomes. Dá para ver quem pôs e quem gastou, sem trocar nada no que sobrou.'}</p></div></header>
    ${lin ? `<ul class="lista">${lin}</ul>` : ''}
    <form class="f-cartao" data-form="membro"><input name="nome" placeholder="Nome de quem mora aqui" autocomplete="off" maxlength="30" aria-label="Nome de quem mora aqui"><button class="b-sec" type="submit">${est.membros.length ? 'Pôr mais alguém' : 'Pôr pessoa'}</button>${d ? `<button class="b-mini fraco" type="button" data-acao="dono" data-id="">Aparelho da casa</button>` : ''}</form>
  </article>`;
}

function pessoas() {
  const todos = est.emprestimos.map((e) => ({ e, falta: faltaDoEmprestimo(e, est.lancamentos) }));
  const abertos = todos.filter((x) => x.e.estado !== 'perdoado' && x.falta > 0);
  const fechados = todos.filter((x) => !abertos.includes(x));
  const cartao = (/** @type {{e:any, falta:number}} */ { e, falta }) => {
    const pago = e.valor - falta; const pct = Math.round((pago / e.valor) * 100);
    const eu = e.direcao === 'emprestei';
    const zap = `https://wa.me/?text=${encodeURIComponent(`Oi ${e.pessoa}, tudo bem? Passando para lembrar dos ${fmt(falta)} que combinamos${e.prometidoPara ? ` para ${curto(e.prometidoPara)}` : ''}. Sem pressa, é só para a gente não esquecer.`)}`;
    return `<article class="cartao pessoa">
      <header><span class="avatar">${inicial(e.pessoa)}</span><div><h3>${esc(e.pessoa)}</h3><small>${eu ? 'te deve' : 'você deve'} · desde ${comAno(e.dia)}</small></div>
        <p class="p-v ${eu ? 'entra' : ''}">${rs(falta)}</p></header>
      <div class="medidor"><i style="width:${pct}%"></i></div>
      <p class="p-info">${pago ? `${eu ? 'Já devolveu' : 'Você já devolveu'} ${formatar(pago)} de ${formatar(e.valor)}.` : `${formatar(e.valor)} no total, nada devolvido ainda.`}${e.prometidoPara ? ` Combinado para <b>${curto(e.prometidoPara)}</b>${quando(e.prometidoPara) !== curto(e.prometidoPara) ? ` (${quando(e.prometidoPara)})` : ''}.` : ''}</p>
      <div class="p-acoes">
        <button class="b-prim" data-acao="devolucao" data-id="${e.id}">${eu ? 'Recebi' : 'Devolvi'}</button>
        ${eu ? `<a class="b-sec" href="${zap}" target="_blank" rel="noopener">Lembrar no WhatsApp</a>
        <button class="b-sec" data-acao="perdoar" data-id="${e.id}">Deixa pra lá</button>` : ''}
        <button class="b-mini fraco" data-acao="editar-emp" data-id="${e.id}">Mudar</button>
      </div>
    </article>`;
  };
  const receber = abertos.filter((x) => x.e.direcao === 'emprestei');
  const devo = abertos.filter((x) => x.e.direcao === 'peguei');
  return `
  <h1 class="titulo-tela">Pessoas <small>quem mora na casa, e o que emprestou ou pegou emprestado</small></h1>
  ${cartaoCasa()}
  <section class="grade-pessoas">
    <div class="coluna"><h2 class="sec">Te devem <span>${rs(r.aReceber)}</span></h2><button class="b-sec b-largo" data-acao="novo-emp" data-dir="emprestei" data-n="emprestei">+ Emprestei para alguém</button>${receber.map(cartao).join('') || '<p class="nada">Ninguém te deve agora.</p>'}
      <p class="nota-lado">O que te devem não entra no que sobrou. Quando voltar, entra.</p></div>
    <div class="coluna"><h2 class="sec">Você deve <span>${rs(somar(devo.map((x) => x.falta)))}</span></h2><button class="b-sec b-largo" data-acao="novo-emp" data-dir="peguei" data-n="peguei">+ Peguei emprestado</button>${devo.map(cartao).join('') || '<p class="nada">Você não deve a ninguém.</p>'}
      ${fechados.length ? `<h2 class="sec menor">Resolvidos</h2><ul class="lista">${fechados.map(({ e }) => `
        <li><span class="ic">${inicial(e.pessoa)}</span><span class="l-o"><b>${esc(e.pessoa)}</b><small>${e.estado === 'perdoado' ? 'deixado pra lá' : 'quitado'} · ${comAno(e.dia)}</small></span><span class="l-v">${rs(e.valor)}</span><span></span></li>`).join('')}</ul>` : ''}
    </div>
  </section>`;
}

/* ───────────── anotar por frase ───────────── */
const form = /** @type {HTMLFormElement} */ (document.getElementById('anotar'));
const campo = /** @type {HTMLInputElement} */ (document.getElementById('frase'));
const previa = /** @type {HTMLElement} */ (document.getElementById('previa'));
/** @type {Record<string, string>} */
const ROTULO = { lancar: '', pagar: 'Conta', emprestei: 'Emprestei', peguei: 'Peguei emprestado', devolveu: 'Devolução', guardar: 'Guardar', tirar: 'Tirar da caixinha' };
function ler() { return lerFrase(campo.value, HOJE, { fixas: est.fixas, emprestimos: est.emprestimos.filter((e) => e.estado !== 'perdoado'), caixinhas: est.caixinhas, cartoes: est.cartoes, membros: est.membros }); }
function mostrarPrevia() {
  if (!campo.value.trim()) { previa.hidden = true; return; }
  const l = ler();
  const tipo = ROTULO[l.acao] || (l.tipo === 'entrada' ? 'Entrada' : 'Gasto');
  previa.hidden = false;
  previa.innerHTML = `
    <div class="pv-linha">
      <span class="pv-tag ${l.tipo === 'entrada' ? 'entra' : ''}">${tipo}</span>
      <b class="pv-valor">${l.valor ? rs(l.tipo === 'entrada' ? l.valor : -l.valor, true) : '<span class="pv-falta">R$ ?</span>'}</b>
      ${l.categoria ? `<span class="pv-campo">${esc(l.nota ?? l.categoria)}</span>` : ''}
      ${l.pessoa ? `<span class="pv-campo">${esc(l.pessoa)}</span>` : ''}
      ${est.membros.length && (l.acao === 'lancar' || l.acao === 'pagar') ? `<span class="pv-campo pv-quem">${esc(l.quem?.nome ?? (l.acao === 'pagar' && l.fixa ? nomeQuem(/** @type {any} */ (estTodo.fixas.find((f) => f.id === l.fixa?.id))?.quem ?? 'casa') : nomeQuem(quemAgora() ?? 'casa')))}</span>` : ''}
      ${l.cartao ? `<span class="pv-campo">${esc(l.cartao.nome)} · ${l.parcelas && l.valor ? `${l.parcelas}× de ${formatar(dividir(l.valor, l.parcelas)[0])}` : 'à vista'}</span>` : ''}
      ${l.caixinha ? `<span class="pv-campo">${esc(l.caixinha.nome)}${l.caixinha.id ? '' : ' · caixinha nova'}</span>` : ''}
      <span class="pv-campo">${l.dia === HOJE ? 'hoje' : comAno(l.dia)}</span>
    </div>
    <p class="pv-dica">${l.falta.length
      ? `Falta ${l.falta.join(' e ')}. Exemplo: <b>${l.falta[0] === 'valor' ? `${esc(campo.value.trim())} 25` : l.falta[0] === 'pessoa' ? `${esc(campo.value.trim())} pro Beto` : l.falta[0] === 'caixinha' ? 'guardei 200 na reserva' : l.falta[0] === 'cartão' ? (est.cartoes.length ? `${esc(campo.value.trim())} no ${esc(est.cartoes[0].nome)}` : 'adicione o cartão em Contas primeiro') : 'o nome de quem te deve'}</b>`
      : '<kbd>Enter</kbd> anota · <kbd>Esc</kbd> limpa'}</p>`;
}
campo.addEventListener('input', mostrarPrevia);
campo.addEventListener('focus', mostrarPrevia);
campo.addEventListener('blur', () => setTimeout(() => { previa.hidden = true; }, 150));
campo.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { campo.value = ''; previa.hidden = true; } });
document.addEventListener('keydown', (ev) => {
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') { ev.preventDefault(); campo.focus(); campo.select(); }
});
form.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const l = ler();
  if (l.falta.length || !l.valor) { form.classList.add('erro'); mostrarPrevia(); setTimeout(() => form.classList.remove('erro'), 700); return; }
  /** @type {import('../dados/eventos.js').Evento[]} */
  let evs;
  const quemId = quemAgora(l.quem);
  // Conta fixa paga sai da carteira dona da conta (sem dono = dinheiro da casa), a não ser que a frase diga outro nome.
  const daConta = (/** @type {string} */ id) => l.quem?.id ?? /** @type {any} */ (estTodo.fixas.find((f) => f.id === id))?.quem ?? undefined;
  if (l.acao === 'pagar' && l.fixa) evs = A.lancar(cx, { tipo: 'saida', valor: l.valor, dia: l.dia, categoria: l.fixa.nome, fixa: l.fixa.id, quem: daConta(l.fixa.id) });
  else if ((l.acao === 'guardar' || l.acao === 'tirar') && l.caixinha) evs = A.guardar(cx, { sentido: l.acao, caixinha: l.caixinha.id, nome: l.caixinha.nome, valor: l.valor, dia: l.dia, quem: quemId });
  else if ((l.acao === 'emprestei' || l.acao === 'peguei') && l.pessoa) evs = A.emprestimo(cx, { direcao: l.acao, pessoa: l.pessoa, valor: l.valor, dia: l.dia, quem: quemId });
  else if (l.acao === 'devolveu' && l.emprestimo) {
    const e = est.emprestimos.find((x) => x.id === l.emprestimo);
    evs = A.devolucao(cx, { id: l.emprestimo, direcao: /** @type {any} */ (e?.direcao), quem: /** @type {any} */ (e)?.quem }, { valor: l.valor, dia: l.dia });
  } else evs = A.lancar(cx, { tipo: l.tipo, valor: l.valor, dia: l.dia, categoria: l.categoria, nota: l.nota, cartao: l.cartao?.id, parcelas: l.parcelas, quem: quemId });
  const quando2 = l.dia === HOJE ? '' : ` em ${comAno(l.dia)}`;
  await gravar(evs, l.acao === 'guardar' ? `${formatar(l.valor)} guardados em ${l.caixinha?.nome}${quando2}` : l.acao === 'tirar' ? `${formatar(l.valor)} tirados de ${l.caixinha?.nome}${quando2}`
    : l.cartao ? `Compra de ${formatar(l.valor)} no ${l.cartao.nome}${l.parcelas ? ` em ${l.parcelas}×` : ''} anotada${quando2}`
    : `${ROTULO[l.acao] || (l.tipo === 'entrada' ? 'Entrada' : 'Gasto')} de ${formatar(l.valor)} anotado${quando2}`);
  campo.value = ''; previa.hidden = true;
});

/* ───────────── botões da tela ───────────── */
app.addEventListener('click', async (ev) => {
  const b = /** @type {HTMLElement} */ (ev.target).closest('[data-acao]');
  if (!b) return;
  const id = b.getAttribute('data-id') ?? '';
  const acao = b.getAttribute('data-acao');
  if (acao === 'pagar') {
    const f = est.fixas.find((x) => x.id === id); if (!f) return;
    await gravar(A.lancar(cx, { tipo: 'saida', valor: f.valor, dia: HOJE, categoria: f.nome, fixa: f.id, quem: /** @type {any} */ (f).quem }), `${f.nome} paga: ${formatar(f.valor)}`);
  } else if (acao === 'apagar') {
    await gravar(A.apagar(cx, 'lancamento', id), 'Registro apagado', () => A.restaurar(cx, 'lancamento', id));
  } else if (acao === 'perdoar') {
    await gravar(A.perdoar(cx, id), 'Deixado pra lá. Não aparece mais como dívida.', () => A.mudar(cx, 'emprestimo', id, { estado: 'aberto' }));
  } else if (acao === 'pagar-fatura') {
    const ch = b.getAttribute('data-fatura') ?? '';
    const k = faturas(est, HOJE).find((x) => x.cartao.id === id); const f = k?.faturas.find((x) => x.chave === ch);
    if (!k || !f || f.falta <= 0) return;
    await gravar(A.pagarFatura(cx, { cartao: id, nome: k.cartao.nome, fatura: ch, valor: f.falta, dia: HOJE }), `Fatura ${k.cartao.nome} paga: ${formatar(f.falta)}`);
  } else if (acao === 'quem') {
    const q = b.getAttribute('data-quem') ?? 'casa';
    const ant = est.lancamentos.find((l) => l.id === id); if (!ant || quemDe(ant) === q) return;
    const antes = quemDe(ant);
    await gravar(A.mudarQuem(cx, id, q === 'casa' ? null : q), `Agora é ${q === 'casa' ? 'da casa' : `de ${nomeQuem(q)}`}`, () => A.mudarQuem(cx, id, antes === 'casa' ? null : antes));
  } else if (acao === 'dono') {
    const antes = localStorage.getItem(DONO_CHAVE);
    const por = (/** @type {string|null} */ v) => { if (v) localStorage.setItem(DONO_CHAVE, v); else localStorage.removeItem(DONO_CHAVE); };
    por(id || null);
    await gravar([], id ? `Este aparelho é de ${nomeQuem(id)}. O que anotar aqui sai no nome dessa pessoa` : 'Este aparelho é da casa', () => { por(antes); return []; });
  } else if (acao === 'sair-casa') {
    const m = est.membros.find((x) => x.id === id); if (!m) return;
    if (localStorage.getItem(DONO_CHAVE) === id) localStorage.removeItem(DONO_CHAVE);
    await gravar(A.apagar(cx, 'membro', id), `${m.nome} saiu da lista. Os registros ficam como da casa`, () => A.restaurar(cx, 'membro', id));
  } else if (acao === 'trabalho') {
    const nome = b.getAttribute('data-cat') ?? ''; const sim = b.getAttribute('data-sim') === '1';
    const ja = (est.categorias ?? []).filter((c) => chaveA(c.nome) === chaveA(nome)).sort((a, z) => (z._hlc ?? '').localeCompare(a._hlc ?? ''))[0];
    await gravar(A.marcarTrabalho(cx, { id: ja?.id, nome, trabalho: sim }), sim ? `${nome} agora é custo do trabalho` : `${nome} deixou de ser custo do trabalho`);
  } else if (acao === 'acertar') {
    const k = conferencia(est, HOJE); const banco = bancoDigitado; bancoDigitado = null;
    if (banco == null || k.esperado == null) return;
    const dif = banco - k.esperado;
    await gravar(A.conferir(cx, { dia: HOJE, banco, app: k.app, esperado: k.esperado, acertar: true }), `Acerto de ${formatar(Math.abs(dif))} anotado. App e banco batem.`);
  } else if (acao === 'procurar') {
    bancoDigitado = null; await desenhar();
    location.hash = '#/historico';
  } else if (acao === 'frase') {
    campo.value = b.getAttribute('data-frase') ?? ''; campo.focus(); mostrarPrevia();
  } else if (acao === 'baixar-copia') {
    await baixarCopia();
  } else if (acao === 'tema-tela') {
    botaoTema.click(); await desenhar();
  } else if (acao === 'corrigir') {
    const l = estTodo.lancamentos.find((x) => x.id === id); if (l) folhaLanc(l);
  } else if (acao === 'nova-fixa') {
    folhaFixa();
  } else if (acao === 'editar-fixa') {
    const f = estTodo.fixas.find((x) => x.id === id); if (f) folhaFixa(f);
  } else if (acao === 'novo-emp') {
    folhaEmp(b.getAttribute('data-dir') === 'peguei' ? 'peguei' : 'emprestei');
  } else if (acao === 'editar-emp') {
    const e = estTodo.emprestimos.find((x) => x.id === id); if (e) folhaEmp(e.direcao, e);
  } else if (acao === 'devolucao') {
    const e = estTodo.emprestimos.find((x) => x.id === id); if (e) folhaDevolucao(e);
  } else if (acao === 'olho') {
    await esconder(b.getAttribute('data-v') === '1');
  } else if (acao === 'tema-escolher') {
    const v = b.getAttribute('data-v') ?? 'auto';
    if (v === 'auto') localStorage.removeItem('prumo.tema'); else localStorage.setItem('prumo.tema', v);
    document.documentElement.dataset.tema = v === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'escuro' : 'claro') : v;
    rotuloTema(); await desenhar();
  } else if (acao === 'folga') {
    const n = Number(b.getAttribute('data-v')); if (!FOLGAS.includes(n)) return;
    const antes = folga(); localStorage.setItem('prumo.folga', String(n));
    await gravar([], `Folga do limite: ${n}%. O "Pode gastar hoje" já mudou`, () => { localStorage.setItem('prumo.folga', String(antes)); return []; });
  } else if (acao === 'baixar-planilha') {
    await baixarPlanilha();
  }
});
app.addEventListener('submit', async (ev) => {
  const f = /** @type {HTMLFormElement} */ (ev.target);
  if (f.dataset.form === 'trazer' && copiaVero) {
    ev.preventDefault();
    const k = copiaVero, dados = new FormData(f);
    /** @type {import('../dados/eventos.js').Evento[]} */
    const evs = [];
    /** @type {Map<string, string>} */
    const porNome = new Map(estTodo.membros.map((m) => [m.nome.toLowerCase(), m.id]));
    /** @type {Map<string, string|undefined>} */
    const daChave = new Map();
    for (const g of k.grupos) {
      const nome = String(dados.get(`g:${g.chave}`) ?? '').trim().slice(0, 30);
      if (!nome) { daChave.set(g.chave, undefined); continue; }
      if (!porNome.has(nome.toLowerCase())) { const m = A.membro(cx, { nome }); evs.push(...m); porNome.set(nome.toLowerCase(), m[0].alvo); }
      daChave.set(g.chave, porNome.get(nome.toLowerCase()));
    }
    const { eventos: novos, novos: n } = eventosDaCopia(cx, k, (c) => daChave.get(c), jaTrazidos(estTodo));
    copiaVero = null;
    location.hash = '#/historico';
    return gravar([...evs, ...novos], `${n} ${n === 1 ? 'registro trazido' : 'registros trazidos'} do Vero`);
  }
  if (f.dataset.form === 'membro') {
    ev.preventDefault();
    const nome = String(new FormData(f).get('nome') ?? '').trim();
    if (!nome || nome.length > 30 || est.membros.some((m) => m.nome.toLowerCase() === nome.toLowerCase())) { f.classList.add('erro'); setTimeout(() => f.classList.remove('erro'), 700); return; }
    const evs = A.membro(cx, { nome });
    if (!est.membros.length && !dono()) localStorage.setItem(DONO_CHAVE, evs[0].alvo);
    return gravar(evs, `${nome} entrou na casa`);
  }
  if (f.dataset.form === 'cartao') {
    ev.preventDefault();
    const d = new FormData(f); const nome = String(d.get('nome') ?? '').trim();
    const fecha = Number(d.get('fecha')), vence = Number(d.get('vence'));
    if (!nome || !(fecha >= 1 && fecha <= 31) || !(vence >= 1 && vence <= 31)) { f.classList.add('erro'); setTimeout(() => f.classList.remove('erro'), 700); return; }
    return gravar(A.cartao(cx, { nome, fechaDia: fecha, venceDia: vence }), `Cartão ${nome} adicionado`);
  }
  if (f.dataset.form !== 'banco') return;
  ev.preventDefault();
  const inp = /** @type {HTMLInputElement} */ (f.querySelector('input'));
  const banco = lerValor(inp.value);
  if (banco == null) { f.classList.add('erro'); inp.focus(); setTimeout(() => f.classList.remove('erro'), 700); return; }
  const k = conferencia(est, HOJE);
  if (k.esperado == null) return gravar(A.conferir(cx, { dia: HOJE, banco, app: k.app, esperado: null }), `Ponto de partida anotado: ${formatar(banco)} na conta`);
  if (banco === k.esperado) return gravar(A.conferir(cx, { dia: HOJE, banco, app: k.app, esperado: k.esperado }), 'Bateu certinho com o banco');
  bancoDigitado = banco; await desenhar();
});
app.addEventListener('input', (ev) => {
  const t = /** @type {HTMLInputElement & {__t?: number}} */ (ev.target);
  if (t.id !== 'busca') return;
  clearTimeout(t.__t);
  t.__t = window.setTimeout(async () => {
    const p = rota().p; p.set('q', t.value); p.delete('id'); p.delete('p');
    history.replaceState(null, '', `#/historico?${p}`);
    await desenhar();
    const n = /** @type {HTMLInputElement} */ (document.getElementById('busca')); n.focus(); n.setSelectionRange(n.value.length, n.value.length);
  }, 220);
});

/* ═══════════ FOLHAS: anotar, corrigir, conta fixa, empréstimo ═══════════
   Uma folha só (o <dialog id="folha">), preenchida por cada gesto. Anotar cabe numa tela e em poucos segundos
   (financas-da-casa §5): valor, Saiu/Entrou, assunto em um toque, o dia. O resto é opcional. Tudo se desfaz. */
const dlg = /** @type {HTMLDialogElement} */ (document.getElementById('folha'));
const dlgForm = /** @type {HTMLFormElement} */ (document.getElementById('folha-form'));
/** @typedef {(d: FormData, botao: string) => Promise<boolean|void>} AoGuardar */
/** @type {AoGuardar} */
let folhaOk = async () => true;
/** @param {string} titulo @param {string} corpo @param {string} pe @param {AoGuardar} ok */
function abrirFolha(titulo, corpo, pe, ok) {
  /** @type {HTMLElement} */ (document.getElementById('folha-tit')).textContent = titulo;
  /** @type {HTMLElement} */ (document.getElementById('folha-corpo')).innerHTML = `${corpo}<p id="folha-erro" class="f-erro" role="alert" hidden></p>`;
  /** @type {HTMLElement} */ (document.getElementById('folha-pe')).innerHTML = pe;
  folhaOk = ok;
  if (!dlg.open) dlg.showModal();
  marcarDias();
  /** @type {HTMLElement|null} */ (dlg.querySelector('[data-foco]'))?.focus();
}
const fecharFolha = () => { if (dlg.open) dlg.close(); };
/** Mostra o que falta e treme o campo. Devolve false para a folha ficar aberta. @param {string} texto @param {string} [nome] */
function faltaNaFolha(texto, nome) {
  const p = /** @type {HTMLElement} */ (document.getElementById('folha-erro')); p.textContent = texto; p.hidden = false;
  const c = nome ? /** @type {HTMLElement|null} */ (dlg.querySelector(`[name="${nome}"]`)) : null;
  const caixa = c?.closest('label,fieldset');
  if (caixa) { caixa.classList.add('erro'); setTimeout(() => caixa.classList.remove('erro'), 700); }
  c?.focus();
  return false;
}
dlgForm.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const botao = /** @type {HTMLButtonElement|null} */ (ev.submitter)?.value || 'ok';
  if ((await folhaOk(new FormData(dlgForm), botao)) !== false) fecharFolha();
});
dlg.addEventListener('click', (ev) => {
  const t = /** @type {HTMLElement} */ (ev.target);
  if (t === dlg) return fecharFolha(); // toque fora da folha
  if (t.closest('a[href]')) return fecharFolha(); // um link dentro da folha leva para outra tela
  const b = t.closest('button'); if (!b) return;
  if (b.hasAttribute('data-fechar')) return fecharFolha();
  const qual = b.getAttribute('data-dia');
  if (qual) { const i = /** @type {HTMLInputElement|null} */ (dlg.querySelector('input[name="dia"]')); if (i) i.value = qual === 'ontem' ? somarDias(HOJE, -1) : HOJE; marcarDias(); }
});
dlg.addEventListener('change', (ev) => {
  const t = /** @type {HTMLInputElement} */ (ev.target);
  if (t.name === 'dia') marcarDias();
  if (t.name === 'tipo') {
    const caixa = document.getElementById('f-cats'); if (caixa) caixa.innerHTML = chipsAssunto(t.value);
    for (const x of dlg.querySelectorAll('.so-saida')) /** @type {HTMLElement} */ (x).hidden = t.value !== 'saida';
  }
  if (t.name === 'pago') { const pc = /** @type {HTMLElement|null} */ (dlg.querySelector('.f-parc')); if (pc) pc.hidden = t.value === 'conta'; }
  if (t.name === 'categoria') { const n = /** @type {HTMLInputElement|null} */ (dlg.querySelector('input[name="catNova"]')); if (n) n.value = ''; }
});
dlg.addEventListener('input', (ev) => {
  const t = /** @type {HTMLInputElement} */ (ev.target);
  if (t.name === 'catNova' && t.value) for (const x of dlg.querySelectorAll('input[name="categoria"]')) /** @type {HTMLInputElement} */ (x).checked = false;
});
function marcarDias() {
  const v = /** @type {HTMLInputElement|null} */ (dlg.querySelector('input[name="dia"]'))?.value;
  for (const b of dlg.querySelectorAll('[data-dia]')) b.classList.toggle('on', v === (b.getAttribute('data-dia') === 'ontem' ? somarDias(HOJE, -1) : HOJE));
}

/** Escolha em botão (rádio com cara de botão). @param {string} n @param {string} v @param {string} t @param {boolean} on */
const opcao = (n, v, t, on) => `<label class="chip"><input type="radio" name="${n}" value="${esc(v)}"${on ? ' checked' : ''}>${esc(t)}</label>`;
/** Valor para o campo: "12,50" (sem R$; nunca escondido, é o próprio campo). @param {number} [c] */
const noCampo = (c) => (c ? fmt(c).replace(/^R\$\s?/, '') : '');
/** O dia: Hoje, Ontem ou a data. @param {string} dia @param {string} [legenda] */
const campoDia = (dia, legenda = 'Quando') => `<fieldset class="f-grupo"><legend>${legenda}</legend><div class="chips f-dias">
  <button type="button" class="chip" data-dia="hoje">Hoje</button><button type="button" class="chip" data-dia="ontem">Ontem</button>
  <input class="f-in f-data" type="date" name="dia" value="${dia}" max="${HOJE}" aria-label="Outro dia"></div></fieldset>`;
/** De quem (só quando a casa tem pessoas). @param {string} atual @param {string} [legenda] */
const campoQuem = (atual, legenda = 'De quem') => (estTodo.membros.length ? `<fieldset class="f-grupo"><legend>${legenda}</legend><div class="chips">${[...estTodo.membros.map((m) => [m.id, m.nome]), ['casa', 'Da casa']].map(([v, t]) => opcao('quem', v, t, atual === v)).join('')}</div></fieldset>` : '');
/** @param {FormData} d */
const quemDaFolha = (d) => { const q = String(d.get('quem') ?? 'casa'); return estTodo.membros.some((m) => m.id === q) ? q : undefined; };
/** @param {FormData} d */
const diaDaFolha = (d) => { const v = String(d.get('dia') ?? ''); return /^\d{4}-\d{2}-\d{2}$/.test(v) && v <= HOJE ? v : null; };
/** Os assuntos que a pessoa mais usa (120 dias), para um toque. Sem histórico, os comuns. @param {string} tipo */
function assuntosDe(tipo) {
  const desde = somarDias(HOJE, -120); const n = new Map();
  for (const l of estTodo.lancamentos) if (l.tipo === tipo && l.categoria && (l.natureza ?? 'consumo') === 'consumo' && !l.fixa && l.dia >= desde) n.set(l.categoria, (n.get(l.categoria) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([c]) => /** @type {string} */ (c));
}
/** @param {string} tipo @param {string} [atual] */
function chipsAssunto(tipo, atual) {
  // Os mais usados primeiro; com pouco histórico, os comuns completam (até 8), para não sobrar um botão só.
  const comuns = tipo === 'entrada' ? ['Salário', 'Trabalho', 'Venda', 'Presente'] : ['Mercado', 'Alimentação', 'Transporte', 'Moradia', 'Saúde', 'Lazer'];
  let lista = [...new Set([...assuntosDe(tipo), ...comuns])].slice(0, 8);
  if (atual && !lista.includes(atual)) lista = [atual, ...lista];
  return lista.map((c) => opcao('categoria', c, c, c === atual)).join('');
}
const peNovo = (/** @type {string} */ ok) => `<button class="b-prim" type="submit" value="ok">${ok}</button><button class="b-sec" type="button" data-fechar>Cancelar</button>`;
const peEditar = (/** @type {string} */ ok, /** @type {string} */ apagar) => `<button class="b-prim" type="submit" value="ok">${ok}</button><button class="b-sec perigo" type="submit" value="apagar">${apagar}</button>`;

/** Anotar (sem l) ou corrigir (com l). @param {import('../nucleo/calculo.js').Lancamento} [l] */
function folhaLanc(l) {
  if (l && (l.emprestimo || (l.natureza ?? 'consumo') !== 'consumo')) {
    return abrirFolha('Registro', `<p class="f-texto"><b>${esc(descricao(l))}</b> · ${formatar(l.valor)} · ${comAno(l.dia)}</p>
      <p class="f-texto">${l.emprestimo ? 'Este registro é de um empréstimo. Para mudar, abra a pessoa em <a href="#/pessoas">Pessoas</a>.' : 'Este registro o Prumo fez sozinho (caixinha, fatura ou acerto com o banco). Para mudar, apague e anote de novo.'}</p>`,
    l.emprestimo ? '<button class="b-prim" type="button" data-fechar>Entendi</button>' : peEditar('Fechar', 'Apagar'),
    async (_d, b) => { if (b === 'apagar') await gravar(A.apagar(cx, 'lancamento', l.id), 'Registro apagado', () => A.restaurar(cx, 'lancamento', l.id)); });
  }
  const fixa = l?.fixa ? estTodo.fixas.find((f) => f.id === l.fixa) ?? { nome: l.categoria ?? 'Conta' } : null;
  const tipo = l?.tipo ?? 'saida';
  const todos = [...new Set(estTodo.lancamentos.map((x) => x.categoria).filter(Boolean))].sort();
  const corpo = `${fixa ? `<p class="f-texto">Pagamento da conta <b>${esc(fixa.nome)}</b>.</p>`
      : `<div class="seg" role="radiogroup" aria-label="Saiu ou entrou">${opcao('tipo', 'saida', 'Saiu', tipo === 'saida')}${opcao('tipo', 'entrada', 'Entrou', tipo === 'entrada')}</div>`}
    <label class="f-valor"><span>R$</span><input name="valor" inputmode="decimal" placeholder="0,00" value="${noCampo(l?.valor)}" aria-label="Valor" data-foco></label>
    ${fixa ? '' : `<fieldset class="f-grupo"><legend>Assunto</legend><div class="chips" id="f-cats">${chipsAssunto(tipo, l?.categoria)}</div>
      <input class="f-in" name="catNova" list="f-catlist" maxlength="40" placeholder="Outro assunto" aria-label="Outro assunto"><datalist id="f-catlist">${todos.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></fieldset>`}
    <label class="f-campo"><span>O que foi <small>(se quiser)</small></span><input class="f-in" name="nota" maxlength="120" value="${esc(l?.nota ?? '')}" placeholder="Ex.: pão e leite"></label>
    ${campoDia(l?.dia ?? HOJE)}
    ${campoQuem(l ? quemDe(l) : (quemAgora() ?? 'casa'))}
    ${estTodo.cartoes.length && !fixa ? `<fieldset class="f-grupo so-saida"${tipo === 'saida' ? '' : ' hidden'}><legend>Pago com</legend><div class="chips">${opcao('pago', 'conta', 'Dinheiro ou conta', !l?.cartao)}${estTodo.cartoes.map((c) => opcao('pago', c.id, c.nome, l?.cartao === c.id)).join('')}</div>
      <label class="f-campo f-parc"${l?.cartao ? '' : ' hidden'}><span>Parcelas</span><select class="f-in" name="parcelas">${Array.from({ length: 12 }, (_, i) => i + 1).map((n) => `<option value="${n}"${(l?.parcelas ?? 1) === n ? ' selected' : ''}>${n === 1 ? 'À vista' : `${n}×`}</option>`).join('')}</select></label></fieldset>` : ''}`;
  abrirFolha(l ? 'Corrigir registro' : 'Anotar', corpo, l ? peEditar('Salvar correção', 'Apagar') : peNovo('Anotar'), async (d, botao) => {
    if (botao === 'apagar' && l) { await gravar(A.apagar(cx, 'lancamento', l.id), 'Registro apagado', () => A.restaurar(cx, 'lancamento', l.id)); return; }
    const valor = lerValor(String(d.get('valor') ?? ''));
    if (!valor || valor <= 0) return faltaNaFolha('Falta o valor. Exemplo: 12,50', 'valor');
    const dia = diaDaFolha(d); if (!dia) return faltaNaFolha('Escolha um dia até hoje', 'dia');
    const tipoN = /** @type {'entrada'|'saida'} */ (fixa ? 'saida' : String(d.get('tipo') ?? 'saida'));
    const categoria = fixa ? undefined : (String(d.get('catNova') ?? '').trim() || String(d.get('categoria') ?? '')).slice(0, 40) || undefined;
    const nota = String(d.get('nota') ?? '').trim().slice(0, 120) || undefined;
    const quem = estTodo.membros.length ? quemDaFolha(d) : l?.quem ?? quemAgora() ?? undefined;
    const pago = tipoN === 'saida' ? String(d.get('pago') ?? 'conta') : 'conta';
    const cartao = pago !== 'conta' && estTodo.cartoes.some((c) => c.id === pago) ? pago : undefined;
    const parcelas = cartao ? Number(d.get('parcelas') ?? 1) : 1;
    if (!l) {
      const quando2 = dia === HOJE ? '' : ` em ${comAno(dia)}`;
      await gravar(A.lancar(cx, { tipo: tipoN, valor, dia, categoria, nota, cartao, parcelas: parcelas > 1 ? parcelas : undefined, quem: quem ?? undefined }),
        `${tipoN === 'entrada' ? `Entrada de ${formatar(valor)} anotada` : `Gasto de ${formatar(valor)} anotado`}${quando2}`);
      return;
    }
    /** @type {Record<string, unknown>} */
    const novo = fixa ? { valor, dia, nota: nota ?? null, quem: quem ?? null }
      : { tipo: tipoN, valor, dia, categoria: categoria ?? null, nota: nota ?? null, quem: quem ?? null, cartao: cartao ?? null, parcelas: parcelas > 1 ? parcelas : null };
    const antes = Object.fromEntries(Object.keys(novo).map((k) => [k, /** @type {any} */ (l)[k] ?? null]));
    if (Object.keys(novo).every((k) => novo[k] === antes[k])) return;
    await gravar(A.mudar(cx, 'lancamento', l.id, novo), 'Registro corrigido', () => A.mudar(cx, 'lancamento', l.id, antes));
  });
}

/** Conta fixa nova (sem f) ou mudar uma. @param {any} [f] */
function folhaFixa(f) {
  const quem = f?.quem && estTodo.membros.some((m) => m.id === f.quem) ? f.quem : 'casa';
  const corpo = `<label class="f-campo"><span>Nome da conta</span><input class="f-in" name="nome" maxlength="40" value="${esc(f?.nome ?? '')}" placeholder="Ex.: Aluguel, Luz, Internet" data-foco></label>
    <label class="f-valor"><span>R$</span><input name="valor" inputmode="decimal" placeholder="0,00" value="${noCampo(f?.valor)}" aria-label="Valor por mês"></label>
    <label class="f-campo"><span>Vence todo dia</span><input class="f-in f-curto" name="dia" inputmode="numeric" maxlength="2" value="${f?.diaVence ?? ''}" placeholder="10" aria-label="Dia do vencimento"></label>
    ${campoQuem(quem, 'De quem é a conta')}
    <p class="f-texto f-dica">${f ? 'O valor novo vale daqui para a frente. O que já foi pago fica como está.' : 'Entra no "Falta pagar" e já sai do que sobrou no mês, antes de você pagar.'}</p>`;
  abrirFolha(f ? 'Mudar conta fixa' : 'Nova conta fixa', corpo, f ? peEditar('Salvar', 'Apagar conta') : peNovo('Adicionar conta'), async (d, botao) => {
    if (botao === 'apagar' && f) { await gravar(A.apagar(cx, 'fixa', f.id), `Conta ${f.nome} apagada. Os pagamentos antigos ficam no histórico`, () => A.restaurar(cx, 'fixa', f.id)); return; }
    const nome = String(d.get('nome') ?? '').trim().slice(0, 40);
    if (!nome) return faltaNaFolha('Falta o nome da conta', 'nome');
    const valor = lerValor(String(d.get('valor') ?? ''));
    if (!valor || valor <= 0) return faltaNaFolha('Falta o valor por mês', 'valor');
    const dia = Number(d.get('dia'));
    if (!Number.isInteger(dia) || dia < 1 || dia > 31) return faltaNaFolha('O dia do vencimento vai de 1 a 31', 'dia');
    const q = quemDaFolha(d);
    if (!f) { await gravar(A.fixa(cx, { nome, valor, diaVence: dia, quem: q }), `Conta ${nome} adicionada: ${formatar(valor)} todo dia ${dia}`); return; }
    const novo = { nome, valor, diaVence: dia, quem: q ?? null };
    const antes = { nome: f.nome, valor: f.valor, diaVence: f.diaVence, quem: f.quem ?? null };
    if (novo.nome === antes.nome && novo.valor === antes.valor && novo.diaVence === antes.diaVence && novo.quem === antes.quem) return;
    await gravar(A.mudar(cx, 'fixa', f.id, novo), `Conta ${nome} mudada`, () => A.mudar(cx, 'fixa', f.id, antes));
  });
}

/** O movimento de dinheiro que nasceu junto com o empréstimo (a saída de "emprestei", a entrada de "peguei"). @param {any} e */
const movDoEmp = (e) => estTodo.lancamentos.find((l) => l.emprestimo === e.id && l.dia === e.dia && l.tipo === (e.direcao === 'emprestei' ? 'saida' : 'entrada'));
/** Emprestei / peguei (novo) ou mudar um. @param {'emprestei'|'peguei'} dir @param {any} [e] */
function folhaEmp(dir, e) {
  const eu = dir === 'emprestei';
  const nomes = [...new Set(estTodo.emprestimos.map((x) => x.pessoa))].sort();
  const corpo = `<label class="f-campo"><span>${eu ? 'Para quem' : 'De quem'}</span><input class="f-in" name="pessoa" list="f-pessoas" maxlength="40" value="${esc(e?.pessoa ?? '')}" placeholder="Nome da pessoa" data-foco><datalist id="f-pessoas">${nomes.map((n) => `<option value="${esc(n)}">`).join('')}</datalist></label>
    <label class="f-valor"><span>R$</span><input name="valor" inputmode="decimal" placeholder="0,00" value="${noCampo(e?.valor)}" aria-label="Valor"></label>
    ${e ? '' : campoDia(HOJE)}
    <label class="f-campo"><span>Combinado para <small>(se tiver data)</small></span><input class="f-in f-data" type="date" name="prometido" value="${e?.prometidoPara ?? ''}" aria-label="Data combinada para devolver"></label>
    ${e ? '' : campoQuem(quemAgora() ?? 'casa', eu ? 'Saiu do dinheiro de' : 'Entrou no dinheiro de')}
    <p class="f-texto f-dica">${eu ? 'Sai do que sobrou hoje, mas não come o limite do dia: é dinheiro que deve voltar. Quando voltar, entra.' : 'Entra no que sobrou, e o que falta devolver conta como conta a pagar.'}</p>`;
  abrirFolha(e ? `Mudar: ${e.pessoa}` : eu ? 'Emprestei' : 'Peguei emprestado', corpo, e ? peEditar('Salvar', 'Apagar empréstimo') : peNovo('Anotar'), async (d, botao) => {
    const todosLancs = e ? estTodo.lancamentos.filter((l) => l.emprestimo === e.id) : [];
    if (botao === 'apagar' && e) {
      await gravar([...A.apagar(cx, 'emprestimo', e.id), ...todosLancs.flatMap((l) => A.apagar(cx, 'lancamento', l.id))], `Empréstimo de ${e.pessoa} apagado`,
        () => [...A.restaurar(cx, 'emprestimo', e.id), ...todosLancs.flatMap((l) => A.restaurar(cx, 'lancamento', l.id))]);
      return;
    }
    const pessoa = String(d.get('pessoa') ?? '').trim().slice(0, 40);
    if (!pessoa) return faltaNaFolha('Falta o nome da pessoa', 'pessoa');
    const valor = lerValor(String(d.get('valor') ?? ''));
    if (!valor || valor <= 0) return faltaNaFolha('Falta o valor', 'valor');
    const prom = String(d.get('prometido') ?? '');
    const prometidoPara = /^\d{4}-\d{2}-\d{2}$/.test(prom) ? prom : undefined;
    if (!e) {
      const dia = diaDaFolha(d); if (!dia) return faltaNaFolha('Escolha um dia até hoje', 'dia');
      await gravar(A.emprestimo(cx, { direcao: dir, pessoa, valor, dia, prometidoPara, quem: estTodo.membros.length ? quemDaFolha(d) : quemAgora() }),
        eu ? `Emprestei ${formatar(valor)} para ${pessoa}` : `Peguei ${formatar(valor)} com ${pessoa}`);
      return;
    }
    const devolvido = e.valor - faltaDoEmprestimo(e, estTodo.lancamentos);
    if (valor < devolvido) return faltaNaFolha(`Já voltaram ${formatar(devolvido)}: o valor não pode ser menor`, 'valor');
    const mov = movDoEmp(e);
    const novo = { pessoa, valor, prometidoPara: prometidoPara ?? null };
    const antes = { pessoa: e.pessoa, valor: e.valor, prometidoPara: e.prometidoPara ?? null };
    if (novo.pessoa === antes.pessoa && novo.valor === antes.valor && novo.prometidoPara === antes.prometidoPara) return;
    await gravar([...A.mudar(cx, 'emprestimo', e.id, novo), ...(mov && valor !== e.valor ? A.mudar(cx, 'lancamento', mov.id, { valor }) : [])], `Empréstimo de ${pessoa} mudado`,
      () => [...A.mudar(cx, 'emprestimo', e.id, antes), ...(mov && valor !== e.valor ? A.mudar(cx, 'lancamento', mov.id, { valor: e.valor }) : [])]);
  });
}
/** Recebi (de quem me devia) ou devolvi (a quem eu devia), parcial ou tudo. @param {any} e */
function folhaDevolucao(e) {
  const eu = e.direcao === 'emprestei';
  const falta = faltaDoEmprestimo(e, estTodo.lancamentos);
  const corpo = `<p class="f-texto">${eu ? `${esc(e.pessoa)} ainda te deve` : `Você ainda deve a ${esc(e.pessoa)}`} <b>${formatar(falta)}</b>. Se foi só uma parte, mude o valor.</p>
    <label class="f-valor"><span>R$</span><input name="valor" inputmode="decimal" value="${noCampo(falta)}" aria-label="Valor" data-foco></label>
    ${campoDia(HOJE)}`;
  abrirFolha(eu ? `Recebi de ${e.pessoa}` : `Devolvi para ${e.pessoa}`, corpo, peNovo('Anotar'), async (d) => {
    const valor = lerValor(String(d.get('valor') ?? ''));
    if (!valor || valor <= 0) return faltaNaFolha('Falta o valor', 'valor');
    if (valor > falta) return faltaNaFolha(`Falta só ${formatar(falta)}`, 'valor');
    const dia = diaDaFolha(d); if (!dia) return faltaNaFolha('Escolha um dia até hoje', 'dia');
    await gravar(A.devolucao(cx, { id: e.id, direcao: e.direcao, quem: e.quem }, { valor, dia }),
      eu ? `${e.pessoa} devolveu ${formatar(valor)}${valor === falta ? '. Quitado' : ''}` : `Você devolveu ${formatar(valor)} para ${e.pessoa}${valor === falta ? '. Quitado' : ''}`);
  });
}

/* O botão + (barra de baixo no celular, topo da lateral no PC) e o olho do topo. */
document.getElementById('mais')?.addEventListener('click', () => folhaLanc());
const botaoOlho = /** @type {HTMLElement} */ (document.getElementById('olho'));
/** @param {boolean} sim */
async function esconder(sim) {
  OCULTO = sim; localStorage.setItem('prumo.oculto', sim ? '1' : '0');
  botaoOlho.setAttribute('aria-pressed', String(sim)); botaoOlho.setAttribute('aria-label', sim ? 'Mostrar os valores' : 'Esconder os valores');
  await desenhar();
}
botaoOlho.addEventListener('click', () => esconder(!OCULTO));
botaoOlho.setAttribute('aria-pressed', String(OCULTO));
/* No celular (e fora do Histórico no PC), tocar num registro abre a folha de corrigir. No Histórico do PC, o toque mostra o detalhe ao lado. */
const estreito = matchMedia('(max-width: 860px)');
app.addEventListener('click', (ev) => {
  const a = /** @type {HTMLElement} */ (ev.target).closest('a[data-lanc]');
  if (!a || (rota().nome === 'historico' && !estreito.matches)) return;
  const l = estTodo.lancamentos.find((x) => x.id === a.getAttribute('data-lanc'));
  if (!l) return;
  ev.preventDefault(); ev.stopImmediatePropagation(); folhaLanc(l);
}, true);

/* ───────────── gravar + desfazer ───────────── */
const aviso = /** @type {HTMLElement} */ (document.getElementById('aviso'));
/** @type {() => import('../dados/eventos.js').Evento[]} */
let desfazer = () => [];
let tempo = 0;
/**
 * @param {import('../dados/eventos.js').Evento[]} evs
 * @param {string} texto
 * @param {() => import('../dados/eventos.js').Evento[]} [volta] o gesto contrário; por padrão, apagar o que nasceu
 */
async function gravar(evs, texto, volta) {
  await armazem.adicionar(evs);
  desfazer = volta ?? (() => evs.flatMap((e) => A.apagar(cx, e.entidade, e.alvo)));
  /** @type {HTMLElement} */ (document.getElementById('aviso-texto')).textContent = texto;
  aviso.hidden = false;
  clearTimeout(tempo); tempo = window.setTimeout(() => { aviso.hidden = true; }, 7000);
  await desenhar();
}
document.getElementById('desfazer')?.addEventListener('click', async () => {
  await armazem.adicionar(desfazer()); desfazer = () => [];
  aviso.hidden = true; await desenhar();
});

/* ───────────── tema ───────────── */
const botaoTema = /** @type {HTMLElement} */ (document.getElementById('tema'));
function rotuloTema() { /** @type {HTMLElement} */ (botaoTema.querySelector('span')).textContent = document.documentElement.dataset.tema === 'escuro' ? 'Tema claro' : 'Tema escuro'; }
botaoTema.addEventListener('click', () => {
  const t = document.documentElement.dataset.tema === 'escuro' ? 'claro' : 'escuro';
  document.documentElement.dataset.tema = t; localStorage.setItem('prumo.tema', t); rotuloTema();
});
rotuloTema();

/** @type {HTMLElement} */ (document.getElementById('data-hoje')).textContent = `${semana(HOJE)}, ${partes(HOJE).d} de ${mesNome(HOJE)}`;
if (DEMO) {
  /** @type {HTMLElement} */ (document.getElementById('casa-nome')).textContent = 'Casa de exemplo';
  /** @type {HTMLElement} */ (document.getElementById('casa-sub')).textContent = 'dados inventados';
}
window.addEventListener('hashchange', desenhar);
// Instalar e abrir sem internet: no endereço publicado (https) e no endereço fixo do PC (servir.mjs, porta 5180).
// Nas provas (porta aleatória) não, para não guardar código velho.
if ((location.protocol === 'https:' || location.host === '127.0.0.1:5180') && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
// Pede ao navegador para não apagar os dados sozinho quando o aparelho ficar sem espaço.
if (!DEMO) navigator.storage?.persist?.().catch(() => {});
await desenhar();
