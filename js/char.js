/* =====================================================
   Personagem 3D: rig, rosto, cabelo, roupa, acessórios,
   objetos na mão e animações procedurais.
===================================================== */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skClone } from 'three/addons/utils/SkeletonUtils.js';
import { SKINS, HAIR_COLORS, COLORS, drawFace } from './looks.js';

let BASE = null, HEAD = null, REGLUM = [.6, .2, .05, .05];
const HC = new THREE.Vector3(0, .74, 0), HE = new THREE.Vector3(.2, .24, .182); // elipsoide da cabeça
const HEADBONE_Y = .47, CHEST_Y = .40;

export async function loadCharAsset(url){
  const g = await new GLTFLoader().loadAsync(url);
  BASE = g.scene;
  let body; BASE.traverse(o => { if (o.isSkinnedMesh) body = o; });
  HEAD = headData(body.geometry);
  try{ REGLUM = regionLum(body); }catch(e){}
}

/* luminância média de cada região na textura original (para manter as dobras ao recolorir) */
function regionLum(body){
  const img = body.material.map.image, cv = document.createElement('canvas'); cv.width = 256; cv.height = 256;
  const c = cv.getContext('2d'); c.drawImage(img, 0, 0, 256, 256); const d = c.getImageData(0, 0, 256, 256).data;
  const uv = body.geometry.attributes.uv, rg = body.geometry.attributes._region, s = [0, 0, 0, 0], n = [0, 0, 0, 0];
  const lin = v => { v /= 255; return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); };
  for (let i = 0; i < uv.count; i += 7){
    const x = Math.min(255, Math.floor((uv.getX(i) % 1) * 256)), y = Math.min(255, Math.floor((uv.getY(i) % 1) * 256)), o = (y * 256 + x) * 4, r = rg.getX(i) | 0;
    s[r] += .299 * lin(d[o]) + .587 * lin(d[o + 1]) + .114 * lin(d[o + 2]); n[r]++;
  }
  return s.map((v, k) => n[k] ? Math.max(.01, v / n[k]) : .3);
}

