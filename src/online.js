/* online.js: chat, ranking, clãs e a rede dos duelos (Realtime Database) */
(function () {
  'use strict';
  var G = window.G;
  var subs = {}, peerFns = [], muted = {}, lastSend = 0, clanId = null, clanName = '';

  function el(tag, cls, text, parent) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function btn(text, fn, parent) { var b = el('button', 'btn', text, parent); b.type = 'button'; b.onclick = fn; return b; }
  function toast(m) { G.ui.toast(m); }
  function db(path) { return G.cloud.db.ref(path); }
  function uid() { return G.cloud.user && G.cloud.user.uid; }
  function clean(t, n) { return String(t == null ? '' : t).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n); }
  function fail() { toast('Não foi possível. Confira a internet e as regras do Firebase.'); }

  /* ---------- rede usada pela arena ---------- */
  var net = G.net = {
    online: false, peers: [], myId: null, ready: Promise.resolve(null),
    on: function (t, f) { (subs[t] = subs[t] || []).push(f); },
    onPeers: function (f) { peerFns.push(f); },
    emit: function (topic, data) {
      if (!net.online || topic !== 'duel' || !data || !data.to) return;
      db('duel/' + data.to).push({ from: uid(), json: JSON.stringify(data) }).catch(fail);
    },
    update: function () {
      var s = G.state;
      if (!net.online || !s) return;
      db('presence/' + uid()).set({ name: s.name, level: s.level, vip: false, atk: s.atk, def: s.def, maxHp: s.maxHp, maxMp: s.maxMp }).catch(function () {});
    }
  };
  function connect() {
    net.myId = uid(); net.online = true;
    var me = db('presence/' + uid());
    db('.info/connected').on('value', function (s) { if (s.val()) { me.onDisconnect().remove(); net.update(); } });
    db('presence').on('value', function (snap) {
      var all = snap.val() || {};
      net.peers = Object.keys(all).map(function (id) { return Object.assign({ id: id, isMe: id === uid() }, all[id]); });
      peerFns.forEach(function (f) { f(net.peers); });
    });
    var inbox = db('duel/' + uid());
    inbox.remove().then(function () {
      inbox.on('child_added', function (s) {
        var v = s.val(); s.ref.remove();
        try { var d = JSON.parse(v.json); (subs.duel || []).forEach(function (f) { f(d, v.from); }); } catch (e) { /* inválido */ }
      });
    });
    db('userClan/' + uid()).on('value', function (s) {
      clanId = s.val();
      if (clanId) db('clans/' + clanId + '/name').get().then(function (n) { clanName = n.val() || ''; publish(); });
      else clanName = '';
    });
    setInterval(function () { net.update(); publish(); }, 20000);
  }
  /* administradores ficam fora do ranking */
  function publish() {
    var s = G.state;
    if (!net.online || !s) return;
    if (s.admin) { db('ranking/' + uid()).remove().catch(function () {}); keepMember(); return; }
    var kills = Object.keys(s.kills).reduce(function (n, k) { return n + (s.kills[k] || 0); }, 0);
    var row = { name: s.name, level: s.level, score: s.level * 100000 + Math.min(99999, kills), wins: s.wins || 0, clan: clanName };
    /* regras antigas do Firebase só aceitam até o nível 30 */
    db('ranking/' + uid()).set(row).catch(function () { db('ranking/' + uid()).set(Object.assign({}, row, { level: Math.min(30, row.level) })).catch(function () {}); });
    keepMember();
  }
  /* atualiza meu nível no clã; se o líder me tirou, não me coloca de volta */
  function keepMember() {
    var id = clanId, s = G.state;
    if (!id) return;
    var me = db('members/' + id + '/' + uid());
    me.get().then(function (m) {
      if (m.exists()) return me.set({ name: s.name, level: s.level });
      if (clanId !== id) return;
      clanId = null; clanName = '';
      return db('userClan/' + uid()).remove();
    }).catch(function () {});
  }
  G.online = { publish: publish, gate: function (c) { return gate(c); }, chatBox: function (c, p) { chatBox(c, p); } };
  G.cloud.onUser(function () { if (!net.online) connect(); });

  /* ---------- telas ---------- */
  function gate(c) {
    if (net.online) return true;
    var card = el('div', 'card', null, c);
    if (!G.cloud.configured || !window.firebase) {
      el('h3', null, '🌐 Online ainda não configurado', card);
      el('p', null, G.cloud.configured ? 'Sem conexão com o servidor agora.' : 'O dono do jogo precisa ligar o Firebase (arquivo FIREBASE.md do repositório).', card);
    } else {
      el('h3', null, 'Entre para jogar online', card);
      btn('Entrar com Google', function () { G.cloud.login().then(function () { connect(); G.ui.closePanel(); toast('Conectado!'); }).catch(fail); }, card);
    }
    return false;
  }
  var chatRef = null;
  function chatBox(c, path) {
    if (chatRef) chatRef.off();
    var list = el('div', 'chatlist card', null, c), form = el('form', 'row', null, c);
    var input = el('input', null, null, form);
    input.maxLength = 200; input.placeholder = 'Mensagem'; input.style.flex = '1';
    btn('Enviar', null, form).type = 'submit';
    el('p', 'hint', 'Não compartilhe nome completo, endereço, telefone ou senhas. Toque em um nome para silenciar.', c);
    form.onsubmit = function (e) {
      e.preventDefault();
      var text = clean(input.value, 200);
      if (!text || Date.now() - lastSend < 1500) return;
      lastSend = Date.now(); input.value = '';
      db(path).push({ uid: uid(), name: G.state.name, text: text, ts: firebase.database.ServerValue.TIMESTAMP }).catch(fail);
    };
    chatRef = db(path).limitToLast(40);
    chatRef.on('child_added', function (s) {
      var m = s.val();
      if (!m || muted[m.uid]) return;
      var line = el('div', m.uid === uid() ? 'msg mine' : 'msg', null, list);
      var who = el('b', null, clean(m.name, 20) + ': ', line);
      if (m.uid !== uid()) who.onclick = function () { muted[m.uid] = true; toast('Silenciado.'); };
      el('span', null, clean(m.text, 200), line);
      list.scrollTop = list.scrollHeight;
    }, fail);
  }
  function chatPanel(c) {
    if (!gate(c)) return;
    el('div', 'card gold', '🟢 Online agora: ' + net.peers.length, c);
    chatBox(c, 'chat');
  }
  function rankPanel(c) {
    if (!gate(c)) return;
    var card = el('div', 'card', 'Carregando…', c);
    db('ranking').orderByChild('score').limitToLast(50).get().then(function (snap) {
      var list = [];
      snap.forEach(function (s) { list.push(Object.assign({ id: s.key }, s.val())); });
      card.textContent = '';
      el('h3', null, '🏆 Melhores heróis', card);
      list.reverse().forEach(function (r, i) {
        var line = el('div', r.id === uid() ? 'line me' : 'line', null, card);
        el('span', null, (['🥇', '🥈', '🥉'][i] || (i + 1) + 'º') + ' ' + clean(r.name, 20) + (r.clan ? ' [' + clean(r.clan, 16) + ']' : ''), line);
        el('b', null, 'Nv ' + Number(r.level) + ' · ⚔️ ' + Number(r.wins || 0), line);
      });
      if (!list.length) el('div', null, 'Ninguém no ranking ainda.', card);
    }, fail);
  }
  G.online.init = function () {
    G.ui.addPanel('chat', '💬 Chat', chatPanel);
    G.ui.addPanel('cla', '🛡️ Clãs', G.clans.panel);
    G.ui.addPanel('rank', '🏆 Ranking', rankPanel);
    G.bus.on('levelup', function () { net.update(); publish(); });
  };
})();
