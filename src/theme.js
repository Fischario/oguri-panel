// Theme engine: one accent colour drives the whole UI. The page stays dark;
// surfaces get a faint tint of the accent and details use it directly.
// `--accent` and `--accent-text` are registered with @property in styles.css,
// so changing them animates smoothly instead of jumping.

export const THEME_KEY = 'oguri-theme-v1';
export const DEFAULT_ACCENT = '#4d9fff';
export const PRESETS = [
  {name:'Azul', hex:'#4d9fff'},
  {name:'Prata', hex:'#aebccb'},
  {name:'Ciano', hex:'#2ec5d3'},
  {name:'Verde', hex:'#3fcf7f'},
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

export function markSvg({color='currentColor',stroke=2.4,background=null}={}){
  const bg=background?`<rect width="64" height="64" rx="14" fill="${background}"/>`:'';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${bg}`+
    `<path d="M51.5 14.5A26 26 0 1 1 30.5 6.1" stroke-width="${Math.max(1.6,stroke-0.8)}" opacity=".45"/>`+
    '<path d="M26.6 17.2C25.4 12.4 27.2 7.9 31.8 5.6C34.2 9.4 34.4 13.6 32.9 17.2"/>'+
    '<path d="M35.4 17.6C35.6 14 37.4 11 40.6 9.4C41.8 12.6 41.4 15.8 39.8 18.6"/>'+
    '<path d="M32.9 17.2C39.4 17.4 44 21.6 44.6 27.6C44.8 29.4 45.8 30.8 47.4 32.2C48 32.8 47.8 33.6 47 33.8L44.9 34.4C45.4 35.6 45.2 36.6 44.4 37.2C45 38.2 44.8 39.4 43.8 40.2C42.4 41.2 40.2 41.2 38.4 40.8L37 47"/>'+
    '<path d="M43.2 23.4C38.8 23 35.4 25.6 34 30"/>'+
    '<path d="M26.6 17.2C18.6 19.4 14.2 26.6 13.6 36C13.2 42.6 11.2 48.4 6.8 53.4"/>'+
    '<path d="M31.2 24.4C25.8 29 24.6 36.2 25.4 43C26 48.4 23.6 53.2 18.8 57"/>'+
    '</svg>';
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
    if(link)link.href='data:image/svg+xml,'+encodeURIComponent(markSvg({color:readableOnDark(accent),stroke:3.4,background:'#121519'}));
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content','#0f1215');
  },120);
  return accent;
}
