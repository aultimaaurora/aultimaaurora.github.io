/* perf.js: ajusta a qualidade sozinho para o jogo ficar liso em qualquer celular */
(function () {
  'use strict';
  var G = window.G, KEY = 'aurora.qualidade2';
  /* res = resolução máxima do 3D; parts = quantidade de partículas; luz = véu de sol e bordas */
  /* a imagem nunca fica embaçada: primeiro reduz partículas e luzes, a resolução só em último caso */
  var NIVEIS = [{ res: 1.35, parts: 0.3 }, { res: 1.6, parts: 0.45 }, { res: 2, parts: 0.55 },
    { res: 2, parts: 0.8, luz: true }, { res: 2, parts: 1, luz: true }, { res: 2, parts: 1.4, luz: true }];
  var nivel = 4, antes = 0, soma = 0, n = 0, menor = 100, pausa = 2, bons = 0;
  try { var salvo = parseInt(localStorage.getItem(KEY), 10); if (salvo >= 0 && salvo < NIVEIS.length) nivel = salvo; } catch (e) { /* padrão */ }
  var P = G.perf = { fps: 60 };
  function aplicar() {
    var q = NIVEIS[nivel];
    P.level = nivel; P.res = q.res; P.parts = q.parts; P.luz = !!q.luz;
    try { localStorage.setItem(KEY, nivel); } catch (e) { /* sem armazenamento */ }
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
    menor = Math.min(menor, Math.max(7, media)); /* o ritmo da tela (60, 90, 120 Hz) */
    if (pausa > 0) { pausa--; return; }
    if (media > Math.max(18, menor * 1.35) && nivel > 0) { nivel--; pausa = 2; bons = -6; aplicar(); }
    else if (media < Math.min(17.8, menor * 1.12) && nivel < NIVEIS.length - 1) { if (++bons >= 5) { nivel++; bons = 0; pausa = 2; aplicar(); } }
    else bons = Math.min(bons, 0);
  };
  aplicar();
})();
