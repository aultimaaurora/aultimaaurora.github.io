/* rpg.js: tutorial dos primeiros passos, combo, chefe derrotado, descobertas e títulos */
(function () {
  'use strict';
  var G = window.G;
  function app() { return document.getElementById('app'); }
  function el(tag, cls, txt, pai) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt) e.textContent = txt; if (pai) pai.appendChild(e); return e; }
  function faixa(titulo, sub, cls) {
    var velha = app().querySelector('.faixa');
    if (velha) velha.remove();
    var f = el('div', 'faixa ' + (cls || ''), null, app());
    el('b', null, titulo, f);
    if (sub) el('span', null, sub, f);
    setTimeout(function () { f.remove(); }, 2300);
  }
  function premio(ouro) { G.state.gold += ouro; G.bus.emit('stats'); }

  /* combo: derrotas em sequência rendem ouro extra */
  var seguidas = 0, ultima = 0;
  G.bus.on('kill', function (k) {
    if (!G.state || k.semPremio) return;
    var agora = Date.now();
    seguidas = agora - ultima < 6000 ? seguidas + 1 : 1;
    ultima = agora;
    if (k.boss) { G.sound.play('mission'); faixa('CHEFE DERROTADO!', 'Sua lenda cresce', 'chefe'); }
    else if (seguidas === 3 || seguidas % 5 === 0) {
      var bonus = Math.min(100, seguidas * 4);
      premio(bonus);
      faixa('COMBO x' + seguidas, '+' + bonus + ' de ouro', 'combo');
    }
  });
  G.bus.on('death', function () { seguidas = 0; });

  /* primeira visita a cada região */
  G.bus.on('map', function () {
    var s = G.state;
    if (!s) return;
    var id = s.mapId, m = G.data.maps[id], a = G.data.lore.areas[id];
    if (!m || !a || m.route || m.lair || id === 'vila' || id === 'arena' || id === 'evento' || s.flags['desc_' + id]) return;
    s.flags['desc_' + id] = true;
    premio(50);
    setTimeout(function () { faixa('NOVA REGIÃO', a.name + '  ·  +50 de ouro', 'regiao'); }, 900);
  });

  var TITULOS = { 5: 'Aventureiro', 10: 'Caçador de Sombras', 20: 'Guardião', 35: 'Herói de Aurora', 50: 'Campeão', 75: 'Lenda Viva', 100: 'Mito da Última Aurora' };
  G.bus.on('levelup', function (n) {
    if (TITULOS[n]) setTimeout(function () { faixa('NOVO TÍTULO', TITULOS[n], 'chefe'); }, 2000);
  });

  /* tutorial: só para quem está começando */
  var PASSOS = [
    ['🕹️ Andar', 'Arraste o círculo da esquerda para se mover.'],
    ['⚔️ Lutar', 'Toque no botão grande para atacar.'],
    ['✨ Seu objetivo', 'Siga o rastro dourado. O texto no alto diz o que fazer.'],
    ['📖 Menu', 'No MENU ficam a Jornada, a Mochila, os Poderes e os Pets. Boa aventura!']
  ];
  var passo = 0, caixa = null, inicio = null;
  function fim() { if (caixa) caixa.remove(); caixa = null; if (G.state) { G.state.flags.tutorial = true; G.save(); } }
  function avancar() { passo++; if (caixa) caixa.remove(); caixa = null; inicio = null; if (passo >= PASSOS.length) fim(); }
  G.bus.on('cast', function () { if (caixa && passo === 1) avancar(); });
  setInterval(function () {
    var s = G.state, a = app();
    if (!s || !a) return;
    if (s.flags.tutorial || s.level > 2) return;
    var livre = a.querySelector('.controls') && !a.querySelector('.layer, .dialog, .cinema, .creator') && !a.classList.contains('cine');
    if (!livre) { if (caixa) caixa.hidden = true; return; }
    if (!caixa) {
      caixa = el('div', 'card tutorial', null, a);
      el('b', null, PASSOS[passo][0], caixa);
      el('p', null, PASSOS[passo][1], caixa);
      var linha = el('div', 'row', null, caixa);
      el('button', 'btn', passo === PASSOS.length - 1 ? 'Começar!' : 'Entendi', linha).onclick = avancar;
      el('button', 'btn ghost', 'Pular', linha).onclick = fim;
      inicio = { x: s.x, y: s.y };
    }
    caixa.hidden = false;
    if (passo === 0 && Math.hypot(s.x - inicio.x, s.y - inicio.y) > 2.5) avancar();
  }, 400);
})();
