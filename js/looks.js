/* =====================================================
   Visual do personagem: rostos, cabelos, roupas, acessórios
===================================================== */
export const SKINS = ['#ffd9b3', '#f6c99a', '#e8b07d', '#c98d5c', '#a46a3f', '#7a4a2a', '#ffe7d6', '#a8e6b0', '#a7c7ff'];
export const HAIR_COLORS = ['#2b1d14', '#5b3a1a', '#8a5a2b', '#d9a441', '#f2d16b', '#c0392b', '#ff7eb6', '#4cc9f0', '#7d5fff', '#2bb673', '#f4f4f4', '#9aa0ad'];
export const COLORS = ['#ff3d5a', '#ff8a1f', '#ffd23f', '#2bb673', '#14a37f', '#4cc9f0', '#2d6bff', '#8d5cf6', '#ff4f8b', '#ffffff', '#1b1233', '#6b4f3a', '#9aa0ad', '#3a3d48', '#c9f542', '#f4b25a'];
export const HAIRS = ['Careca', 'Curto', 'Franja', 'Espetado', 'Moicano', 'Black power', 'Rabo de cavalo', 'Coque', 'Chiquinhas', 'Longo', 'Topete', 'Cacheado', 'Boné', 'Gorro'];
export const TOP_PATS = ['Lisa', 'Listrada', 'Vertical', 'Bolinhas', 'Raglan', 'Xadrez', 'Faixa', 'Degradê', 'Emblema'];
export const BOTTOMS = ['Calça', 'Bermuda', 'Calça listrada', 'Bermuda listrada'];
export const ACCS = ['Nenhum', 'Óculos escuros', 'Faixa', 'Coroa', 'Fones', 'Chapéu de festa', 'Gravata', 'Antenas', 'Auréola'];

const INK = '#1b1233';
/* ---- primitivas de desenho (canvas 512, olhos em y≈195, boca em y≈370) ---- */
const EY = 195, EX = 92, MY = 372;
function dot(c, x, y, rx, ry, col = INK){ c.fillStyle = col; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, 6.283); c.fill(); }
function eyes(c, rx = 20, ry = 30, shine = true){ [-1, 1].forEach(s => { dot(c, 256 + s * EX, EY, rx, ry); if (shine) dot(c, 256 + s * EX - rx * .3, EY - ry * .35, rx * .32, ry * .25, '#fff'); }); }
function stroke(c, w, col = INK){ c.lineWidth = w; c.strokeStyle = col; c.lineCap = 'round'; c.lineJoin = 'round'; }
function smile(c, w = 110, depth = 50, lw = 13){ stroke(c, lw); c.beginPath(); c.moveTo(256 - w / 2, MY - 12); c.quadraticCurveTo(256, MY - 12 + depth * 2, 256 + w / 2, MY - 12); c.stroke(); }
function blush(c, a = .35){ c.globalAlpha = a; [-1, 1].forEach(s => dot(c, 256 + s * 150, 290, 38, 22, '#ff4f8b')); c.globalAlpha = 1; }
function brows(c, ang, y = EY - 62){ stroke(c, 13); [-1, 1].forEach(s => { c.beginPath(); c.moveTo(256 + s * (EX - 38), y + s * 0 + ang * 14); c.lineTo(256 + s * (EX + 34), y - ang * 14); c.stroke(); }); }
function openMouth(c, w, h, tongue = true){ dot(c, 256, MY + 6, w, h); if (tongue) { c.save(); c.beginPath(); c.ellipse(256, MY + 6, w, h, 0, 0, 6.283); c.clip(); dot(c, 256, MY + h * .9, w * .7, h * .6, '#ff6b81'); c.restore(); } }
function heart(c, x, y, s, col){ c.fillStyle = col; c.beginPath(); c.moveTo(x, y + s * .9); c.bezierCurveTo(x - s * 1.5, y - s * .2, x - s * .6, y - s * 1.2, x, y - s * .35); c.bezierCurveTo(x + s * .6, y - s * 1.2, x + s * 1.5, y - s * .2, x, y + s * .9); c.fill(); }
function star(c, x, y, r, col){ c.fillStyle = col; c.beginPath(); for (let i = 0; i < 10; i++){ const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * .45 : r; c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } c.closePath(); c.fill(); }

