import test from 'node:test';
import assert from 'node:assert/strict';
import {requestDailyRestart, getDailyRestartPending} from '../src/restart-commands.js';

test('reinício invoca RPC autenticada e aceita confirmação',async()=>{
  const calls=[];
  const db={rpc:async (name)=>{calls.push(name);return {data:true,error:null};}};
  assert.equal(await requestDailyRestart(db),true);
  assert.deepEqual(calls,['oguri_request_dailies_restart']);
});
test('reinício não retorna sucesso quando RPC nega o pedido',async()=>{
  const err={code:'42501',message:'not authorized'};
  const db={rpc:async()=>({data:null,error:err})};
  await assert.rejects(requestDailyRestart(db),e=>e===err);
});
test('reinício não retorna sucesso quando a RPC não confirma',async()=>{
  await assert.rejects(requestDailyRestart({rpc:async()=>({data:null,error:null})}),/não confirmado/i);
});
test('consulta do estado não modifica tabela e retorna pendência',async()=>{
  const calls=[];
  const db={rpc:async name=>{calls.push(name);return {data:true,error:null};}};
  assert.equal(await getDailyRestartPending(db),true);
  assert.deepEqual(calls,['oguri_dailies_restart_pending']);
});
test('consulta de pedido concluído libera botão',async()=>{
  const db={rpc:async()=>({data:false,error:null})};
  assert.equal(await getDailyRestartPending(db),false);
});
