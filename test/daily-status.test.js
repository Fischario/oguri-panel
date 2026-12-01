import test from 'node:test';
import assert from 'node:assert/strict';
import {dailyUiState,shortPhase} from '../src/daily-status.js';

test('No history / old fallback is one neutral short phrase',()=>{
 assert.equal(shortPhase('Não foi possível reiniciar: o histórico seguro deste ciclo não está mais disponível.'),'Sem registro anterior');
 assert.equal(shortPhase('Checkpoint Supabase não confirmado; operação no jogo bloqueada.'),'Sem registro anterior');
});
test('No status should display internal provider details',()=>{
 const msg=shortPhase('Supabase worker auth_token invalid & endpoint failed');
 assert.equal(msg,'Não foi possível continuar');
 assert.ok(msg.length<30);
});
test('Exhausted retry renders a single concise actionable line',()=>{
 const u=dailyUiState({scheduler:{enabled:true,state:'exhausted',reason:'Não foi possível reiniciar: o histórico seguro deste ciclo não está mais disponível.'},job:{status:'failed',error:'HTTP 403 em account/index'}});
 assert.deepEqual(u,{title:'Tentativas esgotadas',label:'PAUSADO',detail:'Toque em Reiniciar',tone:'error'});
});
test('Failed request never repeats the old error',()=>{
 const u=dailyUiState({scheduler:{enabled:true,state:'exhausted'},restartCommandError:true});
 assert.equal(u.title,'Reinício indisponível');
 assert.equal(u.detail,'Tente novamente');
});
test('Pending restart is only one brief message',()=>{
 const u=dailyUiState({scheduler:{enabled:true,state:'restart-queued'},restartWaiting:true});
 assert.equal(u.title,'Reiniciando');assert.equal(u.detail,'Preparando execução');
});
test('Running state has only current phase',()=>{
 const u=dailyUiState({scheduler:{enabled:true,state:'running'},job:{status:'running',progress:{phase:'Realizando Daily Race'}}});
 assert.equal(u.title,'Executando');assert.equal(u.detail,'Realizando Daily Race');
});
test('Factory state is concise',()=>{
 const u=dailyUiState({scheduler:{enabled:true,state:'blocked'},factoryActive:true});
 assert.equal(u.detail,'Factory em andamento');
});
test('Long fallback error is truncated',()=>{
 assert.ok(shortPhase('Erro desconhecido ' + 'u'.repeat(400),50).length<=50);
});
