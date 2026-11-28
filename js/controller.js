/* =====================================================
   CONTROLE (celular) — design próprio do Sportec, só letras.
   Envia orientação integrada do giroscópio (yaw/pitch),
   golpes (pico de rotação) e botões. O computador faz a
   calibração e o mapeamento para a tela.
===================================================== */
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const vib = p => { try{ navigator.vibrate && navigator.vibrate(p); }catch(e){} };
const now = () => performance.now();

export function controller(code, PREFIX){
  $('ctrl').hidden = false;
  $('sCode').textContent = code.toUpperCase();
  let conn = null, started = false, sentRdy = false, reloadMode = false, gyro = false, seq = 0, bseq = 0;
  let up = [0, 0, 1], pAx = [1, 0, 0], bias = [0, 0, 0], yaw = 0, pitch = 0, tilt = 0, lastT = 0, mseq = 0;
  let sw = null, swLast = 0, swHold = 0, still = null;
  // orientação fundida pelo sistema (padronizada entre navegadores, sem deriva)
  let ori = false, oYaw = 0, lastYa = null, oPitch = 0, lastV = null, lastOT = 0, oSpeed = 0, oSpeedT = 0, rrScale = 1;
  const ratios = [];
  const held = {};
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const D = Math.PI / 180;
  const send = o => { if (conn && conn.open) try{ conn.send(o); }catch(e){} };
  const sendX = o => { send(o); setTimeout(() => send(o), 25); setTimeout(() => send(o), 60); };
  const showStart = (m, reload) => { $('start').hidden = false; $('sMsg').textContent = m || ''; reloadMode = !!reload; $('startBtn').textContent = reload ? '↻' : '▶'; };

  if (typeof Peer === 'undefined'){ showStart('Sem conexão', true); return; }
  const peer = new Peer();
  peer.on('open', () => {
    conn = peer.connect(PREFIX + code, {serialization: 'json'});
    conn.on('open', () => { $('dotS').classList.add('ok'); if (started) ready(); });
    conn.on('data', onHost);
    conn.on('close', () => { $('dotS').classList.remove('ok'); showStart('Desconectado', true); });
  });
  peer.on('error', () => showStart('Sala não encontrada', true));

  const hasPointer = () => ori || gyro;
  function ready(){ if (sentRdy || !conn || !conn.open) return; sentRdy = true; sendX({t: 'rdy', g: hasPointer() ? 1 : 0}); }
  function onHost(d){
    if (d.t === 'hello'){ const sb = $('slotB'); sb.textContent = 'J' + (d.slot + 1); sb.className = 'p' + d.slot; }
    else if (d.t === 'hit') vib(25);
    else if (d.t === 'pt') vib(d.w ? [40, 50, 40] : 90);
    else if (d.t === 'rum') vib(d.ms || 20);
    else if (d.t === 'full') showStart('Sala cheia', true);
    else if (d.t === 'lay') document.querySelectorAll('#pad [data-b]').forEach(el => el.classList.toggle('off', !d.on.includes(el.dataset.b)));
    else if (d.t === 'still'){
      if (!hasPointer()){ sendX({t: 'calok', ok: 0}); return; }
      still = {buf: [], t0: now()}; $('badge').classList.add('blink');
    }
  }

  // n = número de sequência: o computador descarta pacotes que chegam fora de ordem
  setInterval(() => send({t: 'm', n: ++mseq, y: +yaw.toFixed(2), p: +pitch.toFixed(2), l: +tilt.toFixed(3),
    k: now() - swHold < 220 ? 1 : 0, g: hasPointer() ? 1 : 0, s: ori ? 'o' : gyro ? 'g' : 'a', h: Object.keys(held).filter(k => held[k]).join('')}), 20);

  /* ---- orientação → direção apontada pelo topo do celular ----
     R = Rz(alpha)·Rx(beta)·Ry(gamma); topo do aparelho (0,1,0) no mundo = (-sa·cb, ca·cb, sb).
     Não depende do giro (gamma) nem da forma como o navegador representa os ângulos. */
  function onOrient(e){
    if (e.alpha == null || e.beta == null) return;
    ori = true;
    const t = now(), a = e.alpha * D, b = e.beta * D, v = [-Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b), Math.sin(b)];
    if (Math.hypot(v[0], v[1]) > .2){
      const ya = Math.atan2(-v[0], v[1]) / D;
      if (lastYa !== null){ let d = ya - lastYa; if (d > 180) d -= 360; if (d < -180) d += 360; oYaw -= d; }
      lastYa = ya;
    }
    oPitch = Math.asin(clamp(v[2], -1, 1)) / D;
    if (lastV && t > lastOT){ const ang = Math.acos(clamp(dot(v, lastV), -1, 1)) / D; oSpeed = ang / ((t - lastOT) / 1000); oSpeedT = t; }
    lastV = v; lastOT = t;
    yaw = oYaw; pitch = oPitch;
  }

  /* ---- detecção de golpe: dispara no pico (menor latência) ---- */
  function detect(m, yr, pr, t, dt){
    if (!sw){ if (m > 200 && t - swLast > 280) sw = {pk: m, t0: t, h: 0, v: 0, y0: yaw, p0: pitch, fired: false}; else return; }
    swHold = t; sw.h += yr * dt; sw.v += pr * dt; if (m > sw.pk) sw.pk = m;
    if (!sw.fired && ((m < sw.pk * .72 && t - sw.t0 > 30) || t - sw.t0 > 170)){
      sw.fired = true;
      const h = ori ? yaw - sw.y0 : sw.h, v = ori ? pitch - sw.p0 : sw.v; // direção pela variação real de orientação
      sendX({t: 's', id: ++seq, p: Math.round(sw.pk), h: +h.toFixed(1), v: +v.toFixed(1)}); vib(12);
    }
    if (m < 80 || t - sw.t0 > 650){ sw = null; swLast = t; }
  }
  /* ---- passo "segure parado" da calibração ---- */
  function stillStep(raw, t){
    still.buf.push({t, w: raw}); while (still.buf.length && still.buf[0].t < t - 1000) still.buf.shift();
    const n = still.buf.length; if (t - still.t0 < 1100 || n < 15) return;
    const mean = [0, 0, 0], sd = [0, 0, 0];
    still.buf.forEach(s => { for (let k = 0; k < 3; k++) mean[k] += s.w[k] / n; });
    still.buf.forEach(s => { for (let k = 0; k < 3; k++) sd[k] += (s.w[k] - mean[k]) ** 2 / n; });
    const msd = Math.sqrt(Math.max(...sd)), ok = msd < 3.5 && Math.hypot(...mean) < 12, late = t - still.t0 > 9000;
    if (ok || (late && msd < 12) || t - still.t0 > 12000){
      if (ok || (late && msd < 12)) bias = mean;
      still = null; $('badge').classList.remove('blink'); sendX({t: 'calok', ok: ok ? 1 : 0}); vib([30, 40, 30]);
    }
  }
  function onMotion(e){
    const t = now(), dt = lastT ? Math.min(.05, (t - lastT) / 1000) : .016; lastT = t;
    const a = e.accelerationIncludingGravity, r = e.rotationRate;
    let gv = null, gm = 9.81;
    if (a && a.x != null){ gm = Math.hypot(a.x, a.y, a.z) || 9.81; gv = [a.x / gm, a.y / gm, a.z / gm]; tilt += (clamp(a.x / 6, -1, 1) - tilt) * .4; }
    if (r && r.alpha != null){
      gyro = true;
      const rm = Math.hypot(r.alpha || 0, r.beta || 0, r.gamma || 0);
      // detecta se o navegador entrega rad/s em vez de graus/s, comparando com a orientação
      if (ori && t - oSpeedT < 60 && oSpeed > 60 && rm > .3){ ratios.push(oSpeed / rm); if (ratios.length > 25) ratios.shift();
        if (ratios.length >= 8){ const s = [...ratios].sort((x, y) => x - y)[ratios.length >> 1]; rrScale = s > 15 ? 180 / Math.PI : 1; } }
      const raw = [(r.beta || 0) * rrScale, (r.gamma || 0) * rrScale, (r.alpha || 0) * rrScale];
      if (still) stillStep(raw, t);
      const w = [raw[0] - bias[0], raw[1] - bias[1], raw[2] - bias[2]], wm = Math.hypot(w[0], w[1], w[2]);
      let yr = 0, pr = 0;
      if (!ori){ // reserva: integra o giroscópio quando não há orientação
        if (gv && wm < 90 && Math.abs(gm - 9.81) < 2.5) up = norm([up[0] + (gv[0] - up[0]) * .06, up[1] + (gv[1] - up[1]) * .06, up[2] + (gv[2] - up[2]) * .06]);
        const fy = [-up[1] * up[0], 1 - up[1] * up[1], -up[1] * up[2]], fl = Math.hypot(fy[0], fy[1], fy[2]);
        if (fl > .25) pAx = cross([fy[0] / fl, fy[1] / fl, fy[2] / fl], up);
        yr = -dot(w, up); pr = dot(w, pAx); const dz = v => Math.abs(v) < .5 ? 0 : v;
        yaw += dz(yr) * dt; pitch += dz(pr) * dt;
      }
      detect(Math.max(wm, ori && t - oSpeedT < 60 ? oSpeed * .9 : 0), yr, pr, t, dt);
    } else if (a && a.x != null){
      const la = e.acceleration, m = (la && la.x != null) ? Math.hypot(la.x, la.y, la.z) : Math.abs(gm - 9.81);
      detect(Math.max(m * 24, ori && t - oSpeedT < 60 ? oSpeed * .9 : 0), 0, 0, t, dt);
    }
  }
  function wake(){ try{ navigator.wakeLock && navigator.wakeLock.request('screen').catch(() => {}); }catch(e){} }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && started) wake(); });

  $('startBtn').onclick = async () => {
    if (reloadMode){ location.reload(); return; }
    try{ const de = document.documentElement; de.requestFullscreen && de.requestFullscreen().catch(() => {}); }catch(e){}
    // iPhone: pedir as duas permissões no mesmo toque
    const asks = [];
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') asks.push(DeviceMotionEvent.requestPermission().catch(() => 'denied'));
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') asks.push(DeviceOrientationEvent.requestPermission().catch(() => 'denied'));
    try{ const res = await Promise.all(asks); if (res.some(x => x !== 'granted')) $('cst').textContent = '× sensores'; }catch(e){}
    addEventListener('devicemotion', onMotion); addEventListener('deviceorientation', onOrient); wake();
    $('start').hidden = true; started = true;
    setTimeout(ready, 600);
  };

  document.querySelectorAll('#pad [data-b]').forEach(el => {
    const b = el.dataset.b;
    const dn = e => { e.preventDefault(); if (held[b]) return; held[b] = 1; el.classList.add('on'); vib(8); sendX({t: 'b', b, d: 1, id: ++bseq}); };
    const upf = () => { if (!held[b]) return; held[b] = 0; el.classList.remove('on'); sendX({t: 'b', b, d: 0, id: ++bseq}); };
    el.addEventListener('pointerdown', dn);
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => el.addEventListener(n, upf));
    el.addEventListener('contextmenu', e => e.preventDefault());
  });
}
