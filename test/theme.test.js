import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeHex,inkFor,readableOnDark,luminance,PRESETS,markSvg} from '../src/theme.js';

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
  const svg=markSvg({color:'#ff0000'});
  assert.match(svg,/^<svg xmlns/);assert.match(svg,/stroke="#ff0000"/);
});
