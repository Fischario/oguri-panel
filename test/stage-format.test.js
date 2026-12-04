import test from 'node:test';
import assert from 'node:assert/strict';
import {stageText,stageTone,hiddenStage,teamRankUp,TEAM_RANK_LOCK} from '../src/stage-format.js';

test('team-rank lock on Daily Race / Guild reads as a normal state, never an error',()=>{
 assert.equal(stageText('Daily Race','INDISPONÍVEL · DAILY_RACE/INDEX · API 205'),TEAM_RANK_LOCK);
 assert.equal(stageText('Guilda','VERIFICAÇÃO DA GUILDA FALHOU · API 205 · ACESSO NÃO CONFIRMADO'),TEAM_RANK_LOCK);
 assert.equal(stageText('Daily Race','BLOQUEADA · HISTÓRIA PRINCIPAL PENDENTE'),'BLOQUEADA · HISTÓRIA PRINCIPAL PENDENTE');
 assert.equal(stageText('Presentes','API 205'),'API 205','only the two locked features');
 assert.equal(stageTone('LIBERA COM TEAM RANK MAIOR · ATUAL F'),'info');
 assert.equal(stageTone('2 CORRIDAS · LIBERA COM TEAM RANK MAIOR · ATUAL F'),'info');
 assert.equal(hiddenStage('ATENÇÃO','Diagnóstico 205'),true);
});
test('team rank progress is highlighted; nothing to change is neutral',()=>{
 assert.equal(stageTone('SUBIU F → D1 · 40.558 pts'),'up');
 assert.equal(stageTone('TIME ATUALIZADO (CONFIRMADO NA LEITURA) · D1 (40.558 pts)'),'up');
 assert.equal(stageTone('RANK F (2.261 pts) · JÁ NO MÁXIMO COM AS VETERANS ATUAIS'),'info');
 assert.equal(stageTone('NÃO CONFIRMADO · API 501 · F (2.261 pts)'),'err');
 assert.equal(teamRankUp({sections:{DAILIES:{'Team Rank':'SUBIU F → D1 · 40.558 pts'}}}),'F → D1');
 assert.equal(teamRankUp({sections:{DAILIES:{'Team Rank':'TIME ATUALIZADO · E1 (10.584 pts)'}}}),'→ E1');
 assert.equal(teamRankUp({sections:{DAILIES:{'Team Rank':'RANK F (2.261 pts) · JÁ NO MÁXIMO COM AS VETERANS ATUAIS'}}}),'');
});
