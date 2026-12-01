import {createClient} from '@supabase/supabase-js';
import {requestDailyRestart, getDailyRestartPending} from './restart-commands.js';
import {dailyUiState, shortPhase} from './daily-status.js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_PUBLIC_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const db = SUPABASE_URL && SUPABASE_PUBLIC_KEY
  ? createClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY, {auth:{persistSession:true,autoRefreshToken:true}})
  : null;
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const safe = v => String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Text from operational events is converted into short, user-facing statuses.
// Raw diagnostics remain in the data source and are never rendered in the companion UI.
function friendlyMessage(value, fallback='Aguardando novidades…') {
  const raw=String(value??'').trim();
  if (!raw) return fallback;
  if (/\b(?:HTTP\s*403|acesso recusado|forbidden)\b/i.test(raw)) return 'Acesso temporariamente indisponível (403).';
  if (/\b(?:HTTP\s*429|rate.limit|too many requests)\b/i.test(raw)) return 'Muitas tentativas seguidas. A próxima tentativa será feita mais tarde.';
  if (/\bHTTP\s*5\d\d\b/i.test(raw)) return 'O serviço está temporariamente indisponível.';
  if (/\b(?:timeout|timed out|tempo limite)\b/i.test(raw)) return 'A resposta demorou mais que o esperado.';
  if (/\b(?:checkpoint|snapshot|persist(?:ência|encia)|salvando estado)\b/i.test(raw)) return 'Salvando progresso…';
  if (/\b(?:steam|desvincul|vincul|datalink|data link)\b/i.test(raw)) return 'Atualizando vínculo da conta…';
  if (/\b(?:n[oã]o foi poss[ií]vel|erro|falha|failed|bloquead|interromp)\b/i.test(raw)
       && /\b(?:worker|supabase|northflank|vercel|github|criptograf|encrypt|vault|token|API|SQL|DPAPI|auth.key|resource.version|app.version|client.version|tool\/|account\/|pre.signup|bootstrap|request|response|endpoint|stack|trace)\b/i.test(raw))
    return 'Não foi possível concluir esta etapa. Veja o status da execução.';
  if (/\b(?:supabase|northflank|vercel|github|criptograf|encrypt|vault|token|worker|SQL|DPAPI|auth.key|resource.version|app.version|client.version|bootstrap|endpoint|stack|trace|tool\/|account\/|pre.signup|https?:\/\/)\b/i.test(raw))
    return 'Atualizando andamento…';
  return raw.length>230?raw.slice(0,227)+'…':raw;
}
const friendly = v => safe(friendlyMessage(v));
const preview=false;
const state={accounts:[],meta:{},jobs:[],last:null,running:null,readiness:{},server:{},carats:{totalEarned:0,ratePerMinute:0},scheduler:{},selected:null,view:'overview'};
let toastTimeout=null,caratTarget=0,caratVisible=null,caratTimer=null,account=null,latestHeartbeat=null,loading=false;
let factoryRuns=[],factoryAvailable=false,factoryBusy=false,factoryStartChanged=false;
let restartBusy=false,restartQueued=false,restartCommandError=false;
// The user's choice is not displayed as applied until the worker publishes
// the updated account state. A pending command survives a page reload, but
// expires visibly instead of leaving a disabled switch forever.
const ACCOUNT_PENDING_KEY='oguri-daily-switch-pending-v2';
function loadAccountTogglePending(){
 try {
   const raw=JSON.parse(sessionStorage.getItem(ACCOUNT_PENDING_KEY)||'[]');
   const cutoff=Date.now()-90000;
   return new Map((Array.isArray(raw)?raw:[]).filter(([id,v])=>
     /^\d{6,20}$/.test(String(id)) && typeof v?.desired==='boolean' &&
     Number(v.at)>cutoff && Number(v.at)<=Date.now()));
 }catch{return new Map();}
}
const pendingAccountToggles=loadAccountTogglePending();
function persistAccountTogglePending(){
 try {sessionStorage.setItem(ACCOUNT_PENDING_KEY,JSON.stringify([...pendingAccountToggles]));}catch{}
}

