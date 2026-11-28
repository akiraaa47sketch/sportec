/* =====================================================
   CONTROLE (celular) — estilo remote, só letras.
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
  const leds = [...document.querySelectorAll('#leds i')];
  let conn = null, started = false, sentRdy = false, reloadMode = false, gyro = false, seq = 0, bseq = 0;
  let up = [0, 0, 1], pAx = [1, 0, 0], bias = [0, 0, 0], yaw = 0, pitch = 0, tilt = 0, lastT = 0;
  let sw = null, swLast = 0, swHold = 0, still = null;
  const held = {};
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const send = o => { if (conn && conn.open) try{ conn.send(o); }catch(e){} };
  const sendX = o => { send(o); setTimeout(() => send(o), 25); setTimeout(() => send(o), 60); };
  const showStart = (m, reload) => { $('start').hidden = false; $('sMsg').textContent = m || ''; reloadMode = !!reload; $('startBtn').textContent = reload ? '↻' : '▶'; };

  if (typeof Peer === 'undefined'){ showStart('Sem conexão', true); return; }
  const peer = new Peer();
  peer.on('open', () => {
    conn = peer.connect(PREFIX + code, {serialization: 'json'});
    conn.on('open', () => { $('pwr').classList.add('ok'); if (started) ready(); });
    conn.on('data', onHost);
    conn.on('close', () => { $('pwr').classList.remove('ok'); showStart('Desconectado', true); });
  });
  peer.on('error', () => showStart('Sala não encontrada', true));

  function ready(){ if (sentRdy || !conn || !conn.open) return; sentRdy = true; sendX({t: 'rdy', g: gyro ? 1 : 0}); }
  function onHost(d){
    if (d.t === 'hello'){ leds.forEach((l, i) => l.classList.toggle('lit', i === d.slot)); $('cst').textContent = 'J' + (d.slot + 1); }
    else if (d.t === 'hit') vib(25);
    else if (d.t === 'pt') vib(d.w ? [40, 50, 40] : 90);
    else if (d.t === 'rum') vib(d.ms || 20);
    else if (d.t === 'full') showStart('Sala cheia', true);
    else if (d.t === 'lay') document.querySelectorAll('#remote [data-b]').forEach(el => el.classList.toggle('off', !d.on.includes(el.dataset.b)));
    else if (d.t === 'still'){
      if (!gyro){ sendX({t: 'calok', ok: 0}); return; }
      still = {buf: [], t0: now()}; $('leds').classList.add('blink');
    }
  }

  setInterval(() => send({t: 'm', y: +yaw.toFixed(2), p: +pitch.toFixed(2), l: +tilt.toFixed(3),
    k: now() - swHold < 220 ? 1 : 0, g: gyro ? 1 : 0, h: Object.keys(held).filter(k => held[k]).join('')}), 20);

  /* ---- detecção de golpe: dispara no pico (menor latência) ---- */
  function detect(m, yr, pr, t, dt){
    if (!sw){ if (m > 200 && t - swLast > 280) sw = {pk: m, t0: t, h: 0, v: 0, fired: false}; else return; }
    swHold = t; sw.h += yr * dt; sw.v += pr * dt; if (m > sw.pk) sw.pk = m;
    if (!sw.fired && ((m < sw.pk * .72 && t - sw.t0 > 30) || t - sw.t0 > 170)){
      sw.fired = true; sendX({t: 's', id: ++seq, p: Math.round(sw.pk), h: +sw.h.toFixed(1), v: +sw.v.toFixed(1)}); vib(12);
    }
    if (m < 80 || t - sw.t0 > 650){ sw = null; swLast = t; }
  }
  /* ---- calibração do viés do giroscópio (segurar parado) ---- */
  function stillStep(raw, t){
    still.buf.push({t, w: raw}); while (still.buf.length && still.buf[0].t < t - 1000) still.buf.shift();
    const n = still.buf.length; if (t - still.t0 < 1100 || n < 15) return;
    const mean = [0, 0, 0], sd = [0, 0, 0];
    still.buf.forEach(s => { for (let k = 0; k < 3; k++) mean[k] += s.w[k] / n; });
    still.buf.forEach(s => { for (let k = 0; k < 3; k++) sd[k] += (s.w[k] - mean[k]) ** 2 / n; });
    const msd = Math.sqrt(Math.max(...sd)), ok = msd < 3.5 && Math.hypot(...mean) < 12, late = t - still.t0 > 9000;
    if (ok || (late && msd < 12) || t - still.t0 > 12000){
      if (ok || (late && msd < 12)) bias = mean;
      still = null; $('leds').classList.remove('blink'); sendX({t: 'calok', ok: ok ? 1 : 0}); vib([30, 40, 30]);
    }
  }
  function onMotion(e){
    const t = now(), dt = lastT ? Math.min(.05, (t - lastT) / 1000) : .016; lastT = t;
    const a = e.accelerationIncludingGravity, r = e.rotationRate;
    let gv = null, gm = 9.81;
    if (a && a.x != null){ gm = Math.hypot(a.x, a.y, a.z) || 9.81; gv = [a.x / gm, a.y / gm, a.z / gm]; tilt += (clamp(a.x / 6, -1, 1) - tilt) * .4; }
    if (r && r.alpha != null){
      gyro = true;
      const raw = [r.beta || 0, r.gamma || 0, r.alpha || 0];
      if (still) stillStep(raw, t);
      const w = [raw[0] - bias[0], raw[1] - bias[1], raw[2] - bias[2]], wm = Math.hypot(w[0], w[1], w[2]);
      if (gv && wm < 90 && Math.abs(gm - 9.81) < 2.5) up = norm([up[0] + (gv[0] - up[0]) * .06, up[1] + (gv[1] - up[1]) * .06, up[2] + (gv[2] - up[2]) * .06]);
      // eixo de "pitch": horizontal, perpendicular à direção para onde o topo do celular aponta
      const fy = [-up[1] * up[0], 1 - up[1] * up[1], -up[1] * up[2]], fl = Math.hypot(fy[0], fy[1], fy[2]);
      if (fl > .25) pAx = cross([fy[0] / fl, fy[1] / fl, fy[2] / fl], up);
      const yr = dot(w, up), pr = dot(w, pAx), dz = v => Math.abs(v) < .5 ? 0 : v;
      yaw -= dz(yr) * dt; pitch += dz(pr) * dt;
      detect(wm, -yr, pr, t, dt);
    } else if (a && a.x != null){
      const la = e.acceleration, m = (la && la.x != null) ? Math.hypot(la.x, la.y, la.z) : Math.abs(gm - 9.81);
      detect(m * 24, 0, 0, t, dt);
    }
  }
  function wake(){ try{ navigator.wakeLock && navigator.wakeLock.request('screen').catch(() => {}); }catch(e){} }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && started) wake(); });

  $('startBtn').onclick = async () => {
    if (reloadMode){ location.reload(); return; }
    try{ const de = document.documentElement; de.requestFullscreen && de.requestFullscreen().catch(() => {}); }catch(e){}
    try{
      if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function'){
        const res = await DeviceMotionEvent.requestPermission(); if (res !== 'granted') $('cst').textContent = '× sensores';
      }
    }catch(e){}
    addEventListener('devicemotion', onMotion); wake();
    $('start').hidden = true; started = true;
    setTimeout(ready, 600);
  };

  document.querySelectorAll('#remote [data-b]').forEach(el => {
    const b = el.dataset.b;
    const dn = e => { e.preventDefault(); if (held[b]) return; held[b] = 1; el.classList.add('on'); vib(8); sendX({t: 'b', b, d: 1, id: ++bseq}); };
    const upf = () => { if (!held[b]) return; held[b] = 0; el.classList.remove('on'); sendX({t: 'b', b, d: 0, id: ++bseq}); };
    el.addEventListener('pointerdown', dn);
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => el.addEventListener(n, upf));
    el.addEventListener('contextmenu', e => e.preventDefault());
  });
}
