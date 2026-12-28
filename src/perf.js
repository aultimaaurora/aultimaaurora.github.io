/* perf.js: ajusta a qualidade sozinho para o jogo ficar liso em qualquer celular */
(function () {
  'use strict';
  var G = window.G, KEY = 'aurora.qualidade3', MODO = 'aurora.graficos';
  /* res = resolução máxima do 3D; parts = detalhes e partículas; luz = véu de sol e bordas */
  var NIVEIS = [{ res: 1, parts: 0.25 }, { res: 1.25, parts: 0.35 }, { res: 1.5, parts: 0.55 },
    { res: 2, parts: 0.8, luz: true }, { res: 2, parts: 1, luz: true }, { res: 2, parts: 1.4, luz: true }];
  var FIXOS = { leve: 0, medio: 2, alto: 4 };
  var android = /Android/i.test(navigator.userAgent), modo = 'auto';
  var nivel = android ? 2 : 4, antes = 0, soma = 0, n = 0, menor = 17, pausa = 2, bons = 0;
  try {
    var m = localStorage.getItem(MODO); if (m in FIXOS) modo = m;
    var salvo = parseInt(localStorage.getItem(KEY), 10); if (salvo >= 0 && salvo < NIVEIS.length) nivel = salvo;
  } catch (e) { /* padrão */ }
  if (modo !== 'auto') nivel = FIXOS[modo];
  var P = G.perf = { fps: 60, modo: modo };
  /* decididos ao abrir o jogo: serrilhado suave e árvores transparentes custam caro em celular simples */
  P.suave = modo === 'alto' || (modo === 'auto' && !android);
  P.simples = modo === 'leve' || (modo === 'auto' && android);
  if (modo === 'leve') document.documentElement.classList.add('leve');
  P.escolher = function (novo) {
    try { localStorage.setItem(MODO, novo); localStorage.removeItem(KEY); } catch (e) { /* sem armazenamento */ }
    if (G.state) G.save();
    location.reload();
  };
  function aplicar() {
    var q = NIVEIS[nivel];
    P.level = nivel; P.res = q.res; P.parts = q.parts; P.luz = !!q.luz;
    if (modo === 'auto') try { localStorage.setItem(KEY, nivel); } catch (e) { /* sem armazenamento */ }
  }
  /* chamado a cada quadro desenhado */
  P.tick = function () {
    var agora = performance.now(), ms = agora - antes;
    antes = agora;
    if (ms > 250 || document.hidden) return; /* voltou de uma pausa */
    soma += ms; n++;
    if (n < 45) return;
    var media = soma / n;
    soma = n = 0;
    P.fps = Math.round(1000 / media);
    /* o ritmo da tela (60, 90, 120 Hz). Nunca passa de 17 ms: celular lento não pode achar que lentidão é normal */
    menor = Math.min(menor, Math.max(7, media));
    if (modo !== 'auto') return;
    if (pausa > 0) { pausa--; return; }
    if (media > Math.max(21, menor * 1.35) && nivel > 0) { nivel = Math.max(0, nivel - (media > 33 ? 2 : 1)); pausa = 2; bons = -6; aplicar(); }
    else if (media < Math.min(17.8, menor * 1.12) && nivel < NIVEIS.length - 1) { if (++bons >= 5) { nivel++; bons = 0; pausa = 2; aplicar(); } }
    else bons = Math.min(bons, 0);
  };
  aplicar();
})();