function toast(message){const node=$('#toast');node.textContent=friendlyMessage(message);node.classList.add('show');clearTimeout(toastTimeout);toastTimeout=setTimeout(()=>node.classList.remove('show'),5000);}
const fmtTime=d=>d?new Date(d).toLocaleString('pt-BR'):'—';
const shortTime=d=>d?new Date(d).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}):'—';
const statusLabel=s=>({done:'Concluída',partial:'Parcial',failed:'Falha',interrupted:'Interrompida',running:'Executando',queued:'Na fila',cancelling:'Parando',skipped:'Ignorada',paused:'Pausada',pending:'Aguardando',blocked:'Indisponível',exhausted:'Pausada',cooldown:'Em pausa'}[s]||s||'Pendente');
const badge=status=>`<span class="badge ${safe(status)}">${safe(statusLabel(status))}</span>`;
const terminal=status=>['done','partial','failed','interrupted','skipped'].includes(status);
function current(){return state.jobs.find(j=>j.id===state.running)||state.last||state.jobs[0]||null;}
function stageMarkup(record){const sections=record?.sections||{};const rows=[];for(const [section,items]of Object.entries(sections))for(const [name,value]of Object.entries(items||{}))rows.push(`<div class="mini-step"><span>${friendly(section)} · ${friendly(name)}</span><strong>${friendly(typeof value==='object'?'Detalhes registrados.':value)}</strong></div>`);return rows.join('')||'<span class="muted">Aguardando dados das etapas.</span>';}
function accountRow(record){return `<div class="account-row"><div class="account-top"><div><strong>${safe(record.index)}/${safe(record.total)} · ${safe(record.label)}</strong><br><small class="muted">${friendly(record.phase||'Aguardando')}</small></div>${badge(record.status)}</div><details><summary>Abrir etapas e saldos</summary><div class="step-grid">${stageMarkup(record)}</div></details></div>`;}
function setCarats(data,first=false){
 state.carats=data||state.carats;
 const target=Math.max(0,Math.floor(Number(state.carats.totalEarned)||0));
 $('#caratRate').textContent=`+${Number(state.carats.ratePerMinute||0).toLocaleString('pt-BR',{maximumFractionDigits:1})}/min`;
 caratTarget=target;
 if(first||caratVisible===null||target<caratVisible||matchMedia('(prefers-reduced-motion: reduce)').matches){
   caratVisible=target;$('#caratCount').textContent=caratVisible.toLocaleString('pt-BR');return;
 }
 if(caratTimer)return;
 caratTimer=setInterval(()=>{
   if(caratVisible===caratTarget){clearInterval(caratTimer);caratTimer=null;return;}
   // Exactly one Carat credited per animation tick, never an artificial +30 jump.
   caratVisible++;
   $('#caratCount').textContent=caratVisible.toLocaleString('pt-BR');
   if(caratVisible%3===0){const icon=$('#caratIcon');icon.classList.remove('bounce');void icon.offsetWidth;icon.classList.add('bounce');}
 },26);
}
function view(name){
 state.view=name;
 $$('.view').forEach(e=>e.classList.toggle('visible',e.id===`view-${name}`));
 $$('.nav').forEach(e=>{const active=e.dataset.view===name;e.classList.toggle('active',active);if(active)e.setAttribute('aria-current','page');else e.removeAttribute('aria-current');});
 const labels={overview:'PAINEL',accounts:'CONTAS',factory:'FACTORY',runs:'HISTÓRICO',logs:'ATIVIDADE',settings:'PREFERÊNCIAS'};
 $('#currentViewName').textContent=labels[name]||'PAINEL';
 if(name==='runs'||name==='logs')renderHistory();
 if(name==='factory')void refreshFactory();
 window.scrollTo?.({top:0,behavior:'instant'});
}
function renderOverview(){
 const job=state.running?state.jobs.find(j=>j.id===state.running):
   state.scheduler.jobId?state.jobs.find(j=>j.id===state.scheduler.jobId):null;
 const accounts=job?.accounts||[],total=job?.progress?.total||state.accounts.filter(a=>a.enabled).length;
 const completed=accounts.filter(a=>a.status==='done').length;
 const problem=accounts.filter(a=>['failed','partial','interrupted'].includes(a.status)).length;
 const processed=accounts.filter(a=>terminal(a.status)).length;
 $('#countAccounts').textContent=state.accounts.filter(a=>a.enabled).length.toLocaleString('pt-BR');
 $('#countGood').textContent=completed.toLocaleString('pt-BR');
 $('#countProcessed').textContent=total?`${processed}/${total}`:processed;
 $('#countFailed').textContent=problem.toLocaleString('pt-BR');

 // One status, one short detail. Do not repeat errors across the banner,
 // progress text and restart hint. Details belong in the History tab.
 const issues=state.readiness.blockedReasons||[];
 const restartWaiting=restartQueued||!!state.scheduler.restartPending;
 const restartButton=$('#restartDailies');
 restartButton.disabled=restartBusy||restartWaiting||!state.scheduler.enabled;
 $('#restartButtonLabel').textContent=restartBusy?'Enviando…':restartWaiting?'Solicitado':'Reiniciar';
 restartButton.classList.toggle('requested',restartWaiting);
 $('#restartHint').textContent='';
 const guard=$('#runGuard');guard.hidden=true;guard.textContent='';
 $('#nextReset').textContent=`PRÓXIMO CICLO · ${state.scheduler.resetTime||'12:00'}`;
 document.querySelector('.auto-status')?.classList.toggle('blocked',
   !state.scheduler.enabled||issues.length>0||['cooldown','exhausted'].includes(state.scheduler.state));
 const factoryRecovery=state.readiness.factoryRecovery||{};
 const queuedFactory=factoryRuns.find(j=>['pending','running'].includes(j.status));
 const u=dailyUiState({scheduler:state.scheduler,job,issues,factoryRecovery,
   factoryActive:queuedFactory?.status==='running',factoryPaused:factoryIsPaused(queuedFactory),
   restartWaiting,restartBusy,restartCommandError});
 $('#runStatus').textContent=u.title;
 $('#jobLabel').textContent=u.label;
 const progress=Number(job?.progress?.percent||0);
 const percent=total?Math.min(100,Math.round(((processed+(state.running?progress/100:0))/total)*100)):0;
 $('#progressBar').style.width=`${percent}%`;
 $('#progressPercent').textContent=`${percent}%`;
 $('#progressPhase').textContent=u.detail;
 $('#progressPhase').classList.toggle('phase-error',u.tone==='error');
 $('#progressPhase').title='';
 $('#overviewAccounts').innerHTML=accounts.length?accounts.map(a=>`<div class="account-mini" data-account-index="${safe(a.index)}"><div><div class="name">${safe(a.label||'Conta')}</div><div class="phase-mini">${safe(shortPhase(a.phase||a.status,54))}</div></div><span class="status ${safe(a.status)}">${safe(statusLabel(a.status))}</span><button class="more" type="button" aria-label="Detalhes da conta">⌄</button><div class="account-mini-details">${stageMarkup(a)}</div></div>`).join(''):
   '<p class="empty">Nenhuma conta processada.</p>';
 $('#health').textContent=state.readiness.readyForDailies?'● Pronto':'● Indisponível';
 $('#health').classList.toggle('good',!!state.readiness.readyForDailies);
 const history=state.jobs.flatMap(j=>(j.accounts||[]).filter(a=>terminal(a.status)).map(a=>({j,a}))).slice(0,5);
 $('#miniHistory').innerHTML=history.length?history.map(({j,a})=>{
   const value=a.sections?.SALDO?.CARATS||'',delta=/\(\+(\d[\d.]*)\)/.exec(value);
   const gain=delta?`+${safe(delta[1])}`:'—';
   return `<div class="entry"><i class="bullet ${safe(a.status)}"></i><time>${safe(shortTime(j.completedAt||j.startedAt))}</time><span>${safe(a.label)} — ${safe(statusLabel(a.status))}</span><span class="delta">${gain}</span></div>`;
 }).join(''):'<p class="empty">Sem atividades recentes.</p>';
}
function renderAccounts(){
 const term=$('#accountFilter').value.trim().toLowerCase();
 const list=state.accounts.filter(a=>String(a.label||'').toLowerCase().includes(term)||String(a.trainer_id||'').includes(term));
 $('#accountCount').textContent=`${list.length} / ${state.accounts.length} contas`;
 $('#accountsList').innerHTML=list.length?list.map(a=>{
   const pending=pendingAccountToggles.has(String(a.trainer_id));
   // The switch always reflects the LAST CONFIRMED state, never an optimistic
   // local state that disappears on refresh.
   const enabled=!!a.enabled,available=a.available!==false;
   return `<div class="account-row account-managed ${enabled?'':'account-disabled'}"><div class="account-top"><div><strong>${safe(a.label)}</strong><br><small class="muted">Trainer ${safe(a.trainer_id)}</small></div><div class="account-actions"><span class="account-state">${!available?'Pendente':pending?'Na fila':enabled?'Ativa':'Inativa'}</span><label class="account-switch"><input class="account-toggle" type="checkbox" role="switch" data-trainer-id="${safe(a.trainer_id)}" ${enabled?'checked':''} ${pending||!available?'disabled':''} aria-label="${enabled?'Desativar':'Ativar'} ${safe(a.label)}"><span class="account-switch-track" aria-hidden="true"></span></label></div></div></div>`;
 }).join(''):'<p class="empty">Nenhuma conta encontrada.</p>';
}
function clearExpiredAccountToggles(){
 let changed=false;
 for(const [id,entry] of pendingAccountToggles){
   if(Date.now()-entry.at>90000){pendingAccountToggles.delete(id);changed=true;}
 }
 if(changed){persistAccountTogglePending();renderAccounts();}
}
async function toggleAccount(event){
 const element=event.target.closest('.account-toggle');
 if(!element||!account||!db)return;
 const trainerId=element.dataset.trainerId;
 const row=state.accounts.find(a=>String(a.trainer_id)===trainerId);
 if(!row||row.available===false||pendingAccountToggles.has(trainerId)){renderAccounts();return;}
 const enabled=element.checked;
 const entry={desired:enabled,at:Date.now()};
 pendingAccountToggles.set(trainerId,entry);
 persistAccountTogglePending();
 renderAccounts();
 try{
   const {error}=await db.rpc('oguri_set_account_daily_enabled',{
     p_trainer_id:trainerId,p_enabled:enabled
   });
   if(error)throw error;
   // The monitor snapshot is authoritative; 'Na fila' is not a claim that
   // the switch has already changed in the game/worker.
   await refresh();
 }catch(error){
   if(pendingAccountToggles.get(trainerId)===entry)pendingAccountToggles.delete(trainerId);
   persistAccountTogglePending();
   console.warn('[OGURI] Falha ao alterar conta:',String(error?.code||error?.message||'').slice(0,110));
   toast('Não foi possível alterar a conta.');
   renderAccounts();
 }
}

