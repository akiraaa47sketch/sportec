/* Sportec — escolhe o modo: controle (celular com código), tela de código, ou jogo (computador). */
const PREFIX = 'cestamaluca-pp-';
const $ = id => document.getElementById(id);
const q = new URLSearchParams(location.search).get('c');
if (q) import('./controller.js').then(m => m.controller(q.toLowerCase(), PREFIX));
else if (matchMedia('(pointer:coarse)').matches && innerWidth < 900){
  $('join').hidden = false;
  $('goBtn').onclick = () => { const c = $('codeIn').value.trim().toLowerCase(); if (c.length >= 4) location.search = '?c=' + c; };
} else import('./game.js').then(m => m.host(PREFIX));
