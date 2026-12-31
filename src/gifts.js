/* gifts.js: presentes enviados pelo painel de ADM (o Firebase só aceita de quem tem o código) */
(function () {
  'use strict';

  var G = window.G;
  var ouvindo = false, fila = {}, para = 'eu', tipo = 'gold', qual = '', qtd = '';
  var VALIDADE = 30 * 86400000;

  function el(tag, cls, text, parent) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function db(p) { return G.cloud.db.ref(p); }
  function inteiro(v, min, max, padrao) { v = Math.floor(Number(v)); return v >= min ? Math.min(v, max) : padrao; }

  /* aplica um presente; devolve o texto, ou null se não deu agora (mochila cheia ou ouro insuficiente) */
  function aplicar(g) {
    var s = G.state, id = String(g.id || ''), n, preco = inteiro(g.cost, 1, 1e8, 0);
    /* compras feitas no bot do Discord: o ouro é cobrado aqui */
    if (g.type === 'cobranca') { n = inteiro(g.n, 1, 1e8, 0); if (s.gold < n) return null; s.gold -= n; return n + ' de ouro cobrados pelo presente no Discord'; }
    if (s.gold < preco) return null;
    if (g.type === 'gold') { n = inteiro(g.n, 1, 1e8, 0); s.gold += n; return n + ' de ouro'; }
    if (g.type === 'xp') { n = inteiro(g.n, 1, 1e8, 0); G.prog.addXp(n); return n + ' de XP'; }
    if (g.type === 'level') { n = inteiro(g.n, 1, 99, 1); s.level = Math.min(G.data.progression.maxLevel, s.level + n); s.xp = 0; G.prog.recalcStats(); return n + ' nível(is)'; }
    if (g.type === 'item') {
      var it = G.data.progression.items[id];
      if (!it) return '';
      n = inteiro(g.n, 1, 999, 1); G.prog.addItem(id, n); s.gold -= preco; return n + 'x ' + it.name + (preco ? ' (-' + preco + ' de ouro)' : '');
    }
    if (g.type === 'pet') {
      var sp = G.pets.species[id];
      if (!sp) return '';
      var st = inteiro(g.n, 1, 3, 1);
      return G.pets.give(id, 0, st) ? 'o pet ' + sp.name + (st > 1 ? ' (' + st + ' estrelas)' : '') : null;
    }
    if (g.type === 'weapon' || g.type === 'armor') { var nome = G.gear.grant(g.type === 'armor' ? 'arm' : 'wpn', id, inteiro(g.n, 0, 10, 0)); return nome || ''; }
    if (g.type === 'class') { var c = G.classes.grant(id, inteiro(g.n, 1, 5, 1)); return c ? 'a classe ' + c : ''; }
    return '';
  }
  function receber(g) {
    var txt = aplicar(g);
    if (txt === null) return false;
    if (txt) { G.ui.toast((g.type === 'cobranca' ? '🪙 ' : '🎁 Presente recebido: ') + txt + '!'); G.sound.play('chest'); }
    G.save(); G.ui.refresh();
    return true;
  }

  /* ---------- correio: presentes e convites de clã ---------- */
  var convites = {}, caixa = null, pegando = {};
  var uid = function () { return G.cloud.user && G.cloud.user.uid; };

  function descrever(g) {
    var lista = opcoes(g.type), achado = lista.filter(function (o) { return o[0] === g.id; })[0];
    var nome = achado ? achado[1].replace(/^★ (Exclusivo|ADM) · /, '★ ') : '';
    var n = Math.floor(Number(g.n)) || 0;
    if (g.type === 'gold') return n + ' de ouro';
    if (g.type === 'xp') return n + ' de XP';
    if (g.type === 'level') return n + ' nível(is)';
    if (g.type === 'item') return n + 'x ' + nome + (g.cost ? ' · custa ' + Math.floor(Number(g.cost)) + ' de ouro' : '');
    if (g.type === 'pet') return 'Pet ' + nome;
    if (g.type === 'class') return 'Classe ' + nome;
    if (g.type === 'cobranca') return 'Cobrança de ' + n + ' de ouro (presente no Discord)';
    return nome || 'Presente';
  }
  function pendentes() {
    var s = G.state;
    Object.keys(fila).forEach(function (k) { if (fila[k].todos && s && s.flags && s.flags['gift_' + k]) delete fila[k]; });
    return Object.keys(fila);
  }
  function avisar() {
    var b = document.querySelector('.burger');
    if (b) b.classList.toggle('tem-correio', pendentes().length + Object.keys(convites).length > 0);
    if (caixa && caixa.isConnected) correio(caixa);
  }
  function pegar(k) {
    var f = fila[k], s = G.state;
    if (!f || pegando[k]) return;
    pegando[k] = true;
    var ref = f.todos ? null : db('gifts/to/' + uid() + '/' + k);
    /* confere se ainda está lá: pode ter sido pego em outro aparelho */
    (ref ? ref.get().then(function (x) { return x.exists(); }) : Promise.resolve(true)).then(function (existe) {
      delete pegando[k];
      if (!fila[k]) return;
      if (existe) {
        if (!receber(f.g)) { G.ui.toast(f.g.type === 'pet' ? 'Mochila de pets cheia. Libere espaço e tente de novo.' : 'Ouro insuficiente para pegar isso agora.'); return; }
        if (f.todos) { s.flags = s.flags || {}; s.flags['gift_' + k] = true; G.save(); } else ref.remove().catch(function () {});
      }
      delete fila[k];
      avisar();
    }, function () { delete pegando[k]; });
  }
  function correio(c) {
    caixa = c;
    c.textContent = '';
    if (!G.online.gate(c)) return;
    var ks = pendentes(), cs = Object.keys(convites);
    var topo = el('div', 'card gold', null, c);
    el('h3', null, '📬 Correio', topo);
    el('p', null, ks.length + cs.length ? ks.length + ' presente(s) · ' + cs.length + ' convite(s)' : 'Nada novo por aqui.', topo);
    if (ks.length > 1) el('button', 'btn buy', 'Pegar todos os presentes', topo).onclick = function () { ks.forEach(pegar); };
    cs.forEach(function (id) {
      var v = convites[id] || {}, line = el('div', 'card line', null, c);
      el('span', null, '🛡️ ' + String(v.from || 'Alguém').slice(0, 20) + ' chamou você para o clã ' + String(v.name || id).slice(0, 16), line);
      var r = el('div', 'row', null, line);
      el('button', 'btn buy', 'Aceitar', r).onclick = function () { this.disabled = true; G.clans.accept(id); };
      el('button', 'btn', 'Recusar', r).onclick = function () { db('invites/' + uid() + '/' + id).remove().catch(function () {}); };
    });
    ks.forEach(function (k) {
      var line = el('div', 'card line', null, c);
      el('span', null, '🎁 ' + descrever(fila[k].g), line);
      el('button', 'btn buy', 'Pegar', line).onclick = function () { pegar(k); };
    });
  }
  /* cobranças saem sozinhas assim que houver ouro */
  function cobrar() {
    Object.keys(fila).forEach(function (k) { var g = fila[k].g; if (g.type === 'cobranca' && G.state && G.state.gold >= Math.floor(Number(g.n))) pegar(k); });
  }
  var avisou = 0;
  function chegou() {
    avisar();
    if (Date.now() - avisou > 8000 && pendentes().length + Object.keys(convites).length) { avisou = Date.now(); G.ui.toast('📬 Chegou correio! Abra o Menu.'); }
  }
  function ouvir() {
    if (!G.state) return;
    G.ui.addPanel('correio', '📬 Correio', correio);
    cobrar();
    if (ouvindo || !uid()) return;
    ouvindo = true;
    db('gifts/to/' + uid()).on('child_added', function (x) { fila[x.key] = { g: x.val() || {} }; chegou(); cobrar(); }, function () {});
    db('gifts/all').on('child_added', function (x) {
      var g = x.val() || {};
      if (Date.now() - (Number(g.ts) || 0) < VALIDADE) { fila[x.key] = { g: g, todos: true }; chegou(); }
    }, function () {});
    db('invites/' + uid()).on('value', function (x) {
      var antes = Object.keys(convites).length, novo = x.val() || {};
      if (JSON.stringify(novo) === JSON.stringify(convites)) return;
      convites = novo;
      if (Object.keys(convites).length > antes) chegou(); else avisar();
    }, function () {});
  }

  /* ---------- aba de doação (só ADM) ---------- */
  function opcoes(t) {
    if (t === 'pet') return Object.keys(G.pets.species).map(function (id) { var p = G.pets.species[id]; return [id, (p.adm ? '★ Exclusivo · ' : p.rank + ' · ') + p.name]; });
    if (t === 'weapon' || t === 'armor') return G.gear.catalog(t === 'armor' ? 'arm' : 'wpn').map(function (x) { return [x.id, (x.adm ? '★ ADM · ' : '') + x.name]; });
    if (t === 'item') return Object.keys(G.data.progression.items).map(function (id) { return [id, G.data.progression.items[id].name]; });
    if (t === 'class') return G.classes.lista.map(function (c) { return [c[0], c[1]]; });
    return [];
  }
  var TIPOS = [['gold', 'Ouro', 'Quanto ouro?', '1000'], ['xp', 'XP', 'Quanto XP?', '1000'], ['level', 'Níveis', 'Quantos níveis?', '1'], ['pet', 'Pet', 'Estrelas (1 a 3)', '1'],
    ['weapon', 'Espada / arma', 'Melhoria (0 a 10)', '0'], ['armor', 'Armadura', 'Melhoria (0 a 10)', '0'], ['item', 'Poção / item', 'Quantidade', '5'], ['class', 'Classe', 'Estrelas (1 a 5)', '1']];

  function panel(c, voltar) {
    c.textContent = '';
    var card = el('div', 'card gold doar', null, c), logado = !!G.cloud.user;
    el('h3', null, '🎁 Doar', card);
    var v = el('button', 'btn voltar', 'Voltar', card);
    v.type = 'button';
    v.onclick = voltar;
    function campo(titulo, lista, valor, mudou) {
      var l = el('label', null, titulo, card), s = el('select', null, null, l);
      lista.forEach(function (o) { var op = el('option', null, o[1], s); op.value = o[0]; });
      if (lista.some(function (o) { return o[0] === valor; })) s.value = valor;
      s.onchange = function () { mudou(s.value); };
      return s;
    }
    var quem = [['eu', 'Para mim']];
    if (logado) quem.push(['todos', 'TODOS os jogadores']);
    var sQuem = campo('Para quem', quem, para, function (v) { para = v; });
    if (logado) {
      Promise.all([db('ranking').orderByChild('score').limitToLast(200).get(), db('presence').get()]).then(function (r) {
        var nomes = {}, on = r[1].val() || {};
        var rank = r[0].val() || {};
        Object.keys(rank).forEach(function (u) { nomes[u] = rank[u].name + ' · nível ' + rank[u].level; });
        Object.keys(on).forEach(function (u) { nomes[u] = '🟢 ' + on[u].name + (on[u].level ? ' · nível ' + on[u].level : ''); });
        Object.keys(nomes).sort(function (a, b) { return nomes[a].replace('🟢 ', '').localeCompare(nomes[b].replace('🟢 ', '')); }).forEach(function (u) {
          var op = el('option', null, nomes[u], sQuem); op.value = u;
        });
        sQuem.value = para;
      }).catch(function () {});
    }
    var info = TIPOS.filter(function (t) { return t[0] === tipo; })[0];
    campo('O que doar', TIPOS.map(function (t) { return [t[0], t[1]]; }), tipo, function (v) { tipo = v; qual = ''; qtd = ''; panel(c, voltar); });
    var lista = opcoes(tipo);
    if (lista.length) {
      if (!lista.some(function (o) { return o[0] === qual; })) qual = lista[0][0];
      campo('Qual', lista, qual, function (v) { qual = v; });
    }
    var l = el('label', null, info[2], card), num = el('input', null, null, l);
    num.type = 'number'; num.inputMode = 'numeric'; num.value = qtd || info[3];
    num.oninput = function () { qtd = num.value; };
    var aviso = el('p', 'status', logado ? '' : 'Entre com o Google para doar a outras pessoas.', card);
    var b = el('button', 'btn buy', 'Enviar presente', card);
    b.type = 'button';
    b.onclick = function () {
      var g = { type: tipo, id: lista.length ? qual : '', n: Math.floor(Number(num.value)) || 0, ts: Date.now() };
      if (para === 'eu' && !logado) { aviso.textContent = receber(g) ? 'Entregue para você.' : 'Mochila de pets cheia.'; return; }
      var destino = para === 'todos' ? 'gifts/all' : 'gifts/to/' + (para === 'eu' ? uid() : para);
      if (para === 'todos' && !window.confirm('Enviar para TODOS os jogadores?')) return;
      b.disabled = true;
      db(destino).push(g).then(function () { aviso.textContent = 'Presente enviado! Está no Correio.'; b.disabled = false; },
        function () { aviso.textContent = 'O Firebase recusou. Confira se as regras novas foram publicadas.'; b.disabled = false; });
    };
  }

  G.bus.on('map', ouvir);
  G.cloud.onUser(function () { if (G.state && G.state.mapId) setTimeout(ouvir, 3000); });

  G.gifts = { pendencias: function () { return pendentes().length + Object.keys(convites).length; }, panel: panel, aplicar: aplicar };
})();