function renderHistory(){
 if(!state.selected||!state.jobs.some(j=>j.id===state.selected))state.selected=state.jobs[0]?.id||null;
 $('#jobList').innerHTML=state.jobs.length?state.jobs.map(j=>`<button class="job-item ${j.id===state.selected?'active':''}" data-job="${safe(j.id)}"><strong>${safe(fmtTime(j.createdAt))}</strong><small>${j.kind==='factory'?'Factory':'Dailies'} · ${safe(j.accounts?.length||0)} contas</small>${badge(j.status)}</button>`).join(''):'<p class="empty">Nenhuma execução registrada.</p>';
 const job=state.jobs.find(j=>j.id===state.selected);
 $('#jobDetails').innerHTML=job?`<h3>Dailies · ${safe(fmtTime(job.startedAt))}</h3><p class="muted">${safe(statusLabel(job.status))} ${job.error?'· '+safe(shortPhase(job.error,70)):''}</p><div class="account-stack">${(job.accounts||[]).map(accountRow).join('')||'<p class="empty">Nenhuma etapa.</p>'}</div>`:'<p class="empty">Selecione uma execução para ver detalhes.</p>';
 $('#logOutput').textContent=job?.logs?.length?[...new Set(job.logs.slice(-80).map(log=>`[${shortTime(log.at)}] ${shortPhase(friendlyMessage(log.text),75)}`))].join('\n'):'Sem atividades.';
}
function renderSettings(){
 const enabled=!!state.scheduler.enabled, ready=!!state.readiness.readyForDailies;
 $('#writeSetting').textContent=ready?'Disponível':state.running?'Em andamento':'Aguardando';
 $('#scheduleSetting').textContent=enabled?`${state.scheduler.resetTime||'12:00'} · todos os dias`:'Pausado';
 $('#routesSetting').textContent=`${state.accounts.filter(a=>a.enabled).length} ativas`;
 $('#steamSetting').textContent=ready?'Tudo certo':enabled?'Acompanhando':'Aguardando';
 $('#versionSetting').textContent=latestHeartbeat?fmtTime(latestHeartbeat):'Aguardando';
}
function render(){renderOverview();renderAccounts();renderHistory();renderSettings();renderFactory();}
function applyOverview(b){state.accounts=b.accounts||[];
 for(const [id,entry] of pendingAccountToggles){
   const row=state.accounts.find(a=>String(a.trainer_id)===id);
   if(row && row.enabled===entry.desired)pendingAccountToggles.delete(id);
 }
 persistAccountTogglePending();
 state.meta=b.accountMeta||{};state.jobs=b.jobs?.jobs||[];state.running=b.jobs?.running||null;state.last=b.jobs?.last||null;state.readiness=b.readiness||{};state.server=b.server||{};state.scheduler=b.scheduler||{};setCarats(b.carats||state.carats,caratVisible===null);render();}

