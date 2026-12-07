// How each daily stage reads on screen. Daily Race and Guild stay locked
// (game answers API 205) until the account's team rank is high enough: that is
// normal progress, not a fault, so it is shown neutral, never as an error.
export const TEAM_RANK_LOCK='LIBERA COM TEAM RANK MAIOR';
const LOCK_STAGES=new Set(['Daily Race','Guilda']);

// Old records (before the worker named this state) still carry the raw code.
export function stageText(name,value){
  const v=String(value??'');
  if(LOCK_STAGES.has(name)&&/API 205/.test(v)&&!/HISTÓRIA/i.test(v))return TEAM_RANK_LOCK;
  return v;
}
// Stages that are pure diagnostics of that lock add nothing for the viewer.
export function hiddenStage(section,name){
  return section==='ATENÇÃO'&&name==='Diagnóstico 205';
}

// Tone (cell colour): up = team improved, info = normal state, ok/warn/err.
export function stageTone(value){
  const v=String(value||'');
  if(/^(SUBIU|TIME ATUALIZADO)/i.test(v))return 'up';
  if(/TEAM RANK MAIOR|JÁ NO MÁXIMO|TIME MANTIDO|^SEM TIME OU VETERANS$|^FALTAM \d+ · AMANHÃ$|^CORRIDA \d+ (PERDIDA|AGUARDA)|^APURAÇÃO SEMANAL|^FORA DO PERÍODO DE CORRIDAS|^EM APURAÇÃO$/i.test(v))return 'info';
  if(/FALH|ERRO|REJEIT|BLOQUEAD|INDISPON|NÃO CONFIRMAD/i.test(v))return 'err';
  if(/^(JÁ CONCLUÍD|JÁ INICIADA HOJE|CONCLUÍD|LIBERAD|NADA PENDENTE|JÁ ATIVO|TIME CORRIGIDO|CORRIDA ANTERIOR FECHADA|PREPARAÇÃO ANTERIOR · RETOMADA|\d+ LIDOS?|CORRIDA \d+ VENCIDA|PEDIDO|COMPRADO|COLETADA|INICIADA|CRIADA|\d+ (CORRIDA|RESGATAD|RECEBID|COMPRAD))/i.test(v))return 'ok';
  return 'warn';
}

// "F → D1" when this account's team rank went up in the run, else ''.
export function teamRankUp(record){
  const v=String(record?.sections?.DAILIES?.['Team Rank']||'');
  const m=/^SUBIU (.+?) · /.exec(v);
  if(m)return m[1];
  const t=/^TIME ATUALIZADO.*· ([A-Z]+\d?) \(/.exec(v);
  return t?`→ ${t[1]}`:'';
}
