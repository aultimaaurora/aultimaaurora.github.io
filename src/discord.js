/* discord.js: código para ligar a conta do jogo ao bot do Discord (/vincular) */
(function () {
  'use strict';
  var G = window.G;

  function el(tag, cls, text, parent) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  /* sem 0/O e 1/I, para ninguém errar ao digitar */
  function gerar() {
    var letras = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', n = window.crypto.getRandomValues(new Uint8Array(6));
    G.state.discord = Array.prototype.map.call(n, function (b) { return letras[b % letras.length]; }).join('');
    G.save();
  }
  function painel(c) {
    c.textContent = '';
    if (!G.online.gate(c)) return;
    if (!G.state.discord) gerar();
    var card = el('div', 'card gold', null, c);
    el('h3', null, '💬 Ligar ao Discord', card);
    el('p', null, 'No servidor, digite /vincular e preencha:', card);
    el('p', null, 'heroi: ' + G.state.name, card);
    el('h3', null, 'codigo: ' + G.state.discord, card);
    el('p', 'status', 'Espere uns 10 segundos antes de usar. Não mostre o código para ninguém.', card);
    el('button', 'btn', 'Gerar outro código', card).onclick = function () { gerar(); painel(c); };
  }

  G.bus.on('map', function () { G.ui.addPanel('discord', '💬 Discord', painel); });
})();
