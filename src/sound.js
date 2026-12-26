/* sound.js: efeitos e música gerados na hora (sem arquivos) */
(function () {
  'use strict';
  var G = window.G, ac = null, out = null, musicT = null, step = 0;
  var prefs = { sfx: true, music: true, voz: true };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem('aurora.som'))); } catch (e) { /* padrão */ }

  function start() {
    // no iPhone, 'playback' faz o jogo tocar mesmo com o botão de silencioso ligado
    try { if (navigator.audioSession) navigator.audioSession.type = prefs.sfx || prefs.music ? 'playback' : 'auto'; } catch (e) { /* navegador sem suporte */ }
    if (!ac) {
      var A = window.AudioContext || window.webkitAudioContext;
      if (!A) return;
      ac = new A(); out = ac.createGain(); out.gain.value = 1.6;
      var comp = ac.createDynamicsCompressor(); // mais volume sem estourar o alto-falante do celular
      out.connect(comp); comp.connect(ac.destination);
      music();
    }
    if (ac.state !== 'running' && !document.hidden) ac.resume();
  }
  var eco = null, chiado = null;
  /* salão: um eco curto, gerado na hora, para os sons grandes */
  function sala() {
    if (eco) return eco;
    var n = Math.floor(ac.sampleRate * 0.9), b = ac.createBuffer(2, n, ac.sampleRate);
    for (var c = 0; c < 2; c++) { var d = b.getChannelData(c); for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3); }
    var conv = ac.createConvolver(), vol = ac.createGain();
    conv.buffer = b; vol.gain.value = 0.35; conv.connect(vol); vol.connect(out);
    return (eco = conv);
  }
  function saida(node, t, dur, vol, ataque, molhado) {
    var g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + (ataque || 0.008)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    node.connect(g); g.connect(out);
    if (molhado) g.connect(sala());
  }
  /* nota: frequência, duração, forma, volume, para onde desliza, atraso, ataque, com eco */
  function tone(f, dur, type, vol, to, delay, ataque, molhado) {
    if (!ac) return;
    var t = ac.currentTime + (delay || 0), o = ac.createOscillator();
    o.type = type || 'sine'; o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    saida(o, t, dur, vol || 0.2, ataque, molhado);
    o.start(t); o.stop(t + dur + 0.05);
  }
  /* sopro, pancada, faísca: ruído filtrado */
  function ruido(dur, vol, filtro, de, para, delay, ataque, molhado) {
    if (!ac) return;
    if (!chiado) { var n = ac.sampleRate * 2; chiado = ac.createBuffer(1, n, ac.sampleRate); var d = chiado.getChannelData(0); for (var i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; }
    var t = ac.currentTime + (delay || 0), src = ac.createBufferSource(), f = ac.createBiquadFilter();
    src.buffer = chiado; src.loop = true; f.type = filtro; f.Q.value = filtro === 'bandpass' ? 1.4 : 0.7;
    f.frequency.setValueAtTime(de, t);
    if (para) f.frequency.exponentialRampToValueAtTime(para, t + dur);
    src.connect(f); saida(f, t, dur, vol, ataque, molhado);
    src.start(t, Math.random()); src.stop(t + dur + 0.05);
  }
  function sino(f, delay, vol) { [1, 2.76, 5.4].forEach(function (m, i) { tone(f * m, 0.7 / (i + 1), 'sine', vol / (i * 2 + 1), null, delay, 0.004, true); }); }
  function varia() { return 0.92 + Math.random() * 0.16; }
  var SFX = {
    click: function () { tone(660, 0.05, 'triangle', 0.14, 990); tone(1320, 0.04, 'sine', 0.05, null, 0.02); },
    attack: function () { var v = varia(); ruido(0.16, 0.34, 'bandpass', 900 * v, 4200 * v, 0, 0.04); tone(240 * v, 0.1, 'triangle', 0.08, 90); },
    hit: function () { var v = varia(); tone(160 * v, 0.14, 'sine', 0.32, 45); ruido(0.09, 0.26, 'lowpass', 2600 * v, 300); },
    crit: function () { tone(120, 0.25, 'sine', 0.4, 35); ruido(0.2, 0.34, 'highpass', 1800, 5200, 0, 0.004, true); sino(1500 * varia(), 0.02, 0.12); },
    kill: function () { var v = varia(); tone(300 * v, 0.2, 'square', 0.08, 900 * v); ruido(0.28, 0.22, 'bandpass', 2400, 300, 0, 0.004, true); tone(1200 * v, 0.14, 'sine', 0.09, 2000, 0.08); },
    hurt: function () { tone(190, 0.28, 'sawtooth', 0.14, 60); tone(98, 0.3, 'sine', 0.3, 40); ruido(0.14, 0.2, 'lowpass', 900, 150); },
    spell: function () {}, /* cada poder tem o seu som (evento 'cast') */
    cast_projectile: function () { ruido(0.4, 0.3, 'bandpass', 500, 3800, 0, 0.05, true); tone(320, 0.35, 'sawtooth', 0.07, 1100); },
    cast_area: function () { tone(110, 0.6, 'sine', 0.45, 32, 0, 0.01, true); ruido(0.6, 0.34, 'lowpass', 3200, 120, 0, 0.01, true); tone(220, 0.35, 'square', 0.06, 880); },
    cast_heal: function () { [523, 659, 784, 1047, 1319].forEach(function (f, i) { sino(f, i * 0.08, 0.12); }); tone(262, 0.9, 'sine', 0.12, 524, 0, 0.3, true); },
    cast_dash: function () { ruido(0.3, 0.42, 'bandpass', 400, 6000, 0, 0.09); tone(500, 0.2, 'triangle', 0.1, 1500); },
    cast_chain: function () { for (var i = 0; i < 6; i++) { ruido(0.07, 0.34, 'highpass', 3000 + Math.random() * 4000, null, i * 0.045, 0.002); tone(1400 * Math.random() + 200, 0.06, 'square', 0.08, 80, i * 0.045); } tone(70, 0.5, 'sawtooth', 0.14, 40, 0, 0.01, true); },
    cast_freeze: function () { ruido(0.7, 0.2, 'highpass', 8000, 2500, 0, 0.12, true); [2093, 2637, 3136, 2349, 3520].forEach(function (f, i) { sino(f * varia(), i * 0.06, 0.07); }); },
    cast_shield: function () { tone(196, 0.7, 'sawtooth', 0.07, 392, 0, 0.15, true); tone(294, 0.7, 'triangle', 0.14, 588, 0, 0.15, true); sino(880, 0.15, 0.12); },
    cast_fury: function () { tone(90, 0.7, 'sawtooth', 0.2, 180, 0, 0.1, true); ruido(0.6, 0.24, 'lowpass', 300, 1800, 0, 0.2, true); tone(180, 0.5, 'square', 0.08, 360, 0.1); },
    cast_meteor: function () { tone(1600, 0.75, 'sawtooth', 0.07, 180, 0, 0.3); ruido(0.75, 0.22, 'bandpass', 3000, 300, 0, 0.5); },
    cast_vortex: function () { ruido(1.2, 0.3, 'bandpass', 200, 2200, 0, 0.5, true); tone(80, 1.2, 'sine', 0.24, 240, 0, 0.3, true); },
    cast_orbit: function () { for (var i = 0; i < 4; i++) sino(660 + i * 220, i * 0.09, 0.11); ruido(0.6, 0.18, 'bandpass', 800, 3000, 0, 0.2); },
    boom: function () { tone(90, 0.9, 'sine', 0.55, 28, 0, 0.005, true); ruido(0.9, 0.5, 'lowpass', 4000, 90, 0, 0.005, true); ruido(0.2, 0.3, 'highpass', 2000, null, 0, 0.002); },
    coin: function () { tone(988, 0.08, 'square', 0.06); tone(1319, 0.22, 'square', 0.06, null, 0.07); sino(2637, 0.07, 0.06); },
    chest: function () { ruido(0.25, 0.2, 'bandpass', 300, 1200); [523, 659, 784, 1047, 1319].forEach(function (f, i) { sino(f, 0.1 + i * 0.08, 0.13); }); },
    level: function () { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.2, 'square', 0.08, null, i * 0.09, 0.01, true); tone(f * 0.5, 0.2, 'triangle', 0.12, null, i * 0.09); }); [1047, 1319, 1568].forEach(function (f) { tone(f, 1, 'triangle', 0.1, null, 0.4, 0.03, true); }); ruido(0.9, 0.1, 'highpass', 5000, 9000, 0.4, 0.2, true); },
    talk: function () { tone(440, 0.07, 'square', 0.06, 520); tone(560, 0.07, 'square', 0.06, 480, 0.09); tone(500, 0.09, 'square', 0.06, 620, 0.18); },
    open: function () { ruido(0.18, 0.14, 'bandpass', 700, 2600, 0, 0.05); tone(400, 0.14, 'triangle', 0.12, 800); },
    portal: function () { ruido(0.9, 0.24, 'bandpass', 200, 3500, 0, 0.4, true); tone(180, 0.8, 'sine', 0.2, 1100, 0, 0.1, true); tone(184, 0.8, 'triangle', 0.1, 1130, 0.08, 0.1, true); },
    mission: function () { [659, 784, 988, 1319].forEach(function (f, i) { sino(f, i * 0.12, 0.17); tone(f, i === 3 ? 0.6 : 0.15, 'triangle', 0.14, null, i * 0.12, 0.01, true); }); },
    pet: function () { tone(700, 0.12, 'sine', 0.2, 1400); tone(900, 0.18, 'sine', 0.2, 1800, 0.13); sino(2093, 0.26, 0.07); },
    death: function () { [392, 330, 262, 196].forEach(function (f, i) { tone(f, 0.4, 'triangle', 0.18, f * 0.94, i * 0.22, 0.01, true); }); tone(65, 1.4, 'sine', 0.3, 35, 0.66, 0.1, true); },
    boss: function () { [98, 98, 147, 196].forEach(function (f, i) { tone(f, 0.45, 'sawtooth', 0.13, null, i * 0.18, 0.02, true); tone(f / 2, 0.45, 'sine', 0.3, null, i * 0.18); ruido(0.2, 0.2, 'lowpass', 600, 80, i * 0.18); }); },
    victory: function () { [392, 523, 659, 784].forEach(function (f, i) { tone(f, 0.22, 'sawtooth', 0.08, null, i * 0.13, 0.01, true); }); [523, 659, 784, 1047].forEach(function (f) { tone(f, 1.4, 'triangle', 0.11, null, 0.55, 0.04, true); }); tone(65, 1.2, 'sine', 0.35, 40, 0, 0.01, true); },
    msg: function () { sino(880, 0, 0.14); sino(1175, 0.1, 0.1); }
  };
  /* sons ligados ao que acontece no combate */
  var ultimo = {};
  function uma(n, ms) { var t = Date.now(); if (t - (ultimo[n] || 0) < ms) return; ultimo[n] = t; play(n); }
  G.bus.on('cast', function (e) { play('cast_' + e.type); });
  G.bus.on('boom', function () { play('boom'); });
  G.bus.on('hitfx', function (e) { uma(e.crit ? 'crit' : 'hit', e.crit ? 120 : 90); });
  G.bus.on('kill', function (e) { if (e.boss) play('victory'); else uma('kill', 100); });
  function play(n) { if (prefs.sfx && SFX[n]) SFX[n](); }
  function music() {
    var SCALE = [262, 294, 330, 392, 440, 523, 587, 659], BASS = [131, 110, 87, 98];
    musicT = setInterval(function () {
      if (!prefs.music || !ac || ac.state !== 'running') return;
      if (step % 8 === 0) tone(BASS[(step / 8) % 4], 2.6, 'sine', 0.12);
      if (step % 2 === 0 || Math.random() < 0.25) tone(SCALE[Math.floor(Math.random() * SCALE.length)], 0.7, 'triangle', 0.045);
      step++;
    }, 340);
  }
  function toggle(k) {
    prefs[k] = !prefs[k];
    try { localStorage.setItem('aurora.som', JSON.stringify(prefs)); } catch (e) { /* sem armazenamento */ }
    return prefs[k];
  }
  ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'].forEach(function (ev) { window.addEventListener(ev, start, true); });
  document.addEventListener('visibilitychange', function () { if (ac) { if (document.hidden) ac.suspend(); else ac.resume(); } });
  document.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('button')) play('click'); }, true);
  G.sound = { play: play, toggle: toggle, prefs: prefs };
})();