/* recorta triângulos da cabeça para gerar rosto e cabelos que acompanham a forma exata */
function headData(geo){
  const pos = geo.attributes.position, nor = geo.attributes.normal, idx = geo.index.array, tris = [];
  for (let t = 0; t < idx.length; t += 3){ const a = idx[t], b = idx[t + 1], c = idx[t + 2]; if (pos.getY(a) > .49 && pos.getY(b) > .49 && pos.getY(c) > .49) tris.push(a, b, c); }
  return {pos, nor, tris};
}
function subGeo(keep, mapV){
  const {pos, nor, tris} = HEAD, remap = new Map(), P = [], N = [], U = [], I = [];
  for (let t = 0; t < tris.length; t += 3){
    const v = [tris[t], tris[t + 1], tris[t + 2]]; if (!keep(v)) continue;
    for (const k of v){
      let j = remap.get(k);
      if (j === undefined){ j = P.length / 3; remap.set(k, j); const r = mapV(new THREE.Vector3(pos.getX(k), pos.getY(k), pos.getZ(k)), new THREE.Vector3(nor.getX(k), nor.getY(k), nor.getZ(k)));
        P.push(r.p.x, r.p.y, r.p.z); N.push(r.n.x, r.n.y, r.n.z); if (r.uv) U.push(r.uv[0], r.uv[1]); }
      I.push(j);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  if (U.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I); return g;
}
const dirOf = p => new THREE.Vector3((p.x - HC.x) / HE.x, (p.y - HC.y) / HE.y, (p.z - HC.z) / HE.z).normalize();
const surf = (x, y, z, out = 0) => { const d = new THREE.Vector3(x, y, z).normalize(); return new THREE.Vector3(HC.x + d.x * (HE.x + out), HC.y + d.y * (HE.y + out), HC.z + d.z * (HE.z + out)); };
const sst = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lim = (d, front, back) => back + (front - back) * sst(-.3, .7, d.z);
const capCov = (front, back, soft = .07) => d => sst(lim(d, front, back) - soft, lim(d, front, back) + soft, d.y);

let FACE_GEO = null;
function faceGeo(){
  if (FACE_GEO) return FACE_GEO;
  const {pos, nor} = HEAD;
  FACE_GEO = subGeo(v => v.every(k => pos.getY(k) > .54 && Math.abs(pos.getX(k)) < .2) && v.reduce((a, k) => a + nor.getZ(k), 0) / 3 > .18,
    (p, n) => ({p: p.clone().addScaledVector(n, .0028), n, uv: [.5 + p.x / .34, (p.y - .55) / .34]}));
  return FACE_GEO;
}

/* ---------- cabelos ---------- */
const HAIR_STYLES = [
  null,
  {cov: capCov(.5, -.25), th: () => .014},
  {cov: capCov(.28, -.1), th: d => .022 + .01 * Math.max(0, d.y)},
  {cov: capCov(.5, -.2), th: () => .012, extra: (g, m) => { [[0, 1, .2], [.5, .9, .3], [-.5, .9, .3], [.35, .8, -.4], [-.35, .8, -.4], [0, .75, .65], [.75, .55, 0], [-.75, .55, 0], [0, .7, -.7], [.45, .75, .5], [-.45, .75, .5]].forEach(d => g.add(cone(d, .035, .1, m))); }},
  {cov: d => capCov(.45, -.3)(d) * (1 - sst(.12, .2, Math.abs(d.x))), th: () => .02, extra: (g, m) => { for (let i = 0; i < 7; i++){ const a = -.5 + i * .33; g.add(cone([0, Math.cos(a), Math.sin(a)], .03, .11, m)); } }},
  {cov: capCov(.52, -.15), th: d => (.04 + .07 * Math.max(0, d.y)) * (1 + .18 * Math.sin(d.x * 21) * Math.sin(d.y * 17) * Math.sin(d.z * 23))},
  {cov: capCov(.5, -.2), th: () => .014, extra: (g, m) => { const p = surf(0, .15, -1, .01); g.add(ball(p, .032, m)); g.add(capsule(p.clone().add(new THREE.Vector3(0, -.11, -.04)), .045, .16, [.35, 0, 0], m)); }},
  {cov: capCov(.5, -.2), th: () => .014, extra: (g, m) => g.add(ball(surf(0, .85, -.5, .035), .075, m))},
  {cov: capCov(.5, -.2), th: () => .014, extra: (g, m) => [-1, 1].forEach(s => { const p = surf(s, .25, -.35, .02); g.add(ball(p, .035, m)); g.add(capsule(p.clone().add(new THREE.Vector3(s * .05, -.07, 0)), .04, .1, [0, 0, s * .6], m)); })},
  {cov: capCov(.5, -.7), th: () => .018, extra: (g, m) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(.205, .235, .34, 28, 1, true, Math.PI - 1.95, 3.9), m); c.position.set(0, .6, -.012); c.scale.set(1, 1, .93); g.add(c); }},
  {cov: capCov(.5, -.25), th: () => .016, extra: (g, m) => { const q = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), m); q.scale.set(.12, .065, .09); q.position.copy(surf(0, .8, .55, .02)); q.rotation.x = -.5; g.add(q); }},
  {cov: capCov(.45, -.2), th: () => .02, extra: (g, m) => { for (let i = 0; i < 46; i++){ const d = new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 1.2 - .2, Math.random() * 2 - 1).normalize(); if (capCov(.45, -.2)(d) < .6) continue; g.add(ball(surf(d.x, d.y, d.z, .02), .032 + Math.random() * .012, m)); } }},
  {cov: capCov(.62, -.05), th: () => .02, extra: (g, m) => { const b = new THREE.Mesh(new THREE.CylinderGeometry(.21, .21, .014, 28, 1, false, -1.25, 2.5), m); b.position.set(0, .855, .07); b.rotation.x = .12; g.add(b); g.add(ball(surf(0, 1, 0, .018), .022, m)); }},
  {cov: capCov(.55, -.05), th: () => .032, extra: (g, m) => { g.add(ball(surf(0, 1, -.1, .07), .055, m)); const t = new THREE.Mesh(new THREE.TorusGeometry(.2, .022, 10, 40), m); t.position.set(0, .855, -.005); t.rotation.x = Math.PI / 2 - .14; t.scale.set(1.02, .95, 1); g.add(t); }},
];
function cone(d, r, h, m){ const v = new THREE.Vector3(...d).normalize(), c = new THREE.Mesh(new THREE.ConeGeometry(r, h, 10), m); c.position.copy(surf(v.x, v.y, v.z, h * .35)); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v); return c; }
function ball(p, r, m){ const b = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), m); b.position.copy(p); return b; }
function capsule(p, r, l, rot, m){ const c = new THREE.Mesh(new THREE.CapsuleGeometry(r, l, 6, 12), m); c.position.copy(p); c.rotation.set(...rot); return c; }
const hairCache = {};
function hairGeo(i){
  if (hairCache[i]) return hairCache[i];
  const st = HAIR_STYLES[i];
  return hairCache[i] = subGeo(v => v.some(k => st.cov(dirOf(new THREE.Vector3(HEAD.pos.getX(k), HEAD.pos.getY(k), HEAD.pos.getZ(k)))) > .01),
    (p, n) => { const d = dirOf(p), c = st.cov(d); return {p: p.clone().addScaledVector(n, .003 + st.th(d) * c), n}; });
}

