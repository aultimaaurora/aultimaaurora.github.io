/* clans.js: clãs abertos ou privados, convites e comandos do líder */
(function () {
  'use strict';
  var G = window.G;
  var box = null, convidando = false, filtro = '';

  function el(tag, cls, text, parent) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function btn(text, fn, parent) { var b = el('button', 'btn', text, parent); b.type = 'button'; b.onclick = fn; return b; }
  function toast(m) { G.ui.toast(m); }
  function db(p) { return G.cloud.db.ref(p); }
  function uid() { return G.cloud.user && G.cloud.user.uid; }
  function clean(t, n) { return String(t == null ? '' : t).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n); }
  function fail() { toast('O servidor recusou. Confira se as regras novas estão no Firebase.'); }
  function slug(n) { return n.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
  function val(p) { return db(p).get().then(function (s) { return s.val(); }); }
  function redraw() { if (box && box.isConnected) panel(box); }

  function join(id) {
    return db('members/' + id + '/' + uid()).set({ name: G.state.name, level: G.state.level })
      .then(function () { return db('userClan/' + uid()).set(id); });
  }
  /* sai do clã; o líder passa o comando ao membro de maior nível, ou apaga o clã se estiver sozinho */
  function leave(id) {
    return Promise.all([val('clans/' + id), val('members/' + id)]).then(function (r) {
      var c = r[0], m = r[1] || {}, p = Promise.resolve();
      var outros = Object.keys(m).filter(function (k) { return k !== uid(); }).sort(function (a, b) { return m[b].level - m[a].level; });
      if (c && c.owner === uid() && outros.length) p = db('clans/' + id + '/owner').set(outros[0]);
      return p.then(function () { return db('members/' + id + '/' + uid()).remove(); }).then(function () {
        if (c && c.owner === uid() && !outros.length) return db('clans/' + id).remove();
      }).then(function () { return db('userClan/' + uid()).remove(); });
    });
  }
  /* aceitar um convite do correio */
  function accept(id) {
    return Promise.all([val('clans/' + id), val('userClan/' + uid())]).then(function (r) {
      var convite = db('invites/' + uid() + '/' + id);
      if (!r[0]) return convite.remove().then(function () { toast('Esse clã não existe mais.'); });
      var sair = r[1] && r[1] !== id ? leave(r[1]) : Promise.resolve();
      return sair.then(function () { return join(id); }).then(function () { return convite.remove(); })
        .then(function () { toast('Você entrou no clã ' + clean(r[0].name, 16) + '!'); });
    }).catch(fail);
  }

  function invitePanel(c, id, clan, m) {
    var card = el('div', 'card gold', null, c);
    el('h3', null, '✉️ Convidar para ' + clean(clan.name, 16), card);
    btn('Voltar', function () { convidando = false; redraw(); }, card);
    var busca = el('input', null, null, card);
    busca.placeholder = 'Procurar pelo nome'; busca.maxLength = 20; busca.value = filtro;
    busca.onchange = function () { filtro = busca.value; redraw(); };
    Promise.all([db('ranking').orderByChild('score').limitToLast(200).get(), db('presence').get()]).then(function (r) {
      var nomes = {}, rank = r[0].val() || {}, on = r[1].val() || {};
      Object.keys(rank).forEach(function (k) { nomes[k] = { n: clean(rank[k].name, 20), l: rank[k].level }; });
      Object.keys(on).forEach(function (k) { nomes[k] = { n: clean(on[k].name, 20), l: on[k].level, on: true }; });
      var lista = Object.keys(nomes).filter(function (k) { return k !== uid() && !m[k] && nomes[k].n.toLowerCase().indexOf(filtro.toLowerCase()) >= 0; })
        .sort(function (a, b) { return (nomes[b].on ? 1 : 0) - (nomes[a].on ? 1 : 0) || nomes[a].n.localeCompare(nomes[b].n); });
      lista.forEach(function (k) {
        var p = nomes[k], line = el('div', 'card line', null, c);
        el('span', null, (p.on ? '🟢 ' : '') + p.n + ' · nível ' + Number(p.l || 1), line);
        var b = btn('Convidar', function () {
          b.disabled = true;
          db('invites/' + k + '/' + id).set({ name: clan.name, from: clean(G.state.name, 20) || 'Herói', ts: Date.now() })
            .then(function () { b.textContent = 'Enviado'; }, function () { b.disabled = false; fail(); });
        }, line);
      });
      if (!lista.length) el('div', 'card', 'Nenhum jogador encontrado.', c);
    }, fail);
  }

  function mine(c, id, clan, m) {
    var lider = clan.owner === uid();
    var card = el('div', 'card gold', null, c);
    el('h3', null, '🛡️ ' + clean(clan.name, 16) + (clan.priv ? ' · 🔒 privado' : ' · aberto'), card);
    if (clan.msg) el('p', null, '📣 ' + clean(clan.msg, 120), card);
    if (lider) {
      var row = el('div', 'row', null, card);
      btn('✉️ Convidar', function () { convidando = true; filtro = ''; redraw(); }, row);
      btn(clan.priv ? 'Abrir o clã' : '🔒 Deixar privado', function () { db('clans/' + id + '/priv').set(!clan.priv).then(redraw, fail); }, row);
      var rec = el('div', 'row', null, card), input = el('input', null, null, rec);
      input.maxLength = 120; input.placeholder = 'Recado do líder'; input.value = clan.msg || ''; input.style.flex = '1';
      btn('Salvar', function () { db('clans/' + id + '/msg').set(clean(input.value, 120)).then(redraw, fail); }, rec);
    }
    Object.keys(m).sort(function (a, b) { return (b === clan.owner) - (a === clan.owner) || m[b].level - m[a].level; }).forEach(function (k) {
      var line = el('div', 'card line', null, c);
      el('span', null, (k === clan.owner ? '👑 ' : '• ') + clean(m[k].name, 20) + ' · nível ' + Number(m[k].level), line);
      if (!lider || k === uid()) return;
      var r = el('div', 'row', null, line);
      btn('Dar liderança', function () {
        if (window.confirm('Passar a liderança para ' + clean(m[k].name, 20) + '?')) db('clans/' + id + '/owner').set(k).then(redraw, fail);
      }, r);
      btn('Expulsar', function () {
        if (window.confirm('Tirar ' + clean(m[k].name, 20) + ' do clã?')) db('members/' + id + '/' + k).remove().then(redraw, fail);
      }, r);
    });
    var sair = el('div', 'card', null, c);
    btn('Sair do clã', function () {
      if (window.confirm('Sair do clã?')) leave(id).then(redraw, fail);
    }, sair);
    el('h2', null, 'Chat do clã', c);
    G.online.chatBox(c, 'clanChat/' + id);
  }

  function lobby(c, clans, members) {
    var make = el('div', 'card', null, c);
    el('h3', null, 'Criar um clã', make);
    var name = el('input', null, null, make);
    name.maxLength = 16; name.placeholder = 'Nome do clã (3 a 16 letras)';
    var lab = el('label', 'check', null, make), priv = el('input', null, null, lab);
    priv.type = 'checkbox';
    el('span', null, ' Privado (só entra com convite)', lab);
    btn('Criar', function () {
      var n = clean(name.value, 16), k = slug(n);
      if (k.length < 3) { toast('Nome muito curto.'); return; }
      if (clans[k]) { toast('Esse nome já existe.'); return; }
      db('clans/' + k).set({ name: n, owner: uid(), priv: priv.checked }).then(function () { return join(k); }).then(redraw, fail);
    }, make);
    el('h2', null, 'Clãs', c);
    Object.keys(clans).map(function (k) {
      var m = members[k] || {};
      return { id: k, name: clans[k].name, priv: clans[k].priv, n: Object.keys(m).length, power: Object.keys(m).reduce(function (a, x) { return a + Number(m[x].level || 0); }, 0) };
    }).sort(function (a, b) { return b.power - a.power; }).forEach(function (x, i) {
      var line = el('div', 'card line', null, c);
      el('span', null, (i + 1) + 'º ' + clean(x.name, 16) + ' · ' + x.n + ' membros · força ' + x.power, line);
      if (x.priv) el('small', null, '🔒 só convite', line);
      else btn('Entrar', function () { join(x.id).then(redraw, fail); }, line);
    });
  }

  function panel(c) {
    box = c;
    c.textContent = '';
    if (!G.online.gate(c)) return;
    var vez = c.vez = (c.vez || 0) + 1;
    Promise.all([val('userClan/' + uid()), val('clans'), val('members')]).then(function (r) {
      if (vez !== c.vez) return;
      c.textContent = '';
      var id = r[0], clans = r[1] || {}, members = r[2] || {}, m = members[id] || {};
      if (id && clans[id] && m[uid()]) {
        if (convidando && clans[id].owner === uid()) invitePanel(c, id, clans[id], m);
        else mine(c, id, clans[id], m);
      } else lobby(c, clans, members);
    }).catch(fail);
  }

  G.clans = { panel: panel, accept: accept, redraw: redraw };
})();