export const FACES = [
  {name: 'Feliz', draw: c => { eyes(c); smile(c); blush(c, .25); }},
  {name: 'Sorrisão', draw: c => { eyes(c, 18, 28); c.fillStyle = INK; c.beginPath(); c.moveTo(166, MY - 22); c.quadraticCurveTo(256, MY + 120, 346, MY - 22); c.closePath(); c.fill(); c.fillStyle = '#fff'; c.fillRect(196, MY - 20, 120, 22); blush(c); }},
  {name: 'Piscadinha', draw: c => { dot(c, 256 - EX, EY, 20, 30); dot(c, 256 - EX - 6, EY - 10, 6, 7, '#fff'); stroke(c, 13); c.beginPath(); c.moveTo(256 + EX - 30, EY + 4); c.quadraticCurveTo(256 + EX, EY - 22, 256 + EX + 30, EY + 4); c.stroke(); smile(c, 100, 40); dot(c, 290, MY + 30, 16, 14, '#ff6b81'); }},
  {name: 'Óculos', draw: c => { c.fillStyle = INK; [-1, 1].forEach(s => { c.beginPath(); c.ellipse(256 + s * EX, EY + 4, 62, 42, 0, 0, 6.283); c.fill(); }); c.fillRect(256 - 40, EY - 14, 80, 14); c.globalAlpha = .5; dot(c, 256 - EX - 22, EY - 10, 14, 8, '#fff'); dot(c, 256 + EX - 22, EY - 10, 14, 8, '#fff'); c.globalAlpha = 1; stroke(c, 12); c.beginPath(); c.moveTo(210, MY + 6); c.quadraticCurveTo(270, MY + 40, 316, MY - 10); c.stroke(); }},
  {name: 'Apaixonado', draw: c => { heart(c, 256 - EX, EY, 34, '#ff3d5a'); heart(c, 256 + EX, EY, 34, '#ff3d5a'); smile(c, 90, 45); blush(c, .4); }},
  {name: 'Estrelado', draw: c => { star(c, 256 - EX, EY, 44, '#ffd23f'); star(c, 256 + EX, EY, 44, '#ffd23f'); stroke(c, 6); [-1, 1].forEach(s => { c.beginPath(); for (let i = 0; i < 10; i++){ const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? 20 : 44; c.lineTo(256 + s * EX + Math.cos(a) * rr, EY + Math.sin(a) * rr); } c.closePath(); c.stroke(); }); openMouth(c, 46, 40); }},
  {name: 'Surpreso', draw: c => { [-1, 1].forEach(s => { dot(c, 256 + s * EX, EY, 34, 38, '#fff'); stroke(c, 8); c.beginPath(); c.ellipse(256 + s * EX, EY, 34, 38, 0, 0, 6.283); c.stroke(); dot(c, 256 + s * EX, EY + 4, 14, 16); }); brows(c, -.6, EY - 75); dot(c, 256, MY + 10, 28, 36); }},
  {name: 'Bravo', draw: c => { eyes(c, 20, 24); brows(c, 1.2); stroke(c, 13); c.beginPath(); c.moveTo(196, MY + 26); c.quadraticCurveTo(256, MY - 20, 316, MY + 26); c.stroke(); }},
  {name: 'Sonolento', draw: c => { stroke(c, 12); [-1, 1].forEach(s => { c.beginPath(); c.moveTo(256 + s * EX - 34, EY + 6); c.quadraticCurveTo(256 + s * EX, EY + 30, 256 + s * EX + 34, EY + 6); c.stroke(); }); dot(c, 256, MY + 12, 18, 14); c.fillStyle = '#4cc9f0'; c.font = 'bold 60px sans-serif'; c.fillText('z', 380, 120); c.font = 'bold 42px sans-serif'; c.fillText('z', 430, 80); }},
  {name: 'Gatinho', draw: c => { eyes(c, 18, 30); stroke(c, 10); c.beginPath(); c.moveTo(206, MY - 6); c.quadraticCurveTo(231, MY + 30, 256, MY - 6); c.quadraticCurveTo(281, MY + 30, 306, MY - 6); c.stroke(); dot(c, 256, MY - 30, 16, 11, '#ff8fab'); stroke(c, 6); [-1, 1].forEach(s => [-14, 6].forEach(o => { c.beginPath(); c.moveTo(256 + s * 80, MY - 20 + o); c.lineTo(256 + s * 170, MY - 34 + o * 1.8); c.stroke(); })); }},
  {name: 'Robô', draw: c => { c.fillStyle = INK; [-1, 1].forEach(s => c.fillRect(256 + s * EX - 34, EY - 24, 68, 48)); c.fillStyle = '#4cc9f0'; [-1, 1].forEach(s => c.fillRect(256 + s * EX - 22, EY - 12, 44, 24)); stroke(c, 8); c.strokeRect(186, MY - 20, 140, 50); c.beginPath(); for (let i = 1; i < 5; i++){ c.moveTo(186 + i * 28, MY - 20); c.lineTo(186 + i * 28, MY + 30); } c.stroke(); }},
  {name: 'Bigode', draw: c => { eyes(c, 18, 26); c.fillStyle = '#3a2412'; c.beginPath(); c.moveTo(256, MY - 30); c.bezierCurveTo(200, MY - 70, 140, MY - 10, 150, MY - 30); c.bezierCurveTo(170, MY + 10, 230, MY + 4, 256, MY - 14); c.bezierCurveTo(282, MY + 4, 342, MY + 10, 362, MY - 30); c.bezierCurveTo(372, MY - 10, 312, MY - 70, 256, MY - 30); c.fill(); stroke(c, 10); c.beginPath(); c.moveTo(232, MY + 26); c.quadraticCurveTo(256, MY + 40, 280, MY + 26); c.stroke(); }},
  {name: 'Linguinha', draw: c => { eyes(c, 20, 30); stroke(c, 13); c.beginPath(); c.moveTo(186, MY); c.quadraticCurveTo(256, MY + 50, 326, MY); c.stroke(); c.fillStyle = '#ff6b81'; c.beginPath(); c.ellipse(276, MY + 40, 28, 36, .2, 0, 6.283); c.fill(); stroke(c, 8); c.stroke(); }},
  {name: 'Sardas', draw: c => { eyes(c, 18, 26); smile(c, 90, 36, 11); blush(c, .3); [[150, 290], [175, 270], [180, 305], [362, 290], [337, 270], [332, 305]].forEach(([x, y]) => dot(c, x, y, 6, 6, '#a0522d')); }},
  {name: 'Nerd', draw: c => { stroke(c, 10); [-1, 1].forEach(s => { c.beginPath(); c.arc(256 + s * EX, EY, 52, 0, 6.283); c.stroke(); dot(c, 256 + s * EX, EY + 4, 14, 18); }); c.beginPath(); c.moveTo(256 - 40, EY); c.lineTo(256 + 40, EY); c.stroke(); smile(c, 90, 30, 10); c.fillStyle = '#fff'; c.fillRect(236, MY + 2, 40, 30); stroke(c, 6); c.strokeRect(236, MY + 2, 40, 30); c.beginPath(); c.moveTo(256, MY + 2); c.lineTo(256, MY + 32); c.stroke(); }},
  {name: 'Ninja', draw: c => { c.fillStyle = '#1b1233'; c.fillRect(0, EY - 55, 512, 110); [-1, 1].forEach(s => { dot(c, 256 + s * EX, EY, 40, 22, '#fff'); dot(c, 256 + s * EX, EY, 14, 16); }); brows(c, .9, EY - 30); stroke(c, 10); c.beginPath(); c.moveTo(226, MY + 10); c.lineTo(286, MY + 10); c.stroke(); }},
  {name: 'Palhaço', draw: c => { [-1, 1].forEach(s => { c.globalAlpha = .9; star(c, 256 + s * EX, EY, 58, '#4cc9f0'); c.globalAlpha = 1; dot(c, 256 + s * EX, EY, 18, 26); }); dot(c, 256, 290, 40, 40, '#ff3d5a'); dot(c, 244, 278, 12, 10, '#fff'); c.fillStyle = '#ff3d5a'; c.beginPath(); c.moveTo(150, MY - 10); c.quadraticCurveTo(256, MY + 110, 362, MY - 10); c.quadraticCurveTo(256, MY + 40, 150, MY - 10); c.fill(); }},
  {name: 'Pirata', draw: c => { dot(c, 256 - EX, EY, 20, 30); dot(c, 256 - EX - 6, EY - 10, 6, 8, '#fff'); c.fillStyle = INK; c.beginPath(); c.ellipse(256 + EX, EY + 4, 46, 40, 0, 0, 6.283); c.fill(); stroke(c, 10); c.beginPath(); c.moveTo(60, 70); c.lineTo(470, 300); c.stroke(); stroke(c, 12); c.beginPath(); c.moveTo(200, MY + 14); c.quadraticCurveTo(250, MY + 40, 310, MY); c.stroke(); dot(c, 230, MY + 18, 8, 10, '#ffd23f'); }},
  {name: 'Fofo', draw: c => { [-1, 1].forEach(s => { dot(c, 256 + s * EX, EY + 10, 30, 34); dot(c, 256 + s * EX - 10, EY - 2, 11, 12, '#fff'); dot(c, 256 + s * EX + 10, EY + 22, 5, 5, '#fff'); }); stroke(c, 9); c.beginPath(); c.moveTo(236, MY - 4); c.quadraticCurveTo(246, MY + 12, 256, MY - 2); c.quadraticCurveTo(266, MY + 12, 276, MY - 4); c.stroke(); blush(c, .5); }},
  {name: 'Determinado', draw: c => { eyes(c, 18, 22); brows(c, .7, EY - 50); stroke(c, 12); c.beginPath(); c.moveTo(206, MY + 6); c.lineTo(306, MY - 4); c.stroke(); c.fillStyle = '#fff'; c.beginPath(); c.moveTo(380, 150); c.lineTo(400, 110); c.lineTo(408, 160); c.fill(); }},
];

