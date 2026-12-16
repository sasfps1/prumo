// Prumo: abre sem internet. Guarda a casca do app no aparelho; os DADOS nunca passam por aqui (moram no IndexedDB).
// Ao publicar uma versão nova, subir VERSAO: o aparelho baixa a casca nova e apaga a velha.
const VERSAO = 'prumo-4';
const CASCA = [
  './', 'index.html', 'estilo.css', 'manifest.webmanifest', 'icone.svg', 'icone-192.png', 'icone-512.png',
  'src/ui/app.js', 'src/ui/demo.js',
  'src/dados/acoes.js', 'src/dados/eventos.js', 'src/dados/importar-vero.js', 'src/dados/navegador.js', 'src/dados/relogio.js', 'src/dados/sincronia.js',
  'src/nucleo/calculo.js', 'src/nucleo/datas.js', 'src/nucleo/dinheiro.js', 'src/nucleo/frase.js',
];

self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(VERSAO).then((c) => c.addAll(CASCA)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Rede primeiro (para pegar a versão nova assim que publicada); sem rede, a cópia guardada.
self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  ev.respondWith(
    fetch(req)
      .then((r) => { if (r.ok) { const copia = r.clone(); caches.open(VERSAO).then((c) => c.put(req, copia)); } return r; })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r ?? caches.match('index.html'))),
  );
});
