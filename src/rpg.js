/* rpg.js: tutorial dos primeiros passos, chefe derrotado, descobertas e títulos */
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

  G.bus.on('kill', function (k) {
    if (G.state && !k.semPremio && k.boss) { G.sound.play('mission'); faixa('CHEFE DERROTADO!', 'Sua lenda cresce', 'chefe'); }
  });

  /* primeira visita a cada região */
  G.bus.on('map', function () {
    var s = G.state;
    if (!s) return;
    var id = s.mapId, m = G.data.maps[id], a = G.data.lore.areas[id];
    if (!m || !a || m.route || m.lair || m.livre || id === 'vila' || id === 'arena' || id === 'evento' || s.flags['desc_' + id]) return;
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
  /* vida baixa: a borda da tela pulsa em vermelho */
  var perigo = null;
  setInterval(function () {
    var s = G.state, on = !!(s && s.hp > 0 && s.hp < s.maxHp * 0.3 && document.querySelector('.hud'));
    if (on && !perigo) perigo = el('div', 'perigo', null, document.getElementById('app'));
    else if (!on && perigo) { perigo.remove(); perigo = null; }
  }, 400);

  /* presente do dia: entrar em dias seguidos aumenta o prêmio (até o 7º) */
  function presente() {
    var s = G.state;
    if (!s || !document.querySelector('.hud') || document.querySelector('.dialog, .cinema, .tutorial, .faixa, .layer') || (G.cut && G.cut.cam())) return;
    if (s.inventory && s.inventory.pocao) { s.inventory.potion = (s.inventory.potion || 0) + s.inventory.pocao; delete s.inventory.pocao; G.save(); } /* poções gravadas com o nome errado */
    var d = new Date(), dia = hoje();
    if (s.diario && s.diario.dia === dia) return;
    d.setDate(d.getDate() - 1);
    var ontem = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
    var seq = s.diario && s.diario.dia === ontem ? Math.min(7, s.diario.seq + 1) : 1, ouro = 40 * seq + 8 * s.level;
    s.diario = { dia: dia, seq: seq };
    s.inventory = s.inventory || {};
    s.inventory.potion = (s.inventory.potion || 0) + (seq === 7 ? 3 : 1);
    premio(ouro);
    G.sound.play('chest');
    faixa('PRESENTE DO DIA ' + seq + ' DE 7', '+' + ouro + ' de ouro e ' + (seq === 7 ? '3 poções' : '1 poção'), 'regiao');
    G.save();
  }
  setInterval(presente, 5000);

  G.rpg = { init: function () { G.livre.init(); G.ui.addPanel('contratos', '📜 Contratos', painelContratos); G.ui.addPanel('bestiario', '📖 Bestiário', function (c) {
    var s = G.state, vistos = s.bestiario || {}, todos = Object.keys(G.data.monsters);
    var achados = todos.filter(function (id) { return vistos[id]; });
    c.textContent = '';
    el('div', 'card gold', 'Descobertos: ' + achados.length + ' de ' + todos.length + ' · marcas em 10, 50 e 200 derrotas', c);
    todos.forEach(function (id) {
      var d = G.data.monsters[id], n = vistos[id] || 0;
      var card = el('div', 'card bicho' + (n ? '' : ' oculto'), null, c);
      var foto = G.render.retrato(id);
      if (foto) el('img', 'retrato', null, card).src = foto;
      el('h3', null, n ? (d.boss ? '👑 ' : '') + d.name : '???', card);
      if (!n) { el('p', null, 'Ainda não descoberto.', card); return; }
      var feitas = MARCAS.filter(function (m) { return n >= m; }).length, prox = MARCAS[feitas];
      el('p', null, '❤️ ' + d.hp + ' · Derrotados: ' + n + (d.boss || !prox ? '' : ' / ' + prox), card);
      if (!d.boss) el('p', 'estrelas', '★★★'.slice(0, feitas) + '☆☆☆'.slice(0, 3 - feitas), card);
    });
  }); } };

  /* contratos do dia: três tarefas que mudam à meia-noite */
  function hoje() { var d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  var TIPOS = { caca: ['⚔️', 'Caçada', 'Derrote {n} monstros'], tipos: ['🐾', 'Variedade', 'Derrote {n} tipos diferentes de monstro'], chefe: ['👑', 'Desafio', 'Faça {n} ataques com poder ou arma'] };
  function contratos() {
    var s = G.state;
    if (!s.contratos || s.contratos.dia !== hoje()) {
      var n = new Date().getDate();
      s.contratos = { dia: hoje(), lista: [{ t: 'caca', n: 15 + (n % 3) * 5, f: 0 }, { t: 'tipos', n: 3, f: 0 }, { t: 'chefe', n: 40 + (n % 4) * 10, f: 0 }] };
    }
    /* contrato de um tipo que não existe mais (salvo antes) vira Variedade */
    s.contratos.lista.forEach(function (q) { if (!TIPOS[q.t]) { q.t = 'tipos'; q.n = 3; q.f = 0; q.pago = false; } });
    return s.contratos.lista;
  }
  function andar(tipo, valor, maximo) {
    if (!G.state) return;
    contratos().forEach(function (q) {
      if (q.t !== tipo || q.f >= q.n) return;
      q.f = Math.min(q.n, maximo ? Math.max(q.f, valor) : q.f + valor);
      if (q.f === q.n) { G.sound.play('mission'); faixa('CONTRATO CUMPRIDO', 'Pegue o prêmio no menu, em Contratos', 'regiao'); }
    });
  }
  G.bus.on('kill', function (k) {
    if (!G.state || k.semPremio) return;
    andar('caca', 1);
    contratos().forEach(function (q) {
      if (q.t !== 'tipos') return;
      q.vistos = q.vistos || {};
      if (!q.vistos[k.id]) { q.vistos[k.id] = 1; andar('tipos', 1); }
    });
  });
  G.bus.on('cast', function (e) { if (e.x == null) andar('chefe', 1); });
  function painelContratos(c) {
    var s = G.state;
    c.textContent = '';
    el('div', 'card gold', '📜 Contratos de hoje. Amanhã chegam outros.', c);
    contratos().forEach(function (q) {
      var tp = TIPOS[q.t], ouro = 80 + s.level * 12, xp = 30 + s.level * 8;
      var card = el('div', 'card contrato', null, c);
      el('h3', null, tp[0] + ' ' + tp[1], card);
      el('p', null, tp[2].replace('{n}', q.n), card);
      var barra = el('div', 'barra', null, card);
      el('i', null, null, barra).style.width = Math.round(q.f / q.n * 100) + '%';
      el('p', null, q.f + ' / ' + q.n + ' · 🪙 ' + ouro + ' · ' + xp + ' XP', card);
      var b = el('button', 'btn', q.pago ? 'Recebido ✔' : 'Receber', card);
      b.disabled = q.pago || q.f < q.n;
      b.onclick = function () {
        if (q.pago || q.f < q.n) return;
        q.pago = true; premio(ouro); G.prog.addXp(xp); G.sound.play('chest'); G.save(); painelContratos(c);
      };
    });
  }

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
