/* Bot do Discord de A Última Aurora — roda no Cloudflare Workers (plano grátis).
   Segredos (cadastrados no Cloudflare, NUNCA escritos aqui):
     DISCORD_PUBLIC_KEY, DISCORD_TOKEN, FIREBASE_SERVICE_ACCOUNT
   Depois de publicar: abra https://SEU-BOT.workers.dev/registrar uma vez. */

const DB = 'https://aventura-49906-default-rtdb.firebaseio.com';
const JOGO = 'https://aultimaaurora.github.io/';
const CAT = {"itens":{"potion":"Poção","ether":"Éter","superpotion":"Superpoção","elixir":"Elixir","pocao_ouro":"Poção da Fortuna","pocao_xp":"Poção da Sabedoria","herb":"Erva da Floresta","crystal":"Cristal","ember":"Brasa Viva","scale":"Escama de Dragão"},"armas":{"madeira":"Espada de Treino","ferro":"Espada de Ferro","machado":"Machado do Lenhador","lanca":"Lança da Maré","cristal":"Lâmina de Cristal","brasa":"Espada em Brasa","martelo":"Martelo de Baruk","gelo":"Lança do Yeti","presa":"Presa de Ignar","aurora":"Lâmina da Aurora","coral":"Tridente de Coral","vidro":"Cimitarra de Vidro","prisma":"Machado Prisma","celeste":"Martelo Celeste","infinito":"Lâmina das Mil Auroras","criador":"Espada do Criador","juizo":"Martelo do Juízo"},"armaduras":{"tecido":"Roupa de Viagem","couro":"Colete de Couro","ferro":"Cota de Ferro","cristal":"Armadura de Cristal","brasa":"Armadura de Brasa","escama":"Armadura de Escamas","coral":"Couraça de Coral","areia":"Manto do Faraó","celeste":"Armadura Celeste","vazio":"Armadura do Abismo","divina":"Armadura do Criador"},"pets":{"fagulha":"Fagulha","brotinho":"Brotinho","gotinha":"Gotinha","pedrinho":"Pedrinho","morcegaz":"Morcegaz","cogumelo":"Fungo Ancião","sapinho":"Sapo Saltador","coruja":"Coruja Sábia","kitsune":"Kitsune","golem_cristal":"Golem de Cristal","tartaruga":"Tartaruga Anciã","escorpiao":"Escorpião Rubi","grifo":"Grifo","cerbero":"Cérbero","lobo":"Lobo Boreal","unicornio":"Unicórnio","raiju":"Raiju","leviata":"Leviatã","pantera":"Pantera Sombria","manticora":"Mantícora","glacius":"Glacius","fenix":"Fênix","hidra":"Hidra","leao":"Leão Solar","umbra":"Umbra","serafim":"Serafim","kirin":"Kirin","solaris":"Solaris","nyx":"Nyx","baleia":"Baleia Celeste","imperial":"Fênix Imperial","draco_criador":"Dragão do Criador","astral":"Raposa Astral","prisma":"Tigre Prisma"},"chefes":{"golem_pedra":"Golem de Pedra","yeti":"Yeti Ancião","dragao":"Dragão Ancestral","rei_sombrio":"Rei Sombrio","morvan":"Morvan, o Manto Verde","nyx":"Nyx, a Rainha Sem Rosto","kraken":"Kraken, o Abraço do Mar","farao":"Amun, o Faraó sem Sombra","rainha":"Vidrina, a Rainha Tecelã","fenix_negra":"Cinza, a Fênix Negra","devorador":"Umbros, o Devorador de Sóis","roc":"Roc, o Pássaro do Trovão"},"xp":[40,65,200,280,375,480,600,730,865,1525,1760,2010,2270,2545,2830,3130,3440,3760,4090,4435,4785,5150,5525,5905,6300,6700,7110,7535,7965,11200,11800,12410,13030,13660,14300,14955,15620,16295,16985,17680,18390,19105,19835,20575,21320,22080,22850,23630,24415,25215,26025,26840,27670,28505,29350,30205,31070,31940,32825,33715,34615,35525,36445,37370,38305,39250,40205,41165,42135,43115,44100,45095,46100,47110,48130,49160,50195,51240,52295,53355,54420,55500,56585,57675,58775,59885,61000,62125,63255,64395,65540,66695,67855,69025,70200,71385,72575,73775,74980,76195]};
const PRECOS = { potion: 25, ether: 35, herb: 40, superpotion: 90, pocao_ouro: 300, pocao_xp: 300 };
const COR = 0x8a6cff, OURO = 0xffd166, VERMELHO = 0xff4a5a, VERDE = 0x2fa86a;

