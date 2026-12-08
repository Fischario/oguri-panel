// Minimal operational messages. Keep raw diagnostics out of the primary UI.
// The History tab remains available for per-account details.
const has=(value,re)=>re.test(String(value||''));
// Anything that names the backend (hosting, database, internal services,
// credentials, env vars) never reaches the screen.
const INTERNAL=/supabase|northflank|vercel|github|worker|\bSQL\b|\bRPC\b|PGRST|postgres|banco de dados|database|heartbeat|OGURI_[A-Z_]+|criptograf|token|auth.key|api\/|cofre|vault|backend/i;
export const INTERNAL_MESSAGE='Falha interna temporária';
export function hideInternals(value){
  const raw=String(value??'');
  return INTERNAL.test(raw)?INTERNAL_MESSAGE:raw;
}
export function shortPhase(value,max=68){
  const raw=String(value??'').replace(/\s+/g,' ').trim();
  if(!raw)return '';
  if(has(raw,/hist[oó]rico seguro|hist[oó]rico.*n[aã]o.*dispon[ií]vel|checkpoint/i))
    return 'Sem registro anterior';
  if(has(raw,/HTTP\s*403|acesso recusado|forbidden/i))return 'Acesso recusado (403)';
  if(has(raw,/HTTP\s*429|rate limit/i))return 'Limite temporário (429)';
  if(has(raw,/timeout|timed out|tempo limite/i))return 'Tempo esgotado';
  if(INTERNAL.test(raw))return 'Não foi possível continuar';
  return raw.length<=max?raw:raw.slice(0,Math.max(3,max-1)).trimEnd()+'…';
}
export function dailyUiState({scheduler={},job=null,issues=[],factoryRecovery={},factoryActive=false,
  factoryPaused=false,restartWaiting=false,restartBusy=false,restartCommandError=false}={}){
  const state=scheduler.state||'ready';
  const cycle=scheduler.cycleStatus;
  const blocked=Array.isArray(issues)&&issues.length>0;
  if(restartBusy)return {title:'Enviando pedido',label:'AGUARDE',detail:'',tone:'normal'};
  if(restartWaiting)return {
    title:'Reiniciando',label:'NA FILA',detail:state==='restart-stopping'?'Encerrando etapa atual':
      state==='restart-blocked'?'Aguardando liberação':'Preparando execução',tone:'normal'};
  if(restartCommandError)return {title:'Reinício indisponível',label:'FALHA',detail:'Tente novamente',tone:'error'};
  // Nothing published yet (no worker for this user, or just signed in).
  if(scheduler.enabled===undefined)return {title:'Aguardando conexão',label:'OFFLINE',detail:'',tone:'normal'};
  if(!scheduler.enabled)return {title:'Rotina desativada',label:'PAUSADA',detail:'',tone:'normal'};
  if(factoryRecovery.status==='failed')return {title:'Pausado',label:'ATENÇÃO',detail:'Factory indisponível',tone:'error'};
  if(factoryRecovery.status==='recovering')return {title:'Aguardando',label:'NA FILA',detail:'Factory em andamento',tone:'normal'};
  if(job?.status==='running'||state==='running'&&job?.status==='queued')
    return {title:'Executando',label:'ATIVO',detail:shortPhase(job?.progress?.phase||'Processando conta'),tone:'normal'};
  if(job?.status==='cancelling')return {title:'Parando',label:'AGUARDE',detail:'Encerrando etapa atual',tone:'normal'};
  if(job?.status==='paused'||cycle==='paused')return {title:'Pausado',label:'NA FILA',detail:'Aguardando Factory',tone:'normal'};
  if(state==='exhausted')return {title:'Tentativas esgotadas',label:'PAUSADO',
    detail:'Toque em Reiniciar',tone:'error'};
  if(state==='cooldown')return {title:'Em pausa',label:'PAUSADO',
    detail:scheduler.nextRetryAt?`Retoma ${new Date(scheduler.nextRetryAt).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}`:'Nova tentativa em breve',tone:'normal'};
  if(job?.status==='failed')return {title:'Falha na execução',label:'FALHA',
    detail:shortPhase(job.error||scheduler.reason||'Toque em Reiniciar'),tone:'error'};
  if(['done','partial','skipped'].includes(cycle)||['done','partial','skipped'].includes(job?.status))
    return {title:cycle==='partial'||job?.status==='partial'?'Concluído parcialmente':'Concluído',
      label:'FINALIZADO',detail:'',tone:'normal'};
  if(blocked||state==='blocked'||factoryActive)return {title:'Aguardando',label:'NA FILA',
    detail:factoryActive?'Factory em andamento':
      has(issues.join(' '),/n[aã]o h[aá] contas|nenhuma conta/i)?'Sem contas ativas':
      has(issues.join(' '),/vers[aã]o/i)?'Atualizando jogo':
      'Rotina indisponível',tone:'normal'};
  if(factoryPaused)return {title:'Aguardando',label:'PRONTO',detail:'Factory em pausa',tone:'normal'};
  return {title:'Aguardando',label:'PRONTO',detail:'Próximo ciclo automático',tone:'normal'};
}
