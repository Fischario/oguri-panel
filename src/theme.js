// Theme engine: one accent colour drives the whole UI. The page stays dark;
// surfaces get a faint tint of the accent and details use it directly.
// `--accent` and `--accent-text` are registered with @property in styles.css,
// so changing them animates smoothly instead of jumping.

import {logoSvg} from './logo.js';

export const THEME_KEY = 'oguri-theme-v1';
export const DEFAULT_ACCENT = '#91b922';
export const PRESETS = [
  {name:'Oguri', hex:'#91b922'},
  {name:'Azul', hex:'#4d9fff'},
  {name:'Prata', hex:'#aebccb'},
  {name:'Ciano', hex:'#2ec5d3'},
  {name:'Âmbar', hex:'#f0b23a'},
  {name:'Laranja', hex:'#f28c28'},
  {name:'Vermelho', hex:'#ef5350'},
  {name:'Roxo', hex:'#8b7bff'},
];

export function normalizeHex(value){
  const v=String(value||'').trim().toLowerCase();
  if(/^#[0-9a-f]{6}$/.test(v))return v;
  if(/^#[0-9a-f]{3}$/.test(v))return '#'+[...v.slice(1)].map(c=>c+c).join('');
  return null;
}
function rgb(hex){const n=parseInt(hex.slice(1),16);return [n>>16&255,n>>8&255,n&255];}
const toHex=c=>'#'+c.map(x=>Math.round(Math.max(0,Math.min(255,x))).toString(16).padStart(2,'0')).join('');
export function luminance(hex){
  const [r,g,b]=rgb(hex).map(v=>{v/=255;return v<=0.03928?v/12.92:((v+0.055)/1.055)**2.4;});
  return 0.2126*r+0.7152*g+0.0722*b;
}
// Text on an accent-filled button: black or white, whichever reads better.
export function inkFor(hex){
  const L=luminance(hex);
  return (L+0.05)/0.05 >= 1.05/(L+0.05) ? '#0b0d10' : '#ffffff';
}
// Accent used for text/lines on the dark background: lifted towards white
// until it reaches ~4.5:1 against the page, so any picked colour stays legible.
export function readableOnDark(hex,bg='#0f1215'){
  const Lb=luminance(bg);let c=rgb(hex);
  for(let i=0;i<20;i++){
    const h=toHex(c);
    if((luminance(h)+0.05)/(Lb+0.05)>=4.5)return h;
    c=c.map(v=>v+(255-v)*0.12);
  }
  return toHex(c);
}

export function loadAccent(){
  try{return normalizeHex(localStorage.getItem(THEME_KEY))||DEFAULT_ACCENT;}catch{return DEFAULT_ACCENT;}
}
export function saveAccent(hex){try{localStorage.setItem(THEME_KEY,hex);}catch{}}

// HSL helpers for the hue bar in Ajustes (h 0-360, s/l 0-100).
export function hexToHsl(hex){
  const [r,g,b]=rgb(normalizeHex(hex)||DEFAULT_ACCENT).map(v=>v/255);
  const max=Math.max(r,g,b),min=Math.min(r,g,b),l=(max+min)/2,d=max-min;
  let h=0,s=0;
  if(d){
    s=d/(1-Math.abs(2*l-1));
    h=max===r?((g-b)/d)%6:max===g?(b-r)/d+2:(r-g)/d+4;
    h=(h*60+360)%360;
  }
  return {h,s:s*100,l:l*100};
}
export function hslToHex(h,s,l){
  s/=100;l/=100;
  const k=n=>(n+h/30)%12,a=s*Math.min(l,1-l);
  const f=n=>l-a*Math.max(-1,Math.min(k(n)-3,9-k(n),1));
  return toHex([f(0),f(8),f(4)].map(v=>v*255));
}
// Saturation/lightness the hue bar paints with: the current colour's, unless
// it is too grey or too dark/light to show a useful rainbow.
export function barTone(hex){
  const {s,l}=hexToHsl(hex);
  return s<25||l<22||l>82?{s:69,l:43}:{s,l};
}

let faviconTimer=null;
export function applyAccent(hex,{root=document.documentElement,persist=true}={}){
  const accent=normalizeHex(hex)||DEFAULT_ACCENT;
  root.style.setProperty('--accent',accent);
  root.style.setProperty('--accent-text',readableOnDark(accent));
  root.style.setProperty('--on-accent',inkFor(accent));
  if(persist)saveAccent(accent);
  // The tab icon follows the theme too (debounced: the picker fires per pixel).
  clearTimeout(faviconTimer);
  faviconTimer=setTimeout(()=>{
    const link=document.querySelector('link[rel="icon"]');
    if(link)link.href='data:image/svg+xml,'+encodeURIComponent(logoSvg({color:readableOnDark(accent),background:'#121519'}));
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content','#0f1215');
  },120);
  return accent;
}