/* ================= Firebase ================= */
let chave = null;
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const txt = (s) => new TextEncoder().encode(s);
async function token(env) {
  if (chave && chave.ate > Date.now()) return chave.t;
  const conta = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT), agora = Math.floor(Date.now() / 1000);
  const corpo = b64(txt(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))) + '.' + b64(txt(JSON.stringify({
    iss: conta.client_email, aud: 'https://oauth2.googleapis.com/token', iat: agora, exp: agora + 3600,
    scope: 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email' })));
  const pem = atob(conta.private_key.replace(/-----[^-]+-----|\s/g, ''));
  const der = Uint8Array.from(pem, (c) => c.charCodeAt(0));
  const k = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const jwt = corpo + '.' + b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', k, txt(corpo)));
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + jwt });
  const j = await r.json();
  if (!j.access_token) throw new Error('O Firebase recusou a chave do bot.');
  chave = { t: j.access_token, ate: Date.now() + 3000000 };
  return chave.t;
}
async function fb(env, caminho, metodo, valor) {
  const r = await fetch(DB + '/' + caminho + '.json', { method: metodo || 'GET',
    headers: { authorization: 'Bearer ' + await token(env), 'content-type': 'application/json' },
    body: valor === undefined ? undefined : JSON.stringify(valor) });
  if (!r.ok) throw new Error('Firebase respondeu ' + r.status);
  return r.json();
}
const ler = (env, c) => fb(env, c);
const por = (env, c, v) => fb(env, c, 'PUT', v);
const juntar = (env, c, v) => fb(env, c, 'PATCH', v);
const novo = (env, c, v) => fb(env, c, 'POST', v).then((r) => r.name);
const apagar = (env, c) => fb(env, c, 'DELETE');

/* ================= Discord ================= */
async function api(env, caminho, metodo, corpo) {
  const r = await fetch('https://discord.com/api/v10' + caminho, { method: metodo || 'GET',
    headers: { authorization: 'Bot ' + env.DISCORD_TOKEN, 'content-type': 'application/json' },
    body: corpo ? JSON.stringify(corpo) : undefined });
  if (!r.ok) throw new Error('Discord respondeu ' + r.status);
  return r.status === 204 ? null : r.json();
}
const embed = (titulo, descricao, cor, campos) => ({ title: titulo, description: descricao, color: cor || COR, fields: campos });
const limpo = (s, n) => String(s == null ? '' : s).replace(/[@*_`~|>\\]/g, '').trim().slice(0, n || 100);
const num = (n) => Math.floor(Number(n) || 0).toLocaleString('pt-BR');
class Aviso extends Error {}
const erro = (m) => { throw new Aviso(m); };

/* ================= dados do jogo ================= */
const json = (s) => { try { return JSON.parse(s); } catch (e) { return null; } };
async function uidDe(env, discordId) { return ler(env, 'bot/links/' + discordId); }
async function jogador(env, discordId) {
  const uid = await uidDe(env, discordId);
  if (!uid) erro('Conta não vinculada. No jogo, abra o Menu → Discord, e use **/vincular**.');
  const linha = await ler(env, 'saves/' + uid), save = linha && json(linha.json);
  if (!save) erro('Ainda não achei o progresso dessa conta. Jogue um pouco logado e tente de novo.');
  return { uid, save };
}
async function todosSaves(env) {
  const [saves, bans] = await Promise.all([ler(env, 'saves'), ler(env, 'bans')]);
  return Object.entries(saves || {}).map(([uid, v]) => ({ uid, save: json(v.json) }))
    .filter((x) => x.save && x.save.name && !x.save.admin && !(bans && bans[x.uid]));
}
async function acharPorNome(env, nome) {
  const alvo = String(nome).trim().toLowerCase();
  const [rank, online] = await Promise.all([ler(env, 'ranking'), ler(env, 'presence')]);
  const achados = new Set();
  for (const mapa of [rank, online]) for (const [uid, v] of Object.entries(mapa || {})) if (String(v.name).toLowerCase() === alvo) achados.add(uid);
  return [...achados];
}
const chefesDe = (save) => Object.keys(CAT.chefes).filter((b) => (save.flags || {})['boss_' + b]);
async function presentear(env, uid, presente) { return novo(env, 'gifts/to/' + uid, Object.assign({ ts: Date.now() }, presente)); }
async function reservado(env, uid) {
  const fila = await ler(env, 'gifts/to/' + uid);
  return Object.values(fila || {}).reduce((t, g) => t + (g.type === 'cobranca' ? Number(g.n) || 0 : Number(g.cost) || 0), 0);
}
function nomeItem(tipo, id) {
  const m = { item: CAT.itens, pet: CAT.pets, weapon: CAT.armas, armor: CAT.armaduras }[tipo] || {};
  return m[id] || id;
}
/* aceita o nome ou o código do item, sem ligar para acento */
const semAcento = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function achar(mapa, texto) {
  const t = semAcento(texto);
  return Object.keys(mapa).find((id) => id === t || semAcento(mapa[id]) === t) || Object.keys(mapa).find((id) => semAcento(mapa[id]).includes(t));
}
async function registro(env, quem, acao) { await novo(env, 'bot/logs', { quem, acao: acao.slice(0, 300), ts: Date.now() }); }
async function canal(env, tipo) { return ler(env, 'bot/config/' + tipo); }
async function postar(env, tipo, e) {
  const id = await canal(env, tipo);
  if (!id) return false;
  await api(env, '/channels/' + id + '/messages', 'POST', { embeds: [e], allowed_mentions: { parse: [] } });
  return true;
}

/* ================= rankings ================= */
async function ranking(env, tipo) {
  if (tipo === 'clas') return rankingClas(env);
  const lista = await todosSaves(env);
  const rank = await ler(env, 'ranking') || {};
  const modos = {
    geral: ['🏆 Ranking geral', (x) => (rank[x.uid] || {}).score || x.save.level * 100 + chefesDe(x.save).length * 500, (x, v) => num(v) + ' pontos'],
    nivel: ['⭐ Maiores níveis', (x) => x.save.level, (x, v) => 'nível ' + v],
    moedas: ['🪙 Maiores fortunas', (x) => x.save.gold, (x, v) => num(v) + ' de ouro'],
    chefes: ['👑 Caçadores de chefes', (x) => chefesDe(x.save).length, (x, v) => v + ' de ' + Object.keys(CAT.chefes).length + ' chefes']
  };
  const [titulo, valor, mostrar] = modos[tipo] || modos.geral;
  const topo = lista.map((x) => [x, valor(x)]).sort((a, b) => b[1] - a[1]).slice(0, 10);
  return embed(titulo, topo.map(([x, v], i) => (['🥇', '🥈', '🥉'][i] || '**' + (i + 1) + '.**') + ' ' + limpo(x.save.name, 20) + ' — ' + mostrar(x, v)).join('\n') || 'Ainda não há jogadores.', OURO);
}
async function rankingClas(env) {
  const [clans, membros, rank] = await Promise.all([ler(env, 'clans'), ler(env, 'members'), ler(env, 'ranking')]);
  const topo = Object.entries(clans || {}).map(([id, c]) => {
    const uids = Object.keys((membros || {})[id] || {});
    return { nome: c.name, n: uids.length, pts: uids.reduce((t, u) => t + (((rank || {})[u] || {}).score || 0), 0) };
  }).sort((a, b) => b.pts - a.pts).slice(0, 10);
  return embed('🛡️ Melhores clãs', topo.map((c, i) => '**' + (i + 1) + '.** ' + limpo(c.nome, 16) + ' — ' + num(c.pts) + ' pontos · ' + c.n + ' membro(s)').join('\n') || 'Nenhum clã ainda. Crie o primeiro com **/clan criar**.', OURO);
}

/* ================= clãs ================= */
async function meuCla(env, uid) {
  const id = await ler(env, 'userClan/' + uid);
  if (!id) return null;
  const [cla, membros] = await Promise.all([ler(env, 'clans/' + id), ler(env, 'members/' + id)]);
  return cla && membros && membros[uid] ? { id, cla, membros } : null;
}
async function comandoClan(env, i, sub, o) {
  const { uid, save } = await jogador(env, i.user);
  if (sub === 'ranking') return rankingClas(env);
  const meu = await meuCla(env, uid);
  if (sub === 'criar') {
    if (meu) erro('Você já está no clã **' + limpo(meu.cla.name, 16) + '**. Use /clan sair primeiro.');
    const nome = limpo(o.nome, 16);
    if (nome.length < 3) erro('O nome precisa ter de 3 a 16 letras.');
    const clans = await ler(env, 'clans');
    if (Object.values(clans || {}).some((c) => semAcento(c.name) === semAcento(nome))) erro('Já existe um clã com esse nome.');
    const id = await novo(env, 'clans', { name: nome, owner: uid, priv: false });
    await por(env, 'members/' + id + '/' + uid, { name: save.name.slice(0, 20), level: save.level });
    await por(env, 'userClan/' + uid, id);
    return embed('🛡️ Clã criado', 'O clã **' + nome + '** nasceu. Você é o líder.', VERDE);
  }
  if (!meu) erro('Você não está em um clã. Use /clan criar, ou aceite um convite no Correio do jogo.');
  const nomes = Object.values(meu.membros), dono = meu.membros[meu.cla.owner];
  if (sub === 'perfil') return embed('🛡️ ' + limpo(meu.cla.name, 16), limpo(meu.cla.msg || 'Sem recado.', 120), COR, [
    { name: 'Líder', value: limpo(dono ? dono.name : '—', 20), inline: true }, { name: 'Membros', value: String(nomes.length), inline: true },
    { name: 'Entrada', value: meu.cla.priv ? 'Só com convite' : 'Aberta', inline: true }]);
  if (sub === 'membros') return embed('🛡️ Membros de ' + limpo(meu.cla.name, 16), nomes.sort((a, b) => (b.level || 0) - (a.level || 0)).slice(0, 40).map((m) => '• ' + limpo(m.name, 20) + ' — nível ' + (m.level || 1)).join('\n'));
  if (sub === 'convidar') {
    if (meu.cla.owner !== uid) erro('Só o líder pode convidar.');
    const outro = await uidDe(env, o.jogador);
    if (!outro) erro('Essa pessoa ainda não vinculou o jogo (/vincular).');
    if (outro === uid) erro('Você já está no clã.');
    await por(env, 'invites/' + outro + '/' + meu.id, { name: meu.cla.name, from: save.name.slice(0, 20), ts: Date.now() });
    return embed('📨 Convite enviado', '<@' + o.jogador + '>, o convite para **' + limpo(meu.cla.name, 16) + '** está no Correio do jogo.', VERDE);
  }
  if (sub === 'sair') {
    const outros = Object.keys(meu.membros).filter((k) => k !== uid);
    if (meu.cla.owner === uid && outros.length) await por(env, 'clans/' + meu.id + '/owner', outros[0]);
    await apagar(env, 'members/' + meu.id + '/' + uid);
    if (meu.cla.owner === uid && !outros.length) await apagar(env, 'clans/' + meu.id);
    await apagar(env, 'userClan/' + uid);
    return embed('👋 Você saiu', 'Você não faz mais parte de **' + limpo(meu.cla.name, 16) + '**.');
  }
}

/* ================= comandos ================= */
const barra = (a, b) => { const n = Math.max(0, Math.min(10, Math.round(a / b * 10))); return '▰'.repeat(n) + '▱'.repeat(10 - n); };
const C = {
  async vincular(env, i, o) {
    const uids = await acharPorNome(env, o.heroi), codigo = String(o.codigo).trim().toUpperCase();
    for (const uid of uids.slice(0, 5)) {
      const linha = await ler(env, 'saves/' + uid), save = linha && json(linha.json);
      if (save && save.discord && save.discord === codigo) {
        /* uma conta do jogo fica ligada a um Discord só */
        const links = await ler(env, 'bot/links') || {};
        for (const [d, u] of Object.entries(links)) if (u === uid && d !== i.user) await apagar(env, 'bot/links/' + d);
        await por(env, 'bot/links/' + i.user, uid);
        return embed('🔗 Conta vinculada', 'Bem-vindo, **' + limpo(save.name, 20) + '**! Use /perfil.', VERDE);
      }
    }
    erro('Não conferiu. No jogo (logado), abra Menu → Discord, espere uns 10 segundos e digite o nome do herói e o código exatamente como aparecem.');
  },
  async perfil(env, i, o) {
    const { uid, save } = await jogador(env, o.jogador || i.user);
    const meu = await meuCla(env, uid);
    return embed('👤 ' + limpo(save.name, 20), 'Nível **' + save.level + '**', COR, [
      { name: '🪙 Ouro', value: num(save.gold), inline: true }, { name: '⚔️ Monstros', value: num(Object.values(save.kills || {}).reduce((a, b) => a + b, 0)), inline: true },
      { name: '👑 Chefes', value: chefesDe(save).length + ' / ' + Object.keys(CAT.chefes).length, inline: true },
      { name: '🛡️ Clã', value: meu ? limpo(meu.cla.name, 16) : 'Nenhum', inline: true },
      { name: '🗡️ Arma', value: CAT.armas[(save.gear || {}).weapon] || 'Nenhuma', inline: true },
      { name: '🥋 Armadura', value: CAT.armaduras[(save.gear || {}).armor] || 'Nenhuma', inline: true }]);
  },
  async inventario(env, i) {
    const { save } = await jogador(env, i.user);
    const itens = Object.entries(save.inventory || {}).filter(([id, n]) => CAT.itens[id] && n > 0).map(([id, n]) => n + '× ' + CAT.itens[id]);
    const donos = (m, nomes) => Object.keys(m || {}).map((id) => nomes[id]).filter(Boolean);
    const pets = (save.pets || []).map((p) => (CAT.pets[p.id] || p.id) + (p.st > 1 ? ' ' + '★'.repeat(p.st) : ''));
    const lista = (l) => (l.join(', ') || 'Nada ainda').slice(0, 1000);
    return embed('🎒 Inventário de ' + limpo(save.name, 20), null, COR, [
      { name: '🧪 Itens', value: lista(itens) }, { name: '🗡️ Armas', value: lista(donos((save.gear || {}).owned, CAT.armas)) },
      { name: '🥋 Armaduras', value: lista(donos((save.gear || {}).arms, CAT.armaduras)) }, { name: '🐾 Pets (' + pets.length + ')', value: lista(pets) }]);
  },
  async progresso(env, i) {
    const { save } = await jogador(env, i.user);
    const max = save.level >= 100, precisa = CAT.xp[save.level - 1] || 1, chefes = chefesDe(save);
    return embed('📈 Evolução de ' + limpo(save.name, 20), 'Nível **' + save.level + '** de 100\n' + (max ? 'Nível máximo!' : barra(save.xp, precisa) + '  ' + num(save.xp) + ' / ' + num(precisa) + ' XP'), COR,
      [{ name: '👑 Chefes derrotados', value: (chefes.map((b) => CAT.chefes[b]).join(', ') || 'Nenhum ainda').slice(0, 1000) }]);
  },
  async moedas(env, i) {
    const { uid, save } = await jogador(env, i.user), r = await reservado(env, uid);
    return embed('🪙 Saldo', '**' + num(save.gold) + '** de ouro' + (r ? '\n' + num(r) + ' já comprometidos em compras no Correio.' : ''), OURO);
  },
  async vip(env, i) {
    const cargo = await canal(env, 'cargo_vip');
    const tem = cargo && i.cargos.includes(cargo);
    return embed('💎 VIP', tem ? 'Você **é VIP** no servidor.' : 'Você não é VIP no momento.' + (cargo ? '' : '\nO cargo VIP ainda não foi configurado.'), tem ? OURO : COR);
  },
  async ranking(env, i, o) { return ranking(env, o.tipo || 'geral'); },
  clan: comandoClan,

  async eventos(env) {
    const [boss, aviso] = await Promise.all([ler(env, 'events/boss'), ler(env, 'events/notice')]);
    const ativo = boss && !boss.over && boss.ends > Date.now();
    return embed('🎉 Eventos', ativo ? '**Colosso invocado!** Termina <t:' + Math.floor(boss.ends / 1000) + ':R>. Entre no jogo para lutar: ' + JOGO : 'Nenhum evento ativo agora. Aviso quando começar.', ativo ? VERMELHO : COR,
      aviso && aviso.text ? [{ name: '📣 Último aviso', value: limpo(aviso.text, 120) }] : undefined);
  },
  async evento(env, i) {
    const boss = await ler(env, 'events/boss');
    if (!boss || boss.over || boss.ends < Date.now()) erro('Não há evento ativo agora.');
    await por(env, 'bot/inscritos/' + boss.id + '/' + i.user, Date.now());
    const todos = await ler(env, 'bot/inscritos/' + boss.id);
    return embed('⚔️ Presença confirmada', '<@' + i.user + '> vai à luta! Já são **' + Object.keys(todos || {}).length + '**.\nAbra o jogo e aceite o chamado: ' + JOGO, VERDE);
  },
  async recompensas(env, i) {
    const { uid, save } = await jogador(env, i.user);
    const [meus, gerais] = await Promise.all([ler(env, 'gifts/to/' + uid), ler(env, 'gifts/all')]);
    const n = Object.values(meus || {}).filter((g) => g.type !== 'cobranca').length +
      Object.entries(gerais || {}).filter(([k, g]) => !(save.flags || {})['gift_' + k] && Date.now() - g.ts < 30 * 86400000).length;
    return embed('🎁 Recompensas', (n ? '**' + n + '** presente(s) esperando no Correio do jogo.' : 'Nada no Correio agora.') + '\nTem um código? Use **/resgatar**.\nO presente do dia aparece ao entrar no jogo.', OURO);
  },
  async resgatar(env, i, o) {
    const { uid } = await jogador(env, i.user);
    const cod = String(o.codigo).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const c = cod && await ler(env, 'bot/codigos/' + cod);
    if (!c) erro('Código inválido. (Os códigos antigos do jogo se usam dentro do jogo, na Loja.)');
    const usados = c.usados || {};
    if (usados[uid]) erro('Você já usou esse código.');
    if (c.usos && Object.keys(usados).length >= c.usos) erro('Esse código já esgotou.');
    await por(env, 'bot/codigos/' + cod + '/usados/' + uid, Date.now());
    await presentear(env, uid, { type: 'gold', n: c.ouro });
    return embed('🎁 Código resgatado', '**' + num(c.ouro) + ' de ouro** está no Correio do jogo.', VERDE);
  },

  async loja() {
    return embed('🛒 Loja da Aurora', Object.entries(PRECOS).map(([id, p]) => '**' + CAT.itens[id] + '** — ' + num(p) + ' 🪙').join('\n') + '\n\nUse **/comprar**. O item chega no Correio do jogo e o ouro é cobrado quando você pegar.', OURO);
  },
  async comprar(env, i, o) {
    const { uid, save } = await jogador(env, i.user);
    const preco = PRECOS[o.item], q = Math.max(1, Math.min(50, o.quantidade || 1));
    if (!preco) erro('Item não encontrado.');
    const total = preco * q, livre = save.gold - await reservado(env, uid);
    if (total > livre) erro('Ouro insuficiente: custa ' + num(total) + ' e você tem ' + num(Math.max(0, livre)) + ' livres.');
    await presentear(env, uid, { type: 'item', id: o.item, n: q, cost: total });
    await novo(env, 'bot/compras/' + uid, { item: o.item, n: q, total, ts: Date.now() });
    return embed('✅ Compra feita', q + '× **' + CAT.itens[o.item] + '** por ' + num(total) + ' 🪙. Pegue no Correio do jogo.', VERDE);
  },
  async 'meus-itens'(env, i) {
    const uid = await uidDe(env, i.user);
    if (!uid) erro('Use /vincular primeiro.');
    const c = Object.values(await ler(env, 'bot/compras/' + uid) || {}).sort((a, b) => b.ts - a.ts).slice(0, 15);
    return embed('🧾 Suas compras', c.map((x) => '<t:' + Math.floor(x.ts / 1000) + ':d> · ' + x.n + '× ' + (CAT.itens[x.item] || x.item) + ' — ' + num(x.total) + ' 🪙' + (x.para ? ' (presente para ' + limpo(x.para, 20) + ')' : '')).join('\n') || 'Nenhuma compra ainda.');
  },
  async presentear(env, i, o) {
    if ((await canal(env, 'presentes')) === 'nao') erro('O envio de presentes está desligado.');
    const { uid, save } = await jogador(env, i.user), outro = await jogador(env, o.jogador);
    const preco = PRECOS[o.item], q = Math.max(1, Math.min(20, o.quantidade || 1));
    if (!preco) erro('Item não encontrado.');
    if (outro.uid === uid) erro('Use /comprar para você mesmo.');
    const total = preco * q, livre = save.gold - await reservado(env, uid);
    if (total > livre) erro('Ouro insuficiente: custa ' + num(total) + '.');
    await presentear(env, uid, { type: 'cobranca', n: total });
    await presentear(env, outro.uid, { type: 'item', id: o.item, n: q });
    await novo(env, 'bot/compras/' + uid, { item: o.item, n: q, total, para: outro.save.name, ts: Date.now() });
    return embed('🎁 Presente enviado', '<@' + o.jogador + '> ganhou ' + q + '× **' + CAT.itens[o.item] + '**. Está no Correio do jogo.', VERDE);
  },

  /* ---------- administração ---------- */
  async anunciar(env, i, o) {
    const titulo = limpo(o.titulo || 'Anúncio', 100), texto = String(o.texto).slice(0, 1500);
    const foi = await postar(env, 'anuncios', embed('📣 ' + titulo, texto, OURO));
    await por(env, 'events/notice', { text: texto.slice(0, 120), ts: Date.now() });
    await por(env, 'bot/estado/aviso', Date.now() + 5000);
    await registro(env, i.nome, 'anunciou: ' + titulo);
    return embed('✅ Anunciado', (foi ? 'Publicado no canal' : 'Canal de anúncios não configurado (/configurar)') + ' e avisado dentro do jogo.', VERDE);
  },
  async manutencao(env, i, o) {
    const texto = 'Manutenção: ' + String(o.mensagem).slice(0, 300);
    await postar(env, 'anuncios', embed('🛠️ Manutenção', String(o.mensagem).slice(0, 1000), VERMELHO));
    await por(env, 'events/notice', { text: texto.slice(0, 120), ts: Date.now() });
    await por(env, 'bot/estado/aviso', Date.now() + 5000);
    await registro(env, i.nome, texto);
    return embed('🛠️ Aviso enviado', 'Publicado no Discord e no jogo.', VERDE);
  },
  async 'dar-moedas'(env, i, o) {
    const alvo = await alvoDe(env, o), n = Math.max(1, Math.min(1000000, o.quantidade));
    await presentear(env, alvo.uid, { type: 'gold', n });
    await registro(env, i.nome, 'deu ' + n + ' de ouro para ' + alvo.nome);
    return embed('🪙 Enviado', num(n) + ' de ouro para **' + limpo(alvo.nome, 20) + '** (Correio do jogo).', VERDE);
  },
  async 'dar-item'(env, i, o) {
    const alvo = await alvoDe(env, o), mapa = { item: CAT.itens, pet: CAT.pets, weapon: CAT.armas, armor: CAT.armaduras }[o.tipo];
    const id = achar(mapa, o.nome);
    if (!id) erro('Não achei. Opções: ' + Object.values(mapa).join(', ').slice(0, 1500));
    const n = Math.max(o.tipo === 'weapon' || o.tipo === 'armor' ? 0 : 1, Math.min(99, o.quantidade == null ? 1 : o.quantidade));
    await presentear(env, alvo.uid, { type: o.tipo, id, n: o.tipo === 'weapon' || o.tipo === 'armor' ? (o.quantidade || 0) : n });
    await registro(env, i.nome, 'deu ' + nomeItem(o.tipo, id) + ' para ' + alvo.nome);
    return embed('🎁 Enviado', '**' + nomeItem(o.tipo, id) + '** para **' + limpo(alvo.nome, 20) + '** (Correio do jogo).', VERDE);
  },
  async 'criar-codigo'(env, i, o) {
    const cod = String(o.codigo).toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 30);
    if (cod.length < 4) erro('O código precisa de 4 ou mais letras/números.');
    await por(env, 'bot/codigos/' + cod, { ouro: Math.max(1, Math.min(100000, o.ouro)), usos: o.usos || 0, ts: Date.now() });
    if (o.anunciar) await postar(env, 'anuncios', embed('🎁 Código novo!', 'Use **/resgatar ' + cod + '** e ganhe ' + num(o.ouro) + ' de ouro.', OURO));
    await registro(env, i.nome, 'criou o código ' + cod);
    return embed('✅ Código criado', '`' + cod + '` — ' + num(o.ouro) + ' de ouro' + (o.usos ? ', ' + o.usos + ' usos' : ', usos sem limite') + '.', VERDE);
  },
  async banir(env, i, o) {
    const alvo = await alvoDe(env, o);
    if (o.acao === 'desbanir') await apagar(env, 'bans/' + alvo.uid);
    else {
      await por(env, 'bans/' + alvo.uid, { name: String(alvo.nome).slice(0, 20), ts: Date.now() });
      await apagar(env, 'ranking/' + alvo.uid); await apagar(env, 'presence/' + alvo.uid);
    }
    await registro(env, i.nome, (o.acao || 'banir') + ' ' + alvo.nome + (o.motivo ? ' — ' + o.motivo : ''));
    return embed('🔨 ' + (o.acao === 'desbanir' ? 'Desbanido' : 'Banido do jogo'), '**' + limpo(alvo.nome, 20) + '**' + (o.motivo ? '\nMotivo: ' + limpo(o.motivo, 200) : ''), VERMELHO);
  },
  async logs(env) {
    const l = Object.values(await ler(env, 'bot/logs') || {}).sort((a, b) => b.ts - a.ts).slice(0, 15);
    return embed('📋 Registros', l.map((x) => '<t:' + Math.floor(x.ts / 1000) + ':f> **' + limpo(x.quem, 30) + '** ' + limpo(x.acao, 150)).join('\n').slice(0, 4000) || 'Nada registrado.');
  },
  async configurar(env, i, o) {
    const feito = [];
    for (const k of ['anuncios', 'ranking', 'suporte', 'relatos', 'cargo_vip', 'presentes']) if (o[k] != null) { await por(env, 'bot/config/' + k, o[k]); feito.push(k); }
    if (o.ranking) await apagar(env, 'bot/estado/msgRanking');
    await registro(env, i.nome, 'configurou: ' + feito.join(', '));
    return embed('⚙️ Configuração', feito.length ? 'Salvo: ' + feito.join(', ') : 'Escolha pelo menos uma opção.', VERDE);
  },

  /* ---------- suporte ---------- */
  async suporte(env, i, o) {
    const id = await canal(env, 'suporte');
    if (!id) erro('O canal de suporte ainda não foi configurado.');
    const t = await api(env, '/channels/' + id + '/threads', 'POST', { name: ('suporte-' + i.nome).slice(0, 90), type: 12, invitable: false });
    await api(env, '/channels/' + t.id + '/thread-members/' + i.user, 'PUT');
    await api(env, '/channels/' + t.id + '/messages', 'POST', { embeds: [embed('🎫 Atendimento', String(o.assunto).slice(0, 1000) + '\n\nA equipe responde aqui.')], allowed_mentions: { parse: [] } });
    return embed('🎫 Atendimento aberto', 'Converse em <#' + t.id + '>.', VERDE);
  },
  reportar: (env, i, o) => relato(env, i, '🚩 Problema reportado', o.texto, 'problema'),
  bug: (env, i, o) => relato(env, i, '🐞 Bug', o.texto, 'bug'),
  sugestao: (env, i, o) => relato(env, i, '💡 Sugestão', o.texto, 'sugestao')
};
async function relato(env, i, titulo, texto, tipo) {
  await novo(env, 'bot/relatos', { tipo, quem: i.nome, id: i.user, texto: String(texto).slice(0, 1000), ts: Date.now() });
  await postar(env, 'relatos', embed(titulo, String(texto).slice(0, 1000) + '\n\n— <@' + i.user + '>', tipo === 'sugestao' ? OURO : VERMELHO));
  return embed('✅ Recebido', 'Obrigado! A equipe vai ver.', VERDE);
}
async function alvoDe(env, o) {
  if (o.jogador) {
    const uid = await uidDe(env, o.jogador);
    if (!uid) erro('Essa pessoa não vinculou o jogo. Use o campo heroi com o nome no jogo.');
    const s = await ler(env, 'saves/' + uid), save = s && json(s.json);
    return { uid, nome: save ? save.name : 'jogador' };
  }
  if (!o.heroi) erro('Diga quem: jogador (Discord) ou heroi (nome no jogo).');
  const uids = await acharPorNome(env, o.heroi);
  if (!uids.length) erro('Não achei esse herói.');
  if (uids.length > 1) erro('Há mais de um herói com esse nome. Use o campo jogador.');
  return { uid: uids[0], nome: limpo(o.heroi, 20) };
}

const ADMIN = ['anunciar', 'dar-moedas', 'dar-item', 'criar-codigo', 'banir', 'manutencao', 'logs', 'configurar'];
const PUBLICOS = ['ranking', 'eventos', 'evento', 'loja', 'presentear', 'clan'];

/* ================= lista de comandos (para o Discord) ================= */
const t = (name, description, extra) => Object.assign({ type: 3, name, description }, extra);
const inteiro = (name, description, extra) => Object.assign({ type: 4, name, description }, extra);
const pessoa = (name, description, extra) => Object.assign({ type: 6, name, description }, extra);
const sub = (name, description, options) => ({ type: 1, name, description, options });
const cmd = (name, description, options) => Object.assign({ name, description, options }, ADMIN.includes(name) ? { default_member_permissions: '8' } : {}, { contexts: [0] });
const escolhas = (o) => Object.entries(o).map(([value, name]) => ({ name, value }));
const itensLoja = Object.keys(PRECOS).map((id) => ({ name: CAT.itens[id] + ' (' + PRECOS[id] + ' de ouro)', value: id }));
const quem = [pessoa('jogador', 'Pessoa no Discord'), t('heroi', 'Nome do herói no jogo')];
const obrig = { required: true };
export const COMANDOS = [
  cmd('perfil', 'Perfil do jogador', [pessoa('jogador', 'Ver o perfil de outra pessoa')]),
  cmd('vincular', 'Liga sua conta do jogo ao Discord', [t('heroi', 'Nome do herói', obrig), t('codigo', 'Código do Menu → Discord, no jogo', obrig)]),
  cmd('inventario', 'Seus itens, equipamentos e pets'),
  cmd('progresso', 'Nível, XP e evolução'),
  cmd('moedas', 'Seu saldo de ouro'),
  cmd('vip', 'Seu status VIP'),
  cmd('ranking', 'Rankings do jogo', [t('tipo', 'Qual ranking', { choices: escolhas({ geral: 'geral', nivel: 'nível', moedas: 'moedas', chefes: 'chefes', clas: 'clãs' }) })]),
  cmd('clan', 'Clãs', [sub('criar', 'Cria um clã', [t('nome', 'Nome do clã (3 a 16 letras)', obrig)]), sub('perfil', 'Informações do seu clã'), sub('membros', 'Integrantes'),
    sub('convidar', 'Convida um jogador', [pessoa('jogador', 'Quem convidar', obrig)]), sub('sair', 'Sai do clã'), sub('ranking', 'Classificação dos clãs')]),
  cmd('eventos', 'Eventos ativos'),
  cmd('evento', 'Participar de eventos', [sub('participar', 'Confirma presença no evento ativo')]),
  cmd('recompensas', 'Recompensas disponíveis'),
  cmd('resgatar', 'Resgata um código promocional', [t('codigo', 'O código', obrig)]),
  cmd('loja', 'Catálogo da loja'),
  cmd('comprar', 'Compra um item', [t('item', 'Qual item', { required: true, choices: itensLoja }), inteiro('quantidade', 'Quantos', { min_value: 1, max_value: 50 })]),
  cmd('meus-itens', 'Suas compras'),
  cmd('presentear', 'Dá um item de presente', [pessoa('jogador', 'Quem ganha', obrig), t('item', 'Qual item', { required: true, choices: itensLoja }), inteiro('quantidade', 'Quantos', { min_value: 1, max_value: 20 })]),
  cmd('anunciar', 'Publica um anúncio oficial', [t('texto', 'O anúncio', obrig), t('titulo', 'Título')]),
  cmd('dar-moedas', 'Dá ouro a um jogador', [inteiro('quantidade', 'Quanto', { required: true, min_value: 1, max_value: 1000000 }), ...quem]),
  cmd('dar-item', 'Entrega um item', [t('tipo', 'Tipo', { required: true, choices: escolhas({ item: 'poção/item', pet: 'pet', weapon: 'arma', armor: 'armadura' }) }), t('nome', 'Nome do item', obrig), ...quem, inteiro('quantidade', 'Quantidade, estrelas do pet ou melhoria', { min_value: 0, max_value: 99 })]),
  cmd('criar-codigo', 'Cria um código promocional', [t('codigo', 'Ex.: AURORA2027', obrig), inteiro('ouro', 'Ouro que o código dá', { required: true, min_value: 1, max_value: 100000 }), inteiro('usos', 'Máximo de usos (vazio = sem limite)', { min_value: 1 }), { type: 5, name: 'anunciar', description: 'Anunciar o código?' }]),
  cmd('banir', 'Punições no jogo', [t('acao', 'O que fazer', { required: true, choices: escolhas({ banir: 'banir', desbanir: 'desbanir' }) }), ...quem, t('motivo', 'Motivo')]),
  cmd('manutencao', 'Avisa sobre manutenção', [t('mensagem', 'O que e quando', obrig)]),
  cmd('logs', 'Registros administrativos'),
  cmd('configurar', 'Canais e cargos do bot', [
    { type: 7, name: 'anuncios', description: 'Canal de anúncios e novidades', channel_types: [0, 5] },
    { type: 7, name: 'ranking', description: 'Canal do ranking automático', channel_types: [0] },
    { type: 7, name: 'suporte', description: 'Canal onde abrir atendimentos', channel_types: [0] },
    { type: 7, name: 'relatos', description: 'Canal da equipe para bugs e sugestões', channel_types: [0] },
    { type: 8, name: 'cargo_vip', description: 'Cargo que conta como VIP' },
    t('presentes', 'Ligar o /presentear?', { choices: escolhas({ sim: 'ligado', nao: 'desligado' }) })]),
  cmd('suporte', 'Abre um atendimento', [t('assunto', 'Como podemos ajudar?', obrig)]),
  cmd('reportar', 'Reporta um problema ou jogador', [t('texto', 'O que aconteceu', obrig)]),
  cmd('bug', 'Registra um bug', [t('texto', 'Descreva o bug', obrig)]),
  cmd('sugestao', 'Envia uma sugestão', [t('texto', 'Sua ideia', obrig)])
];

/* ================= recebe os comandos ================= */
async function executar(env, inter) {
  const d = inter.data, nome = d.name;
  let opcoes = d.options || [], subnome = null;
  if (opcoes[0] && opcoes[0].type === 1) { subnome = opcoes[0].name; opcoes = opcoes[0].options || []; }
  const o = Object.fromEntries(opcoes.map((x) => [x.name, x.value]));
  const m = inter.member || {}, u = m.user || inter.user;
  const i = { user: u.id, nome: u.global_name || u.username, cargos: m.roles || [] };
  let resposta;
  try {
    if (!inter.guild_id) erro('Use os comandos dentro do servidor.');
    if (ADMIN.includes(nome) && !(BigInt(m.permissions || 0) & 8n)) erro('Só administradores podem usar esse comando.');
    const e = nome === 'clan' ? await C.clan(env, i, subnome, o) : await C[nome](env, i, o);
    resposta = { embeds: [e], allowed_mentions: { parse: [], users: [o.jogador].filter(Boolean) } };
  } catch (x) {
    if (!(x instanceof Aviso)) console.log('erro em /' + nome + ': ' + x.message);
    resposta = { embeds: [embed('⚠️ Não deu', x instanceof Aviso ? x.message : 'Algo falhou. Tente de novo em instantes.', VERMELHO)] };
  }
  await fetch('https://discord.com/api/v10/webhooks/' + inter.application_id + '/' + inter.token + '/messages/@original', {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(resposta) });
}
const hex = (s) => Uint8Array.from((s.match(/../g) || []).map((b) => parseInt(b, 16)));
async function assinado(req, corpo, env) {
  try {
    const k = await crypto.subtle.importKey('raw', hex(env.DISCORD_PUBLIC_KEY.trim()), { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'Ed25519' }, k, hex(req.headers.get('x-signature-ed25519') || ''), txt((req.headers.get('x-signature-timestamp') || '') + corpo));
  } catch (e) { return false; }
}
const resp = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });

/* ================= avisos automáticos (a cada minuto) ================= */
async function vigiar(env) {
  const estado = await ler(env, 'bot/estado') || {}, muda = {};
  try {
    const v = (await (await fetch(JOGO + 'version.json?t=' + Date.now())).json()).v;
    if (v && v !== estado.versao) {
      muda.versao = v;
      /* várias publicações seguidas viram um aviso só por hora */
      if (estado.versao && Date.now() - (estado.avisoVersao || 0) > 3600000) {
        muda.avisoVersao = Date.now();
        await postar(env, 'anuncios', embed('✨ Atualização publicada!', 'Feche e abra o jogo para receber as novidades: ' + JOGO, COR));
      }
    }
  } catch (e) { /* site fora do ar: tenta no próximo minuto */ }
  const [boss, aviso] = await Promise.all([ler(env, 'events/boss'), ler(env, 'events/notice')]);
  if (boss && !boss.over && boss.ends > Date.now() && boss.id !== estado.evento) {
    muda.evento = boss.id;
    await postar(env, 'anuncios', embed('⚔️ Um chefe foi invocado!', 'O evento termina <t:' + Math.floor(boss.ends / 1000) + ':R>.\nUse **/evento participar** e entre no jogo: ' + JOGO, VERMELHO));
  }
  if (aviso && aviso.ts > (estado.aviso || 0)) {
    muda.aviso = aviso.ts;
    if (Date.now() - aviso.ts < 600000) await postar(env, 'anuncios', embed('📣 Aviso do jogo', limpo(aviso.text, 120), OURO));
  }
  const sala = await canal(env, 'ranking');
  if (sala && (!estado.msgRanking || Date.now() - (estado.rankingEm || 0) > 600000)) {
    const corpo = { embeds: [Object.assign(await ranking(env, 'geral'), { footer: { text: 'Atualiza sozinho a cada 10 minutos' } })] };
    muda.rankingEm = Date.now();
    try { if (!estado.msgRanking) throw 0; await api(env, '/channels/' + sala + '/messages/' + estado.msgRanking, 'PATCH', corpo); }
    catch (e) { muda.msgRanking = (await api(env, '/channels/' + sala + '/messages', 'POST', corpo)).id; }
  }
  if (Object.keys(muda).length) await juntar(env, 'bot/estado', muda);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (req.method === 'GET' && url.pathname === '/registrar') {
      try {
        const app = await api(env, '/oauth2/applications/@me');
        await api(env, '/applications/' + app.id + '/commands', 'PUT', COMANDOS);
        return new Response('Pronto! ' + COMANDOS.length + ' comandos registrados.\nConvide o bot: https://discord.com/oauth2/authorize?client_id=' + app.id + '&scope=bot+applications.commands&permissions=360777255936', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
      } catch (e) { return new Response('Falhou: ' + e.message + '. Confira o DISCORD_TOKEN.', { status: 500 }); }
    }
    if (req.method !== 'POST') return new Response('Bot de A Última Aurora no ar.');
    const corpo = await req.text();
    if (!await assinado(req, corpo, env)) return new Response('assinatura inválida', { status: 401 });
    const inter = JSON.parse(corpo);
    if (inter.type === 1) return resp({ type: 1 });
    if (inter.type !== 2) return new Response('?', { status: 400 });
    ctx.waitUntil(executar(env, inter));
    const nome = inter.data.name;
    return resp({ type: 5, data: PUBLICOS.includes(nome) ? {} : { flags: 64 } });
  },
  async scheduled(evento, env, ctx) { ctx.waitUntil(vigiar(env)); }
};