/* ---------- acessórios ---------- */
function buildAcc(i, col, col2){
  const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({color: col, roughness: .5}), m2 = new THREE.MeshStandardMaterial({color: col2, roughness: .5});
  const gold = new THREE.MeshStandardMaterial({color: '#ffcc33', metalness: .6, roughness: .3}), dark = new THREE.MeshStandardMaterial({color: '#111', roughness: .15, metalness: .3});
  if (i === 1){ [-1, 1].forEach(s => { const l = new THREE.Mesh(new THREE.BoxGeometry(.1, .065, .014), dark); l.position.set(s * .066, .765, .19); l.rotation.y = s * .25; g.add(l); const t = new THREE.Mesh(new THREE.BoxGeometry(.008, .012, .17), dark); t.position.set(s * .17, .77, .1); g.add(t); }); const b = new THREE.Mesh(new THREE.BoxGeometry(.04, .012, .01), dark); b.position.set(0, .78, .2); g.add(b); }
  if (i === 2){ const t = new THREE.Mesh(new THREE.TorusGeometry(.2, .02, 10, 40), m2); t.position.set(0, .84, .005); t.rotation.x = Math.PI / 2 - .25; t.scale.set(1.03, .95, 1); g.add(t); }
  if (i === 3){ const c = new THREE.Mesh(new THREE.CylinderGeometry(.1, .09, .06, 20, 1, true), gold); c.material.side = THREE.DoubleSide; c.position.set(0, .985, -.01); g.add(c); for (let k = 0; k < 6; k++){ const a = k / 6 * Math.PI * 2, s = new THREE.Mesh(new THREE.ConeGeometry(.02, .055, 8), gold); s.position.set(Math.sin(a) * .1, 1.04, Math.cos(a) * .1 - .01); g.add(s); const gem = new THREE.Mesh(new THREE.SphereGeometry(.012, 8, 6), new THREE.MeshStandardMaterial({color: ['#ff3d5a', '#4cc9f0', '#2bb673'][k % 3]})); gem.position.set(Math.sin(a) * .103, .985, Math.cos(a) * .103 - .01); g.add(gem); } }
  if (i === 4){ const a = new THREE.Mesh(new THREE.TorusGeometry(.215, .016, 8, 30, Math.PI), m); a.position.set(0, .76, 0); g.add(a); [-1, 1].forEach(s => { const c = new THREE.Mesh(new THREE.CylinderGeometry(.055, .055, .04, 20), m2); c.rotation.z = Math.PI / 2; c.position.set(s * .2, .74, 0); g.add(c); }); }
  if (i === 5){ const c = new THREE.Mesh(new THREE.ConeGeometry(.075, .2, 20), m); c.position.copy(surf(.25, 1, 0, .085)); c.rotation.z = -.25; g.add(c); g.add(ball(c.position.clone().add(new THREE.Vector3(-.025, .1, 0)), .025, m2)); }
  if (i === 6){ const k = new THREE.Group(); [-1, 1].forEach(s => { const c = new THREE.Mesh(new THREE.ConeGeometry(.03, .06, 4), m2); c.rotation.z = s * Math.PI / 2; c.position.x = s * .028; k.add(c); }); k.add(ball(new THREE.Vector3(), .014, m2)); k.position.set(0, .46, .075); k.userData.chest = true; g.add(k); }
  if (i === 7){ [-1, 1].forEach(s => { const base = surf(s * .35, 1, 0, 0), top = base.clone().add(new THREE.Vector3(s * .06, .14, 0)); const st = new THREE.Mesh(new THREE.CylinderGeometry(.006, .006, .15, 6), dark); st.position.copy(base.clone().lerp(top, .5)); st.rotation.z = -s * .4; g.add(st); g.add(ball(top, .028, m)); }); }
  if (i === 8){ const t = new THREE.Mesh(new THREE.TorusGeometry(.12, .014, 8, 30), gold); t.position.set(0, 1.06, 0); t.rotation.x = Math.PI / 2; t.userData.halo = true; g.add(t); }
  return g;
}

