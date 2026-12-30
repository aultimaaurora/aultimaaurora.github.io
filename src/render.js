/* render.js: motor 3D WebGL próprio (sem bibliotecas) + modelos e cenários */
(function () {
  'use strict';
  var G = window.G;
  var gl, cv, ov, ctx, prog, pprog, loc = {}, ploc = {}, mesh = {}, ok = false;
  var world = null, worldId = null, decor = [], clock = 0, lastT = 0;
  var parts = [], texts = [], VP = null, shake = 0;

  /* ---------- matrizes (coluna-maior) ---------- */
  function mul(a, b) {
    var o = new Float32Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++)
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  }
  /* translação * rotY * rotX * rotZ * escala */
  function trs(x, y, z, ry, rx, rz, sx, sy, sz) {
    var cy = Math.cos(ry || 0), syy = Math.sin(ry || 0), cx = Math.cos(rx || 0), sxx = Math.sin(rx || 0);
    var cz = Math.cos(rz || 0), szz = Math.sin(rz || 0);
    if (sx == null) sx = 1; if (sy == null) sy = sx; if (sz == null) sz = sx;
    return new Float32Array([
      (cy * cz + syy * sxx * szz) * sx, (cx * szz) * sx, (-syy * cz + cy * sxx * szz) * sx, 0,
      (-cy * szz + syy * sxx * cz) * sy, (cx * cz) * sy, (syy * szz + cy * sxx * cz) * sy, 0,
      (syy * cx) * sz, (-sxx) * sz, (cy * cx) * sz, 0, x, y, z, 1]);
  }
  function persp(fov, asp, n, f) {
    var t = 1 / Math.tan(fov / 2);
    return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]);
  }
  function lookAt(e, c) {
    var z = norm([e[0] - c[0], e[1] - c[1], e[2] - c[2]]), x = norm(cross([0, 1, 0], z)), y = cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]);
  }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function norm(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function rgb(h) { var n = parseInt(h.slice(1), 16); if (h.length === 4) n = parseInt(h.slice(1).replace(/./g, '$&$&'), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; }

  /* ---------- geometria: listas de vértices pos,normal,cor,onda ---------- */
  function tri(o, a, b, c, col, w) {
    var n = norm(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]));
    [a, b, c].forEach(function (p) { o.push(p[0], p[1], p[2], n[0], n[1], n[2], col[0], col[1], col[2], w || 0); });
  }
  function quad(o, a, b, c, d, col, w) { tri(o, a, b, c, col, w); tri(o, a, c, d, col, w); }
  /* tronco de cone de n lados: base em y=0 (raio r0), topo em y=h (raio r1) */
  function frustum(o, x, y, z, r0, r1, h, n, col, a0) {
    a0 = a0 || 0;
    for (var i = 0; i < n; i++) {
      var a = a0 + i / n * 6.2832, b = a0 + (i + 1) / n * 6.2832;
      var p = [x + Math.sin(a) * r0, y, z + Math.cos(a) * r0], q = [x + Math.sin(b) * r0, y, z + Math.cos(b) * r0];
      var s = [x + Math.sin(b) * r1, y + h, z + Math.cos(b) * r1], t = [x + Math.sin(a) * r1, y + h, z + Math.cos(a) * r1];
      if (r1 > 0) { quad(o, p, q, s, t, col); tri(o, t, s, [x, y + h, z], col); } else tri(o, p, q, [x, y + h, z], col);
      tri(o, q, p, [x, y, z], col);
    }
  }
  function box(o, x0, y0, z0, x1, y1, z1, col) {
    quad(o, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], col);
    quad(o, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col);
    quad(o, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], col);
    quad(o, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], col);
    quad(o, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], col);
  }
  function sphereData(o, col, seg, rings) {
    function p(i, j) {
      var a = i / seg * 6.2832, b = j / rings * Math.PI - Math.PI / 2;
      return [Math.cos(b) * Math.sin(a) * 0.5, Math.sin(b) * 0.5, Math.cos(b) * Math.cos(a) * 0.5];
    }
    for (var j = 0; j < rings; j++) for (var i = 0; i < seg; i++) {
      [[p(i, j), p(i + 1, j), p(i + 1, j + 1)], [p(i, j), p(i + 1, j + 1), p(i, j + 1)]].forEach(function (t) {
        t.forEach(function (v) { var n = norm(v); o.push(v[0], v[1], v[2], n[0], n[1], n[2], col[0], col[1], col[2], 0); });
      });
    }
  }
  /* peças dos personagens: cilindros lisos, caixas de quina arredondada e lâmina com fio */
  function ponta3(o, p, n) { o.push(p[0], p[1], p[2], n[0], n[1], n[2], 1, 1, 1, 0); }
  function liso(o, r0, r1, n) {
    var k = r0 - r1;
    for (var i = 0; i < n; i++) {
      var a = i / n * 6.2832, b = (i + 1) / n * 6.2832, m = (a + b) / 2;
      var na = norm([Math.sin(a), k, Math.cos(a)]), nb = norm([Math.sin(b), k, Math.cos(b)]);
      var p = [Math.sin(a) * r0, -0.5, Math.cos(a) * r0], q = [Math.sin(b) * r0, -0.5, Math.cos(b) * r0];
      if (r1 > 0) {
        var s = [Math.sin(b) * r1, 0.5, Math.cos(b) * r1], u = [Math.sin(a) * r1, 0.5, Math.cos(a) * r1];
        ponta3(o, p, na); ponta3(o, q, nb); ponta3(o, s, nb); ponta3(o, p, na); ponta3(o, s, nb); ponta3(o, u, na);
        tri(o, u, s, [0, 0.5, 0], [1, 1, 1]);
      } else { ponta3(o, p, na); ponta3(o, q, nb); ponta3(o, [0, 0.5, 0], norm([Math.sin(m), k, Math.cos(m)])); }
      tri(o, q, p, [0, -0.5, 0], [1, 1, 1]);
    }
  }
  function macia(o, r) {
    var h = 0.5 - r, g = [-0.5, -h - r * 0.55, -h, h, h + r * 0.55, 0.5];
    [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]].forEach(function (face) {
      var eixo = face[0], lado = face[1], e1 = (eixo + 1) % 3, e2 = (eixo + 2) % 3;
      function p(i, j) {
        var q = [0, 0, 0]; q[eixo] = lado * 0.5; q[e1] = g[i]; q[e2] = g[j];
        var c = q.map(function (v) { return Math.max(-h, Math.min(h, v)); }), n = norm([q[0] - c[0], q[1] - c[1], q[2] - c[2]]);
        return { v: [c[0] + n[0] * r, c[1] + n[1] * r, c[2] + n[2] * r], n: n };
      }
      for (var i = 0; i < 5; i++) for (var j = 0; j < 5; j++) {
        var a = p(i, j), b = p(i + 1, j), c = p(i + 1, j + 1), d = p(i, j + 1);
        (lado > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c]).forEach(function (v) { ponta3(o, v.v, v.n); });
      }
    });
  }
  /* lâmina ao longo de z: seção em losango (fio nos lados) e ponta afiada */
  function lamina(o) {
    function sec(z, w, e) { return [[-w, 0, z], [0, e, z], [w, 0, z], [0, -e, z]]; }
    var a = sec(-0.5, 0.42, 0.5), b = sec(0.24, 0.5, 0.45), ponta = [0, 0, 0.5];
    for (var i = 0; i < 4; i++) {
      var j = (i + 1) % 4, c = i % 2 ? [0.82, 0.84, 0.9] : [1, 1, 1];
      quad(o, a[i], a[j], b[j], b[i], c); tri(o, b[i], b[j], ponta, c); tri(o, a[j], a[i], [0, 0, -0.5], c);
    }
  }
  /* bola irregular de cantos macios, mais escura embaixo: copas, moitas e pedras */
  function bolha(o, x, y, z, rx, ry, rz, col, semente, irr, facetada, seg, an) {
    seg = seg || 7; an = an || 5;
    if (G.perf.parts < 0.5) { seg = Math.max(5, Math.round(seg * 0.7)); an = Math.max(3, an - 1); } /* modo leve */
    function p(i, j) {
      var a = i / seg * 6.2832 + semente, b = j / an * Math.PI - Math.PI / 2;
      var k = 1 + (j > 0 && j < an ? (rnd((i % seg) + 1, j, Math.floor(semente * 97) % 89) - 0.5) * irr : 0);
      var n = [Math.cos(b) * Math.sin(a), Math.sin(b), Math.cos(b) * Math.cos(a)];
      return { v: [x + n[0] * rx * k, y + n[1] * ry * k, z + n[2] * rz * k], n: n, c: 0.8 + 0.36 * (j / an) };
    }
    function poe(q) { var c = tint(col, q.c); o.push(q.v[0], q.v[1], q.v[2], q.n[0], q.n[1], q.n[2], c[0], c[1], c[2], 0); }
    for (var j = 0; j < an; j++) for (var i = 0; i < seg; i++) {
      var a = p(i, j), b = p(i + 1, j), c = p(i + 1, j + 1), e = p(i, j + 1);
      [[a, b, c], [a, c, e]].forEach(function (t, m) {
        if ((j === 0 && m === 0) || (j === an - 1 && m === 1)) return;
        if (facetada) tri(o, t[0].v, t[1].v, t[2].v, tint(col, (t[0].c + t[2].c) / 2)); else t.forEach(poe);
      });
    }
  }
  /* saia de pinheiro com a borda recortada em pontas */
  function saia(o, x, y, z, raio, alt, col, giro) {
    var n = 14, topo = [x, y + alt, z], base = tint(col, 0.86), ponta = tint(col, 1.08);
    function borda(i) { var a = i / n * 6.2832 + giro, k = i % 2 ? 0.74 : 1; return [x + Math.sin(a) * raio * k, y + (i % 2 ? alt * 0.14 : 0), z + Math.cos(a) * raio * k]; }
    for (var i = 0; i < n; i++) { var a = borda(i), b = borda(i + 1); tri(o, a, b, topo, i % 2 ? base : ponta); tri(o, b, a, [x, y + alt * 0.22, z], tint(col, 0.6)); }
  }
  function tint2(h, k) { return '#' + rgb(h).map(function (v) { return ('0' + Math.min(255, Math.round(v * 255 * k)).toString(16)).slice(-2); }).join(''); }
  function ruido(x, y) {
    var i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
    u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
    return (rnd(i, j, 201) * (1 - u) + rnd(i + 1, j, 201) * u) * (1 - v) + (rnd(i, j + 1, 201) * (1 - u) + rnd(i + 1, j + 1, 201) * u) * v;
  }
  function mistura(a, b, k) { return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; }
  /* quadrado com uma cor em cada canto (0,1) (1,1) (1,0) (0,0) */
  function chao(o, x, y, h, cores, w) {
    var p = [[x, h, y + 1], [x + 1, h, y + 1], [x + 1, h, y], [x, h, y]];
    [0, 1, 2, 0, 2, 3].forEach(function (i) { o.push(p[i][0], p[i][1], p[i][2], 0, 1, 0, cores[i][0], cores[i][1], cores[i][2], w || 0); });
  }
  /* chão com as sombras de árvores, pedras, paredes e casas (o sol vem da esquerda e da frente) */
  function sombraEm(map, x, z) {
    var k = 0;
    for (var j = Math.floor(z) - 1; j <= Math.floor(z) + 2; j++) for (var i = Math.floor(x) - 2; i <= Math.floor(x) + 1; i++) {
      var c = (map.tiles[j] || '').charAt(i);
      if (c !== 'T' && c !== 'R' && c !== '#') continue;
      var alta = c !== 'R', raio = c === '#' ? 0.95 : alta ? 0.85 : 0.7;
      var d = Math.hypot(x - (i + 0.5 + (alta ? 0.45 : 0.22)), z - (j + 0.5 - (alta ? 0.3 : 0.15)));
      if (d < raio) k = Math.max(k, 1 - d / raio);
    }
    return Math.min(1, k * 1.8);
  }
  function chaoSombra(o, map, x, y, cores) {
    var v = [], n = 0, i, j;
    for (j = 0; j <= 2; j++) for (i = 0; i <= 2; i++) {
      var u = i / 2, w = j / 2, s = sombraEm(map, x + u, y + w);
      var baixo = mistura(cores[0], cores[1], u), cima = mistura(cores[3], cores[2], u), c = mistura(cima, baixo, w);
      n += s;
      v.push([c[0] * (1 - 0.34 * s), c[1] * (1 - 0.31 * s), c[2] * (1 - 0.2 * s)]);
    }
    if (!n) return chao(o, x, y, 0, cores);
    for (j = 0; j < 2; j++) for (i = 0; i < 2; i++) {
      var q = [[i, j + 1], [i + 1, j + 1], [i + 1, j], [i, j]];
      [0, 1, 2, 0, 2, 3].forEach(function (k) { var a = q[k], c = v[a[1] * 3 + a[0]]; o.push(x + a[0] / 2, 0, y + a[1] / 2, 0, 1, 0, c[0], c[1], c[2], 0); });
    }
  }
  /* copas e capim balançam com o vento: marca os pontos altos */
  function vento(o, desde, minimo) { for (var i = desde; i < o.length; i += 10) if (o[i + 1] > minimo) o[i + 9] = 0.3; }
  function upload(data) {
    var b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    return { b: b, n: data.length / 10 };
  }

  /* ---------- relevo ---------- */
  var REL = [0, 0, 0, 0];
  function relevo(map) { return map.theme === undefined && !map.lair && map === G.data.maps.montanha ? [3, 0.4, map.w, map.h] : [0, 0, 0, 0]; }
  function canto(x, z) {
    var px = Math.max(0, Math.min(REL[2], x)), pz = Math.max(0, Math.min(REL[3], z));
    var h = REL[0] * (1 - pz / Math.max(REL[3], 1)) + REL[1] * (Math.sin(px * 0.33 + 1) * Math.sin(pz * 0.41) + 0.6 * Math.sin(px * 0.17 - pz * 0.23));
    return h;
  }
  function alto(x, z) {
    if (!REL[0]) return 0;
    var i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j, b = canto(i + 1, j), a = canto(i, j + 1), d;
    if (fx + fz < 1) { d = canto(i, j); return d + (b - d) * fx + (a - d) * fz; }
    d = canto(i + 1, j + 1);
    return d + (a - d) * (1 - fx) + (b - d) * (1 - fz);
  }

  /* ---------- shaders ---------- */
  var VS = 'attribute vec3 p,n,c;attribute float w;uniform mat4 vp,m;uniform mediump float t;uniform vec4 rel;varying vec3 N,C,P;varying float W;' +
    /* mesma conta de alto() em JavaScript */
    'float G(vec2 v){vec2 p=clamp(v,vec2(0.),rel.zw);float h=rel.x*(1.-p.y/max(rel.w,1.))+rel.y*(sin(p.x*.33+1.)*sin(p.y*.41)+.6*sin(p.x*.17-p.y*.23));' +
    'return h;}' +
    'float H(vec2 v){vec2 i=floor(v),f=v-i;float b=G(i+vec2(1.,0.)),a=G(i+vec2(0.,1.));' +
    'if(f.x+f.y<1.){float d=G(i);return d+(b-d)*f.x+(a-d)*f.y;}float c=G(i+1.);return c+(a-c)*(1.-f.x)+(b-c)*(1.-f.y);}' +
    'void main(){vec4 q=m*vec4(p,1.);if(w>.5){q.y+=sin(t*2.+q.x*1.7+q.z*1.3)*.05;}else if(w>.2){q.x+=sin(t*1.7+q.x*.7+q.z*.9)*.045*min(q.y+.3,1.6);q.z+=sin(t*1.3+q.x*1.1)*.02;}N=mat3(m)*n;' +
    'if(rel.x>0.){vec2 e=vec2(.45,0.);float hx=(H(q.xz+e.xy)-H(q.xz-e.xy))/.9,hz=(H(q.xz+e.yx)-H(q.xz-e.yx))/.9;q.y+=H(q.xz);N=normalize(N);N.x-=hx*max(N.y,0.);N.z-=hz*max(N.y,0.);}' +
    'C=c;P=q.xyz;W=w;gl_Position=vp*q;}';
  var FS = 'precision mediump float;varying vec3 N,C,P;varying float W;uniform vec3 col,fog,sun,sky,eye,hero;uniform float alpha,glow,t,far,corta;' +
    'void main(){if(corta>.5){vec3 q=P-hero;float h=q.y+.7;if(q.z>.2&&abs(q.x)<1.25&&h>.3&&h>q.z*1.27-.5&&h<q.z*1.27+1.9&&mod(floor(gl_FragCoord.x)+floor(gl_FragCoord.y),2.)<.5)discard;}vec3 n=normalize(N);vec3 base=C*col;float d=max(dot(n,normalize(vec3(-.4,.85,.35))),0.);' +
    'float nuv=sin(P.x*.23+t*.22)*sin(P.z*.31-t*.16)+.6*sin((P.x-P.z)*.13+t*.11);d*=1.-.22*smoothstep(.35,1.1,nuv);' +
    'base*=1.+step(.9,n.y)*.09*sin(P.x*1.7+sin(P.z*1.3)*2.)*sin(P.z*1.9+sin(P.x*.9)*2.);' +
    'vec3 l=mix(sky*.55,sky,n.y*.5+.5)+sun*d*vec3(1.02,.96,.86);float hd=distance(P,hero);l+=vec3(.14,.1,.05)*max(0.,1.-hd/3.5);' +
    'if(W>.5&&W<1.5)l=mix(l,vec3(1.02,1.05,1.1),.75);'+
    'if(W>.5){base+=pow(max(0.,sin(P.x*3.+t*2.)*sin(P.z*3.-t*1.5)),6.)*.35;float o=1.-abs(sin(P.z*2.1+sin(P.x*1.1+t*.9)*1.3-t*.7));base+=vec3(.5,.75,.8)*pow(o,14.)*.22*(.5+.5*sin(P.x*.6-t*.5));}' +
    'vec3 v=normalize(eye-P);float side=1.-step(.9,n.y);base*=1.-.26*side*(1.-smoothstep(0.,.75,P.y))*step(-.01,P.y);l+=sky*pow(1.-max(dot(n,v),0.),3.)*.55*side;'+
    'vec3 lit=base*l+vec3(pow(max(dot(n,normalize(v+vec3(-.4,.85,.35))),0.),24.))*.14*side;'+
    'lit*=mix(vec3(.92,.95,1.1),vec3(1.07,1.01,.92),smoothstep(0.,.8,d))*.94;'+
    'float g=dot(lit,vec3(.3,.6,.1));lit=mix(vec3(g),lit,1.16);lit=mix(lit,lit*lit*(3.-2.*lit),.16*step(g,1.));lit=min(lit,.8)+.17*(1.-exp(-max(lit-.8,0.)*3.));'+
    'vec3 c=mix(lit,base,glow);float f=clamp((distance(P,eye)-distance(hero,eye)-5.)/far,0.,.9);' +
    'gl_FragColor=vec4(mix(c,fog,f),alpha);}';
  var PVS = 'attribute vec3 p;attribute vec4 c;attribute float s;uniform mat4 vp;uniform float k;varying vec4 C;void main(){C=c;gl_Position=vp*vec4(p,1.);gl_PointSize=s*k/gl_Position.w;}';
  var PFS = 'precision mediump float;varying vec4 C;void main(){float d=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(C.rgb,C.a*max(0.,1.-d*d));}';
  function program(v, f) {
    var p = gl.createProgram();
    [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]].forEach(function (x) {
      var s = gl.createShader(x[0]); gl.shaderSource(s, x[1]); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    });
    gl.linkProgram(p); return p;
  }

  var pbuf;
  function setup() {
    cv = document.getElementById('screen');
    ov = document.getElementById('overlay');
    if (!cv) return false;
    gl = cv.getContext('webgl', { antialias: G.perf.suave, powerPreference: 'high-performance' });
    if (!gl) return false;
    ctx = ov.getContext('2d');
    prog = program(VS, G.perf.simples ? FS.replace(/if\(corta>\.5\)\{.*?discard;\}/, '') : FS); pprog = program(PVS, PFS);
    ['p', 'n', 'c', 'w'].forEach(function (a) { loc[a] = gl.getAttribLocation(prog, a); });
    ['vp', 'm', 't', 'col', 'fog', 'sun', 'sky', 'eye', 'hero', 'alpha', 'glow', 'rel', 'far', 'corta'].forEach(function (u) { loc[u] = gl.getUniformLocation(prog, u); });
    ['p', 'c', 's'].forEach(function (a) { ploc[a] = gl.getAttribLocation(pprog, a); });
    ploc.vp = gl.getUniformLocation(pprog, 'vp'); ploc.k = gl.getUniformLocation(pprog, 'k');
    pbuf = gl.createBuffer();
    var w = [1, 1, 1], d;
    d = []; macia(d, 0.16); mesh.box = upload(d);
    d = []; box(d, -0.5, -0.5, -0.5, 0.5, 0.5, 0.5, w); mesh.boxLeve = upload(d);
    d = []; sphereData(d, w, 16, 11); mesh.ball = upload(d);
    d = []; sphereData(d, w, 6, 4); mesh.rock = upload(d);
    d = []; sphereData(d, w, 8, 6); mesh.ballLeve = upload(d);
    d = []; liso(d, 0.5, 0, 14); mesh.cone = upload(d);
    d = []; liso(d, 0.5, 0.5, 16); mesh.cyl = upload(d);
    d = []; liso(d, 0.5, 0.3, 16); mesh.taper = upload(d);
    d = []; lamina(d); mesh.lamina = upload(d);
    d = []; tri(d, [0, 0, 0.5], [1, 0, 0.5], [0, 1, 0.5], w); tri(d, [0, 0, -0.5], [0, 1, -0.5], [1, 0, -0.5], w); mesh.tri = upload(d);
    ok = true;
    return true;
  }

  /* ---------- modelos prontos (KayKit, CC0): ver modelos.js ---------- */
  var lidos = {};
  function lerModelo(nome) {
    if (lidos[nome]) return lidos[nome];
    var bruto = atob(G.modelos[nome].d), n = bruto.length / 9, pos = new Float32Array(n * 3), cor = new Float32Array(n * 3);
    for (var i = 0; i < n; i++) for (var e = 0; e < 3; e++) {
      var v = bruto.charCodeAt(i * 9 + e * 2) | (bruto.charCodeAt(i * 9 + e * 2 + 1) << 8);
      pos[i * 3 + e] = (v > 32767 ? v - 65536 : v) / 30000;
      cor[i * 3 + e] = bruto.charCodeAt(i * 9 + 6 + e) / 255;
    }
    return (lidos[nome] = { n: n, pos: pos, cor: cor, tam: G.modelos[nome].t });
  }
  /* coloca o modelo no mapa: base em (x, y, z), com largura sx, altura sy e fundo sz */
  function modelo(o, nome, x, y, z, sx, sy, sz, giro, pintar) {
    var m = lerModelo(nome), cs = Math.cos(giro || 0), sn = Math.sin(giro || 0);
    for (var t = 0; t < m.n; t += 3) {
      var p = [], c = null;
      for (var k = 0; k < 3; k++) {
        var i = (t + k) * 3, px = m.pos[i] * sx, pz = m.pos[i + 2] * sz;
        p.push([x + px * cs + pz * sn, y + m.pos[i + 1] * sy, z - px * sn + pz * cs]);
      }
      c = [m.cor[t * 3], m.cor[t * 3 + 1], m.cor[t * 3 + 2]];
      if (pintar) c = pintar(c, (m.pos[t * 3 + 1] + m.pos[t * 3 + 4] + m.pos[t * 3 + 7]) / 3);
      tri(o, p[0], p[1], p[2], c);
    }
  }
  /* troca a cor mantendo o claro e o escuro do modelo */
  function pintura(hex, base) {
    var a = color(hex);
    return function (c) { var l = Math.max(0.6, Math.min(1.35, (c[0] + c[1] + c[2]) / base)); return [a[0] * l, a[1] * l, a[2] * l]; };
  }
  var TELHAS = ['red', 'blue', 'yellow', 'green'];

  var bound = null, uA = -1, uG = -1, uC = null;
  function bind(m) {
    if (bound === m) return;
    bound = m;
    gl.bindBuffer(gl.ARRAY_BUFFER, m.b);
    [['p', 3, 0], ['n', 3, 12], ['c', 3, 24], ['w', 1, 36]].forEach(function (a) {
      gl.enableVertexAttribArray(loc[a[0]]);
      gl.vertexAttribPointer(loc[a[0]], a[1], gl.FLOAT, false, 40, a[2]);
    });
  }
  var colorCache = {};
  var tintNow = null, tinted = {};
  function retint(h) {
    var key = h + tintNow;
    if (tinted[key]) return tinted[key];
    var a = rgb(h), t = rgb(tintNow), l = a[0] * 0.3 + a[1] * 0.6 + a[2] * 0.1;
    if (l > 0.86) return (tinted[key] = a);
    var k = 0.45 + l * 1.3;
    return (tinted[key] = [Math.min(1, t[0] * k), Math.min(1, t[1] * k), Math.min(1, t[2] * k)]);
  }
  function color(h) { return colorCache[h] || (colorCache[h] = rgb(h)); }
  /* contorno escuro de desenho animado em personagens, monstros e pets: a peça um pouco maior, só pelo lado de dentro */
  var contorno = false, TINTA = [0.11, 0.06, 0.13];
  function delinear(m, mx, a) {
    var i, L = [], M = new Float32Array(mx);
    for (i = 0; i < 3; i++) L[i] = Math.hypot(mx[i * 4], mx[i * 4 + 1], mx[i * 4 + 2]);
    if (Math.min(L[0], L[1], L[2]) < 0.085) return;
    for (i = 0; i < 3; i++) { var k = (L[i] + 0.055) / L[i]; M[i * 4] *= k; M[i * 4 + 1] *= k; M[i * 4 + 2] *= k; }
    bind(m);
    gl.uniformMatrix4fv(loc.m, false, M);
    gl.uniform3fv(loc.col, uC = TINTA);
    if (uA !== a) gl.uniform1f(loc.alpha, uA = a);
    gl.uniform1f(loc.glow, uG = 1);
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT);
    gl.drawArrays(gl.TRIANGLES, 0, m.n);
    gl.disable(gl.CULL_FACE);
  }
  /* o mapa: o que vem antes e depois das fileiras sempre; das fileiras, só as perto do herói */
  function mundo(s) {
    var L = world.linhas, m = trs(0, 0, 0), branco = [1, 1, 1];
    if (!s || !L || L.length < 2) { put(world, m, branco); return; }
    var em = cv.clientWidth < cv.clientHeight, longe = world.alto ? 24 : em ? 18 : 13, perto = world.alto ? 14 : em ? 12 : 9;
    var i = Math.max(0, Math.min(L.length - 1, Math.floor(s.y) - longe + world.borda));
    var j = Math.max(0, Math.min(L.length - 1, Math.floor(s.y) + perto + world.borda));
    [[0, L[0]], [L[i], L[j] - L[i]], [L[L.length - 1], world.n - L[L.length - 1]]].forEach(function (f) {
      if (f[1] <= 0) return;
      world.de = f[0]; world.quantos = f[1]; put(world, m, branco);
    });
    world.de = 0; world.quantos = null;
  }
  function comContorno(fn) { contorno = G.perf.parts >= 0.7; fn(); contorno = false; }
  function put(m, matrix, col, o) {
    if (m === mesh.ball && G.perf.parts < 0.7) m = mesh.ballLeve; /* bolinha com menos da metade dos triângulos */
    if (m === mesh.box && G.perf.parts < 0.7) m = mesh.boxLeve;
    bind(m);
    gl.uniformMatrix4fv(loc.m, false, matrix);
    var a = o && o.a != null ? o.a : 1, e = o && o.e || 0;
    if (uC !== col) gl.uniform3fv(loc.col, uC = col);
    if (uA !== a) gl.uniform1f(loc.alpha, uA = a);
    if (uG !== e) gl.uniform1f(loc.glow, uG = e);
    gl.drawArrays(gl.TRIANGLES, m.de || 0, m.quantos != null ? m.quantos : m.n);
    if (contorno && a === 1 && e < 0.5) { delinear(m, matrix, a); uC = null; }
  }
  /* peça de um modelo, em coordenadas locais */
  var flash = 0;
  function P(base, shape, x, y, z, sx, sy, sz, col, o) {
    o = o || {};
    put(mesh[shape], mul(base, trs(x, y, z, o.ry, o.rx, o.rz, sx, sy, sz)), flash ? [1, 1, 1] : (tintNow ? retint(col) : color(col)), flash ? { e: 0.8 } : o);
  }
  function shadow(x, z, r) { put(mesh.cyl, trs(x, 0.012, z, 0, 0, 0, r * 2, 0.01, r * 2), [0, 0, 0], { a: 0.28, e: 1 }); }
  function J(base, x, y, z, rx, ry, rz) { return mul(base, trs(x, y, z, ry, rx, rz, 1)); }

  /* peça esticada de um ponto a outro: é o que mantém braços, pernas, asas e correntes ligados */
  function seg(base, a, b, r, col, o, shape) {
    var y = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len = Math.hypot(y[0], y[1], y[2]) || 0.001, u = [y[0] / len, y[1] / len, y[2] / len];
    var x = norm(cross(u, Math.abs(u[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1])), z = cross(x, u);
    var m = new Float32Array([x[0] * r, x[1] * r, x[2] * r, 0, y[0], y[1], y[2], 0, z[0] * r, z[1] * r, z[2] * r, 0, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, 1]);
    part(mul(base, m), shape || 'cyl', col, o);
  }
  function part(m, shape, col, o) { put(mesh[shape], m, flash ? [1, 1, 1] : (tintNow ? retint(col) : color(col)), flash ? { e: 0.8 } : o || {}); }
  function face(base, a, b, c, col, o) {
    var u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = norm(cross(u, v));
    part(mul(base, new Float32Array([u[0], u[1], u[2], 0, v[0], v[1], v[2], 0, n[0] * 0.02, n[1] * 0.02, n[2] * 0.02, 0, a[0], a[1], a[2], 1])), 'tri', col, o);
  }
  /* asa presa no ombro: dois ossos e a pele (ou as penas) penduradas neles */
  function wing(base, k, root, flap, span, bone, skin, feathers, o) {
    function pt(x, y, z) { return [root[0] + k * x * span, root[1] + y * span, root[2] + z * span]; }
    var el = pt(0.48, 0.26 + flap * 0.3, 0), tip = pt(1.05, 0.12 + flap * 0.75, -0.14);
    part(mul(base, trs(root[0], root[1], root[2], 0, 0, 0, span * 0.22)), 'ball', bone, o);
    seg(base, root, el, span * 0.11, bone, o); seg(base, el, tip, span * 0.075, bone, o);
    part(mul(base, trs(el[0], el[1], el[2], 0, 0, 0, span * 0.13)), 'ball', bone, o);
    var low = pt(0.12, -0.06, -0.46), mid = pt(0.55, flap * 0.25 - 0.02, -0.56), far = pt(0.86, flap * 0.5, -0.5);
    face(base, root, el, low, skin, o); face(base, el, mid, low, skin, o); face(base, el, tip, mid, skin, o); face(base, tip, far, mid, skin, o);
    if (feathers) for (var i = 0; i < 6; i++) {
      var u = (i + 1) / 6, at = i < 3 ? [root[0] + (el[0] - root[0]) * u * 2, root[1] + (el[1] - root[1]) * u * 2, root[2]] : [el[0] + (tip[0] - el[0]) * (u - 0.5) * 2, el[1] + (tip[1] - el[1]) * (u - 0.5) * 2, el[2] + (tip[2] - el[2]) * (u - 0.5) * 2];
      seg(base, at, [at[0] + k * span * 0.16 * u, at[1] - span * (0.2 + u * 0.1), at[2] - span * (0.3 + u * 0.16)], span * 0.14, feathers[i % feathers.length], o, 'cone');
    }
  }
  /* o que as cenas contam sobre cada chefe: correntes, espelho, coroa, trono... */
  var freed = false, anchor = null;
  function spot(x, y, z) { return trs(x, y, z, 0, 0, 0, 1); }
  function local(m, x, y, z) { return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]]; }
  function chain(a, b, sag, col) {
    var n = Math.max(6, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 0.17)), prev = a, I = spot(0, 0, 0);
    for (var i = 1; i <= n; i++) {
      var k = i / n, q = [a[0] + (b[0] - a[0]) * k, Math.max(0.07, a[1] + (b[1] - a[1]) * k - Math.sin(k * Math.PI) * sag), a[2] + (b[2] - a[2]) * k];
      seg(I, prev, q, i % 2 ? 0.14 : 0.07, i % 2 ? col : '#2f6b48', { e: i % 2 ? 0.8 : 0.3 });
      prev = q;
    }
  }
  function throne(x, z, col, gem) {
    var b = spot(x, 0, z);
    P(b, 'box', 0, 0.25, 0, 1.5, 0.5, 1.1, col); P(b, 'box', 0, 1.6, -0.55, 1.5, 2.6, 0.24, col);
    [-1, 1].forEach(function (k) { P(b, 'box', k * 0.82, 0.72, 0, 0.2, 0.5, 1.1, col); P(b, 'cone', k * 0.7, 3.15, -0.55, 0.26, 0.6, 0.26, '#c9a23a', { e: 0.3 }); });
    P(b, 'box', 0, 1.7, -0.41, 0.95, 1.7, 0.05, '#4a1030'); P(b, 'ball', 0, 2.62, -0.4, 0.3, 0.3, 0.14, gem, { e: 0.9 });
  }
  function mirrorStand(x, z, glass, frame, broken) {
    var b = spot(x, 0, z);
    P(b, 'box', 0, 0.08, 0, 0.9, 0.16, 0.4, frame);
    [-0.48, 0.48].forEach(function (k) { P(b, 'box', k, 0.95, 0, 0.12, 1.7, 0.12, frame); });
    P(b, 'box', 0, 1.82, 0, 1.08, 0.14, 0.14, frame);
    if (!broken) P(b, 'box', 0, 0.95, 0, 0.86, 1.6, 0.05, glass, { a: 0.85, e: 0.35 });
    else for (var i = 0; i < 7; i++) P(b, 'rock', Math.sin(i * 2.3) * 0.7, 0.08, 0.4 + Math.cos(i * 1.7) * 0.4, 0.22, 0.05, 0.16, glass, { e: 0.7, ry: i });
  }

  /* ---------- humanoide (herói e NPCs) ---------- */
  /* cada arma tem o formato do nome; o cabo fica na mão e a ponta para a frente */
  function weapon(m, wp, atk) {
    var c = wp.color, id = wp.id || 'madeira', lit = atk > 0 ? { e: 0.85 } : wp.glow ? { e: 0.45 } : { e: 0.08 }, i;
    function grip(len, col) { P(m, 'box', 0, 0, len / 2 - 0.1, 0.055, 0.055, len, col || '#6b4226'); }
    function tip(z, w, h, col) { P(m, 'lamina', 0, 0, z, w, 0.06, h, col, lit); }
    function punho(col, gema) { /* empunhadura enrolada em couro, com pomo e joia */
      grip(0.2, col);
      for (var k = 0; k < 4; k++) P(m, 'cyl', 0, 0, -0.07 + k * 0.045, 0.072, 0.016, 0.072, '#c9a070', { rx: 1.5708 });
      P(m, 'ball', 0, 0, -0.135, 0.1, 0.085, 0.09, '#d9b04a'); P(m, 'ball', 0, 0.042, -0.135, 0.045, 0.02, 0.045, gema || c, { e: 0.9 });
    }
    if (wp.kind === 'machado') {
      grip(0.82);
      if (id === 'presa') {
        for (i = 0; i < 6; i++) P(m, 'cone', 0.04 + i * 0.055, 0, 0.66 + Math.sin(i * 0.5) * 0.1, 0.17 - i * 0.018, 0.17, 0.09, i > 3 ? '#fff0d0' : c, { rz: -1.57 - i * 0.14, e: lit.e });
        P(m, 'ball', 0, 0, 0.64, 0.16, 0.12, 0.16, '#4a1a12');
      } else {
        P(m, 'box', 0.11, 0, 0.6, 0.18, 0.07, 0.17, c, lit);
        P(m, 'ball', 0.22, 0, 0.6, 0.18, 0.055, 0.44, c, lit);
        P(m, 'ball', 0.29, 0, 0.6, 0.08, 0.035, 0.38, '#f2f6ff', { e: 0.6 });
        P(m, 'cyl', 0, 0, 0.6, 0.12, 0.2, 0.12, '#59505e', { rx: 1.5708 });
        P(m, 'ball', 0, 0.04, 0.6, 0.06, 0.04, 0.06, '#ffd84a', { e: 0.8 });
        P(m, 'cone', -0.09, 0, 0.6, 0.08, 0.14, 0.05, c, { rz: 1.57, e: lit.e });
        tip(0.79, 0.09, 0.14, '#c9a23a');
      }
    } else if (wp.kind === 'martelo') {
      grip(0.78);
      P(m, 'box', 0, 0, 0.66, 0.46, 0.25, 0.27, c, lit);
      [-0.2, 0.2].forEach(function (x) { P(m, 'box', x, 0, 0.66, 0.07, 0.29, 0.31, '#59505e'); });
      P(m, 'ball', 0, 0.13, 0.66, 0.11, 0.05, 0.11, '#6ee7ff', { e: 1 });
    } else if (wp.kind === 'lanca') {
      P(m, 'box', 0, 0, 0.36, 0.042, 0.042, 1.3, '#8a5a32');
      P(m, 'ball', 0, 0, 1.02, 0.09, 0.09, 0.09, '#c9a23a');
      tip(1.2, 0.18, 0.34, c);
      if (id === 'coral') { P(m, 'box', 0, 0, 1.08, 0.42, 0.045, 0.06, c, lit); [-0.19, 0.19].forEach(function (x) { P(m, 'box', x, 0, 1.2, 0.05, 0.04, 0.2, c, lit); P(m, 'cone', x, 0, 1.37, 0.09, 0.18, 0.04, c, { rx: 1.57, e: lit.e }); }); }
      P(m, 'cone', 0, -0.09, 0.98, 0.1, 0.2, 0.04, id === 'gelo' ? '#7fd8ff' : '#2fb5a8', { rz: 3.14 });
      if (id === 'gelo') [-1, 1].forEach(function (k) { P(m, 'cone', k * 0.09, 0, 1.08, 0.07, 0.24, 0.04, '#e8fbff', { rx: 1.57, rz: -k * 0.5, e: 0.8 }); });
      else [-1, 1].forEach(function (k) { P(m, 'cone', k * 0.09, 0, 1.06, 0.05, 0.18, 0.04, c, { rx: 1.57, e: lit.e }); });
    } else if (id === 'vidro') {
      punho('#5a3a6a', '#8ff0ff');
      P(m, 'box', 0, 0, 0.1, 0.24, 0.07, 0.07, '#e3b64f');
      for (i = 0; i < 7; i++) P(m, 'box', i * i * 0.006, 0, 0.18 + i * 0.105, 0.1 + i * 0.012, 0.03, 0.13, c, lit);
      P(m, 'cone', 0.3, 0, 0.93, 0.16, 0.2, 0.04, c, { rx: 1.57, rz: -0.6, e: lit.e });
    } else {
      var big = id === 'infinito' ? 1.45 : id === 'aurora' ? 1.3 : id === 'brasa' || id === 'cristal' ? 1.15 : 1, len = 0.62 * big, z = 0.1 + len / 2;
      var pau = id === 'madeira', ouro = pau ? '#8a5a32' : '#e3b64f';
      punho(pau ? '#5b3a24' : '#33222e');
      /* guarda curvada para a frente, com joia no meio */
      P(m, 'box', 0, 0, 0.1, id === 'aurora' ? 0.2 : 0.15, 0.075, 0.075, ouro);
      [-1, 1].forEach(function (k) {
        var larg = id === 'aurora' ? 0.2 : 0.14;
        P(m, 'box', k * (larg * 0.5 + 0.05), 0, 0.125, larg, 0.05, 0.055, ouro, { ry: -k * 0.45 });
        P(m, 'ball', k * (larg + 0.04), 0, 0.165, 0.065, 0.06, 0.065, pau ? '#a8794a' : '#fff0b0', { e: pau ? 0 : 0.4 });
      });
      if (!pau) P(m, 'ball', 0, 0.042, 0.1, 0.06, 0.03, 0.06, c, { e: 1 });
      if (id === 'aurora') [-1, 1].forEach(function (k) { P(m, 'lamina', k * 0.17, 0, 0.23, 0.07, 0.035, 0.22, '#fff3b0', { ry: k * 0.5, e: 1 }); });
      P(m, 'lamina', 0, 0, z + 0.05 * big, 0.14 * big, 0.05, len + 0.12 * big, c, lit);
      /* vinco central que reflete a luz */
      P(m, 'box', 0, 0.026, z - 0.01, 0.024, 0.01, len * 0.82, pau ? '#a8794a' : '#ffffff', { e: 0.7 });
      if (id === 'cristal') for (i = 0; i < 4; i++) P(m, 'cone', i % 2 ? 0.075 : -0.075, 0, 0.24 + i * 0.13, 0.06, 0.16, 0.03, '#cdf2ff', { rx: 1.57, rz: i % 2 ? -0.6 : 0.6, e: 0.8 });
      if (id === 'brasa') for (i = 0; i < 4; i++) P(m, 'cone', 0, 0.08, 0.24 + i * 0.14, 0.07, 0.13 + Math.sin(clock * 12 + i * 2) * 0.05, 0.05, i % 2 ? '#ffd23f' : '#ff5a1f', { e: 1, a: 0.9 });
      if (id === 'aurora') P(m, 'ball', 0, 0, z, 0.3, 0.14, len * 1.2, '#ffe36b', { e: 1, a: 0.18 });
      if (id === 'infinito') { P(m, 'ball', 0, 0, z, 0.38, 0.16, len * 1.25, c, { e: 1, a: 0.22 }); for (i = 0; i < 5; i++) P(m, 'rock', Math.sin(clock * 4 + i * 1.26) * 0.16, Math.cos(clock * 4 + i * 1.26) * 0.12, 0.2 + i * 0.17, 0.07, 0.07, 0.07, ['#ff6a6a', '#ffd23f', '#6fffa0', '#6fd0ff', '#d07aff'][i], { e: 1 }); }
    }
  }
  /* cada armadura muda o peito, os ombros e as costas */
  function armorSet(b, id, c, sw) {
    var i;
    function plate(col, gem) { P(b, 'taper', 0, 0.68, 0.01, 0.52, 0.36, 0.38, col); P(b, 'ball', 0, 0.71, 0.19, 0.12, 0.12, 0.06, gem, { e: 0.8 }); }
    function cape(col) { P(b, 'box', 0, 0.56, -0.23, 0.46, 0.66, 0.035, col, { rx: 0.2 + Math.abs(sw) * 0.3 }); }
    function pads(shape, col, sx, sy, sz, y, tilt, e) { [-1, 1].forEach(function (k) { P(b, shape, k * 0.32, y, 0, sx, sy, sz, col, { rz: -k * tilt, e: e || 0 }); }); }
    if (id === 'couro') { P(b, 'taper', 0, 0.66, 0, 0.5, 0.34, 0.36, c); [-1, 1].forEach(function (k) { P(b, 'box', k * 0.08, 0.68, 0.19, 0.05, 0.36, 0.03, '#5b3416', { rz: k * 0.5 }); }); pads('ball', '#7a4a22', 0.2, 0.13, 0.22, 0.86, 0.2); }
    else if (id === 'ferro') { plate(c, '#c0392b'); pads('ball', '#dfe5f0', 0.28, 0.2, 0.28, 0.88, 0.25); P(b, 'box', 0, 0.55, 0.19, 0.34, 0.06, 0.03, '#59606e'); }
    else if (id === 'cristal') { plate(c, '#ffffff'); pads('ball', c, 0.24, 0.17, 0.24, 0.87, 0.2, 0.3); pads('cone', '#dff6ff', 0.12, 0.32, 0.12, 1.03, 0.5, 0.8); }
    else if (id === 'brasa') { plate(c, '#ffd23f'); pads('ball', '#8a2410', 0.3, 0.2, 0.3, 0.88, 0.3); pads('cone', '#ffb02e', 0.1, 0.3, 0.1, 1.03, 0.75, 0.9); cape('#9c1f14'); }
    else if (id === 'escama') { plate(c, '#ffe36b'); for (i = 0; i < 9; i++) P(b, 'cone', (i % 3 - 1) * 0.13, 0.57 + Math.floor(i / 3) * 0.11, 0.2, 0.12, 0.1, 0.03, i % 2 ? '#1f7a4c' : '#4fd08a', { rz: 3.14 }); pads('ball', '#1f7a4c', 0.3, 0.2, 0.3, 0.88, 0.3); pads('cone', '#f5e6c0', 0.09, 0.28, 0.09, 1.02, 0.6); cape('#14573a'); }
    else if (id === 'coral') { plate(c, '#9ff0ff'); pads('ball', c, 0.3, 0.2, 0.3, 0.88, 0.3); pads('cone', '#ffd0c0', 0.08, 0.3, 0.08, 1.04, 0.35); pads('cone', '#ff9aa8', 0.08, 0.24, 0.08, 1.0, 1.0); cape('#1f6f8a'); }
    else if (id === 'areia') { plate(c, '#2a6ae0'); for (i = 0; i < 5; i++) P(b, 'box', (i - 2) * 0.09, 0.86 - Math.abs(i - 2) * 0.03, 0.2, 0.07, 0.09, 0.03, i % 2 ? '#2a6ae0' : '#ffd84a', { e: 0.4 }); pads('box', '#ffd84a', 0.26, 0.09, 0.28, 0.9, 0.35, 0.4); cape('#e8e0c0'); }
    else if (id === 'celeste') { plate(c, '#7ad7ff'); pads('ball', '#ffffff', 0.3, 0.2, 0.3, 0.89, 0.25, 0.3); [-1, 1].forEach(function (k) { var wg = J(b, k * 0.14, 0.82, -0.24, 0, k * (0.4 + Math.sin(clock * 3) * 0.22), 0); for (var f = 0; f < 4; f++) P(wg, 'ball', k * (0.22 + f * 0.13), 0.12 - f * 0.1, 0, 0.34 - f * 0.04, 0.12, 0.03, '#f4f8ff', { e: 0.6, rz: k * (0.5 - f * 0.22) }); }); }
    else if (id === 'vazio') { plate('#1a0a30', '#ff4ad0'); pads('rock', c, 0.34, 0.24, 0.34, 0.9, 0.3, 0.2); pads('cone', '#ff4ad0', 0.11, 0.44, 0.11, 1.08, 0.65, 0.9); cape('#12061f'); for (i = 0; i < 4; i++) P(b, 'rock', Math.sin(clock * 2 + i * 1.57) * 0.55, 0.6 + Math.sin(clock * 3 + i) * 0.2, Math.cos(clock * 2 + i * 1.57) * 0.55, 0.09, 0.13, 0.09, '#ff6ad0', { e: 1 }); }
    else if (id === 'divina') { plate('#fff7d0', '#ff3ad0'); pads('ball', '#ffd700', 0.34, 0.24, 0.34, 0.9, 0.25, 0.5); pads('cone', '#ff3ad0', 0.1, 0.42, 0.1, 1.09, 0.6, 0.9); pads('cone', '#3affe0', 0.08, 0.3, 0.08, 1.02, 1.1, 0.9); cape('#3a0a4a'); [-1, 1].forEach(function (k) { var wg = J(b, k * 0.14, 0.84, -0.26, 0, k * (0.4 + Math.sin(clock * 3) * 0.22), 0); for (var q = 0; q < 5; q++) P(wg, 'ball', k * (0.25 + q * 0.11), 0.28 - q * 0.13, 0, 0.55 - q * 0.05, 0.13, 0.04, q % 2 ? '#ffd700' : '#fff7d0', { e: 0.8, rz: k * (0.7 - q * 0.13) }); }); P(b, 'ball', 0, 1.6, 0, 0.34, 0.04, 0.34, '#fff3a0', { e: 1, a: 0.8 }); }
    else { plate(c, '#ffffff'); pads('ball', '#ffd84a', 0.32, 0.21, 0.32, 0.89, 0.25, 0.25); pads('cone', c, 0.12, 0.36, 0.12, 1.06, 0.55, 0.6); cape(c); P(b, 'ball', 0, 0.95, -0.26, 0.6, 0.6, 0.06, c, { e: 1, a: 0.2 }); }
  }

  /* toda armadura ganha gola, cinturão com fivela, fraldas de placas e rebites nos ombros */
  function armorExtra(b, c, sw) {
    var borda = '#e9d28a';
    P(b, 'cyl', 0, 0.86, 0, 0.32, 0.07, 0.28, c); P(b, 'cyl', 0, 0.895, 0, 0.3, 0.018, 0.265, borda, { e: 0.3 });
    P(b, 'cyl', 0, 0.48, 0, 0.49, 0.085, 0.38, '#4a2f1e'); P(b, 'box', 0, 0.48, 0.19, 0.13, 0.1, 0.035, borda, { e: 0.35 }); P(b, 'ball', 0, 0.48, 0.21, 0.055, 0.055, 0.03, c, { e: 0.9 });
    [-1, 0, 1].forEach(function (k) {
      var x = k * 0.15, z = 0.175 - Math.abs(k) * 0.035, rx = -0.16 - Math.abs(sw) * 0.3;
      P(b, 'box', x, 0.37, z, 0.135, 0.17, 0.045, c, { rx: rx, ry: k * 0.45 }); P(b, 'box', x, 0.3, z + 0.012, 0.14, 0.028, 0.05, borda, { rx: rx, ry: k * 0.45 });
    });
    [-1, 1].forEach(function (k) {
      P(b, 'ball', k * 0.33, 0.83, 0.1, 0.05, 0.05, 0.05, borda, { e: 0.4 });
      P(b, 'box', k * 0.215, 0.66, 0.02, 0.05, 0.3, 0.2, c);
    });
    P(b, 'box', 0, 0.6, 0.205, 0.03, 0.14, 0.02, borda, { e: 0.3 });
  }

  /* ---------- personagens animados (KayKit, CC0) ---------- */
  var BONECOS = {}, MALHAS = {};
  function bytes(t) { var s = atob(t), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
  function boneco(nome) {
    var B = BONECOS[nome];
    if (B) return B;
    var d = G.personagens[nome];
    B = BONECOS[nome] = { d: d, anim: {}, partes: d.partes.map(function (p) { return { junta: p[0], grupo: p[1], n: p[2], bin: bytes(p[3]) }; }) };
    Object.keys(d.anim).forEach(function (k) {
      var a = bytes(d.anim[k]), q = new Int16Array(a.buffer), f = new Float32Array(q.length);
      for (var i = 0; i < q.length; i++) f[i] = q[i] / 8000;
      B.anim[k] = f;
    });
    return B;
  }
  /* uma malha por peça, já pintada com a pele, o cabelo e a roupa escolhidos */
  function pintada(nome, i, tons) {
    var chave = nome + i + tons.join('');
    if (MALHAS[chave]) return MALHAS[chave];
    var B = boneco(nome), p = B.partes[i], v = new DataView(p.bin.buffer), data = [];
    var alvo = [null, color(tons[0]), color(tons[1]), color(tons[2]), color(tons[3])];
    for (var o = p.n * 13; o < p.bin.length; o += 2) {
      var k = v.getUint16(o, true) * 13;
      var r = p.bin[k + 9] / 255, g = p.bin[k + 10] / 255, b = p.bin[k + 11] / 255, cl = p.bin[k + 12];
      if (cl === 4) { r = alvo[4][0]; g = alvo[4][1]; b = alvo[4][2]; }
      else if (cl) { var f = Math.min(1.35, (r * 0.3 + g * 0.6 + b * 0.1) * 255 / B.d.lum[cl]); r = Math.min(1, alvo[cl][0] * f); g = Math.min(1, alvo[cl][1] * f); b = Math.min(1, alvo[cl][2] * f); }
      data.push(v.getInt16(k, true) / 10000, v.getInt16(k + 2, true) / 10000, v.getInt16(k + 4, true) / 10000,
        v.getInt8(k + 6) / 127, v.getInt8(k + 7) / 127, v.getInt8(k + 8) / 127, r, g, b, 0);
    }
    return (MALHAS[chave] = upload(data));
  }
  function matriz(a, b, t, o) {
    function v(i) { return a[o + i] + (b[o + i] - a[o + i]) * t; }
    return new Float32Array([v(0), v(1), v(2), 0, v(3), v(4), v(5), 0, v(6), v(7), v(8), 0, v(9), v(10), v(11), 1]);
  }
  function animado(base, h, walk, atk) {
    var o = h.outfit, fem = h.body === 'f', vestido = h.armor && h.armor !== 'tecido', forte = o === 1 || o === 4 || vestido;
    var nome = forte ? 'Knight' : o === 2 || (fem && (o === 7 || o === 8 || h.style % 2 === 1)) ? 'Mage' : o === 3 ? 'Rogue_Hooded' : !fem && (o === 8 || o === 9 || o === 6) ? 'Barbarian' : 'Rogue';
    var B = boneco(nome), d = B.d, chave = atk > 0 ? 'golpe' : Math.abs(walk) > 0.3 ? 'andando' : 'parado';
    var q = B.anim[chave], passo = d.n * 12, total = q.length / passo;
    var pos = chave === 'golpe' ? (1 - Math.min(1, atk)) * (total - 1) : chave === 'andando' ? (walk / 6.2832 % 1 + 1) % 1 * total : clock * total / 1.1 % total;
    var f0 = Math.floor(pos), f1 = chave === 'golpe' ? Math.min(total - 1, f0 + 1) : (f0 + 1) % total, t = pos - f0;
    var esc = 1.52 / d.alto, raiz = mul(base, trs(0, 0, 0, 0, 0, 0, esc)), juntas = [];
    for (var j = 0; j < d.n; j++) juntas[j] = mul(raiz, matriz(q.subarray(f0 * passo, (f0 + 1) * passo), q.subarray(f1 * passo, (f1 + 1) * passo), t, j * 12));
    var tons = [h.skin, h.hair, vestido && h.arm ? h.arm : h.cloth, h.eyes || '#241a1c'];
    var comElmo = !h.acc && !h.crown && !h.hat && (nome === 'Knight' ? vestido : nome === 'Mage' && o === 2 && !fem);
    var comCapa = !h.back && (o === 4 || vestido || o === 2);
    var cor = flash ? [1, 1, 1] : tintNow ? retint('#ffffff') : color('#ffffff'), opts = flash ? { e: 0.8 } : {}, linha = contorno;
    contorno = false; /* o contorno por escala não serve para peças fora da origem */
    B.partes.forEach(function (p, i) {
      if ((p.grupo === 'elmo' && !comElmo) || (p.grupo === 'capa' && !comCapa)) return;
      put(pintada(nome, i, tons), juntas[p.junta], cor, opts);
    });
    contorno = linha;
    var c = d.cabP, cab = mul(juntas[d.cab], trs(c[0], c[1] + 0.42, c[2] + 0.02, 0, 0, 0, 1.32 / esc));
    var sobe = Math.abs(walk) > 0.3 ? Math.abs(Math.cos(walk)) * 0.03 : 0, corpo = J(base, 0, sobe, 0, 0, 0, 0);
    if (vestido) armorSet(corpo, h.armor, h.arm || '#999999', Math.sin(walk) * 0.7);
    acessorios(cab, corpo, h, Math.sin(walk) * 0.7);
    contorno = false; cabelo(cab, h); contorno = linha;
    if (h.sword) {
      var m = d.maoP, mao = mul(juntas[d.mao], trs(m[0], m[1], m[2], 0, 0, -1.5708, 1 / esc));
      weapon(J(mao, 0, 0, 0.02, -0.55, 0, 0), h.wpn || { id: 'madeira', kind: 'espada', color: '#c9975a' }, atk);
    }
  }
  /* rabo de cavalo, coque e cabelo comprido por cima do corte do modelo */
  function cabelo(hd, h) {
    var st = h.style, c = h.hair, fita = h.detail || '#e0303f';
    if (st === 1 || st === 5 || st === 11) { P(hd, 'ball', 0, -0.17, -0.16, 0.48, st === 11 ? 0.72 : 0.5, 0.22, c); [-1, 1].forEach(function (s) { P(hd, 'ball', s * 0.23, -0.13, -0.05, 0.13, st === 11 ? 0.54 : 0.4, 0.19, c); }); }
    if (st === 2 || st === 10) { P(hd, 'ball', 0, 0.08, -0.29, 0.21, 0.21, 0.21, c); P(hd, 'ball', 0, -0.17, -0.37, 0.18, st === 10 ? 0.62 : 0.42, 0.17, c, { rx: 0.4 }); P(hd, 'ball', 0, 0.04, -0.37, 0.12, 0.07, 0.07, fita); }
    if (st === 6) [-1, 1].forEach(function (s) { P(hd, 'ball', s * 0.29, 0.05, -0.1, 0.1, 0.1, 0.1, fita); P(hd, 'ball', s * 0.36, -0.11, -0.11, 0.18, 0.36, 0.18, c, { rz: s * 0.35 }); });
    if (st === 7) { P(hd, 'ball', 0, 0.3, -0.1, 0.27, 0.25, 0.27, c); P(hd, 'ball', 0, 0.23, -0.08, 0.2, 0.06, 0.2, fita); }
  }
  /* chapéus, óculos, asas e mochilas: os mesmos nos dois tipos de boneco */
  function acessorios(hd, b, h, sw) {
    var cloth = h.cloth, dt = h.detail || '#e0303f';
    if (h.crown) for (var c = 0; c < 6; c++) P(hd, 'cone', Math.sin(c * 1.047) * 0.17, 0.33, Math.cos(c * 1.047) * 0.17, 0.08, 0.2, 0.08, h.crown, { e: 0.4 });
    var ac = h.acc;
    if (ac === 1) for (var q = 0; q < 6; q++) P(hd, 'cone', Math.sin(q * 1.047) * 0.17, 0.33, Math.cos(q * 1.047) * 0.17, 0.08, 0.18, 0.08, '#ffd84a', { e: 0.4 });
    if (ac === 2) { P(hd, 'cyl', 0, 0.2, 0, 0.66, 0.04, 0.66, cloth); P(hd, 'cone', 0, 0.46, 0, 0.42, 0.52, 0.42, cloth, { rx: -0.15 }); P(hd, 'ball', 0, 0.72, -0.05, 0.09, 0.09, 0.09, '#ffe36b', { e: 1 }); }
    if (ac === 3) [-1, 1].forEach(function (k) { P(hd, 'cone', k * 0.16, 0.34, 0, 0.17, 0.24, 0.1, h.hair, { rz: -k * 0.3 }); P(hd, 'cone', k * 0.16, 0.33, 0.04, 0.09, 0.15, 0.05, '#ff9ac0', { rz: -k * 0.3 }); });
    if (ac === 4) { P(hd, 'cyl', 0, 0.13, 0, 0.5, 0.07, 0.48, '#e0303f'); P(hd, 'box', 0.08, 0.06, -0.29, 0.07, 0.26, 0.03, '#e0303f', { rx: 0.4, rz: 0.3 }); }
    if (ac === 5) { [-1, 1].forEach(function (k) { P(hd, 'box', k * 0.09, 0.01, 0.245, 0.14, 0.11, 0.012, '#8fe8ff', { a: 0.45, e: 0.6 }); P(hd, 'box', k * 0.09, 0.07, 0.25, 0.15, 0.022, 0.018, '#20242e'); }); P(hd, 'box', 0, 0.05, 0.25, 0.05, 0.018, 0.018, '#20242e'); }
    if (ac === 6) [-1, 1].forEach(function (k) { var wg = J(b, k * 0.1, 0.78, -0.2, 0, k * (0.5 + Math.sin(clock * 4) * 0.3), 0); P(wg, 'ball', k * 0.32, 0.1, -0.04, 0.6, 0.34, 0.04, '#e8f6ff', { a: 0.85, e: 0.5, rz: k * 0.4 }); P(wg, 'ball', k * 0.24, -0.14, -0.04, 0.42, 0.24, 0.04, '#bfe4ff', { a: 0.8, e: 0.5, rz: -k * 0.3 }); });
    if (ac === 7) { P(hd, 'ball', 0, 0.36, 0, 0.3, 0.05, 0.3, '#ffe36b', { e: 1, a: 0.9 }); P(hd, 'ball', 0, 0.36, 0, 0.18, 0.06, 0.18, '#fff8d0', { e: 1, a: 0.6 }); }
    if (ac === 8) { P(hd, 'ball', 0, 0.17, -0.01, 0.53, 0.28, 0.52, dt); P(hd, 'box', 0, 0.13, 0.3, 0.3, 0.035, 0.22, dt, { rx: 0.12 }); P(hd, 'ball', 0, 0.31, -0.01, 0.07, 0.05, 0.07, '#ffffff'); }
    if (ac === 9) { [-1, 1].forEach(function (k) { P(hd, 'ball', 0.08 + k * 0.1, 0.29, 0.02, 0.19, 0.13, 0.09, dt, { rz: k * 0.45 }); }); P(hd, 'ball', 0.08, 0.28, 0.05, 0.09, 0.09, 0.09, dt, { e: 0.3 }); }
    if (ac === 10) for (var fl = 0; fl < 9; fl++) { var fa = fl * 0.698; P(hd, 'ball', Math.sin(fa) * 0.245, 0.17, Math.cos(fa) * 0.235 - 0.02, 0.1, 0.09, 0.1, ['#ff7aa8', '#ffffff', '#ffd84a'][fl % 3], { e: 0.3 }); P(hd, 'ball', Math.sin(fa + 0.35) * 0.245, 0.16, Math.cos(fa + 0.35) * 0.235 - 0.02, 0.08, 0.04, 0.08, '#3fae62'); }
    if (ac === 11) [-1, 1].forEach(function (k) { P(hd, 'cone', k * 0.19, 0.3, 0.05, 0.11, 0.24, 0.11, dt, { rz: -k * 0.55 }); P(hd, 'cone', k * 0.27, 0.43, 0.05, 0.07, 0.15, 0.07, '#ffe9c0', { rz: -k * 0.1 }); });
    if (ac === 12) { [-1, 1].forEach(function (k) { P(hd, 'ball', k * 0.255, 0, 0, 0.11, 0.21, 0.19, dt); P(hd, 'ball', k * 0.295, 0, 0, 0.04, 0.1, 0.09, '#ffffff', { e: 0.6 }); P(hd, 'box', k * 0.21, 0.19, 0, 0.05, 0.17, 0.07, '#20242e', { rz: k * 0.6 }); }); P(hd, 'box', 0, 0.28, 0, 0.32, 0.045, 0.07, '#20242e'); }
    if (ac === 13) { P(hd, 'cyl', 0, 0.21, 0, 0.6, 0.035, 0.6, '#20202c'); P(hd, 'cyl', 0, 0.42, 0, 0.37, 0.4, 0.37, '#20202c'); P(hd, 'cyl', 0, 0.27, 0, 0.385, 0.08, 0.385, dt); }
    if (ac === 14) [-1, 1].forEach(function (k) { P(hd, 'ball', k * 0.12, 0.48, -0.02, 0.13, 0.46, 0.09, '#f4f4f8', { rz: -k * 0.18 }); P(hd, 'ball', k * 0.12, 0.48, 0.022, 0.07, 0.34, 0.03, '#ff9ac0', { rz: -k * 0.18 }); });
    var fc = h.face;
    if (fc === 1 || fc === 2) { [-1, 1].forEach(function (k) { P(hd, 'box', k * 0.092, 0.008, 0.256, 0.14, 0.1, 0.01, fc === 2 ? '#14141c' : '#aee8ff', { a: fc === 2 ? 0.95 : 0.3, e: 0.4 }); P(hd, 'box', k * 0.092, 0.064, 0.26, 0.155, 0.02, 0.016, '#20242e'); P(hd, 'box', k * 0.215, 0.05, 0.12, 0.018, 0.02, 0.26, '#20242e'); }); P(hd, 'box', 0, 0.05, 0.262, 0.04, 0.016, 0.014, '#20242e'); }
    if (fc === 3) [-1, 1].forEach(function (k) { [[0.12, -0.05], [0.155, -0.07], [0.105, -0.085]].forEach(function (q) { P(hd, 'ball', k * q[0], q[1], 0.21 - (q[0] - 0.1) * 0.35, 0.022, 0.022, 0.014, '#a8603a'); }); });
    if (fc === 4) { P(hd, 'ball', 0, -0.17, 0.08, 0.37, 0.2, 0.29, h.hair); [-1, 1].forEach(function (k) { P(hd, 'ball', k * 0.19, -0.08, 0.07, 0.09, 0.2, 0.16, h.hair); }); P(hd, 'box', 0, -0.115, 0.228, 0.07, 0.022, 0.012, '#9c4a44'); }
    if (fc === 4 || fc === 5) [-1, 1].forEach(function (k) { P(hd, 'ball', k * 0.055, -0.082, 0.228, 0.11, 0.038, 0.03, h.hair, { rz: -k * 0.3 }); });
    if (fc === 6) [-1, 1].forEach(function (k) { P(hd, 'box', k * 0.13, -0.05, 0.212, 0.1, 0.024, 0.012, dt, { rz: k * 0.2 }); P(hd, 'box', k * 0.14, -0.088, 0.2, 0.08, 0.02, 0.012, dt, { rz: k * 0.2 }); });
    if (fc === 7) { P(hd, 'ball', 0, -0.1, 0.09, 0.42, 0.21, 0.31, dt); [-1, 1].forEach(function (k) { P(hd, 'box', k * 0.21, -0.04, 0.05, 0.02, 0.02, 0.2, '#20242e'); }); }
    if (fc === 8) { P(hd, 'ball', 0.092, 0.01, 0.245, 0.12, 0.12, 0.025, '#14141c'); P(hd, 'box', 0, 0.075, 0.228, 0.46, 0.022, 0.012, '#14141c', { rz: 0.16 }); }
    var bk = h.back, bat = Math.sin(clock * 3.4) * 0.25;
    if (bk === 1) { P(b, 'box', 0, 0.54, -0.23, 0.5, 0.7, 0.035, dt, { rx: 0.2 + Math.abs(sw) * 0.3 }); [-1, 1].forEach(function (k) { P(b, 'ball', k * 0.17, 0.86, -0.1, 0.1, 0.1, 0.1, '#ffd84a', { e: 0.4 }); }); }
    if (bk === 2 || bk === 3 || bk === 5) [-1, 1].forEach(function (k) {
      var wg = J(b, k * 0.1, 0.78, -0.2, 0, k * (0.45 + bat), 0);
      if (bk === 2) for (var pn = 0; pn < 4; pn++) P(wg, 'ball', k * (0.22 + pn * 0.09), 0.18 - pn * 0.11, -0.03 - pn * 0.008, 0.46 - pn * 0.05, 0.15, 0.045, pn % 2 ? '#e2ecff' : '#ffffff', { e: 0.45, rz: k * (0.55 - pn * 0.12) });
      if (bk === 3) { P(wg, 'ball', k * 0.3, 0.19, -0.03, 0.54, 0.34, 0.03, dt, { a: 0.55, e: 0.8, rz: k * 0.6 }); P(wg, 'ball', k * 0.23, -0.14, -0.03, 0.36, 0.25, 0.03, '#bff4ff', { a: 0.6, e: 0.8, rz: -k * 0.5 }); }
      if (bk === 5) { P(wg, 'box', k * 0.3, 0.2, -0.04, 0.56, 0.05, 0.05, '#3a1a2a', { rz: k * 0.5 }); for (var dg = 0; dg < 3; dg++) P(wg, 'cone', k * (0.16 + dg * 0.17), 0.02 + dg * 0.07, -0.04, 0.22, 0.36 - dg * 0.05, 0.03, dt, { rz: 3.14 + k * 0.2 }); }
    });
    if (bk === 4) { P(b, 'box', 0, 0.66, -0.26, 0.34, 0.38, 0.19, '#8a5a2a'); P(b, 'box', 0, 0.6, -0.37, 0.24, 0.18, 0.05, '#a8733a'); P(b, 'cyl', 0, 0.9, -0.26, 0.14, 0.42, 0.14, dt, { rz: 1.57 }); }
    if (bk === 6) [-1, 1].forEach(function (k) { var es = J(b, 0, 0.68, -0.22, 0, 0, k * 0.65); P(es, 'box', 0, 0.12, 0, 0.07, 0.66, 0.03, '#dfe8f5'); P(es, 'box', 0, -0.24, 0, 0.2, 0.045, 0.06, '#ffd84a'); P(es, 'cyl', 0, -0.33, 0, 0.055, 0.15, 0.055, '#6b4226'); });
    if (h.hat) { P(hd, 'cyl', 0, 0.2, 0, 0.66, 0.04, 0.66, h.hat); P(hd, 'cone', 0, 0.45, 0, 0.42, 0.5, 0.42, h.hat, { rx: -0.15 }); }
    }

  function human(base, h, walk, atk) {
    if (G.personagens && G.perf.parts >= 0.55 && !h.faceless) { animado(base, h, walk, atk); return; }
    base = mul(base, trs(0, 0, 0, 0, 0, 0, 1.12, 1.1, 1.12));
    var o = h.outfit, fem = h.body === 'f', armor = o === 1 || o === 4, skin = h.skin, cloth = h.cloth;
    var trim = h.detail || (o === 4 ? '#ffd84a' : armor ? '#d9dee8' : o === 3 ? '#c23b4e' : '#f2d38a'), legc = o === 3 ? '#22222e' : armor ? '#59606e' : o === 5 || o === 10 ? '#3a4a78' : o === 9 ? '#2b2430' : (fem || o === 6 ? skin : '#4a3b33');
    var sw = Math.sin(walk) * 0.7, bob = Math.abs(Math.cos(walk)) * 0.04;
    var vestido = h.armor && h.armor !== 'tecido', metal = h.arm || '#999999';
    [-1, 1].forEach(function (s) {
      var leg = J(base, s * 0.11, 0.42, 0, s * sw, 0, 0);
      P(leg, 'ball', 0, 0, 0, 0.19, 0.19, 0.19, legc);
      P(leg, 'cyl', 0, -0.18, 0, 0.16, 0.38, 0.16, legc);
      var bota = armor || vestido ? '#8d95a6' : '#5b3a24';
      P(leg, 'box', 0, -0.365, 0.035, 0.18, 0.12, 0.26, bota);
      P(leg, 'box', 0, -0.42, 0.04, 0.19, 0.035, 0.27, '#2a1c18');
      P(leg, 'cyl', 0, -0.29, 0, 0.19, 0.055, 0.19, armor || vestido ? '#e9d28a' : '#8a5a3a');
      if (vestido) { /* joelheira e caneleira da armadura */
        P(leg, 'ball', 0, -0.1, 0.06, 0.15, 0.13, 0.11, metal); P(leg, 'taper', 0, -0.21, 0.012, 0.21, 0.17, 0.2, metal); P(leg, 'ball', 0, -0.1, 0.115, 0.045, 0.045, 0.025, '#e9d28a', { e: 0.5 });
      }
    });
    var b = J(base, 0, bob + Math.sin(clock * 2.4) * 0.008, 0, Math.min(0.12, Math.abs(sw) * 0.14), atk > 0 ? Math.sin(atk * 3.14) * -0.45 : Math.sin(walk) * 0.07, 0);
    P(b, 'taper', 0, 0.63, 0, fem ? 0.4 : 0.46, 0.44, fem ? 0.3 : 0.32, cloth);
    P(b, 'ball', 0, 0.45, 0, fem ? 0.39 : 0.41, 0.2, 0.3, legc === skin ? cloth : legc);
    if (o === 2) P(b, 'taper', 0, 0.38, 0, 0.62, 0.52, 0.54, cloth);
    else if (fem && !armor && (o === 0 || o > 10)) P(b, 'taper', 0, 0.43, 0, 0.58, 0.3, 0.5, cloth);
    if (o === 5) { /* moletom: capuz, bolso e cordões */
      P(b, 'ball', 0, 0.87, -0.19, 0.4, 0.3, 0.24, cloth); P(b, 'box', 0, 0.54, 0.165, 0.28, 0.13, 0.03, trim);
      [-1, 1].forEach(function (s) { P(b, 'box', s * 0.06, 0.74, 0.18, 0.022, 0.19, 0.02, '#ffffff'); P(b, 'ball', s * 0.06, 0.64, 0.185, 0.04, 0.04, 0.03, trim); });
    }
    if (o === 6) { /* explorador: colete, lenço e bolsas */
      [-1, 1].forEach(function (s) { P(b, 'box', s * 0.13, 0.66, 0.165, 0.14, 0.34, 0.04, '#8a6a3a'); P(b, 'box', s * 0.13, 0.6, 0.19, 0.09, 0.08, 0.03, '#6b4f28'); P(b, 'box', s * 0.23, 0.45, 0.06, 0.1, 0.13, 0.13, '#6b4f28'); });
      P(b, 'cone', 0, 0.8, 0.17, 0.22, 0.18, 0.08, trim, { rx: 3.14 });
    }
    if (o === 7) { /* gala: saia longa em camadas e faixa brilhante */
      if (fem) { P(b, 'taper', 0, 0.3, 0, 0.72, 0.42, 0.66, cloth); P(b, 'taper', 0, 0.16, 0, 0.82, 0.16, 0.76, trim); P(b, 'box', 0, 0.62, 0.17, 0.05, 0.3, 0.03, trim, { e: 0.4 }); P(b, 'ball', 0, 0.5, 0.2, 0.09, 0.09, 0.05, '#ffffff', { e: 0.8 }); }
      else { [-1, 1].forEach(function (s) { P(b, 'box', s * 0.1, 0.71, 0.165, 0.09, 0.26, 0.04, trim, { rz: -s * 0.35 }); P(b, 'box', s * 0.14, 0.34, -0.14, 0.16, 0.34, 0.04, cloth, { rx: 0.15 }); }); P(b, 'box', 0, 0.68, 0.17, 0.11, 0.25, 0.02, '#ffffff'); P(b, 'box', 0, 0.77, 0.19, 0.12, 0.06, 0.03, '#c2203a'); }
    }
    if (o === 8) { /* quimono: gola cruzada, faixa larga e barra */
      P(b, 'taper', 0, 0.33, 0, 0.54, 0.38, 0.46, cloth); P(b, 'cyl', 0, 0.5, 0, 0.49, 0.14, 0.38, trim);
      [-1, 1].forEach(function (s) { P(b, 'box', s * 0.06, 0.71, 0.172, 0.06, 0.3, 0.025, trim, { rz: s * 0.45 }); });
      P(b, 'ball', 0, 0.52, -0.23, 0.26, 0.17, 0.12, trim);
    }
    if (o === 9) { /* pirata: casaco longo, botões e talabarte */
      [-1, 1].forEach(function (s) { P(b, 'box', s * 0.17, 0.36, -0.02, 0.14, 0.38, 0.3, cloth, { rz: s * 0.14 }); for (var bt = 0; bt < 3; bt++) P(b, 'ball', s * 0.09, 0.56 + bt * 0.1, 0.17, 0.045, 0.045, 0.03, '#ffd84a', { e: 0.5 }); });
      P(b, 'box', 0, 0.66, 0.175, 0.07, 0.52, 0.03, '#5b3416', { rz: 0.75 });
    }
    if (o === 10) { /* jaqueta aberta com camiseta */
      P(b, 'box', 0, 0.65, 0.163, 0.17, 0.36, 0.03, '#f4f4f8');
      [-1, 1].forEach(function (s) { P(b, 'box', s * 0.11, 0.76, 0.18, 0.08, 0.17, 0.035, trim, { rz: -s * 0.4 }); });
    }
    if (o === 2) for (var st2 = 0; st2 < 3; st2++) P(b, 'ball', (st2 - 1) * 0.13, 0.36 + (st2 % 2) * 0.1, 0.25 - Math.abs(st2 - 1) * 0.03, 0.06, 0.06, 0.04, '#ffe36b', { e: 1 });
    if (o === 3) P(b, 'box', 0.2, 0.7, -0.2, 0.08, 0.66, 0.08, '#c23b4e', { rz: 0.6 });
    if (o === 4) P(b, 'box', 0, 0.58, -0.24, 0.52, 0.72, 0.04, '#7a1f8a', { rx: 0.2 + Math.abs(sw) * 0.25 });
    P(b, 'cyl', 0, 0.47, 0, fem ? 0.43 : 0.45, 0.07, 0.34, armor ? '#c9a23a' : '#6b4226');
    if (armor) {
      P(b, 'ball', 0, 0.68, 0.13, 0.24, 0.3, 0.1, trim);
      P(b, 'box', 0, 0.62, -0.2, 0.4, 0.55, 0.04, o === 4 ? '#7a1f8a' : '#9c2f3c', { rx: 0.18 + Math.abs(sw) * 0.25 });
    } else P(b, 'box', 0, 0.68, 0.15, 0.07, 0.3, 0.05, trim);
    [-1, 1].forEach(function (s) {
      var rx = -s * sw * 0.8;
      if (s === 1 && atk > 0) rx = -2.4 + (1 - atk) * 2.6;
      var sx = s * (fem ? 0.22 : 0.245);
      var arm = J(b, sx, 0.81, 0, rx, 0, s * 0.14);
      seg(b, [s * 0.08, 0.81, 0], [sx, 0.81, 0], 0.16, cloth);
      P(arm, 'ball', 0, 0, 0, 0.17, 0.16, 0.17, cloth);
      if (armor) P(arm, 'ball', 0, 0, 0, 0.21, 0.19, 0.21, trim);
      P(arm, 'cyl', 0, -0.13, 0, 0.12, 0.26, 0.12, cloth);
      P(arm, 'ball', 0, -0.3, 0, 0.13, 0.13, 0.13, skin);
      P(arm, 'ball', -s * 0.045, -0.285, 0.05, 0.05, 0.08, 0.055, skin, { rz: -s * 0.5 });
      P(arm, 'cyl', 0, -0.235, 0, 0.14, 0.035, 0.14, trim);
      if (vestido) { P(arm, 'taper', 0, -0.175, 0, 0.19, 0.13, 0.19, metal, { rx: 3.14159 }); P(arm, 'cyl', 0, -0.11, 0, 0.17, 0.025, 0.17, '#e9d28a', { e: 0.3 }); }
      if (h.arm) P(arm, 'ball', 0, 0.01, 0, 0.24, 0.2, 0.24, h.arm);
      if (s === 1 && h.sword) weapon(J(arm, 0, -0.31, 0.02, -0.55, 0, 0), h.wpn || { id: 'madeira', kind: 'espada', color: '#c9975a' }, atk);
    });
    if (vestido) { armorExtra(b, metal, sw); armorSet(b, h.armor, metal, sw); }
    P(b, 'cyl', 0, 0.89, 0, 0.13, 0.1, 0.13, skin);
    P(b, 'cyl', 0, 0.86, 0.01, 0.27, 0.05, 0.24, trim);
    var hd = J(b, 0, 1.08, 0, Math.sin(clock * 1.7 + walk) * 0.02, Math.sin(clock * 0.7) * 0.06, 0);
    hd = mul(hd, trs(0, 0.02, 0, 0, 0, 0, 1.14));
    if (!h.faceless) [-1, 1].forEach(function (s) {
      P(hd, 'box', s * 0.09, 0.082, 0.218, 0.085, 0.018, 0.012, h.hair, { rz: -s * 0.12 });
      P(hd, 'ball', s * 0.14, -0.06, 0.185, 0.07, 0.04, 0.03, '#f07a78', { a: 0.55, e: 0.3 });
      P(hd, 'ball', s * 0.234, -0.01, 0, 0.06, 0.1, 0.07, skin);
      P(hd, 'ball', s * 0.072, 0.03, 0.238, 0.016, 0.018, 0.008, '#ffffff', { e: 1 });
    });
    if (!h.faceless) P(hd, 'ball', 0, -0.045, 0.225, 0.045, 0.045, 0.04, skin);
    P(hd, 'ball', 0, 0, 0, 0.46, 0.46, 0.44, skin);
    if (!h.faceless) [-1, 1].forEach(function (s) {
      P(hd, 'ball', s * 0.09, 0.008, 0.2, 0.092, 0.108, 0.045, '#ffffff', { e: 0.3 });
      P(hd, 'ball', s * 0.088, 0, 0.224, 0.058, 0.078, 0.022, h.eyes || '#2a1d18', { e: 0.15 });
      P(hd, 'ball', s * 0.088, -0.004, 0.237, 0.03, 0.042, 0.008, '#120c10');
      P(hd, 'ball', s * 0.074, 0.024, 0.242, 0.022, 0.024, 0.008, '#ffffff', { e: 1 });
      if (fem) { P(hd, 'box', s * 0.09, 0.064, 0.222, 0.1, 0.016, 0.014, '#1a1014', { rz: -s * 0.14 }); P(hd, 'box', s * 0.142, 0.055, 0.205, 0.035, 0.012, 0.012, '#1a1014', { rz: s * 0.6 }); }
    });
    if (o === 3) P(hd, 'ball', 0, -0.1, 0.02, 0.475, 0.22, 0.455, cloth);
    if (!h.faceless) { /* sorriso */
      var boca = fem ? '#c2455a' : '#9c4a44';
      P(hd, 'box', 0, -0.115, 0.206, 0.062, 0.022, 0.02, boca);
      [-1, 1].forEach(function (s) { P(hd, 'box', s * 0.043, -0.102, 0.2, 0.034, 0.018, 0.018, boca, { rz: s * 0.6 }); });
    }
    var hc = h.hair, st = h.style;
    if (st !== 4) {
      P(hd, 'ball', 0, 0.09, -0.035, 0.52, 0.38, 0.5, hc);
      P(hd, 'ball', 0, 0.175, 0.15, 0.37, 0.13, 0.17, hc, { rx: 0.35 });
      /* mechas e reflexo de luz no alto do cabelo */
      var luz = tint2(hc, 1.45);
      P(hd, 'ball', -0.07, 0.262, 0.07, 0.17, 0.028, 0.08, luz, { e: 0.35, rz: 0.3, rx: 0.25 }); P(hd, 'ball', 0.1, 0.25, 0.07, 0.07, 0.022, 0.05, luz, { e: 0.35, rz: -0.35 });
      [-1, 1].forEach(function (s) { P(hd, 'ball', s * 0.13, 0.165, 0.19, 0.15, 0.08, 0.08, hc, { rz: -s * 0.45 }); });
    }
    if (st === 1) { P(hd, 'ball', 0, -0.12, -0.14, 0.48, 0.55, 0.24, hc); [-1, 1].forEach(function (s) { P(hd, 'ball', s * 0.22, -0.08, -0.02, 0.13, 0.42, 0.18, hc); }); }
    if (st === 2) { P(hd, 'ball', 0, 0.12, -0.26, 0.2, 0.2, 0.2, hc); P(hd, 'ball', 0, -0.1, -0.34, 0.17, 0.42, 0.17, hc, { rx: 0.45 }); }
    if (st === 3) for (var i = 0; i < 9; i++) { var a = i * 0.7; P(hd, 'ball', Math.sin(a) * 0.21, 0.14 + (i % 3) * 0.05, Math.cos(a) * 0.17 - 0.06, 0.2, 0.2, 0.2, hc); }
    if (st === 4) for (var k = -3; k <= 3; k++) P(hd, 'cone', 0, 0.26 - Math.abs(k) * 0.025, k * 0.06, 0.09, 0.2, 0.09, hc, { rx: k * 0.2 });
    if (st === 5) { P(hd, 'ball', 0, -0.02, -0.08, 0.57, 0.46, 0.4, hc); [-1, 1].forEach(function (s) { P(hd, 'ball', s * 0.225, -0.06, 0.02, 0.15, 0.36, 0.28, hc); }); }
    if (st === 6) [-1, 1].forEach(function (s) { P(hd, 'ball', s * 0.27, 0.06, -0.08, 0.09, 0.09, 0.09, h.detail || '#e0303f'); P(hd, 'ball', s * 0.34, -0.08, -0.09, 0.18, 0.34, 0.18, hc, { rz: s * 0.35 }); P(hd, 'cone', s * 0.4, -0.3, -0.09, 0.12, 0.2, 0.12, hc, { rz: 3.14 + s * 0.3 }); });
    if (st === 7) { P(hd, 'ball', 0, 0.3, -0.08, 0.27, 0.25, 0.27, hc); P(hd, 'ball', 0, 0.23, -0.06, 0.2, 0.06, 0.2, h.detail || '#e0303f'); [-1, 1].forEach(function (s) { P(hd, 'ball', s * 0.225, -0.05, 0.08, 0.05, 0.24, 0.07, hc); }); }
    if (st === 8) for (var e = 0; e < 11; e++) { var an = e * 0.57 - 2.85; P(hd, 'cone', Math.sin(an) * 0.19, 0.25 - Math.abs(an) * 0.035, -0.07 + Math.cos(an * 2) * 0.09, 0.14, 0.27, 0.14, hc, { rz: -an * 0.42, rx: e % 2 ? -0.35 : 0.1 }); }
    if (st === 9) { P(hd, 'ball', 0, 0.17, -0.11, 0.7, 0.58, 0.6, hc); for (var f = 0; f < 10; f++) P(hd, 'ball', Math.sin(f * 0.63) * 0.29, 0.14 + (f % 3) * 0.1, Math.cos(f * 0.63) * 0.22 - 0.14, 0.22, 0.22, 0.22, hc); }
    if (st === 10) { for (var tr = 0; tr < 6; tr++) P(hd, 'ball', (tr % 2 ? 1 : -1) * 0.025, -0.08 - tr * 0.1, -0.24 - Math.min(tr, 3) * 0.02, 0.17 - tr * 0.014, 0.14, 0.14 - tr * 0.01, hc); P(hd, 'ball', 0, -0.68, -0.3, 0.09, 0.07, 0.09, h.detail || '#e0303f'); }
    if (st === 11) { P(hd, 'ball', 0, -0.2, -0.17, 0.5, 0.74, 0.2, hc); P(hd, 'ball', -0.1, 0.13, 0.17, 0.32, 0.17, 0.15, hc, { rz: 0.45, rx: 0.25 }); [-1, 1].forEach(function (s) { P(hd, 'ball', s * 0.23, -0.14, 0.01, 0.12, 0.54, 0.16, hc); }); }
    acessorios(hd, b, h, sw);
  }

  /* ---------- criaturas ---------- */
  function eyes(b, x, y, z, s, col, glow) { [-1, 1].forEach(function (k) { P(b, 'ball', k * x, y, z, s, s, s, col, { e: glow == null ? 0.2 : glow }); P(b, 'ball', k * x - s * 0.17, y + s * 0.2, z + s * 0.45, s * 0.34, s * 0.34, s * 0.2, '#ffffff', { e: 1 }); }); }
  /* carinha fofa: bochechas coradas e um sorriso */
  function fofo(b, x, y, z, s) {
    s = s || 1;
    [-1, 1].forEach(function (k) {
      P(b, 'ball', k * x, y, z - 0.015 * s, 0.065 * s, 0.038 * s, 0.03 * s, '#ff7a90', { a: 0.7, e: 0.45 });
      P(b, 'box', k * 0.022 * s, y - 0.022 * s, z + 0.012 * s, 0.038 * s, 0.013 * s, 0.012 * s, '#3a1420', { rz: k * 0.6 });
    });
    P(b, 'box', 0, y - 0.033 * s, z + 0.014 * s, 0.028 * s, 0.013 * s, 0.012 * s, '#3a1420');
  }
  function quadruped(base, c, c2, walk, len) {
    for (var i = 0; i < 4; i++) {
      var sx = i % 2 ? 1 : -1, sz = i < 2 ? 1 : -1, leg = J(base, sx * 0.15, 0.36, sz * len * 0.32, Math.sin(walk + (i === 0 || i === 3 ? 0 : 3.14)) * 0.55, 0, 0);
      P(leg, 'ball', 0, -0.02, 0, 0.19, 0.22, 0.21, c);
      P(leg, 'cyl', 0, -0.17, 0, 0.12, 0.3, 0.12, c2);
      P(leg, 'ball', 0, -0.31, 0.03, 0.15, 0.1, 0.19, c2);
      [-1, 1].forEach(function (d) { P(leg, 'ball', d * 0.04, -0.33, 0.11, 0.05, 0.05, 0.06, c2); }); /* dedos */
    }
    var claro = tint2(c2, 1.25);
    P(base, 'ball', 0, 0.36, len * 0.36, 0.3, 0.3, 0.22, claro); /* peito peludo */
    [-1, 0, 1].forEach(function (d) { P(base, 'cone', d * 0.075, 0.27 + Math.abs(d) * 0.04, len * 0.43, 0.09, 0.14, 0.07, claro, { rx: 3.14, rz: d * 0.35 }); });
    P(base, 'ball', 0, 0.33, 0, 0.34, 0.24, len * 0.82, claro); /* barriga */
    P(base, 'ball', 0, 0.42, 0, 0.46, 0.4, len, c);
    P(base, 'ball', 0, 0.44, len * 0.22, 0.44, 0.4, len * 0.55, c);
    var hd = J(base, 0, 0.62, len * 0.5);
    seg(base, [0, 0.46, len * 0.28], [0, 0.6, len * 0.47], 0.25, c);
    P(hd, 'ball', 0, 0, 0, 0.36, 0.33, 0.34, c);
    P(hd, 'ball', 0, -0.06, 0.17, 0.19, 0.16, 0.25, c2);
    P(hd, 'ball', 0, -0.03, 0.29, 0.07, 0.06, 0.06, '#1a1216');
    [-1, 1].forEach(function (k) {
      P(hd, 'cone', k * 0.115, 0.185, -0.02, 0.15, 0.22, 0.11, c2, { rz: -k * 0.25 }); P(hd, 'cone', k * 0.11, 0.17, 0.022, 0.08, 0.14, 0.05, '#ff9ab0', { rz: -k * 0.25, e: 0.25 });
      P(hd, 'ball', k * 0.155, -0.07, 0.06, 0.13, 0.11, 0.13, c); /* bochechas de pelo */
      P(hd, 'ball', k * 0.092, 0.052, 0.15, 0.095, 0.1, 0.05, '#fff8f0', { e: 0.3 });
    });
    eyes(hd, 0.092, 0.05, 0.172, 0.068, '#201018');
    [-1, 1].forEach(function (k) { P(hd, 'box', k * 0.095, 0.118, 0.158, 0.09, 0.022, 0.02, tint2(c, 0.6), { rz: k * 0.22 }); });
    P(hd, 'box', 0, -0.105, 0.285, 0.07, 0.014, 0.012, '#3a1420'); P(hd, 'ball', 0, -0.12, 0.27, 0.04, 0.03, 0.03, '#e86a80');
    var wag = Math.sin(clock * 6) * 0.12, t1 = [wag * 0.5, 0.56, -len * 0.62], t2 = [wag, 0.7, -len * 0.78];
    seg(base, [0, 0.45, -len * 0.4], t1, 0.13, c); seg(base, t1, t2, 0.09, c2);
    P(base, 'ball', t2[0], t2[1], t2[2], 0.13, 0.13, 0.13, c2);
  }
  function dragon(base, c, c2, walk) {
    quadruped(base, c, c2, walk, 0.8);
    var fl = Math.sin(clock * 4) * 0.45;
    [-1, 1].forEach(function (k) {
      wing(base, k, [k * 0.13, 0.55, 0.02], fl, 0.78, c, c2);
      seg(base, [k * 0.09, 0.72, 0.42], [k * 0.17, 0.98, 0.24], 0.08, '#f5e6c0', null, 'cone');
    });
    P(base, 'ball', 0, 0.34, 0.08, 0.34, 0.26, 0.62, '#e8c890');
    for (var i = 0; i < 4; i++) P(base, 'cone', 0, 0.64 - (i === 3 ? 0.04 : 0), 0.2 - i * 0.16, 0.08, 0.17, 0.14, '#f5e6c0', { rx: -0.3 });
  }
  var DRAW = {
    slime: function (b, t) {
      var s = 1 + Math.sin(t * 4) * 0.1;
      P(b, 'ball', 0, 0.26 / s, 0, 0.66 * s, 0.56 / s, 0.66 * s, '#4fd66a', { a: 0.85, e: 0.15 });
      eyes(b, 0.12, 0.32, 0.29, 0.1, '#ffffff'); eyes(b, 0.12, 0.32, 0.34, 0.05, '#12301a');
    },
    lobo: function (b, t, w) { quadruped(b, '#8b8f9c', '#555a68', w, 0.66); },
    morcego: function (b, t) {
      var y = 0.75 + Math.sin(t * 5) * 0.1, f = Math.sin(t * 14) * 0.7, h = J(b, 0, y, 0);
      P(h, 'ball', 0, 0, 0, 0.32, 0.34, 0.3, '#6a4a8a');
      [-1, 1].forEach(function (k) { wing(h, k, [k * 0.11, 0.04, 0], f, 0.5, '#6a4a8a', '#463062'); P(h, 'cone', k * 0.09, 0.19, 0, 0.11, 0.18, 0.07, '#463062', { rz: -k * 0.3 }); P(h, 'cone', k * 0.04, -0.08, 0.13, 0.035, 0.09, 0.035, '#ffffff', { rx: 3.14 }); });
      eyes(h, 0.07, 0.03, 0.14, 0.06, '#ff5a5a', 1);
    },
    aranha: function (b, t, w) {
      for (var i = 0; i < 8; i++) {
        var k = i < 4 ? -1 : 1, z = (i % 4 - 1.5), lift = Math.sin(w * 2 + i * 1.7) * 0.05;
        var hip = [k * 0.1, 0.3, z * 0.09 + 0.04], knee = [k * 0.4, 0.5 + lift, z * 0.19], foot = [k * 0.56, 0.03 + Math.max(0, lift), z * 0.27];
        seg(b, hip, knee, 0.07, '#2b2338'); seg(b, knee, foot, 0.05, '#2b2338'); P(b, 'ball', knee[0], knee[1], knee[2], 0.08, 0.08, 0.08, '#4a3a66');
      }
      P(b, 'ball', 0, 0.36, -0.2, 0.48, 0.4, 0.5, '#3c2f52'); P(b, 'ball', 0, 0.3, 0.14, 0.34, 0.28, 0.32, '#4a3a66');
      P(b, 'ball', 0, 0.55, -0.2, 0.16, 0.06, 0.22, '#e0415f', { e: 0.6 }); eyes(b, 0.06, 0.34, 0.3, 0.06, '#ff3355', 1); eyes(b, 0.11, 0.38, 0.27, 0.035, '#ff3355', 1);
      [-1, 1].forEach(function (k) { seg(b, [k * 0.07, 0.23, 0.27], [k * 0.04, 0.11, 0.33], 0.05, '#e8e0f0', null, 'cone'); });
    },
    golem_pedra: function (b, t, w) {
      var s = Math.sin(w) * 0.5, eye = freed ? '#6ee7ff' : '#59ff7a';
      [-1, 1].forEach(function (k) {
        var leg = J(b, k * 0.2, 0.5, 0, k * s); P(leg, 'rock', 0, 0, 0, 0.34, 0.3, 0.34, '#7b7584'); P(leg, 'box', 0, -0.25, 0, 0.26, 0.46, 0.3, '#6f6a76'); P(leg, 'rock', 0, -0.46, 0.05, 0.34, 0.18, 0.4, '#6f6a76');
        var a = J(b, k * 0.48, 1.05, 0, -k * s); P(a, 'rock', 0, 0, 0, 0.46, 0.46, 0.46, '#8b8594'); P(a, 'box', k * 0.05, -0.3, 0, 0.22, 0.52, 0.24, '#7b7584'); P(a, 'rock', k * 0.07, -0.62, 0, 0.4, 0.38, 0.4, '#6f6a76');
      });
      P(b, 'rock', 0, 0.55, 0, 0.6, 0.34, 0.5, '#7b7584');
      P(b, 'rock', 0, 0.9, 0, 0.95, 0.85, 0.7, '#8b8594'); P(b, 'rock', 0, 1.34, 0.08, 0.45, 0.38, 0.4, '#9a94a3');
      P(b, 'rock', 0, 0.9, 0.32, 0.26, 0.28, 0.14, '#ffd23f', { e: 1 }); P(b, 'ball', 0, 0.9, 0.34, 0.5, 0.5, 0.2, '#ffb300', { e: 1, a: 0.2 + Math.sin(t * 3) * 0.08 });
      eyes(b, 0.1, 1.38, 0.27, 0.08, eye, 1);
      if (!freed) for (var i = 0; i < 3; i++) P(b, 'box', (i - 1) * 0.24, 1.08 - (i % 2) * 0.34, 0.34 - Math.abs(i - 1) * 0.06, 0.05, 0.18, 0.03, '#3fff7a', { e: 1, rz: (i - 1) * 0.6 });
    },
    salamandra: function (b, t, w) { quadruped(b, '#e8702a', '#a63a1c', w, 0.8); P(b, 'ball', 0, 0.6, -0.05, 0.12, 0.08, 0.5, '#ffd14a', { e: 0.9 }); },
    elemental_fogo: function (b, t) {
      var y = 0.2 + Math.sin(t * 3) * 0.08;
      P(b, 'cone', 0, y + 0.45, 0, 0.6, 0.9, 0.6, '#ff6a1f', { e: 0.9, a: 0.9 });
      for (var i = 0; i < 3; i++) { var a = t * 3 + i * 2.1; P(b, 'cone', Math.sin(a) * 0.3, y + 0.45, Math.cos(a) * 0.3, 0.2, 0.45, 0.2, '#ffb52e', { e: 1, a: 0.85 }); }
      P(b, 'ball', 0, y + 0.42, 0.05, 0.36, 0.36, 0.36, '#ffd75a', { e: 1 }); eyes(b, 0.08, y + 0.46, 0.23, 0.06, '#7a1500', 1);
    },
    draco: function (b, t, w) { dragon(b, '#c4553a', '#7d2e28', w); },
    dragao: function (b, t, w) {
      var m = mul(b, trs(0, 0, 0, 0, 0, 0, 1.9));
      dragon(m, '#b3212f', '#4d0f1c', w);
      if (!anchor) return;
      var x = anchor[0], z = anchor[1];
      P(spot(x, 0, z), 'cyl', 0, 0.2, 0, 0.5, 0.4, 0.5, '#4a4456'); P(spot(x, 0, z), 'ball', 0, 0.42, 0, 0.3, 0.2, 0.3, '#3dff8a', { e: freed ? 0.1 : 0.9 });
      if (!freed) {
        var neck = local(m, 0, 0.52, 0.37);
        seg(m, [0, 0.5, 0.345], [0, 0.55, 0.395], 0.34, '#3dff8a', { e: 0.7 });
        chain([x, 0.42, z], neck, 0.45, '#3dff8a');
      } else {
        var near = local(m, -0.3, 0, 0.55);
        chain([x, 0.42, z], [x + 0.9, 0.08, z + 0.7], 0.2, '#6a8a76'); chain([near[0], 0.08, near[2]], [near[0] - 0.8, 0.08, near[2] + 0.4], 0, '#6a8a76');
      }
    },
    esqueleto: function (b, t, w) {
      var s = Math.sin(w) * 0.6, c = '#e9e4d2';
      [-1, 1].forEach(function (k) {
        var leg = J(b, k * 0.11, 0.48, 0, k * s); P(leg, 'ball', 0, 0, 0, 0.12, 0.12, 0.12, c); P(leg, 'cyl', 0, -0.23, 0, 0.08, 0.46, 0.08, c); P(leg, 'ball', 0, -0.45, 0.05, 0.11, 0.07, 0.17, c);
        var arm = J(b, k * 0.23, 0.87, 0, -k * s); P(arm, 'ball', 0, 0, 0, 0.13, 0.13, 0.13, c); P(arm, 'cyl', 0, -0.2, 0, 0.07, 0.4, 0.07, c); P(arm, 'ball', 0, -0.42, 0, 0.1, 0.1, 0.1, c);
        seg(b, [0, 0.89, 0], [k * 0.23, 0.87, 0], 0.07, c);
      });
      P(b, 'box', 0, 0.48, 0, 0.3, 0.1, 0.16, c); seg(b, [0, 0.86, 0], [0, 1.02, 0], 0.09, c);
      P(b, 'cyl', 0, 0.68, 0, 0.09, 0.45, 0.09, c); for (var i = 0; i < 3; i++) P(b, 'box', 0, 0.65 + i * 0.11, 0, 0.36 + i * 0.03, 0.05, 0.2, c);
      P(b, 'ball', 0, 1.1, 0, 0.36, 0.36, 0.34, c); eyes(b, 0.07, 1.12, 0.15, 0.08, '#7dfce0', 1);
      P(b, 'box', 0.32, 0.55, 0.25, 0.04, 0.04, 0.6, '#9aa3ad');
    },
    cavaleiro_sombrio: function (b, t, w) { human(mul(b, trs(0, 0, 0, 0, 0, 0, 1.08)), { body: 'm', outfit: 1, skin: '#3a3548', cloth: '#24202e', hair: '#111018', style: 0, sword: true }, w, 0); eyes(b, 0.09, 1.18, 0.25, 0.07, '#ff3b55', 1); },
    rei_sombrio: function (b, t, w) {
      var m = mul(b, trs(0, 0, 0, 0, 0, 0, 1.6));
      if (anchor) throne(anchor[0], anchor[1], '#2f2440', freed ? '#6a5a7a' : '#d26bff');
      human(m, { body: 'm', outfit: 1, skin: freed ? '#e0b896' : '#c9bfd6', cloth: '#3a1556', hair: '#e8e4f0', style: 1, sword: !freed }, w, 0);
      var beat = 1 + Math.pow(Math.max(0, Math.sin(t * 4)), 6) * 0.22;
      var cr = freed && anchor ? spot(anchor[0] + 3.4, 0.12, anchor[1] + 2.4) : mul(m, trs(0, 1.36, 0, 0, 0, 0, beat));
      P(cr, 'cyl', 0, 0, 0, 0.36, 0.09, 0.36, '#ffc83d', { e: 0.4 });
      for (var j = 0; j < 6; j++) P(cr, 'cone', Math.sin(j * 1.047) * 0.15, 0.12, Math.cos(j * 1.047) * 0.15, 0.09, 0.18, 0.09, '#ffc83d', { e: 0.4 });
      P(cr, 'ball', 0, 0.03, 0.18, 0.08, 0.09, 0.05, freed ? '#6a5a7a' : '#b14bff', { e: 1 });
      if (freed) return;
      eyes(b, 0.14, 1.75, 0.37, 0.09, '#d26bff', 1);
      for (var i = 0; i < 4; i++) { var a = t * 1.5 + i * 1.57; P(b, 'rock', Math.sin(a) * 1.1, 1 + Math.sin(t * 2 + i) * 0.2, Math.cos(a) * 1.1, 0.2, 0.3, 0.2, '#b14bff', { e: 0.9 }); }
    },
    javali: function (b, t, w) { quadruped(b, '#8a5a3c', '#5e3a28', w, 0.72); [-1, 1].forEach(function (k) { P(b, 'cone', k * 0.09, 0.56, 0.62, 0.06, 0.2, 0.06, '#fff4dc', { rx: -0.5 }); }); },
    abelha: function (b, t) {
      var h = J(b, 0, 0.8 + Math.sin(t * 6) * 0.1, 0), f = Math.sin(t * 30) * 0.5;
      P(h, 'ball', 0, 0, -0.12, 0.38, 0.36, 0.46, '#ffc928'); P(h, 'cyl', 0, 0, -0.14, 0.39, 0.09, 0.37, '#2a1d10', { rx: 1.57 });
      P(h, 'ball', 0, 0.05, 0.19, 0.28, 0.28, 0.26, '#ffc928'); eyes(h, 0.08, 0.08, 0.3, 0.09, '#1a1010'); P(h, 'cone', 0, 0, -0.42, 0.1, 0.22, 0.1, '#2a1d10', { rx: -1.57 });
      [-1, 1].forEach(function (k) { var wg = J(h, k * 0.06, 0.16, -0.08, 0, 0, k * f); P(wg, 'ball', k * 0.18, 0.02, 0, 0.4, 0.04, 0.22, '#e8f8ff', { a: 0.7, e: 0.5 }); seg(h, [k * 0.06, 0.16, 0.24], [k * 0.14, 0.32, 0.32], 0.025, '#2a1d10'); });
    },
    caranguejo: function (b, t, w) {
      P(b, 'ball', 0, 0.3, 0, 0.72, 0.36, 0.52, '#e0502e');
      [-1, 1].forEach(function (k) {
        for (var i = 0; i < 3; i++) P(b, 'box', k * 0.42, 0.14, -0.18 + i * 0.16, 0.26, 0.06, 0.06, '#a8341c', { rz: -k * (0.5 + Math.sin(w + i) * 0.2) });
        var cy = 0.38 + Math.sin(t * 3) * 0.05;
        seg(b, [k * 0.26, 0.3, 0.1], [k * 0.45, cy, 0.3], 0.11, '#e0502e');
        P(b, 'ball', k * 0.45, cy, 0.34, 0.27, 0.22, 0.3, '#f0683e'); [-1, 1].forEach(function (j) { P(b, 'cone', k * 0.45 + j * 0.07, cy, 0.52, 0.08, 0.2, 0.08, '#f0683e', { rx: 1.57 }); });
        seg(b, [k * 0.1, 0.4, 0.16], [k * 0.12, 0.66, 0.18], 0.05, '#e0502e');
      });
      eyes(b, 0.12, 0.66, 0.18, 0.11, '#141018');
    },
    agua_viva: function (b, t) {
      var y = 0.75 + Math.sin(t * 3) * 0.14;
      P(b, 'ball', 0, y, 0, 0.56, 0.44, 0.56, '#ff8ade', { a: 0.75, e: 0.6 }); eyes(b, 0.11, y, 0.27, 0.08, '#40103a');
      for (var i = 0; i < 6; i++) P(b, 'cyl', Math.sin(i) * 0.18, y - 0.36 + Math.sin(t * 5 + i) * 0.04, Math.cos(i) * 0.18, 0.05, 0.36, 0.05, '#c98aff', { e: 0.7, rz: Math.sin(t * 4 + i) * 0.3 });
    },
    sapo: function (b, t) {
      var j = Math.max(0, Math.sin(t * 3)) * 0.22, h = J(b, 0, j, 0);
      P(h, 'ball', 0, 0.3, 0, 0.66, 0.46, 0.6, '#5fae3a'); P(h, 'ball', 0, 0.24, 0.14, 0.46, 0.28, 0.4, '#d8e86a');
      [-1, 1].forEach(function (k) { P(h, 'ball', k * 0.18, 0.55, 0.16, 0.2, 0.2, 0.2, '#5fae3a'); P(h, 'ball', k * 0.3, 0.1, -0.05, 0.22, 0.16, 0.36, '#43872a'); P(h, 'ball', k * 0.14, 0.45, -0.18, 0.12, 0.09, 0.12, '#a84fd0', { e: 0.5 }); });
      eyes(h, 0.18, 0.57, 0.25, 0.1, '#ffe14d', 0.6); eyes(h, 0.18, 0.57, 0.3, 0.05, '#101010');
    },
    planta: function (b, t) {
      var s = Math.sin(t * 2) * 0.18, open = 0.3 + Math.max(0, Math.sin(t * 4)) * 0.4, h = J(b, 0, 0.7, 0, s * 0.6, 0, s);
      P(b, 'cyl', 0, 0.35, 0, 0.13, 0.7, 0.13, '#3a7a2a');
      for (var i = 0; i < 4; i++) P(b, 'ball', Math.sin(i * 1.57) * 0.28, 0.08, Math.cos(i * 1.57) * 0.28, 0.4, 0.07, 0.22, '#4f9a32', { ry: i * 1.57 + 1.57 });
      [-1, 1].forEach(function (k) { var j = J(h, 0, 0.12, 0, -k * open, 0, 0); P(j, 'ball', 0, k * 0.12, 0.12, 0.56, 0.26, 0.56, '#d8305a'); for (var i = -2; i <= 2; i++) P(j, 'cone', i * 0.1, k * 0.02, 0.33, 0.05, 0.12, 0.05, '#fff', { rx: k > 0 ? 3.14 : 0 }); });
    },
    lobo_gelo: function (b, t, w) { quadruped(b, '#a8e4ff', '#4a8ac8', w, 0.72); for (var i = 0; i < 3; i++) P(b, 'cone', 0, 0.68, 0.2 - i * 0.2, 0.1, 0.24, 0.1, '#e8fbff', { e: 0.6 }); },
    boneco_neve: function (b, t) {
      var y = Math.abs(Math.sin(t * 4)) * 0.08, h = J(b, 0, y, 0);
      P(h, 'ball', 0, 0.3, 0, 0.66, 0.6, 0.66, '#f4f8ff'); P(h, 'ball', 0, 0.74, 0, 0.46, 0.42, 0.46, '#f4f8ff'); P(h, 'ball', 0, 1.08, 0, 0.34, 0.32, 0.34, '#f4f8ff');
      P(h, 'cone', 0, 1.08, 0.24, 0.08, 0.24, 0.08, '#ff8a2a', { rx: 1.57 }); eyes(h, 0.07, 1.14, 0.15, 0.06, '#ff2a3a', 1); P(h, 'cyl', 0, 1.28, 0, 0.26, 0.2, 0.26, '#23202e');
      [-1, 1].forEach(function (k) { P(h, 'cyl', k * 0.36, 0.76, 0, 0.05, 0.44, 0.05, '#6a4426', { rz: k * 1.1 }); });
    },
    yeti: function (b, t, w) {
      var m = mul(b, trs(0, 0, 0, 0, 0, 0, 1.45)), s = Math.sin(w) * 0.5;
      [-1, 1].forEach(function (k) { P(J(m, k * 0.2, 0.4, 0, k * s), 'cyl', 0, -0.2, 0, 0.27, 0.42, 0.29, '#cfe0f0'); var a = J(m, k * 0.45, 0.95, 0, -k * s, 0, k * 0.3); P(a, 'ball', 0, -0.25, 0, 0.3, 0.66, 0.3, '#e6f0fa'); P(a, 'ball', 0, -0.6, 0, 0.3, 0.26, 0.3, '#8fb0d0'); });
      P(m, 'ball', 0, 0.78, 0, 0.82, 0.86, 0.66, '#eef6ff'); P(m, 'ball', 0, 1.3, 0.06, 0.5, 0.46, 0.46, '#eef6ff'); P(m, 'ball', 0, 1.25, 0.24, 0.32, 0.26, 0.18, '#7fa8d0');
      eyes(m, 0.08, 1.33, 0.33, 0.07, '#20d0ff', 1); [-1, 1].forEach(function (k) { P(m, 'cone', k * 0.22, 1.55, 0, 0.11, 0.3, 0.11, '#7a94b0', { rz: -k * 0.5 }); P(m, 'ball', k * 0.34, 1.02, 0, 0.34, 0.34, 0.34, '#eef6ff'); });
      var mr = freed ? mul(b, trs(1.25, 0.06, 0.7, 0.5, -1.5, 0, 1)) : mul(m, trs(0, 0.74, 0.44, 0, -0.15, 0, 1));
      P(mr, 'box', 0, 0, 0, 0.5, 0.66, 0.06, '#e8b83a', { e: 0.3 }); P(mr, 'box', 0, 0, 0.035, 0.4, 0.55, 0.02, '#bff4ff', { e: 0.8 }); P(mr, 'ball', 0, 0.38, 0, 0.14, 0.14, 0.08, '#ffd23f', { e: 0.8 });
      if (!freed) [-1, 1].forEach(function (k) { seg(m, [k * 0.42, 0.88, 0.05], [k * 0.27, 0.66, 0.46], 0.2, '#e6f0fa'); P(m, 'ball', k * 0.26, 0.66, 0.46, 0.2, 0.2, 0.2, '#8fb0d0'); });
    },
    sombra: function (b, t) {
      var y = 0.3 + Math.sin(t * 3) * 0.1;
      P(b, 'cone', 0, y + 0.45, 0, 0.62, 1.1, 0.62, '#1a1030', { a: 0.85 }); P(b, 'ball', 0, y + 0.9, 0, 0.36, 0.36, 0.36, '#24163e');
      eyes(b, 0.08, y + 0.94, 0.17, 0.08, '#5affb0', 1);
      [-1, 1].forEach(function (k) { P(b, 'ball', k * 0.42, y + 0.55 + Math.sin(t * 4 + k) * 0.1, 0.1, 0.18, 0.18, 0.18, '#3a2460'); });
    },
    morvan: function (b, t, w) {
      human(mul(b, trs(0, 0, 0, 0, 0, 0, 1.6)), { body: 'm', outfit: 1, skin: '#b8c9a8', cloth: '#14603f', hair: '#10241c', style: 1, sword: true, hat: '#0f4a30' }, w, 0);
      eyes(b, 0.14, 1.75, 0.37, 0.09, '#5affb0', 1);
      var sway = Math.sin(t * 2) * 0.12;
      [-1, 1].forEach(function (k) {
        face(b, [k * 0.3, 1.42, -0.2], [k * 0.95, 0.1, -0.75 + sway], [0, 0.12, -0.55 + sway], '#14603f');
        face(b, [k * 0.3, 1.42, -0.2], [0, 0.12, -0.55 + sway], [0, 1.42, -0.24], '#0f4a30');
        seg(b, [k * 0.26, 1.34, -0.04], [k * 0.55, 1.68, -0.1], 0.2, '#0f4a30', null, 'cone');
      });
      if (anchor) { mirrorStand(anchor[0] - 1.7, anchor[1] - 0.6, '#10101c', '#59506a', freed); if (!freed) P(spot(anchor[0] + 1.7, 0, anchor[1] - 0.4), 'rock', 0, 0.9 + Math.sin(t * 3) * 0.1, 0, 0.3, 0.46, 0.3, '#ffd23f', { e: 1 }); }
      if (!freed) for (var i = 0; i < 6; i++) { var a = t * 2 + i * 1.047; P(b, 'rock', Math.sin(a) * 1.3, 0.9 + Math.sin(t * 3 + i) * 0.4, Math.cos(a) * 1.3, 0.22, 0.34, 0.22, '#3fffb0', { e: 0.9, a: 0.9 }); }
    },
    colosso: function (b, t, w) {
      var m = mul(b, trs(0, 0, 0, 0, 0, 0, 1.9));
      DRAW.golem_pedra(m, t, w);
      P(m, 'rock', 0, 1.75, 0, 0.3, 0.5, 0.3, '#ff3d6a', { e: 1 });
      for (var i = 0; i < 8; i++) { var a = t * 1.3 + i * 0.785; P(b, 'rock', Math.sin(a) * 2, 1.4 + Math.sin(t * 2 + i) * 0.5, Math.cos(a) * 2, 0.3, 0.5, 0.3, i % 2 ? '#ff3d6a' : '#a86bff', { e: 0.9 }); }
    },
    nyx: function (b, t, w) {
      if (anchor) {
        throne(anchor[0], anchor[1], '#241452', '#bfe4ff');
        var gap = freed ? 0 : 0.28, mo = spot(anchor[0] - 2.4, 3.1, anchor[1] - 1.6);
        P(mo, 'ball', -0.32 - gap, gap * 0.6, 0, 0.78, 1.2, 0.4, '#e8f6ff', { e: 0.9 }); P(mo, 'ball', 0.32 + gap, -gap * 0.6, 0, 0.78, 1.2, 0.4, '#cfe0ff', { e: 0.9 });
      }
      human(mul(b, trs(0, 0, 0, 0, 0, 0, 1.75)), { body: 'f', outfit: 2, skin: '#d9d2ff', cloth: '#2a1456', hair: '#c9c2ff', style: 1, crown: '#c9e8ff', faceless: true }, w, 0);
      for (var i = 0; i < 7; i++) { var a = -t * 1.6 + i * 0.9; P(b, 'rock', Math.sin(a) * 1.4, freed ? 0.1 + ((t * 0.6 + i * 0.3) % 2) : 1.1 + Math.sin(t * 2 + i) * 0.5, Math.cos(a) * 1.4, 0.2, 0.36, 0.2, '#bfe4ff', { e: 1, a: 0.9 }); }
      P(b, 'ball', 0, 2.55, -0.3, 1.1, 1.1, 0.1, '#e8f6ff', { e: 1, a: 0.35 });
    },
    pirata: function (b, t, w, c) {
      human(mul(b, trs(0, 0, 0, 0, 0, 0, 1.12)), { body: 'm', outfit: 1, skin: '#9fc8b0', cloth: c || '#2a6a6a', hair: '#1a2a24', style: 1, sword: true, hat: c || '#1a3a4a', wpn: { id: 'ferro', kind: 'espada', color: '#a8c8c0' } }, w, 0);
      eyes(b, 0.11, 1.22, 0.27, 0.07, '#7dffd0', 1);
    },
    escorpiao: function (b, t, w, c) {
      c = c || '#59c8e0';
      for (var i = 0; i < 6; i++) { var k = i < 3 ? -1 : 1, l = J(b, k * 0.22, 0.24, (i % 3 - 1) * 0.2, 0, 0, k * (-0.5 + Math.sin(w + i * 2) * 0.22)); P(l, 'box', k * 0.2, 0.02, 0, 0.42, 0.06, 0.07, '#3a6a78'); }
      P(b, 'ball', 0, 0.28, 0, 0.58, 0.3, 0.72, c);
      [-1, 1].forEach(function (k) { P(b, 'box', k * 0.3, 0.26, 0.42, 0.09, 0.09, 0.34, c, { ry: k * 0.4 }); P(b, 'ball', k * 0.42, 0.28, 0.62, 0.24, 0.16, 0.3, c, { e: 0.2 }); });
      for (var s = 0; s < 5; s++) P(b, 'ball', 0, 0.36 + s * 0.17, -0.38 - Math.sin(s * 0.75) * 0.22 + s * s * 0.012, 0.22 - s * 0.022, 0.2 - s * 0.02, 0.22 - s * 0.022, c);
      P(b, 'cone', 0, 1.14 + Math.sin(t * 5) * 0.05, -0.2, 0.13, 0.3, 0.13, '#ff5a7a', { rx: 2.2, e: 0.8 }); eyes(b, 0.1, 0.4, 0.32, 0.07, '#ffe36b', 1);
    },
    farao: function (b, t, w) {
      var m = mul(b, trs(0, 0, 0, 0, 0, 0, 1.9));
      human(m, { body: 'm', outfit: 2, skin: '#8a7a5a', cloth: '#e3b64f', hair: '#2a4ac0', style: 1, sword: true, armor: 'areia', arm: '#e3b64f', wpn: { id: 'vidro', kind: 'espada', color: '#ffe36b', glow: true } }, w, 0);
      P(m, 'ball', 0, 1.2, -0.05, 0.6, 0.42, 0.52, '#ffd84a', { e: 0.3 }); P(m, 'cyl', 0, 1.2, 0.02, 0.53, 0.06, 0.48, '#2a4ac0');
      [-1, 1].forEach(function (k) { face(m, [k * 0.18, 1.28, -0.04], [k * 0.46, 0.82, -0.06], [k * 0.2, 0.82, -0.04], '#ffd84a', { e: 0.3 }); seg(m, [k * 0.22, 1.1, 0.08], [k * 0.27, 0.74, 0.14], 0.09, '#2a4ac0'); });
      seg(m, [0, 1.3, 0.2], [0, 1.52, 0.27], 0.09, '#ff5a3a', { e: 0.9 }, 'cone'); eyes(m, 0.085, 1.09, 0.24, 0.07, '#ffef9a', 1);
      if (freed) P(b, 'cyl', 0.5, 0.02, 1.1, 1.0, 0.01, 1.6, '#000000', { a: 0.4, e: 1 });
    },
    kraken: function (b, t) {
      var y = 1.3 + Math.sin(t * 1.5) * 0.12;
      P(b, 'ball', 0, y + 0.4, -0.2, 1.7, 2.0, 1.5, '#7a2a8a'); P(b, 'ball', 0, y - 0.1, 0.2, 1.5, 0.9, 1.3, '#94389f');
      [-1, 1].forEach(function (k) { P(b, 'ball', k * 0.4, y + 0.2, 0.62, 0.4, 0.5, 0.24, '#fff6c0', { e: 0.9 }); P(b, 'ball', k * 0.4, y + 0.18, 0.76, 0.1, 0.36, 0.06, '#1a0a20'); });
      for (var i = 0; i < 8; i++) {
        var a = i * 0.785, prev = [Math.sin(a) * 0.35, 0.9, Math.cos(a) * 0.35];
        for (var s = 0; s < 6; s++) {
          var r = 0.7 + s * 0.27, an = a + Math.sin(t * 2 + i + s * 0.5) * 0.22;
          var q = [Math.sin(an) * r, Math.max(0.1, 0.8 - s * 0.16) + (s > 3 ? Math.abs(Math.sin(t * 3 + i)) * 0.4 * (s - 3) : 0), Math.cos(an) * r], th = 0.42 - s * 0.058;
          seg(b, prev, q, th, '#7a2a8a'); P(b, 'ball', q[0], q[1], q[2], th, th, th, '#94389f'); if (s < 5) P(b, 'ball', q[0], q[1] + th * 0.45, q[2], th * 0.35, th * 0.2, th * 0.35, '#e8a0e0'); prev = q;
        }
      }
      if (freed) { P(b, 'box', 1.3, 0.9 + Math.sin(t * 3) * 0.1, 1.3, 0.62, 0.44, 0.04, '#fff0c8', { e: 0.8, ry: 0.4 }); P(b, 'ball', 1.3, 0.9 + Math.sin(t * 3) * 0.1, 1.33, 0.12, 0.12, 0.05, '#e0415f', { e: 1 }); }
    },
    fenix_negra: function (b, t) {
      var h = J(b, 0, 1.5 + Math.sin(t * 2) * 0.18, 0), f = Math.sin(t * 3) * 0.45;
      var d1 = freed ? '#ffb52e' : '#1c1024', d2 = freed ? '#ffd23f' : '#2a1834', f1 = freed ? '#fff3a0' : '#ff6a2a', f2 = freed ? '#ff8a2a' : '#c0306a';
      P(h, 'ball', 0, 0, 0, 0.8, 0.95, 0.9, d1); seg(h, [0, 0.2, 0.15], [0, 0.62, 0.32], 0.45, d2); P(h, 'ball', 0, 0.66, 0.34, 0.5, 0.5, 0.5, d2);
      seg(h, [0, 0.62, 0.55], [0, 0.52, 0.9], 0.2, '#ffb02e', { e: 0.8 }, 'cone'); eyes(h, 0.13, 0.74, 0.55, 0.1, freed ? '#3a2a08' : '#ff3a3a', freed ? 0.2 : 1);
      [-1, 1].forEach(function (k) { wing(h, k, [k * 0.3, 0.2, -0.05], f, 1.9, d2, d1, [f2, f1]); seg(h, [k * 0.2, -0.35, 0.1], [k * 0.25, -0.85, 0.2], 0.09, '#ffb02e'); });
      for (var j = 0; j < 5; j++) seg(h, [(j - 2) * 0.12, -0.25, -0.3], [(j - 2) * 0.34, -0.8 - Math.abs(Math.sin(t * 5 + j)) * 0.15, -1.15], 0.2, j % 2 ? f1 : f2, { e: 1 }, 'cone');
      for (var k2 = 0; k2 < 3; k2++) seg(h, [(k2 - 1) * 0.1, 0.85, 0.28], [(k2 - 1) * 0.24, 1.25, 0.12], 0.11, f1, { e: 1 }, 'cone');
      if (!freed) for (var n = 0; n < 9; n++) P(b, 'box', Math.sin(n * 2.4) * 2.2, 3 - ((t * 0.5 + n * 0.37) % 3), Math.cos(n * 1.9) * 1.6, 0.08, 0.02, 0.26, '#1c1024', { ry: n + t, rz: Math.sin(t * 3 + n) * 0.6 });
    },
    devorador: function (b, t) {
      var h = J(b, 0, 1.9 + Math.sin(t * 1.2) * 0.15, 0), i;
      P(h, 'ball', 0, 0, -0.2, 2.6, 2.6, 2.0, '#0c0416'); P(h, 'ball', 0, -0.25, 0.75, 1.5, 0.9 + Math.sin(t * 2) * 0.2, 0.3, '#ff3a8a', { e: 0.9 }); P(h, 'ball', 0, -0.25, 0.86, 1.1, 0.6, 0.18, '#1a0010');
      for (i = 0; i < 10; i++) P(h, 'cone', -0.6 + (i % 5) * 0.3, -0.25 + (i < 5 ? 0.33 : -0.33), 0.96, 0.16, 0.3, 0.1, '#f4ecff', { rz: i < 5 ? 3.14 : 0, e: 0.5 });
      [[-0.5, 0.45], [0.5, 0.45], [0, 0.8], [-0.82, 0.12], [0.82, 0.12]].forEach(function (e, k) { P(h, 'ball', e[0], e[1], 0.68, 0.26, 0.2 + Math.abs(Math.sin(t * 2 + k)) * 0.06, 0.12, '#ffd23f', { e: 1 }); });
      for (i = 0; i < 12; i++) { var a = t * 0.8 + i * 0.524; P(h, 'rock', Math.sin(a) * 2.0, Math.sin(t * 2 + i) * 0.4, Math.cos(a) * 2.0 - 0.2, 0.3, 0.46, 0.3, i % 3 ? '#7a2aff' : '#ffd23f', { e: 0.95 }); }
      [-1, 1].forEach(function (k) { P(h, 'cone', k * 0.95, 1.35, -0.2, 0.45, 1.2, 0.45, '#3a1060', { rz: -k * 0.6 }); });
      if (freed) for (i = 0; i < 9; i++) { var up = (t * 0.7 + i * 0.45) % 4; P(b, 'ball', Math.sin(i * 2.2) * (1 + up * 0.4), 1.5 + up, Math.cos(i * 1.7) + 0.6, 0.34, 0.34, 0.34, '#ffd23f', { e: 1 }); }
    },
    cabra: function (b, t, w) {
      quadruped(b, '#d8d0c0', '#8a7a66', w, 0.66);
      [-1, 1].forEach(function (k) { seg(b, [k * 0.09, 0.76, 0.33], [k * 0.2, 0.98, 0.18], 0.09, '#5a4632'); seg(b, [k * 0.2, 0.98, 0.18], [k * 0.27, 0.86, 0.0], 0.07, '#5a4632', null, 'cone'); });
      seg(b, [0, 0.5, 0.56], [0, 0.34, 0.54], 0.1, '#f4f0e8', null, 'cone');
    },
    aguia: function (b, t) {
      var h = J(b, 0, 0.8 + Math.sin(t * 4) * 0.12, 0), f = Math.sin(t * 7) * 0.45;
      P(h, 'ball', 0, 0, 0, 0.38, 0.4, 0.52, '#6a6e7a'); P(h, 'ball', 0, 0.24, 0.22, 0.27, 0.27, 0.27, '#eef0f4');
      seg(h, [0, 0.24, 0.33], [0, 0.17, 0.52], 0.11, '#ffb02e', null, 'cone'); eyes(h, 0.07, 0.29, 0.33, 0.05, '#3a1a04');
      [-1, 1].forEach(function (k) { wing(h, k, [k * 0.14, 0.06, 0], f, 0.72, '#4a4e5a', '#6a6e7a', ['#4a4e5a', '#8a8e9a']); seg(h, [k * 0.09, -0.14, 0.02], [k * 0.11, -0.36, 0.08], 0.05, '#ffb02e'); });
      for (var i = -1; i <= 1; i++) seg(h, [i * 0.05, -0.02, -0.2], [i * 0.18, -0.08, -0.6], 0.13, '#4a4e5a', null, 'cone');
    },
    troll: function (b, t, w) {
      var m = mul(b, trs(0, 0, 0, 0, 0, 0, 1.2)), s = Math.sin(w) * 0.45;
      [-1, 1].forEach(function (k) {
        var leg = J(m, k * 0.17, 0.4, 0, k * s); P(leg, 'ball', 0, 0, 0, 0.27, 0.27, 0.27, '#5a7a5a'); P(leg, 'cyl', 0, -0.18, 0, 0.22, 0.4, 0.22, '#5a7a5a'); P(leg, 'ball', 0, -0.36, 0.05, 0.28, 0.14, 0.34, '#4a6248');
        var a = J(m, k * 0.34, 0.88, 0, -k * s, 0, k * 0.22); P(a, 'ball', 0, 0, 0, 0.32, 0.32, 0.32, '#6a8a66'); P(a, 'cyl', 0, -0.26, 0, 0.19, 0.52, 0.19, '#6a8a66'); P(a, 'ball', 0, -0.55, 0, 0.29, 0.27, 0.29, '#5a7a5a');
        if (k === 1) { seg(a, [0, -0.55, 0], [0, -0.45, 0.6], 0.13, '#6a4a2a'); P(a, 'rock', 0, -0.43, 0.68, 0.36, 0.36, 0.36, '#8a8078'); }
        seg(m, [k * 0.07, 1.06, 0.26], [k * 0.11, 1.2, 0.3], 0.07, '#f4ecd0', null, 'cone');
      });
      P(m, 'ball', 0, 0.68, 0, 0.66, 0.72, 0.52, '#6a8a66'); P(m, 'cyl', 0, 0.42, 0, 0.55, 0.18, 0.44, '#6a4426');
      P(m, 'ball', 0, 1.15, 0.06, 0.42, 0.38, 0.4, '#7a9a72'); P(m, 'ball', 0, 1.1, 0.28, 0.16, 0.13, 0.13, '#5a7a5a'); eyes(m, 0.09, 1.21, 0.23, 0.07, '#ffd23f', 1);
      P(m, 'rock', 0, 0.98, -0.22, 0.5, 0.32, 0.34, '#8a8078');
    },
    roc: function (b, t) {
      var h = J(b, 0, 1.35 + Math.sin(t * 2.4) * 0.16, 0), f = Math.sin(t * 3.4) * 0.45;
      P(h, 'ball', 0, 0, 0, 0.9, 0.95, 1.2, '#7a5236'); P(h, 'ball', 0, -0.1, 0.3, 0.66, 0.7, 0.62, '#e8d8b0');
      seg(h, [0, 0.25, 0.35], [0, 0.66, 0.58], 0.4, '#7a5236'); P(h, 'ball', 0, 0.72, 0.62, 0.52, 0.5, 0.52, '#f4ecd8');
      seg(h, [0, 0.72, 0.84], [0, 0.52, 1.24], 0.26, '#ffb02e', null, 'cone'); eyes(h, 0.15, 0.8, 0.82, 0.1, freed ? '#3a2a08' : '#fff27a', freed ? 0.2 : 1);
      for (var c = -1; c <= 1; c++) seg(h, [c * 0.1, 0.92, 0.56], [c * 0.24, 1.3, 0.28], 0.13, '#ffd23f', null, 'cone');
      [-1, 1].forEach(function (k) { wing(h, k, [k * 0.38, 0.2, 0], f, 1.8, '#5a3a24', '#7a5236', ['#c9a878', '#5a3a24']); seg(h, [k * 0.22, -0.38, 0.05], [k * 0.28, -0.9, 0.22], 0.12, '#ffb02e'); [-1, 0, 1].forEach(function (j) { seg(h, [k * 0.28, -0.9, 0.22], [k * 0.28 + j * 0.14, -1.0, 0.42], 0.06, '#e8c060', null, 'cone'); }); });
      for (var i = -2; i <= 2; i++) seg(h, [i * 0.1, -0.1, -0.45], [i * 0.34, -0.3, -1.35], 0.24, i % 2 ? '#c9a878' : '#5a3a24', null, 'cone');
      if (!freed) for (var z = 0; z < 4; z++) { var a = t * 1.7 + z * 1.57, px = Math.sin(a) * 1.9, pz = Math.cos(a) * 1.5; if (Math.sin(t * 9 + z * 2) > 0.2) { var yy = 1.6; for (var q = 0; q < 3; q++) seg(b, [px + (q % 2) * 0.2, yy - q * 0.45, pz], [px + ((q + 1) % 2) * 0.2, yy - (q + 1) * 0.45, pz], 0.07, '#fff27a', { e: 1 }); } }
    },
    pet_gotinha: function (b, t) {
      var h = J(b, 0, 0.42 + Math.abs(Math.sin(t * 3)) * 0.12, 0);
      P(h, 'ball', 0, 0, 0, 0.46, 0.44, 0.44, '#5ac8ff', { a: 0.85, e: 0.35 }); P(h, 'cone', 0, 0.29, 0, 0.26, 0.28, 0.26, '#5ac8ff', { a: 0.85, e: 0.35 });
      P(h, 'ball', -0.1, 0.08, 0.17, 0.09, 0.12, 0.06, '#ffffff', { e: 1 }); eyes(h, 0.092, 0.01, 0.21, 0.08, '#0a2a50'); fofo(h, 0.15, -0.07, 0.205);
      [-1, 1].forEach(function (k) { P(h, 'ball', k * 0.25, -0.08, 0.02, 0.12, 0.14, 0.11, '#5ac8ff', { a: 0.85, e: 0.35 }); P(h, 'ball', k * 0.1, -0.22, 0.04, 0.13, 0.09, 0.15, '#3aa8e8', { e: 0.3 }); });
    },
    pet_pedrinho: function (b, t, w) {
      var s = Math.sin(w) * 0.5;
      [-1, 1].forEach(function (k) { P(J(b, k * 0.14, 0.14, 0, k * s), 'rock', 0, -0.06, 0.02, 0.18, 0.14, 0.2, '#6d687c'); P(J(b, k * 0.3, 0.42, 0, -k * s), 'rock', 0, -0.08, 0, 0.14, 0.24, 0.14, '#6d687c'); });
      P(b, 'rock', 0, 0.42, 0, 0.56, 0.52, 0.48, '#9a94ab'); P(b, 'rock', 0.1, 0.72, -0.04, 0.2, 0.14, 0.2, '#57b060'); eyes(b, 0.11, 0.48, 0.235, 0.09, '#20182a'); fofo(b, 0.17, 0.39, 0.245);
      P(b, 'ball', 0.15, 0.82, -0.04, 0.09, 0.09, 0.09, '#ff9ac4', { e: 0.3 }); P(b, 'ball', -0.14, 0.68, 0.06, 0.18, 0.05, 0.14, '#57b060');
    },
    pet_sapinho: function (b, t) {
      var y = Math.abs(Math.sin(t * 3.4)) * 0.16, h = J(b, 0, y, 0);
      P(h, 'ball', 0, 0.3, 0, 0.56, 0.4, 0.5, '#52c060'); P(h, 'ball', 0, 0.24, 0.08, 0.44, 0.28, 0.4, '#e8f0a8');
      [-1, 1].forEach(function (k) { P(h, 'ball', k * 0.14, 0.54, 0.14, 0.2, 0.2, 0.2, '#52c060'); P(h, 'ball', k * 0.14, 0.56, 0.23, 0.09, 0.1, 0.06, '#181020'); P(h, 'ball', k * 0.3, 0.12, -0.06, 0.2, 0.14, 0.34, '#2f8a44'); });
      P(h, 'box', 0, 0.33, 0.255, 0.24, 0.03, 0.02, '#1f4a28');
      [-1, 1].forEach(function (k) { P(h, 'ball', k * 0.125, 0.585, 0.26, 0.032, 0.036, 0.015, '#ffffff', { e: 1 }); P(h, 'ball', k * 0.19, 0.36, 0.22, 0.08, 0.05, 0.04, '#ff7a90', { a: 0.7, e: 0.45 }); P(h, 'ball', k * 0.16, 0.08, 0.2, 0.16, 0.07, 0.18, '#3fa850'); });
    },
    pet_coruja: function (b, t) {
      var h = J(b, 0, 0.62 + Math.sin(t * 3) * 0.08, 0), f = Math.sin(t * 7) * 0.4;
      P(h, 'ball', 0, 0, 0, 0.46, 0.56, 0.42, '#8a5a3a'); P(h, 'ball', 0, -0.06, 0.1, 0.32, 0.36, 0.26, '#f0dcb0');
      [-1, 1].forEach(function (k) { wing(h, k, [k * 0.2, 0.05, -0.04], f, 0.5, '#6d4428', '#8a5a3a', ['#c9a070', '#6d4428']); P(h, 'ball', k * 0.11, 0.13, 0.19, 0.19, 0.19, 0.08, '#ffffff'); P(h, 'ball', k * 0.11, 0.13, 0.235, 0.09, 0.09, 0.04, '#e08a10', { e: 0.6 }); P(h, 'cone', k * 0.16, 0.32, 0, 0.1, 0.18, 0.08, '#6d4428', { rz: -k * 0.5 }); });
      P(h, 'cone', 0, 0.02, 0.25, 0.09, 0.12, 0.09, '#ffb02e', { rx: 2.2 });
    },
    pet_tartaruga: function (b, t, w) {
      var s = Math.sin(w) * 0.4;
      [-1, 1].forEach(function (k) { [-1, 1].forEach(function (j) { P(J(b, k * 0.25, 0.2, j * 0.22, k * j * s), 'cyl', 0, -0.09, 0, 0.14, 0.2, 0.14, '#8ac06a'); }); });
      P(b, 'ball', 0, 0.36, 0, 0.74, 0.44, 0.72, '#3f7a50'); P(b, 'ball', 0, 0.28, 0, 0.82, 0.16, 0.8, '#c9a85a');
      [[0, 0.57, 0], [0.2, 0.52, 0.14], [-0.2, 0.52, -0.12], [0.12, 0.52, -0.2]].forEach(function (p) { P(b, 'rock', p[0], p[1], p[2], 0.2, 0.08, 0.2, '#63a86a'); });
      P(b, 'ball', 0, 0.42, 0.46, 0.28, 0.26, 0.28, '#a8d888'); eyes(b, 0.075, 0.47, 0.57, 0.055, '#1a3018'); fofo(b, 0.1, 0.41, 0.59, 0.8);
    },
    pet_escorpiao: function (b, t, w) {
      P(b, 'ball', 0, 0.24, 0, 0.42, 0.22, 0.5, '#c8304a'); P(b, 'ball', 0, 0.28, 0.26, 0.3, 0.22, 0.26, '#e04a5a'); eyes(b, 0.07, 0.34, 0.37, 0.055, '#ffe94d', 1); [-1, 1].forEach(function (k) { P(b, 'cone', k * 0.045, 0.22, 0.39, 0.035, 0.08, 0.03, '#ffffff', { rx: 3.14 }); [0, 1, 2].forEach(function (j) { P(b, 'ball', k * 0.09, 0.355 - j * 0.012, 0.04 - j * 0.14, 0.09, 0.05, 0.09, '#ff6a7a', { e: 0.2 }); }); });
      [-1, 1].forEach(function (k) {
        [-1, 0, 1].forEach(function (j) { var y = Math.sin(w * 2 + j * 2 + k) * 0.05; seg(b, [k * 0.16, 0.24, j * 0.16], [k * 0.46, 0.04 + y, j * 0.24], 0.06, '#8a1c30'); });
        seg(b, [k * 0.14, 0.24, 0.26], [k * 0.34, 0.3, 0.52], 0.09, '#c8304a'); P(b, 'ball', k * 0.34, 0.31, 0.6, 0.2, 0.14, 0.22, '#e04a5a');
      });
      var z = Math.sin(t * 3) * 0.05;
      seg(b, [0, 0.28, -0.22], [0, 0.6, -0.44], 0.16, '#c8304a'); seg(b, [0, 0.6, -0.44], [0, 0.86 + z, -0.2], 0.12, '#c8304a'); seg(b, [0, 0.86 + z, -0.2], [0, 0.72 + z, 0.06], 0.1, '#ffb02e', { e: 0.6 }, 'cone');
    },
    pet_lobo: function (b, t, w) {
      quadruped(b, '#c8dcf0', '#6a8ab8', w, 0.66);
      P(b, 'ball', 0, 0.56, 0.24, 0.44, 0.4, 0.34, '#eef6ff');
      [-1, 1].forEach(function (k) { P(b, 'cone', k * 0.09, 0.66, 0.6, 0.05, 0.11, 0.05, '#ffffff', { rx: 3.14 }); });
      seg(b, [0, 0.52, -0.32], [0, 0.8 + Math.sin(t * 4) * 0.05, -0.62], 0.2, '#eef6ff', null, 'cone');
      for (var i = 0; i < 3; i++) P(b, 'cone', 0, 0.72, 0.1 - i * 0.16, 0.1, 0.2, 0.1, '#7ae8ff', { e: 0.8 });
    },
    pet_unicornio: function (b, t, w) {
      quadruped(b, '#fdf4ff', '#e0b8f0', w, 0.7);
      seg(b, [0, 0.9, 0.46], [0, 1.28, 0.62], 0.11, '#ffd23f', { e: 0.8 }, 'cone');
      ['#ff8fc0', '#c98dff', '#7ad7ff', '#8aef9a'].forEach(function (c, i) { P(b, 'ball', 0, 0.92 - i * 0.09 + Math.sin(t * 3 + i) * 0.02, 0.24 - i * 0.12, 0.16, 0.18, 0.18, c, { e: 0.4 }); });
      seg(b, [0, 0.55, -0.34], [0, 0.3 + Math.sin(t * 3) * 0.06, -0.62], 0.18, '#ff8fc0', { e: 0.3 });
    },
    pet_pantera: function (b, t, w) {
      quadruped(b, '#2a2244', '#171028', w, 0.68);
      eyes(b, 0.1, 0.8, 0.66, 0.06, '#5affc8', 1);
      seg(b, [0, 0.46, -0.32], [0, 0.66, -0.66], 0.11, '#2a2244'); seg(b, [0, 0.66, -0.66], [Math.sin(t * 3) * 0.14, 0.96, -0.66], 0.09, '#2a2244'); P(b, 'ball', Math.sin(t * 3) * 0.14, 0.98, -0.66, 0.14, 0.14, 0.14, '#a66bff', { e: 1 });
      for (var i = 0; i < 3; i++) P(b, 'box', 0, 0.62, 0.14 - i * 0.16, 0.36, 0.03, 0.04, '#7b4fc9', { e: 0.7 });
    },
    pet_manticora: function (b, t, w) {
      quadruped(b, '#c8743a', '#7a3a20', w, 0.68);
      P(b, 'ball', 0, 0.72, 0.36, 0.56, 0.52, 0.26, '#7a2a20');
      [-1, 1].forEach(function (k) { wing(b, k, [k * 0.16, 0.58, -0.04], Math.sin(t * 6) * 0.35, 0.62, '#4a1a20', '#a03040', null); });
      seg(b, [0, 0.5, -0.34], [0, 0.86, -0.6], 0.12, '#c8743a'); seg(b, [0, 0.86, -0.6], [0, 1.06 + Math.sin(t * 4) * 0.05, -0.34], 0.1, '#c8743a'); P(b, 'cone', 0, 1.06 + Math.sin(t * 4) * 0.05, -0.24, 0.14, 0.24, 0.14, '#ff5a3a', { rx: 1.6, e: 0.6 });
    },
    pet_hidra: function (b, t, w) {
      P(b, 'ball', 0, 0.34, -0.1, 0.6, 0.46, 0.66, '#2f8a5a'); P(b, 'ball', 0, 0.28, 0.1, 0.44, 0.34, 0.4, '#c8e888');
      [-1, 0, 1].forEach(function (k) {
        var sway = Math.sin(t * 3 + k * 2) * 0.08, hx = k * 0.38 + sway, hy = k ? 0.86 : 1.06;
        seg(b, [k * 0.12, 0.46, 0.06], [k * 0.3, 0.68, 0.14], 0.17, '#2f8a5a'); seg(b, [k * 0.3, 0.68, 0.14], [hx, hy, 0.26], 0.14, '#2f8a5a');
        var hd = J(b, hx, hy + 0.02, 0.32);
        P(hd, 'ball', 0, 0, 0, 0.24, 0.2, 0.28, '#3fae6a'); P(hd, 'cone', 0, 0.13, -0.04, 0.08, 0.14, 0.08, '#ffd23f'); eyes(hd, 0.07, 0.04, 0.11, 0.05, '#ff4a3a', 1);
      });
      seg(b, [0, 0.3, -0.36], [Math.sin(t * 2) * 0.16, 0.16, -0.86], 0.24, '#2f8a5a', null, 'cone');
    },
    pet_leao: function (b, t, w) {
      quadruped(b, '#f0b23c', '#c8741a', w, 0.74);
      for (var i = 0; i < 12; i++) { var a = i * 0.524, r = 0.3 + Math.sin(t * 8 + i) * 0.03; seg(b, [Math.cos(a) * 0.16, 0.76 + Math.sin(a) * 0.16, 0.36], [Math.cos(a) * r * 1.25, 0.76 + Math.sin(a) * r * 1.25, 0.3], 0.16, i % 2 ? '#ff7a1a' : '#ffd23f', { e: 0.8 }, 'cone'); }
      seg(b, [0, 0.5, -0.34], [0, 0.72, -0.7], 0.08, '#f0b23c'); P(b, 'ball', 0, 0.76, -0.74, 0.2, 0.22, 0.2, '#ff8a2a', { e: 1 });
    },
    pet_kirin: function (b, t, w) {
      var up = J(b, 0, 0.1 + Math.sin(t * 3) * 0.05, 0);
      quadruped(up, '#4ad0c0', '#1f7a90', w, 0.68);
      [-1, 1].forEach(function (k) { seg(up, [k * 0.09, 0.92, 0.44], [k * 0.22, 1.24, 0.3], 0.07, '#ffd23f', { e: 0.8 }); seg(up, [k * 0.17, 1.13, 0.34], [k * 0.34, 1.16, 0.48], 0.05, '#ffd23f', { e: 0.8 }); });
      for (var i = 0; i < 5; i++) P(up, 'cone', 0, 0.82 - i * 0.07, 0.22 - i * 0.13, 0.1, 0.2, 0.1, '#8ff0ff', { e: 1 });
      [-1, 1].forEach(function (k) { [-1, 1].forEach(function (j) { P(b, 'ball', k * 0.2, 0.08 + Math.sin(t * 4 + j + k) * 0.03, j * 0.24, 0.24, 0.1, 0.24, '#e8fbff', { e: 0.8, a: 0.6 }); }); });
    },
    pet_imperial: function (b, t) {
      var h = J(b, 0, 0.85 + Math.sin(t * 2.2) * 0.1, 0), f = Math.sin(t * 5) * 0.45;
      P(h, 'ball', 0, 0, 0, 0.42, 0.44, 0.52, '#ffb000', { e: 0.35 }); P(h, 'ball', 0, -0.05, 0.14, 0.3, 0.3, 0.3, '#fff3c0', { e: 0.4 });
      P(h, 'ball', 0, 0.34, 0.2, 0.32, 0.31, 0.32, '#ffc830', { e: 0.35 }); P(h, 'cone', 0, 0.31, 0.43, 0.11, 0.2, 0.11, '#c2203a', { rx: 1.57 }); eyes(h, 0.1, 0.38, 0.34, 0.07, '#2a0a10');
      for (var c = -2; c <= 2; c++) P(h, 'cone', c * 0.07, 0.56 - Math.abs(c) * 0.03, 0.18, 0.06, 0.22, 0.06, c % 2 ? '#ff3a1a' : '#fff06a', { e: 1, rz: -c * 0.3 });
      [-1, 1].forEach(function (k) { var w = J(h, k * 0.18, 0.08, -0.02, 0, 0, k * f); for (var q = 0; q < 4; q++) P(w, 'ball', k * (0.22 + q * 0.13), 0.06 - q * 0.07, -0.03 * q, 0.42, 0.09, 0.2 - q * 0.02, ['#ffd23f', '#ff8a1a', '#ff3a1a', '#c2203a'][q], { e: 0.7 }); });
      for (var k2 = -2; k2 <= 2; k2++) { seg(h, [0, -0.08, -0.2], [k2 * 0.17, -0.35 + Math.sin(t * 3 + k2) * 0.07, -0.78], 0.09, '#ffb000', null, 'cone'); P(h, 'ball', k2 * 0.17, -0.35 + Math.sin(t * 3 + k2) * 0.07, -0.78, 0.13, 0.13, 0.13, '#ff3a1a', { e: 1 }); }
      P(h, 'ball', 0, 0.1, 0, 1.1, 1.1, 1.1, '#ffb000', { e: 1, a: 0.1 });
    },
    pet_draco_criador: function (b, t) {
      var h = J(b, 0, 0.75 + Math.sin(t * 2) * 0.09, 0), f = Math.sin(t * 4) * 0.4;
      P(h, 'ball', 0, 0, 0, 0.5, 0.46, 0.66, '#17121f'); P(h, 'ball', 0, -0.1, 0.12, 0.36, 0.3, 0.46, '#ffd700', { e: 0.35 });
      seg(h, [0, 0.08, 0.24], [0, 0.36, 0.42], 0.22, '#17121f'); P(h, 'ball', 0, 0.44, 0.47, 0.34, 0.29, 0.36, '#17121f'); P(h, 'ball', 0, 0.39, 0.66, 0.2, 0.15, 0.22, '#2a2238'); eyes(h, 0.12, 0.49, 0.6, 0.075, '#ffb000', 1);
      [-1, 1].forEach(function (k) { P(h, 'cone', k * 0.12, 0.66, 0.38, 0.09, 0.3, 0.09, '#ffd700', { e: 0.5, rx: -0.6, rz: -k * 0.3 }); var w = J(h, k * 0.2, 0.16, -0.05, 0, 0, k * f); seg(w, [0, 0, 0], [k * 0.72, 0.34, -0.08], 0.07, '#ffd700'); for (var q = 0; q < 3; q++) P(w, 'cone', k * (0.2 + q * 0.21), 0.01 + q * 0.09, -0.07, 0.26, 0.42 - q * 0.05, 0.03, '#5a1a7a', { rz: 3.14 + k * 0.2, e: 0.25 }); });
      var ant = [0, -0.02, -0.3]; for (var s = 1; s <= 4; s++) { var p = [Math.sin(t * 2.4 - s * 0.8) * 0.09 * s, -0.02 + s * 0.04, -0.3 - s * 0.17]; seg(h, ant, p, 0.17 - s * 0.03, '#17121f'); P(h, 'cone', p[0], p[1] + 0.09, p[2], 0.06, 0.14, 0.06, '#ffd700', { e: 0.6 }); ant = p; }
    },
    pet_astral: function (b, t) {
      var h = J(b, 0, 0.12 + Math.abs(Math.sin(t * 3)) * 0.06, 0);
      P(h, 'ball', 0, 0.34, 0, 0.36, 0.34, 0.54, '#2a2470', { e: 0.3 }); P(h, 'ball', 0, 0.56, 0.3, 0.34, 0.31, 0.32, '#3a32a0', { e: 0.3 }); P(h, 'cone', 0, 0.51, 0.5, 0.16, 0.22, 0.14, '#dff8ff', { rx: 1.57 }); eyes(h, 0.09, 0.6, 0.44, 0.065, '#6ff6ff', 1);
      [-1, 1].forEach(function (k) { P(h, 'cone', k * 0.12, 0.8, 0.27, 0.13, 0.27, 0.09, '#6ff6ff', { e: 0.7, rz: -k * 0.2 }); P(h, 'cyl', k * 0.12, 0.13, 0.16, 0.09, 0.26, 0.09, '#2a2470'); P(h, 'cyl', k * 0.12, 0.13, -0.16, 0.09, 0.26, 0.09, '#2a2470'); });
      P(h, 'rock', 0, 0.72, 0.42, 0.08, 0.08, 0.08, '#fff6a8', { e: 1 });
      for (var i = 0; i < 9; i++) { var a = (i - 4) * 0.36, v = Math.sin(t * 2.5 + i) * 0.08, fim = [Math.sin(a) * 0.62, 0.62 + Math.cos(a) * 0.3 + v, -0.6]; seg(h, [0, 0.38, -0.24], fim, 0.11, i % 2 ? '#6a4ae0' : '#3ac8e8', null, 'cone'); P(h, 'ball', fim[0], fim[1], fim[2], 0.13, 0.13, 0.13, i % 2 ? '#d07aff' : '#6ff6ff', { e: 1 }); }
    },
    pet_prisma: function (b, t) {
      var h = J(b, 0, 0.1 + Math.abs(Math.sin(t * 3.4)) * 0.07, 0), cores = ['#ff4a5a', '#ff9a2a', '#ffe13a', '#4ade6a', '#3aa8ff', '#a86aff'];
      P(h, 'ball', 0, 0.36, 0, 0.48, 0.42, 0.66, '#f8f4ff', { e: 0.25 }); P(h, 'ball', 0, 0.62, 0.36, 0.4, 0.36, 0.36, '#f8f4ff', { e: 0.25 }); P(h, 'ball', 0, 0.55, 0.54, 0.2, 0.14, 0.12, '#ffffff'); P(h, 'ball', 0, 0.58, 0.6, 0.07, 0.05, 0.04, '#ff7aa8'); eyes(h, 0.1, 0.68, 0.52, 0.07, '#3a1a7a', 0.6);
      for (var i = 0; i < 6; i++) { P(h, 'box', 0, 0.58, 0.24 - i * 0.11, 0.4, 0.05, 0.05, cores[i], { e: 0.8 }); P(h, 'cone', (i - 2.5) * 0.09, 0.85 - Math.abs(i - 2.5) * 0.04, 0.24, 0.09, 0.18, 0.08, cores[i], { e: 0.6, rz: -(i - 2.5) * 0.2 }); }
      [-1, 1].forEach(function (k) { P(h, 'cyl', k * 0.16, 0.13, 0.2, 0.12, 0.26, 0.12, '#f8f4ff'); P(h, 'cyl', k * 0.16, 0.13, -0.2, 0.12, 0.26, 0.12, '#f8f4ff'); });
      var ant = [0, 0.4, -0.3]; for (var s = 0; s < 6; s++) { var p = [Math.sin(t * 3 - s * 0.7) * 0.05 * s, 0.42 + s * 0.08, -0.38 - s * 0.1]; seg(h, ant, p, 0.11, cores[s]); ant = p; }
    },
    pet_baleia: function (b, t) {
      var h = J(b, 0, 0.9 + Math.sin(t * 1.8) * 0.12, 0), f = Math.sin(t * 2.6) * 0.3;
      P(h, 'ball', 0, 0, 0.05, 0.72, 0.56, 0.96, '#3a5ac8'); P(h, 'ball', 0, -0.12, 0.14, 0.6, 0.36, 0.82, '#cfe8ff');
      seg(h, [0, 0, -0.36], [0, 0.14 + f * 0.3, -0.8], 0.28, '#3a5ac8', null, 'cone');
      [-1, 1].forEach(function (k) { P(h, 'ball', k * 0.2, 0.16 + f * 0.4, -0.86, 0.4, 0.07, 0.2, '#5a7ae8', { rz: k * 0.3 }); wing(h, k, [k * 0.32, -0.08, 0.1], f, 0.55, '#3a5ac8', '#6a8af0', null); });
      eyes(h, 0.27, 0.04, 0.39, 0.09, '#0a1030'); [-1, 1].forEach(function (k) { P(h, 'ball', k * 0.34, -0.06, 0.34, 0.11, 0.06, 0.07, '#ff7ab0', { a: 0.7, e: 0.5 }); });
      for (var i = 0; i < 7; i++) { var a = i * 0.9 + t * 0.7; P(h, 'rock', Math.cos(a) * 0.3, 0.29, Math.sin(a) * 0.36, 0.06, 0.06, 0.06, '#fff6a8', { e: 1 }); }
      P(h, 'ball', 0, 0.45 + Math.abs(f) * 0.4, 0.14, 0.12, 0.3, 0.12, '#bdf3ff', { e: 1, a: 0.6 });
    },
    /* pets */
    coelho: function (b, t) { var y = Math.abs(Math.sin(t * 5)) * 0.14, h = J(b, 0, y, 0); P(h, 'ball', 0, 0.26, -0.05, 0.42, 0.38, 0.5, '#fff4f0'); P(h, 'ball', 0, 0.54, 0.18, 0.34, 0.32, 0.32, '#fff4f0'); [-1, 1].forEach(function (k) { P(h, 'ball', k * 0.09, 0.86, 0.14, 0.11, 0.42, 0.08, '#ffc0d0', { rz: -k * 0.2 }); }); eyes(h, 0.08, 0.57, 0.33, 0.06, '#c0305a'); P(h, 'ball', 0, 0.3, -0.32, 0.18, 0.18, 0.18, '#fff'); },
    fagulha: function (b, t) {
      var h = J(b, 0, 0.45 + Math.sin(t * 4) * 0.1, 0);
      P(h, 'ball', 0, 0, 0, 0.34, 0.34, 0.34, '#ff8a2a', { e: 0.9 });
      P(h, 'cone', 0, 0.27, -0.04, 0.22, 0.3 + Math.sin(t * 11) * 0.06, 0.22, '#ffd23f', { e: 1 });
      eyes(h, 0.075, 0.025, 0.162, 0.066, '#3a1204'); fofo(h, 0.12, -0.04, 0.165);
      [-1, 1].forEach(function (k) {
        P(h, 'cone', k * 0.12, 0.22, -0.03, 0.12, 0.2 + Math.sin(t * 9 + k) * 0.05, 0.12, '#ff8a2a', { rz: -k * 0.45, e: 1 });
        P(h, 'ball', k * 0.21, -0.07, 0.03, 0.09, 0.09, 0.09, '#ffb02e', { e: 1 });
      });
      for (var i = 0; i < 3; i++) { var q = (t * 1.3 + i / 3) % 1; P(h, 'ball', Math.sin(i * 2 + t) * 0.12, -0.22 - q * 0.2, -0.05, 0.09 * (1 - q), 0.09 * (1 - q), 0.09 * (1 - q), '#ffd23f', { e: 1, a: 1 - q }); }
      P(h, 'ball', 0, 0, 0, 0.5, 0.5, 0.5, '#ffd23f', { e: 1, a: 0.22 });
    },
    brotinho: function (b, t, w) {
      var s = Math.sin(w) * 0.5;
      [-1, 1].forEach(function (k) { P(J(b, k * 0.1, 0.18, 0, k * s), 'cyl', 0, -0.08, 0, 0.11, 0.18, 0.11, '#7a5230'); });
      P(b, 'ball', 0, 0.38, 0, 0.42, 0.44, 0.4, '#8ad66a');
      [-1, 1].forEach(function (k) { P(b, 'ball', k * 0.16, 0.72, 0, 0.3, 0.06, 0.16, '#3fae4a', { rz: k * 0.5 }); });
      P(b, 'cyl', 0, 0.66, 0, 0.04, 0.16, 0.04, '#3f7a30');
      eyes(b, 0.09, 0.43, 0.19, 0.075, '#12301a'); fofo(b, 0.15, 0.36, 0.195);
      P(b, 'ball', 0, 0.3, 0.12, 0.26, 0.22, 0.18, '#c4f08a');
      [-1, 1].forEach(function (k) { P(b, 'ball', k * 0.24, 0.36, 0.04, 0.17, 0.07, 0.11, '#3fae4a', { rz: -k * (0.5 + s * 0.4) }); });
      for (var p = 0; p < 5; p++) P(b, 'ball', Math.cos(p * 1.256) * 0.07, 0.79 + Math.sin(p * 1.256) * 0.07, 0, 0.09, 0.09, 0.05, '#ff9ac4', { e: 0.3 });
      P(b, 'ball', 0, 0.79, 0.03, 0.065, 0.065, 0.05, '#ffd23f', { e: 0.5 });
    },
    morcegaz: function (b, t) {
      var h = J(b, 0, 0.75 + Math.sin(t * 5) * 0.1, 0), f = Math.sin(t * 13) * 0.6;
      P(h, 'ball', 0, 0, 0, 0.36, 0.36, 0.34, '#6b2f9e');
      [-1, 1].forEach(function (k) {
        var wg = J(h, k * 0.16, 0.04, -0.04, 0, 0, k * f);
        P(wg, 'box', k * 0.24, 0, 0, 0.46, 0.03, 0.26, '#2c1248');
        P(h, 'cone', k * 0.11, 0.24, 0, 0.1, 0.24, 0.08, '#ff5a6e', { rz: -k * 0.3 });
      });
      eyes(h, 0.08, 0.03, 0.17, 0.07, '#ffe94d', 1); [-1, 1].forEach(function (k) { P(h, 'cone', k * 0.05, -0.1, 0.18, 0.04, 0.09, 0.03, '#ffffff', { rx: 3.14 }); P(h, 'ball', k * 0.13, -0.06, 0.17, 0.07, 0.04, 0.03, '#ff5a90', { a: 0.7, e: 0.5 }); });
    },
    cogumelo: function (b, t, w) {
      var s = Math.sin(w) * 0.5;
      [-1, 1].forEach(function (k) { P(J(b, k * 0.11, 0.16, 0, k * s), 'ball', 0, -0.08, 0.03, 0.17, 0.14, 0.2, '#c9a878'); });
      P(b, 'taper', 0, 0.34, 0, 0.36, 0.42, 0.36, '#f4e4c0');
      P(b, 'ball', 0, 0.62, 0, 0.78, 0.4, 0.78, '#d8405a');
      [[0.2, 0.78, 0.18], [-0.22, 0.76, 0.06], [0.04, 0.82, -0.2]].forEach(function (p) { P(b, 'ball', p[0], p[1], p[2], 0.13, 0.07, 0.13, '#ffffff', { e: 0.4 }); });
      eyes(b, 0.08, 0.36, 0.18, 0.065, '#3a1a20'); fofo(b, 0.13, 0.29, 0.19);
    },
    kitsune: function (b, t, w) {
      quadruped(b, '#eef6ff', '#4ab8e8', w, 0.56);
      [-1, 0, 1].forEach(function (k) {
        var tail = J(b, k * 0.1, 0.5, -0.28, -0.8, k * 0.5 + Math.sin(t * 3 + k) * 0.15, 0);
        P(tail, 'ball', 0, 0.1, -0.16, 0.18, 0.2, 0.42, '#eef6ff');
        P(tail, 'ball', 0, 0.14, -0.38, 0.14, 0.14, 0.18, '#7ad7ff', { e: 0.9 });
      });
      P(b, 'ball', 0, 0.84, 0.42, 0.07, 0.07, 0.07, '#7ad7ff', { e: 1 });
    },
    golem_cristal: function (b, t, w) {
      DRAW.golem_pedra(mul(b, trs(0, 0, 0, 0, 0, 0, 0.44)), t, w);
      [[0, 1.05, 0], [-0.22, 0.82, 0], [0.24, 0.78, -0.05]].forEach(function (p, i) { P(b, 'cone', p[0], p[1], p[2], 0.16, 0.38 - i * 0.05, 0.16, '#7ae8ff', { e: 0.8, rz: -p[0] }); });
    },
    grifo: function (b, t, w) {
      var up = J(b, 0, 0.12 + Math.sin(t * 4) * 0.05, 0), f = Math.sin(t * 6) * 0.35;
      quadruped(up, '#d99a3c', '#f6e3b0', w, 0.66);
      P(up, 'ball', 0, 0.64, 0.34, 0.42, 0.42, 0.4, '#fdfaf0');
      P(up, 'cone', 0, 0.55, 0.62, 0.14, 0.24, 0.14, '#ffb02e', { rx: 1.9 });
      [-1, 1].forEach(function (k) {
        wing(up, k, [k * 0.16, 0.54, 0], f, 0.66, '#fdfaf0', '#fdfaf0', ['#d99a3c', '#f6e3b0']);
      });
    },
    cerbero: function (b, t, w) {
      quadruped(b, '#2e2636', '#151018', w, 0.72);
      [-1, 0, 1].forEach(function (k) {
        var hd = J(b, k * 0.27, k ? 0.6 : 0.74, 0.4 + (k ? 0 : 0.06), 0, k * 0.4, 0);
        P(hd, 'ball', 0, 0, 0, 0.27, 0.25, 0.27, '#3a3044');
        P(hd, 'ball', 0, -0.05, 0.15, 0.14, 0.11, 0.17, '#151018');
        [-1, 1].forEach(function (j) { P(hd, 'cone', j * 0.08, 0.15, 0, 0.08, 0.15, 0.06, '#151018'); });
        eyes(hd, 0.065, 0.03, 0.12, 0.055, '#ff3a3a', 1);
      });
      P(b, 'cyl', 0, 0.58, 0.3, 0.5, 0.06, 0.3, '#ff7a2f', { e: 0.6 });
    },
    raiju: function (b, t, w) {
      quadruped(b, '#ffd23f', '#3a3450', w, 0.72);
      for (var i = 0; i < 4; i++) P(b, 'box', 0, 0.63, 0.22 - i * 0.15, 0.3, 0.04, 0.06, '#3a3450');
      [-1, 1].forEach(function (k) { P(b, 'cone', k * 0.2, 0.95, 0.3, 0.07, 0.36, 0.07, '#fff7a0', { e: 1, rz: -k * 0.6 }); });
      for (var j = 0; j < 3; j++) P(b, 'box', Math.sin(t * 9 + j * 2) * 0.4, 0.5 + Math.cos(t * 7 + j) * 0.3, Math.cos(t * 9 + j * 2) * 0.4, 0.04, 0.18, 0.04, '#bff4ff', { e: 1, rz: t * 6 + j });
    },
    leviata: function (b, t) {
      var last = null;
      for (var i = 0; i < 7; i++) {
        var x = Math.sin(t * 3 - i * 0.8) * 0.16, y = 0.42 + Math.sin(t * 2.4 - i * 0.7) * 0.1 + (i < 2 ? 0.25 - i * 0.1 : 0), z = 0.32 - i * 0.17, r = 0.3 - i * 0.028;
        if (last) seg(b, last, [x, y, z], r * 0.95, '#2ab0b0');
        last = [x, y, z];
        P(b, 'ball', x, y, z, r, r, r * 1.2, i % 2 ? '#1f8f9a' : '#35d0c0');
        P(b, 'cone', x, y + r * 0.6, z, 0.04, 0.16, 0.1, '#bff4ff', { e: 0.5 });
      }
      var hd = J(b, Math.sin(t * 3) * 0.16, 0.8 + Math.sin(t * 2.4) * 0.1, 0.42);
      seg(b, [Math.sin(t * 3) * 0.16, 0.67 + Math.sin(t * 2.4) * 0.1, 0.32], [Math.sin(t * 3) * 0.16, 0.8 + Math.sin(t * 2.4) * 0.1, 0.42], 0.24, '#35d0c0');
      P(hd, 'ball', 0, 0, 0.04, 0.34, 0.28, 0.4, '#35d0c0');
      [-1, 1].forEach(function (k) { P(hd, 'box', k * 0.24, 0.04, -0.06, 0.2, 0.18, 0.02, '#bff4ff', { e: 0.6, rz: k * 0.6 }); });
      eyes(hd, 0.09, 0.05, 0.2, 0.065, '#ffe94d', 1); [-1, 1].forEach(function (k) { P(hd, 'cone', k * 0.06, -0.09, 0.2, 0.04, 0.09, 0.03, '#ffffff', { rx: 3.14 }); });
    },
    glacius: function (b, t, w) {
      dragon(mul(b, trs(0, 0.2 + Math.sin(t * 3) * 0.08, 0, 0, 0, 0, 0.78)), '#a8e4ff', '#3a7ac8', w);
      for (var i = 0; i < 3; i++) P(b, 'cone', 0, 0.86, 0.12 - i * 0.18, 0.11, 0.3, 0.11, '#eaffff', { e: 0.8 });
    },
    fenix: function (b, t) {
      var h = J(b, 0, 0.8 + Math.sin(t * 4) * 0.12, 0), f = Math.sin(t * 8) * 0.5;
      P(h, 'ball', 0, 0, 0, 0.34, 0.38, 0.46, '#ff6a2a', { e: 0.5 });
      P(h, 'ball', 0, 0.26, 0.2, 0.26, 0.26, 0.26, '#ffb52e', { e: 0.6 });
      P(h, 'cone', 0, 0.24, 0.4, 0.09, 0.18, 0.09, '#ffe94d', { rx: 1.7 });
      P(h, 'cone', 0, 0.5, 0.14, 0.12, 0.26, 0.12, '#ffe94d', { e: 1, rx: -0.5 });
      eyes(h, 0.07, 0.29, 0.31, 0.05, '#3a0a04');
      [-1, 1].forEach(function (k) {
        wing(h, k, [k * 0.11, 0.05, 0], f, 0.7, '#ff6a2a', '#ff4a2a', ['#ffd23f', '#ff8a2a'], { e: 0.7 });
      });
      for (var i = -1; i <= 1; i++) P(h, 'ball', i * 0.11, -0.14, -0.42 - Math.abs(i) * -0.06, 0.09, 0.07, 0.5, i ? '#ff4a2a' : '#ffd23f', { e: 0.9, ry: i * 0.3 });
    },
    umbra: function (b, t, w) {
      var up = mul(b, trs(0, 0.24 + Math.sin(t * 3) * 0.08, 0, 0, 0, 0, 0.86));
      dragon(up, '#1c1230', '#6b2fc4', w);
      eyes(up, 0.11, 0.66, 0.7, 0.08, '#ff5aff', 1);
      for (var i = 0; i < 5; i++) P(b, 'rock', Math.sin(t * 2 + i * 1.26) * 0.6, 0.5 + Math.sin(t * 3 + i) * 0.2, Math.cos(t * 2 + i * 1.26) * 0.6, 0.11, 0.15, 0.11, '#c95bff', { e: 1 });
    },
    serafim: function (b, t) {
      var h = J(b, 0, 0.62 + Math.sin(t * 3) * 0.1, 0);
      P(h, 'taper', 0, 0, 0, 0.42, 0.62, 0.36, '#fdfaf0', { e: 0.3 });
      P(h, 'ball', 0, 0.48, 0, 0.32, 0.32, 0.3, '#ffe0bd');
      P(h, 'ball', 0, 0.56, -0.04, 0.36, 0.26, 0.34, '#ffd95a');
      eyes(h, 0.066, 0.48, 0.142, 0.052, '#3a2a60'); fofo(h, 0.1, 0.43, 0.14, 0.85);
      P(h, 'cyl', 0, 0.08, 0, 0.38, 0.07, 0.33, '#e9c24a', { e: 0.4 }); P(h, 'box', 0, -0.1, 0.17, 0.08, 0.34, 0.03, '#e9c24a', { e: 0.4 }); P(h, 'ball', 0, 0.09, 0.19, 0.08, 0.08, 0.04, '#7ad7ff', { e: 1 });
      P(h, 'cyl', 0, -0.3, 0, 0.45, 0.04, 0.39, '#e9c24a', { e: 0.4 });
      [-1, 1].forEach(function (k) { seg(h, [k * 0.14, 0.26, 0.03], [k * 0.04, 0.17, 0.2], 0.085, '#fdfaf0', { e: 0.3 }); P(h, 'ball', k * 0.035, 0.17, 0.21, 0.075, 0.085, 0.06, '#ffe0bd'); P(h, 'ball', k * 0.14, 0.45, -0.02, 0.1, 0.3, 0.16, '#ffd95a'); });
      for (var i = 0; i < 8; i++) P(h, 'ball', Math.cos(i * 0.785) * 0.19, 0.78, Math.sin(i * 0.785) * 0.19, 0.08, 0.05, 0.08, '#ffe36b', { e: 1 });
      [-1, 1].forEach(function (k) {
        [0, 1, 2].forEach(function (j) {
          wing(h, k, [k * 0.1, 0.28 - j * 0.14, -0.08], (1 - j) * 0.55 + Math.sin(t * 5 + j) * 0.12, 0.52 - j * 0.08, '#ffe9a0', '#fdfaf0', ['#fdfaf0', '#ffe9a0'], { e: 0.6 });
        });
      });
    },
    solaris: function (b, t, w) {
      var up = mul(b, trs(0, 0.3 + Math.sin(t * 3) * 0.1, 0, 0, 0, 0, 0.92));
      dragon(up, '#ffcf3f', '#ff6a1c', w);
      var halo = J(up, 0, 0.98, 0.3);
      for (var i = 0; i < 10; i++) { var a = i * 0.628 + t; P(halo, 'cone', Math.cos(a) * 0.42, Math.sin(a) * 0.42, -0.1, 0.09, 0.2, 0.05, '#fff3a0', { e: 1, rz: a - 1.57 }); }
      P(b, 'ball', 0, 0.75, 0, 1.3, 1.1, 1.3, '#ffd23f', { e: 1, a: 0.13 });
    },
    pet_nyx: function (b, t) {
      var h = J(b, 0, 0.7 + Math.sin(t * 2.6) * 0.12, 0);
      P(h, 'cone', 0, -0.05, 0, 0.66, 0.78, 0.6, '#221452', { e: 0.2 });
      P(h, 'ball', 0, 0.44, 0, 0.32, 0.32, 0.3, '#d8ccff');
      P(h, 'ball', 0, 0.5, -0.07, 0.44, 0.34, 0.34, '#4a2fa0');
      eyes(h, 0.066, 0.44, 0.147, 0.06, '#2a0a5a'); fofo(h, 0.1, 0.39, 0.145, 0.85);
      [-1, 1].forEach(function (k) {
        P(h, 'ball', k * 0.17, 0.36, -0.04, 0.12, 0.44, 0.2, '#4a2fa0'); P(h, 'ball', k * 0.17, 0.2, 0.06, 0.13, 0.11, 0.13, '#3a2488', { e: 0.3 });
        seg(h, [k * 0.17, 0.2, 0.06], [k * 0.34, 0.08, 0.16], 0.075, '#3a2488', { e: 0.3 }); P(h, 'ball', k * 0.36, 0.07, 0.17, 0.08, 0.08, 0.08, '#d8ccff'); P(h, 'ball', k * 0.36, 0.17, 0.19, 0.075, 0.075, 0.075, '#fff3a0', { e: 1 });
      });
      P(h, 'ball', 0, 0.27, 0.13, 0.09, 0.09, 0.05, '#bff4ff', { e: 1 }); P(h, 'cyl', 0, -0.42, 0, 0.68, 0.045, 0.62, '#bff4ff', { e: 0.8 });
      for (var s = 0; s < 9; s++) { var sy = -0.32 + (s % 4) * 0.13, sr = 0.31 - (sy + 0.42) * 0.36, sa = s * 0.7 - 2.1; P(h, 'ball', Math.sin(sa) * sr, sy, Math.cos(sa) * sr, 0.035, 0.035, 0.02, '#fff3a0', { e: 1 }); }
      [-1, 0, 1].forEach(function (k) { P(h, 'cone', k * 0.11, 0.74 - Math.abs(k) * 0.05, 0, 0.07, 0.22, 0.05, '#bff4ff', { e: 1 }); });
      P(h, 'ball', 0, 0.2, -0.3, 1.0, 1.0, 0.06, '#8f7bff', { e: 1, a: 0.3 });
      for (var i = 0; i < 7; i++) P(b, 'rock', Math.sin(t * 1.6 + i * 0.9) * 0.72, 0.4 + (i % 4) * 0.28, Math.cos(t * 1.6 + i * 0.9) * 0.72, 0.09, 0.12, 0.09, i % 2 ? '#fff3a0' : '#bff4ff', { e: 1 });
    }
  };

  /* ---------- cenário estático ---------- */
  var THEME = {
    vila: { g: ['#58a860', '#86c25a'], path: '#e6c184', sky: '#f7b07c', fog: '#c99aa0', sun: [0.78, 0.6, 0.4], amb: [0.6, 0.64, 0.76], mote: '#ffe58a' },
    floresta: { g: ['#2c8259', '#57a455'], path: '#c89d64', sky: '#4a8088', fog: '#2c5660', sun: [0.72, 0.62, 0.4], amb: [0.52, 0.66, 0.76], mote: '#c8ff9a' },
    caverna: { g: ['#55506e', '#6d6486'], path: '#a3866a', sky: '#120f1e', fog: '#1a1530', sun: [0.42, 0.38, 0.5], amb: [0.54, 0.56, 0.78], mote: '#7fe9ff' },
    vulcao: { g: ['#533538', '#73453e'], path: '#8e7b78', sky: '#3a0f12', fog: '#4a1a1c', sun: [0.82, 0.46, 0.3], amb: [0.62, 0.52, 0.6], mote: '#ff8a3c' },
    castelo: { g: ['#565884', '#706c98'], path: '#a3445e', sky: '#17132f', fog: '#221b44', sun: [0.55, 0.46, 0.62], amb: [0.56, 0.56, 0.82], mote: '#ffd27a' },
    campos: { g: ['#a9b84e', '#dcc45a'], path: '#c2875a', sky: '#ffc48a', fog: '#e3a67e', sun: [0.8, 0.62, 0.36], amb: [0.64, 0.62, 0.72], mote: '#fff0a0' },
    praia: { g: ['#ecd49c', '#dcb878'], path: '#c48e5c', sky: '#74c4e0', fog: '#9ccfe0', sun: [0.74, 0.62, 0.44], amb: [0.64, 0.7, 0.82], mote: '#ffffff' },
    pantano: { g: ['#4a6440', '#72803f'], path: '#8d6c54', sky: '#56684a', fog: '#4a5f50', sun: [0.56, 0.58, 0.32], amb: [0.54, 0.64, 0.64], mote: '#c8ff5a' },
    neve: { g: ['#f4f8ff', '#cfdff6'], path: '#c2ab98', sky: '#93acd8', fog: '#b6c9e8', sun: [0.52, 0.43, 0.32], amb: [0.48, 0.58, 0.8], mote: '#ffffff' },
    torre: { g: ['#342f52', '#453a62'], path: '#2f7a66', sky: '#05140f', fog: '#0c2a22', sun: [0.34, 0.62, 0.46], amb: [0.52, 0.58, 0.72], mote: '#5affb0' },
    montanha: G.mountain ? G.mountain.theme : null,
    arena: { g: ['#d6b77c', '#cdae72'], path: '#b9925a', sky: '#1c1a3a', fog: '#2a2550', sun: [0.7, 0.6, 0.5], amb: [0.65, 0.62, 0.75], mote: '#ffe58a' }
  };
  function rnd(x, y, s) { var v = Math.sin(x * 127.1 + y * 311.7 + (s || 0) * 74.7) * 43758.5453; return v - Math.floor(v); }
  function tint(h, k) { var c = color(h); return [c[0] * k, c[1] * k, c[2] * k]; }
  var ROOFS = ['#c4483c', '#3f6fb8', '#c47a2c', '#7a4fa8', '#2f9a62', '#b8456f'];

  /* cada região tem as suas coisas no chão e no horizonte */
  function biome(d, id, x, y, t, out) {
    var r = rnd(x, y, 51), cx = x + 0.25 + rnd(x, y, 52) * 0.5, cz = y + 0.25 + rnd(x, y, 53) * 0.5, a = rnd(x, y, 54) * 6.3, i;
    function cone(px, py, pz, r0, r1, h, col, n) { frustum(d, px, py, pz, r0, r1, h, n || 6, color(col), a); }
    function bx(px, py, pz, w, h, l, col) { box(d, px - w / 2, py, pz - l / 2, px + w / 2, py + h, pz + l / 2, color(col)); }
    if (out || (t !== '.' && t !== ',') || r < 0.9) return;
    var v = rnd(x, y, 55);
    if (id === 'campos') {
      if (v < 0.25) { cone(cx, 0, cz, 0.3, 0.3, 0.3, '#e0b84a', 9); cone(cx, 0.3, cz, 0.3, 0.02, 0.18, '#c99a32', 9); }
      else for (i = 0; i < 9; i++) { var wx = cx + Math.cos(i * 0.7) * 0.22 * (i % 3) / 2, wz = cz + Math.sin(i * 0.7) * 0.18 * (i % 3) / 2; cone(wx, 0, wz, 0.018, 0.012, 0.28, '#c9a23a', 3); cone(wx, 0.26, wz, 0.045, 0.01, 0.13, '#ffd75a', 6); }
    } else if (id === 'praia' || id === 'ilha') {
      if (v < 0.18) { for (i = 0; i < 4; i++) cone(cx + Math.sin(i * 0.3) * 0.06 * i, i * 0.28, cz, 0.09 - i * 0.008, 0.07 - i * 0.008, 0.3, '#9a7442'); for (i = 0; i < 6; i++) { var an = i * 1.047; tri(d, [cx + 0.1, 1.18, cz], [cx + Math.cos(an) * 0.75 + 0.1, 0.98, cz + Math.sin(an) * 0.75], [cx + Math.cos(an + 0.5) * 0.4 + 0.1, 1.22, cz + Math.sin(an + 0.5) * 0.4], color(i % 2 ? '#2f9a52' : '#3fae5a')); } }
      else if (v < 0.55 && id === 'ilha') for (i = 0; i < 4; i++) cone(cx + (i - 1.5) * 0.11, 0, cz + (i % 2) * 0.12, 0.06, 0.02, 0.22 + (i % 3) * 0.1, ['#ff6a8a', '#ff9a5a', '#c86aff', '#4ad8d0'][i], 5);
      else if (v < 0.75) cone(cx, 0.005, cz, 0.16, 0.02, 0.05, '#ff7a5a', 5);
      else cone(cx, 0.005, cz, 0.1, 0.03, 0.08, '#fff0e0', 7);
    } else if (id === 'floresta') {
      if (v < 0.45) for (i = 0; i < 3; i++) { var mx = cx + (i - 1) * 0.17, mz = cz + (i % 2) * 0.13; cone(mx, 0, mz, 0.035, 0.03, 0.1 + i * 0.03, '#f4e4c0'); cone(mx, 0.1 + i * 0.03, mz, 0.11, 0.01, 0.09, i === 1 ? '#c86aff' : '#d8405a', 8); }
      else if (v < 0.7) { bx(cx, 0, cz, 0.85, 0.18, 0.2, '#6a4426'); bx(cx + 0.43, 0.02, cz, 0.04, 0.14, 0.16, '#c9a878'); }
      else for (i = 0; i < 6; i++) tri(d, [cx, 0, cz], [cx + Math.cos(i) * 0.36, 0.2, cz + Math.sin(i) * 0.36], [cx + Math.cos(i + 0.4) * 0.2, 0.05, cz + Math.sin(i + 0.4) * 0.2], color('#3f9a4a'));
    } else if (id === 'pantano') {
      if (v < 0.5) for (i = 0; i < 6; i++) { var rx = x + rnd(x, y, 60 + i), rz = y + rnd(x, y, 70 + i); cone(rx, 0, rz, 0.02, 0.015, 0.45, '#6a7a3a', 4); if (i % 2) cone(rx, 0.4, rz, 0.04, 0.035, 0.14, '#6a4426'); }
      else if (v < 0.75) { cone(cx, 0, cz, 0.1, 0.05, 0.8, '#4a3a30'); bx(cx + 0.2, 0.55, cz, 0.42, 0.05, 0.05, '#4a3a30'); bx(cx - 0.16, 0.4, cz, 0.3, 0.05, 0.05, '#4a3a30'); }
      else { cone(cx, 0, cz, 0.12, 0.1, 0.12, '#e8e0c8'); cone(cx - 0.05, 0.05, cz + 0.11, 0.03, 0.03, 0.02, '#1a1410'); cone(cx + 0.05, 0.05, cz + 0.11, 0.03, 0.03, 0.02, '#1a1410'); }
    } else if (id === 'caverna') {
      if (v < 0.6) for (i = 0; i < 3; i++) cone(cx + (i - 1) * 0.18, 0, cz + (i % 2) * 0.14, 0.1, 0, 0.25 + rnd(x, y, 60 + i) * 0.4, '#7a7290', 5);
      else { for (i = 0; i < 3; i++) cone(cx + (i - 1) * 0.12, 0, cz, 0.07, 0, 0.2 + (i === 1 ? 0.22 : 0), v < 0.8 ? '#59e0ff' : '#d26bff', 5); decor.push({ x: cx, z: cz, c: v < 0.8 ? '#7fe9ff' : '#d29bff' }); }
    } else if (id === 'neve') {
      if (v < 0.5) { cone(cx, 0, cz, 0.36, 0.18, 0.14, '#ffffff', 9); cone(cx, 0.14, cz, 0.18, 0, 0.1, '#f4f8ff', 9); }
      else for (i = 0; i < 3; i++) cone(cx + (i - 1) * 0.16, 0, cz + (i % 2) * 0.12, 0.09, 0, 0.3 + (i === 1 ? 0.3 : 0), '#bfe8ff', 4);
    } else if (id === 'vulcao') {
      if (v < 0.55) for (i = 0; i < 3; i++) cone(cx + (i - 1) * 0.16, 0, cz + (i % 2) * 0.12, 0.11, 0, 0.28 + (i === 1 ? 0.35 : 0), '#2a1a22', 4);
      else { for (i = 0; i < 4; i++) bx(x + 0.15 + i * 0.22, 0.002, cz + Math.sin(i * 2) * 0.14, 0.26, 0.012, 0.07, '#ff7a1c'); if (v > 0.85) decor.push({ x: cx, z: cz, c: '#ffb02e' }); }
    } else if (id === 'castelo') {
      if (v < 0.5) { var ph = 0.35 + rnd(x, y, 56) * 0.8; bx(cx, 0, cz, 0.42, 0.1, 0.42, '#8a86ac'); cone(cx, 0.1, cz, 0.14, 0.14, ph, '#a8a4c8', 8); if (ph > 0.9) bx(cx, ph + 0.1, cz, 0.38, 0.1, 0.38, '#8a86ac'); }
      else if (v < 0.75) { cone(cx, 0, cz, 0.03, 0.03, 1.2, '#4a3728'); bx(cx + 0.2, 0.62, cz, 0.36, 0.5, 0.03, '#9a2a4a'); bx(cx + 0.2, 0.78, cz + 0.02, 0.14, 0.14, 0.02, '#ffc83d'); }
      else for (i = 0; i < 5; i++) bx(x + rnd(x, y, 60 + i), 0, y + rnd(x, y, 70 + i), 0.18, 0.08 + i * 0.02, 0.14, '#7a769a');
    } else if (id === 'torre') {
      if (v < 0.5) for (i = 0; i < 3; i++) cone(cx + (i - 1) * 0.18, 0, cz, 0.09, 0, 0.45 + (i === 1 ? 0.4 : 0), '#14101c', 4);
      else { for (i = 0; i < 8; i++) bx(cx + Math.cos(i * 0.785) * 0.34, 0.002, cz + Math.sin(i * 0.785) * 0.34, 0.1, 0.014, 0.1, '#3fffb0'); if (v > 0.85) decor.push({ x: cx, z: cz, c: '#5affb0' }); }
    } else if (id === 'deserto') {
      if (v < 0.4) { cone(cx, 0, cz, 0.13, 0.12, 0.85, '#3f8a4a', 8); cone(cx, 0.85, cz, 0.12, 0, 0.1, '#3f8a4a', 8); bx(cx + 0.19, 0.35, cz, 0.2, 0.1, 0.1, '#3f8a4a'); cone(cx + 0.29, 0.35, cz, 0.07, 0.06, 0.32, '#4f9a52'); bx(cx - 0.19, 0.48, cz, 0.2, 0.09, 0.09, '#3f8a4a'); cone(cx - 0.29, 0.48, cz, 0.06, 0.05, 0.24, '#4f9a52'); cone(cx, 0.94, cz, 0.06, 0, 0.09, '#ff6a8a'); }
      else if (v < 0.65) { for (i = 0; i < 4; i++) { bx(cx - 0.24 + i * 0.16, 0.02, cz, 0.05, 0.05, 0.4, '#f4ecd8'); } bx(cx, 0.04, cz, 0.6, 0.05, 0.06, '#f4ecd8'); cone(cx + 0.38, 0, cz, 0.12, 0.08, 0.16, '#f4ecd8'); }
      else cone(cx, 0, cz, 0.55, 0.05, 0.16, '#efca7e', 12);
    } else if (id === 'cristalia') {
      var cc = ['#7ae8ff', '#c070ff', '#ff6ad0', '#8affc0'][Math.floor(rnd(x, y, 57) * 4)];
      for (i = 0; i < 4; i++) cone(cx + Math.cos(i * 1.7) * 0.16, 0, cz + Math.sin(i * 1.7) * 0.16, 0.09, 0, 0.3 + rnd(x, y, 60 + i) * 0.6, cc, 5);
      if (v > 0.8) decor.push({ x: cx, z: cz, c: cc });
    } else if (id === 'ceu') {
      if (v < 0.45) { bx(cx, 0, cz, 0.4, 0.12, 0.4, '#ffffff'); cone(cx, 0.12, cz, 0.12, 0.12, 0.7, '#f4f0e4', 9); bx(cx, 0.82, cz, 0.36, 0.1, 0.36, '#ffe9a0'); }
      else for (i = 0; i < 5; i++) cone(cx + (i - 2) * 0.16, 0, cz + Math.sin(i * 2) * 0.1, 0.2, 0.06, 0.14 + (i === 2 ? 0.1 : 0), '#ffffff', 8);
    } else if (id === 'abismo') {
      if (v < 0.5) for (i = 0; i < 4; i++) cone(cx + Math.sin(i * 0.9) * 0.1 * i, i * 0.2, cz, 0.12 - i * 0.025, 0.095 - i * 0.025, 0.22, '#5a1a6a', 5);
      else { cone(cx, 0, cz, 0.24, 0.16, 0.08, '#3a0a4a', 9); cone(cx, 0.08, cz, 0.1, 0.04, 0.06, '#ffd23f', 8); if (v > 0.8) decor.push({ x: cx, z: cz, c: '#ff6ad0' }); }
    } else if (id === 'montanha') {
      if (v < 0.35) { cone(cx, 0, cz, 0.3, 0.16, 0.22, '#8a8078', 6); cone(cx + 0.05, 0.22, cz, 0.15, 0.07, 0.16, '#9a9088', 6); cone(cx + 0.02, 0.38, cz, 0.08, 0, 0.14, '#b0a69c', 5); }
      else if (v < 0.6) { cone(cx, 0, cz, 0.025, 0.02, 0.8, '#5a4030'); tri(d, [cx, 0.8, cz], [cx + 0.42, 0.68, cz], [cx, 0.56, cz], color(v < 0.48 ? '#e0502e' : '#ffd23f')); tri(d, [cx, 0.56, cz], [cx + 0.42, 0.68, cz], [cx, 0.8, cz], color(v < 0.48 ? '#e0502e' : '#ffd23f')); }
      else { cone(cx, 0.002, cz, 0.42, 0.3, 0.03, '#f4f8ff', 8); }
    }
  }
  /* montanhas, pirâmides, nuvens... além das bordas do mapa */
  function backdrop(d, id, map) {
    var far = { neve: ['#8fa4c4', '#ffffff', 4.5], montanha: ['#6a6660', '#ffffff', 6], vulcao: ['#3a2224', '#ff6a1c', 5], deserto: ['#d8a860', '#f0d890', 4], torre: ['#141022', '#3fffb0', 5], abismo: ['#180a2a', '#ff6ad0', 5], ceu: ['#e8f0ff', '#ffffff', 2] }[id];
    if (id === 'montanha') return; /* as montanhas em volta são o próprio terreno */
    if (!far || map.lair) return;
    for (var i = 0; i < 16; i++) {
      var x = -6 + rnd(i, 1, 80) * (map.w + 12), z = i % 3 === 0 ? (i % 2 ? -7 : map.h + 7) : -6 - rnd(i, 3, 81) * 5;
      if (i % 5 === 4) { x = i % 2 ? -7 : map.w + 7; z = rnd(i, 2, 82) * map.h; }
      var h = far[2] * (0.6 + rnd(i, 4, 83) * 0.7), n = id === 'deserto' ? 4 : 7, w = h * (id === 'deserto' ? 0.85 : 0.7);
      if (id === 'ceu') { for (var c = 0; c < 4; c++) frustum(d, x + c * 1.1, -0.4 + (c % 2) * 0.3, z, 1.2, 0.3, 0.9, 9, color(far[0]), c); continue; }
      frustum(d, x, 0, z, w, w * 0.28, h * 0.72, n, color(far[0]), i);
      frustum(d, x, h * 0.72, z, w * 0.28, 0, h * 0.28, n, color(far[1]), i);
    }
  }

  /* montanhas: onde não se anda, o próprio chão sobe e forma encostas ligadas, com neve no alto */
  var PAD = 13;
  function relevoRocha(map) {
    var x0 = -PAD, y0 = -PAD, w = map.w + PAD * 2 + 1, h = map.h + PAD * 2 + 1, dist = [], alt = [], fila = [];
    function livre(x, y) { if (x < 0 || y < 0 || x >= map.w || y >= map.h) return false; var t = map.tiles[y][x]; return t !== '#' && t !== 'R'; }
    function idx(x, y) { return (y - y0) * w + (x - x0); }
    var x, y, i;
    for (y = y0; y < y0 + h; y++) for (x = x0; x < x0 + w; x++) {
      if (livre(x, y) || livre(x - 1, y) || livre(x, y - 1) || livre(x - 1, y - 1)) { dist[idx(x, y)] = 0; fila.push([x, y]); }
    }
    for (i = 0; i < fila.length; i++) for (var oy = -1; oy < 2; oy++) for (var ox = -1; ox < 2; ox++) {
      var nx = fila[i][0] + ox, ny = fila[i][1] + oy;
      if (nx < x0 || ny < y0 || nx >= x0 + w || ny >= y0 + h || dist[idx(nx, ny)] != null) continue;
      dist[idx(nx, ny)] = dist[idx(fila[i][0], fila[i][1])] + 1;
      fila.push([nx, ny]);
    }
    /* quem está ao sul de um caminho fica baixo, para não tampar o herói */
    function teto(x, y) {
      for (var k = 0; k <= 9; k++) if (livre(x, y - k) || livre(x - 1, y - k) || livre(x - 2, y - k) || livre(x + 1, y - k)) return 0.5 + k * 0.65;
      return 99;
    }
    for (y = y0; y < y0 + h; y++) for (x = x0; x < x0 + w; x++) {
      var dd = dist[idx(x, y)] || 0, v = 0;
      if (dd) {
        v = Math.pow(Math.min(dd, 4), 0.85) * 2.5 + (rnd(x, y, 51) - 0.4) * 1.8;
        (map.peaks || []).forEach(function (p) { v += Math.max(0, 1 - Math.hypot(x - p[0], y - p[1]) / 3) * 3; });
        /* atrás do mapa só morros baixos: o horizonte é das montanhas grandes */
        if (!map.lair && y < 0) v = Math.min(v, Math.max(0.5, 1.8 + y * 0.3) + rnd(x, y, 59) * 0.7);
        v = Math.max(0.35, Math.min(v, teto(x, y)));
      }
      alt[idx(x, y)] = v;
    }
    function corner(x, y) {
      var v = alt[idx(x, y)] || 0, j = v ? 0.28 : 0;
      return [x + (rnd(x, y, 52) - 0.5) * 2 * j, v, y + (rnd(x, y, 53) - 0.5) * 2 * j];
    }
    function paint(o, a, b, c) {
      var m = (a[1] + b[1] + c[1]) / 3, up = Math.max(a[1], b[1], c[1]) - Math.min(a[1], b[1], c[1]);
      var k = 0.92 + rnd(Math.round((a[0] + b[0] + c[0]) * 3), Math.round((a[2] + b[2] + c[2]) * 3), 54) * 0.16;
      var col = m > 3.8 ? (up > 2.6 ? '#cdd8ee' : '#f7faff') : m > 2.9 ? (k > 0.98 ? '#eef3fd' : '#a7a0a6') : m > 1.9 ? (up > 1.4 ? '#857465' : '#a2958a') : m > 0.8 ? (up > 1 ? '#8b7a62' : '#8f9268') : '#7f9860';
      tri(o, a, b, c, tint(col, k));
    }
    /* montanha grande do horizonte: base larga, ombro irregular e cume com neve */
    function cume(o, cx, cz, raio, alto, s) {
      var n = 9, base = [], meio = [], topo = [cx + (rnd(s, 1, 60) - 0.5) * raio * 0.3, alto - REL[0], cz];
      for (var i = 0; i < n; i++) {
        var an = i / n * Math.PI * 2, r1 = raio * (0.85 + rnd(s, i, 61) * 0.35), r2 = raio * (0.36 + rnd(s, i, 62) * 0.2);
        base.push([cx + Math.cos(an) * r1, -REL[0], cz + Math.sin(an) * r1 * 0.7]);
        meio.push([cx + Math.cos(an + 0.3) * r2, -REL[0] + alto * (0.42 + rnd(s, i, 63) * 0.24), cz + Math.sin(an + 0.3) * r2 * 0.7]);
      }
      for (var j = 0; j < n; j++) {
        var q = (j + 1) % n, k = 0.88 + rnd(s, j, 64) * 0.24;
        tri(o, base[j], meio[j], base[q], tint('#77708a', k));
        tri(o, base[q], meio[j], meio[q], tint('#8d8598', k));
        tri(o, meio[j], topo, meio[q], tint('#f4f8ff', 0.88 + rnd(s, j, 65) * 0.14));
      }
    }
    return {
      horizonte: function (o) {
        [[-0.1, -7, 7, 6], [0.15, -9, 8, 7.5], [0.38, -7, 6, 5.5], [0.6, -10, 9, 8], [0.84, -7, 6, 6], [1.08, -9, 8, 7]].forEach(function (p, i) {
          cume(o, map.w * p[0], p[1], p[2], p[3], i + 3);
        });
      },
      tile: function (o, x, y) {
        var a = corner(x, y + 1), b = corner(x + 1, y + 1), c = corner(x + 1, y), e = corner(x, y);
        var meio = [x + 0.5 + (rnd(x, y, 55) - 0.5) * 0.4, (a[1] + b[1] + c[1] + e[1]) / 4, y + 0.5 + (rnd(x, y, 56) - 0.5) * 0.4];
        /* cada pedaço ganha uma crista no meio; mais baixa quando há caminho logo atrás */
        meio[1] += Math.min(0.75, teto(x, y) * 0.6) * (0.4 + rnd(x, y, 57));
        paint(o, a, b, meio); paint(o, b, c, meio); paint(o, c, e, meio); paint(o, e, a, meio);
        /* pinheiros nas partes baixas da encosta */
        if (rnd(x, y, 58) > 0.89 && meio[1] > 0.6 && meio[1] < 3 && !livre(x, y - 1) && !livre(x, y - 2) && !livre(x, y - 3)) [0, 1, 2].forEach(function (i) {
          frustum(o, meio[0], meio[1] - 0.2 + i * 0.34, meio[2], 0.5 - i * 0.12, 0, 0.62, 6, tint('#2f6a4a', 0.9 + i * 0.14), i);
        });
      }
    };
  }

  function build(id) {
    var map = G.data.maps[id], lairId = id, d = [];
    id = map.theme || id;
    var th = THEME[id] || THEME.vila;
    var antes = REL;
    REL = id === 'montanha' ? relevo(map) : [0, 0, 0, 0];
    decor = [];
    var houses = map.houses.map(function (h, i) { return h.concat(ROOFS[i % ROOFS.length]); });
    function house(x, y) { return houses.some(function (h) { return x >= h[0] && x < h[0] + h[2] && y >= h[1] && y < h[1] + h[3]; }); }
    var serra = id === 'montanha' ? relevoRocha(map) : null, borda = serra ? PAD - 1 : 4;
    function terra(x, y) {
      var c = x < 0 || y < 0 || x >= map.w || y >= map.h ? map.tiles[0][0] : map.tiles[y][x];
      return c !== '~' && c !== 'L' && c !== 'w' && c !== 'p';
    }
    function tile(x, y) { return x < 0 || y < 0 || x >= map.w || y >= map.h ? map.tiles[0][0] : map.tiles[y][x]; }
    var cantos = {};
    function canto2(cx, cy) {
      var k = cx + ':' + cy;
      if (cantos[k]) return cantos[k];
      var viz = [tile(cx - 1, cy - 1), tile(cx, cy - 1), tile(cx - 1, cy), tile(cx, cy)];
      var trilha = 0, sombra = 0, terraN = 0;
      viz.forEach(function (c) { if (c === 'd') trilha++; if (c === '#' || c === 'T' || c === 'R') sombra++; if (c !== '~' && c !== 'L' && c !== 'w' && c !== 'p') terraN++; });
      var n = ruido(cx * 0.21, cy * 0.21) * 0.75 + ruido(cx * 0.8, cy * 0.8) * 0.25;
      var c = mistura(color(th.g[0]), color(th.g[1]), Math.max(0, Math.min(1, (n - 0.5) * 2.2 + 0.5)));
      var p = trilha / 4;
      if (p > 0) c = mistura(c, tint(th.path, 0.94 + ruido(cx * 0.6, cy * 0.6) * 0.12), Math.min(1, p * p * (3 - 2 * p) * 1.15));
      var escuro = 1 - sombra * 0.075;
      var mar = map.tiles[0][0] !== 'L';
      return (cantos[k] = { g: [c[0] * escuro, c[1] * escuro, c[2] * escuro * (sombra ? 1.05 : 1)], terra: terraN });
    }
    function agua(cx, cy, lava) {
      var t = canto2(cx, cy).terra;
      if (map.nuvens) return mistura(color('#cfe4ff'), color('#ffffff'), ruido(cx * 0.23, cy * 0.23));
      if (lava) return mistura(color('#ff5a14'), color('#ffc23a'), Math.min(1, t / 3 + ruido(cx * 0.5, cy * 0.5) * 0.3));
      return t ? mistura(color('#3fb4d8'), color('#a4ecdf'), Math.min(1, t / 3)) : mistura(color('#2486c4'), color('#35a2d6'), ruido(cx * 0.19, cy * 0.19));
    }
    var noAr = map.nuvens || id === 'ceu'; /* lá em cima o "mar" é céu aberto com nuvens */
    function nuvem(cx, cy, cz, t, giro) {
      [[0, 0, 0, 1], [0.75, -0.08, 0.15, 0.7], [-0.7, -0.1, -0.1, 0.66], [0.15, 0.2, -0.45, 0.6]].forEach(function (n, i) {
        bolha(d, cx + n[0] * t, cy + n[1] * t, cz + n[2] * t, t * n[3], t * n[3] * 0.55, t * n[3] * 0.8, i % 2 ? '#eef5ff' : '#ffffff', giro + i, 0, false, 7, 4);
      });
    }
    /* o mar (ou o chão) continua até sumir na névoa, para não aparecer o vazio na beirada */
    if (!serra) {
      var fora = map.tiles[0][0], mar = fora === '~' || fora === 'L', yf = mar && noAr ? -5 : -0.3, L = 60;
      var cf = mar ? color(fora === 'L' ? '#ff6a1c' : noAr ? '#7db8f0' : '#2b92cb') : tint(th.g[0], 0.72), wf = mar ? (fora === 'L' ? 2 : noAr ? 0 : 1) : 0;
      for (var fy = -L; fy < map.h + L; fy += 10) for (var fx2 = -L; fx2 < map.w + L; fx2 += 10)
        quad(d, [fx2, yf, fy + 10], [fx2 + 10, yf, fy + 10], [fx2 + 10, yf, fy], [fx2, yf, fy], cf, wf);
    }
    if (!serra && noAr && map.tiles[0][0] === '~')
      for (var ny = -24; ny < map.h + 24; ny += 7) for (var nx = -24; nx < map.w + 24; nx += 7)
        if (nx < -borda || nx > map.w + borda || ny < -borda || ny > map.h + borda) nuvem(nx + rnd(nx, ny, 91) * 4, -3, ny + rnd(nx, ny, 92) * 4, 1.6 + rnd(nx, ny, 93), nx);
    var linhas = [];
    for (var y = -borda; y < map.h + borda; y++) for (var x = -borda; x < map.w + borda; x++) {
      if (x === -borda) linhas.push(d.length / 10); /* onde começa cada fileira, para desenhar só o que aparece */
      var out = x < 0 || y < 0 || x >= map.w || y >= map.h;
      var t = out ? map.tiles[0][0] : map.tiles[y][x], r = rnd(x, y), k = 0.975 + r * 0.05;
            if (t === '~' || t === 'L') {
        var lava = t === 'L';
        chao(d, x, y, -0.18, [agua(x, y + 1, lava), agua(x + 1, y + 1, lava), agua(x + 1, y, lava), agua(x, y, lava)], lava ? 2 : 1);
        /* barranco só onde a água encosta na terra (senão a água ficava riscada) */
        if (terra(x, y - 1)) quad(d, [x, -0.18, y], [x + 1, -0.18, y], [x + 1, 0, y], [x, 0, y], tint(th.g[0], 0.6));
        if (terra(x, y + 1)) quad(d, [x + 1, -0.18, y + 1], [x, -0.18, y + 1], [x, 0, y + 1], [x + 1, 0, y + 1], tint(th.g[0], 0.6));
        if (terra(x - 1, y)) quad(d, [x, -0.18, y + 1], [x, -0.18, y], [x, 0, y], [x, 0, y + 1], tint(th.g[0], 0.55));
        if (terra(x + 1, y)) quad(d, [x + 1, -0.18, y], [x + 1, -0.18, y + 1], [x + 1, 0, y + 1], [x + 1, 0, y], tint(th.g[0], 0.55));
        if (lava && r > 0.8) decor.push({ x: x + 0.5, z: y + 0.5, c: '#ff9a3c' });
        if (!lava && !map.nuvens) {
          /* espuma: duas faixas claras onde a água encosta na terra */
          [[0, -1], [0, 1], [-1, 0], [1, 0]].forEach(function (v) {
            if (!terra(x + v[0], y + v[1])) return;
            [[0.02, 0.13, '#f2ffff'], [0.22, 0.28, '#a8e8ee']].forEach(function (fx) {
              var a = fx[0], b = fx[1];
              var x0 = v[0] < 0 ? x + a : v[0] > 0 ? x + 1 - b : x, x1 = v[0] < 0 ? x + b : v[0] > 0 ? x + 1 - a : x + 1;
              var z0 = v[1] < 0 ? y + a : v[1] > 0 ? y + 1 - b : y, z1 = v[1] < 0 ? y + b : v[1] > 0 ? y + 1 - a : y + 1;
              quad(d, [x0, -0.172, z1], [x1, -0.172, z1], [x1, -0.172, z0], [x0, -0.172, z0], color(fx[2]), 1);
            });
          });
          /* vitórias-régias nas águas paradas */
          if ((id === 'floresta' || id === 'pantano' || id === 'vila') && rnd(x, y, 77) > 0.82) {
            var lx = x + 0.3 + rnd(x, y, 78) * 0.4, lz = y + 0.3 + rnd(x, y, 79) * 0.4;
            frustum(d, lx, -0.17, lz, 0.19, 0.19, 0.02, 9, color('#4fbf62'));
            if (rnd(x, y, 80) > 0.6) bolha(d, lx, -0.11, lz, 0.07, 0.05, 0.07, '#ff9ac4', r * 6, 0, false, 6, 3);
          }
        }
        continue;
      }
      if (noAr && (t === '~' || t === 'w' || t === 'p')) {
        /* sem chão: paredão de pedra nas ilhas e nuvens lá embaixo */
        [[0, -1, x, y, x + 1, y], [0, 1, x + 1, y + 1, x, y + 1], [-1, 0, x, y + 1, x, y], [1, 0, x + 1, y, x + 1, y + 1]].forEach(function (v) {
          if (terra(x + v[0], y + v[1])) quad(d, [v[2], -2.2, v[3]], [v[4], -2.2, v[5]], [v[4], 0, v[5]], [v[2], 0, v[3]], color(v[1] ? '#8f9ac4' : '#7c86b0'));
        });
        if (r > 0.82) nuvem(x + 0.5, -2.6 - rnd(x, y, 94) * 1.4, y + 0.5, 0.7 + rnd(x, y, 95) * 0.8, r * 6);
        if (t === 'p') {
          for (var pb = 0; pb < 3; pb++) box(d, x + pb / 3 + 0.02, -0.14, y, x + (pb + 1) / 3 - 0.02, 0.05, y + 1, tint((x + pb) % 2 ? '#a5784a' : '#8d6238', k));
          if (tile(x, y - 1) !== 'p' && x % 2 === 0) box(d, x + 0.4, -0.2, y - 0.12, x + 0.6, 0.55, y + 0.08, color('#5a3c24'));
          if (tile(x, y + 1) !== 'p' && x % 2 === 0) box(d, x + 0.4, -0.2, y + 0.92, x + 0.6, 0.32, y + 1.12, color('#5a3c24'));
        }
        continue;
      }
      if (t === 'w' || t === 'p') {
        var fogo = map.tiles[0][0] === 'L';
        chao(d, x, y, -0.18, [agua(x, y + 1, fogo), agua(x + 1, y + 1, fogo), agua(x + 1, y, fogo), agua(x, y, fogo)], fogo ? 2 : 1);
        if (t === 'p') {
          for (var tb = 0; tb < 3; tb++) box(d, x + tb / 3 + 0.02, -0.02, y, x + (tb + 1) / 3 - 0.02, 0.05, y + 1, tint((x + tb) % 2 ? '#a5784a' : '#8d6238', k));
          if (tile(x, y - 1) !== 'p' && x % 2 === 0) box(d, x + 0.4, -0.2, y - 0.12, x + 0.6, 0.55, y + 0.08, color('#5a3c24'));
          if (tile(x, y + 1) !== 'p' && x % 2 === 0) box(d, x + 0.4, -0.2, y + 0.92, x + 0.6, 0.32, y + 1.12, color('#5a3c24'));
        }
        continue;
      }
      if (serra && (out || t === '#' || t === 'R')) { serra.tile(d, x, y); continue; }
      chaoSombra(d, map, x, y, [canto2(x, y + 1).g, canto2(x + 1, y + 1).g, canto2(x + 1, y).g, canto2(x, y).g]);
      biome(d, id, x, y, t, out);
      var v0 = d.length;
      if (!out && (t === '.' || t === ',')) {
        /* moitas de capim: folhas juntas e abertas em leque */
        if (rnd(x, y, 21) > 0.8) {
          var gx = x + 0.2 + rnd(x, y, 22) * 0.6, gz = y + 0.2 + rnd(x, y, 23) * 0.6, gc = tint(th.g[0], 1.12);
          for (var g3 = 0; g3 < 5; g3++) {
            var ab = (g3 - 2) * 0.09, alt = 0.19 - Math.abs(g3 - 2) * 0.035;
            tri(d, [gx + ab * 0.5 - 0.035, 0, gz], [gx + ab * 0.5 + 0.035, 0, gz], [gx + ab * 1.5, alt, gz - 0.02], g3 % 2 ? gc : tint(th.g[0], 1.22));
          }
        }
        /* florzinhas em grupo nos lugares verdes */
        if ((id === 'vila' || id === 'campos' || id === 'floresta' || id === 'ilha') && rnd(x, y, 33) > 0.93) {
          var pet = ['#ff8fb8', '#ffffff', '#ffd23f', '#b99aff'][Math.floor(rnd(x, y, 34) * 4)];
          for (var fk = 0; fk < 3; fk++) {
            var fx = x + 0.3 + rnd(x, y, 35 + fk) * 0.4, fz = y + 0.3 + rnd(x, y, 38 + fk) * 0.4;
            frustum(d, fx, 0, fz, 0.012, 0.012, 0.1, 3, color('#3f8a4a'));
            bolha(d, fx, 0.12, fz, 0.07, 0.025, 0.07, pet, fk, 0, false, 6, 3);
            bolha(d, fx, 0.14, fz, 0.025, 0.02, 0.025, '#ffb300', fk, 0, false, 5, 3);
          }
        }
      }
      vento(d, v0, 0.05);
      if (!out && t === 'd' && rnd(x, y, 40) > 0.6) frustum(d, x + rnd(x, y, 41) * 0.8 + 0.1, 0, y + rnd(x, y, 42) * 0.8 + 0.1, 0.09, 0.05, 0.05, 6, tint(th.path, 0.82), x);
      if (t === '#') {
        if (house(x, y)) continue;
        var hh = out ? 0.9 : 0.95 + (id === 'caverna' ? r * 0.8 : 0);
        var wc = { caverna: '#4c4560', castelo: '#8a86ac', montanha: '#7a726a', abismo: '#2a1440', cristalia: '#5a4aa0', deserto: '#c99a5a', torre: '#2a2440' }[id] || '#9a948c';
        box(d, x, 0, y, x + 1, hh, y + 1, tint(wc, k));
        if (id === 'castelo' && (x + y) % 2) box(d, x + 0.2, hh, y + 0.2, x + 0.8, hh + 0.3, y + 0.8, tint(wc, 1.1));
        if (id === 'caverna' && r > 0.86) { frustum(d, x + 0.5, hh, y + 0.5, 0.18, 0, 0.7, 5, tint('#59e0ff', 1.2), r * 6); }
        if (id === 'castelo' && !out && r > 0.9) decor.push({ x: x + 0.5, z: y + 0.5, y: hh + 0.5, c: '#c77bff', torch: 1 });
      } else if (t === 'T') {
        var tx = x + 0.5 + (r - 0.5) * 0.2, tz = y + 0.5 + (rnd(x, y, 2) - 0.5) * 0.2, s = 0.85 + rnd(x, y, 3) * 0.5;
        var bonito = G.modelos && G.perf.parts >= 0.55;
        if (!bonito) frustum(d, tx, 0, tz, 0.19, 0.09, 0.62 * s, 6, color('#6e4526'));
        var copa0 = d.length;
        var leaf = id === 'floresta' ? (r > 0.86 ? '#2a8f80' : r > 0.45 ? '#1f7350' : '#1a6448') : id === 'vila' ? (r > 0.78 ? '#ee8a62' : r > 0.4 ? '#2f8a58' : '#3f9a50') : id === 'cristalia' ? (r > 0.5 ? '#9a6aff' : '#4ad8e8') : id === 'ilha' ? '#2fae8a' : id === 'ceu' ? (r > 0.5 ? '#ffc0d8' : '#8ae08a') : id === 'montanha' ? '#2f6a4a' : id === 'neve' ? '#cfe8f2' : id === 'praia' ? '#3fae6a' : id === 'campos' ? (r > 0.7 ? '#e0a23a' : '#5fae3f') : id === 'pantano' ? '#4f6f3a' : id === 'vila' ? (r > 0.75 ? '#f08a6a' : '#4aa84a') : (r > 0.8 ? '#2f8f7a' : '#2e7d3e');
        /* dois tipos misturados: árvore de copa redonda e pinheiro em camadas */
        var copa = { floresta: 0.35, vila: 0.8, campos: 0.85, ceu: 0.9, praia: 0.7, ilha: 0.8, pantano: 0.6, cristalia: 0.4, caverna: 0, neve: 0, montanha: 0, abismo: 0.2, castelo: 0.2, torre: 0 }[id];
        if (bonito) {
          var folha = pintura(leaf, 1.25), giro = r * 6.28, qual = rnd(x, y, 11);
          var seca = id === 'abismo' || id === 'torre' || id === 'castelo' ? 0.75 : id === 'pantano' || id === 'caverna' ? 0.35 : 0.04;
          if (rnd(x, y, 13) < seca) modelo(d, r > 0.5 ? 'tree_dead_medium' : 'tree_dead_large', tx, 0, tz, 1.05 * s, 1.75 * s, 0.7 * s, giro);
          else if (qual < (copa == null ? 0.4 : copa)) {
            modelo(d, qual < 0.12 ? 'tree_single_A' : 'tree_single_B', tx, 0, tz, 1.12 * s, 1.75 * s, 1.12 * s, giro,
              function (c) { return c[1] > c[0] * 1.08 ? folha(c) : c; });
          } else modelo(d, qual > 0.7 ? 'tree_pine_yellow_large' : 'tree_pine_orange_medium', tx, 0, tz, 1.05 * s, 1.9 * s, 1.05 * s, giro,
            function (c, alto) { return alto > 0.2 ? folha(c) : c; });
        } else if (rnd(x, y, 11) < (copa == null ? 0.4 : copa)) {
          var g = r * 6, leve = out ? 5 : 7;
          bolha(d, tx, 0.95 * s, tz, 0.5 * s, 0.42 * s, 0.5 * s, leaf, g, 0.3, false, leve, 4);
          bolha(d, tx - 0.24 * s, 0.78 * s, tz + 0.14 * s, 0.3 * s, 0.26 * s, 0.3 * s, leaf, g + 1, 0.3, false, 6, 4);
          if (!out) {
            bolha(d, tx + 0.25 * s, 0.84 * s, tz + 0.05 * s, 0.31 * s, 0.27 * s, 0.31 * s, leaf, g + 2, 0.3, false, 6, 4);
            bolha(d, tx + 0.04 * s, 1.28 * s, tz - 0.05 * s, 0.3 * s, 0.27 * s, 0.3 * s, leaf, g + 3, 0.3, false, 6, 4);
            if (rnd(x, y, 12) > 0.82) for (var fr = 0; fr < 4; fr++) bolha(d, tx + Math.sin(fr * 1.7 + g) * 0.4 * s, (0.86 + (fr % 2) * 0.22) * s, tz + 0.36 * s + (fr % 2) * 0.06, 0.06, 0.06, 0.06, id === 'ceu' ? '#ffffff' : '#ff5a5a', fr, 0, false, 5, 3);
          }
        } else (out ? [0, 1, 2] : [0, 1, 2, 3]).forEach(function (i) { saia(d, tx, (0.34 + i * 0.3) * s, tz, (0.62 - i * 0.12) * s, 0.55 * s, tint2(leaf, 0.86 + i * 0.12), r * 6 + i * 0.4); });
        vento(d, copa0, 0.55);
        for (var dg = copa0; dg < d.length; dg += 10) {
          var alt = Math.max(0, Math.min(1, (d[dg + 1] - 0.35 * s) / (1.2 * s))), luz = 0.7 + alt * 0.55;
          d[dg + 6] *= luz * (0.97 + alt * 0.08); d[dg + 7] *= luz; d[dg + 8] *= luz * (1.08 - alt * 0.16);
        }
      } else if (t === 'R') {
        var rc = { vulcao: '#4a3230', deserto: '#c98a4a', montanha: '#857a70', cristalia: '#7a6ac0', abismo: '#3a2050', ceu: '#c8d0e8', ilha: '#c87a6a', neve: '#a8b8d0' }[id] || '#9c978c';
        /* pedregulho: uma pedra grande facetada e duas menores encostadas */
        if (G.modelos && G.perf.parts >= 0.55) {
          var pedra = pintura(rc, 1.6);
          modelo(d, r > 0.5 ? 'rock_single_E' : 'rock_single_C', x + 0.5, 0, y + 0.48, 0.98, 0.55 + r * 0.35, 0.92, r * 6, pedra);
          modelo(d, 'rock_single_B', x + 0.22 + r * 0.1, 0, y + 0.74, 0.42, 0.26, 0.4, r * 9, pedra);
        } else {
          bolha(d, x + 0.5, 0.24 + r * 0.1, y + 0.48, 0.44, 0.4 + r * 0.22, 0.42, rc, r * 6, 0.45, true, 7, 4);
          bolha(d, x + 0.2 + r * 0.1, 0.1, y + 0.72, 0.2, 0.18, 0.19, rc, r * 9, 0.5, true, 5, 3);
          bolha(d, x + 0.8, 0.09, y + 0.3 + r * 0.3, 0.17, 0.15, 0.17, rc, r * 13, 0.5, true, 5, 3);
        }
        if (id === 'floresta' || id === 'vila' || id === 'campos' || id === 'pantano') bolha(d, x + 0.45, 0.55 + r * 0.3, y + 0.46, 0.27, 0.1, 0.26, '#5f9a3f', r * 4, 0.5, true, 6, 3);
      } else if (t === ',') {
        /* capim alto em duas moitas cheias, com folhas abertas */
        var cap = tint('#9be05a', id === 'castelo' ? 0.6 : 0.95), cap2 = tint('#c4f07a', id === 'castelo' ? 0.6 : 0.95);
        for (var i = 0; i < 2; i++) {
          var mx = x + 0.3 + rnd(x, y, i) * 0.2 + i * 0.25, mz = y + 0.25 + rnd(x, y, i + 9) * 0.5;
          for (var j = 0; j < 6; j++) {
            var ab = (j - 2.5) * 0.07, alt = 0.3 - Math.abs(j - 2.5) * 0.045 + rnd(x, y, i + 3) * 0.08, pz = mz + (j % 2) * 0.05;
            tri(d, [mx + ab * 0.4 - 0.04, 0, pz], [mx + ab * 0.4 + 0.04, 0, pz], [mx + ab * 1.7, alt, pz - 0.03], j % 2 ? cap : cap2);
          }
        }
        vento(d, v0, 0.08);
      } else if (r > 0.76 && !out) {
        var fx = x + 0.2 + rnd(x, y, 4) * 0.6, fz = y + 0.2 + rnd(x, y, 5) * 0.6;
        if (id === 'vila' || id === 'floresta' || id === 'campos' || id === 'ceu' || (id === 'montanha' && r > 0.84)) { frustum(d, fx, 0, fz, 0.015, 0.015, 0.14, 3, color('#2f7a30')); frustum(d, fx, 0.13, fz, 0.02, 0.09, 0.06, 5, color(({ floresta: ['#ff8fb0', '#ffd25a'], vila: ['#ff7f9e', '#ffffff'], campos: ['#7a6ae0', '#ffffff'], ceu: ['#ff9ac8', '#8fb4ff'], montanha: ['#ffffff', '#b59cff'] }[id] || ['#ffffff', '#ffd25a'])[ruido(x * 0.3, y * 0.3) > 0.5 ? 1 : 0])); }
        else frustum(d, fx, 0, fz, 0.1, 0.04, 0.07, 5, tint(th.path, 0.8), r);
      }
    }
    linhas.push(d.length / 10);
    if (serra && !map.lair) serra.horizonte(d);
    {
      houses.forEach(function (h, hi) {
        if (G.modelos && G.perf.parts >= 0.55) {
          modelo(d, 'building_home_' + (h[2] > 5 ? 'B' : 'A') + '_' + TELHAS[hi % 4], h[0] + h[2] / 2, 0, h[1] + h[3] / 2, h[2] * 0.98, 2.7, h[3] * 1.06, 0);
          return;
        }
        var x0 = h[0], z0 = h[1], x1 = x0 + h[2], z1 = z0 + h[3], rc = color(h[4]), mz = (z0 + z1) / 2;
        box(d, x0 + 0.1, 0, z0 + 0.1, x1 - 0.1, 1.15, z1 - 0.1, color('#f0dcbb'));
        quad(d, [x0 - 0.15, 1.1, z1 + 0.15], [x1 + 0.15, 1.1, z1 + 0.15], [x1 + 0.15, 2.2, mz], [x0 - 0.15, 2.2, mz], rc);
        quad(d, [x1 + 0.15, 1.1, z0 - 0.15], [x0 - 0.15, 1.1, z0 - 0.15], [x0 - 0.15, 2.2, mz], [x1 + 0.15, 2.2, mz], tint(h[4], 0.8));
        tri(d, [x0 + 0.1, 1.15, z0 + 0.1], [x0 + 0.1, 1.15, z1 - 0.1], [x0 + 0.1, 2.15, mz], color('#e0c8a0'));
        tri(d, [x1 - 0.1, 1.15, z1 - 0.1], [x1 - 0.1, 1.15, z0 + 0.1], [x1 - 0.1, 2.15, mz], color('#e0c8a0'));
        box(d, x0 + 0.05, 0, z0 + 0.05, x1 - 0.05, 0.2, z1 - 0.05, color('#8d8794'));
        [x0 + 0.08, x1 - 0.18].forEach(function (bx) { box(d, bx, 0.2, z1 - 0.14, bx + 0.1, 1.15, z1 - 0.05, color('#7a4a2a')); });
        box(d, x0 + 0.1, 1.05, z1 - 0.13, x1 - 0.1, 1.15, z1 - 0.06, color('#7a4a2a'));
        /* telhas em fileiras, cumeeira e beiral */
        for (var tf = 1; tf < 5; tf++) { var u = tf / 5, ry0 = 1.1 + u * 1.1, rz0 = z1 + 0.15 - u * (z1 + 0.15 - mz); box(d, x0 - 0.17, ry0, rz0 - 0.01, x1 + 0.17, ry0 + 0.045, rz0 + 0.05, tint(h[4], tf % 2 ? 1.18 : 0.82)); }
        box(d, x0 - 0.2, 2.16, mz - 0.08, x1 + 0.2, 2.3, mz + 0.08, tint(h[4], 0.65));
        box(d, x0 - 0.18, 1.04, z1 + 0.09, x1 + 0.18, 1.13, z1 + 0.18, color('#6b4226'));
        /* porta com moldura, maçaneta e degrau */
        box(d, x0 + 2.02, 0, z1 - 0.11, x0 + 2.98, 0.92, z1 - 0.07, color('#5a3418'));
        box(d, x0 + 2.12, 0, z1 - 0.1, x0 + 2.88, 0.83, z1 - 0.045, color('#9a5f34'));
        box(d, x0 + 2.72, 0.38, z1 - 0.05, x0 + 2.8, 0.46, z1 - 0.01, color('#ffd667'));
        box(d, x0 + 1.95, 0, z1 - 0.1, x0 + 3.05, 0.09, z1 + 0.22, color('#a9a3b0'));
        /* janelas com moldura, cruzeta e floreira */
        [0.7, 3.7].forEach(function (o) {
          if (o + 0.6 >= h[2]) return;
          box(d, x0 + o - 0.07, 0.4, z1 - 0.11, x0 + o + 0.67, 0.96, z1 - 0.08, color('#6b4226'));
          box(d, x0 + o, 0.47, z1 - 0.1, x0 + o + 0.6, 0.89, z1 - 0.06, color('#ffd667'));
          box(d, x0 + o + 0.28, 0.47, z1 - 0.07, x0 + o + 0.32, 0.89, z1 - 0.045, color('#6b4226'));
          box(d, x0 + o, 0.66, z1 - 0.07, x0 + o + 0.6, 0.7, z1 - 0.045, color('#6b4226'));
          box(d, x0 + o - 0.05, 0.28, z1 - 0.1, x0 + o + 0.65, 0.4, z1 + 0.05, color('#8a5a32'));
          for (var fl = 0; fl < 4; fl++) bolha(d, x0 + o + 0.07 + fl * 0.16, 0.45, z1 - 0.01, 0.08, 0.08, 0.07, ['#ff6fa5', '#5fae3f', '#ffe14d', '#5fae3f'][fl], fl, 0, false, 5, 3);
        });
        box(d, x1 - 1.1, 1.5, mz - 0.5, x1 - 0.75, 2.45, mz - 0.15, color('#8a6a5c'));
      });
      map.lamps.forEach(function (p) {
        if (G.modelos && G.perf.parts >= 0.55) modelo(d, 'post_lantern', p[0] + 0.5, 0, p[1] + 0.5, 0.34, 1.65, 0.8, 1.5708);
        else frustum(d, p[0] + 0.5, 0, p[1] + 0.5, 0.07, 0.05, 1.1, 6, color('#4a3728'));
        decor.push({ x: p[0] + 0.5, z: p[1] + 0.5, y: 1.22, c: '#ffcf5a', torch: 1 });
      });
    }
    backdrop(d, id, map);
    if (world) gl.deleteBuffer(world.b);
    world = upload(d);
    world.linhas = linhas; world.borda = borda; world.alto = !!serra;
    worldId = lairId;
  }

  /* ---------- partículas ---------- */
  function spark(x, y, z, col, n, spd, size, up, life) {
    var c = color(col);
    n = Math.max(1, Math.round(n * G.perf.parts));
    for (var i = 0; i < n && parts.length < 600 * G.perf.parts; i++) {
      var a = Math.random() * 6.283, v = Math.random() * spd;
      parts.push({ x: x, y: y, z: z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: (up || 0) + Math.random() * spd * 0.7, g: up ? 0.5 : 4, c: c, s: size || 0.2, t: 0, d: (life || 0.7) * (0.6 + Math.random() * 0.6) });
    }
  }
  function drawParts(dt, H) {
    var data = [];
    for (var i = parts.length - 1; i >= 0; i--) {
      var p = parts[i];
      p.t += dt;
      if (p.t >= p.d) { parts.splice(i, 1); continue; }
      p.vy -= p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      var k = p.t / p.d;
      data.push(p.x, p.y + alto(p.x, p.z), p.z, p.c[0], p.c[1], p.c[2], Math.min(1, (1 - k) * 1.6), p.s);
    }
    if (!data.length) return;
    gl.useProgram(pprog);
    gl.uniformMatrix4fv(ploc.vp, false, VP);
    gl.uniform1f(ploc.k, H * 1.2);
    gl.bindBuffer(gl.ARRAY_BUFFER, pbuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    for (var a = 0; a < 4; a++) gl.disableVertexAttribArray(a);
    [['p', 3, 0], ['c', 4, 12], ['s', 1, 28]].forEach(function (q) {
      gl.enableVertexAttribArray(ploc[q[0]]);
      gl.vertexAttribPointer(ploc[q[0]], q[1], gl.FLOAT, false, 32, q[2]);
    });
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.depthMask(false);
    gl.drawArrays(gl.POINTS, 0, data.length / 8);
    gl.depthMask(true);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    for (var b = 0; b < 4; b++) gl.disableVertexAttribArray(b);
    bound = null;
  }

  /* ---------- efeitos especiais: ondas, colunas de luz, clarões e letreiros ---------- */
  var shows = [], flashes = [], banner = null;
  function onda(x, y, r, col, dur, atraso) { if (shows.length < 24) shows.push({ k: 'onda', x: x, y: y, r: r, c: col, t: -(atraso || 0), d: dur || 0.55 }); }
  function coluna(x, y, r, col, dur) { if (shows.length < 24) shows.push({ k: 'coluna', x: x, y: y, r: r, c: col, t: 0, d: dur || 0.7 }); }
  function clarao(col, forca, dur, borda) { flashes.push({ c: col, a: forca, t: 0, d: dur || 0.35, borda: borda }); if (flashes.length > 4) flashes.shift(); }
  function letreiro(txt, col) { banner = { txt: txt, c: col, t: 0 }; }
  function drawShows(dt) {
    for (var i = shows.length - 1; i >= 0; i--) {
      var e = shows[i];
      e.t += dt;
      if (e.t < 0) continue;
      var k = e.t / e.d;
      if (k >= 1) { shows.splice(i, 1); continue; }
      var c = color(e.c), suave = 1 - (1 - k) * (1 - k);
      if (e.k === 'onda') {
        var r = e.r * suave, n = G.perf.parts < 0.6 ? 14 : 28;
        put(mesh.cyl, trs(e.x, 0.04, e.y, 0, 0, 0, r * 2, 0.01, r * 2), c, { e: 1, a: 0.22 * (1 - k) });
        for (var j = 0; j < n; j++) { var a = j / n * 6.283; put(mesh.box, trs(e.x + Math.sin(a) * r, 0.1, e.y + Math.cos(a) * r, a, 0, 0, r * 6.6 / n, 0.12 * (1 - k) + 0.02, 0.1), c, { e: 1, a: 1 - k }); }
      } else {
        var h = 4.5 * Math.min(1, k * 4), w = e.r * (1 - k * 0.7);
        put(mesh.cyl, trs(e.x, h / 2, e.y, 0, 0, 0, w, h, w), c, { e: 1, a: 0.3 * (1 - k) });
        put(mesh.cyl, trs(e.x, h / 2, e.y, 0, 0, 0, w * 0.45, h, w * 0.45), color('#ffffff'), { e: 1, a: 0.45 * (1 - k) });
      }
    }
  }
  function drawScreen(dt) {
    var w = ov.clientWidth, h = ov.clientHeight;
    for (var i = flashes.length - 1; i >= 0; i--) {
      var f = flashes[i];
      f.t += dt;
      if (f.t >= f.d) { flashes.splice(i, 1); continue; }
      ctx.save(); ctx.globalAlpha = f.a * (1 - f.t / f.d); ctx.fillStyle = f.c;
      if (f.borda) { var t = Math.min(w, h) * 0.09; for (var q = 3; q > 0; q--) { var s = t * q / 3; ctx.globalAlpha *= 0.85; ctx.fillRect(0, 0, w, s); ctx.fillRect(0, h - s, w, s); ctx.fillRect(0, s, s, h - 2 * s); ctx.fillRect(w - s, s, s, h - 2 * s); } }
      else ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
    if (!banner) return;
    banner.t += dt;
    if (banner.t > 2) { banner = null; return; }
    var k = Math.min(1, banner.t / 0.22), pop = k < 1 ? 1.8 - 0.8 * k : 1;
    ctx.save(); ctx.translate(w / 2, h * 0.3); ctx.scale(pop, pop); ctx.globalAlpha = Math.min(1, (2 - banner.t) * 2.5) * k;
    ctx.font = '900 ' + Math.round(Math.min(44, w / 13)) + 'px system-ui,sans-serif'; ctx.textAlign = 'center';
    ctx.lineJoin = 'round'; ctx.lineWidth = 8; ctx.strokeStyle = '#1a0b33'; ctx.strokeText(banner.txt, 0, 0);
    ctx.fillStyle = banner.c; ctx.fillText(banner.txt, 0, 0);
    ctx.restore();
  }
  /* chegada em outro lugar: o herói desce num feixe de luz */
  var lugar = null;
  G.bus.on('map', function (id) {
    var novo = lugar && lugar !== id;
    lugar = id;
    if (novo) setTimeout(function () { var s = G.state; if (ok && s) { coluna(s.x, s.y, 1.4, '#c9b8ff', 1.2); onda(s.x, s.y, 2.4, '#c9b8ff', 0.8); onda(s.x, s.y, 1.6, '#ffffff', 0.7, 0.2); spark(s.x, 0.1, s.y, '#e8dcff', 30, 1.2, 0.3, 2.4, 1); } }, 450);
  });
  G.bus.on('cast', function (e) {
    var s = G.state;
    if (!ok || !s) return;
    var c = e.color, t = e.type, amigo = e.x != null, tremor = shake, piscas = flashes.length;
    if (amigo) s = { x: e.x, y: e.y };
    if (t === 'area') { onda(s.x, s.y, e.range, c); onda(s.x, s.y, e.range * 0.75, '#ffffff', 0.5, 0.1); spark(s.x, 0.3, s.y, c, 50, 4, 0.34, 0.8, 0.8); shake = Math.max(shake, 0.8); }
    else if (t === 'heal') { coluna(s.x, s.y, 1.2, c, 0.9); onda(s.x, s.y, 1.6, c); for (var i = 0; i < 18; i++) spark(s.x + Math.cos(i * 0.7) * 0.6, i * 0.08, s.y + Math.sin(i * 0.7) * 0.6, i % 3 ? c : '#ffffff', 1, 0.1, 0.34, 1.6, 1.1); clarao('#7dff9a', 0.3, 0.5, true); }
    else if (t === 'dash') { onda(s.x, s.y, 1.3, c, 0.35); spark(s.x, 0.5, s.y, c, 30, 2, 0.3, 0.3, 0.5); clarao(c, 0.18, 0.2); }
    else if (t === 'chain') { coluna(s.x, s.y, 0.8, c, 0.4); clarao('#e8f4ff', 0.28, 0.18); shake = Math.max(shake, 0.6); }
    else if (t === 'freeze') { onda(s.x, s.y, e.range, '#bfefff', 0.7); spark(s.x, 1.6, s.y, '#e8fbff', 60, 5, 0.26, 0.2, 1.1); clarao('#9fe8ff', 0.3, 0.45); }
    else if (t === 'meteor') { clarao('#ff8a2a', 0.2, 0.5, true); onda(s.x, s.y, 1.2, c, 0.4); }
    else if (t === 'projectile') { spark(s.x, 0.8, s.y, c, 22, 2.4, 0.3, 0.2, 0.4); onda(s.x, s.y, 0.9, c, 0.3); }
    else { coluna(s.x, s.y, 1.5, c, 0.7); onda(s.x, s.y, 2, c); spark(s.x, 0.2, s.y, c, 36, 1.4, 0.34, 2.2, 1); }
    if (amigo) { shake = tremor; flashes.length = piscas; }
  });
  G.bus.on('boom', function (e) { if (ok) { onda(e.x, e.y, e.r * 1.2, e.color); coluna(e.x, e.y, 1.6, e.color, 0.6); spark(e.x, 0.3, e.y, '#ffb02e', 60, 5, 0.45, 2, 1.1); shake = 2; clarao('#ffd08a', 0.35, 0.3); } });
  G.bus.on('kill', function (e) {
    if (!ok) return;
    onda(e.x, e.y, e.boss ? 4 : 1.1, e.boss ? '#ffd23f' : '#d8c2ff', e.boss ? 1 : 0.4);
    if (e.elite || e.boss) coluna(e.x, e.y, e.boss ? 2.4 : 1, '#ffd23f', e.boss ? 1.6 : 0.6);
    if (e.boss) { onda(e.x, e.y, 6, '#ffffff', 1.2, 0.25); clarao('#fff6c0', 0.6, 0.8); letreiro('CHEFE DERROTADO!', '#ffd23f'); }
  });
  G.bus.on('levelup', function () {
    var s = G.state;
    if (!ok || !s) return;
    coluna(s.x, s.y, 1.6, '#ffe36b', 1.3); onda(s.x, s.y, 2.6, '#ffe36b', 0.8); onda(s.x, s.y, 2, '#ffffff', 0.7, 0.2);
    clarao('#ffe36b', 0.3, 0.6, true);
  });

  /* ---------- texto sobre a cena ---------- */
  function project(x, y, z) {
    y += alto(x, z);
    var w = VP[3] * x + VP[7] * y + VP[11] * z + VP[15];
    if (w <= 0) return null;
    var px = (VP[0] * x + VP[4] * y + VP[8] * z + VP[12]) / w, py = (VP[1] * x + VP[5] * y + VP[9] * z + VP[13]) / w;
    return [(px * 0.5 + 0.5) * ov.clientWidth, (0.5 - py * 0.5) * ov.clientHeight];
  }
  function label(t, x, y, z, col, size) {
    if (G.cut && G.cut.active()) return;
    var p = project(x, y, z);
    if (!p) return;
    ctx.font = 'bold ' + (size || 12) + 'px system-ui,sans-serif';
    ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(10,5,20,.85)';
    ctx.fillStyle = col || '#fff';
    G.icons.draw(ctx, t, p[0], p[1], size || 12);
  }
  function hpbar(x, y, z, k, w) {
    if (G.cut && G.cut.active()) return;
    var p = project(x, y, z);
    if (!p) return;
    ctx.fillStyle = 'rgba(0,0,0,.7)'; ctx.fillRect(p[0] - w / 2 - 1, p[1] - 1, w + 2, 7);
    ctx.fillStyle = k > 0.5 ? '#5fe06a' : k > 0.25 ? '#ffc43d' : '#ff4d5e'; ctx.fillRect(p[0] - w / 2, p[1], w * Math.max(0, k), 5);
  }

  /* ---------- quadro ---------- */
  var walkers = new WeakMap(), heroAnim = { x: 0, z: 0, w: 0, yaw: 0, atk: 0 };
  function anim(o, x, z, dt) {
    var a = walkers.get(o);
    if (!a) walkers.set(o, a = { x: x, z: z, w: 0, yaw: 0 });
    var dx = x - a.x, dz = z - a.z, d = Math.hypot(dx, dz);
    if (d > 0.002 && d < 1) { a.w += d * 7; var to = Math.atan2(dx, dz); a.yaw += Math.atan2(Math.sin(to - a.yaw), Math.cos(to - a.yaw)) * Math.min(1, dt * 12); } else a.w *= 0.8;
    a.x = x; a.z = z;
    return a;
  }
  var veu = null;
  function clima(th) {
    if (!G.perf.luz) return;
    var w = ov.clientWidth, h = ov.clientHeight, key = w + 'x' + h + th.sky;
    if (!veu || veu.key !== key) {
      var sol = ctx.createRadialGradient(w * 0.08, -h * 0.1, 0, w * 0.08, -h * 0.1, Math.max(w, h) * 0.85);
      var c = th.sun.map(function (v) { return Math.min(255, Math.round(120 + v * 180)); }).join(',');
      sol.addColorStop(0, 'rgba(' + c + ',0.07)'); sol.addColorStop(1, 'rgba(' + c + ',0)');
      var borda = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.45, w / 2, h / 2, Math.hypot(w, h) * 0.6);
      borda.addColorStop(0, 'rgba(10,6,30,0)'); borda.addColorStop(1, 'rgba(10,6,30,0.46)');
      veu = { key: key, sol: sol, borda: borda };
    }
    ctx.fillStyle = veu.sol; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = veu.borda; ctx.fillRect(0, 0, w, h);
  }
  function begin(th, eye, at, fov, view) {
    var tela = Math.min(window.devicePixelRatio || 1, 2), dpr = Math.min(tela, G.perf.res);
    var w = Math.max(2, Math.round(cv.clientWidth * dpr)), h = Math.max(2, Math.round(cv.clientHeight * dpr));
    /* os textos ficam nítidos mesmo quando o 3D baixa a resolução */
    var odpr = Math.min(tela, Math.max(1, dpr)), ow = Math.round(cv.clientWidth * odpr), oh = Math.round(cv.clientHeight * odpr);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    if (ov.width !== ow || ov.height !== oh) { ov.width = ow; ov.height = oh; veu = null; }
    if (view) { w = view.w; h = view.h; }
    else { ctx.setTransform(odpr, 0, 0, odpr, 0, 0); ctx.clearRect(0, 0, ow, oh); }
    bound = null; uC = null; uA = uG = -1;
    VP = mul(persp(fov, w / h, 0.5, 80), lookAt(eye, at));
    var f = color(th.fog), s = color(th.sky);
    gl.viewport(0, 0, w, h);
    gl.clearColor(s[0], s[1], s[2], 1);
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(prog);
    gl.uniformMatrix4fv(loc.vp, false, VP);
    gl.uniform3fv(loc.fog, f); gl.uniform3fv(loc.sun, th.sun); gl.uniform3fv(loc.sky, th.amb);
    gl.uniform3fv(loc.eye, eye); gl.uniform3fv(loc.hero, [at[0], 0.6, at[2]]);
    gl.uniform1f(loc.t, clock);
    REL = [0, 0, 0, 0];
    gl.uniform4fv(loc.rel, REL);
    gl.uniform1f(loc.far, 14);
    return h;
  }

  function look(h) { var o = { sword: true }; for (var k in h) o[k] = h[k]; o = G.gear ? G.gear.look(o) : o; if (o.noArmor) { delete o.armor; delete o.arm; } return o; }

  function preview(hero, pet) {
    if (!ok && !setup()) return;
    clock = performance.now() / 1000;
    var wide = cv.clientWidth > cv.clientHeight;
    var H = begin(THEME.arena, wide ? [1.5, 1.7, 5.6] : [0, 1.6, 7.4], wide ? [1.5, 0.4, 0] : [0, -0.85, 0], 0.7);
    var turn = Math.sin(clock * 0.8) * 0.7;
    put(mesh.cyl, trs(0, -0.1, 0, 0, 0, 0, 2.7, 0.18, 2.7), color('#6d5bd0'));
    put(mesh.cyl, trs(0, 0, 0, 0, 0, 0, 2.3, 0.04, 2.3), color('#8f7bf0'), { e: 0.3 });
    human(trs(-0.35, 0.02, 0, turn, 0, 0, 1.15), look(hero), 0, 0);
    if (pet && DRAW[pet]) (DRAW['pet_' + pet] || DRAW[pet])(trs(0.65, 0.02, 0.25, turn - 0.4, 0, 0, 0.9), clock, 0);
    if (Math.random() < 0.25) spark((Math.random() - 0.5) * 2.4, 0.1, (Math.random() - 0.5) * 2, '#c9b8ff', 1, 0.1, 0.16, 0.5, 1.6);
    var dt = lastT ? Math.min(0.05, clock - lastT) : 0;
    lastT = clock;
    drawParts(dt, H);
  }

  /* a vila vive no escuro até Morvan cair; depois amanhece de verdade */
  function mixHex(a, b, k) {
    var x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16), o = 0;
    [16, 8, 0].forEach(function (d) { o |= Math.round((x >> d & 255) * (1 - k) + (y >> d & 255) * k) << d; });
    return '#' + (o + 16777216).toString(16).slice(1);
  }
  function village(k) {
    k = Math.round(k * 40) / 40;
    var night = { sky: '#1d1840', fog: '#2c3260', sun: [0.44, 0.38, 0.34], amb: [0.5, 0.58, 0.8] };
    var day = { sky: '#ffd29a', fog: '#f4c4a0', sun: [0.88, 0.68, 0.42], amb: [0.72, 0.66, 0.68] };
    function v(a, b) { return a.map(function (n, i) { return n * (1 - k) + b[i] * k; }); }
    return { g: THEME.vila.g, path: THEME.vila.path, mote: THEME.vila.mote, sky: mixHex(night.sky, day.sky, k), fog: mixHex(night.fog, day.fog, k), sun: v(night.sun, day.sun), amb: v(night.amb, day.amb) };
  }
  function danger(z) {
    var k = Math.min(1, z.t / z.wait);
    put(mesh.cyl, trs(z.x, 0.03, z.y, 0, 0, 0, z.r * 2, 0.01, z.r * 2), color(z.color || '#ff2d4a'), { e: 1, a: 0.34 });
    put(mesh.cyl, trs(z.x, 0.04, z.y, 0, 0, 0, z.r * 2 * k, 0.01, z.r * 2 * k), color(z.color || '#ff7a2a'), { e: 1, a: 0.6 });
  }
  /* placa na beira da estrada */
  function placa(x, z, fechado) {
    var b = trs(x, 0, z);
    P(b, 'cyl', 0, 0.55, -1.15, 0.14, 1.1, 0.14, '#6b4426');
    P(b, 'box', 0, 1.05, -1.1, 0.95, 0.4, 0.1, '#c89458');
    P(b, 'box', 0, 1.05, -1.04, 0.6, 0.07, 0.03, fechado ? '#8a2a2a' : '#5a3a20');
    if (fechado) { P(b, 'box', 0, 0.42, 0, 0.14, 0.12, 1.9, '#c0392b'); P(b, 'cyl', 0, 0.22, -0.9, 0.12, 0.44, 0.12, '#6b4426'); P(b, 'cyl', 0, 0.22, 0.9, 0.12, 0.44, 0.12, '#6b4426'); }
  }
  /* barco (ou balão, no céu) */
  function barco(x, z, yaw, balao) {
    var sobe = Math.sin(clock * 2.2 + x) * 0.04, b = trs(x, sobe, z, yaw);
    if (balao) {
      P(b, 'box', 0, 0.12, 0, 1, 0.34, 1, '#a8743e'); P(b, 'box', 0, 0.32, 0, 1.08, 0.08, 1.08, '#6b4426');
      for (var i = 0; i < 4; i++) P(b, 'cyl', i < 2 ? -0.48 : 0.48, 1.2, i % 2 ? 0.48 : -0.48, 0.04, 1.8, 0.04, '#5a4632');
      P(b, 'ball', 0, 3.05, 0, 2.1, 2.2, 2.1, '#e8483a'); P(b, 'ball', 0, 3.05, 0, 2.16, 0.6, 2.16, '#ffd23f');
      return;
    }
    P(b, 'box', 0, 0.05, 0, 0.9, 0.34, 1.5, '#8a4a2a');
    P(b, 'box', -0.46, 0.27, 0, 0.1, 0.14, 1.6, '#d89a56'); P(b, 'box', 0.46, 0.27, 0, 0.1, 0.14, 1.6, '#d89a56');
    P(b, 'cone', 0, 0.08, 1.05, 0.88, 0.65, 0.36, '#8a4a2a', { rx: Math.PI / 2 });
    P(b, 'box', 0, 0.2, -0.8, 0.96, 0.28, 0.1, '#d89a56');
    P(b, 'cyl', 0, 1.1, -0.55, 0.09, 2, 0.09, '#5a3a22');
    P(b, 'cone', 0, 1.55, -0.55, 1.05, 1.15, 0.07, '#fff4e0');
    P(b, 'box', 0, 2.18, -0.42, 0.03, 0.18, 0.3, '#e8483a');
  }
  function embarcado(map, x, y) { return (map.tiles[Math.floor(y)] || '').charAt(Math.floor(x)) === 'w'; }
  /* o cenário de cada tipo de caminho; o jogador entra pelo meio */
  function passagem(p, x, z, giro, fechado) {
    var b = trs(x, 0, z, giro), k = p.kind, i, bal = Math.sin(clock * 2 + x) * 0.05;
    function B(f, px, py, pz, sx, sy, sz, c, o) { P(b, f, px, py, pz, sx, sy, sz, c, o); }
    function placa() { B('cyl', 1.45, 0.5, 0.3, 0.12, 1, 0.12, '#6b4426'); B('box', 1.45, 0.95, 0.36, 0.7, 0.32, 0.08, '#c89458'); B('cone', 1.45, 1.25, 0.3, 0.2, 0.2, 0.2, '#7a4a2a'); }
    function postes(cor, alt) { B('cyl', -1.15, alt / 2, 0, 0.24, alt, 0.24, cor); B('cyl', 1.15, alt / 2, 0, 0.24, alt, 0.24, cor); }
    function tocha(px) { B('cyl', px, 0.6, 0.45, 0.1, 1.2, 0.1, '#4a3020'); B('cone', px, 1.35, 0.45, 0.22, 0.36 + bal, 0.22, fechado ? '#6a6a80' : '#ffb030', { e: 1 }); }
    if (k === 'trilha') {
      postes('#7a4e2c', 1.5); B('box', 0, 1.55, 0, 2.8, 0.18, 0.2, '#8f5e36'); B('box', 0, 1.3, 0.02, 1.1, 0.28, 0.08, '#d8a866');
      for (i = -1; i <= 1; i += 2) { B('rock', i * 1.45, 0.18, 0.25, 0.45, 0.36, 0.4, '#9c978c'); B('rock', i * 1.35, 0.14, -0.3, 0.3, 0.24, 0.3, '#86b65a'); }
    } else if (k === 'passarela' || k === 'ponte') {
      var madeira = k === 'ponte' ? '#6a4a34' : '#8a6a42';
      for (i = -3; i <= 3; i++) B('box', 0, 0.05, i * 0.34, 1.9, 0.07, 0.28, i % 2 ? madeira : '#9c7a4e');
      for (i = -1; i <= 1; i++) { B('cyl', -1.05, 0.35, i, 0.14, 0.7, 0.14, '#5a3c24'); B('cyl', 1.05, 0.35, i, 0.14, 0.7, 0.14, '#5a3c24'); }
      B('box', -1.05, 0.66, 0, 0.07, 0.07, 2.1, k === 'ponte' ? '#8a8f9c' : '#b08a5a'); B('box', 1.05, 0.66, 0, 0.07, 0.07, 2.1, k === 'ponte' ? '#8a8f9c' : '#b08a5a');
      if (k === 'ponte') { tocha(-1.4); tocha(1.4); } else placa();
    } else if (k === 'gruta' || k === 'escada') {
      var pedra = p.lair ? '#5a3a4a' : k === 'escada' ? '#aab4c8' : '#7a7286';
      for (i = -1; i <= 1; i += 2) { B('rock', i * 1.2, 0.55, -0.15, 1.1, 1.3, 1, pedra); B('rock', i * 1.05, 1.35, -0.2, 0.85, 0.8, 0.8, pedra); }
      B('rock', 0, 1.85, -0.25, 1.9, 0.75, 0.9, pedra);
      B('box', 0, 0.75, -0.55, 1.5, 1.5, 0.12, p.lair ? '#2a0a14' : '#14101c', { e: 1 });
      if (k === 'escada') for (i = 0; i < 3; i++) B('box', 0, 0.06 + i * 0.1, -0.1 - i * 0.22, 1.3, 0.12 + i * 0.2, 0.22, '#cfd8ea');
      tocha(-1.55); tocha(1.55);
    } else if (k === 'corda') {
      B('rock', 0, 1.2, -0.9, 2.6, 2.6, 1.1, '#8b8496'); B('rock', 0, 2.4, -0.95, 1.4, 0.8, 0.8, '#f0f6ff');
      for (i = -1; i <= 1; i += 2) B('cyl', i * 0.3, 1.1, -0.3, 0.07, 2.1, 0.07, '#d8b060');
      for (i = 0; i < 6; i++) B('box', 0, 0.3 + i * 0.32, -0.3, 0.66, 0.06, 0.08, '#b0803e');
      placa();
    } else if (k === 'porta') {
      for (i = -1; i <= 1; i += 2) { B('box', i * 1.15, 1, 0, 0.55, 2, 0.6, '#8d879a'); B('box', i * 1.15, 2.12, 0, 0.7, 0.24, 0.75, '#6f697c'); }
      B('box', 0, 1.9, 0, 1.8, 0.35, 0.5, '#8d879a');
      if (fechado) { B('box', 0, 0.85, -0.05, 1.7, 1.7, 0.14, '#6a4028'); B('box', 0, 0.85, 0.05, 1.7, 0.12, 0.03, '#3a3a46'); } else B('box', 0, 0.85, -0.2, 1.7, 1.7, 0.08, '#1a1424', { e: 1 });
      tocha(-1.6); tocha(1.6);
    } else if (k === 'barco') {
      B('cyl', 0, 0.015, -1.1, 3.6, 0.04, 2.4, '#35a7d8', { e: 0.35 });
      for (i = 0; i < 4; i++) B('box', 0, 0.09, 0.45 - i * 0.3, 1, 0.08, 0.26, i % 2 ? '#8a6238' : '#a87c48');
      B('box', 0, 0.3 + bal, -1.2, 1.7, 0.38, 0.85, '#8a4a2a'); B('box', 0, 0.52 + bal, -1.2, 1.85, 0.1, 0.95, '#d89a56');
      for (i = -1; i <= 1; i += 2) B('cone', i * 1.15, 0.38 + bal, -1.2, 0.6, 0.6, 0.85, '#8a4a2a', { rz: -i * Math.PI / 2 });
      B('cyl', 0, 1.25 + bal, -1.2, 0.1, 1.7, 0.1, '#5a3a22'); B('cone', 0.42, 1.45 + bal, -1.2, 0.85, 1.2, 0.08, '#fff4e0'); B('box', 0.14, 2.15 + bal, -1.2, 0.32, 0.18, 0.03, '#e8483a');
    } else if (k === 'camelo') {
      var pelo = '#c99256', cz = -0.95;
      for (i = 0; i < 4; i++) B('box', i < 2 ? -0.42 : 0.42, 0.35, cz + (i % 2 ? 0.18 : -0.18), 0.13, 0.7, 0.13, '#a8743e');
      B('box', 0, 0.88, cz, 1.2, 0.46, 0.52, pelo); B('ball', -0.2, 1.18, cz, 0.45, 0.42, 0.4, pelo); B('ball', 0.3, 1.16, cz, 0.4, 0.36, 0.38, pelo);
      B('box', 0.68, 1.22 + bal, cz, 0.18, 0.68, 0.18, pelo, { rz: -0.4 }); B('box', 0.93, 1.55 + bal, cz, 0.38, 0.2, 0.22, pelo);
      B('box', 0.05, 1.06, cz, 0.5, 0.14, 0.58, '#c0392b'); placa();
    } else if (k === 'balao') {
      var sobe = 0.12 + bal * 2, by = -0.9;
      B('box', 0, 0.35 + sobe, by, 0.8, 0.5, 0.8, '#a8743e'); B('box', 0, 0.62 + sobe, by, 0.9, 0.1, 0.9, '#6b4426');
      for (i = 0; i < 4; i++) B('cyl', i < 2 ? -0.36 : 0.36, 1.05 + sobe, by + (i % 2 ? 0.36 : -0.36), 0.04, 0.9, 0.04, '#5a4632');
      B('ball', 0, 2.2 + sobe, by, 1.9, 2, 1.9, '#e8483a'); B('ball', 0, 2.2 + sobe, by, 1.96, 0.55, 1.96, '#ffd23f'); B('cone', 0, 1.35 + sobe, by, 0.8, 0.45, 0.8, '#e8483a', { rx: Math.PI });
      B('cone', 0, 1 + sobe, by, 0.16, 0.3 + bal, 0.16, '#ffb030', { e: 1 }); placa();
    } else { /* fenda: a descida para o abismo */
      B('cyl', 0, 0.02, 0, 2, 0.05, 2, '#0a0414', { e: 1 });
      for (i = 0; i < 7; i++) B('rock', Math.cos(i * 0.9) * 1.15, 0.25, Math.sin(i * 0.9) * 1.15, 0.45, 0.7, 0.45, '#3a2a50');
      if (!fechado && Math.random() < 0.15) spark(x + Math.random() - 0.5, 0.1, z + Math.random() - 0.5, '#8a5aff', 1, 0.15, 0.2, 1, 1);
    }
  }
  function frustumProps(b, on) {
    P(b, 'rock', 0, 0.2, 0, 0.9, 0.4, 0.9, '#5a5470');
    if (on) [[-0.2, 0.55, 0], [0.18, 0.65, 0.1], [0.05, 0.5, -0.2]].forEach(function (c) { P(b, 'rock', c[0], c[1], c[2], 0.22, 0.6, 0.22, '#59e0ff', { e: 0.9 }); });
  }
  function actor(a) {
    var x = a.x, z = a.y, yaw = a.yaw || 0;
    if (a.gem) {
      var big = a.big ? 1.8 : 1, gy = (a.big ? 1.7 : 1.5) + Math.sin(clock * 2) * 0.12;
      put(mesh.rock, trs(x, gy, z, clock * 1.5, 0, 0, 0.3 * big, 0.45 * big, 0.3 * big), color('#ffd23f'), { e: 1 });
      put(mesh.ball, trs(x, gy, z, 0, 0, 0, 1.1 * big), color('#ffb300'), { e: 1, a: 0.22 });
      if (a.big) for (var i = 0; i < 5; i++) { var an = clock * 2 + i * 1.257; put(mesh.rock, trs(x + Math.sin(an) * 1.1, gy + Math.sin(clock * 3 + i) * 0.2, z + Math.cos(an) * 1.1, clock * 3, 0, 0, 0.18, 0.28, 0.18), color('#ffe36b'), { e: 1 }); }
      return;
    }
    shadow(x, z, a.monster ? 0.7 : 0.32);
    if (a.monster) {
      var base = a.kneel ? trs(x, -0.12, z, yaw, 0.22, 0, 0.92) : trs(x, 0, z, yaw, 0, 0, a.small ? 0.8 : 1);
      freed = !!(a.kneel || a.freed); anchor = a.anchor || (a.kneel ? [x - 2.2, z - 1.4] : null);
      (DRAW[a.monster] || DRAW.slime)(base, clock * (a.kneel ? 0.25 : 1), 0);
      freed = false; anchor = null;
      return;
    }
    var hop = a.cheer ? Math.abs(Math.sin(clock * 6 + x * 3)) * 0.18 : Math.sin(clock * 2 + x) * 0.012;
    var h = a.sword ? look(a.look) : a.look;
    human(trs(x, hop, z, yaw, 0, 0, a.small ? 0.78 : 1), h, a.cheer ? clock * 6 : 0, a.cheer ? 0.4 : 0);
    if (a.mirror) {
      P(trs(x, 0, z), 'box', 0, 0.85, 0.4, 1.15, 1.75, 0.04, '#9fe8ff', { a: 0.25, e: 0.8 });
      [-0.62, 0.62].forEach(function (k) { P(trs(x, 0, z), 'box', k, 0.85, 0.4, 0.1, 1.85, 0.1, '#e8b83a', { e: 0.3 }); });
      [0, 1.78].forEach(function (y) { P(trs(x, 0, z), 'box', 0, y, 0.4, 1.34, 0.11, 0.11, '#e8b83a', { e: 0.3 }); });
    }
    label(a.name, x, a.small ? 1.5 : 1.85, z, '#ffe9a8', 12);
  }

  /* vida no mundo: borboletas, vaga-lumes e pássaros (só enfeite, não colidem) */
  var BORBOLETA = { vila: ['#ff8fc0', '#ffd23f', '#7ad7ff'], campos: ['#ffd23f', '#ffffff', '#ff8a4a'], floresta: ['#7affd0', '#c9a0ff'], ilha: ['#ff6a8a', '#ffe36b'], cristalia: ['#d0a0ff', '#8ff0ff'] };
  var VAGALUME = { floresta: '#d8ff6a', pantano: '#b8ff5a', caverna: '#7fe9ff', abismo: '#c98aff' };
  var PASSARO = { vila: '#5a4a66', campos: '#4a3a2a', praia: '#f4f8ff', ilha: '#f4f8ff', montanha: '#3a3038', neve: '#5a6a8a', deserto: '#6a4a2a', floresta: '#2a4a5a' };
  function bichinhos(bioma, s) {
    var i, cores = BORBOLETA[bioma];
    if (cores) for (i = 0; i < 9; i++) {
      /* cada uma mora num quadrado do mapa que se repete em volta do herói */
      var bx = i * 5.37, bz = i * 3.11;
      var x = bx + Math.round((s.x - bx) / 14) * 14 + Math.sin(clock * 0.7 + i) * 1.4;
      var z = bz + Math.round((s.y - bz) / 12) * 12 + Math.cos(clock * 0.9 + i * 2) * 1.1;
      var y = 0.7 + Math.sin(clock * 2.3 + i) * 0.25, giro = clock * 0.8 + i, bate = Math.sin(clock * 16 + i) * 0.9;
      var b = trs(x, y, z, giro);
      P(b, 'ball', 0.08, Math.sin(bate) * 0.06, 0, 0.17, 0.03, 0.15, cores[i % cores.length], { rz: bate, e: 0.5 });
      P(b, 'ball', -0.08, Math.sin(bate) * 0.06, 0, 0.17, 0.03, 0.15, cores[i % cores.length], { rz: -bate, e: 0.5 });
    }
    if (VAGALUME[bioma]) for (i = 0; i < 14; i++) {
      var vx = i * 2.71, vz = i * 4.13;
      var px = vx + Math.round((s.x - vx) / 13) * 13 + Math.sin(clock * 0.5 + i) * 0.8;
      var pz = vz + Math.round((s.y - vz) / 11) * 11 + Math.cos(clock * 0.4 + i * 3) * 0.8;
      var py = 0.5 + (i % 4) * 0.25 + Math.sin(clock + i) * 0.2, brilho = 0.5 + 0.5 * Math.sin(clock * 3 + i * 2);
      put(mesh.ball, trs(px, py, pz, 0, 0, 0, 0.06), color(VAGALUME[bioma]), { e: 1 });
      put(mesh.ball, trs(px, py, pz, 0, 0, 0, 0.22), color(VAGALUME[bioma]), { e: 1, a: 0.22 * brilho });
    }
    if (PASSARO[bioma]) {
      /* um bando cruza o céu a cada 18 segundos; a sombra passa pelo chão */
      var volta = (clock % 18) / 6;
      if (volta < 1) for (i = 0; i < 4; i++) {
        var ax = s.x - 11 + volta * 22 - Math.abs(i - 1.5) * 0.7, az = s.y - 2.5 + (i - 1.5) * 0.8;
        var asa = Math.sin(clock * 9 + i) * 0.6, ave = trs(ax, 3.2 + Math.sin(clock * 2 + i) * 0.15, az);
        P(ave, 'ball', 0, 0, 0, 0.3, 0.1, 0.12, PASSARO[bioma]);
        P(ave, 'box', 0, Math.sin(asa) * 0.12, 0.2, 0.14, 0.02, 0.34, PASSARO[bioma], { rx: -asa });
        P(ave, 'box', 0, Math.sin(asa) * 0.12, -0.2, 0.14, 0.02, 0.34, PASSARO[bioma], { rx: asa });
        shadow(ax, az, 0.14);
      }
    }
  }
  var FALAS = ['Que bom te ver!', 'Cuidado por aí.', 'A aurora há de voltar...', 'Já viu os contratos de hoje?', 'Os monstros andam inquietos.', 'Leve poções com você.', 'Ouvi falar de um baú escondido...', 'Boa sorte, herói!'];

  function frame() {
    var s = G.state, cine = s && G.cut && G.cut.cam(), stage = (cine && cine.stage) || {};
    var view = s && (stage.map || s.mapId), away = s && view !== s.mapId, map = s && G.data.maps[view];
    if (!map || (!ok && !setup())) return;
    clock = performance.now() / 1000;
    var dt = lastT ? Math.min(0.05, clock - lastT) : 0.016;
    lastT = clock;
    if (worldId !== view) { build(view); parts.length = 0; texts.length = 0; shows.length = 0; flashes.length = 0; }
    var th = THEME[map.theme || view] || THEME.vila;
    var dawn = stage.dawn ? stage.dawn[0] + (stage.dawn[1] - stage.dawn[0]) * cine.k : s.flags.boss_morvan ? 1 : 0;
    if (view === 'vila') th = village(!cine && G.mission && G.mission.night() ? 0 : dawn);
    var asp = cv.clientWidth / Math.max(1, cv.clientHeight);
    var dist = Math.max(8.8, Math.min(16, 4.2 / (Math.tan(0.36) * asp)));
    shake = Math.max(0, shake - dt * 3);
    var jx = Math.sin(clock * 70) * shake * 0.15;
    var at = [s.x + jx, 0.4, s.y + (asp < 1 ? 1 : 0.2)];
    var eye = [at[0], at[1] + dist * 0.79, at[2] + dist * 0.62];
    if (cine) {
      var cd = cine.dist * (asp < 1 ? 1.25 : 1);
      at = [cine.x, cine.y, cine.z];
      eye = [at[0] + Math.sin(cine.yaw) * cd * 0.8, at[1] + cd * cine.h, at[2] + Math.cos(cine.yaw) * cd * 0.8];
    }
    var rel = relevo(map);
    if (rel[0]) {
      REL = rel;
      /* herói no meio da tela (um pouco abaixo do centro em pé), câmera só um pouco mais baixa que nos outros mapas */
      if (!cine) { at = [s.x + jx, 0.6, s.y + (asp < 1 ? 0.5 : -0.3)]; eye = [at[0], at[1] + dist * 0.72, at[2] + dist * 0.7]; }
      var chao = cine ? alto(at[0], at[2]) : alto(s.x, s.y);
      at = [at[0], at[1] + chao, at[2]]; eye = [eye[0], eye[1] + chao, eye[2]];
    }
    var H = begin(th, eye, at, rel[0] && !cine ? 0.78 : 0.72);
    REL = rel;
    gl.uniform4fv(loc.rel, REL);
    gl.uniform1f(loc.far, REL[0] ? 60 : 14);
    gl.uniform3fv(loc.hero, [s.x, 0.7 + alto(s.x, s.y), s.y]);
    gl.uniform1f(loc.corta, cine ? 0 : 1);
    mundo(cine || away ? null : s);
    gl.uniform1f(loc.corta, 0);

    decor.forEach(function (q) {
      if (Math.abs(q.x - (cine ? cine.x : s.x)) > 16 || Math.abs(q.z - (cine ? cine.z : s.y)) > 16) return;
      if (q.torch && view === 'vila' && dawn > 0.7) return;
      if (q.torch) {
        put(mesh.ball, trs(q.x, q.y, q.z, 0, 0, 0, 0.24, 0.28, 0.24), color(q.c), { e: 1 });
        put(mesh.ball, trs(q.x, q.y, q.z, 0, 0, 0, 0.6 + Math.sin(clock * 7 + q.x) * 0.05), color(q.c), { e: 1, a: 0.18 });
      } else if (Math.random() < dt * 1.5) spark(q.x, 0, q.z, q.c, 1, 0.3, 0.18, 0.8, 1.2);
    });
    /* rastro dourado até o objetivo */
    var guide = !cine && G.journey && G.journey.guide();
    if (guide) {
      guide.path.forEach(function (q, i) {
        var bob = Math.sin(clock * 5 - i * 0.7);
        put(mesh.rock, trs(q[0], 0.18 + bob * 0.07, q[1], clock * 2, 0, 0, 0.2 + bob * 0.05, 0.15, 0.2 + bob * 0.05), color(i % 2 ? '#ffffff' : '#ffb300'), { e: 1, a: Math.max(0.4, 1 - i * 0.05) });
      });
      if (guide.end) {
        put(mesh.cyl, trs(guide.end[0], 1.6, guide.end[1], 0, 0, 0, 0.3 + Math.sin(clock * 3) * 0.05, 3.2, 0.3), color('#ffe36b'), { e: 1, a: 0.28 });
        if (Math.random() < dt * 8) spark(guide.end[0], 0.2, guide.end[1], '#ffe36b', 1, 0.3, 0.22, 1.4, 1.2);
      }
    }
    /* caminhos entre os lugares */
    (map.portals || []).forEach(function (p, i) {
      if (p.secret && !s.flags[p.requiresFlag]) return;
      var irmao = function (q) { return q && q !== p && q.to === p.to && q.dest === p.dest && Math.abs(q.x - p.x) + Math.abs(q.y - p.y) === 1; };
      if (irmao(map.portals[i - 1])) return;
      var par = irmao(map.portals[i + 1]) ? map.portals[i + 1] : p;
      var x = (p.x + par.x) / 2 + 0.5, z = (p.y + par.y) / 2 + 0.5;
      if (Math.abs(x - s.x) > 20 || Math.abs(z - s.y) > 16) return;
      var falta = p.need && G.travel && !G.travel.has(p.need);
      var locked = (p.minLevel && s.level < p.minLevel) || (p.requiresFlag && !s.flags[p.requiresFlag]) || falta;
      var giro = par !== p && par.x === p.x ? (p.kind === 'passarela' || p.kind === 'ponte' ? Math.PI / 2 : x > map.w / 2 ? -0.7 : 0.7) : 0;
      if (p.kind === 'gruta' || p.kind === 'escada' || p.kind === 'porta') passagem(p, x, z, giro, locked);
      else placa(x, z, locked);
      var area = G.data.lore.areas[p.dest || p.to];
      if (!area) return;
      if (p.lair) label('Chefe: ' + area.name, x, 2.3, z, '#ffb3bd', 13);
      else label((locked ? '🔒 ' : '') + (p.kind === 'placa' ? '' : G.travel.NAMES[p.kind] + ' ') + '→ ' + area.name, x, 2, z, '#fff0c8', 12);
    });
    /* baús do mapa e baús deixados por monstros */
    var TC = [['#9a5a28', '#ffe36b'], ['#2f9a52', '#9dffb0'], ['#2f6ab8', '#7ad7ff'], ['#d99a14', '#fff3a0']];
    function chest(x, z, tier, open, size, hop) {
      if (Math.abs(x - s.x) > 20 || Math.abs(z - s.y) > 14) return;
      var b = trs(x, hop, z, 0, 0, 0, size), c = TC[tier];
      shadow(x, z, 0.4 * size);
      P(b, 'box', 0, 0.2, 0, 0.66, 0.4, 0.46, c[0]);
      P(b, 'box', 0, 0.2, 0.235, 0.12, 0.4, 0.02, '#f2c441');
      P(b, 'box', 0, open ? 0.62 : 0.46, open ? -0.27 : 0, 0.7, 0.14, 0.5, c[0], { rx: open ? -1.4 : 0 });
      if (!open) { P(b, 'ball', 0, 0.34, 0.25, 0.14, 0.14, 0.09, c[1], { e: 1 }); if (Math.random() < dt * (2 + tier * 3)) spark(x, 0.5, z, c[1], 1, 0.3, 0.22, 0.7, 1); }
    }
    (map.chests || []).forEach(function (c) { chest(c.x + 0.5, c.y + 0.5, c.tier, s.flags['chest_' + s.mapId + '_' + c.id], 1, 0); });
    G.loot.drops.forEach(function (d) { chest(d.x, d.y, d.tier, false, 0.75, Math.abs(Math.sin(d.age * 4)) * 0.25); });
    /* NPCs */
    (stage.actors ? [] : map.npcs || []).forEach(function (n) {
      var x = n.x + 0.5, z = n.y + 0.5, info = G.data.lore.npcs[n.id];
      if (!info || Math.abs(x - s.x) > 20 || Math.abs(z - s.y) > 14) return;
      shadow(x, z, 0.32);
      comContorno(function () { human(trs(x, Math.sin(clock * 2 + x) * 0.012, z, Math.atan2(s.x - x, s.y - z)), info.look, 0, 0); });
      if (info) label(info.name, x, 1.8, z, '#ffe9a8');
      /* de vez em quando puxam conversa quando o herói passa perto */
      var perto = Math.hypot(x - s.x, z - s.y), vez = clock / 6 + n.x * 0.37 + n.y * 0.21;
      if (perto > 1.4 && perto < 4.5 && vez % 1 < 0.45) label('💬 ' + FALAS[(Math.floor(vez) + n.x + n.y) % FALAS.length], x, 2.55, z, '#ffffff', 12);
      put(mesh.cone, trs(x, 2.15 + Math.sin(clock * 4) * 0.08, z, clock * 2, Math.PI, 0, 0.2, 0.26, 0.2), color('#ffd23f'), { e: 1 });
      if (Math.hypot(x - s.x, z - s.y) <= 1.4) label('✋ Falar', x, 0.1, z + 0.8, '#fff');
    });
    /* objetos das missões */
    if (G.mission && !away && !stage.actors) {
      G.mission.objects().forEach(function (o) {
        var x = o.x + 0.5, z = o.y + 0.5;
        if (Math.abs(x - s.x) > 20 || Math.abs(z - s.y) > 14) return;
        var b = trs(x, 0, z), bob = Math.sin(clock * 3 + x) * 0.08;
        shadow(x, z, 0.35);
        if (o.type === 'person') human(trs(x, 0, z, Math.atan2(s.x - x, s.y - z)), o.look, 0, 0);
        else if (o.type === 'crystal') { P(b, 'rock', 0, 0.75 + bob, 0, 0.5, 1.2, 0.5, o.color, { e: o.on ? 1 : 0.35 }); if (o.on) P(b, 'ball', 0, 0.75, 0, 1.4, 1.4, 1.4, o.color, { e: 1, a: 0.18 }); }
        else if (o.type === 'stone') { P(b, 'box', 0, 0.55, 0, 0.8, 1.1, 0.22, '#8d879a'); P(b, 'box', 0, 0.7, 0.13, 0.5, 0.08, 0.02, '#ffe36b', { e: 1 }); P(b, 'box', 0, 0.5, 0.13, 0.4, 0.08, 0.02, '#ffe36b', { e: 1 }); }
        else if (o.type === 'anvil') { P(b, 'box', 0, 0.2, 0, 0.5, 0.4, 0.4, '#3a3444'); P(b, 'box', 0.05, 0.52, 0, 0.95, 0.24, 0.46, '#59606e'); P(b, 'ball', 0, 0.75, 0, 0.24, 0.2, 0.24, '#ff8a2a', { e: 1 }); }
        else if (o.type === 'paper') { P(b, 'box', 0, 0.6 + bob, 0, 0.5, 0.62, 0.03, '#fff6dc', { e: 0.8 }); P(b, 'ball', 0, 0.68 + bob, 0.03, 0.18, 0.18, 0.02, '#ffb300', { e: 1 }); P(b, 'ball', 0, 0.6, 0, 1.2, 1.2, 1.2, '#ffe36b', { e: 1, a: 0.14 }); }
        else if (o.type === 'brazier') { P(b, 'cyl', 0, 0.3, 0, 0.2, 0.6, 0.2, '#4a3728'); P(b, 'cyl', 0, 0.66, 0, 0.7, 0.18, 0.7, '#59606e'); if (o.on) { P(b, 'cone', 0, 1.05, 0, 0.5, 0.7 + Math.sin(clock * 11 + x) * 0.12, 0.5, '#ffb300', { e: 1 }); P(b, 'ball', 0, 1, 0, 1.3, 1.3, 1.3, '#ff8a2a', { e: 1, a: 0.18 }); } }
        else if (o.type === 'moon') { var k = 0.3 + o.size * 0.14; P(b, 'ball', 0, k / 2, 0, k, k, k, o.on ? '#e8f6ff' : '#7d86a8', { e: o.on ? 1 : 0.2 }); }
        else if (o.type === 'bell') { P(b, 'cone', 0, 0.9, 0, 0.7, 0.8, 0.7, '#dfe8f5', { e: 0.5 }); P(b, 'ball', 0, 0.45 + bob, 0, 0.18, 0.18, 0.18, '#ffd23f', { e: 1 }); }
        else if (o.type === 'part') { P(b, 'box', 0, 0.55 + bob, 0, 0.42, 0.34, 0.42, '#c2813e', { ry: clock }); P(b, 'box', 0, 0.55 + bob, 0, 0.44, 0.1, 0.44, '#ffe36b', { e: 1, ry: clock }); P(b, 'ball', 0, 0.55, 0, 1.2, 1.2, 1.2, '#ffe36b', { e: 1, a: 0.16 }); }
        else if (o.type === 'rod') { P(b, 'cyl', 0, 0.7, 0, 0.06, 1.4, 0.06, '#8a5a32', { rz: 0.5 }); P(b, 'ball', -0.55, 0.25 + bob, 0, 0.16, 0.16, 0.16, '#ff5066', { e: 0.6 }); }
        else if (o.type === 'vein') { frustumProps(b, o.on); }
        if (Math.hypot(x - s.x, z - s.y) <= 2.6) label((o.type === 'person' ? '' : '✋ ') + o.label, x, 1.7, z, '#fff3b0', 12);
        else if (o.type === 'person') label(o.label, x, 1.8, z, '#ffe9a8', 12);
      });
      var es = G.mission.escort();
      if (es) {
        shadow(es.x, es.y, 0.32);
        human(trs(es.x, 0, es.y, es.yaw), es.look, es.w, 0);
        label('Nina ' + Math.ceil(es.hp) + '%', es.x, 1.8, es.y, es.hp > 40 ? '#9dffb0' : '#ff9a9a', 13);
        put(mesh.cone, trs(es.goal.x + 0.5, 0.5, es.goal.y + 0.5, 0, 0, 0, 0.8, 1 + Math.sin(clock * 9) * 0.15, 0.8), color('#ff8a2a'), { e: 1 });
      }
    }
    if (G.mission && !cine) G.mission.zones().forEach(danger);
    /* amigos da sala privada, com os pets deles */
    if (G.rooms && !stage.actors) G.rooms.others().forEach(function (o) {
      if (Math.abs(o.x - s.x) > 20 || Math.abs(o.y - s.y) > 14) return;
      shadow(o.x, o.y, 0.34);
      human(trs(o.x, 0, o.y, o.yaw), o.hero, o.w, o.atk);
      label('👥 ' + o.name, o.x, 1.85, o.y, '#9dffb0');
      o.pets.forEach(function (p, i) {
        var px = o.x - Math.sin(o.yaw + (i - 1) * 0.9), pz = o.y - Math.cos(o.yaw + (i - 1) * 0.9);
        shadow(px, pz, 0.24);
        drawPet(p.id, p.st, px, 0, pz, o.yaw, 0.8, clock + i, o.w, { move: o.parado > 0.15 ? 0 : 1 });
      });
    });
    /* avisos de ataque e outros heróis do evento */
    if (G.event) {
      G.event.zones().forEach(danger);
      G.event.others().forEach(function (o) {
        shadow(o.x, o.y, 0.34);
        human(trs(o.x, 0, o.y, o.yaw), o.hero, o.w, 0);
        label(o.name, o.x, 1.85, o.y, '#9fe8ff');
      });
    }
    /* inimigos */
    var C = G.combat;
    (away ? [] : C.enemies).forEach(function (e) {
      if (Math.abs(e.x - (cine ? cine.x : s.x)) > 13 || Math.abs(e.y - (cine ? cine.z : s.y)) > 15) return;
      var a = anim(e, e.x, e.y, dt), near = Math.hypot(e.x - s.x, e.y - s.y) < 5;
      if (near) a.yaw = Math.atan2(s.x - e.x, s.y - e.y);
      if (e.id !== 'farao') shadow(e.x, e.y, e.boss ? 0.8 : 0.36);
      anchor = e.boss && !e.temp && map.lair ? [e.homeX - (e.id === 'dragao' ? 2.4 : 0), (e.homeY == null ? e.y : e.homeY) - (e.id === 'dragao' ? 1.4 : e.id === 'rei_sombrio' || e.id === 'nyx' ? 2 : 0)] : null;
      if (e.elite) { put(mesh.cyl, trs(e.x, 0.02, e.y, 0, 0, 0, 1.15, 0.01, 1.15), color('#ffd23f'), { e: 1, a: 0.45 }); if (Math.random() < dt * 6) spark(e.x, 0.3, e.y, '#ffe36b', 1, 0.4, 0.22, 0.9, 0.9); }
      flash = e.flash > 0 ? 1 : 0;
      var sc = e.elite ? 1.35 : 1, sq = e.flash > 0 && !e.boss ? Math.min(1, e.flash / 0.15) * 0.22 : 0;
      contorno = G.perf.parts >= 0.7;
      (DRAW[e.id] || DRAW.slime)(trs(e.x, 0, e.y, a.yaw, 0, 0, sc * (1 + sq), sc * (1 - sq), sc * (1 + sq)), e.frozen > 0 ? e.homeX : clock + e.homeX, e.frozen > 0 ? 0 : a.w);
      if (e.frozen > 0) put(mesh.rock, trs(e.x, 0.55, e.y, 0.4, 0, 0, e.boss ? 1.9 : 1, e.boss ? 2.4 : 1.3, e.boss ? 1.9 : 1), color('#bfefff'), { a: 0.42, e: 0.6 });
      flash = 0; anchor = null; contorno = false;
      var top = e.id === 'colosso' ? 4.2 : /kraken|devorador|rainha|fenix_negra|roc/.test(e.id) ? 4 : e.id === 'farao' ? 3.2 : e.boss ? 2.6 : e.elite ? 1.9 : 1.35;
      if (e.boss || e.hp < e.maxHp) hpbar(e.x, top, e.y, e.hp / e.maxHp, e.boss ? 80 : 34);
      if (e.boss || e.elite) label(e.name, e.x, top + 0.3, e.y, e.elite ? '#ffd23f' : '#ff9a9a', 12);
    });
    /* herói */
    var f = s.facing || { x: 0, y: 1 }, yaw = Math.atan2(f.x, f.y);
    heroAnim.yaw += Math.atan2(Math.sin(yaw - heroAnim.yaw), Math.cos(yaw - heroAnim.yaw)) * Math.min(1, dt * 14);
    var moved = Math.hypot(s.x - heroAnim.x, s.y - heroAnim.z);
    if (moved > 0.002 && moved < 1) { heroAnim.w += moved * 4.5; if (Math.random() < dt * 9) spark(s.x, 0.05, s.y, '#d8c9a8', 1, 0.3, 0.16, 0.2, 0.5); } else heroAnim.w *= 0.75;
    heroAnim.x = s.x; heroAnim.z = s.y;
    heroAnim.atk = Math.max(0, heroAnim.atk - dt * 4);
    var acting = away || (stage.actors || []).some(function (a) { return a.sword; });
    if (!acting) {
      var noBarco = embarcado(map, s.x, s.y);
      if (noBarco) {
        barco(s.x, s.y, heroAnim.yaw, map.nuvens);
        if (moved > 0.002 && Math.random() < dt * 14) spark(s.x - Math.sin(heroAnim.yaw), 0, s.y - Math.cos(heroAnim.yaw), '#ffffff', 2, 0.5, 0.18, 0.5, 0.5);
      } else shadow(s.x, s.y, 0.34);
      comContorno(function () { human(trs(s.x, noBarco ? (map.nuvens ? 0.3 : 0.2) : 0, s.y, heroAnim.yaw), look(s.hero), noBarco ? 0 : heroAnim.w, heroAnim.atk); });
      /* barcos atracados no porto */
      if (map.boats && !noBarco) map.boats.forEach(function (q, i) { barco(q[0] + 0.5, q[1] - 0.0 + 1.5, i ? -Math.PI / 2 : Math.PI / 2, map.nuvens); });
      label(s.name, s.x, 1.85, s.y, '#fff');
    }
    (stage.actors || []).forEach(actor);
    /* squad de pets */
    ((!stage.actors && G.pets && G.pets.bodies) || []).forEach(function (pet, i) {
      if (embarcado(map, s.x, s.y)) return;
      if (!petModel(pet.id)) return;
      var antes = walkers.get(pet), andou = antes ? Math.hypot(pet.x - antes.x, pet.y - antes.z) : 0;
      var pa = anim(pet, pet.x, pet.y, dt);
      pa.move = (pa.move || 0) + ((andou > 0.004 ? 1 : 0) - (pa.move || 0)) * Math.min(1, dt * 7);
      /* enquanto ataca, vira para o inimigo */
      if (pet.hit != null && clock - pet.hit < 0.5) pa.yaw += Math.atan2(Math.sin(pet.aim - pa.yaw), Math.cos(pet.aim - pa.yaw)) * Math.min(1, dt * 16);
      shadow(pet.x, pet.y, 0.26);
      var info = G.pets.species[pet.id], tier = G.pets.ranks.indexOf(info.rank);
      if (tier >= 4) {
        put(mesh.cyl, trs(pet.x, 0.03, pet.y, 0, 0, 0, 0.85, 0.01, 0.85), color(G.pets.color[info.rank]), { e: 1, a: 0.4 });
        if (Math.random() < dt * (tier - 3) * 2.5) spark(pet.x, 0.2, pet.y, G.pets.color[info.rank], 1, 0.35, 0.2, 1, 1);
      }
      comContorno(function () { drawPet(pet.id, pet.st, pet.x, 0, pet.y, pa.yaw, 0.85, clock + i, pa.w, { move: pa.move, hit: pet.hit, joy: pet.joy, ranged: !!info.ranged }); });
      if (info.adm && Math.random() < dt * 14) spark(pet.x, 0.5 + Math.random() * 0.6, pet.y, id2cor(pet.id, info), 1, 0.3, 0.16, 0.7, 0.8);
      label('[' + info.rank + '] ' + info.name + G.pets.stars(pet.st) + ' ' + G.pets.level(pet.u), pet.x, 1.45 + i * 0.12 + (pet.st - 1) * 0.2, pet.y, G.pets.color[info.rank], 10);
    });
    /* projéteis e efeitos */
    C.projectiles.forEach(function (p) {
      put(mesh.ball, trs(p.x, 0.75, p.y, 0, 0, 0, 0.3), color('#ffffff'), { e: 1 });
      put(mesh.ball, trs(p.x, 0.75, p.y, 0, 0, 0, 0.65), color(p.color), { e: 1, a: 0.45 });
      spark(p.x, 0.75, p.y, p.color, 2, 0.6, 0.28, 0, 0.35);
    });
    /* poderes: campos no chão e auras no herói */
    (C.fields || []).forEach(function (f) {
      var i, a, k = f.t / f.dur;
      if (f.kind === 'meteor') {
        var y = 9 * (1 - k * k);
        put(mesh.cyl, trs(f.x, 0.04, f.y, 0, 0, 0, f.r * 2 * k, 0.01, f.r * 2 * k), color('#ff7a2a'), { e: 1, a: 0.4 });
        put(mesh.rock, trs(f.x + y * 0.25, y + 0.4, f.y, clock * 8, clock * 5, 0, 1.3), color('#5a2418'), { e: 0.4 });
        put(mesh.ball, trs(f.x + y * 0.25, y + 0.4, f.y, 0, 0, 0, 1.9), color('#ff8a2a'), { e: 1, a: 0.4 });
        spark(f.x + y * 0.25, y + 0.6, f.y, '#ffb02e', 4, 1.2, 0.5, 0.4, 0.5);
      } else if (f.kind === 'vortex') {
        put(mesh.ball, trs(f.x, 0.7, f.y, 0, 0, 0, 0.8 + Math.sin(clock * 9) * 0.1), color('#14062a'), { e: 1 });
        for (i = 0; i < 24; i++) { a = i * 0.8 + clock * 6; var r = ((i / 24 + 1 - (clock * 0.9) % 1) % 1) * f.r; put(mesh.rock, trs(f.x + Math.cos(a) * r, 0.25 + (1 - r / f.r) * 0.6, f.y + Math.sin(a) * r, a, 0, 0, 0.16), color(i % 3 ? '#b46bff' : '#ffffff'), { e: 1, a: 0.9 }); }
      } else for (i = 0; i < 6; i++) {
        a = clock * 5 + i * 1.047;
        var bx = f.x + Math.cos(a) * f.r * 0.8, bz = f.y + Math.sin(a) * f.r * 0.8;
        put(mesh.box, trs(bx, 0.7, bz, -a, 0, 0, 0.08, 0.06, 0.62), color('#e8fffa'), { e: 1 });
        put(mesh.ball, trs(bx, 0.7, bz, -a, 0, 0, 0.24, 0.16, 0.8), color(f.color), { e: 1, a: 0.3 });
      }
    });
    if (C.buffs && !stage.actors) {
      if (C.buffs.shield > 0) { put(mesh.ball, trs(s.x, 0.75, s.y, 0, 0, 0, 1.55, 1.9, 1.55), color('#ffd95a'), { e: 1, a: 0.2 + Math.sin(clock * 8) * 0.05 }); for (var sh = 0; sh < 5; sh++) put(mesh.rock, trs(s.x + Math.cos(clock * 3 + sh * 1.257) * 0.8, 0.9, s.y + Math.sin(clock * 3 + sh * 1.257) * 0.8, clock, 0, 0, 0.14), color('#fff3b0'), { e: 1 }); }
      if (C.buffs.fury > 0) { put(mesh.cyl, trs(s.x, 0.03, s.y, 0, 0, 0, 1.3, 0.01, 1.3), color('#ff3a1a'), { e: 1, a: 0.45 }); spark(s.x + Math.random() * 0.6 - 0.3, 0.2, s.y + Math.random() * 0.6 - 0.3, Math.random() < 0.5 ? '#ff5a2a' : '#ffd23f', 1, 0.2, 0.3, 1.6, 0.6); }
    }
    C.effects.forEach(function (e) {
      if (e.kind === 'bolt') {
        var px = e.x, pz = e.y;
        for (var j = 1; j <= 7; j++) {
          var u = j / 7, jx = j < 7 ? Math.random() * 0.5 - 0.25 : 0, qx = e.x + (e.tx - e.x) * u + jx, qz = e.y + (e.ty - e.y) * u + (j < 7 ? Math.random() * 0.5 - 0.25 : 0);
          var len = Math.hypot(qx - px, qz - pz), ya = Math.atan2(qx - px, qz - pz);
          put(mesh.box, trs((px + qx) / 2, 0.8, (pz + qz) / 2, ya, 0, 0, 0.08, 0.08, len), color('#ffffff'), { e: 1 });
          put(mesh.box, trs((px + qx) / 2, 0.8, (pz + qz) / 2, ya, 0, 0, 0.24, 0.24, len), color(e.color), { e: 1, a: 0.4 });
          px = qx; pz = qz;
        }
        return;
      }
      var k = Math.min(1, e.t / e.dur);
      if (!e.seen) {
        e.seen = true;
        if (e.kind === 'slash') heroAnim.atk = 1;
        else if (e.kind === 'ring') spark(e.x, 0.5, e.y, e.color, Math.min(60, Math.round(e.r * 18)), e.r * 2.5, 0.32, 0, 0.7);
        else if (e.kind === 'dot') spark(e.x, 0.6, e.y, e.color, 4, 0.5, 0.35, 0.2, 0.4);
        else if (e.kind === 'text') { if (e.color === '#ff6b6b') { shake = 1; clarao('#ff1a2a', 0.45, 0.4, true); } if (e.size === 19) { shake = Math.max(shake, 0.45); spark(e.x, 0.8, e.y, '#ffffff', 18, 4, 0.26, 0.2, 0.35); onda(e.x, e.y, 0.9, '#ffe066', 0.25); } if (e.color === '#ffe066') spark(e.x, 0.7, e.y, '#ffd86b', 8, 2.2, 0.22, 0, 0.4); if (e.color === '#6f6') spark(e.x, 0.4, e.y + 0.4, '#7dff9a', 24, 0.6, 0.3, 1.2, 1); }
      }
      if (e.kind === 'text') label(e.str, e.x, 1.5 + k * 0.9, e.y + 0.4, e.color, Math.round((e.size + 4) * (1 + Math.max(0, 0.18 - k) * 4)));
      else if (e.kind === 'slash') for (var i = 0; i < 14; i++) {
        /* rastro em meia-lua: fino na ponta, grosso onde a lâmina está */
        var a = e.a - 1.35 + i * 0.21 * Math.min(1, k * 2.2), g = i / 13;
        put(mesh.box, trs(e.x + Math.cos(a) * 0.95, 0.72, e.y + Math.sin(a) * 0.95, -a, 0, 0, 0.1 + g * 0.3, 0.03 + g * 0.05, 0.24), color('#ffffff'), { e: 1, a: (1 - k) * g });
        if (i % 2) put(mesh.box, trs(e.x + Math.cos(a) * 1.18, 0.72, e.y + Math.sin(a) * 1.18, -a, 0, 0, 0.1, 0.02, 0.3), color('#7fd8ff'), { e: 1, a: (1 - k) * g * 0.7 });
      } else if (e.kind === 'ring') for (var j = 0; j < 20; j++) {
        var b = j / 20 * 6.283, r = e.r * (0.2 + 0.8 * k);
        put(mesh.rock, trs(e.x + Math.cos(b) * r, 0.2, e.y + Math.sin(b) * r, clock * 6, 0, 0, 0.18, 0.3 * (1 - k) + 0.05, 0.18), color(e.color), { e: 1, a: 1 - k });
      }
    });
    if (Math.random() < dt * 7) spark(s.x + (Math.random() - 0.5) * 11, 0.3 + Math.random(), s.y + (Math.random() - 0.5) * 11, th.mote, 1, 0.12, 0.16, 0.25, 3);
    var wx = { vila: ['#ffc0d8', -0.3, 5], campos: ['#fff2b0', -0.15, 6], pantano: ['#d8ff6a', 0.25, 6], praia: ['#ffffff', 0.2, 4], ceu: ['#ffffff', -0.2, 6], caverna: ['#7fe9ff', 0.2, 5], castelo: ['#d29bff', 0.3, 5], torre: ['#5affb0', 0.5, 5], neve: ['#ffffff', -0.9, 14], montanha: ['#e8f0ff', -1.3, 10], floresta: ['#c8e06a', -0.35, 4], deserto: ['#f0d090', -0.1, 7], vulcao: ['#ff8a3c', 0.8, 7], ilha: ['#e8ffff', 0.5, 4], cristalia: ['#c9a0ff', -0.3, 5], abismo: ['#ff6ad0', 0.6, 6] }[map.theme || view];
    if (wx && Math.random() < dt * wx[2]) spark(s.x + (Math.random() - 0.5) * 12, wx[1] < 0 ? 3 : 0.2, s.y + (Math.random() - 0.5) * 12, wx[0], 1, 0.3, 0.16, wx[1], 3);
    if (!cine && !away && G.perf.parts >= 0.5) bichinhos(map.theme || view, s);
    drawShows(dt);
    drawParts(dt, H);
    clima(th);
    if (!cine) { drawScreen(dt); minimap(s, map); }
    G.perf.tick();
  }

  /* criaturas dos capítulos: reaproveitam um modelo com cor e tamanho próprios */
  if (G.chapters) G.chapters.list.forEach(function (ch) {
    THEME[ch.id] = ch.theme;
    ch.mobs.map(function (m) { return [m[0], m[2], m[3], 1]; }).concat([[ch.boss[0], ch.boss[2], null, ch.boss[0] === 'rainha' ? 3 : 1]]).forEach(function (m) {
      var id = m[0], model = m[1], col = m[2], size = m[3], base = DRAW[model];
      if (id === model && size === 1) return;
      DRAW[id] = function (b, t, w) {
        var x = size === 1 ? b : mul(b, trs(0, 0, 0, 0, 0, 0, size));
        if (model === 'pirata' || model === 'escorpiao') return DRAW[model](x, t, w, col);
        if (model === 'dragao_menor') return dragon(mul(x, trs(0, 0, 0, 0, 0, 0, 1.15)), col || '#e0a23a', '#8a5a20', w);
        tintNow = col; base(x, t, w); tintNow = null;
        if (id === 'rainha' && anchor && !freed) for (var j = 0; j < 8; j++) { var an = j * 0.785, c0 = [anchor[0], 0.04, anchor[1]], c1 = [anchor[0] + Math.sin(an) * 3.2, 0.9, anchor[1] + Math.cos(an) * 3.2], c2 = [anchor[0] + Math.sin(an + 0.785) * 3.2, 0.9, anchor[1] + Math.cos(an + 0.785) * 3.2], I = spot(0, 0, 0); seg(I, c0, c1, 0.04, '#e8f4ff', { e: 0.8, a: 0.7 }); seg(I, c1, c2, 0.03, '#e8f4ff', { e: 0.8, a: 0.7 }); seg(I, [(c0[0] + c1[0]) / 2, 0.47, (c0[2] + c1[2]) / 2], [(c0[0] + c2[0]) / 2, 0.47, (c0[2] + c2[2]) / 2], 0.02, '#e8f4ff', { e: 0.8, a: 0.6 }); }
        if (id === 'rainha') for (var i = 0; i < 6; i++) { var a = t + i * 1.047; P(x, 'rock', Math.sin(a) * 0.5, 0.75 + Math.sin(t * 3 + i) * 0.1, Math.cos(a) * 0.5 - 0.18, 0.08, 0.24, 0.08, '#e0b0ff', { e: 1 }); }
      };
    });
  });

  G.bus.on('kill', function (e) { if (ok) { spark(e.x, 0.6, e.y, '#ffffff', 14, 2.6, 0.3, 0.6, 0.6); spark(e.x, 0.4, e.y, '#b99cff', 14, 1.4, 0.36, 1.2, 0.9); if (e.boss) { spark(e.x, 1, e.y, '#ffd23f', 90, 4, 0.5, 1.4, 1.6); shake = 2; } } });
  G.bus.on('levelup', function () { var s = G.state; if (ok && s) spark(s.x, 0.1, s.y, '#ffe36b', 40, 0.9, 0.36, 3, 1.3); });

  var mini = null, miniId = '';
  function minimap(s, map) {
    var k = 2;
    if (miniId !== s.mapId) {
      miniId = s.mapId;
      mini = document.createElement('canvas'); mini.width = map.w * k; mini.height = map.h * k;
      var m = mini.getContext('2d'), th = THEME[map.theme || s.mapId] || THEME.vila;
      var col = { '#': '#3a3444', T: '#1f5a2c', R: '#77707f', '~': map.nuvens || map.theme === 'ceu' ? '#9fd0ff' : '#2f8fd0', w: map.nuvens ? '#dcebff' : '#3aa0dc', p: '#a5784a', L: '#ff6a1c', d: th.path };
      for (var y = 0; y < map.h; y++) for (var x = 0; x < map.w; x++) { m.fillStyle = col[map.tiles[y][x]] || th.g[0]; m.fillRect(x * k, y * k, k, k); }
    }
    var vw = ov.clientWidth, sc = vw > ov.clientHeight && ov.clientHeight < 600 ? 0.72 : Math.min(1.15, vw / 700 + 0.25), w = mini.width * sc, h = mini.height * sc;
    var ox = vw - w - 8, oy = vw > ov.clientHeight ? 52 : 150;
    ctx.save(); ctx.globalAlpha = 0.9; ctx.drawImage(mini, ox, oy, w, h); ctx.globalAlpha = 1;
    ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2; ctx.strokeRect(ox, oy, w, h);
    function dot(x, y, c, r) { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(ox + x * k * sc, oy + y * k * sc, r, 0, 6.3); ctx.fill(); }
    map.portals.forEach(function (p) { if (p.secret && !s.flags[p.requiresFlag]) return; dot(p.x + 0.5, p.y + 0.5, p.lair ? '#ff4d6e' : '#c58bff', p.lair ? 4.5 : 3); });
    map.chests.forEach(function (c) { if (!s.flags['chest_' + s.mapId + '_' + c.id]) dot(c.x + 0.5, c.y + 0.5, '#ffe36b', 2.5); });
    map.npcs.forEach(function (n) { dot(n.x + 0.5, n.y + 0.5, '#6fe8ff', 2.5); });
    G.combat.enemies.forEach(function (e) { if (e.boss) dot(e.x, e.y, '#ff4d5e', 4); });
    dot(s.x, s.y, '#ffffff', 3.5);
    ctx.restore();
  }

  /* imagem de capa: heróis, pets e o dragão ao amanhecer */
  function cover(icon) {
    if (!ok && !setup()) return;
    clock = 1.3;
    begin({ sky: '#f39a6b', fog: '#c97a8a', sun: [0.85, 0.62, 0.4], amb: [0.62, 0.55, 0.75] }, icon ? [0, 1.9, 4.6] : [0, 2.6, 7.2], icon ? [0, 1.05, 0.6] : [0, 1.35, 0], 0.62);
    put(mesh.ball, trs(0, 1.6, -9, 0, 0, 0, 6), color('#ffd56a'), { e: 1 });
    put(mesh.ball, trs(0, -3.2, -0.5, 0, 0, 0, 16, 6.4, 8), color('#4a8a52'));
    for (var i = 0; i < 14; i++) { var x = (i - 6.5) * 1.05, z = -3 - (i % 3); if (Math.abs(x) < 1.6) continue; for (var j = 0; j < 3; j++) put(mesh.cone, trs(x, 0.3 + j * 0.45, z, 0, 0, 0, 1.2 - j * 0.3, 0.9, 1.2 - j * 0.3), color(j % 2 ? '#2e7d4e' : '#236a44')); }
    DRAW.dragao(trs(2.3, 0.6, -2.2, -0.5, 0, 0, 0.9), clock, 1);
    human(trs(-0.55, 0.05, 0.6, 0.25, 0, 0, 1.25), { body: 'm', outfit: 1, skin: '#c98d65', cloth: '#3b6fd4', hair: '#2a1a14', style: 0, sword: true }, 0.5, 0.6);
    human(trs(0.6, 0.05, 0.7, -0.25, 0, 0, 1.2), { body: 'f', outfit: 0, skin: '#f0c4a0', cloth: '#c23b4e', hair: '#b8431f', style: 2, sword: true }, -0.4, 0);
    DRAW.kitsune(trs(-1.7, 0.05, 1.1, 0.4), clock, 0.6); DRAW.cerbero(trs(1.75, 0.05, 1.1, -0.4), clock, 0); DRAW.fenix(trs(-2.2, 1.2, -0.4, 0.6), clock, 0);
  }

  /* ---------- pets: evolução, retratos e a cena da arena ---------- */
  function petModel(id) { return DRAW['pet_' + id] || DRAW[id]; }
  /* jeito de se mexer de cada pet: os que voam planam, os pulinhos quicam, o resto trota */
  var VOA = /^(fagulha|morcegaz|coruja|grifo|raiju|leviata|glacius|fenix|serafim|solaris|baleia|imperial|draco_criador|umbra)$/;
  var PULA = /^(brotinho|gotinha|pedrinho|cogumelo|sapinho)$/;
  /* devolve [altura, giro, inclinação, rolamento, largura, altura do corpo, avanço] */
  function pose(id, t, m) {
    var voa = VOA.test(id), pula = PULA.test(id), mv = m.move || 0, p = [0, 0, 0, 0, 1, 1, 0];
    var s = Math.sin(t * 2.6);
    if (voa) { p[0] = 0.12 + Math.sin(t * 2.4) * 0.09; p[2] = mv * 0.3 + Math.cos(t * 2.4) * 0.05; p[3] = Math.sin(t * 1.7) * (0.07 + mv * 0.12); }
    else if (pula) {
      var h = Math.abs(Math.sin(t * (mv > 0.5 ? 7 : 3))), chao = 1 - Math.min(1, h * 3);
      p[0] = h * (0.06 + mv * 0.28); p[5] = 1 + h * 0.14 * (0.4 + mv) - chao * 0.14 * (0.3 + mv); p[4] = 2 - p[5];
    } else {
      var passo = Math.sin(t * 11);
      p[0] = Math.abs(passo) * 0.11 * mv; p[2] = Math.sin(t * 11 + 1) * 0.11 * mv; p[3] = passo * 0.05 * mv;
      p[5] = 1 + s * 0.025 * (1 - mv); p[4] = 1 - s * 0.012 * (1 - mv);
    }
    /* parado, de tempos em tempos faz uma gracinha */
    var ciclo = (t + id.length * 1.3) % 9;
    if (mv < 0.2 && ciclo < 1.1) {
      var q = ciclo / 1.1, arco = Math.sin(q * Math.PI), qual = Math.floor((t + id.length * 1.3) / 9) % 3;
      if (qual === 0) { p[0] += arco * 0.45; p[1] += q * q * (3 - 2 * q) * 6.283; }       /* pulo com pirueta */
      else if (qual === 1) { p[1] += Math.sin(q * 12.566) * 0.7 * arco; p[2] -= arco * 0.22; } /* olha para os lados */
      else { p[3] += Math.sin(q * 25) * 0.22 * arco; p[5] -= arco * 0.1; p[4] += arco * 0.08; } /* se sacode */
    }
    var a = m.hit == null ? 1 : (clock - m.hit) / 0.38;
    if (a >= 0 && a < 1) {
      var golpe = Math.sin(a * Math.PI);
      if (m.ranged) { p[6] -= golpe * 0.2; p[2] -= golpe * 0.4; p[5] += golpe * 0.16; }
      else { p[6] += golpe * 0.55; p[2] += golpe * 0.5; p[0] += golpe * 0.18; p[4] += golpe * 0.12; }
    }
    var j = m.joy == null ? 1 : (clock - m.joy) / 0.8;
    if (j >= 0 && j < 1) { p[0] += Math.abs(Math.sin(j * 6.283)) * 0.4; p[1] += j * 6.283; }
    return p;
  }
  function id2cor(id, info) { return id === 'prisma' ? ['#ff4a5a', '#ffe13a', '#4ade6a', '#3aa8ff', '#a86aff'][Math.random() * 5 | 0] : info.ranged; }
  function drawPet(id, st, x, y, z, yaw, size, t, w, m) {
    var draw = petModel(id), info = G.pets.species[id];
    if (!draw || !info) return;
    var k = size * (st === 3 ? 1.3 : st === 2 ? 1.13 : 1), col = G.pets.color[info.rank];
    var p = m ? pose(id, t, m) : [0, 0, 0, 0, 1, 1, 0];
    var b = trs(x + Math.sin(yaw) * p[6], y + p[0], z + Math.cos(yaw) * p[6], yaw + p[1], p[2], p[3], k * p[4], k * p[5], k * p[4]);
    draw(b, t, w);
    if (st > 1) {
      put(mesh.cyl, trs(x, y + 0.025, z, 0, 0, 0, 0.95 * k, 0.01, 0.95 * k), color(col), { e: 1, a: 0.45 });
      var n = st === 3 ? 5 : 3;
      for (var i = 0; i < n; i++) { var a = t * 1.8 + i * 6.283 / n; P(b, 'rock', Math.cos(a) * 0.62, 0.55 + Math.sin(a * 2) * 0.1, Math.sin(a) * 0.62, 0.09, 0.15, 0.09, col, { e: 1 }); }
    }
    if (st > 2) {
      for (var q = 0; q < 10; q++) { var c = q * 0.628; P(b, 'ball', Math.cos(c) * 0.24, 1.32 + Math.sin(t * 3) * 0.04, Math.sin(c) * 0.24, 0.07, 0.05, 0.07, '#ffe36b', { e: 1 }); }
      [-1, 1].forEach(function (s) { wing(b, s, [s * 0.16, 0.55, -0.24], Math.sin(t * 4) * 0.25, 0.62, col, col, ['#ffffff', col], { e: 1, a: 0.55 }); });
    }
  }
  /* desenha um retrato num cantinho da tela 3D e copia para uma imagem */
  var portraits = {};
  function portrait(id, st) {
    var key = id + st;
    if (portraits[key]) return portraits[key];
    if ((!ok && !setup()) || cv.width < 64 || cv.height < 64) return '';
    var side = Math.min(256, cv.width, cv.height), keep = clock;
    clock = 1.1;
    begin(THEME.arena, [1.2, 1.25, 2.9], [0, 0.64, 0], 0.46, { w: side, h: side });
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    contorno = true; drawPet(id, st, 0, 0, 0, 0.5, st === 3 ? 0.82 : 0.95, 1.1, 0); contorno = false;
    var c = document.createElement('canvas'); c.width = c.height = side;
    c.getContext('2d').drawImage(cv, 0, cv.height - side, side, side, 0, 0, side, side);
    clock = keep;
    return (portraits[key] = c.toDataURL());
  }
  function retratoHeroi(h, chave) {
    var key = 'h_' + chave;
    if (portraits[key]) return portraits[key];
    if ((!ok && !setup()) || cv.width < 64 || cv.height < 64) return '';
    var side = Math.min(256, cv.width, cv.height), keep = clock;
    clock = 1.1;
    begin(THEME.arena, [1.1, 1.35, 3.1], [0, 0.68, 0], 0.52, { w: side, h: side });
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    contorno = true; human(trs(0, 0, 0, 0.45), h, 0, 0); contorno = false;
    var c = document.createElement('canvas'); c.width = c.height = side;
    c.getContext('2d').drawImage(cv, 0, cv.height - side, side, side, 0, 0, side, side);
    clock = keep;
    return (portraits[key] = c.toDataURL());
  }
  function retrato(id) {
    var key = 'm_' + id, d = G.data.monsters[id];
    if (portraits[key] !== undefined) return portraits[key];
    if (!d || !DRAW[id] || (!ok && !setup()) || cv.width < 64 || cv.height < 64) return '';
    var side = Math.min(160, cv.width, cv.height), keep = clock;
    var alto = id === 'colosso' ? 4.4 : /kraken|devorador|rainha|fenix_negra|roc/.test(id) ? 4.1 : id === 'farao' ? 3.4 : d.boss ? 2.8 : 1.45;
    clock = 1.1;
    begin(THEME.arena, [alto * 0.42, alto * 0.62, alto * 1.05], [0, alto * 0.36, 0], 0.55, { w: side, h: side });
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    contorno = true; DRAW[id](trs(0, 0, 0, 0.35), 1.1, 0); contorno = false;
    var c = document.createElement('canvas'); c.width = c.height = side;
    c.getContext('2d').drawImage(cv, 0, cv.height - side, side, side, 0, 0, side, side);
    clock = keep;
    return (portraits[key] = c.toDataURL());
  }
  /* cena do duelo: estádio, torcida, os dois heróis e os pets; hit = {who, a, k 0..1} */
  var AX = -200;
  function arenaScene(out, sc) {
    if ((!ok && !setup()) || cv.width < 64) return;
    var W = Math.min(out.width, cv.width), H = Math.round(W * out.height / out.width);
    if (H > cv.height) { H = cv.height; W = Math.round(H * out.width / out.height); }
    var keep = clock;
    clock = performance.now() / 1000;
    var shake = sc.hit && sc.hit.a === 'pow' && sc.hit.k > 0.5 && sc.hit.k < 0.75 ? Math.sin(clock * 70) * 0.09 : 0;
    var ph = begin({ sky: '#2a1a52', fog: '#3c2766', sun: [0.8, 0.66, 0.5], amb: [0.66, 0.6, 0.8] }, [AX + shake, 3.9, AX + 9.3], [AX, 0.8, AX], Math.max(0.64, 2 * Math.atan(Math.tan(0.32) * 1.5 / (W / H))), { w: W, h: H });
    put(mesh.ball, trs(AX + 5, 6, AX - 14, 0, 0, 0, 2.2), color('#fff1c4'), { e: 1 });
    put(mesh.cyl, trs(AX, -0.6, AX, 0, 0, 0, 13, 1.1, 8), color('#4a3a6e'));
    put(mesh.cyl, trs(AX, -0.02, AX, 0, 0, 0, 9.6, 0.08, 5.6), color('#c9a878'));
    put(mesh.cyl, trs(AX, 0.01, AX, 0, 0, 0, 8.2, 0.05, 4.6), color('#e2c794'));
    put(mesh.cyl, trs(AX, 0.035, AX, 0, 0, 0, 2.2, 0.02, 2.2), color('#8f6be0'), { e: 0.4, a: 0.8 });
    var i, r;
    for (r = 0; r < 3; r++) {
      put(mesh.box, trs(AX, r * 0.45, AX - 3.6 - r * 0.8, 0, 0, 0, 13, 0.9, 0.8), color(['#5a4a86', '#4a3b74', '#3c2f62'][r]));
      for (i = 0; i < 17; i++) {
        var cx = AX - 6 + i * 0.75 + (r % 2) * 0.3, jump = Math.max(0, Math.sin(clock * (sc.over ? 9 : 3) + i * 1.7 + r)) * (sc.over || sc.hit ? 0.22 : 0.06);
        var cz = AX - 3.6 - r * 0.8;
        put(mesh.ball, trs(cx, 0.68 + r * 0.45 + jump, cz, 0, 0, 0, 0.34, 0.4, 0.3), color(['#e0525b', '#4aa8ff', '#52d67a', '#ffc93c', '#c98dff'][(i + r * 2) % 5]));
        put(mesh.ball, trs(cx, 0.98 + r * 0.45 + jump, cz, 0, 0, 0, 0.24), color(['#f0c4a0', '#c98d65', '#7a4a2c'][(i * 3 + r) % 3]));
      }
    }
    [-5.2, -2.6, 2.6, 5.2].forEach(function (x, n) {
      put(mesh.cyl, trs(AX + x, 1.3, AX - 2.9, 0, 0, 0, 0.42, 2.6, 0.42), color('#b9b0d8'));
      put(mesh.box, trs(AX + x, 2.7, AX - 2.9, 0, 0, 0, 0.66, 0.2, 0.66), color('#d8d0f0'));
      put(mesh.cone, trs(AX + x, 3.1, AX - 2.9, 0, 0, 0, 0.42, 0.6 + Math.sin(clock * 9 + n * 2) * 0.14, 0.42), color('#ffb02e'), { e: 1 });
      put(mesh.ball, trs(AX + x, 3.05, AX - 2.9, 0, 0, 0, 1.1), color('#ff8a2a'), { e: 1, a: 0.18 });
      if (n === 1 || n === 2) put(mesh.box, trs(AX + x / 2.2, 2, AX - 3.1, 0, 0, Math.sin(clock + n) * 0.03, 0.8, 1.5, 0.04), color(n === 1 ? '#3b6fd4' : '#c23b4e'), { e: 0.25 });
    });
    var h = sc.hit, wave = h ? Math.sin(Math.min(1, h.k) * Math.PI) : 0;
    sc.l.forEach(function (f, side) {
      var dir = side ? -1 : 1, mine = h && h.who === side, got = h && h.who === 1 - side && (h.a === 'atk' || h.a === 'pow') && h.k > 0.5;
      var x = AX + (side ? 1.95 : -1.95) + (mine && h.a === 'atk' ? dir * wave * 2.8 : 0) + (mine && h.a === 'pow' ? -dir * wave * 0.25 : 0) - (got ? dir * wave * 0.35 : 0);
      var y = mine && h.a === 'atk' ? wave * 0.35 : 0, down = sc.over && f.hp <= 0;
      shadow(x, AX + 0.3, 0.45);
      flash = got && h.k < 0.72 ? 1 : 0;
      var base = down ? trs(x, 0.25, AX + 0.3, dir * 1.4, -1.45, 0, 1.35) : trs(x, y + (sc.over ? Math.abs(Math.sin(clock * 6)) * 0.25 : 0), AX + 0.3, dir * 1.2, 0, 0, 1.35);
      human(base, f.look, mine && h.a === 'atk' ? h.k * 14 : 0, mine && h.a === 'atk' ? wave : 0);
      flash = 0;
      var slots = [[-1.1, -0.85], [-0.55, 1.25], [-1.55, 0.3]];
      f.pets.forEach(function (p, n) {
        var px = AX + (side ? 1.95 : -1.95) + dir * slots[n][0] * 0.95 + (mine && (h.a === 'atk' || h.a === 'pow') ? dir * Math.sin(Math.max(0, Math.min(1, h.k * 1.3 - n * 0.12)) * Math.PI) * 1.1 : 0);
        var pz = AX + 0.3 + slots[n][1];
        shadow(px, pz, 0.3);
        drawPet(p.id, p.st, px, mine && h.a === 'atk' ? wave * 0.2 : 0, pz, dir * 1.15, 0.95, clock + n + side * 2, mine ? h.k * 12 : 0, { move: mine && h.a === 'atk' ? 1 : 0 });
      });
      if (f.guard) { put(mesh.ball, trs(x + dir * 0.15, 0.95, AX + 0.3, 0, 0, 0, 1.9, 2.1, 1.9), color('#7ad7ff'), { e: 1, a: 0.22 }); }
      if (mine && h.a === 'pot') { for (i = 0; i < 3; i++) spark(x + (Math.random() - 0.5) * 0.8, 0.3 + Math.random(), AX + 0.3, '#7dff9a', 1, 0.2, 0.25, 1.2, 0.8); }
      if (mine && h.a === 'def') spark(x, 1, AX + 0.3, '#bdf3ff', 2, 1, 0.2, 0.2, 0.5);
      if (got && h.k < 0.7) spark(x, 1 + Math.random() * 0.5, AX + 0.3, h.a === 'pow' ? '#ffb02e' : '#ffffff', 5, 2.4, 0.3, 0.6, 0.6);
    });
    if (h && h.a === 'pow' && h.k < 0.62) {
      var d = h.who ? -1 : 1, ox = AX - d * 2.1 + d * 4.2 * (h.k / 0.62);
      put(mesh.ball, trs(ox, 1.1, AX + 0.3, 0, 0, 0, 0.55), color('#ffffff'), { e: 1 });
      put(mesh.ball, trs(ox, 1.1, AX + 0.3, 0, 0, 0, 1.15), color('#ff8a2a'), { e: 1, a: 0.5 });
      spark(ox, 1.1, AX + 0.3, '#ffd23f', 3, 1, 0.3, 0, 0.4);
    }
    if (sc.over && Math.random() < 0.6) spark(AX + (Math.random() - 0.5) * 8, 3.5, AX + (Math.random() - 0.5) * 3, ['#ffd23f', '#ff5a6e', '#4aa8ff', '#52d67a'][Math.floor(Math.random() * 4)], 1, 0.4, 0.2, -0.6, 2);
    var dt = lastT ? Math.max(0, Math.min(0.05, clock - lastT)) : 0;
    lastT = clock;
    drawParts(dt, ph);
    var g = out.getContext('2d');
    g.clearRect(0, 0, out.width, out.height);
    g.drawImage(cv, 0, cv.height - H, W, H, 0, 0, out.width, out.height);
    gl.clearColor(0.08, 0.05, 0.16, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    clock = keep;
  }

  G.render = { retratoHeroi: retratoHeroi, retrato: retrato, portrait: portrait, arenaScene: arenaScene, cover: cover, frame: frame, preview: preview, burst: function (x, y, c) { if (ok) spark(x, 0.8, y, c, 40, 2.5, 0.35, 0.8, 1.1); }, ok: function () { return ok || setup(); } };
})();
