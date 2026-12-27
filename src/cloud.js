/* cloud.js: Firebase (login Google) e cópia do progresso na conta */
(function () {
  'use strict';
  var G = window.G, KEY = 'aventura.v1';
  /* temporada nova (lançamento): apaga o progresso antigo deste aparelho e sai da conta, uma única vez.
     Para zerar de novo no futuro, é só trocar o número. */
  var TEMPORADA = '2';
  try {
    if (localStorage.getItem('aventura.temporada') !== TEMPORADA) {
      Object.keys(localStorage).forEach(function (k) { if (k === 'aventura.v1' || k.indexOf('aventura.v1.') === 0 || k === 'aventura.dono' || k === 'aventura.ban') localStorage.removeItem(k); });
      localStorage.setItem('aventura.sair', '1');
      localStorage.setItem('aventura.temporada', TEMPORADA);
    }
  } catch (e) { /* sem armazenamento */ }
  var localSave = G.save, timer = 0, listeners = [], trocando = false, DONO = 'aventura.dono';

  /* cada conta Google tem a sua cópia neste aparelho; KEY é sempre a da conta em uso */
  function ler(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function gravar(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* sem armazenamento */ } }
  function guardar(dono) { var atual = ler(KEY); if (atual) gravar(KEY + '.u.' + dono, atual); }
  function assumir(uid) {
    var dono = ler(DONO);
    if (dono && dono !== uid) { guardar(dono); gravar(KEY, ler(KEY + '.u.' + uid)); }
    gravar(DONO, uid);
  }
  /* depois de trocar de conta a página recarrega: nada do jogo anterior pode ser salvo na nova */
  function trocar(uid) {
    trocando = true; clearTimeout(timer); timer = 0;
    assumir(uid);
    location.reload();
  }
  G.cloud = { status: 'local', remote: null, user: null, db: null, configured: !!window.FIREBASE_CONFIG, onUser: function (f) { listeners.push(f); if (G.cloud.user) f(G.cloud.user); } };

  function flush() {
    timer = 0;
    var c = G.cloud;
    if (!c.user || !G.state || trocando) return Promise.resolve();
    var envio = c.db.ref('saves/' + c.user.uid).set({ json: JSON.stringify(G.state) }).then(function () { c.status = 'conta'; }, function () { c.status = 'local'; });
    if (G.online) G.online.publish();
    return envio;
  }
  G.save = function () {
    if (!G.state || trocando) return false;
    G.state.savedAt = Date.now();
    G.cloud.remote = null;
    var ok = localSave();
    if (G.cloud.user && !timer) timer = setTimeout(flush, 6000);
    return ok;
  };
  function script(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = src; s.onload = res; s.onerror = rej;
      document.head.appendChild(s);
    });
  }
  async function pull(user) {
    var snap = await G.cloud.db.ref('saves/' + user.uid).get();
    if (!snap.exists()) return;
    var json = snap.val().json, r = JSON.parse(json), l = null;
    try { l = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* sem cópia local */ }
    if (r && (!l || (r.savedAt || 0) > (l.savedAt || 0))) G.cloud.remote = json;
  }
  async function connect() {
    var base = 'https://www.gstatic.com/firebasejs/10.12.2/firebase-';
    await script(base + 'app-compat.js');
    await Promise.all([script(base + 'auth-compat.js'), script(base + 'database-compat.js')]);
    firebase.initializeApp(window.FIREBASE_CONFIG);
    G.cloud.db = firebase.database();
    if (localStorage.getItem('aventura.sair')) {
      await firebase.auth().signOut();
      localStorage.removeItem('aventura.sair');
    }
    await new Promise(function (done) {
      firebase.auth().onAuthStateChanged(async function (u) {
        if (trocando) return;
        var antes = G.cloud.user;
        if (u && antes && u.uid !== antes.uid) { trocar(u.uid); return; } /* trocou em outra aba */
        if (u) assumir(u.uid);
        G.cloud.user = u;
        G.cloud.status = u ? 'conta' : 'local';
        if (u) {
          try { await pull(u); } catch (e) { console.warn('nuvem', e.message); G.cloud.status = 'local'; }
          listeners.forEach(function (f) { f(u); });
        }
        done();
      });
    });
  }
  /* serve para entrar e para trocar de conta: o Google sempre mostra a lista de contas */
  function entrar(pedir) {
    if (!window.firebase) return Promise.reject(new Error('indisponível'));
    var antes = G.cloud.user && G.cloud.user.uid;
    if (antes) { clearTimeout(timer); flush(); }
    trocando = true; /* o aviso de login é tratado aqui */
    return pedir().then(async function (r) {
      var uid = r.user.uid;
      if (uid === antes) { trocando = false; return false; }
      /* jogo feito sem conta não pode apagar o progresso que a conta já tem */
      if (!ler(DONO)) {
        var tem = false;
        try { tem = (await G.cloud.db.ref('saves/' + uid).get()).exists(); } catch (e) { tem = true; }
        if (tem) { guardar('convidado'); gravar(KEY, null); }
      }
      trocar(uid);
      return true;
    }, function (e) { trocando = false; throw e; });
  }
  G.cloud.login = function () {
    return entrar(function () {
      var google = new firebase.auth.GoogleAuthProvider();
      google.setCustomParameters({ prompt: 'select_account' });
      return firebase.auth().signInWithPopup(google);
    });
  };
  /* login do próprio jogo: e-mail e uma senha criada só para ele */
  G.cloud.email = function (email, senha, criar) {
    return entrar(function () {
      return firebase.auth()[criar ? 'createUserWithEmailAndPassword' : 'signInWithEmailAndPassword'](email, senha);
    });
  };
  G.cloud.esqueci = function (email) {
    if (!window.firebase) return Promise.reject(new Error('indisponível'));
    firebase.auth().languageCode = 'pt-BR';
    return firebase.auth().sendPasswordResetEmail(email);
  };
  G.cloud.logout = function () {
    clearTimeout(timer);
    var fim = flush();
    return Promise.race([fim, new Promise(function (r) { setTimeout(r, 3000); })]).then(function () {
      trocando = true;
      var dono = ler(DONO);
      if (dono) { guardar(dono); gravar(KEY, null); gravar(DONO, null); }
      return firebase.auth().signOut();
    }).then(function () { location.reload(); });
  };
  G.cloud.ready = G.cloud.configured
    ? Promise.race([connect().catch(function (e) { console.warn('firebase', e && e.message); }), new Promise(function (r) { setTimeout(r, 8000); })])
    : Promise.resolve();
})();