/* ---------- objetos na mão (ao longo de -Y da mão) ---------- */
function buildProp(kind){
  const g = new THREE.Group();
  const M = (c, o = {}) => new THREE.MeshStandardMaterial(Object.assign({color: c, roughness: .5}, o));
  if (kind === 'racket'){
    const h = new THREE.Mesh(new THREE.CylinderGeometry(.012, .014, .14, 10), M('#1b1233')); h.position.y = -.08; g.add(h);
    const f = new THREE.Mesh(new THREE.TorusGeometry(.075, .009, 8, 32), M('#4cc9f0')); f.scale.set(1, 1.25, 1); f.position.y = -.245; g.add(f);
    const s = new THREE.Mesh(new THREE.CircleGeometry(.075, 28), M('#ffffff', {transparent: true, opacity: .45, side: THREE.DoubleSide})); s.scale.set(1, 1.25, 1); s.position.y = -.245; g.add(s);
  } else if (kind === 'paddle'){
    const h = new THREE.Mesh(new THREE.BoxGeometry(.022, .07, .014), M('#e0b27a')); h.position.y = -.045; g.add(h);
    const d = new THREE.Mesh(new THREE.CylinderGeometry(.062, .062, .012, 28), [M('#ff3d5a'), M('#ff3d5a'), M('#1b1233')]); d.rotation.x = Math.PI / 2; d.position.y = -.12; g.add(d);
  } else if (kind === 'bat'){
    const b = new THREE.Mesh(new THREE.CylinderGeometry(.011, .026, .42, 14), M('#d9a066')); b.position.y = -.2; g.add(b);
    const k = new THREE.Mesh(new THREE.SphereGeometry(.016, 10, 8), M('#d9a066')); k.position.y = .01; g.add(k);
  } else if (kind === 'bowl'){
    const b = new THREE.Mesh(new THREE.SphereGeometry(.068, 24, 16), M('#5b3bd6', {roughness: .2, metalness: .2})); b.position.set(0, -.03, .02); g.add(b);
  } else if (kind === 'ball'){
    const b = new THREE.Mesh(new THREE.SphereGeometry(.03, 16, 12), M('#ffffff')); b.position.set(0, -.02, .02); g.add(b);
  }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}

