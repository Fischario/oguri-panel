import test from 'node:test';
import assert from 'node:assert/strict';
import {logoSvg} from '../src/logo.js';
import {normalizeHex,inkFor,readableOnDark,luminance,PRESETS,hexToHsl,hslToHex,barTone,DEFAULT_ACCENT} from '../src/theme.js';

test('hex input is normalized and garbage rejected',()=>{
  assert.equal(normalizeHex('#ABC'),'#aabbcc');
  assert.equal(normalizeHex(' #4D9FFF '),'#4d9fff');
  assert.equal(normalizeHex('red'),null);
  assert.equal(normalizeHex('#12345'),null);
});
test('button text picks the readable ink',()=>{
  assert.equal(inkFor('#f0b23a'),'#0b0d10');
  assert.equal(inkFor('#1a237e'),'#ffffff');
});
test('any picked colour is lifted to >= 4.5:1 on the dark base',()=>{
  const bg=luminance('#0f1215');
  for(const hex of ['#000000','#1a237e','#3b0a0a',...PRESETS.map(p=>p.hex)]){
    const c=readableOnDark(hex);
    assert.ok((luminance(c)+0.05)/(bg+0.05)>=4.5,`${hex} -> ${c}`);
  }
});
test('logo svg is self-contained and colourable',()=>{
  const svg=logoSvg({color:'#ff0000'});
  assert.match(svg,/^<svg xmlns/);assert.match(svg,/color="#ff0000"/);assert.match(svg,/fill="currentColor"/);
});
test('hsl round-trips and the default is Oguri green',()=>{
  assert.equal(DEFAULT_ACCENT,'#91b922');
  for(const hex of ['#91b922','#4d9fff','#ef5350','#8b7bff']){
    const {h,s,l}=hexToHsl(hex);
    const back=hslToHex(h,s,l);
    const diff=[1,3,5].map(i=>Math.abs(parseInt(back.slice(i,i+2),16)-parseInt(hex.slice(i,i+2),16)));
    assert.ok(Math.max(...diff)<=1,`${hex} -> ${back}`);
  }
  assert.deepEqual(barTone('#aebccb'),{s:69,l:43});
});
test('backend names never reach the screen',async()=>{
  const {hideInternals,shortPhase,INTERNAL_MESSAGE}=await import('../src/daily-status.js');
  for(const m of ['Supabase indisponível','worker reiniciado','PGRST202','defina OGURI_APP_VER','erro no banco de dados','heartbeat atrasado'])
    assert.equal(hideInternals(m),INTERNAL_MESSAGE,m);
  assert.equal(hideInternals('HTTP 403 em tool/start_session'),'HTTP 403 em tool/start_session');
  assert.equal(hideInternals('Corridas diárias'),'Corridas diárias');
  // The GAME server is real information (blocks, pending races), not backend.
  assert.equal(hideInternals('Bloqueio do servidor; causa ainda não confirmada.'),'Bloqueio do servidor; causa ainda não confirmada.');
  assert.equal(shortPhase('Supabase caiu'),'Não foi possível continuar');
});
