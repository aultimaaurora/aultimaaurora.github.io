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

  /* bestiário: cada monstro derrotado é anotado; marcas de 10, 50 e 200 dão ouro e XP */
  var MARCAS = [10, 50, 200], ESTRELAS = ['Caçador', 'Perito', 'Mestre'];
  G.bus.on('kill', function (k) {
    var s = G.state, d = s && G.data.monsters[k.id];
    if (!d || k.semPremio) return;
    if (!s.bestiario) s.bestiario = {};
    var n = s.bestiario[k.id] = (s.bestiario[k.id] || 0) + 1, i = MARCAS.indexOf(n);
    if (n === 1 && !k.boss) G.bus.emit('toast', '📖 Novo no Bestiário: ' + d.name);
    if (i < 0) return;
    var ouro = [60, 200, 600][i];
    premio(ouro);
    G.prog.addXp([30, 120, 400][i]);
    G.sound.play('mission');
    setTimeout(function () { faixa(ESTRELAS[i].toUpperCase() + ' DE ' + d.name.toUpperCase(), '+' + ouro + ' de ouro e XP bônus', 'regiao'); }, 500);
  });
  G.rpg = { init: function () { G.ui.addPanel('bestiario', '📖 Bestiário', function (c) {
    var s = G.state, vistos = s.bestiario || {}, todos = Object.keys(G.data.monsters);
    var achados = todos.filter(function (id) { return vistos[id]; });
    c.textContent = '';
    el('div', 'card gold', 'Descobertos: ' + achados.length + ' de ' + todos.length + ' · marcas em 10, 50 e 200 derrotas', c);
    todos.forEach(function (id) {
      var d = G.data.monsters[id], n = vistos[id] || 0;
      var card = el('div', 'card bicho' + (n ? '' : ' oculto'), null, c);
      el('h3', null, n ? (d.boss ? '👑 ' : '') + d.name : '???', card);
      if (!n) { el('p', null, 'Ainda não descoberto.', card); return; }
      var feitas = MARCAS.filter(function (m) { return n >= m; }).length, prox = MARCAS[feitas];
      el('p', null, '❤️ ' + d.hp + ' · Derrotados: ' + n + (d.boss || !prox ? '' : ' / ' + prox), card);
      if (!d.boss) el('p', 'estrelas', '★★★'.slice(0, feitas) + '☆☆☆'.slice(0, 3 - feitas), card);
    });
  }); } };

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