function connectionStatus(online,message){
  $('#connection').textContent=message;
  $('#connectionDot').classList.toggle('connected',online);
  $('#connectionDot').classList.toggle('stale',!online);
}
function showLogin(message=''){
  account=null;
  $('#shell').hidden=true;
  $('#authScreen').hidden=false;
  $('#authError').textContent=message;
}
function showApp(){
  $('#authError').textContent='';
  $('#shell').hidden=false;
  $('#authScreen').hidden=true;
}
async function verifyOwner(user){
  const {data,error}=await db.from('oguri_owner_access').select('user_id').eq('user_id',user.id).maybeSingle();
  if(error)throw error;
  if(!data)throw new Error('Este usuário não possui acesso ao painel.');
}
async function activateSession(session){
  if(!session?.user){showLogin();return;}
  try{await verifyOwner(session.user);account=session.user;showApp();await refresh();await refreshFactory();await refreshRestartCommand();}
  catch(e){await db.auth.signOut();showLogin(e.message||'Acesso indisponível.');}
}
async function refresh(){
  if(!account||!db||loading)return;
  loading=true;
  try{
    const {data,error}=await db.from('oguri_monitor_state')
      .select('payload,heartbeat_at,updated_at').eq('id',1).maybeSingle();
    if(error)throw error;
    if(data?.payload){latestHeartbeat=data.heartbeat_at;applyOverview(data.payload);
      const elapsed=Date.now()-Date.parse(latestHeartbeat);
      connectionStatus(elapsed<135000,elapsed<135000?'Online':'Sem sinal');
    } else {connectionStatus(false,'Aguardando dados');}
  }catch(e){connectionStatus(false,'Sem conexão');}
  finally{loading=false;}
}
function factoryIsPaused(job){return job?.status==='pending'&&/^(?:Pausa de 1 hora|Pausa segura)/.test(String(job?.phase||''));}
function factoryPauseLabel(phase){
 const until=/retoma após (\d{4}-\d\d-\d\dT[^ ]+)/.exec(phase||'')?.[1];
 if(!until)return friendlyMessage(phase||'', 'Lote aguardando');
 const remaining=Math.max(0,Date.parse(until)-Date.now());
 const minutes=Math.ceil(remaining/60_000);
 return `Pausa até ${shortTime(until)}`;
}
function factoryFormatStatus(status,phase=''){
 if(status==='pending' && /^Pausa de 1 hora/.test(phase))return 'Pausa de 1 h';
 if(status==='pending' && /^Pausa segura/.test(phase))return 'Prioridade das dailies';
 return ({pending:'Na fila',running:'Executando',done:'Concluído',failed:'Falhou',interrupted:'Interrompido'})[status]||status||'Aguardando';
}
const FACTORY_BATCH_LIMIT=1000,FACTORY_MAX_INDEX=999999,FACTORY_NAME_LIMIT=15;
const factoryChars=s=>Array.from(s).length;
function factoryNames(){
 const prefix=$('#factoryPrefix').value.trim().normalize('NFC');
 const start=Number($('#factoryStart').value),count=Number($('#factoryCount').value);
 if(!Number.isInteger(count)||count<1||count>FACTORY_BATCH_LIMIT)
   return {error:'Escolha de 1 a 1.000 contas por lote.'};
 if(!Number.isInteger(start)||start<0||start>FACTORY_MAX_INDEX||start+count-1>FACTORY_MAX_INDEX)
   return {error:'Índice inicial/final deve estar entre 0 e 999.999.'};
 const suffixWidth=Math.max(2,String(count).length,String(start+count-1).length);
 const maxPrefixLength=FACTORY_NAME_LIMIT-suffixWidth;
 if(!/^[\p{L}\p{N} _-]+$/u.test(prefix)||/ {2,}/.test(prefix))
   return {error:'Use letras, números, espaço simples, hífen ou _ no prefixo.' ,suffixWidth,maxPrefixLength};
 if(factoryChars(prefix)>maxPrefixLength)
   return {error:`Prefixo longo: máximo de ${maxPrefixLength} caracteres com ${suffixWidth} dígitos reservados.`,suffixWidth,maxPrefixLength};
 const names=Array.from({length:count},(_,n)=>prefix+String(start+n).padStart(suffixWidth,'0'));
 return {names,prefix,start,count,suffixWidth,maxPrefixLength};
}
function previewFactory(){
 const plan=factoryNames();
 const start=Number($('#factoryStart').value),count=Number($('#factoryCount').value);
 const suffixWidth=Number.isInteger(start)&&start>=0&&Number.isInteger(count)&&count>=1
   ?Math.max(2,String(count).length,String(start+count-1).length):2;
 const maxPrefixLength=Math.max(0,FACTORY_NAME_LIMIT-suffixWidth);
 $('#factoryPrefixLimit').textContent=`Prefixo: até ${maxPrefixLength} caracteres · números: ${suffixWidth} dígitos · nome final: até 15`;
 $('#factoryPrefix').maxLength=15;
 $('#factoryPreview').textContent=plan.error?'—':plan.names.length>5
   ?`${plan.names.slice(0,3).join('  ·  ')}  …  ${plan.names.at(-1)}`:plan.names.join('  ·  ');
 const validation=$('#factoryValidation');
 validation.textContent=plan.error||`${plan.count.toLocaleString('pt-BR')} contas · limite: 50/h`;
 validation.classList.toggle('valid',!plan.error);
 $('#factoryStartButton').disabled=!!plan.error||factoryBusy;
}

