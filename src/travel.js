/* travel.js: os lugares são ligados por caminhos de verdade (trilha, gruta, barco, balão...)
   e alguns pedem um equipamento, montado com peças espalhadas pelo mundo. */
(function () {
  'use strict';
  var G = window.G, M = G.data.maps;
  /* par de áreas -> tipo de caminho */
  var KINDS = {
    'floresta|vila': 'trilha', 'campos|vila': 'trilha', 'praia|vila': 'trilha', 'floresta|pantano': 'passarela', 'caverna|floresta': 'gruta',
    'caverna|vulcao': 'gruta', 'caverna|neve': 'escada', 'montanha|neve': 'corda', 'castelo|vulcao': 'ponte', 'castelo|torre': 'porta',
    'ilha|praia': 'barco', 'deserto|ilha': 'barco', 'cristalia|deserto': 'camelo', 'ceu|cristalia': 'balao', 'abismo|ceu': 'fenda'
  };
  var NAMES = { trilha: 'Trilha', passarela: 'Passarela', gruta: 'Gruta', escada: 'Escadaria', corda: 'Escalada', ponte: 'Ponte', porta: 'Portão', barco: 'Barco', camelo: 'Caravana', balao: 'Balão', fenda: 'Descida' };
  /* destino: de onde se parte, equipamento e onde está cada peça [nome, mapa, x, y] */
  function e(from, name, emoji, parts) { return { from: from, name: name, emoji: emoji, parts: parts }; }
  var EQUIP = {
    pantano: e('floresta', 'Botas de Borracha', '🥾', [['Bota esquerda', 'floresta', 12, 8], ['Bota direita', 'floresta', 38, 27]]),
    caverna: e('floresta', 'Lanterna', '🏮', [['Pote de vidro', 'floresta', 10, 26], ['Pavio', 'floresta', 40, 8], ['Óleo de vaga-lume', 'floresta', 26, 6]]),
    neve: e('caverna', 'Casaco de Frio', '🧥', [['Novelo de lã', 'campos', 9, 9], ['Novelo de lã', 'campos', 40, 8], ['Novelo de lã', 'campos', 30, 29]]),
    montanha: e('neve', 'Corda de Escalada', '🪢', [['Rolo de corda', 'neve', 9, 9], ['Rolo de corda', 'neve', 42, 9], ['Gancho de ferro', 'caverna', 40, 27]]),
    vulcao: e('caverna', 'Manto Antifogo', '🧣', [['Couro grosso', 'caverna', 10, 8], ['Couro grosso', 'caverna', 42, 9], ['Fivela de ferro', 'caverna', 14, 28]]),
    castelo: e('vulcao', 'Manivela da Ponte', '⚙️', [['Cabo da manivela', 'vulcao', 9, 9], ['Engrenagem', 'vulcao', 38, 27]]),
    torre: e('castelo', 'Chave da Torre', '🗝️', [['Metade da chave', 'castelo', 10, 8], ['Metade da chave', 'castelo', 40, 27]]),
    ilha: e('praia', 'Equipamento de Mergulho', '🤿', [['Máscara de mergulho', 'praia', 8, 9], ['Cilindro de ar', 'praia', 42, 9], ['Nadadeiras', 'praia', 26, 27]]),
    deserto: e('ilha', 'Cantil e Turbante', '🧴', [['Coco-cantil', 'ilha', 10, 9], ['Pano do turbante', 'ilha', 40, 27]]),
    cristalia: e('deserto', 'Óculos de Cristal', '🕶️', [['Lente esquerda', 'deserto', 12, 27], ['Lente direita', 'deserto', 40, 27], ['Armação', 'deserto', 26, 6]]),
    ceu: e('cristalia', 'Balão', '🎈', [['Cesto trançado', 'cristalia', 9, 9], ['Pano do balão', 'cristalia', 42, 9], ['Chama de cristal', 'cristalia', 26, 29]]),
    abismo: e('ceu', 'Asas de Pena', '🪶', [['Pena dourada', 'ceu', 9, 9], ['Pena dourada', 'ceu', 42, 9], ['Pena dourada', 'ceu', 26, 29]])
  };
  Object.keys(M).forEach(function (from) {
    (M[from].portals || []).forEach(function (p) {
      p.kind = p.lair || M[from].lair ? (from === 'evento' || p.to === 'evento' ? 'porta' : 'gruta') : KINDS[[from, p.to].sort().join('|')] || 'trilha';
      if (EQUIP[p.to] && EQUIP[p.to].from === from) p.need = p.to;
    });
  });

  /* clareira em volta de cada passagem, para o cenário dela aparecer */
  Object.keys(M).forEach(function (id) {
    var m = M[id];
    if (id === 'arena' || m.lair || !(m.portals || []).length) return;
    var g = m.tiles.map(function (r) { return r.split(''); });
    m.portals.forEach(function (p) {
      for (var y = p.y - 3; y <= p.y + 3; y++) for (var x = p.x - 3; x <= p.x + 3; x++) {
        if (x < 1 || y < 1 || x >= m.w - 1 || y >= m.h - 1 || Math.hypot(x - p.x, y - p.y) > 3.3) continue;
        if (g[y][x] === 'T' || g[y][x] === 'R' || (g[y][x] === '#' && id !== 'vila')) g[y][x] = '.';
      }
    });
    m.tiles = g.map(function (r) { return r.join(''); });
  });

  /* e em volta de cada peça, para ela não ficar escondida atrás das árvores */
  Object.keys(EQUIP).forEach(function (to) {
    EQUIP[to].parts.forEach(function (q) {
      var m = M[q[1]], g = m.tiles.map(function (r) { return r.split(''); });
      for (var y = q[3] - 2; y <= q[3] + 3; y++) for (var x = q[2] - 2; x <= q[2] + 2; x++) {
        if (x < 1 || y < 1 || x >= m.w - 1 || y >= m.h - 1) continue;
        if (g[y][x] === 'T' || g[y][x] === 'R' || g[y][x] === '#') g[y][x] = '.';
      }
      m.tiles = g.map(function (r) { return r.join(''); });
    });
  });

  function F(k) { return !!(G.state && G.state.flags[k]); }
  /* quem já esteve no lugar não precisa juntar nada */
  function has(to) { var q = EQUIP[to]; return !q || F('eq_' + to) || F('visit_' + to) || q.parts.every(function (_, i) { return F('pc_' + to + '_' + i); }); }
  function count(to) { return EQUIP[to].parts.filter(function (_, i) { return F('pc_' + to + '_' + i); }).length; }
  /* as peças só aparecem quando a história já liberou o caminho */
  function open(to) {
    var q = EQUIP[to];
    return (M[q.from].portals || []).some(function (p) { return p.need === to && (!p.requiresFlag || /^key_/.test(p.requiresFlag) || F(p.requiresFlag)); });
  }
  function area(id) { return G.data.lore.areas[id].name; }
  function hint(to) {
    var q = EQUIP[to], maps = [];
    q.parts.forEach(function (x, i) { if (!F('pc_' + to + '_' + i) && maps.indexOf(x[1]) < 0) maps.push(x[1]); });
    return q.name + ' (' + count(to) + '/' + q.parts.length + '): procure em ' + maps.map(area).join(' e ');
  }
  function objects(map) {
    var list = [], h = G.mission.helpers;
    Object.keys(EQUIP).forEach(function (to) {
      if (has(to) || !open(to)) return;
      EQUIP[to].parts.forEach(function (x, i) {
        if (x[1] !== map || F('pc_' + to + '_' + i)) return;
        list.push(h.obj(map, x[2], x[3], { type: 'part', label: x[0], use: function () {
          h.set('pc_' + to + '_' + i);
          G.sound.play('mission');
          var q = EQUIP[to];
          if (count(to) === q.parts.length) {
            h.set('eq_' + to);
            h.say(q.emoji + ' ' + q.name, ['Você montou: ' + q.name + '!', 'Agora já dá para ir até ' + area(to) + '.']);
          } else h.toast(x[0] + '! ' + hint(to));
          G.save();
        } }));
      });
    });
    return list;
  }
  /* primeiro caminho fechado por falta de equipamento entre dois lugares */
  function blocking(here, there) {
    var queue = [[here, null]], seen = {};
    seen[here] = 1;
    for (var i = 0; i < queue.length; i++) {
      var cur = queue[i];
      if (cur[0] === there) {
        var to = cur[1];
        if (!to) return null;
        var q = EQUIP[to], k = 0;
        while (F('pc_' + to + '_' + k)) k++;
        var x = q.parts[k];
        return { text: 'Junte ' + hint(to), map: x[1], at: G.mission.helpers.obj(x[1], x[2], x[3], {}) };
      }
      ((M[cur[0]] || {}).portals || []).forEach(function (p) {
        if (seen[p.to]) return;
        seen[p.to] = 1;
        queue.push([p.to, cur[1] || (p.need && !has(p.need) ? p.need : null)]);
      });
    }
    return null;
  }
  function kind(from, to) {
    var p = ((M[from] || {}).portals || []).filter(function (q) { return q.to === to; })[0];
    return p ? p.kind : 'trilha';
  }
  G.travel = { EQUIP: EQUIP, NAMES: NAMES, has: has, count: count, hint: hint, objects: objects, blocking: blocking, kind: kind };
})();
