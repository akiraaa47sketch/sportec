/* =====================================================
   SPORTEC — JOGO (computador): lógica, cenários 3D,
   personalização, calibração e interface 2D sobreposta.
===================================================== */
import * as THREE from 'three';
import { loadCharAsset, Character } from './char.js';
import { FACES, HAIRS, HAIR_COLORS, SKINS, COLORS, TOP_PATS, BOTTOMS, ACCS, drawFace, loadLook, saveLook, randomLook } from './looks.js';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (a, b) => a + Math.random() * (b - a);
const now = () => performance.now();

export function host(PREFIX){
  const ov = $('c'), ctx = ov.getContext('2d');
  $('lobby').hidden = false;
  let W, H, shake = 0;
  const gl = new THREE.WebGLRenderer({canvas: $('gl'), antialias: true, powerPreference: 'high-performance'});
  gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFSoftShadowMap;
  const cam = new THREE.PerspectiveCamera(50, 1, .05, 400);
  function resize(){
    W = innerWidth; H = innerHeight; const d = Math.min(devicePixelRatio || 1, 2);
    ov.width = W * d; ov.height = H * d; ctx.setTransform(d, 0, 0, d, 0, 0);
    gl.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5)); gl.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix();
  }
  addEventListener('resize', resize); resize();
  /* projeção lógica→tela (lógica: x lateral, y cima, z para o fundo; three: z invertido) */
  const _p = new THREE.Vector3();
  function P(x, y, z){ _p.set(x, y, -z); const d = _p.distanceTo(cam.position); _p.project(cam); return {x: (_p.x + 1) / 2 * W, y: (1 - _p.y) / 2 * H, s: H / (2 * Math.tan(cam.fov * Math.PI / 360) * Math.max(.1, d))}; }
  const setCam = (pos, look, fov = 50) => { cam.position.set(pos[0], pos[1], -pos[2]); cam.lookAt(look[0], look[1], -look[2]); if (cam.fov !== fov){ cam.fov = fov; cam.updateProjectionMatrix(); } };

  /* ---- constantes ---- */
  const L = 2.74, TW = .7625, NET = .1525, G = 9.8, R = .02, TS = .85, INK = '#1b1233';
  const PCOL = ['#ff3d5a', '#ffd23f'];

  /* ---- filtro "one euro" (ponteiro estável sem atraso) ---- */
  function OneEuro(minCut = 1.0, beta = .9, dCut = 1.2){
    let x = null, dx = 0;
    const al = (c, dt) => { const r = 2 * Math.PI * c * dt; return r / (r + 1); };
    return (v, dt) => { if (x === null || dt <= 0){ x = v; return v; } const ed = (v - x) / dt; dx += al(dCut, dt) * (ed - dx); x += al(minCut + beta * Math.abs(dx), dt) * (v - x); return x; };
  }

  /* ---- estado ---- */
  const mkCal = () => ({yc: 0, pc: 0, sx: 20, sy: 13, smax: 700, ok: false, lefty: false});
  const mkPl = () => ({conn: null, rdy: false, gyro: false, cal: mkCal(), raw: {y: 0, p: 0, l: 0, k: 0, h: ''}, rh: [], nx: 0, ny: 0, fx: OneEuro(), fy: OneEuro(),
    cx: -99, cy: -99, ch: [], cmt: 0, btn: {}, bT: 0, lastB: 0, dp: 0, tx: 0, px: 0, hitX: 0, hist: [], sw: 0, cool: 0, lastId: 0, ai: {on: false}, lay: null, needCenter: false, needEntry: false, lastN: 0, nh: [], q: null});
  const players = [mkPl(), mkPl()];
  let score = [0, 0], server = 0, phase = 'lobby', timer = 0, tNow = 0, msg = null, particles = [], marks = [], pops = [], toastO = null;
  const ball = {x: 0, y: .35, z: .1, vx: 0, vy: 0, vz: 0, h: 0, bOwn: 0, bOpp: 0, serve: true};
  let winner = -1, paused = false, layT = 0, overWin = -1;
  let calOn = false, calP = -1, calStep = '', calT = 0, calQ = [], calTL = null, calSw = [], calMsg = '', calMode = '', pendingGame = null;
  let hots = [], hotsN = [], focus = 0, scrKey = '';
  const mouse = {x: -99, y: -99, t: -1e9, down: false};
  const nm = i => i === 0 ? 'J1' : (players[1].conn ? 'J2' : 'CPU');
  const cursorOn = pl => pl.conn && pl.gyro && pl.cal.ok;

  /* ---- personagens ---- */
  let ready3d = false, loadErr = false; const chars = [null, null]; let npc = null;
  function loadLookImg(i){ const l = loadLook(i); if (l.customData){ const im = new Image(); im.onload = () => { if (chars[i]) chars[i].redrawFace(); }; im.src = l.customData; l.customImg = im; } return l; }
  const looks = [loadLookImg(0), loadLookImg(1)], cpuLook = randomLook();
  const lookFor = i => i === 1 && !players[1].conn ? cpuLook : looks[i];
  const lookKey = ['', ''];
  function syncLooks(){ [0, 1].forEach(i => { const k = i === 1 && !players[1].conn ? 'cpu' : 'p'; if (lookKey[i] !== k && chars[i]){ lookKey[i] = k; chars[i].setLook(lookFor(i)); } }); }
  loadCharAsset('assets/sportec-char.glb').then(() => {
    chars[0] = new Character(lookFor(0)); chars[1] = new Character(lookFor(1)); npc = new Character(randomLook());
    lookKey[0] = 'p'; lookKey[1] = players[1].conn ? 'p' : 'cpu'; ready3d = true;
  }).catch(e => { console.error(e); loadErr = true; });

  /* ---- rede (PeerJS) ---- */
  const newCode = () => Array.from({length: 5}, () => 'abcdefghjkmnpqrstuvwxyz23456789'[Math.random() * 31 | 0]).join('');
  let code = newCode(), peer;
  function openPeer(){
    if (peer) try{ peer.destroy(); }catch(e){}
    if (typeof Peer === 'undefined'){ $('st').textContent = 'Sem conexão com o servidor — jogue com o teclado.'; return; }
    peer = new Peer(PREFIX + code);
    peer.on('error', e => { if (e.type === 'unavailable-id'){ code = newCode(); openPeer(); } else $('st').textContent = 'Erro de conexão: ' + e.type; });
    peer.on('open', () => {
      const url = location.origin + location.pathname + '?c=' + code;
      if (typeof qrcode !== 'undefined'){ const qr = qrcode(0, 'M'); qr.addData(url); qr.make(); $('qr').innerHTML = qr.createSvgTag(5, 0); }
      $('codeTxt').textContent = code.toUpperCase();
    });
    peer.on('connection', conn => {
      conn.on('open', () => {
        const slot = players.findIndex(p => !p.conn);
        if (slot < 0){ conn.send({t: 'full'}); setTimeout(() => conn.close(), 400); return; }
        Object.assign(players[slot], mkPl(), {conn, needCenter: true});
        conn.send({t: 'hello', slot});
        $('st').textContent = 'Jogador ' + (slot + 1) + ' conectado! Toque ▶ no celular.';
        if (phase !== 'lobby') toast('J' + (slot + 1) + ' conectado · toque ▶ no celular');
        conn.on('data', d => onData(slot, d));
        conn.on('close', () => {
          if (players[slot].conn !== conn) return;
          players[slot].conn = null; players[slot].btn = {}; players[slot].rdy = false;
          calQ = calQ.filter(q => q.i !== slot);
          if (calOn && calP === slot){ calOn = false; calP = -1; finishCal(); }
          toast('J' + (slot + 1) + ' desconectou');
        });
      });
    });
  }
  openPeer();
  const send = (i, o) => { const c = players[i] && players[i].conn; if (c && c.open) try{ c.send(o); }catch(e){} };
  function onData(i, d){
    const pl = players[i];
    if (d.t === 'm'){
      if (d.n){ if (d.n <= pl.lastN) return; pl.lastN = d.n; } // descarta pacote fora de ordem
      pl.raw = d; pl.gyro = !!d.g; pl.rh.push({t: now(), y: d.y, p: d.p}); if (pl.rh.length > 40) pl.rh.shift();
      if (pl.needCenter && d.g){ pl.cal.yc = d.y; pl.cal.pc = d.p; pl.needCenter = false; }
      if (pl.btn.B && !(d.h || '').includes('B') && now() - pl.bT > 250) onBtn(i, 'B', false);
    }
    else if (d.t === 's'){ if (d.id !== pl.lastId){ pl.lastId = d.id; onSwing(i, d); } }
    else if (d.t === 'b'){ if (d.id > pl.lastB){ pl.lastB = d.id; onBtn(i, d.b, !!d.d); } }
    else if (d.t === 'rdy'){
      if (pl.rdy) return; pl.rdy = true; pl.gyro = !!d.g;
      if (phase === 'lobby') startGame();
      if (inGame()){ pl.needEntry = true; toast(nm(i) + ' entrou · calibra ao voltar ao menu'); } else queueCal(i, 'entry');
    }
    else if (d.t === 'calok'){ if (calOn && calP === i && calStep === 'still') nextCal(); }
  }
  const rawAt = (pl, ms) => { const t = now() - ms; for (let k = pl.rh.length - 1; k >= 0; k--) if (pl.rh[k].t <= t) return pl.rh[k]; return pl.raw; };
  const curAt = (pl, ms) => { const t = now() - ms; for (let k = pl.ch.length - 1; k >= 0; k--) if (pl.ch[k].t <= t) return pl.ch[k]; return {x: pl.cx, y: pl.cy}; };

  /* ---- entrada unificada ---- */
  const inGame = () => phase === 'serve' || phase === 'rally' || phase === 'point' || phase === 'play';
  const uiMode = () => calOn || paused || phase === 'menu' || phase === 'over' || phase === 'custom';
  function onSwing(i, d){
    const pl = players[i], c = pl.cal;
    if (calOn){ if (calP === i && calStep === 'swing') calSwing(d.p); return; }
    const pw = clamp((d.p - 200) / Math.max(150, c.smax - 200), 0, 1);
    const tot = Math.abs(d.h) + Math.abs(d.v) + 1;
    let h = clamp(d.h / tot * 1.4, -1, 1) * (Math.sign(c.sx) || 1); if (c.lefty) h = -h;
    const v = clamp(d.v / tot * 1.4, -1, 1) * (Math.sign(c.sy) || 1);
    const hd = d.h * (Math.sign(c.sx) || 1) * (c.lefty ? -1 : 1);
    swing(i, pw, h, v, hd);
  }
  function onBtn(i, b, down){
    const pl = players[i];
    if (!down){ if (!pl.btn[b]) return; pl.btn[b] = false; if (b === 'B' && sport === 'bowl' && phase === 'play' && !paused && !calOn) SP.bowl.release(i); return; }
    pl.btn[b] = true; if (b === 'B') pl.bT = now();
    if (calOn){ if (b === 'H') cancelCal(); else if (b === 'A') calA(i); return; }
    if (b === 'H'){ if (phase === 'custom') leaveCustom(); else toMenu(); return; }
    if (b === 'P'){ if (inGame()) paused = !paused; return; }
    if (b === '2'){ queueCal(i, 'manual'); return; }
    if (b === '1'){ recenter(i); return; }
    if (b === 'M'){ pl.cal.lefty = !pl.cal.lefty; toast(nm(i) + (pl.cal.lefty ? ': canhoto' : ': destro')); return; }
    if ('UDLR'.includes(b)){ if (uiMode()) navFocus(b); return; }
    if (b === 'A'){ if (uiMode()) clickAt(i); else if (!pl.gyro) swing(i, .6, 0, .5); }
  }
  function recenter(i){
    const pl = players[i]; if (!pl.conn || !pl.gyro) return;
    pl.cal.yc = pl.raw.y; pl.cal.pc = pl.raw.p; pl.cal.ok = true; pl.fx = OneEuro(); pl.fy = OneEuro(); toast(nm(i) + ': centralizado'); send(i, {t: 'rum', ms: 30});
  }
  function navFocus(b){ if (!hots.length) return; let k = focus; do { k = (k + (b === 'L' || b === 'U' ? -1 : 1) + hots.length) % hots.length; } while (hots[k].nofocus && k !== focus); focus = k; }
  const inside = (o, x, y) => x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h;
  function clickAt(i){
    const pl = players[i]; let h = null;
    if (cursorOn(pl)){ const c = curAt(pl, 70); h = hots.find(o => inside(o, c.x, c.y)); }
    if (!h) h = hots[focus];
    if (h){ h.fn(i); send(i, {t: 'rum', ms: 20}); }
  }

  /* ---- teclado / mouse (J1) ---- */
  const keys = {};
  addEventListener('keydown', e => {
    const k = e.code; if (k === 'Space' || k.startsWith('Arrow')) e.preventDefault();
    keys[k] = true; if (e.repeat) return;
    if (phase === 'lobby'){ if (k === 'Space' || k === 'Enter') startGame(); return; }
    const map = {Escape: 'H', KeyP: 'P', Enter: 'A', Digit1: '1', Digit2: '2'};
    if (map[k]){ onBtn(0, map[k], true); players[0].btn[map[k]] = false; }
    else if (k === 'ShiftLeft' || k === 'ShiftRight') onBtn(0, 'B', true);
    else if (k === 'Space'){ if (uiMode()){ onBtn(0, 'A', true); players[0].btn.A = false; } else swing(0, keys.ArrowUp ? .95 : .62, (keys.ArrowLeft ? -.5 : 0) + (keys.ArrowRight ? .5 : 0), keys.ArrowUp ? .8 : 0); }
    else if (k.startsWith('Arrow') && uiMode()) navFocus(k[5]);
  });
  addEventListener('keyup', e => { keys[e.code] = false; if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') onBtn(0, 'B', false); });
  ov.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.t = now(); });
  addEventListener('mouseup', () => { mouse.down = false; });
  ov.addEventListener('mousedown', e => {
    mouse.x = e.clientX; mouse.y = e.clientY; mouse.t = now(); mouse.down = true;
    const h = hots.find(o => inside(o, e.clientX, e.clientY));
    if (h){ h.fn(0); return; }
    if (!uiMode() && !players[0].conn) swing(0, .62, 0, .5);
  });
  $('kb').onclick = startGame;

  function startGame(){ if (phase !== 'lobby') return; $('lobby').hidden = true; phase = 'menu'; }
  function resetServe(){ ball.vx = ball.vy = ball.vz = 0; ball.h = server; ball.bOwn = ball.bOpp = 0; ball.serve = true; }
  const toast = t => { toastO = {t, k: 0}; };
  const pop = (txt, x, y, c) => pops.push({txt, x, y, c: c || '#fff', t: 0});

  /* ================= CALIBRAÇÃO (obrigatória) ================= */
  const needsCal = i => players[i].conn && players[i].rdy;
  function queueCal(i, mode){ if (i < 0 || !needsCal(i)) return; if (calOn){ if (calP !== i && !calQ.some(q => q.i === i)) calQ.push({i, mode}); } else startCal(i, mode); }
  function startCal(i, mode){
    const pl = players[i]; if (!pl || !pl.conn) return;
    calOn = true; calP = i; calMode = mode; calSw = []; calTL = null; calMsg = ''; focus = 0;
    setCalStep(pl.gyro ? 'still' : 'swing');
  }
  function setCalStep(s){ calStep = s; calT = 0; if (s === 'still') send(calP, {t: 'still'}); }
  function nextCal(){
    const order = ['still', 'tl', 'br', 'swing', 'done']; let k = order.indexOf(calStep) + 1;
    if (!players[calP].gyro && (order[k] === 'tl' || order[k] === 'br')) k = 3;
    setCalStep(order[k]); send(calP, {t: 'rum', ms: 40});
  }
  function requestGame(key){
    paused = false;
    const ph = [0, 1].filter(needsCal);
    if (!ph.length){ launch(key); return; }
    pendingGame = key; calQ = calQ.filter(q => !ph.includes(q.i));
    ph.slice(1).forEach(i => calQ.push({i, mode: 'game'}));
    if (calOn) calQ.unshift({i: ph[0], mode: 'game'}); else startCal(ph[0], 'game');
  }
  function finishCal(){
    calOn = false; calP = -1; calStep = '';
    while (calQ.length){ const q = calQ.shift(); if (needsCal(q.i)){ startCal(q.i, q.mode); return; } }
    if (pendingGame){ const k = pendingGame; pendingGame = null; launch(k); }
  }
  function cancelCal(){
    if (calMode === 'entry'){ calMsg = 'Calibração obrigatória!'; return; }
    if (calMode === 'game'){ pendingGame = null; calQ = calQ.filter(q => q.mode === 'entry'); calOn = false; calP = -1; toMenu(); finishCal(); return; }
    calOn = false; calP = -1; finishCal();
  }
  function calA(i){
    if (i !== calP) return;
    const pl = players[i], r = rawAt(pl, 80);
    if (calStep === 'tl'){ calTL = {y: r.y, p: r.p}; calMsg = ''; nextCal(); }
    else if (calStep === 'br'){
      const c = pl.cal, dx = r.y - calTL.y, dy = calTL.p - r.p;
      if (Math.abs(dx) < 4 || Math.abs(dy) < 2){ calMsg = 'Mova mais o controle!'; setCalStep('tl'); return; }
      c.sx = dx / 1.4; c.sy = dy / 1.2; c.yc = (r.y + calTL.y) / 2; c.pc = (r.p + calTL.p) / 2; c.ok = true;
      pl.fx = OneEuro(); pl.fy = OneEuro(); nextCal();
    }
    else if (calStep === 'swing' && !pl.gyro && calT > 6) nextCal(); // aparelho sem sensores
    else if (calStep === 'done') finishCal();
  }
  function calSwing(p){
    if (p < 260) return;
    calSw.push(p); send(calP, {t: 'hit'});
    if (calSw.length >= 3){ players[calP].cal.smax = Math.max(420, calSw.reduce((a, b) => a + b, 0) / 3 * 1.05); nextCal(); }
  }

  /* ================= PING PONG (lógica) ================= */
  const side = p => p ? -1 : 1;
  function histAt(pl, ms){ const t = now() - ms; for (let i = pl.hist.length - 1; i >= 0; i--) if (pl.hist[i].t <= t) return pl.hist[i].x; return pl.px; }
  function canHit(p){
    const s = side(p), b = ball, zl = p ? L - b.z : b.z, xl = s * b.x;
    return phase === 'rally' && b.h === 1 - p && b.bOpp >= 1 && b.vz * s < 0 && zl > -.95 && zl < .6 && b.y < .85 && Math.abs(xl - players[p].hitX) < .42;
  }
  /* mira (-1 esquerda … 1 direita, do ponto de vista do jogador): onde apontava ms atrás */
  function aimOf(p, ms){
    const pl = players[p]; let a = 0;
    if (pl.conn && pl.gyro){ const t = now() - ms; a = pl.nx; for (let k = pl.nh.length - 1; k >= 0; k--) if (pl.nh[k].t <= t){ a = pl.nh[k].x; break; } }
    else if (pl.conn) a = pl.raw.l;
    else if (p === 0){ if (keys.ArrowLeft || keys.ArrowRight) a = (keys.ArrowRight ? .7 : 0) - (keys.ArrowLeft ? .7 : 0); else if (now() - mouse.t < 4000) a = mouse.x / W * 2 - 1; }
    a = clamp(a, -1, 1); return p === 1 ? -a : a;
  }
  /* forehand ou backhand: pelo sentido do balanço (destro: direita→esquerda = forehand); sem dado, pelo lado da bola */
  const strokeOf = (hd, ballRight) => (hd !== null && Math.abs(hd) > 8) ? (hd < 0 ? 'fore' : 'back') : (ballRight ? 'fore' : 'back');
  function swing(p, pw, h = 0, v = 0, hd = null){
    const pl = players[p];
    if (calOn || paused || !inGame()) return;
    if (pl.cool > 0) return; pl.cool = .35; pl.sw = 1;
    pl.hitX = pl.ai.on ? pl.px + rnd(-.12, .12) : histAt(pl, pl.conn ? 140 : 60);
    if (sport !== 'pong'){ if (phase === 'play') SP[sport].swing(p, pw, h, v, hd); return; }
    const c = chars[p]; if (c) c.action(strokeOf(hd, side(p) * ball.x >= pl.px - .05));
    if (phase === 'serve' && server === p) doServe(p, pw, h);
    else if (canHit(p)) doHit(p, pw, h, hd, null);
    else if (phase === 'rally' && ball.h === 1 - p) pl.q = {pw, h, hd, t: 0}; // golpe adiantado: guarda e rebate quando a bola chegar
  }
  function doServe(p, pw, d){
    const s = side(p), x0 = clamp(players[p].hitX, -.6, .6), k = .9 + .3 * pw;
    Object.assign(ball, {x: s * x0, y: .35, z: p ? L - .1 : .1, vx: s * clamp(d * .5, -.5, .5), vy: 0, vz: s * 2.43 * k, h: p, bOwn: 0, bOpp: 0, serve: true});
    phase = 'rally'; send(p, {t: 'hit'}); sparks(P(ball.x, ball.y, ball.z), 8);
  }
  function doHit(p, pw, d, hd, wait){
    const s = side(p), b = ball, xl = s * b.x, zl = p ? L - b.z : b.z, pl = players[p], drop = pl.btn.B;
    pl.q = null;
    // qualidade do tempo: golpe guardado muito cedo, ou bola já passando do ponto ideal
    const q = wait !== null ? 1 - clamp((wait - .15) / .35, 0, 1) * .6 : 1 - clamp((-.15 - zl) / .8, 0, 1) * .6;
    // mira pela direção do balanço (graus), sempre dentro da mesa; erro só cresce com tempo ruim
    const aim = hd !== null ? clamp(hd / 110, -1, 1) : clamp(d, -1, 1);
    const tx = clamp(aim * .55 + pl.px * .12 + rnd(-1, 1) * (1 - q) * .3, -.68, .68);
    const T = drop ? .78 : .85 - .35 * pw;
    const tz = drop ? L * (.58 + .07 * pw) : L * (.64 + .28 * pw) + rnd(-.05, .05) + (1 - q) * rnd(-.15, .3);
    const off = q > .85 ? 0 : 1;
    const vzl = (tz - zl) / T, vxl = (tx - xl) / T, vyl = (G * T * T / 2 - b.y) / T;
    b.vx = s * vxl; b.vz = s * vzl; b.vy = vyl; b.h = p; b.bOwn = b.bOpp = 0; b.serve = false;
    shake = 2 + pw * 3; sparks(P(b.x, b.y, b.z), 10 + pw * 14); send(p, {t: 'hit'});
    if (!players[p].ai.on){ const pp = P(b.x, b.y + .15, b.z), q = pp; if (!off) pop('Perfeito!', q.x, q.y, '#7dff9b'); else if (drop) pop('Curta', q.x, q.y); else if (pw > .85) pop('Smash!', q.x, q.y, '#ffd23f'); }
  }
  function react(w){ const l = 1 - w; if (chars[w]) chars[w].action('pump'); if (chars[l]) chars[l].action('miss'); }
  function endPoint(w, why){
    if (phase !== 'rally') return;
    score[w]++; phase = 'point'; timer = 0; shake = 4; react(w);
    msg = {txt: why, sub: 'Ponto ' + (w === 0 ? 'do J1' : (players[1].conn ? 'do J2' : 'da CPU')), t: 0};
    players.forEach((_, i) => send(i, {t: 'pt', w: i === w}));
    const tot = score[0] + score[1];
    server = (score[0] >= 10 && score[1] >= 10) ? tot % 2 : Math.floor(tot / 2) % 2;
    if (Math.max(...score) >= 11 && Math.abs(score[0] - score[1]) >= 2){ winner = score[0] > score[1] ? 0 : 1; }
  }
  function onBounce(s){
    const b = ball, h = b.h;
    marks.push({x: b.x, y: .002, z: b.z, t: 0, r: .05});
    if (s === h){ b.bOwn++; if (!b.serve || b.bOwn > 1) endPoint(1 - h, b.serve ? 'Saque inválido!' : 'Curto demais!'); }
    else { if (b.serve && b.bOwn === 0){ endPoint(1 - h, 'Saque inválido!'); return; } b.bOpp++; if (b.bOpp >= 2) endPoint(h, 'Dois quiques!'); }
  }
  function step(dt){
    const b = ball, pz = b.z;
    b.vy -= G * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
    if (b.y <= R && b.vy < 0 && Math.abs(b.x) <= TW + .01 && b.z >= -.01 && b.z <= L + .01){
      b.y = R; b.vy = -b.vy * .9; b.vx *= .985; b.vz *= .985; onBounce(b.z < L / 2 ? 0 : 1);
    }
    if (b.y < -.74 && b.vy < 0){ b.y = -.74; b.vy = -b.vy * .5; b.vx *= .7; b.vz *= .7; }
    if (phase === 'rally' && (pz - L / 2) * (b.z - L / 2) < 0 && b.y < NET + R){ b.vz *= -.25; b.vx *= .5; endPoint(1 - b.h, 'Na rede!'); }
    if (phase === 'rally' && (b.y < -.6 || Math.abs(b.x) > 4 || b.z < -4 || b.z > L + 4)){
      if (b.bOpp === 0) endPoint(1 - b.h, 'Fora!'); else endPoint(b.h, 'Ponto!');
    }
  }
  function sparks(p, n){
    for (let i = 0; i < n; i++){ const a = rnd(0, 6.28), v = rnd(80, 300);
      particles.push({x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 80, t: 0, life: rnd(.4, .8), r: rnd(4, 9), c: ['#ffd23f', '#ff4f8b', '#fff', '#4cc9f0'][i % 4], rot: rnd(0, 6)}); }
  }

  /* ================= CENTRAL ================= */
  let sport = null, S = {};
  const SP = {}, KEYS = ['pong', 'tennis', 'hoops', 'bowl', 'base'], NAMES = ['Ping Pong', 'Tênis', 'Basquete', 'Boliche', 'Beisebol'], ICONS = ['🏓', '🎾', '🏀', '🎳', '⚾'], COLS = ['#2d6bff', '#14a37f', '#ff8a1f', '#8d5cf6', '#e0475b'];
  const LEG = {
    pong: [['↻', 'Rebater'], ['◎', 'Mover'], ['B', 'Curta']],
    tennis: [['↻', 'Rebater'], ['B', 'Lob']],
    hoops: [['◎', 'Mirar'], ['↻', 'Arremessar']],
    bowl: [['◎', 'Posição'], ['B', 'Segurar'], ['↻', 'Lançar']],
    base: [['◎', 'Taco'], ['↻', 'Rebater']],
  };
  const gameLegend = () => legend([...LEG[sport], ['+', 'Pausa'], ['⌂', 'Menu']]);
  const act = () => { const a = [0, 1].filter(i => players[i].conn); return a.length ? a : [0]; };
  const nextTurn = cur => { const a = act(); return a[(a.indexOf(cur) + 1) % a.length]; };
  const say = (txt, sub) => { msg = {txt, sub, t: 0}; };
  function winText(sc){ const A = act(); if (A.length === 1) return {t: 'Pontos: ' + sc[A[0]], w: A[0]}; const [a, b] = A; return sc[a] === sc[b] ? {t: 'Empate!', w: -1} : {t: 'J' + ((sc[a] > sc[b] ? a : b) + 1) + ' venceu!', w: sc[a] > sc[b] ? a : b}; }
  function gameOver(txt, w){ S.over = txt; overWin = w; phase = 'over'; timer = 0; }
  function launch(i){
    sport = typeof i === 'number' ? KEYS[i] : i; particles = []; msg = null; timer = 0; marks = []; pops = []; paused = false; focus = 0; overWin = -1;
    chars.forEach(c => c && (c.override = null, c.act = null, c.showProp(true)));
    if (sport === 'pong'){ score = [0, 0]; server = 0; winner = -1; resetServe(); phase = 'serve'; S = {}; }
    else { phase = 'play'; SP[sport].start(); }
  }
  function toMenu(){
    if (phase === 'lobby') return;
    phase = 'menu'; sport = null; msg = null; paused = false;
    players.forEach((pl, i) => { if (pl.needEntry){ pl.needEntry = false; queueCal(i, 'entry'); } });
  }

  /* ---------- TÊNIS (lógica) ---------- */
  const CL = 23.77, NZ = CL / 2, HW = 4.115, DW = 5.485, SL = 6.40, NH = .914, TTS = .9;
  const loc = (i, x, z) => i ? {x: -x, z: CL - z} : {x, z};
  function tStep(b, d){
    const pz = b.z; b.vy -= G * d; b.x += b.vx * d; b.y += b.vy * d; b.z += b.vz * d;
    let ev = 0;
    if ((pz - NZ) * (b.z - NZ) < 0 && b.y < NH && Math.abs(b.x) < DW + .9) ev = 2;
    if (b.y <= .035 && b.vy < 0){ b.y = .035; b.vy = -b.vy * .72; b.vx *= .82; b.vz *= .82; ev = ev || 1; }
    return ev;
  }
  const tPts = i => { const a = S.pts[i], o = S.pts[1 - i]; if (a >= 3 && o >= 3) return a > o ? 'AD' : '40'; return ['0', '15', '30', '40'][Math.min(3, a)]; };
  SP.tennis = {
    start(){
      const mk = i => ({x: 0, z: i ? CL + .8 : -.8, tx: 0, tz: i ? CL + .8 : -.8, hand: 1, aiTau: .1});
      S = {pts: [0, 0], gm: [0, 0], srv: 0, side: 0, flt: 0, st: 'serve', t: 0, tossT: 0, cpuT: .53, rally: 0, done: -1,
        b: {x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 0, h: 0, bn: 0, sv: true}, pp: [mk(0), mk(1)], trail: [], q: [null, null]};
      this.placeServe();
    },
    setPos(i, lx, lz){ const w = loc(i, lx, lz), q = S.pp[i]; q.x = q.tx = w.x; q.z = q.tz = w.z; },
    placeServe(){
      const s = S.srv, r = 1 - s; S.side = (S.pts[0] + S.pts[1]) % 2; S.st = 'serve'; S.t = 0; S.trail = []; S.rally = 0;
      this.setPos(s, S.side ? -.8 : .8, -.5); this.setPos(r, S.side ? -2.4 : 2.4, -.8);
      S.pp[s].hand = 1; S.pp[r].hand = 1;
      const hw = loc(s, (S.side ? -.8 : .8) + .35, -.2);
      Object.assign(S.b, {x: hw.x, y: 1.0, z: hw.z, vx: 0, vy: 0, vz: 0, h: s, bn: 0, sv: true});
      chars.forEach(c => c && (c.act = null));
    },
    swing(p, pw, h, v, hd = null){
      if (S.st === 'serve' && p === S.srv){ this.toss(); return; }
      if (S.st === 'toss' && p === S.srv){ this.serveHit(pw, aimOf(p, 200)); return; }
      const q = S.pp[p], st = strokeOf(hd, q.hand > 0), hand = st === 'fore' ? 1 : -1;
      if (chars[p]) chars[p].action(st);
      if (S.st !== 'rally') return;
      const o = {pw, v, hd, lob: !!players[p].btn.B, aim: aimOf(p, 260), wait: null};
      const c = this.contact(p);
      if (c && c.dz <= .35){ this.tryHit(p, o, c); return; }
      if (S.b.h === p) return;
      // golpe adiantado: guarda e, se você escolheu o outro lado, o personagem dá o passo para ele
      if (hand !== q.hand && q.bx !== undefined && (!c || c.dz > .9)){ q.hand = hand; const w = loc(p, q.bx - hand * .75, q.bz); q.tx = w.x; q.tz = w.z; }
      o.wait = 0; S.q[p] = o;
    },
    contact(p){
      const b = S.b, q = S.pp[p]; if (b.h === p || (b.sv && b.bn === 0) || b.bn >= 2) return null;
      const Lb = loc(p, b.x, b.z), Lq = loc(p, q.x, q.z); if (Lb.z > NZ) return null;
      const spd = Math.abs(b.vz) * TTS, lat = players[p].conn ? .07 : 0;
      const dz = Lb.z - Lq.z + spd * lat, dx = Lb.x - Lq.x;
      if (Math.abs(dx) > 1.9 || dz > 2.6 || dz < -1.8 || b.y > 2.9) return null;
      return {dz, dx, Lb, Lq};
    },
    toss(){ S.st = 'toss'; S.tossT = 0; S.cpuT = .53 + rnd(-.12, .12); if (chars[S.srv]) chars[S.srv].action('toss'); },
    shoot(i, L0, y0, tx, tz, T, margin){
      let vx = 0, vy = 0, vz = 0;
      for (let k = 0; k < 40; k++){
        vz = (tz - L0.z) / T; vx = (tx - L0.x) / T; vy = (G * T * T / 2 - y0) / T;
        const tn = (NZ - L0.z) / vz, yn = y0 + vy * tn - G * tn * tn / 2;
        if (margin < 0 || yn > NH + margin) break; T += .04;
      }
      const b = S.b; b.vx = i ? -vx : vx; b.vz = i ? -vz : vz; b.vy = vy;
    },
    serveHit(pw, h){
      const s = S.srv, tt = S.tossT, apex = 5.2 / G; if (tt < .18) return;
      if (chars[s]) chars[s].action('serve');
      const q = clamp(1 - Math.abs(tt - apex) / .45, 0, 1), b = S.b, L0 = loc(s, b.x, b.z), dirX = S.side ? 1 : -1;
      let tx = dirX * clamp(1.9 + h * dirX * 1.6, .4, 3.7), tz = NZ + SL - .5 - (1 - pw) * 2.6;
      const err = 1 - q; tx += rnd(-1, 1) * err * 2.4; tz += rnd(-.3, 1) * err * 3.2;
      this.shoot(s, L0, b.y, tx, tz, 1.0 - .38 * pw * (.4 + .6 * q), q > .35 ? .12 : -1);
      S.st = 'rally'; b.sv = true; b.h = s; b.bn = 0; S.rally = 0;
      send(s, {t: 'hit'}); shake = 2 + pw * 3; sparks(P(b.x, b.y, b.z), 12);
      if (!players[s].ai.on){ const pp = P(b.x, b.y + .4, b.z); pop(q > .8 ? 'Perfeito!' : tt < apex ? 'Cedo' : 'Tarde', pp.x, pp.y, q > .8 ? '#7dff9b' : '#fff'); }
      this.predict(1 - s);
    },
    tryHit(p, o, c){
      const b = S.b, q = S.pp[p], {dz, Lb, Lq} = c;
      // qualidade do tempo: muito adiantado (guardado) ou atrasado reduz a precisão, mas não perde a bola
      const qual = o.wait !== null ? 1 - clamp((o.wait - .22) / .4, 0, 1) * .7 : 1 - clamp((-dz - .25) / 1.4, 0, 1) * .75;
      const err = 1 - qual;
      // mira: para onde você apontava antes de balançar (alvo visível na quadra)
      let tx = clamp(o.aim * HW * .9, -3.8, 3.8) + rnd(-1, 1) * err * 1.8, tz, T;
      if (o.lob || o.v > .6){ tz = CL - 1.8 + rnd(-.5, .4); T = 1.9 + rnd(0, .2); }
      else { tz = CL - 1.2 - (1 - o.pw) * 5.5 + rnd(-.35, .35) + err * rnd(-1, 2.2); T = 1.35 - .5 * o.pw; }
      this.shoot(p, Lb, Math.max(b.y, .25), tx, tz, T, qual < .3 ? .05 : .3 + (1 - o.pw) * .4);
      b.h = p; b.bn = 0; b.sv = false; S.rally++; S.q[p] = null;
      send(p, {t: 'hit'}); shake = 1 + o.pw * 3; sparks(P(b.x, b.y, b.z), 8 + o.pw * 14);
      if (!players[p].ai.on){ const pp = P(b.x, b.y + .5, b.z); pop(qual > .85 ? 'Perfeito!' : o.wait !== null ? 'Cedo' : 'Tarde', pp.x, pp.y, qual > .85 ? '#7dff9b' : '#fff'); }
      const back = loc(p, clamp(Lq.x * .3, -1.5, 1.5), -.6); q.tx = back.x; q.tz = back.z;
      this.predict(1 - p);
      return true;
    },
    predict(r){
      const b = Object.assign({}, S.b), q = S.pp[r]; let bn = b.bn, best = null, bestD = 1e9;
      for (let k = 0; k < 450; k++){
        const ev = tStep(b, .01); if (ev === 2) break;
        if (ev === 1){ bn++; if (bn >= 2) break; }
        const Lb = loc(r, b.x, b.z);
        if (bn === 1 && Lb.z < NZ - 1 && b.y > .35 && b.y < 1.6){ const dd = Math.abs(Lb.z + .6); if (dd < bestD){ bestD = dd; best = Lb; } }
      }
      if (!best){ const w = loc(r, 0, -.6); q.tx = w.x; q.tz = w.z; return; }
      const Lq = loc(r, q.x, q.z);
      q.hand = best.x - Lq.x > -.3 ? 1 : -1; // lado mais perto: forehand ou backhand
      q.bx = best.x; q.bz = best.z;
      const w = loc(r, best.x - q.hand * .75, best.z); q.tx = w.x; q.tz = w.z;
      q.aiTau = Math.random() < .06 + S.rally * .012 ? -5 : rnd(-.25, .4);
    },
    fault(why){
      S.flt++; if (S.flt >= 2){ this.point(1 - S.srv, 'Dupla falta!'); return; }
      say('Falta!', why); S.st = 'fault'; S.t = 0; send(S.srv, {t: 'pt', w: false});
      if (chars[S.srv]) chars[S.srv].action('miss');
    },
    point(w, why){
      if (S.st !== 'rally' && S.st !== 'fault' && S.st !== 'toss') return;
      S.st = 'point'; S.t = 0; S.flt = 0; S.pts[w]++; shake = 3; react(w);
      players.forEach((_, i) => send(i, {t: 'pt', w: i === w}));
      const a = S.pts[w], o = S.pts[1 - w]; let sub;
      if (a >= 4 && a - o >= 2){ S.gm[w]++; S.pts = [0, 0]; S.srv = 1 - S.srv; sub = 'Game ' + nm(w) + ' · ' + S.gm[0] + '-' + S.gm[1]; if (S.gm[w] >= 3) S.done = w; }
      else if (a >= 3 && o >= 3) sub = a === o ? 'Iguais' : 'Vantagem ' + nm(a > o ? w : 1 - w);
      else sub = tPts(0) + ' - ' + tPts(1);
      say(why, sub);
    },
    bounce(){
      const b = S.b; marks.push({x: b.x, y: .01, z: b.z, t: 0, r: .22});
      if (S.st !== 'rally') return;
      b.bn++; const h = b.h, Lh = loc(h, b.x, b.z);
      if (b.bn === 1){
        if (b.sv){ const inBox = Lh.z >= NZ && Lh.z <= NZ + SL + .05 && (S.side ? (Lh.x >= -.05 && Lh.x <= HW + .05) : (Lh.x <= .05 && Lh.x >= -HW - .05)); if (!inBox){ marks[marks.length - 1].bad = true; this.fault('Fora'); } }
        else if (!(Lh.z >= NZ && Lh.z <= CL + .05 && Math.abs(b.x) <= HW + .05)){ marks[marks.length - 1].bad = true; this.point(1 - h, 'Fora!'); }
      } else if (b.bn === 2) this.point(h, b.sv && S.rally === 0 ? 'Ace!' : 'Ponto!');
    },
    update(dt){
      const d = dt * TTS, b = S.b; S.t += dt;
      S.pp.forEach(q => { const dx = q.tx - q.x, dz = q.tz - q.z, dist = Math.hypot(dx, dz), sp = 8.5 * d;
        if (dist > sp){ q.x += dx / dist * sp; q.z += dz / dist * sp; } else { q.x = q.tx; q.z = q.tz; } });
      const ai = players[1].ai.on;
      if (S.st === 'serve' || S.st === 'toss'){
        const s = S.srv, Lq = loc(s, S.pp[s].x, S.pp[s].z), hw = loc(s, Lq.x + .35, Lq.z + .3);
        b.x = hw.x; b.z = hw.z;
        if (S.st === 'serve'){ b.y = 1.0; if (ai && s === 1 && S.t > 1.2) this.toss(); }
        else {
          S.tossT += d; b.y = 1.0 + 5.2 * S.tossT - G * S.tossT * S.tossT / 2;
          if (ai && s === 1 && S.tossT >= S.cpuT) this.serveHit(rnd(.5, .9), rnd(-.8, .8));
          else if (S.tossT > 1.15){ S.st = 'serve'; S.t = 0; if (chars[s]) chars[s].act = null; }
        }
        return;
      }
      for (let k = 0; k < 3; k++){
        const ev = tStep(b, d / 3);
        if (ev === 2){ const s0 = Math.sign(b.vz); b.vz *= -.15; b.vx *= .3; b.z = NZ - s0 * .06; if (S.st === 'rally'){ if (b.sv) this.fault('Na rede'); else this.point(1 - b.h, 'Na rede!'); } }
        else if (ev === 1) this.bounce();
      }
      S.trail.push({x: b.x, y: b.y, z: b.z}); if (S.trail.length > 8) S.trail.shift();
      [0, 1].forEach(p => { const o = S.q[p]; if (!o) return; o.wait += dt;
        if (S.st !== 'rally' || b.h === p){ S.q[p] = null; return; }
        const c = this.contact(p);
        if (c && c.dz <= .35) this.tryHit(p, o, c);
        else if (o.wait > .65 || (c && c.dz < -1.6)){ S.q[p] = null; const pp = P(S.pp[p].x, 1.6, S.pp[p].z); if (!players[p].ai.on) pop('Cedo demais', pp.x, pp.y); } });
      if (S.st === 'rally' && ai){
        const r = 1 - b.h; if (r === 1 && !(b.sv && b.bn === 0) && b.bn < 2){
          const q = S.pp[1], Lb = loc(1, b.x, b.z), Lq = loc(1, q.x, q.z), dz = Lb.z - Lq.z;
          const c = this.contact(1);
          if (c && dz / 2 <= q.aiTau){ if (chars[1]) chars[1].action(q.hand > 0 ? 'fore' : 'back'); this.tryHit(1, {pw: rnd(.35, .85), v: 0, lob: Math.random() < .08, aim: rnd(-.85, .85), wait: null}, c); }
        }
      }
      if (S.st === 'rally' && (Math.abs(b.x) > 20 || b.z < -15 || b.z > CL + 15)) this.point(b.bn >= 1 ? b.h : 1 - b.h, b.bn >= 1 ? 'Ponto!' : 'Fora!');
      if (S.st === 'fault' && S.t > 1.3){ const f = S.flt; this.placeServe(); S.flt = f; }
      if (S.st === 'point' && S.t > 1.8){
        if (S.done >= 0) gameOver(nm(S.done) + ' venceu! ' + S.gm[0] + '-' + S.gm[1], S.done);
        else this.placeServe();
      }
    },
  };

  /* ---------- BASQUETE (lógica) ---------- */
  const newHB = () => ({st: 'ready', x: 0, y: 2, z: 0, vx: 0, vy: 0, vz: 0, sp: 0, t: 0, sc: false});
  SP.hoops = {
    start(){ S = {sc: [0, 0], sh: [0, 0], turn: act()[0], b: newHB(), hx: 0, t: 0, streak: 0, net: 0, lastPw: -1, wait: 0}; },
    swing(p, pw, d){
      const b = S.b; if (p !== S.turn || b.st !== 'ready' || S.wait > 0) return;
      S.lastPw = pw; if (chars[p]) chars[p].action('shoot');
      S.pend = {pw, d, t: .28}; b.st = 'wind';
    },
    release(){
      const p = S.turn, b = S.b, {pw, d} = S.pend; S.pend = null;
      Object.assign(b, {st: 'fly', x: players[p].px * .4, y: 2.0, z: 0, vx: clamp(players[p].hitX * 1.6 + d * .15, -2.4, 2.4), vy: 6.5 + pw * 3, vz: 10, t: 0, sc: false}); send(p, {t: 'hit'});
    },
    update(dt){
      S.t += dt; S.net = Math.max(0, S.net - dt * 1.6); S.wait = Math.max(0, S.wait - dt);
      S.hx = S.streak >= 2 ? Math.sin(S.t * (.9 + Math.min(S.streak, 10) * .08)) * Math.min(1.5, (S.streak - 1) * .28) : 0;
      const b = S.b;
      if (b.st === 'wind'){ S.pend.t -= dt; if (S.pend.t <= 0) this.release(); return; }
      if (b.st === 'ready'){ b.x = players[S.turn].px * .4; b.y = 2; b.z = 0; return; }
      const pz = b.z; b.t += dt; b.vy -= 14 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.sp += dt * 9;
      if (!b.sc && pz < 10 && b.z >= 10){
        const k = (10 - pz) / (b.z - pz), cy = b.y - b.vy * dt * (1 - k), cx = b.x - b.vx * dt * (1 - k), dx = Math.abs(cx - S.hx), dy = cy - 3;
        if (b.vy < 0 && dx < .5 && Math.abs(dy) < .8){
          const sw = dx < .22, pts = (sw ? 3 : 2) + Math.floor(S.streak / 3);
          S.streak++; S.sc[S.turn] += pts; b.sc = true; S.net = 1; shake = 4; say(sw ? 'SWISH!' : 'BOA!', '+' + pts);
          sparks(P(S.hx, 3, 10), 26); send(S.turn, {t: 'pt', w: true}); if (chars[S.turn]) chars[S.turn].play('cheer', 1.2);
        } else if (dx < .95 && Math.abs(dy) < 1.1){ b.vz = -b.vz * .35; b.vy = Math.abs(b.vy) * .5; b.vx = (cx - S.hx) * 2; b.z = 9.95; shake = 3; }
      }
      if (b.z > 10.3 && !b.sc && b.vz > 0 && b.y > 2.8 && b.y < 4.6 && Math.abs(b.x - S.hx) < 1.2){ b.vz = -b.vz * .4; b.z = 10.3; shake = 3; }
      if (b.sc && b.z > 10){ b.vx *= .96; b.vz *= .9; }
      if (b.y < .3 && b.vy < 0){ b.y = .3; b.vy = -b.vy * .55; }
      if (b.vz < 0 && b.z < 0){ b.z = 0; b.vz = 0; }
      if (b.t > 1.7 || b.z > 14){
        if (!b.sc){ S.streak = 0; say(S.lastPw > .77 ? 'Forte demais!' : S.lastPw < .23 ? 'Fraco!' : 'Errou!', ''); send(S.turn, {t: 'pt', w: false}); if (chars[S.turn]) chars[S.turn].action('miss'); }
        S.sh[S.turn]++; S.b = newHB(); S.wait = .5;
        if (act().every(i => S.sh[i] >= 10)){ const r = winText(S.sc); gameOver(r.t, r.w); } else S.turn = nextTurn(S.turn);
      }
    },
  };

  /* ---------- BOLICHE (lógica) ---------- */
  const mkPins = () => { const a = []; for (let k = 0; k < 4; k++) for (let j = 0; j <= k; j++) a.push({x: (j - k / 2) * .3, z: 9 + k * .34, st: 0, vx: 0, vz: 0, a: 0, ax: 0}); return a; };
  const newBB = () => ({x: 0, z: .3, vx: 0, vz: 0, g: false, sp: 0, hook: 0});
  SP.bowl = {
    start(){ S = {pl: [0, 1].map(() => ({fr: 0, th: 0, sc: 0})), turn: act()[0], pins: mkPins(), prev: 0, st: 'aim', t: 0, b: newBB(), pend: null}; },
    swing(p, pw, d){
      if (p !== S.turn || S.st !== 'aim') return;
      if (players[p].btn.B){ S.pend = {pw, d, t: now()}; return; }
      this.throw(p, pw, d);
    },
    release(p){ if (p !== S.turn || S.st !== 'aim' || !S.pend) return; if (now() - S.pend.t < 900) this.throw(p, S.pend.pw, S.pend.d); S.pend = null; },
    throw(p, pw, d){
      const b = S.b; S.pend = null;
      if (chars[p]){ chars[p].action('bowl'); }
      S.st = 'wind'; S.t = 0; S.thr = {p, pw, d};
    },
    roll(){
      const {p, pw, d} = S.thr, b = S.b;
      b.x = clamp(players[p].px * .45, -.45, .45); b.z = .3; b.vz = 4.5 + pw * 7; b.vx = clamp(d, -1, 1) * .18; b.hook = -clamp(d, -1, 1) * .55; S.st = 'roll'; S.t = 0; send(p, {t: 'hit'});
      if (chars[p]) chars[p].showProp(false);
    },
    update(dt){
      S.t += dt; const b = S.b, pins = S.pins;
      if (S.st === 'aim'){ b.x = clamp(players[S.turn].px * .45, -.45, .45); b.z = .3; return; }
      if (S.st === 'wind'){ if (S.t > .55) this.roll(); return; }
      b.sp += dt * 12;
      if (S.st === 'roll'){
        if (!b.g) b.vx += b.hook * dt * clamp(b.z / 6, 0, 1);
        b.x += b.vx * dt; b.z += b.vz * dt;
        if (Math.abs(b.x) > .53){ b.g = true; b.vx = 0; b.x = Math.sign(b.x) * .6; }
        if (!b.g) pins.forEach(p => { if (p.st === 0 && Math.abs(b.z - p.z) < .2 && Math.abs(b.x - p.x) < .2){ p.st = 1; p.vx = b.vx * .5 + (p.x - b.x) * 4 + rnd(-.3, .3); p.vz = b.vz * .55; b.vz *= .96; shake = 2; } });
        if (b.z > 10.8){ S.st = 'settle'; S.t = 0; }
      }
      pins.forEach(p => {
        if (p.st !== 1) return;
        p.x += p.vx * dt; p.z += p.vz * dt; p.a = Math.min(1.5, p.a + dt * 5); p.ax = Math.atan2(p.vx, p.vz); p.vx *= .98; p.vz *= .98;
        if (Math.hypot(p.vx, p.vz) > .6) pins.forEach(q => { if (q.st === 0 && Math.hypot(q.x - p.x, q.z - p.z) < .26){ q.st = 1; q.vx = p.vx * .6 + (q.x - p.x) * 3; q.vz = p.vz * .6; } });
      });
      if (S.st === 'settle' && S.t > 1.4){
        pins.forEach(p => { if (p.st === 1) p.st = 2; });
        const down = pins.filter(p => p.st === 2).length, pl = S.pl[S.turn], nd = down - S.prev, gut = b.g;
        S.prev = down; pl.sc += nd; pl.th++;
        const strike = pl.th === 1 && down === 10, spare = pl.th === 2 && down === 10, c = chars[S.turn];
        say(strike ? 'STRIKE!' : spare ? 'SPARE!' : nd === 0 ? (gut ? 'Canaleta!' : 'Errou!') : nd + (nd === 1 ? ' pino' : ' pinos'), '');
        if (c){ if (strike || spare) c.play('cheer', 1.4); else if (nd >= 6) c.action('pump'); else c.action('miss'); }
        if (strike || spare) sparks(P(0, .6, 9.5), 30); send(S.turn, {t: 'pt', w: nd >= 7});
        if (strike || pl.th >= 2){
          pl.fr++; pl.th = 0; S.pins = mkPins(); S.prev = 0;
          if (act().every(i => S.pl[i].fr >= 5)){ const r = winText(S.pl.map(q => q.sc)); gameOver(r.t, r.w); } else S.turn = nextTurn(S.turn);
        }
        S.b = newBB(); S.st = 'aim'; chars.forEach(c2 => c2 && c2.showProp(true));
      }
    },
  };

  /* ---------- BEISEBOL (lógica) ---------- */
  SP.base = {
    start(){ S = {sc: [0, 0], pit: [0, 0], turn: act()[0], b: {st: 'wait', x: 0, y: 1.7, z: 18, t: 0}, t: 0, tw: 1.6, wind: false}; },
    swing(p, pw, d){
      const b = S.b; if (p !== S.turn) return;
      if (chars[p]) chars[p].action('swing');
      if (b.st !== 'pitch') return;
      const bx = clamp(players[p].hitX * .8, -.8, .8);
      if (b.z < -.5 || b.z > .9 || Math.abs(b.x - bx) > .5){ const q = P(bx, 1, 0); pop(b.z > .9 ? 'Cedo' : b.z < -.5 ? 'Tarde' : 'Longe', q.x, q.y); return; }
      const tau = clamp(b.z / .5, -1, 1), th = tau * .85 + d * .3, off = Math.abs(b.x - bx) / .5;
      const dist = (15 + pw * 100) * (1 - .35 * off) * (1 - .45 * Math.abs(tau)), fair = Math.abs(th) < .78;
      Object.assign(b, {st: 'hit', t: 0, T: 1 + dist / 80, dist, th, fair, hr: fair && dist >= 80, x0: b.x, y0: b.y}); shake = 4 + pw * 4; sparks(P(b.x, b.y, 0), 22); send(p, {t: 'hit'});
    },
    end(txt, pts, sub){
      const t = S.turn; S.sc[t] += pts; say(txt, sub || ''); S.pit[t]++; send(t, {t: 'pt', w: pts > 0});
      if (chars[t]){ if (pts >= 80) chars[t].play('cheer', 1.4); else if (pts > 0) chars[t].action('pump'); else chars[t].action('miss'); }
      S.b = {st: 'wait', x: 0, y: 1.7, z: 18, t: 0}; S.tw = 1.9; S.wind = false;
      if (act().every(i => S.pit[i] >= 10)){ const r = winText(S.sc); gameOver(r.t, r.w); } else S.turn = nextTurn(S.turn);
    },
    update(dt){
      S.t += dt; const b = S.b; b.t += dt;
      if (b.st === 'wait'){
        if (!S.wind && b.t > S.tw - .62){ S.wind = true; if (npc) npc.action('pitch'); }
        if (b.t > S.tw) Object.assign(b, {st: 'pitch', t: 0, D: rnd(.95, 1.5), x0: rnd(-.35, .35), x1: rnd(-.45, .45), cv: rnd(-.25, .25)});
      }
      else if (b.st === 'pitch'){
        const f = b.t / b.D; b.z = 18 * (1 - f); b.x = b.x0 + (b.x1 - b.x0) * f + b.cv * Math.sin(f * 3.14); b.y = 1.7 - .8 * f + Math.sin(f * 3.14) * .15;
        if (b.z < -1.4) SP.base.end('Strike!', 0);
      } else if (b.st === 'hit'){
        const f = Math.min(1, b.t / b.T); b.x = b.x0 + b.dist * f * Math.sin(b.th); b.z = b.dist * f * Math.cos(b.th); b.y = b.y0 + Math.min(b.dist * .35, 30) * 4 * f * (1 - f) - (1 - b.y0 + .1) * f * f;
        if (f >= 1) SP.base.end(b.hr ? 'HOME RUN!' : b.fair ? 'Rebatida!' : 'Foul!', b.fair ? Math.round(b.dist) + (b.hr ? 50 : 0) : 0, Math.round(b.dist) + ' m');
      }
    },
  };

  /* ================= PERSONALIZAÇÃO ================= */
  let custP = 0, custTab = 0, custBack = 'menu', brush = {col: '#1b1233', size: 16, erase: false}, paintLast = null, paintRect = null;
  const custCv = [0, 1].map(() => { const c = document.createElement('canvas'); c.width = c.height = 512; return c; });
  const custInit = [false, false];
  const TABS = [['Rosto', 'face'], ['Desenhar', 'draw'], ['Cabelo', 'hair'], ['Cor do cabelo', 'hairColor'], ['Pele', 'skin'], ['Acessório', 'acc'],
    ['Camiseta', 'top'], ['Estampa', 'topPat'], ['Cor 2', 'top2'], ['Calça', 'bottom'], ['Cor da calça', 'bottomColor'], ['Sapato', 'shoe']];
  const faceThumbs = FACES.map((f, i) => { const c = document.createElement('canvas'); c.width = c.height = 128; drawFace(c.getContext('2d'), {face: i}, 128); return c; });
  const BRUSH_COLS = ['#1b1233', '#ffffff', '#ff3d5a', '#ff8a1f', '#ffd23f', '#2bb673', '#4cc9f0', '#2d6bff', '#8d5cf6', '#ff7eb6', '#6b4f3a', '#a0522d'];
  function enterCustom(i){
    if (i === 1 && !players[1].conn) i = 0;
    custP = i; custTab = 0; phase = 'custom'; focus = 0;
    if (!custInit[i]){ custInit[i] = true; const l = looks[i], c = custCv[i].getContext('2d'); if (l.customImg && l.customImg.complete) c.drawImage(l.customImg, 0, 0, 512, 512); }
  }
  function leaveCustom(){
    const l = looks[custP];
    if (l.face === 'custom'){ l.customData = custCv[custP].toDataURL(); l.customImg = custCv[custP]; }
    saveLook(custP, l); phase = 'menu';
  }
  function setLookProp(k, v){
    const l = looks[custP]; l[k] = v;
    if (chars[custP]) chars[custP].setLook(l);
  }
  function paintAt(x, y){
    const r = paintRect; if (!r) return;
    const cx = (x - r.x) / r.w * 512, cy = (y - r.y) / r.h * 512, c = custCv[custP].getContext('2d');
    c.save(); c.globalCompositeOperation = brush.erase ? 'destination-out' : 'source-over'; c.strokeStyle = brush.col; c.fillStyle = brush.col; c.lineWidth = brush.size * 2; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); if (paintLast){ c.moveTo(paintLast.x, paintLast.y); c.lineTo(cx, cy); c.stroke(); } else { c.arc(cx, cy, brush.size, 0, 6.283); c.fill(); }
    c.restore(); paintLast = {x: cx, y: cy};
    const l = looks[custP]; l.face = 'custom'; l.customImg = custCv[custP]; if (chars[custP]) chars[custP].redrawFace();
  }
  function paintUpdate(){
    if (phase !== 'custom' || TABS[custTab][1] !== 'draw' || calOn || !paintRect){ paintLast = null; return; }
    let pt = null;
    if (mouse.down && inside(paintRect, mouse.x, mouse.y)) pt = mouse;
    players.forEach(pl => { if (!pt && cursorOn(pl) && pl.btn.A && inside(paintRect, pl.cx, pl.cy)) pt = {x: pl.cx, y: pl.cy}; });
    if (pt) paintAt(pt.x, pt.y); else paintLast = null;
  }

  /* ================= ATUALIZAÇÃO ================= */
  function inputs(dt, tn){
    players.forEach((pl, i) => {
      pl.ai.on = i === 1 && !pl.conn;
      if (pl.conn && pl.gyro){
        const c = pl.cal, nx = clamp((pl.raw.y - c.yc) / c.sx, -1.3, 1.3), ny = clamp((pl.raw.p - c.pc) / c.sy, -1.3, 1.3);
        pl.nx = pl.fx(nx, dt); pl.ny = pl.fy(ny, dt);
        const cx = W / 2 + clamp(pl.nx, -1, 1) * W / 2, cy = H / 2 - clamp(pl.ny, -1, 1) * H / 2;
        if (Math.hypot(cx - pl.cx, cy - pl.cy) > 2.5) pl.cmt = tn;
        pl.cx = cx; pl.cy = cy; pl.ch.push({t: tn, x: cx, y: cy}); while (pl.ch.length > 30) pl.ch.shift();
        if (!pl.raw.k) pl.tx = clamp(pl.nx * 1.1, -1.1, 1.1);
        pl.nh.push({t: tn, x: pl.nx}); while (pl.nh.length > 40) pl.nh.shift();
      } else if (pl.conn){
        const ax = (pl.btn.R ? 1 : 0) - (pl.btn.L ? 1 : 0);
        if (!uiMode()) pl.dp = clamp(pl.dp + ax * 2.2 * dt, -1.1, 1.1);
        pl.tx = clamp(pl.raw.l * 1.1 + pl.dp, -1.1, 1.1);
      } else if (i === 0 && !uiMode()){
        const ax = (keys.ArrowRight ? 1 : 0) - (keys.ArrowLeft ? 1 : 0);
        if (ax) pl.tx = clamp(pl.tx + ax * 2.2 * dt, -1.1, 1.1);
        else if (tn - mouse.t < 1500) pl.tx = clamp((mouse.x / W * 2 - 1) * 1.1, -1.1, 1.1);
      }
      pl.cool = Math.max(0, pl.cool - dt); pl.sw = Math.max(0, pl.sw - dt * 4);
    });
  }
  function hover(tn){
    players.forEach(pl => { if (!cursorOn(pl) || tn - pl.cmt > 400) return; const k = hots.findIndex(o => inside(o, pl.cx, pl.cy)); if (k >= 0) focus = k; });
    if (tn - mouse.t < 300){ const k = hots.findIndex(o => inside(o, mouse.x, mouse.y)); if (k >= 0) focus = k; }
  }
  const SPORT_LAY = {pong: 'B', tennis: 'B', hoops: '', bowl: 'BLR', base: ''};
  function layoutFor(i){
    const pl = players[i];
    if (calOn) return calP === i ? 'A' + (calMode === 'entry' ? '' : 'H') : '';
    if (phase === 'lobby') return 'H';
    if (paused || phase === 'menu' || phase === 'over' || phase === 'custom') return 'AH12MUDLR' + (paused ? 'P' : '');
    return 'HP12M' + (SPORT_LAY[sport] || '') + (pl.gyro ? '' : 'ALR');
  }
  function update(dt){
    const tn = now();
    tNow += dt; shake = Math.max(0, shake - dt * 25);
    particles.forEach(p => { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 700 * dt; p.rot += dt * 9; });
    particles = particles.filter(p => p.t < p.life);
    pops.forEach(p => { p.t += dt; p.y -= 50 * dt; }); pops = pops.filter(p => p.t < 1);
    marks.forEach(m => m.t += dt); marks = marks.filter(m => m.t < 1.4);
    if (msg){ msg.t += dt; if (msg.t > 1.7) msg = null; }
    if (toastO){ toastO.k += dt; if (toastO.k > 2.6) toastO = null; }
    inputs(dt, tn); syncLooks();
    if (uiMode()) hover(tn);
    paintUpdate();
    layT += dt;
    if (layT > .15){ layT = 0; players.forEach((pl, i) => { if (!pl.conn) return; const l = layoutFor(i); if (l !== pl.lay){ pl.lay = l; send(i, {t: 'lay', on: l}); } }); }
    if (calOn){ calT += dt; if (calStep === 'still' && calT > 13) nextCal(); if (calStep === 'done' && calT > 1.4) finishCal(); return; }
    if (paused) return;
    players.forEach((pl, i) => {
      if (pl.ai.on && sport === 'pong'){
        const want = (phase === 'rally' && ball.h === 0) ? clamp(-ball.x, -.9, .9) : 0;
        pl.tx += clamp(want - pl.tx, -1.5 * dt, 1.5 * dt);
        if (phase === 'serve' && server === 1 && timer > 1.0) swing(1, .4, rnd(-.5, .5));
        else if (phase === 'rally' && canHit(1) && Math.random() < dt * 14) swing(1, rnd(.3, .75), rnd(-.5, .5));
      }
      pl.px += (pl.tx - pl.px) * Math.min(1, dt * 18);
      pl.hist.push({t: tn, x: pl.px}); while (pl.hist.length && pl.hist[0].t < tn - 700) pl.hist.shift();
    });
    if (phase === 'over'){ timer += dt; return; }
    if (sport && sport !== 'pong'){ if (phase === 'play') SP[sport].update(dt); return; }
    if (phase === 'serve'){
      timer += dt; const s = side(server);
      ball.x = s * (players[server].px + .02); ball.y = .3 + Math.sin(tNow * 5) * .02; ball.z = server ? L + .15 : -.15; ball.h = server;
    } else if (phase === 'rally'){
      const n = 2; for (let i = 0; i < n; i++) step(dt * TS / n);
      players.forEach((pl, i) => { if (!pl.q || pl.ai.on) return; pl.q.t += dt;
        if (phase !== 'rally' || ball.h !== 1 - i){ pl.q = null; return; }
        pl.hitX = histAt(pl, pl.conn ? 60 : 20); const zl = i ? L - ball.z : ball.z;
        if (canHit(i) && zl < .2) doHit(i, pl.q.pw, pl.q.h, pl.q.hd, pl.q.t);
        else if (pl.q.t > .55){ pl.q = null; } });
    } else if (phase === 'point'){
      timer += dt; step(dt * TS * .6);
      if (timer > 1.8){ if (winner >= 0) gameOver(nm(winner) + ' venceu!', winner); else { resetServe(); phase = 'serve'; timer = 0; } }
    }
  }

  /* ================= MUNDO 3D ================= */
  const Mat = (c, o = {}) => new THREE.MeshStandardMaterial(Object.assign({color: c, roughness: .75}, o));
  function ctex(w, h, draw, rep){ const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (rep){ t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...rep); } return t; }
  const grad = (a, b) => ctex(4, 256, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, a); g.addColorStop(1, b); c.fillStyle = g; c.fillRect(0, 0, w, h); });
  function mkScene(a, b){ const s = new THREE.Scene(); s.background = grad(a, b); return s; }
  function lights(s, pos, size, target = [0, 0, 0], hemi = 1.5){
    s.add(new THREE.HemisphereLight(0xffffff, 0x8a7a66, hemi));
    const d = new THREE.DirectionalLight(0xffffff, 2.2); d.position.set(...pos); d.target.position.set(...target); s.add(d, d.target);
    d.castShadow = true; d.shadow.mapSize.set(2048, 2048); const c = d.shadow.camera; c.left = c.bottom = -size; c.right = c.top = size; c.near = .5; c.far = 120; d.shadow.bias = -.0004; d.shadow.normalBias = .03;
  }
  const blobTex = ctex(64, 64, (c) => { const g = c.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(0,0,0,.5)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 64); });
  const blob = r => { const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), new THREE.MeshBasicMaterial({map: blobTex, transparent: true, depthWrite: false})); m.rotation.x = -Math.PI / 2; m.renderOrder = 2; return m; };
  const ringTex = ctex(64, 64, c => { c.strokeStyle = '#fff'; c.lineWidth = 7; c.beginPath(); c.arc(32, 32, 26, 0, 6.283); c.stroke(); });
  function mkMarks(s){ const pool = Array.from({length: 6}, () => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({map: ringTex, transparent: true, depthWrite: false})); m.rotation.x = -Math.PI / 2; m.renderOrder = 3; s.add(m); return m; }); return pool; }
  function syncMarks(pool){ pool.forEach((m, i) => { const k = marks[marks.length - 1 - i]; m.visible = !!k; if (!k) return; const f = k.t / 1.4; m.position.set(k.x, k.y, -k.z); m.scale.setScalar(k.r * 2 * (1 + f)); m.material.opacity = 1 - f; m.material.color.set(k.bad ? '#ff4f8b' : '#ffffff'); }); }
  function mkTrail(s, r, col){ const ms = Array.from({length: 7}, (_, i) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r * (.3 + i * .09), 8, 6), new THREE.MeshBasicMaterial({color: col, transparent: true, opacity: .08 + i * .05, depthWrite: false})); s.add(m); return m; }); return ms; }
  function syncTrail(ms, pts, on){ ms.forEach((m, i) => { const p = pts[pts.length - ms.length + i - 1]; m.visible = on && !!p; if (p) m.position.set(p.x, p.y, -p.z); }); }
  const woodTex = (a = '#e3a35e', b = '#d18d4a') => ctex(256, 256, (c, w, h) => { for (let i = 0; i < 8; i++){ c.fillStyle = i % 2 ? a : b; c.fillRect(0, i * 32, w, 32); c.fillStyle = 'rgba(0,0,0,.08)'; c.fillRect(0, i * 32, w, 2); c.fillRect((i * 97) % 256, i * 32, 2, 32); } }, [10, 10]);
  function crowdTex(){ return ctex(512, 128, (c, w, h) => { c.fillStyle = '#5b3da8'; c.fillRect(0, 0, w, h); for (let i = 0; i < 700; i++){ c.fillStyle = ['#ff4f8b', '#ffd23f', '#4cc9f0', '#fff', '#8d5cf6', '#2bb673', '#ff8a1f'][i % 7]; c.beginPath(); c.arc(Math.random() * w, 6 + (i % 7) * 18 + Math.random() * 6, 4, 0, 6.28); c.fill(); } }, [4, 1]); }
  function bannerTex(txt, bg, fg){ return ctex(512, 64, (c, w, h) => { c.fillStyle = bg; c.fillRect(0, 0, w, h); c.font = '44px "Lilita One", sans-serif'; c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(txt, w / 2, h / 2 + 2); }, [3, 1]); }
  function box(w, h, d, m, x, y, z, s){ const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, -z); o.castShadow = o.receiveShadow = true; if (s) s.add(o); return o; }

  const visibleChars = new Set();
  function put(c, s, x, y, z, ry, sc, dt){
    if (!c) return;
    if (c.obj.parent !== s) s.add(c.obj);
    const o = c.obj, nx = x, nz = -z;
    if (c._lp && dt > 0) c.speed = c.speed * .7 + .3 * (Math.hypot(nx - c._lp[0], nz - c._lp[1]) / dt / sc); else c.speed = 0;
    c._lp = [nx, nz]; o.position.set(nx, y, nz); o.rotation.y = ry; o.scale.setScalar(sc); o.visible = true; visibleChars.add(c);
  }

  /* ---- MENU / PERSONALIZAÇÃO ---- */
  let WM = null;
  function buildMenu(){
    const s = mkScene('#2b1d5c', '#8a5bd8'); lights(s, [2, 6, 4], 4, [0, 0, 0], 1.7);
    const st = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.8, .2, 48), Mat('#ffd23f')); st.position.y = -.1; st.receiveShadow = true; s.add(st);
    const st2 = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.0, .21, 48), Mat('#ff8a1f')); st2.position.y = -.095; st2.receiveShadow = true; s.add(st2);
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), Mat('#c4642a')); fl.rotation.x = -Math.PI / 2; fl.position.y = -.2; fl.receiveShadow = true; s.add(fl);
    for (let i = 0; i < 9; i++){ const b = new THREE.Mesh(new THREE.SphereGeometry(.5 + Math.random() * .6, 16, 12), Mat(['#ff4f8b', '#4cc9f0', '#ffd23f', '#2bb673', '#8d5cf6'][i % 5], {roughness: .4})); b.position.set((i - 4) * 2.3, 2.5 + Math.random() * 2, -6 - Math.random() * 3); s.add(b); }
    return {s};
  }
  function syncMenu(dt){
    const w = WM || (WM = buildMenu()), s = w.s;
    if (phase === 'custom'){
      const c = chars[custP]; put(c, s, 0, 0, 0, Math.sin(tNow * .5) * .55, 1, dt); c.base = 'idle';
      const ox = W > H ? .44 : 0; setCam([ox, .62, -1.95], [ox, .52, 0], 40);
    } else {
      const two = !!players[1].conn;
      put(chars[0], s, two ? -.45 : 0, 0, 0, two ? .25 : 0, 1, dt);
      if (two) put(chars[1], s, .45, 0, 0, -.25, 1, dt);
      [0, 1].forEach(i => { const c = chars[i]; if (c){ c.base = 'idle'; c.setProp(null); if (!c.override && Math.random() < dt * .12) c.play(Math.random() < .5 ? 'wave' : 'dance', 2.2); } });
      setCam([0, 1.08, -3.1], [0, 1.0, 0], 40);
    }
    return s;
  }

  /* ---- PING PONG ---- */
  let WPo = null;
  function buildPong(){
    const s = mkScene('#2b1d5c', '#7a4bd0'); lights(s, [1.5, 5, 1.5], 4, [0, -.76, -1.4]);
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), Mat('#fff', {map: woodTex()})); fl.rotation.x = -Math.PI / 2; fl.position.y = -.76; fl.receiveShadow = true; s.add(fl);
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(40, 10), Mat('#4a2f95')); wall.position.set(0, 3, -(L + 6)); s.add(wall);
    for (let i = 0; i < 6; i++){ const l = new THREE.Mesh(new THREE.CircleGeometry(.8, 24), new THREE.MeshBasicMaterial({color: '#9b7ae8'})); l.position.set((i - 2.5) * 3.2, 3.3, -(L + 5.9)); s.add(l); }
    const blue = Mat('#2d6bff', {roughness: .45}), white = Mat('#ffffff'), leg = Mat('#3a3d48');
    box(TW * 2, .04, L, blue, 0, -.02, L / 2, s);
    const ln = (w, d, x, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), white); m.rotation.x = -Math.PI / 2; m.position.set(x, .0015, -z); s.add(m); };
    ln(.02, L, -TW + .01, L / 2); ln(.02, L, TW - .01, L / 2); ln(TW * 2, .02, 0, .01); ln(TW * 2, .02, 0, L - .01); ln(.006, L, 0, L / 2);
    [[-TW + .12, .2], [TW - .12, .2], [-TW + .12, L - .2], [TW - .12, L - .2]].forEach(([x, z]) => box(.06, .72, .06, leg, x, -.4, z, s));
    const net = new THREE.Mesh(new THREE.PlaneGeometry(TW * 2 + .15, NET), new THREE.MeshStandardMaterial({map: ctex(256, 32, (c, w, h) => { c.strokeStyle = '#fff'; c.lineWidth = 1.5; for (let x = 0; x < w; x += 6){ c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); } for (let y = 0; y < h; y += 6){ c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); } }), transparent: true, side: THREE.DoubleSide, opacity: .9}));
    net.position.set(0, NET / 2, -L / 2); s.add(net);
    box(TW * 2 + .15, .015, .012, white, 0, NET, L / 2, s);
    [-1, 1].forEach(k => box(.025, NET + .02, .025, leg, k * (TW + .08), NET / 2, L / 2, s));
    const bm = new THREE.Mesh(new THREE.SphereGeometry(.028, 16, 12), Mat('#fff8e6', {roughness: .3, emissive: '#332a10'})); bm.castShadow = true; s.add(bm);
    const bl = blob(.04); s.add(bl);
    return {s, bm, bl, marks: mkMarks(s), trail: mkTrail(s, .028, '#ffffff'), tr: []};
  }
  function syncPong(dt){
    const w = WPo || (WPo = buildPong()), s = w.s, p0 = players[0], p1 = players[1];
    setCam([p0.px * .3, 2.05, -2.75], [p0.px * .1, -.3, 1.75], 50);
    [0, 1].forEach(i => { const c = chars[i]; if (!c) return; c.setProp('paddle'); c.base = 'ready'; c.strafe = true; });
    put(chars[0], s, p0.px - .3, -.76, -.62, Math.PI, 1.75, dt);
    put(chars[1], s, -p1.px + .3, -.76, L + .62, 0, 1.75, dt);
    w.bm.position.set(ball.x, ball.y, -ball.z);
    const over = Math.abs(ball.x) < TW && ball.z > 0 && ball.z < L && ball.y > 0; w.bl.visible = over; w.bl.position.set(ball.x, .003, -ball.z); w.bl.scale.setScalar(1 + ball.y * 2);
    if (phase === 'rally'){ w.tr.push({x: ball.x, y: ball.y, z: ball.z}); if (w.tr.length > 12) w.tr.shift(); } else w.tr.length = 0;
    syncTrail(w.trail, w.tr, phase === 'rally'); syncMarks(w.marks);
    return s;
  }

  /* ---- TÊNIS ---- */
  let WT = null;
  function buildTennis(){
    const s = mkScene('#4cc9f0', '#bdeeff'); lights(s, [6, 18, -4], 22, [0, 0, -12]);
    const gr = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), Mat('#3f9d5a')); gr.rotation.x = -Math.PI / 2; gr.position.set(0, -.01, -NZ); gr.receiveShadow = true; s.add(gr);
    const X0 = DW + 3, Z0 = 6, TWd = X0 * 2, TLn = CL + Z0 * 2;
    const court = ctex(512, 1024, (c, w, h) => {
      const sx = x => (x + X0) / TWd * w, sz = z => (1 - (z + Z0) / TLn) * h;
      c.fillStyle = '#3f86e0'; c.fillRect(0, 0, w, h); c.fillStyle = '#2f6fd6'; c.fillRect(sx(-DW), sz(CL), sx(DW) - sx(-DW), sz(0) - sz(CL));
      c.strokeStyle = '#fff'; c.lineWidth = 3; const ln = (x1, z1, x2, z2) => { c.beginPath(); c.moveTo(sx(x1), sz(z1)); c.lineTo(sx(x2), sz(z2)); c.stroke(); };
      ln(-DW, 0, DW, 0); ln(-DW, CL, DW, CL); ln(-DW, 0, -DW, CL); ln(DW, 0, DW, CL); ln(-HW, 0, -HW, CL); ln(HW, 0, HW, CL);
      ln(-HW, NZ - SL, HW, NZ - SL); ln(-HW, NZ + SL, HW, NZ + SL); ln(0, NZ - SL, 0, NZ + SL); ln(0, 0, 0, .3); ln(0, CL, 0, CL - .3);
    });
    const cp = new THREE.Mesh(new THREE.PlaneGeometry(TWd, TLn), Mat('#fff', {map: court, roughness: .9})); cp.rotation.x = -Math.PI / 2; cp.position.set(0, .002, -NZ); cp.receiveShadow = true; s.add(cp);
    const box2 = new THREE.Mesh(new THREE.PlaneGeometry(HW, SL), new THREE.MeshBasicMaterial({color: '#ffd23f', transparent: true, opacity: .25, depthWrite: false})); box2.rotation.x = -Math.PI / 2; s.add(box2);
    const netTex = ctex(512, 64, (c, w, h) => { c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = 1; for (let x = 0; x < w; x += 5){ c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); } for (let y = 0; y < h; y += 5){ c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); } });
    const nw = (DW + .9) * 2, net = new THREE.Mesh(new THREE.PlaneGeometry(nw, NH), new THREE.MeshStandardMaterial({map: netTex, color: '#222', transparent: true, side: THREE.DoubleSide}));
    net.position.set(0, NH / 2, -NZ); s.add(net);
    box(nw, .07, .03, Mat('#fff'), 0, NH, NZ, s);
    [-1, 1].forEach(k => { const p = new THREE.Mesh(new THREE.CylinderGeometry(.05, .05, 1.07, 12), Mat('#1b1233')); p.position.set(k * (DW + .9), .535, -NZ); p.castShadow = true; s.add(p); });
    const crowd = crowdTex();
    [[0, CL + 9, 0, 70], [-(DW + 10), NZ, Math.PI / 2, 46], [DW + 10, NZ, -Math.PI / 2, 46]].forEach(([x, z, ry, len]) => {
      const g = new THREE.Group(); g.position.set(x, 0, -z); g.rotation.y = ry;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(len, 2.2, .3), new THREE.MeshStandardMaterial({map: bannerTex('SPORTEC', '#1d5c3c', '#ffd23f')})); wall.position.set(0, 1.1, 0); g.add(wall);
      const st = new THREE.Mesh(new THREE.PlaneGeometry(len, 9), Mat('#fff', {map: crowd})); st.position.set(0, 5.5, -3.5); st.rotation.x = -.6; g.add(st);
      s.add(g);
    });
    const bm = new THREE.Mesh(new THREE.SphereGeometry(.065, 16, 12), Mat('#d7f542', {roughness: .5, emissive: '#2a3300'})); bm.castShadow = true; s.add(bm);
    const bl = blob(.12); s.add(bl);
    const aimR = new THREE.Mesh(new THREE.RingGeometry(.45, .62, 32), new THREE.MeshBasicMaterial({color: '#ff3d5a', transparent: true, opacity: .85, depthWrite: false})); aimR.rotation.x = -Math.PI / 2; aimR.renderOrder = 4; s.add(aimR);
    const aimD = new THREE.Mesh(new THREE.CircleGeometry(.14, 20), new THREE.MeshBasicMaterial({color: '#ff3d5a', depthWrite: false})); aimD.rotation.x = -Math.PI / 2; aimD.renderOrder = 4; s.add(aimD);
    return {s, bm, bl, box2, aimR, aimD, marks: mkMarks(s), trail: mkTrail(s, .065, '#e6ff78')};
  }
  function syncTennis(dt){
    const w = WT || (WT = buildTennis()), s = w.s, q0 = S.pp[0], q1 = S.pp[1], b = S.b;
    setCam([q0.x * .35, 4.4, -9.6], [q0.x * .2, 0, 8.5], 50);
    [0, 1].forEach(i => { const c = chars[i]; if (!c) return; c.setProp('racket'); c.base = 'ready'; c.strafe = false; });
    put(chars[0], s, q0.x, 0, q0.z, Math.PI, 1.6, dt);
    put(chars[1], s, q1.x, 0, q1.z, 0, 1.6, dt);
    w.bm.position.set(b.x, b.y, -b.z); w.bl.position.set(b.x, .004, -b.z); w.bl.scale.setScalar(1 + b.y * .4);
    const sv = S.st === 'serve' || S.st === 'toss'; w.box2.visible = sv;
    if (sv){ const sgn = (S.srv === 0 ? 1 : -1) * (S.side ? 1 : -1), z0 = S.srv === 0 ? NZ : NZ - SL; w.box2.position.set(sgn * HW / 2, .005, -(z0 + SL / 2)); }
    // alvo da mira do J1 (para onde a bola vai)
    const human = !players[0].ai.on, a0 = aimOf(0, 0);
    let ax = null, az = 0;
    if (human && S.st === 'rally' && (b.h === 1 || S.q[0])){ ax = clamp(a0 * HW * .9, -3.8, 3.8); az = CL - 3.8; }
    else if (human && (S.st === 'serve' || S.st === 'toss') && S.srv === 0){ const dirX = S.side ? 1 : -1; ax = dirX * clamp(1.9 + a0 * dirX * 1.6, .4, 3.7); az = NZ + SL - 1.6; }
    w.aimR.visible = w.aimD.visible = ax !== null;
    if (ax !== null){ const pu = 1 + Math.sin(tNow * 6) * .08; w.aimR.position.set(ax, .02, -az); w.aimR.scale.setScalar(pu); w.aimD.position.set(ax, .021, -az); }
    syncTrail(w.trail, S.trail, S.st === 'rally'); syncMarks(w.marks);
    return s;
  }

  /* ---- BASQUETE ---- */
  let WH = null;
  function buildHoops(){
    const s = mkScene('#2b1d5c', '#7a4bd0'); lights(s, [3, 12, -2], 12, [0, 0, -6]);
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), Mat('#fff', {map: woodTex('#f2b467', '#e3a052')})); fl.rotation.x = -Math.PI / 2; fl.position.z = -8; fl.receiveShadow = true; s.add(fl);
    const key = new THREE.Mesh(new THREE.PlaneGeometry(4.9, 8.5), new THREE.MeshStandardMaterial({map: ctex(256, 512, (c, w, h) => { c.fillStyle = 'rgba(255,79,139,.75)'; c.fillRect(0, 0, w, h); c.strokeStyle = '#fff'; c.lineWidth = 8; c.strokeRect(4, 4, w - 8, h - 8); c.beginPath(); c.arc(w / 2, h, w * .36, Math.PI, 0); c.stroke(); }), transparent: true}));
    key.rotation.x = -Math.PI / 2; key.position.set(0, .003, -6.9); key.receiveShadow = true; s.add(key);
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(60, 14), Mat('#4a2f95')); wall.position.set(0, 7, -16); s.add(wall);
    const ban = new THREE.Mesh(new THREE.PlaneGeometry(20, 1.4), new THREE.MeshBasicMaterial({map: bannerTex('SPORTEC · BASQUETE', '#ff8a1f', '#fff')})); ban.position.set(0, 5.6, -15.9); s.add(ban);
    const hoop = new THREE.Group(); s.add(hoop);
    const board = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.6, .08), new THREE.MeshStandardMaterial({map: ctex(256, 170, (c, w, h) => { c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.strokeStyle = '#ff4f8b'; c.lineWidth = 8; c.strokeRect(4, 4, w - 8, h - 8); c.strokeRect(w * .33, h * .45, w * .34, h * .4); })}));
    board.position.set(0, 3.75, -10.35); board.castShadow = true; hoop.add(board);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(.5, .035, 10, 40), Mat('#ff3d3d', {roughness: .3, metalness: .3})); rim.rotation.x = Math.PI / 2; rim.position.set(0, 3, -10); hoop.add(rim);
    const netM = new THREE.Mesh(new THREE.CylinderGeometry(.5, .3, .55, 18, 4, true), new THREE.MeshStandardMaterial({map: ctex(128, 64, (c, w, h) => { c.strokeStyle = '#fff'; c.lineWidth = 3; for (let x = -h; x < w; x += 14){ c.beginPath(); c.moveTo(x, 0); c.lineTo(x + h, h); c.moveTo(x + h, 0); c.lineTo(x, h); c.stroke(); } }), transparent: true, side: THREE.DoubleSide, alphaTest: .3}));
    netM.position.set(0, 2.72, -10); hoop.add(netM);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(.12, .12, 1.1), Mat('#8d7ad1')); arm.position.set(0, 3.6, -10.9); hoop.add(arm);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(.1, .12, 3.7, 12), Mat('#8d7ad1')); pole.position.set(0, 1.85, -11.4); pole.castShadow = true; hoop.add(pole);
    const bt = ctex(256, 128, (c, w, h) => { c.fillStyle = '#ff8a1f'; c.fillRect(0, 0, w, h); c.strokeStyle = '#1b1233'; c.lineWidth = 4; c.beginPath(); c.moveTo(0, h / 2); c.lineTo(w, h / 2); for (let k = 0; k < 4; k++){ c.moveTo(k * w / 4, 0); c.lineTo(k * w / 4, h); } c.stroke(); });
    const bm = new THREE.Mesh(new THREE.SphereGeometry(.3, 24, 16), Mat('#fff', {map: bt, roughness: .6})); bm.castShadow = true; s.add(bm);
    const aim = new THREE.Mesh(new THREE.RingGeometry(.12, .18, 24), new THREE.MeshBasicMaterial({color: '#ff4f8b', side: THREE.DoubleSide})); aim.rotation.x = -Math.PI / 2; s.add(aim);
    return {s, hoop, netM, bm, aim, bl: (() => { const b = blob(.35); s.add(b); return b; })()};
  }
  const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
  function syncHoops(dt){
    const w = WH || (WH = buildHoops()), s = w.s, b = S.b, t = S.turn, o = act().length > 1 ? nextTurn(t) : -1;
    setCam([0, 3.9, -6.6], [0, 2.4, 10], 48);
    w.hoop.position.x = S.hx; w.netM.rotation.y = Math.sin(tNow * 30) * S.net * .3; w.netM.scale.y = 1 + S.net * .25;
    const c = chars[t];
    if (c){ c.setProp(null); c.base = b.st === 'ready' ? 'hold' : 'idle'; put(c, s, players[t].px * .4, 0, -.75, Math.PI, 2.2, dt); }
    if (o >= 0 && chars[o]){ chars[o].setProp(null); chars[o].base = 'idle'; put(chars[o], s, 2.6, 0, -1.5, Math.PI + .5, 2.2, dt); }
    if ((b.st === 'ready' || b.st === 'wind') && c){ c.obj.updateMatrixWorld(true); c.bones.hand_L.getWorldPosition(_v); c.bones.hand_R.getWorldPosition(_v2); _v.add(_v2).multiplyScalar(.5); _v.z -= .22; w.bm.position.copy(_v); }
    else w.bm.position.set(b.x, b.y, -b.z);
    w.bm.rotation.x = -b.sp; w.bl.position.set(w.bm.position.x, .004, w.bm.position.z);
    w.aim.visible = b.st === 'ready'; w.aim.position.set(players[t].px * 2 + S.hx * 0, 3.02, -10);
    return s;
  }

  /* ---- BOLICHE ---- */
  let WB = null;
  function buildBowl(){
    const s = mkScene('#1b1233', '#3c2a78'); lights(s, [2, 8, -2], 8, [0, 0, -5], 1.3);
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), Mat('#2f1d3a')); fl.rotation.x = -Math.PI / 2; fl.position.set(0, -.02, -5); fl.receiveShadow = true; s.add(fl);
    const laneT = ctex(128, 1024, (c, w, h) => { for (let i = 0; i < 16; i++){ c.fillStyle = i % 2 ? '#f6c76b' : '#ebb85c'; c.fillRect(i * 8, 0, 8, h); } c.fillStyle = '#5a3a2a'; for (let i = -2; i <= 2; i++){ const x = w / 2 + i * 22, y = h * (1 - 4.1 / 14.5); c.beginPath(); c.moveTo(x, y - 30); c.lineTo(x - 6, y); c.lineTo(x + 6, y); c.fill(); } for (let i = -3; i <= 3; i++){ c.beginPath(); c.arc(w / 2 + i * 15, h * (1 - 2.2 / 14.5), 3, 0, 6.28); c.fill(); } });
    const lane = new THREE.Mesh(new THREE.BoxGeometry(1.06, .04, 14.5), Mat('#fff', {map: laneT, roughness: .25})); lane.position.set(0, -.02, -(14.5 / 2 - 3)); lane.receiveShadow = true; s.add(lane);
    [-1, 1].forEach(k => { const gu = new THREE.Mesh(new THREE.CylinderGeometry(.12, .12, 14.5, 12, 1, true, 0, Math.PI), Mat('#3a3d48', {side: THREE.DoubleSide})); gu.rotation.x = Math.PI / 2; gu.rotation.y = Math.PI; gu.rotation.z = 0; gu.position.set(k * .65, .0, -(14.5 / 2 - 3)); s.add(gu);
      box(.35, .25, 14.5, Mat(k < 0 ? '#ff4f8b' : '#4cc9f0'), k * 1.0, .1, 14.5 / 2 - 3, s); });
    box(3, .6, .4, Mat('#111'), 0, .25, 11.9, s);
    const mask = new THREE.Mesh(new THREE.PlaneGeometry(4, 1.2), new THREE.MeshBasicMaterial({map: bannerTex('SPORTEC', '#8d5cf6', '#ffd23f')})); mask.position.set(0, 1.5, -11.2); s.add(mask);
    const prof = [[0, 0], [.028, 0], [.04, .05], [.058, .12], [.054, .19], [.034, .25], [.026, .28], [.032, .31], [.036, .34], [.026, .37], [0, .385]].map(([x, y]) => new THREE.Vector2(x, y));
    const pinG = new THREE.LatheGeometry(prof, 18), pinM = Mat('#ffffff', {roughness: .3}), red = Mat('#ff3d5a');
    const pins = Array.from({length: 10}, () => { const g = new THREE.Group(); const m = new THREE.Mesh(pinG, pinM); m.castShadow = true; g.add(m); const r = new THREE.Mesh(new THREE.TorusGeometry(.03, .006, 6, 16), red); r.rotation.x = Math.PI / 2; r.position.y = .27; g.add(r); s.add(g); return g; });
    const bm = new THREE.Mesh(new THREE.SphereGeometry(.11, 24, 16), Mat('#5b3bd6', {roughness: .15, metalness: .2})); bm.castShadow = true; s.add(bm);
    return {s, pins, bm};
  }
  function syncBowl(dt){
    const w = WB || (WB = buildBowl()), s = w.s, b = S.b, t = S.turn, o = act().length > 1 ? nextTurn(t) : -1;
    setCam([-.35, 2.15, -3.3], [0, 0, 8.5], 48);
    const c = chars[t];
    if (c){ c.setProp('bowl'); c.base = S.st === 'aim' ? 'bowlready' : 'idle'; put(c, s, (S.st === 'aim' ? b.x : clamp(players[t].px * .45, -.45, .45)) + .3, 0, -.45, Math.PI, 1.7, dt); }
    if (o >= 0 && chars[o]){ chars[o].setProp(null); chars[o].base = 'idle'; put(chars[o], s, 1.9, 0, -1.2, Math.PI + .6, 1.7, dt); }
    w.bm.visible = S.st === 'roll' || S.st === 'settle'; w.bm.position.set(b.x, .11, -b.z); w.bm.rotation.x = -b.sp;
    S.pins.forEach((p, i) => { const g = w.pins[i]; g.visible = p.st < 2; g.position.set(p.x, 0, -p.z); g.rotation.set(0, 0, 0); if (p.a){ g.rotation.y = p.ax; g.rotateX(-p.a); } });
    return s;
  }

  /* ---- BEISEBOL ---- */
  let WBa = null;
  function buildBase(){
    const s = mkScene('#4cc9f0', '#d8f4ff'); lights(s, [8, 20, 4], 22, [0, 0, -10], 1.6);
    const gr = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), Mat('#5ccf6a')); gr.rotation.x = -Math.PI / 2; gr.position.z = -60; gr.receiveShadow = true; s.add(gr);
    const dirt = new THREE.Mesh(new THREE.PlaneGeometry(27, 27), Mat('#d9a066')); dirt.rotation.x = -Math.PI / 2; dirt.rotation.z = Math.PI / 4; dirt.position.set(0, .004, -13.5); dirt.receiveShadow = true; s.add(dirt);
    const inner = new THREE.Mesh(new THREE.PlaneGeometry(18, 18), Mat('#5ccf6a')); inner.rotation.x = -Math.PI / 2; inner.rotation.z = Math.PI / 4; inner.position.set(0, .006, -13.5); inner.receiveShadow = true; s.add(inner);
    const mound = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.8, .25, 32), Mat('#d9a066')); mound.position.set(0, 0, -18.4); mound.receiveShadow = true; s.add(mound);
    const ps = new THREE.Shape([[-.22, .15], [.22, .15], [.22, -.1], [0, -.3], [-.22, -.1]].map(([x, z]) => new THREE.Vector2(x, z)));
    const plate = new THREE.Mesh(new THREE.ShapeGeometry(ps), Mat('#fff')); plate.rotation.x = -Math.PI / 2; plate.position.y = .01; s.add(plate);
    const chalk = new THREE.LineBasicMaterial({color: '#fff'});
    [[-1.4, -.9, -.4, 1.1], [.4, -.9, 1.4, 1.1]].forEach(([x1, z1, x2, z2]) => s.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x1, .012, -z1), new THREE.Vector3(x2, .012, -z1), new THREE.Vector3(x2, .012, -z2), new THREE.Vector3(x1, .012, -z2)]), chalk)));
    const zone = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[-.5, .45], [.5, .45], [.5, 1.35], [-.5, 1.35]].map(([x, y]) => new THREE.Vector3(x, y, 0))), new THREE.LineDashedMaterial({color: '#fff', dashSize: .08, gapSize: .06, transparent: true, opacity: .7}));
    zone.computeLineDistances(); s.add(zone);
    const fence = new THREE.Mesh(new THREE.CylinderGeometry(82, 82, 3, 64, 1, true, -.85, 1.7), Mat('#1d5c3c', {side: THREE.DoubleSide})); fence.position.set(0, 1.5, 0); fence.rotation.y = Math.PI; s.add(fence);
    const fb = new THREE.Mesh(new THREE.CylinderGeometry(81.8, 81.8, .9, 64, 1, true, -.85, 1.7), new THREE.MeshBasicMaterial({map: (() => { const t = bannerTex('HOME RUN · SPORTEC', '#ffd23f', '#1b1233'); t.repeat.set(-6, 1); return t; })(), side: THREE.DoubleSide})); fb.position.set(0, 2.2, 0); fb.rotation.y = Math.PI; s.add(fb);
    const bm = new THREE.Mesh(new THREE.SphereGeometry(.075, 16, 12), Mat('#ffffff', {roughness: .4})); bm.castShadow = true; s.add(bm);
    const bl = blob(.12); s.add(bl);
    return {s, bm, bl};
  }
  function syncBase(dt){
    const w = WBa || (WBa = buildBase()), s = w.s, b = S.b, t = S.turn, o = act().length > 1 ? nextTurn(t) : -1;
    const pl = players[t], bx = clamp(pl.px * .8, -.8, .8);
    if (b.st === 'hit' && b.dist > 25){ const f = Math.min(1, b.t / b.T); setCam([b.x * .3 * f, 1.8 + 6 * f, -3.4 + b.z * .25 * f], [b.x * .8, Math.max(1, b.y * .6), Math.max(10, b.z)], 50); }
    else setCam([.7, 2.1, -3.9], [0, 1.0, 12], 48);
    const c = chars[t]; if (c){ c.setProp('bat'); c.base = 'bat'; put(c, s, bx - .85, 0, .05, Math.PI / 2, 2, dt); }
    if (o >= 0 && chars[o]){ chars[o].setProp(null); chars[o].base = 'idle'; put(chars[o], s, -4, 0, -2.2, .9, 2, dt); }
    if (npc){ npc.setProp(b.st === 'wait' ? 'ball' : null); npc.base = 'idle'; put(npc, s, 0, .12, 18.4, 0, 2.1, dt); }
    w.bm.visible = b.st !== 'wait'; w.bm.position.set(b.x, b.y, -b.z); w.bl.visible = w.bm.visible; w.bl.position.set(b.x, .02, -b.z);
    return s;
  }

  const SYNC = {pong: syncPong, tennis: syncTennis, hoops: syncHoops, bowl: syncBowl, base: syncBase};
  function render3d(dt){
    if (!ready3d){ gl.setClearColor('#2b1d5c'); gl.clear(); return; }
    visibleChars.forEach(c => { c.obj.visible = false; }); visibleChars.clear();
    let s;
    if (phase === 'lobby' || phase === 'menu' || phase === 'custom' || (!sport && phase !== 'over')) s = syncMenu(dt);
    else s = SYNC[sport](dt);
    // reações de fim de jogo
    if (phase === 'over') [0, 1].forEach(i => { const c = chars[i]; if (!c || !c.obj.visible) return; c.override = overWin === -1 ? 'dance' : (i === overWin ? 'cheer' : 'sad'); c.overT = 1; });
    visibleChars.forEach(c => c.update(dt));
    if (shake > 0){ cam.position.x += rnd(-shake, shake) * .004; cam.position.y += rnd(-shake, shake) * .004; }
    gl.render(s, cam);
  }

  /* ================= INTERFACE 2D ================= */
  const ol = w => { ctx.lineWidth = w; ctx.strokeStyle = INK; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; };
  function text(str, x, y, size, color, rot = 0, align = 'center'){
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.font = size + 'px "Lilita One", system-ui, sans-serif'; ctx.textAlign = align; ctx.textBaseline = 'middle';
    ctx.lineWidth = size * .2; ctx.strokeStyle = INK; ctx.lineJoin = 'round'; ctx.strokeText(str, 0, 0); ctx.fillStyle = color; ctx.fillText(str, 0, 0); ctx.restore();
  }
  const rrect = (x, y, w, h, r) => { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); };
  const KB = {'↻': 'Espaço', '◎': '← →', 'B': 'Shift', 'A': 'Enter', '⌂': 'Esc', '+': 'P', '1': '1', '2': '2', '−': '−'};
  function chip(sym, x, y, r, kb){
    ol(Math.max(3, r * .16));
    if (kb && KB[sym] && KB[sym].length > 1){
      ctx.font = (r * .9) + 'px "Lilita One", system-ui, sans-serif'; const w = Math.max(r * 2, ctx.measureText(KB[sym]).width + r);
      ctx.fillStyle = '#fff'; rrect(x - w / 2, y - r, w, r * 2, r * .5); ctx.fill(); ctx.stroke();
      ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(KB[sym], x, y + 1); return w;
    }
    // mesmas cores e formatos do controle no celular
    const col = {A: '#ff4f8b', B: '#ffd23f', '⌂': '#4cc9f0', '↻': '#ff8a1f', '◎': '#4cc9f0', '1': '#14a37f', '2': '#14a37f', '+': '#5c4aa6', '−': '#5c4aa6'}[sym] || '#5c4aa6';
    ctx.fillStyle = col; ctx.beginPath();
    if (sym === 'A' || sym === '1' || sym === '2') rrect(x - r, y - r, r * 2, r * 2, r * .62); else if (sym === 'B') rrect(x - r * 1.2, y - r * .8, r * 2.4, r * 1.6, r * .5); else ctx.arc(x, y, r, 0, 6.28);
    ctx.fill(); ctx.stroke();
    ctx.font = (r * 1.15) + 'px "Lilita One", system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = sym === 'B' ? INK : '#fff'; ctx.fillText(sym, x, y + r * .06); return sym === 'B' ? r * 2.4 : r * 2;
  }
  const kbMode = () => !players.some(p => p.conn);
  function legend(items){
    const kb = kbMode(), r = Math.min(17, W * .014), y = H - r - 14;
    const cwOf = s => { if (kb && KB[s] && KB[s].length > 1){ ctx.font = (r * .9) + 'px "Lilita One", system-ui, sans-serif'; return Math.max(r * 2, ctx.measureText(KB[s]).width + r); } return r * 2; };
    const ws = items.map(([s, l]) => { const cw = cwOf(s); ctx.font = (r * 1.15) + 'px "Lilita One", system-ui, sans-serif'; return cw + 8 + ctx.measureText(l).width + r * 1.6; });
    const tot = ws.reduce((a, b) => a + b, 0); let x = W / 2 - tot / 2;
    ctx.fillStyle = 'rgba(27,18,51,.6)'; rrect(x - 14, y - r - 8, tot + 28 - r * 1.6, r * 2 + 16, r + 8); ctx.fill();
    items.forEach(([s, l], k) => { const cw = cwOf(s); chip(s, x + cw / 2, y, r, kb); text(l, x + cw + 8, y + 1, r * 1.15, '#fff', 0, 'left'); x += ws[k]; });
  }
  function uiBtn(label, sym, x, y, w, h, col, fn){
    const idx = hotsN.length; hotsN.push({x: x - w / 2, y: y - h / 2, w, h, fn});
    const hov = idx === focus;
    ctx.save(); ctx.translate(x, y); const sc = hov ? 1.06 : 1; ctx.scale(sc, sc);
    ol(5); ctx.fillStyle = 'rgba(27,18,51,.45)'; rrect(-w / 2, -h / 2 + 6, w, h, Math.min(18, h * .35)); ctx.fill();
    ctx.fillStyle = col; rrect(-w / 2, -h / 2, w, h, Math.min(18, h * .35)); ctx.fill(); ctx.stroke();
    if (hov){ ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; rrect(-w / 2 - 7, -h / 2 - 7, w + 14, h + 14, 22); ctx.stroke(); }
    if (sym) chip(sym, -w / 2 + h * .5, 0, h * .26, kbMode());
    text(label, sym ? h * .25 : 0, 2, Math.min(h * .42, w / Math.max(4, label.length) * 1.6), '#fff');
    ctx.restore();
  }
  function drawCursors(){
    if (!uiMode() || calOn) return;
    players.forEach((pl, i) => { if (!cursorOn(pl)) return;
      ctx.save(); ctx.translate(pl.cx, pl.cy); ctx.rotate(-.25);
      ol(4); ctx.fillStyle = PCOL[i];
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 38); ctx.lineTo(10, 29); ctx.lineTo(18, 45); ctx.lineTo(26, 41); ctx.lineTo(18, 25); ctx.lineTo(30, 24); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.rotate(.25); text(String(i + 1), 34, 46, 20, '#fff'); ctx.restore(); });
  }
  function drawRemoteIcon(x, y, s, rot){ // ícone do controle Sportec
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ol(5);
    const w = s * .46, h = s * 1.4;
    ctx.save(); rrect(-w / 2, -h / 2, w, h, w * .45); ctx.clip();
    const g = ctx.createLinearGradient(0, -h / 2, 0, h / 2); g.addColorStop(0, '#3c2b8a'); g.addColorStop(1, '#1f1650'); ctx.fillStyle = g; ctx.fillRect(-w, -h, w * 2, h * 2);
    ctx.rotate(-.25); ctx.fillStyle = '#ffb02e'; ctx.fillRect(-w, s * .05, w * 2, s * .09); ctx.restore();
    rrect(-w / 2, -h / 2, w, h, w * .45); ctx.stroke();
    ol(3); ctx.fillStyle = '#4cc9f0'; ctx.beginPath(); ctx.arc(0, -s * .42, s * .12, 0, 6.28); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.arc(0, -s * .42, s * .035, 0, 6.28); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ff4f8b'; rrect(-s * .1, -s * .22, s * .2, s * .18, s * .06); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = (s * .12) + 'px "Lilita One"'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('A', 0, -s * .125);
    ctx.fillStyle = '#14a37f'; [-1, 1].forEach(k => { rrect(k * s * .09 - s * .05, s * .3, s * .1, s * .1, s * .03); ctx.fill(); ctx.stroke(); });
    ctx.restore();
  }
  function drawParticles(){
    particles.forEach(p => { ctx.globalAlpha = 1 - p.t / p.life; ctx.fillStyle = p.c; ol(2); ctx.beginPath();
      for (let i = 0; i < 10; i++){ const r = i % 2 ? p.r * .6 : p.r * 1.5, a = p.rot + i * Math.PI / 5; ctx.lineTo(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r); }
      ctx.closePath(); ctx.fill(); ctx.stroke(); });
    ctx.globalAlpha = 1;
    pops.forEach(p => { ctx.globalAlpha = 1 - p.t; text(p.txt, p.x, p.y, 30, p.c, -.04); }); ctx.globalAlpha = 1;
  }
  function drawMsg(y = H * .3){
    if (!msg) return; const k = Math.min(1, msg.t * 7), sc = .6 + .5 * Math.sin(k * 1.57);
    ctx.save(); ctx.globalAlpha = msg.t > 1.4 ? 1 - (msg.t - 1.4) / .3 : 1;
    text(msg.txt, W / 2, y, 72 * sc, '#ffd23f', -.05); if (msg.sub) text(msg.sub, W / 2, y + 56, 34, '#fff'); ctx.restore();
  }
  function dim(a = .66){ ctx.fillStyle = `rgba(27,18,51,${a})`; ctx.fillRect(0, 0, W, H); }
  const roomTag = () => text('Sala ' + code.toUpperCase(), 14, H - 28, 18, '#e9e4ff', 0, 'left');
  function drawOver(){
    dim(.35); text(S.over || 'Fim de jogo!', W / 2, H * .2, Math.min(90, W * .08), '#ffd23f', -.03);
    if (timer > .8){
      const bw = Math.min(330, W * .3);
      uiBtn('Revanche', 'A', W / 2 - bw * .58, H * .82, bw, 76, '#2bb673', () => requestGame(sport));
      uiBtn('Menu', '⌂', W / 2 + bw * .58, H * .82, bw, 76, '#ff4f8b', toMenu);
    }
  }
  function drawPause(){
    dim(.7); text('Pausa', W / 2, H * .22, Math.min(96, W * .08), '#ffd23f', -.03);
    uiBtn('Continuar', 'A', W / 2, H * .42, 360, 76, '#2bb673', () => { paused = false; });
    uiBtn('Calibrar', '2', W / 2, H * .56, 360, 76, '#2d6bff', i => queueCal(players[i].conn ? i : players.findIndex(p => p.conn), 'manual'));
    uiBtn('Menu', '⌂', W / 2, H * .70, 360, 76, '#ff4f8b', toMenu);
  }
  function hudS(scores, extra, turn){
    const A = act(), w = Math.min(230, W * .22);
    A.forEach((slot, k) => {
      const x = W / 2 + (k - (A.length - 1) / 2) * (w + 20), on = slot === turn;
      ol(5); ctx.fillStyle = PCOL[slot]; ctx.beginPath(); ctx.arc(x, 60, on ? 50 : 42, 0, 6.28); ctx.fill(); ctx.stroke();
      text(scores[slot], x, 60, 50, '#fff'); text('J' + (slot + 1) + '  ' + (extra[slot] || ''), x, 124, 20, '#fff');
    });
    roomTag(); gameLegend();
  }
  function drawPongHUD(){
    const bw = Math.min(150, W * .12);
    [[W / 2 - bw * .75, 0], [W / 2 + bw * .75, 1]].forEach(([x, i]) => {
      ol(5); ctx.fillStyle = PCOL[i]; ctx.beginPath(); ctx.arc(x, 62, 46, 0, 6.28); ctx.fill(); ctx.stroke();
      text(score[i], x, 62, 56, '#fff'); text(nm(i), x, 118, 22, '#fff');
      if (server === i){ ctx.fillStyle = '#fff'; ol(3); ctx.beginPath(); ctx.arc(x + (i ? 52 : -52), 24, 9, 0, 6.28); ctx.fill(); ctx.stroke(); }
    });
    text('x', W / 2, 60, 34, '#fff'); roomTag();
    if (phase === 'serve' && !players[server].ai.on){ const y = H * .13 + 74; chip('↻', W / 2 - 70, y, 20, kbMode()); text('Saque ' + nm(server), W / 2 + 22, y, 28, '#fff'); }
    drawMsg(H * .36); gameLegend();
  }
  function drawTennisHUD(){
    const x = 16, y = 14, w = Math.min(330, W * .36), rh = 42;
    ol(5); ctx.fillStyle = 'rgba(27,18,51,.88)'; rrect(x, y, w, rh * 2 + 16, 16); ctx.fill(); ctx.stroke();
    [0, 1].forEach(i => {
      const yy = y + 8 + rh * i + rh / 2;
      ctx.fillStyle = PCOL[i]; ol(3); ctx.beginPath(); ctx.arc(x + 24, yy, 11, 0, 6.28); ctx.fill(); ctx.stroke();
      text(nm(i), x + 44, yy + 1, 24, '#fff', 0, 'left');
      if (S.srv === i){ ctx.fillStyle = '#d7f542'; ol(2); ctx.beginPath(); ctx.arc(x + w * .5, yy, 7, 0, 6.28); ctx.fill(); ctx.stroke(); }
      ctx.fillStyle = '#ffd23f'; rrect(x + w - 118, yy - 15, 44, 30, 8); ctx.fill(); text(S.gm[i], x + w - 96, yy + 1, 22, '#fff');
      ctx.fillStyle = '#fff'; rrect(x + w - 64, yy - 15, 52, 30, 8); ctx.fill(); ctx.fillStyle = INK; ctx.font = '22px "Lilita One"'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(tPts(i), x + w - 38, yy + 1);
    });
    if (S.st === 'serve' && !players[S.srv].ai.on){ chip('↻', W / 2 - 60, H * .85, 20, kbMode()); text('Sacar', W / 2 + 10, H * .85, 30, '#fff'); }
    if (S.st === 'toss' && !players[S.srv].ai.on){ const k = 1 - Math.abs(S.tossT - .53) / .45; if (k > .4) text('Agora!', W / 2, H * .85, 34 + k * 10, '#7dff9b'); }
    drawMsg(); gameLegend(); roomTag();
  }
  function drawHoopsHUD(){
    const mx = W - 60, my = H * .3, mh = H * .4;
    ol(4); ctx.fillStyle = 'rgba(27,18,51,.6)'; rrect(mx - 16, my, 32, mh, 12); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(43,182,115,.55)'; ctx.fillRect(mx - 12, my + mh * (1 - .77), 24, mh * .54);
    ctx.fillStyle = '#2bb673'; ctx.fillRect(mx - 12, my + mh * (1 - .6), 24, mh * .2);
    if (S.lastPw >= 0){ const yy = my + mh * (1 - S.lastPw); ctx.fillStyle = '#ffd23f'; ol(3); ctx.beginPath(); ctx.moveTo(mx - 26, yy); ctx.lineTo(mx - 10, yy - 9); ctx.lineTo(mx - 10, yy + 9); ctx.closePath(); ctx.fill(); ctx.stroke(); }
    text('Força', mx, my + mh + 22, 18, '#fff');
    hudS(S.sc, S.sh.map(n => (10 - n) + ' arremessos'), S.turn); drawMsg();
  }
  const HUD = {
    pong: drawPongHUD, tennis: drawTennisHUD, hoops: drawHoopsHUD,
    bowl: () => { hudS(S.pl.map(p => p.sc), S.pl.map(p => 'rodada ' + Math.min(5, p.fr + 1) + '/5 · lance ' + (p.th + 1)), S.turn); if (S.st === 'aim' && players[S.turn].btn.B){ chip('B', W / 2, H * .55, 22); } drawMsg(); },
    base: () => { hudS(S.sc, S.pit.map(n => (10 - n) + ' lançamentos'), S.turn); drawMsg(); },
  };

  function drawMenu(){
    text('SPORTEC', W / 2, H * .09, Math.min(92, W * .075), '#ffd23f', -.02);
    const n = KEYS.length, cw = Math.min(W * .15, 200), gap = cw * .12, x0 = W / 2 - (n * cw + (n - 1) * gap) / 2, h = cw * 1.18, y0 = H * .18;
    for (let i = 0; i < n; i++){
      const idx = hotsN.length, x = x0 + i * (cw + gap), sel = idx === focus, y = y0 - (sel ? 16 : 0), sc = sel ? 1.06 : 1;
      hotsN.push({x, y: y0 - 16, w: cw, h: h + 16, fn: () => requestGame(KEYS[i])});
      ctx.save(); ctx.translate(x + cw / 2, y + h / 2); ctx.scale(sc, sc); ctx.translate(-cw / 2, -h / 2);
      ol(6); ctx.fillStyle = 'rgba(27,18,51,.35)'; rrect(0, 8, cw, h, 22); ctx.fill();
      ctx.fillStyle = COLS[i]; rrect(0, 0, cw, h, 22); ctx.fill(); ctx.stroke();
      if (sel){ ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 6; rrect(-6, -6, cw + 12, h + 12, 26); ctx.stroke(); }
      ctx.font = (cw * .4) + 'px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#000'; ctx.fillText(ICONS[i], cw / 2, h * .4);
      text(NAMES[i], cw / 2, h * .82, cw * .15, '#fff'); ctx.restore();
    }
    const bw = Math.min(260, W * .2);
    uiBtn('Personalizar J1', null, W * .14, H * .9, bw, 56, PCOL[0], () => enterCustom(0));
    if (players[1].conn) uiBtn('Personalizar J2', null, W * .86, H * .9, bw, 56, '#e0a800', () => enterCustom(1));
    players.forEach((pl, i) => {
      if (!pl.conn) return; const x = i ? W * .86 : W * .14, y = H * .82;
      text('J' + (i + 1) + (pl.gyro ? (pl.cal.ok ? ' · ◎ calibrado' : ' · controle') : ' · sem giroscópio'), x, y, 18, '#fff');
    });
    if (!ready3d) text(loadErr ? 'Não consegui carregar o personagem 3D' : 'Carregando personagens…', W / 2, H * .6, 28, '#fff');
    roomTag();
    legend([['◎', 'Apontar'], ['A', 'Jogar'], ['2', 'Calibrar'], ['−', 'Canhoto']]);
  }

  function drawCustom(){
    const l = looks[custP], px = W > H ? W * .48 : 16, pw = W > H ? W * .5 : W - 32, top = 22;
    text('Personalizar J' + (custP + 1), px + pw / 2, top + 24, Math.min(46, W * .035), '#ffd23f', -.02);
    // abas
    const cols = 6, tg = 8, tw = (pw - (cols - 1) * tg) / cols, th = Math.min(46, H * .055);
    TABS.forEach(([lab], k) => {
      const x = px + (k % cols) * (tw + tg) + tw / 2, y = top + 70 + Math.floor(k / cols) * (th + tg) + th / 2;
      uiBtn(lab, null, x, y, tw, th, k === custTab ? '#ff4f8b' : '#5b3da8', () => { custTab = k; });
    });
    const cy = top + 70 + 2 * (th + tg) + 14, ch = H - cy - 110, key = TABS[custTab][1];
    ctx.fillStyle = 'rgba(27,18,51,.72)'; rrect(px - 8, cy - 8, pw + 16, ch + 16, 18); ctx.fill();
    paintRect = null;
    if (key === 'draw') drawPaintEditor(px, cy, pw, ch, l);
    else {
      let items = [], kind = 'text';
      if (key === 'face'){ items = FACES.map((f, i) => ({v: i, label: f.name, img: faceThumbs[i]})); if (l.customData || custInit[custP]) items.push({v: 'custom', label: 'Meu desenho', img: custCv[custP]}); kind = 'face'; }
      else if (key === 'hair') items = HAIRS.map((n, i) => ({v: i, label: n}));
      else if (key === 'acc') items = ACCS.map((n, i) => ({v: i, label: n}));
      else if (key === 'topPat') items = TOP_PATS.map((n, i) => ({v: i, label: n}));
      else if (key === 'bottom') items = BOTTOMS.map((n, i) => ({v: i, label: n}));
      else if (key === 'hairColor'){ items = HAIR_COLORS.map((c, i) => ({v: i, col: c})); kind = 'col'; }
      else if (key === 'skin'){ items = SKINS.map((c, i) => ({v: i, col: c})); kind = 'col'; }
      else { items = COLORS.map((c, i) => ({v: i, col: c})); kind = 'col'; }
      const nc = kind === 'col' ? 8 : kind === 'face' ? 7 : 4, g = 10;
      const tsW = (pw - (nc - 1) * g) / nc, rows = Math.ceil(items.length / nc), tsH = kind === 'text' ? Math.min(64, (ch - (rows - 1) * g) / rows) : Math.min(tsW, (ch - (rows - 1) * g) / rows);
      items.forEach((it, k) => {
        const x = px + (k % nc) * (tsW + g), y = cy + Math.floor(k / nc) * (tsH + g), idx = hotsN.length, sel = l[key] === it.v, hov = idx === focus;
        hotsN.push({x, y, w: tsW, h: tsH, fn: () => setLookProp(key, it.v)});
        ol(4); ctx.fillStyle = sel ? '#ffd23f' : 'rgba(255,255,255,.14)'; rrect(x, y, tsW, tsH, 14); ctx.fill(); if (sel || hov){ ctx.strokeStyle = hov ? '#fff' : INK; ctx.lineWidth = hov ? 4 : 3; ctx.stroke(); }
        if (kind === 'col'){ ctx.fillStyle = it.col; ol(3); ctx.beginPath(); ctx.arc(x + tsW / 2, y + tsH / 2, Math.min(tsW, tsH) * .34, 0, 6.28); ctx.fill(); ctx.stroke(); }
        else if (kind === 'face'){ const r = Math.min(tsW, tsH) * .4; ctx.fillStyle = SKINS[l.skin]; ol(3); ctx.beginPath(); ctx.arc(x + tsW / 2, y + tsH / 2, r, 0, 6.28); ctx.fill(); ctx.stroke(); ctx.drawImage(it.img, x + tsW / 2 - r, y + tsH / 2 - r, r * 2, r * 2); }
        else text(it.label, x + tsW / 2, y + tsH / 2 + 1, Math.min(22, tsW / Math.max(6, it.label.length) * 1.7), sel ? INK : '#fff');
      });
    }
    uiBtn('Aleatório', null, px + pw * .25, H - 56, pw * .4, 60, '#8d5cf6', () => { const r = randomLook(); r.face = Math.random() < .5 ? r.face : l.face; Object.assign(looks[custP], r, {customData: l.customData, customImg: l.customImg}); if (chars[custP]) chars[custP].setLook(looks[custP]); });
    uiBtn('Pronto', 'A', px + pw * .75, H - 56, pw * .4, 60, '#2bb673', leaveCustom);
  }
  function drawPaintEditor(px, cy, pw, ch, l){
    const sz = Math.min(pw * .62, ch), x = px, y = cy;
    paintRect = {x, y, w: sz, h: sz};
    hotsN.push({x, y, w: sz, h: sz, fn: () => {}, nofocus: true});
    ctx.fillStyle = SKINS[l.skin]; rrect(x, y, sz, sz, 20); ctx.fill();
    ctx.save(); rrect(x, y, sz, sz, 20); ctx.clip();
    ctx.globalAlpha = .25; ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.setLineDash([8, 8]);
    ctx.beginPath(); ctx.ellipse(x + sz / 2, y + sz * .5, sz * .47, sz * .5, 0, 0, 6.28); ctx.stroke();
    [195, 372].forEach(v => { ctx.beginPath(); ctx.moveTo(x, y + v / 512 * sz); ctx.lineTo(x + sz, y + v / 512 * sz); ctx.stroke(); });
    ctx.setLineDash([]); ctx.globalAlpha = 1;
    ctx.drawImage(custCv[custP], x, y, sz, sz); ctx.restore();
    ol(4); rrect(x, y, sz, sz, 20); ctx.stroke();
    const tx = x + sz + 16, tw = pw - sz - 16, g = 8, cs = (tw - 3 * g) / 4;
    BRUSH_COLS.forEach((c, k) => {
      const bx = tx + (k % 4) * (cs + g), by = y + Math.floor(k / 4) * (cs + g), idx = hotsN.length, sel = !brush.erase && brush.col === c;
      hotsN.push({x: bx, y: by, w: cs, h: cs, fn: () => { brush.col = c; brush.erase = false; }});
      ol(sel ? 5 : 3); ctx.fillStyle = c; ctx.beginPath(); ctx.arc(bx + cs / 2, by + cs / 2, cs * .4, 0, 6.28); ctx.fill(); ctx.stroke();
      if (sel || idx === focus){ ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(bx + cs / 2, by + cs / 2, cs * .48, 0, 6.28); ctx.stroke(); }
    });
    let yy = y + 3 * (cs + g) + 6; const bh = Math.min(48, (ch - (yy - y)) / 5 - 8);
    [[6, 'Fino'], [16, 'Médio'], [30, 'Grosso']].forEach(([s, lab], k) => {
      const bw = (tw - 2 * g) / 3; uiBtn(lab, null, tx + k * (bw + g) + bw / 2, yy + bh / 2, bw, bh, brush.size === s ? '#ff4f8b' : '#5b3da8', () => { brush.size = s; });
    });
    yy += bh + 10; uiBtn('Borracha', null, tx + tw / 2, yy + bh / 2, tw, bh, brush.erase ? '#ff4f8b' : '#5b3da8', () => { brush.erase = !brush.erase; });
    yy += bh + 10; uiBtn('Limpar', null, tx + tw / 2, yy + bh / 2, tw, bh, '#e0475b', () => { custCv[custP].getContext('2d').clearRect(0, 0, 512, 512); custInit[custP] = true; l.face = 'custom'; l.customImg = custCv[custP]; if (chars[custP]) chars[custP].redrawFace(); });
    yy += bh + 10; uiBtn('Copiar rosto', null, tx + tw / 2, yy + bh / 2, tw, bh, '#2d6bff', () => { const f = typeof l.face === 'number' ? l.face : 0; drawFace(custCv[custP].getContext('2d'), {face: f}); custInit[custP] = true; l.face = 'custom'; l.customImg = custCv[custP]; if (chars[custP]) chars[custP].redrawFace(); });
  }

  function drawCal(){
    dim(.9);
    const pl = players[calP];
    text('Calibração', W / 2 - 40, H * .1, Math.min(70, W * .06), '#ffd23f', -.02);
    ol(4); ctx.fillStyle = PCOL[calP]; ctx.beginPath(); ctx.arc(W / 2 + Math.min(210, W * .17), H * .1, 28, 0, 6.28); ctx.fill(); ctx.stroke();
    text('J' + (calP + 1), W / 2 + Math.min(210, W * .17), H * .1 + 1, 24, '#fff');
    const steps = pl.gyro ? ['still', 'tl', 'br', 'swing'] : ['swing'], cur = steps.indexOf(calStep === 'done' ? 'swing' : calStep);
    steps.forEach((s, k) => { const x = W / 2 + (k - (steps.length - 1) / 2) * 40; ol(3); ctx.fillStyle = k < cur || calStep === 'done' ? '#2bb673' : k === cur ? '#ffd23f' : 'rgba(255,255,255,.2)'; ctx.beginPath(); ctx.arc(x, H * .18, 9, 0, 6.28); ctx.fill(); ctx.stroke(); });
    const sub = calMode === 'game' ? 'Antes do jogo: ' + NAMES[KEYS.indexOf(pendingGame)] : calMode === 'entry' ? 'Obrigatória para jogar' : '';
    if (sub) text(sub, W / 2, H * .235, 22, '#e9e4ff');
    const pulse = 1 + Math.sin(tNow * 6) * .08;
    if (calStep === 'still'){
      drawRemoteIcon(W / 2, H * .47, Math.min(220, H * .3), Math.sin(tNow * 2) * .02);
      ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(W / 2, H * .47, Math.min(170, H * .22), -1.57, -1.57 + (calT % 1.5) / 1.5 * 6.28); ctx.stroke();
      text('Segure parado', W / 2, H * .76, 46, '#fff'); text('ou apoie na mesa', W / 2, H * .83, 26, '#e9e4ff');
    } else if (calStep === 'tl' || calStep === 'br'){
      const tx = calStep === 'tl' ? W * .15 : W * .85, ty = calStep === 'tl' ? H * .2 : H * .8;
      [[46, '#ff4f8b'], [32, '#fff'], [18, '#ff4f8b'], [6, '#fff']].forEach(([r, c]) => { ol(4); ctx.fillStyle = c; ctx.beginPath(); ctx.arc(tx, ty, r * pulse, 0, 6.28); ctx.fill(); ctx.stroke(); });
      const ang = Math.atan2(ty - H * .5, tx - W / 2) + 1.57;
      drawRemoteIcon(W / 2, H * .5, Math.min(150, H * .2), ang * .35);
      text('Aponte para o alvo', W / 2, H * .5 + Math.min(130, H * .17), 40, '#fff');
      chip('A', W / 2 - 34, H * .5 + Math.min(185, H * .24), 22); text('OK', W / 2 + 14, H * .5 + Math.min(185, H * .24), 32, '#fff');
    } else if (calStep === 'swing'){
      ctx.save(); ctx.translate(W / 2, H * .47); ctx.rotate(Math.sin(tNow * 5) * .6); drawRemoteIcon(0, -40, Math.min(150, H * .2), 0); ctx.restore();
      ctx.strokeStyle = '#ff4f8b'; ctx.lineWidth = 10; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(W / 2, H * .47 + 40, Math.min(170, H * .22), -2.5, -.64); ctx.stroke();
      text('Balance forte', W / 2, H * .74, 46, '#fff');
      for (let k = 0; k < 3; k++){ ol(4); ctx.fillStyle = k < calSw.length ? '#2bb673' : 'rgba(255,255,255,.2)'; ctx.beginPath(); ctx.arc(W / 2 + (k - 1) * 56, H * .84, 20, 0, 6.28); ctx.fill(); ctx.stroke(); }
      if (!pl.gyro && calT > 6){ chip('A', W / 2 - 60, H * .92, 18); text('continuar', W / 2 + 10, H * .92, 24, '#fff'); }
    } else if (calStep === 'done'){
      text('✔ Pronto!', W / 2, H * .47, 90 * pulse, '#7dff9b', -.03);
    }
    if (calMsg) text(calMsg, W / 2, H * .3, 34, '#ff4f8b');
    { const src = {o: 'orientação', g: 'giroscópio', a: 'acelerômetro'}[pl.raw.s] || '?'; text('sensor: ' + src + ' · ' + pl.raw.y.toFixed(1) + '° / ' + pl.raw.p.toFixed(1) + '°', 14, H - 24, 16, '#a99bd9', 0, 'left'); }
    if (calMode !== 'entry'){ chip('⌂', W - 150, H - 40, 18); text(calMode === 'game' ? 'Cancelar' : 'Sair', W - 125, H - 40, 24, '#fff', 0, 'left'); }
  }
  function drawToast(){
    if (!toastO) return; const a = Math.min(1, toastO.k * 6, (2.6 - toastO.k) * 4);
    ctx.save(); ctx.globalAlpha = a; ctx.font = '22px "Lilita One", system-ui'; const w = ctx.measureText(toastO.t).width + 40;
    ol(4); ctx.fillStyle = '#fff'; rrect(W / 2 - w / 2, H - 120, w, 44, 22); ctx.fill(); ctx.stroke();
    ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(toastO.t, W / 2, H - 97); ctx.restore();
  }
  function render2d(){
    const key = calOn ? 'cal' + calStep : paused ? 'pause' : phase === 'over' ? 'over' : phase === 'custom' ? 'custom' + custTab : phase;
    if (key !== scrKey){ scrKey = key; focus = 0; }
    hotsN = [];
    ctx.clearRect(0, 0, W, H);
    if (phase === 'menu') drawMenu();
    else if (phase === 'custom') drawCustom();
    else if (sport && phase !== 'lobby') HUD[sport]();
    drawParticles();
    if (phase === 'over') drawOver();
    if (paused && !calOn) drawPause();
    if (calOn) drawCal();
    drawToast(); drawCursors();
    hots = hotsN; if (focus >= hots.length) focus = Math.max(0, hots.length - 1);
    if (hots[focus] && hots[focus].nofocus) navFocus('R');
  }

  if (new URLSearchParams(location.search).has('dev')) window.SPORTEC = {players, launch, requestGame, swing, onBtn, startGame, enterCustom, chars, looks, get S(){ return S; }, get phase(){ return phase; }, get calOn(){ return calOn; }, get calStep(){ return calStep; }, onData, get ready(){ return ready3d; }, get msg(){ return msg; }, aimOf, ball, setTab: k => { custTab = k; }};

  let last = now();
  (function loop(t){ const dt = Math.min(.04, Math.max(0, (t - last) / 1000)); last = t; update(dt); render3d(dt); render2d(); requestAnimationFrame(loop); })(last);
}