function autoFactoryIndex(){
 if(factoryStartChanged)return;
 const prefix=$('#factoryPrefix').value.trim(),lower=prefix.toLowerCase();
 const indexes=state.accounts.map(a=>String(a.label||''))
   .filter(label=>label.toLowerCase().startsWith(lower)).map(label=>label.slice(prefix.length))
   .filter(s=>/^\d+$/.test(s)).map(Number);
 if(indexes.length)$('#factoryStart').value=String(Math.max(...indexes)+1);
}
function renderFactory(){
 const current=factoryRuns[0];
 factoryBusy=factoryRuns.some(j=>['pending','running'].includes(j.status));
 if(!factoryStartChanged)autoFactoryIndex();
 previewFactory();
 const flag=$('#factoryCurrentBadge');flag.textContent=factoryFormatStatus(current?.status,current?.phase).toUpperCase();
 flag.className=`badge ${current?.status==='done'?'done':current?.status==='failed'?'failed':current?.status==='running'?'running':''}`;
 $('#factoryCreated').textContent=Number(current?.created_count||0).toLocaleString('pt-BR');
 $('#factorySkipped').textContent=Number(current?.skipped_count||0).toLocaleString('pt-BR');
 const processed=Number(current?.processed_count||0),total=Number(current?.count||0);
 $('#factoryProcessed').textContent=`${processed}/${total}`;
 $('#factoryProgressBar').style.width=`${total?Math.round(processed/total*100):0}%`;
 $('#factoryNow').textContent=current?.last_label|| (current?.status==='pending'?'Lote na fila':'Nenhum lote iniciado.');
 $('#factoryPhase').textContent=shortPhase(friendlyMessage(current?.last_error||factoryPauseLabel(current?.phase)||'Aguardando'),72);
 $('#factoryEvents').textContent=Array.isArray(current?.events)&&current.events.length?[...new Set(current.events.slice(-12).map(e=>`[${shortTime(e.at)}] ${shortPhase(friendlyMessage(e.text),75)}`))].join('\n'):'Sem atividades.';
 $('#factoryJobList').innerHTML=factoryRuns.length?factoryRuns.map(j=>`<div class="factory-job"><div><strong>${safe(j.prefix)}${safe(String(j.start_index).padStart(Math.max(2,String(j.count).length,String(j.start_index+j.count-1).length),'0'))}–${safe(j.prefix)}${safe(String(j.start_index+j.count-1).padStart(Math.max(2,String(j.count).length,String(j.start_index+j.count-1).length),'0'))}</strong><small>${safe(fmtTime(j.created_at))} · ${safe(j.created_count)} criada(s) · ${safe(j.skipped_count)} ignorada(s)</small></div><span class="badge ${safe(j.status)}">${safe(factoryFormatStatus(j.status,j.phase))}</span></div>`).join(''):'<p class="empty">Nenhum lote registrado.</p>';
}
async function refreshFactory(){
 if(!account||!db)return;
 const {data,error}=await db.from('oguri_factory_jobs').select('id,owner_id,prefix,start_index,count,status,processed_count,created_count,skipped_count,phase,last_label,last_error,events,created_at,started_at,completed_at').order('created_at',{ascending:false}).limit(15);
 if(error){if(state.view==='factory')toast('Não foi possível atualizar seus lotes.');factoryAvailable=false;return;}
 factoryRuns=data||[];factoryAvailable=true;renderFactory();
}
async function startFactory(event){
 event.preventDefault();
 if(!account||!db||factoryBusy)return;
 const plan=factoryNames();
 if(plan.error)return toast(plan.error);
 if(!$('#factoryAck').checked)return toast('Confirme a operação antes de iniciar.');
 const message=`Criar ${plan.count} conta(s), de ${plan.names[0]} até ${plan.names.at(-1)}? A criação pode alterar temporariamente o vínculo da conta atual.`;
 if(!confirm(message))return;
 const button=$('#factoryStartButton');button.disabled=true;
 try{
   const {error}=await db.from('oguri_factory_jobs').insert({owner_id:account.id,prefix:plan.prefix,start_index:plan.start,count:plan.count});
   if(error)throw error;
   $('#factoryAck').checked=false;
   toast('Lote criado! Ele começará assim que chegar sua vez.');
   await refreshFactory();
 }catch(e){toast('Não foi possível iniciar o lote. Tente novamente mais tarde.');}
 finally{previewFactory();}
}
// The frontend only sends an owner-authenticated request. The running engine
// stops at a safe point and preserves already completed/uncertain accounts.
async function restartDailies(){
  if(!account||!db||restartBusy||restartQueued||state.scheduler.restartPending||!state.scheduler.enabled)return;
  restartBusy=true;restartCommandError=false;renderOverview();
  try{
    await requestDailyRestart(db);
    restartQueued=true;
    // The card itself shows the request: no duplicate toast or banner.
  }catch(error){
    restartCommandError=true;
    // Keep technical diagnostic details out of the user-facing screen.
    console.warn('[OGURI] Restart command rejected', {
      code:error?.code||'',
      message:String(error?.message||'').slice(0,180)
    });
    toast(error?.code==='PGRST202'?'Reinício indisponível.':'Falha ao reiniciar.');
  }finally{restartBusy=false;renderOverview();}
}
async function refreshRestartCommand(){
  if(!account||!db)return;
  try{
    restartQueued=await getDailyRestartPending(db);
    if(!restartQueued)restartCommandError=false;
    renderOverview();
  }catch{
    // Keep any locally queued request pending until its result is known.
  }
}
async function clearHistory(){
  if(!account||!confirm('Limpar o histórico e as atividades? Seu total de Carats será mantido.'))return;
  const {error}=await db.from('oguri_panel_commands').insert({owner_id:account.id,kind:'clear_history'});
  if(error)toast('Não foi possível solicitar a limpeza.');
  else toast('Limpeza solicitada. O histórico será atualizado em breve.');
}
$$('.nav').forEach(button=>button.addEventListener('click',()=>view(button.dataset.view)));
$$('[data-goto]').forEach(button=>button.addEventListener('click',()=>view(button.dataset.goto)));
$('#overviewAccounts').addEventListener('click',e=>{if(e.target.matches('.more'))e.target.closest('.account-mini')?.classList.toggle('open');});
$('#clearHistoryMini').addEventListener('click',clearHistory);
$('#restartDailies').addEventListener('click',restartDailies);
$('#clearHistory').addEventListener('click',clearHistory);
$('#clearLogs').addEventListener('click',clearHistory);
$('#accountFilter').addEventListener('input',renderAccounts);
$('#accountsList').addEventListener('change',toggleAccount);
$('#factoryPrefix').addEventListener('input',()=>{autoFactoryIndex();previewFactory();});
$('#factoryCount').addEventListener('input',previewFactory);
$('#factoryStart').addEventListener('input',()=>{factoryStartChanged=true;previewFactory();});
$('#factoryForm').addEventListener('submit',startFactory);
$('#factoryRefresh').addEventListener('click',refreshFactory);
$('#refreshHistory').addEventListener('click',refresh);
$('#jobList').addEventListener('click',e=>{const id=e.target.closest('[data-job]')?.dataset.job;if(id){state.selected=id;renderHistory();}});
$('#logout').addEventListener('click',async()=>{if(db)await db.auth.signOut();showLogin();});
$('#authForm').addEventListener('submit',async e=>{
  e.preventDefault();if(!db)return showLogin('O painel está indisponível no momento.');
  const button=$('#authSubmit');button.disabled=true;$('#authError').textContent='';
  try{
    const {data,error}=await db.auth.signInWithPassword({
      email:$('#authEmail').value.trim(),password:$('#authPassword').value
    });
    if(error)throw error;
    $('#authPassword').value='';
    await activateSession(data.session);
  }catch(e){showLogin('E-mail, senha ou acesso inválido.');}
  finally{button.disabled=false;}
});
setInterval(clearExpiredAccountToggles,5000);
setInterval(()=>$('#clock').textContent=new Date().toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}),1000);
let lastFactoryRefresh=0;
let lastRestartRefresh=0;
setInterval(()=>{if(account){refresh();if(state.view==='factory'||Date.now()-lastFactoryRefresh>30000){lastFactoryRefresh=Date.now();refreshFactory();}
 if(Date.now()-lastRestartRefresh>20000){lastRestartRefresh=Date.now();refreshRestartCommand();}}},12000);
window.addEventListener('focus',()=>{if(account){refresh();refreshRestartCommand();}});
if(!db)showLogin('O painel está indisponível no momento.');
else {
  db.auth.onAuthStateChange((event,session)=>{
    if(event==='SIGNED_OUT')showLogin();
    // Initial login is handled through getSession / form, avoiding auth callback deadlocks.
  });
  db.auth.getSession().then(({data,error})=>{
    if(error){showLogin('Sessão indisponível.');return;}
    activateSession(data.session);
  }).catch(()=>showLogin('Não foi possível verificar a sessão.'));
}
