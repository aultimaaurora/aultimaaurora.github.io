/* ban.js: banimento de jogadores (só ADM bane; o Firebase recusa quem está banido) */
(function () {
  'use strict';
  var G = window.G, KEY = 'aventura.ban', tela = null, filtro = '', vez = 0;

  function el(tag, cls, text, parent) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function btn(text, fn, parent) { var b = el('button', 'btn', text, parent); b.type = 'button'; b.onclick = fn; return b; }
  function db(p) { return G.cloud.db.ref(p); }
  function uid() { return G.cloud.user && G.cloud.user.uid; }
  function marca(v) {
    try {
      if (v === undefined) return localStorage.getItem(KEY);
      if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY);
    } catch (e) { /* sem armazenamento */ }
    return null;
  }

  /* ---------- quem foi banido ---------- */
  function bloquear() {
    if (tela) return;
    if (G.engine) G.engine.stop();
    tela = el('div', 'banido', null, document.body);
    var card = el('div', 'card', null, tela);
    el('h2', null, '🚫 Você foi banido', card);
    el('p', null, 'Um administrador bloqueou esta conta. Fale com a equipe do jogo.', card);
    if (!uid() && G.cloud.configured) btn('Entrar com Google', function () { G.cloud.login().then(vigiar, function () {}); }, card);
  }
  var vigiando = '';
  function vigiar() {
    var u = uid();
    if (!u || vigiando === u) return;
    vigiando = u;
    db('bans/' + u).on('value', function (s) {
      if (s.exists()) { marca(u); bloquear(); }
      else if (marca() || tela) { marca(''); if (tela) location.reload(); }
    }, function () {});
  }
  G.cloud.onUser(vigiar);
  if (marca()) G.cloud.ready.then(function () { setTimeout(function () { if (marca()) bloquear(); }, 500); });

  /* ---------- aba do painel ---------- */
  function panel(c, voltar) {
    c.textContent = '';
    var topo = el('div', 'card gold', null, c), minha = ++vez;
    el('h3', null, '🚫 Banir jogadores', topo);
    btn('Voltar', function () { vez++; voltar(); }, topo);
    if (!uid()) { el('p', null, 'Entre com o Google para banir.', topo); return; }
    var busca = el('input', null, null, topo);
    busca.placeholder = 'Procurar pelo nome'; busca.maxLength = 20; busca.value = filtro;
    busca.onchange = function () { filtro = busca.value; panel(c, voltar); };
    function recusou() { G.ui.toast('O Firebase recusou. Cole as regras novas e tente de novo.'); }
    Promise.all([db('ranking').orderByChild('score').limitToLast(200).get(), db('presence').get(), db('bans').get()]).then(function (r) {
      if (minha !== vez || !topo.isConnected) return;
      var nomes = {}, rank = r[0].val() || {}, on = r[1].val() || {}, bans = r[2].val() || {};
      Object.keys(rank).forEach(function (k) { nomes[k] = { n: rank[k].name, l: rank[k].level }; });
      Object.keys(on).forEach(function (k) { nomes[k] = { n: on[k].name, l: on[k].level, on: true }; });
      Object.keys(bans).forEach(function (k) { nomes[k] = { n: bans[k].name, ban: true }; });
      var lista = Object.keys(nomes).filter(function (k) { return k !== uid() && String(nomes[k].n || '').toLowerCase().indexOf(filtro.toLowerCase()) >= 0; })
        .sort(function (a, b) { return (nomes[b].ban ? 1 : 0) - (nomes[a].ban ? 1 : 0) || (nomes[b].on ? 1 : 0) - (nomes[a].on ? 1 : 0) || String(nomes[a].n).localeCompare(String(nomes[b].n)); });
      lista.forEach(function (k) {
        var p = nomes[k], nome = String(p.n || 'Sem nome').slice(0, 20), line = el('div', 'card line', null, c);
        el('span', null, (p.ban ? '🚫 ' : p.on ? '🟢 ' : '') + nome + (p.ban ? ' · banido' : ' · nível ' + Number(p.l || 1)), line);
        btn(p.ban ? 'Desbanir' : 'Banir', function () {
          if (!window.confirm((p.ban ? 'Desbanir ' : 'Banir ') + nome + '?')) return;
          var feito = p.ban ? db('bans/' + k).remove() : db('bans/' + k).set({ name: nome, ts: Date.now() }).then(function () {
            db('ranking/' + k).remove().catch(function () {}); db('presence/' + k).remove().catch(function () {});
          });
          feito.then(function () { G.ui.toast(nome + (p.ban ? ' foi desbanido.' : ' foi banido.')); panel(c, voltar); }, recusou);
        }, line);
      });
      if (!lista.length) el('div', 'card', 'Nenhum jogador encontrado.', c);
    }, recusou);
  }

  G.ban = { panel: panel };
})();