/* ---------- material do corpo com roupas/estampas ---------- */
function bodyMaterial(src, U){
  const m = src.clone();
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float _region; varying float vReg; varying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvReg = _region; vObj = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying float vReg; varying vec3 vObj;
      uniform vec3 uSkin, uTop, uTop2, uBot, uBot2, uShoe; uniform int uPat, uBotPat; uniform vec4 uLum;
      vec3 topCol(vec3 p){
        float a = atan(p.x, p.z);
        if (uPat == 1) return mix(uTop, uTop2, step(.5, fract(p.y * 30.)));
        if (uPat == 2) return mix(uTop, uTop2, step(.5, fract(a * 3.2)));
        if (uPat == 3){ vec2 f = fract(vec2(a * 2.4, p.y * 22.)) - .5; return mix(uTop, uTop2, step(length(f), .26)); }
        if (uPat == 4) return (abs(p.x) > .086 && p.y > .23) ? uTop2 : uTop;
        if (uPat == 5){ float s = step(.5, fract(p.y * 16.)) + step(.5, fract(a * 2.)); return s > 1.5 ? uTop2 : s > .5 ? mix(uTop, uTop2, .45) : uTop; }
        if (uPat == 6) return (p.y > .335 && p.y < .385) ? uTop2 : uTop;
        if (uPat == 7) return mix(uTop2, uTop, smoothstep(.22, .45, p.y));
        if (uPat == 8) return (p.z > 0. && length(vec2(p.x, p.y - .36)) < .045) ? uTop2 : uTop;
        return uTop;
      }`).replace('#include <map_fragment>', `#include <map_fragment>
      {
        float lum = dot(diffuseColor.rgb, vec3(.299, .587, .114)); int r = int(vReg + .5); vec3 c;
        if (r == 0) c = uSkin * (.9 + .1 * clamp(lum / uLum.x, .4, 1.3));
        else if (r == 1) c = topCol(vObj) * clamp(lum / uLum.y, .55, 1.3);
        else if (r == 2){
          bool shorts = (uBotPat == 1 || uBotPat == 3) && vObj.y < .125;
          bool stripe = (uBotPat == 2 || uBotPat == 3) && abs(abs(vObj.x) - .088) < .008;
          c = shorts ? uSkin * .95 : (stripe ? uBot2 : uBot) * clamp(lum / uLum.z, .6, 1.4);
        } else c = uShoe * clamp(lum / uLum.w, .6, 1.4);
        diffuseColor.rgb = c;
      }`);
  };
  m.customProgramCacheKey = () => 'sportec-body';
  return m;
}
const lin = h => new THREE.Color(h);

/* ================= ANIMAÇÕES ================= */
const BN = ['hips', 'spine', 'chest', 'head', 'upperarm_L', 'forearm_L', 'hand_L', 'upperarm_R', 'forearm_R', 'hand_R', 'thigh_L', 'shin_L', 'foot_L', 'thigh_R', 'shin_R', 'foot_R'];
const NP = BN.length * 3 + 2;
function arr(o){ const a = new Float32Array(NP); BN.forEach((b, i) => { const v = o[b]; if (v){ a[i * 3] = v[0] || 0; a[i * 3 + 1] = v[1] || 0; a[i * 3 + 2] = v[2] || 0; } }); a[NP - 2] = o.Y || 0; a[NP - 1] = o.Z || 0; return a; }
const lerpA = (a, b, t, out = new Float32Array(NP)) => { for (let i = 0; i < NP; i++) out[i] = a[i] + (b[i] - a[i]) * t; return out; };
const ease = t => t * t * (3 - 2 * t);
const sn = Math.sin, cs = Math.cos, ab = Math.abs, mx = Math.max;

const LOOPS = {
  idle: t => ({chest: [sn(t * 1.8) * .03], head: [sn(t * 1.8 + 1) * .025, sn(t * .45) * .2], upperarm_L: [0, 0, .06 + sn(t * 1.8) * .03], upperarm_R: [0, 0, -.06 - sn(t * 1.8) * .03], forearm_L: [-.2], forearm_R: [-.2]}),
  ready: t => ({Y: -.03 + sn(t * 5) * .004, hips: [.18, 0, sn(t * 2.5) * .03], chest: [.05], head: [-.18],
    thigh_L: [-.62, 0, .06], shin_L: [.85], foot_L: [-.25], thigh_R: [-.62, 0, -.06], shin_R: [.85], foot_R: [-.25],
    upperarm_L: [-.55, 0, .3], forearm_L: [-1.1], upperarm_R: [-.6, 0, -.3], forearm_R: [-1.0], hand_R: [.4]}),
  run: t => { const ph = t * 12, s = sn(ph), c = cs(ph); return {Y: ab(s) * .025, hips: [.12, s * .08], spine: [.1], head: [-.15, -s * .06],
    thigh_L: [s * .85 - .15, 0, .03], shin_L: [.3 + mx(0, c) * 1.1], thigh_R: [-s * .85 - .15, 0, -.03], shin_R: [.3 + mx(0, -c) * 1.1],
    upperarm_L: [-s * .75, 0, .15], forearm_L: [-1.1], upperarm_R: [s * .75, 0, -.15], forearm_R: [-1.1]}; },
  strafe: t => { const o = LOOPS.ready(t), s = sn(t * 13); o.Y = -.03 + ab(s) * .02; o.thigh_L = [-.62, 0, .06 + mx(0, s) * .35]; o.thigh_R = [-.62, 0, -.06 - mx(0, -s) * .35]; return o; },
  cheer: t => { const j = ab(sn(t * 6)); return {Y: j * .07, head: [-.25], chest: [-.1], upperarm_L: [0, 0, 2.5 + sn(t * 12) * .15], upperarm_R: [0, 0, -2.5 - sn(t * 12) * .15], forearm_L: [0, 0, .3], forearm_R: [0, 0, -.3], thigh_L: [-j * .4], shin_L: [j * .8], thigh_R: [-j * .4], shin_R: [j * .8]}; },
  sad: t => ({Y: -.01, head: [.5, sn(t * .8) * .15], chest: [.25], spine: [.1], upperarm_L: [-.15, 0, -.05], upperarm_R: [-.15, 0, .05], forearm_L: [-.3], forearm_R: [-.3]}),
  dance: t => { const s = sn(t * 6), c = cs(t * 6); return {Y: ab(c) * .03, hips: [0, 0, s * .12], chest: [0, s * .3, -s * .1], head: [0, 0, s * .15],
    upperarm_L: [-1.2 + s * .6, 0, 1.0], forearm_L: [-1.2], upperarm_R: [-1.2 - s * .6, 0, -1.0], forearm_R: [-1.2], thigh_L: [-mx(0, s) * .6], shin_L: [mx(0, s)], thigh_R: [-mx(0, -s) * .6], shin_R: [mx(0, -s)]}; },
  wave: t => Object.assign(LOOPS.idle(t), {upperarm_R: [-.2, 0, -2.6], forearm_R: [0, 0, -.4 + sn(t * 9) * .45], head: [-.05, -.15, .1]}),
  bat: t => ({Y: -.02, hips: [0, -.3], chest: [0, -.5], head: [0, 1.15], thigh_L: [-.3, 0, .15], shin_L: [.45], thigh_R: [-.3, 0, -.15], shin_R: [.45],
    upperarm_R: [-1.1, 0, -.9], forearm_R: [-1.4], upperarm_L: [-1.3, 0, .2], forearm_L: [-1.5], hand_R: [-1.2 + sn(t * 3) * .1, 0, .3]}),
  hold: t => ({Y: sn(t * 2) * .004, chest: [.08 + sn(t * 1.8) * .02], head: [-.05], upperarm_R: [-1.0, 0, .45], forearm_R: [-1.3], upperarm_L: [-1.0, 0, -.45], forearm_L: [-1.3]}),
  bowlready: t => ({Y: -.02, hips: [.1], chest: [.15 + sn(t * 1.8) * .02], head: [-.2], thigh_L: [-.3], shin_L: [.45], thigh_R: [-.3], shin_R: [.45], upperarm_R: [-.8, 0, .35], forearm_R: [-1.5], upperarm_L: [-.8, 0, -.4], forearm_L: [-1.4]}),
};
const tossEnd = {chest: [-.25, -.4], head: [-.5], upperarm_L: [-2.8, 0, .2], upperarm_R: [.5, 0, -1.5], forearm_R: [-1.8], hand_R: [.5], thigh_L: [-.4], shin_L: [.7], thigh_R: [-.2], shin_R: [.6], Y: -.03};
const batPose = LOOPS.bat(0);
const ACTS = {
  fore: {dur: .55, keys: [[0, {chest: [0, -.9], hips: [0, -.4], upperarm_R: [.3, 0, -1.2], forearm_R: [-.4], upperarm_L: [-.6, 0, .5], forearm_L: [-1], thigh_R: [-.2], shin_R: [.4], thigh_L: [-.4], shin_L: [.5], Y: -.02}],
    [.42, {chest: [0, .2], upperarm_R: [-1.0, 0, -1.25], forearm_R: [-.3], upperarm_L: [-.2, 0, .6], forearm_L: [-.6], thigh_R: [-.1], shin_R: [.3], thigh_L: [-.5], shin_L: [.6], Y: -.02}],
    [1, {chest: [0, .9], hips: [0, .3], upperarm_R: [-1.9, 0, -.2], forearm_R: [-1.3], upperarm_L: [0, 0, .4], forearm_L: [-.4], thigh_R: [-.3], shin_R: [.5], thigh_L: [-.3], shin_L: [.5], Y: -.02}]]},
  back: {dur: .55, keys: [[0, {chest: [0, 1.0], hips: [0, .4], upperarm_R: [-1.1, 0, .5], forearm_R: [-1.5], upperarm_L: [-.5, 0, -.2], forearm_L: [-1.2], thigh_L: [-.2], shin_L: [.4], thigh_R: [-.4], shin_R: [.5], Y: -.02}],
    [.42, {chest: [0, -.2], upperarm_R: [-1.2, 0, -.9], forearm_R: [-.4], upperarm_L: [-.3, 0, .3], forearm_L: [-.8], thigh_R: [-.5], shin_R: [.6], Y: -.02}],
    [1, {chest: [0, -.8], hips: [0, -.3], upperarm_R: [-1.4, 0, -1.9], forearm_R: [-.2], upperarm_L: [0, 0, .5], forearm_L: [-.4], thigh_R: [-.3], shin_R: [.5], thigh_L: [-.3], shin_L: [.5], Y: -.02}]]},
  toss: {dur: .45, hold: true, keys: [[0, {}], [1, tossEnd]]},
  serve: {dur: .55, keys: [[0, tossEnd], [.35, {chest: [.15, .2], head: [-.4], upperarm_R: [-2.9, 0, -.3], forearm_R: [-.2], upperarm_L: [-.6, 0, .3], forearm_L: [-1], Y: .04}],
    [1, {chest: [.45, .4], upperarm_R: [-.7, 0, .4], forearm_R: [-.9], upperarm_L: [0, 0, .3], thigh_L: [-.5], shin_L: [.5], thigh_R: [.3], shin_R: [.6], Y: -.01}]]},
  shoot: {dur: .7, keys: [[0, {upperarm_L: [-1.6, 0, -.2], forearm_L: [-1.4], upperarm_R: [-1.6, 0, .2], forearm_R: [-1.4], thigh_L: [-.7], shin_L: [1.1], foot_L: [-.4], thigh_R: [-.7], shin_R: [1.1], foot_R: [-.4], Y: -.07}],
    [.45, {upperarm_L: [-2.9, 0, -.2], forearm_L: [-.2], upperarm_R: [-2.9, 0, .2], forearm_R: [-.2], hand_R: [.8], hand_L: [.8], foot_L: [.4], foot_R: [.4], head: [-.3], Y: .14}],
    [1, {upperarm_L: [-2.3, 0, -.1], forearm_L: [-.1], upperarm_R: [-2.3, 0, .1], hand_R: [1.0], hand_L: [1.0], Y: 0}]]},
  bowl: {dur: 1.0, keys: [[0, LOOPS.bowlready(0)], [.35, {upperarm_R: [1.3, 0, -.1], forearm_R: [-.2], upperarm_L: [-.3, 0, .9], chest: [.25, -.3], thigh_L: [-.8], shin_L: [.6], thigh_R: [.4], shin_R: [.5], Y: -.04}],
    [.6, {upperarm_R: [-.8, 0, -.05], forearm_R: [-.2], upperarm_L: [0, 0, 1.1], chest: [.5], thigh_L: [-1.1], shin_L: [1.0], thigh_R: [.7], shin_R: [.3], Y: -.1, Z: .06}],
    [1, {upperarm_R: [-2.2, 0, -.1], forearm_R: [-.4], upperarm_L: [0, 0, 1.0], chest: [.3], thigh_L: [-1.0], shin_L: [.9], thigh_R: [.7], shin_R: [.6], Y: -.09, Z: .08}]]},
  swing: {dur: .5, keys: [[0, batPose], [.35, {hips: [0, .5], chest: [0, .9], head: [0, .3], upperarm_R: [-1.4, 0, -.4], forearm_R: [-.3], upperarm_L: [-1.4, 0, .4], forearm_L: [-.3], hand_R: [-1.4], thigh_L: [-.5], shin_L: [.4], thigh_R: [-.1], shin_R: [.5]}],
    [1, {hips: [0, .8], chest: [0, 1.6], upperarm_R: [-1.6, 0, .4], forearm_R: [-1.2], upperarm_L: [-1.3, 0, .8], forearm_L: [-.9], hand_R: [-.6, 0, -.8], thigh_L: [-.4], shin_L: [.3], thigh_R: [.2], shin_R: [.7]}]]},
  pitch: {dur: 1.0, keys: [[0, {}], [.35, {thigh_L: [-1.4], shin_L: [1.2], chest: [-.1, -.6], upperarm_R: [.6, 0, -.8], forearm_R: [-1.6], upperarm_L: [-1.2, 0, .6], forearm_L: [-1.2], Y: .02}],
    [.6, {thigh_L: [-.7], shin_L: [.4], thigh_R: [.5], chest: [.4, .5], upperarm_R: [-2.6, 0, -.3], forearm_R: [-.3], upperarm_L: [0, 0, .6], Y: -.04, Z: .05}],
    [1, {chest: [.6, .6], upperarm_R: [-.6, 0, .5], forearm_R: [-.5], thigh_L: [-.6], shin_L: [.5], thigh_R: [.6], shin_R: [.8], Y: -.05, Z: .08}]]},
  pump: {dur: .9, keys: [[0, {}], [.35, {upperarm_R: [-1.0, 0, -.6], forearm_R: [-2.0], chest: [-.1], Y: .02}], [.65, {upperarm_R: [-.6, 0, -.4], forearm_R: [-2.2], chest: [.15], Y: -.03}], [1, {upperarm_R: [-1.0, 0, -.6], forearm_R: [-2.0]}]]},
  miss: {dur: .9, keys: [[0, {}], [.4, {head: [.5], chest: [.3], upperarm_L: [-.3], upperarm_R: [-.3]}], [1, {head: [.3, .35], chest: [.2]}]]},
  jump: {dur: .6, keys: [[0, {thigh_L: [-.6], shin_L: [1], thigh_R: [-.6], shin_R: [1], Y: -.06}], [.4, {upperarm_L: [0, 0, 2.6], upperarm_R: [0, 0, -2.6], Y: .12, head: [-.3]}], [1, {}]]},
};
for (const k in ACTS) ACTS[k].keys = ACTS[k].keys.map(([u, o]) => [u, arr(o)]);

/* ================= PERSONAGEM ================= */
export class Character {
  constructor(look, scale = 1){
    this.obj = new THREE.Group();
    this.model = skClone(BASE); this.obj.add(this.model); this.obj.scale.setScalar(scale);
    this.model.traverse(o => { if (o.isSkinnedMesh){ this.body = o; o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true; } });
    this.bones = {}; BN.forEach(n => { this.bones[n] = this.model.getObjectByName(n); });
    this.U = {uSkin: {value: new THREE.Color()}, uTop: {value: new THREE.Color()}, uTop2: {value: new THREE.Color()}, uBot: {value: new THREE.Color()}, uBot2: {value: new THREE.Color()}, uShoe: {value: new THREE.Color()},
      uPat: {value: 0}, uBotPat: {value: 0}, uLum: {value: new THREE.Vector4(...REGLUM)}};
    this.body.material = bodyMaterial(this.body.material, this.U);
    // rosto
    this.faceCv = document.createElement('canvas'); this.faceCv.width = this.faceCv.height = 512;
    this.faceTex = new THREE.CanvasTexture(this.faceCv); this.faceTex.colorSpace = THREE.SRGBColorSpace; this.faceTex.anisotropy = 4;
    this.face = new THREE.Mesh(faceGeo(), new THREE.MeshStandardMaterial({map: this.faceTex, transparent: true, alphaTest: .04, roughness: .6, polygonOffset: true, polygonOffsetFactor: -2}));
    this.headAttach = new THREE.Group(); this.headAttach.position.y = -HEADBONE_Y; this.bones.head.add(this.headAttach);
    this.chestAttach = new THREE.Group(); this.chestAttach.position.y = -CHEST_Y; this.bones.chest.add(this.chestAttach);
    this.headAttach.add(this.face);
    this.hair = new THREE.Group(); this.headAttach.add(this.hair);
    this.acc = new THREE.Group(); this.headAttach.add(this.acc); this.acc2 = new THREE.Group(); this.chestAttach.add(this.acc2);
    this.hand = new THREE.Group(); this.bones.hand_R.add(this.hand); this.propKind = null;
    this.t = Math.random() * 10; this.base = 'idle'; this.speed = 0; this.override = null; this.overT = 0; this.act = null;
    this.cur = arr({}); this.tgt = new Float32Array(NP); this.tmp = new Float32Array(NP);
    this.setLook(look);
  }
  setLook(look){
    this.look = look; const U = this.U;
    U.uSkin.value.set(SKINS[look.skin] || SKINS[0]); U.uTop.value.set(COLORS[look.top]); U.uTop2.value.set(COLORS[look.top2]);
    U.uBot.value.set(COLORS[look.bottomColor]); U.uBot2.value.set(COLORS[look.top2]); U.uShoe.value.set(COLORS[look.shoe]);
    U.uPat.value = look.topPat; U.uBotPat.value = look.bottom;
    this.redrawFace();
    this.hair.clear();
    const st = HAIR_STYLES[look.hair];
    if (st){ const m = new THREE.MeshStandardMaterial({color: HAIR_COLORS[look.hairColor], roughness: .65}); const h = new THREE.Mesh(hairGeo(look.hair), m); h.castShadow = true; this.hair.add(h); if (st.extra) st.extra(this.hair, m); this.hair.traverse(o => { if (o.isMesh) o.castShadow = true; }); }
    this.acc.clear(); this.acc2.clear();
    if (look.acc){ const a = buildAcc(look.acc, COLORS[look.top], COLORS[look.top2]); [...a.children].forEach(o => (o.userData.chest ? this.acc2 : this.acc).add(o)); }
  }
  redrawFace(){ drawFace(this.faceCv.getContext('2d'), this.look); this.faceTex.needsUpdate = true; }
  setProp(kind){
    if (kind === this.propKind) return; this.propKind = kind; this.hand.clear();
    if (kind) this.hand.add(buildProp(kind));
  }
  showProp(v){ this.hand.visible = v; }
  play(name, dur = 0){ this.override = name; this.overT = dur; }
  action(name){ const a = ACTS[name]; if (!a) return; this.act = {a, t: 0}; }
  get acting(){ return !!this.act; }
  handWorld(v = new THREE.Vector3()){ return this.bones.hand_R.getWorldPosition(v); }
  update(dt){
    this.t += dt;
    if (this.override && this.overT > 0){ this.overT -= dt; if (this.overT <= 0) this.override = null; }
    const name = this.override || (this.speed > .35 ? (this.strafe ? 'strafe' : 'run') : this.base);
    let tg = arr(LOOPS[name](this.t));
    if (this.act){
      const A = this.act, a = A.a; A.t += dt; const u = Math.min(1, A.t / a.dur);
      if (u >= 1 && !a.hold){ this.act = null; }
      else {
        const k = a.keys; let j = 0; while (j < k.length - 2 && u > k[j + 1][0]) j++;
        const lu = ease(Math.min(1, Math.max(0, (u - k[j][0]) / (k[j + 1][0] - k[j][0]))));
        const pose = lerpA(k[j][1], k[j + 1][1], lu, this.tmp);
        const w = Math.min(1, A.t / .08) * (a.hold ? 1 : Math.min(1, (a.dur - A.t) / .14 + .15));
        tg = lerpA(tg, pose, Math.min(1, w));
      }
    }
    const kk = 1 - Math.exp(-dt * 20), c = this.cur;
    for (let i = 0; i < NP; i++) c[i] += (tg[i] - c[i]) * kk;
    BN.forEach((n, i) => this.bones[n].rotation.set(c[i * 3], c[i * 3 + 1], c[i * 3 + 2]));
    this.model.position.set(0, c[NP - 2], c[NP - 1]);
    this.acc.children.forEach(o => { if (o.userData.halo) o.position.y = 1.06 + Math.sin(this.t * 3) * .012; });
  }
}
export const assetReady = () => !!BASE;
