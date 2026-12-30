/* livre.js: Modo Livre (uma área grande em cada região, com atividades que se renovam) e as bolinhas de aviso do menu */
(function () {
  'use strict';
  var G = window.G, W = 76, H = 56, MX = 38, MY = 28;
  var REGIOES = { campos: 8, floresta: 10, praia: 12, pantano: 14, caverna: 18, neve: 24, vulcao: 30, castelo: 38, torre: 46, ilha: 46, deserto: 60, cristalia: 74, ceu: 86, abismo: 100 };
  var ESPERA = 4 * 60 * 1000;

  function rng(seed) { return function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }
  function criar(id, seed) {
    var base = G.data.maps[id], r = rng(seed), g = [], x, y, n = {}, total = 0;
    base.tiles.forEach(function (l, j) { for (var i = 1; i < l.length - 1; i++) if (j > 0 && j < base.h - 1) { n[l[i]] = (n[l[i]] || 0) + 1; total++; } });
    for (y = 0; y < H; y++) g.push(new Array(W).fill('.'));
    function blob(cx, cy, rad, c) {
      for (var j = -rad; j <= rad; j++) for (var i = -rad; i <= rad; i++) {
        var a = cx + i, b = cy + j;
        if (a > 0 && b > 0 && a < W - 1 && b < H - 1 && i * i + j * j <= rad * rad + r() * rad) g[b][a] = c;
      }
    }
    /* a mesma mistura de árvores, pedras, água e lava da região */
    ['T', 'R', '~', ',', '#', 'L'].forEach(function (c) {
      var quantos = Math.min(70, Math.round((n[c] || 0) / total * W * H / 17));
      for (var k = 0; k < quantos; k++) blob(2 + Math.floor(r() * (W - 4)), 2 + Math.floor(r() * (H - 4)), 1 + Math.floor(r() * 3), c);
    });
    /* clareira no meio e quatro estradas largas até os cantos */
    blob(MX, MY, 6, 'd');
    [[8, 8], [W - 10, 8], [8, H - 10], [W - 10, H - 10]].forEach(function (p) {
      var cx = p[0], cy = p[1];
      blob(cx, cy, 5, '.');
      while (cx !== MX || cy !== MY) {
        if (cx !== MX && (cy === MY || r() < 0.6)) cx += cx < MX ? 1 : -1; else cy += cy < MY ? 1 : -1;
        g[cy][cx] = g[cy][cx + 1] = g[cy + 1][cx] = g[cy + 1][cx + 1] = 'd';
      }
    });
    var borda = base.tiles[0][0];
    for (x = 0; x < W; x++) g[0][x] = g[H - 1][x] = borda;
    for (y = 0; y < H; y++) g[y][0] = g[y][W - 1] = borda;
    var saida = { x: MX, y: MY + 4, to: id, tx: base.start.x, ty: base.start.y, kind: 'trilha' };
    return { w: W, h: H, tiles: g.map(function (l) { return l.join(''); }), start: { x: MX, y: MY }, theme: id, livre: id,
      portals: [saida], npcs: [], chests: [], houses: [], lamps: [[MX - 4, MY - 3], [MX + 5, MY - 3], [MX - 4, MY + 4], [MX + 5, MY + 4]] };
  }

  var LISTA = [];
  Object.keys(REGIOES).forEach(function (id, i) {
    var base = G.data.maps[id], lv = G.data.levels[id];
    if (!base || !lv) return;
    var mobs = (lv.spawns || []).filter(function (s) { var d = G.data.monsters[s.monster]; return d && !d.boss; });
    if (!mobs.length) return;
    var novo = 'livre_' + id, nome = (G.data.lore.areas[id] || {}).name || id;
    G.data.maps[novo] = criar(id, 301 + i * 17);
    G.data.lore.areas[novo] = { name: 'Terras Livres: ' + nome };
    G.data.levels[novo] = { spawns: mobs.map(function (s) { return { monster: s.monster, count: Math.min(12, Math.round(s.count * 1.8)) }; }) };
    LISTA.push({ id: id, mapa: novo, nome: nome, mobs: mobs.map(function (s) { return s.monster; }) });
  });

  /* ---------- atividades ---------- */
  var TIPOS = {
    tesouro: ['🎁', 'Tesouro enterrado', 1], campo: ['🔥', 'Acampamento inimigo', 2.2], fera: ['👹', 'Fera lendária', 3],
    cristais: ['💎', 'Cristais perdidos', 1.6], corrida: ['🔔', 'Corrida dos sinos', 1.8]
  };
  var aqui = null; /* estado da área aberta */

  function S() { return G.state; }
  function dados() { var s = S(); if (!s.livre) s.livre = { feitos: 0, ate: {}, alvo: null }; if (!s.livre.ate) s.livre.ate = {}; return s.livre; }
  function regiao() { var m = S() && G.data.maps[S().mapId]; return m && m.livre ? m.livre : null; }
  function pronta(id, t) { return (dados().ate[id + '.' + t] || 0) <= Date.now(); }
  function avisar(t) { G.bus.emit('toast', t); }

  /* pisos alcançáveis, para nada nascer preso atrás de parede ou água */
  function pisos(map) {
    var visto = {}, fila = [[MX, MY]], i = 0;
    visto[MX + ',' + MY] = 1;
    while (i < fila.length) {
      var c = fila[i++];
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
        var x = c[0] + d[0], y = c[1] + d[1], k = x + ',' + y;
        if (!visto[k] && '.,d'.indexOf((map.tiles[y] || '')[x]) >= 0) { visto[k] = 1; fila.push([x, y]); }
      });
    }
    return fila;
  }
  function lugar(minCentro, usados) {
    var l = aqui.pisos;
    for (var tent = 0; tent < 200; tent++) {
      var c = l[Math.floor(Math.random() * l.length)];
      if (Math.hypot(c[0] - MX, c[1] - MY) >= minCentro - tent / 12 && usados.every(function (u) { return Math.hypot(u.x - c[0], u.y - c[1]) > 6; })) return { x: c[0], y: c[1] };
    }
    return { x: l[l.length - 1][0], y: l[l.length - 1][1] };
  }
  function montar() {
    var id = regiao();
    if (!id) { aqui = null; return null; }
    if (aqui && aqui.mapa === S().mapId) return aqui;
    aqui = { mapa: S().mapId, id: id, pisos: pisos(G.data.maps[S().mapId]), at: {}, inimigos: {}, cristais: [], corrida: null };
    var usados = [];
    Object.keys(TIPOS).forEach(function (t) { var p = lugar(t === 'fera' ? 24 : 15, usados); aqui.at[t] = p; usados.push(p); });
    return aqui;
  }

  function premio(t) {
    var s = S(), d = dados(), peso = TIPOS[t][2], nivel = Math.min(s.level, REGIOES[aqui.id] + 5);
    var ouro = Math.round((30 + nivel * 5) * peso), xp = Math.round((12 + nivel * 4) * peso);
    d.ate[aqui.id + '.' + t] = Date.now() + ESPERA;
    d.feitos++;
    if (d.alvo === t) d.alvo = null;
    var selo = d.feitos % 5 === 0;
    if (selo) ouro += 100 + nivel * 15;
    s.gold += ouro;
    G.prog.addXp(xp);
    if (t === 'tesouro' || t === 'fera') G.prog.addItem('potion', t === 'fera' ? 2 : 1);
    G.sound.play('chest');
    avisar((selo ? '🏅 Selo de Explorador! ' : TIPOS[t][0] + ' ' + TIPOS[t][1] + ' concluído! ') + '+' + ouro + ' de ouro e ' + xp + ' XP');
    G.bus.emit('stats');
    G.save();
  }

  function mob(monstro, x, y, muda) {
    var base = G.data.monsters[monstro], def = Object.assign({}, base, muda(base));
    var e = G.combat.spawnCustom(monstro, def, x, y);
    e.temp = true;
    return e;
  }
  function chamar(t) {
    if (aqui.inimigos[t]) { avisar('Derrote os inimigos que já apareceram!'); return; }
    var p = aqui.at[t], lista = G.data.levels[aqui.mapa].spawns, um = lista[lista.length - 1].monster;
    if (t === 'campo') aqui.inimigos[t] = [0, 1, 2, 3, 4, 5].map(function (i) {
      var a = i * 1.05, x = p.x + 0.5 + Math.cos(a) * 1.6, y = p.y + 0.5 + Math.sin(a) * 1.6;
      if (!G.engine.walkable(x, y)) { x = p.x + 0.5; y = p.y + 0.5; }
      return mob(lista[i % lista.length].monster, x, y, function (d) { return { hp: Math.round(d.hp * 1.3) }; });
    });
    else {
      var fera = mob(um, p.x + 0.5, p.y + 0.5, function (d) { return { name: 'Fera Lendária: ' + d.name, hp: d.hp * 9, atk: Math.round(d.atk * 1.3), xp: d.xp * 4, gold: d.gold * 4 }; });
      fera.r = 0.55; fera.elite = true;
      aqui.inimigos[t] = [fera];
    }
    avisar(t === 'campo' ? '🔥 Emboscada! Derrote todos.' : '👹 A Fera Lendária despertou!');
    G.sound.play('mission');
  }

  function objetos() {
    var a = montar(), out = [];
    if (!a) return out;
    function add(t, type, label, use, extra) {
      out.push(Object.assign({ x: a.at[t].x, y: a.at[t].y, type: type, label: label, use: use }, extra));
    }
    if (pronta(a.id, 'tesouro')) add('tesouro', 'part', 'Cavar o tesouro', function () { premio('tesouro'); });
    if (pronta(a.id, 'campo')) add('campo', 'brazier', 'Atacar o acampamento', function () { chamar('campo'); }, { on: true });
    if (pronta(a.id, 'fera')) add('fera', 'stone', 'Desafiar a Fera', function () { chamar('fera'); });
    if (pronta(a.id, 'cristais')) {
      if (!a.cristais.length) {
        var usados = [];
        for (var i = 0; i < 5; i++) usados.push(lugar(8, usados));
        a.cristais = usados;
        a.at.cristais = usados[0];
      }
      a.cristais.forEach(function (p) {
        out.push({ x: p.x, y: p.y, type: 'crystal', color: '#62e8ff', on: true, label: 'Pegar o cristal', use: function () {
          a.cristais.splice(a.cristais.indexOf(p), 1);
          G.sound.play('chest');
          if (!a.cristais.length) { premio('cristais'); return; }
          a.at.cristais = a.cristais[0];
          avisar('💎 Faltam ' + a.cristais.length);
        } });
      });
    }
    if (pronta(a.id, 'corrida')) {
      if (a.corrida) out.push({ x: a.corrida.sinos[0].x, y: a.corrida.sinos[0].y, type: 'bell', label: 'Sino', use: function () {} });
      else add('corrida', 'bell', 'Começar a corrida', function () {
        var sinos = [], antes = { x: a.at.corrida.x, y: a.at.corrida.y };
        for (var i = 0; i < 5; i++) {
          var perto = a.pisos.filter(function (c) { var d = Math.hypot(c[0] - antes.x, c[1] - antes.y); return d > 6 && d < 10; });
          var c = perto.length ? perto[Math.floor(Math.random() * perto.length)] : [MX, MY];
          antes = { x: c[0], y: c[1] }; sinos.push(antes);
        }
        a.corrida = { sinos: sinos, fim: Date.now() + 45000 };
        avisar('🔔 Valendo! Passe pelos 5 sinos em 45 segundos.');
      });
    }
    return out;
  }

  setInterval(function () {
    var s = S(), a = aqui;
    if (!s || !a || s.mapId !== a.mapa || !G.engine.active()) return;
    Object.keys(a.inimigos).forEach(function (t) {
      if (a.inimigos[t].every(function (e) { return e.hp <= 0; })) { delete a.inimigos[t]; premio(t); }
    });
    var c = a.corrida;
    if (!c) return;
    if (Date.now() > c.fim) { a.corrida = null; avisar('⌛ O tempo acabou. Toque no sino para tentar de novo.'); return; }
    if (Math.hypot(c.sinos[0].x + 0.5 - s.x, c.sinos[0].y + 0.5 - s.y) < 1.4) {
      c.sinos.shift(); G.sound.play('mission');
      if (!c.sinos.length) { a.corrida = null; premio('corrida'); }
    }
  }, 200);
  G.bus.on('map', function () { aqui = null; });
  G.bus.on('death', function () { aqui = null; });

  /* onde fica cada atividade agora */
  function alvos() {
    var a = montar(), s = S();
    if (!a) return [];
    return Object.keys(TIPOS).filter(function (t) { return pronta(a.id, t); }).map(function (t) {
      var p = t === 'corrida' && a.corrida ? a.corrida.sinos[0] : t === 'cristais' && a.cristais.length ? a.cristais.slice().sort(function (u, v) {
        return Math.hypot(u.x - s.x, u.y - s.y) - Math.hypot(v.x - s.x, v.y - s.y);
      })[0] : a.at[t];
      return { t: t, x: p.x, y: p.y, dist: Math.round(Math.hypot(p.x - s.x, p.y - s.y)) };
    }).sort(function (u, v) { return u.dist - v.dist; });
  }
  function alvo() {
    var l = alvos(), d = dados();
    if (aqui && aqui.corrida) d.alvo = 'corrida';
    return l.filter(function (q) { return q.t === d.alvo; })[0] || l[0] || null;
  }
  function caminho(map, sx, sy, tx, ty) {
    var prev = {}, fila = [[tx, ty]], i = 0, out = [], at = [sx, sy];
    prev[tx + ',' + ty] = [tx, ty];
    while (i < fila.length) {
      var c = fila[i++];
      if (c[0] === sx && c[1] === sy) break;
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
        var x = c[0] + d[0], y = c[1] + d[1], k = x + ',' + y;
        if (!prev[k] && ((x === sx && y === sy) || '.,d'.indexOf((map.tiles[y] || '')[x]) >= 0)) { prev[k] = c; fila.push([x, y]); }
      });
    }
    while (out.length < 12 && prev[at[0] + ',' + at[1]] && (at[0] !== tx || at[1] !== ty)) { at = prev[at[0] + ',' + at[1]]; out.push([at[0] + 0.5, at[1] + 0.5]); }
    return out;
  }

  var antigos = G.mission.objects, guiaAntigo = G.journey.guide, textoAntigo = G.journey.text, cache = {};
  G.mission.objects = function () { return antigos().concat(objetos()); };
  G.journey.text = function () {
    if (!regiao()) return textoAntigo();
    var q = alvo();
    if (!q) return '🧭 Tudo feito! Em alguns minutos as atividades voltam.';
    var resta = aqui.corrida ? ' · ' + Math.max(0, Math.ceil((aqui.corrida.fim - Date.now()) / 1000)) + 's' : '';
    return TIPOS[q.t][0] + ' ' + TIPOS[q.t][1] + ' · ' + q.dist + ' passos' + resta;
  };
  G.journey.guide = function () {
    if (!regiao()) return guiaAntigo();
    var q = alvo(), s = S();
    if (!q) return null;
    var k = [s.mapId, Math.floor(s.x), Math.floor(s.y), q.x, q.y].join();
    if (cache.k !== k) cache = { k: k, v: { path: caminho(G.data.maps[s.mapId], Math.floor(s.x), Math.floor(s.y), q.x, q.y).slice(1), end: [q.x + 0.5, q.y + 0.5] } };
    return cache.v;
  };

  /* ---------- painel ---------- */
  function el(tag, cls, txt, pai) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt) e.textContent = txt; if (pai) pai.appendChild(e); return e; }
  function botao(txt, pai, fn) { var b = el('button', 'btn', txt, pai); b.type = 'button'; b.onclick = fn; return b; }
  function ir(mapa) { G.ui.closePanel(); G.engine.changeMap(mapa); }
  function painel(c) {
    var s = S(), d = dados(), id = regiao();
    c.textContent = '';
    el('div', 'card gold', '🧭 Modo Livre: áreas grandes para explorar sem missão. ' + d.feitos + ' atividades feitas · Selo (ouro extra) a cada 5.', c);
    if (id) {
      alvos().forEach(function (q) {
        var card = el('div', 'card', null, c);
        el('h3', null, TIPOS[q.t][0] + ' ' + TIPOS[q.t][1], card);
        el('p', null, 'A ' + q.dist + ' passos daqui.', card);
        botao('Mostrar o caminho', card, function () { d.alvo = q.t; G.ui.closePanel(); });
      });
      botao('Sair das Terras Livres', el('div', 'card', null, c), function () { ir(id); });
      return;
    }
    var grid = el('div', 'grid', null, c);
    LISTA.forEach(function (l) {
      var vista = !!s.flags['visit_' + l.id];
      var b = botao((vista ? '' : '🔒 ') + (vista ? l.nome : 'Não descoberto'), grid, function () { ir(l.mapa); });
      b.className = 'btn tile';
      b.disabled = !vista;
    });
  }

  /* ---------- bolinha no botão que tem novidade ---------- */
  function novidades() {
    var s = S(), n = {};
    n.correio = !!(G.gifts.pendencias && G.gifts.pendencias());
    n.contratos = !!(s.contratos && s.contratos.lista.some(function (q) { return q.f >= q.n && !q.pago; }));
    n.atributos = G.gear.free() > 0;
    n.missoes = G.prog.bounties().some(function (b) { return b.have >= b.need; }) ||
      G.data.progression.quests.some(function (q) { return !s.flags['quest_' + q.id] && G.prog.questProgress(q) >= q.count; });
    return n;
  }
  setInterval(function () {
    var menu = document.querySelector('.menu'), burger = document.querySelector('.burger');
    if (!S() || !menu || !burger) return;
    var n = novidades(), algum = false;
    Object.keys(n).forEach(function (id) {
      var b = menu.querySelector('[data-m="' + id + '"]');
      if (b) b.classList.toggle('tem', n[id]);
      algum = algum || (!!b && n[id]);
    });
    burger.classList.toggle('tem', algum);
  }, 700);

  G.livre = { init: function () { G.ui.addPanel('livre', '🧭 Modo Livre', painel); }, lista: LISTA };
})();