export function drawFace(ctx, look, size = 512){
  ctx.clearRect(0, 0, size, size);
  if (look.face === 'custom' && look.customImg){ ctx.drawImage(look.customImg, 0, 0, size, size); return; }
  ctx.save(); ctx.scale(size / 512, size / 512);
  (FACES[look.face] || FACES[0]).draw(ctx);
  ctx.restore();
}

const pick = a => a[Math.random() * a.length | 0];
const ri = n => Math.random() * n | 0;
export function defaultLook(i){
  return i === 0
    ? {face: 0, hair: 1, hairColor: 1, skin: 0, top: 0, topPat: 0, top2: 9, bottom: 0, bottomColor: 13, shoe: 9, acc: 0, customData: null}
    : {face: 3, hair: 3, hairColor: 3, skin: 2, top: 6, topPat: 1, top2: 9, bottom: 1, bottomColor: 10, shoe: 0, acc: 0, customData: null};
}
export function randomLook(){
  return {face: ri(FACES.length), hair: ri(HAIRS.length), hairColor: ri(HAIR_COLORS.length), skin: ri(7), top: ri(COLORS.length), topPat: ri(TOP_PATS.length),
    top2: ri(COLORS.length), bottom: ri(BOTTOMS.length), bottomColor: ri(COLORS.length), shoe: ri(COLORS.length), acc: Math.random() < .5 ? 0 : 1 + ri(ACCS.length - 1), customData: null};
}
export function loadLook(i){
  try{ const s = localStorage.getItem('sportec.look.' + i); if (s) return Object.assign(defaultLook(i), JSON.parse(s)); }catch(e){}
  return defaultLook(i);
}
export function saveLook(i, look){
  try{ const o = Object.assign({}, look); delete o.customImg; localStorage.setItem('sportec.look.' + i, JSON.stringify(o)); }catch(e){}
}
