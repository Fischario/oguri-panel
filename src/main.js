import {createClient} from '@supabase/supabase-js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_PUBLIC_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const db = SUPABASE_URL && SUPABASE_PUBLIC_KEY
  ? createClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY, {auth:{persistSession:true,autoRefreshToken:true}})
  : null;
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const safe = v => String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const preview=false;
const state={accounts:[],meta:{},jobs:[],last:null,running:null,readiness:{},server:{},carats:{totalEarned:0,ratePerMinute:0},scheduler:{},selected:null,view:'overview'};
let toastTimeout=null,caratTarget=0,caratVisible=null,caratTimer=null,account=null,latestHeartbeat=null,loading=false;
let factoryRuns=[],factoryAvailable=false,factoryBusy=false,factoryStartChanged=false;
function toast(message){const node=$('#toast');node.textContent=String(message);node.classList.add('show');clearTimeout(toastTimeout);toastTimeout=setTimeout(()=>node.classList.remove('show'),5000);}
const fmtTime=d=>d?new Date(d).toLocaleString('pt-BR'):'—';
const shortTime=d=>d?new Date(d).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}):'—';
const statusLabel=s=>({done:'Concluída',partial:'Parcial',failed:'Falha',interrupted:'Interrompida',running:'Executando',queued:'Na fila',cancelling:'Parando',skipped:'Ignorada'}[s]||s||'Pendente');
const badge=status=>`<span class="badge ${safe(status)}">${safe(statusLabel(status))}</span>`;
const terminal=status=>['done','partial','failed','interrupted','skipped'].includes(status);
function current(){return state.jobs.find(j=>j.id===state.running)||state.last||state.jobs[0]||null;}
function stageMarkup(record){const sections=record?.sections||{};const rows=[];for(const [section,items]of Object.entries(sections))for(const [name,value]of Object.entries(items||{}))rows.push(`<div class="mini-step"><span>${safe(section)} · ${safe(name)}</span><strong>${safe(typeof value==='object'?JSON.stringify(value):value)}</strong></div>`);return rows.join('')||'<span class="muted">Aguardando dados das etapas.</span>';}
function accountRow(record){return `<div class="account-row"><div class="account-top"><div><strong>${safe(record.index)}/${safe(record.total)} · ${safe(record.label)}</strong><br><small class="muted">${safe(record.phase||'Aguardando')}</small></div>${badge(record.status)}</div><details><summary>Abrir etapas e saldos</summary><div class="step-grid">${stageMarkup(record)}</div></details></div>`;}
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
function view(name){state.view=name;$$('.view').forEach(e=>e.classList.toggle('visible',e.id===`view-${name}`));$$('.nav').forEach(e=>e.classList.toggle('active',e.dataset.view===name));if(name==='runs'||name==='logs')renderHistory();if(name==='factory')void refreshFactory();window.scrollTo?.({top:0,behavior:'instant'});}
function renderOverview(){
 const job=current(),accounts=job?.accounts||[],total=job?.progress?.total || state.accounts.filter(a=>a.enabled).length;
 const completed=accounts.filter(a=>a.status==='done').length,problem=accounts.filter(a=>['failed','partial','interrupted'].includes(a.status)).length,processed=accounts.filter(a=>terminal(a.status)).length;
 $('#countAccounts').textContent=state.accounts.filter(a=>a.enabled).length.toLocaleString('pt-BR');
 $('#countGood').textContent=completed.toLocaleString('pt-BR');
 $('#countProcessed').textContent=total?`${processed}/${total}`:processed;
 $('#countFailed').textContent=problem.toLocaleString('pt-BR');
 // Monitor-only: execution is controlled by the local worker, not by browser clicks.
 const issues=state.readiness.blockedReasons||[],guard=$('#runGuard');guard.hidden=!!state.running||issues.length===0;
 guard.innerHTML=issues.length?`<strong>Worker aguardando configuração:</strong>${issues.map(x=>`<span>${safe(x)}</span>`).join('')}`:'';
 $('#nextReset').textContent=`RESET DIÁRIO · ${state.scheduler.resetTime||'12:00'} · SÃO PAULO`;
 document.querySelector('.auto-status')?.classList.toggle('blocked', !state.scheduler.enabled||issues.length>0);
 const cycle=state.scheduler.cycleStatus;
 const queuedFactory=factoryRuns.find(j=>['pending','running'].includes(j.status));
 const runText=job?.status==='paused'||cycle==='paused'?'Dailies pausadas · Factory prioritário':
   queuedFactory?.status==='pending'&&job?.status==='running'?'Concluindo a conta atual · Factory será o próximo':
   job?.status==='running'?'Processamento automático':
   !state.scheduler.enabled?'Agendador desativado no worker':
   queuedFactory?.status==='running'?'Factory em execução · dailies aguardando retomada':
   queuedFactory?.status==='pending'?'Factory na fila · concluindo a conta atual':
   cycle==='uncertain'?'Histórico incompleto · revalidação pelo jogo':
   job?(['done','partial','skipped'].includes(cycle)?'Ciclo registrado · aguardando reset':'Aguardando próximo ciclo'):
   ['done','partial','skipped'].includes(cycle)?'Ciclo já executado · aguardando reset':'Aguardando ciclo automático';
 $('#runStatus').textContent=runText;
 $('#jobLabel').textContent=String(job?.status||(cycle==='uncertain'?'Revalidando':queuedFactory?.status==='running'?'Factory':'Aguardando')).toUpperCase();
 const phase=Number(job?.progress?.percent||0);const percent=total?Math.min(100,Math.round(((processed+(state.running?phase/100:0))/total)*100)):0;
 const historyUnknown=cycle==='uncertain'&&!job;
 $('#progressBar').style.width=`${historyUnknown?0:percent}%`;$('#progressPercent').textContent=historyUnknown?'—':`${percent}%`;
 const idleNote=cycle==='uncertain'?'Histórico anterior indisponível. O worker vai conferir as missões e recursos de cada conta antes de agir.':
   job?.status==='paused'||cycle==='paused'?'Dailies pausadas após finalizar a conta atual. Factory tem prioridade; o mesmo job continua depois.':
   queuedFactory?.status==='pending'?`Factory: lote de ${queuedFactory.count} contas aguardando processamento.`:
   queuedFactory?.status==='running'?`Factory: ${queuedFactory.processed_count}/${queuedFactory.count} contas processadas.`:
   ['done','partial','skipped'].includes(cycle)?'Ciclo do dia registrado. Próximo reset às 12h.':'Aguardando execução';
 $('#progressPhase').textContent=job?.status==='paused'?'Dailies pausadas · aguardando Factory':job?.progress?.phase||idleNote;
 $('#overviewAccounts').innerHTML=accounts.length?accounts.map(a=>`<div class="account-mini" data-account-index="${safe(a.index)}"><div><div class="name">${safe(a.label||'Conta')}</div><div class="phase-mini">${safe(a.phase||'Aguardando')}</div></div><span class="status ${safe(a.status)}">${safe(statusLabel(a.status))}</span><button class="more" type="button" aria-label="Detalhes da conta">⌄</button><div class="account-mini-details">${stageMarkup(a)}</div></div>`).join(''):`<p class="empty">${safe(idleNote)}</p>`;
 const health=$('#health');health.textContent=(state.readiness.readyForDailies?'● Processamento disponível':'● Aguardando processamento');health.classList.toggle('good',!!state.readiness.readyForDailies);
 const history=state.jobs.flatMap(j=>(j.accounts||[]).filter(a=>terminal(a.status)).map(a=>({j,a}))).slice(0,5);
 $('#miniHistory').innerHTML=history.length?history.map(({j,a})=>{
   const value=a.sections?.SALDO?.CARATS||'',delta=/\(\+(\d[\d.]*)\)/.exec(value);const gain=delta?`+${safe(delta[1])}`:'—';
   return `<div class="entry"><i class="bullet ${safe(a.status)}"></i><time>${safe(shortTime(j.completedAt||j.startedAt))}</time><span>${safe(a.label)} — ${safe(statusLabel(a.status))}</span><span class="delta">${gain}</span></div>`;
 }).join(''):'<p class="empty">Nenhuma execução com etapas concluídas.</p>';
}
function renderAccounts(){const term=$('#accountFilter').value.trim().toLowerCase(),list=state.accounts.filter(a=>String(a.label||'').toLowerCase().includes(term)||String(a.trainer_id||'').includes(term));$('#accountCount').textContent=`${list.length} / ${state.accounts.length} contas`;
 $('#accountsList').innerHTML=list.length?list.map(a=>`<div class="account-row"><div class="account-top"><div><strong>${safe(a.label)}</strong><br><small class="muted">Trainer ${safe(a.trainer_id)}</small></div><span class="badge ${a.enabled?'done':'interrupted'}">${a.enabled?'Ativa':'Desativada'}</span></div></div>`).join(''):'<p class="empty">Nenhuma conta encontrada.</p>';
}
function renderHistory(){
 if(!state.selected||!state.jobs.some(j=>j.id===state.selected))state.selected=state.jobs[0]?.id||null;
 $('#jobList').innerHTML=state.jobs.length?state.jobs.map(j=>`<button class="job-item ${j.id===state.selected?'active':''}" data-job="${safe(j.id)}"><strong>${safe(fmtTime(j.createdAt))}</strong><small>${safe(j.kind||'dailies')} · ${safe(j.accounts?.length||0)} contas</small>${badge(j.status)}</button>`).join(''):'<p class="empty">Nenhuma execução registrada.</p>';
 const job=state.jobs.find(j=>j.id===state.selected);
 $('#jobDetails').innerHTML=job?`<h3>Dailies · ${safe(fmtTime(job.startedAt))}</h3><p class="muted">${safe(job.status)} ${job.error?'· '+safe(job.error):''}</p><div class="account-stack">${(job.accounts||[]).map(accountRow).join('')||'<p class="empty">Nenhuma etapa.</p>'}</div>`:'<p class="empty">Selecione uma execução para ver detalhes.</p>';
 $('#logOutput').textContent=job?.logs?.length?job.logs.map(log=>`[${fmtTime(log.at)}] ${log.text}`).join('\n'):'Nenhum log nesta execução.';
}
function renderSettings(){
 $('#writeSetting').textContent=state.readiness.writesEnabled?'HABILITADO':'DESABILITADO';

 $('#scheduleSetting').textContent=state.scheduler.enabled?`ATIVO · ${state.scheduler.resetTime||'12:00'} · ${state.scheduler.cycleStatus||'aguardando'}`:'DESATIVADO NO WORKER';
 $('#routesSetting').textContent=Object.entries(state.readiness.routes||{}).map(([k,v])=>`${k}: ${v}`).join(' · ')||'Não carregado';
 $('#steamSetting').textContent=state.readiness.hasSteam?'Token Steam configurado':'Token ausente';
 const v=state.readiness.clientVersions||{};$('#versionSetting').textContent=`APP ${v.appVersion||'?'} / RES ${v.resourceVersion||'?'} (${v.source||'não confirmada'})`;
}
function render(){renderOverview();renderAccounts();renderHistory();renderSettings();renderFactory();}
function applyOverview(b){state.accounts=b.accounts||[];state.meta=b.accountMeta||{};state.jobs=b.jobs?.jobs||[];state.running=b.jobs?.running||null;state.last=b.jobs?.last||null;state.readiness=b.readiness||{};state.server=b.server||{};state.scheduler=b.scheduler||{};setCarats(b.carats||state.carats,caratVisible===null);render();}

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
  try{await verifyOwner(session.user);account=session.user;showApp();await refresh();await refreshFactory();}
  catch(e){await db.auth.signOut();showLogin(e.message||'Acesso indisponível.');}
}
async function refresh(){
  if(!account||!db||loading)return;
  loading=true;
  try{
    const {data,error}=await db.from('oguri_monitor_state')
      .select('payload,heartbeat_at,updated_at').eq('id',1).maybeSingle();
    if(error)throw error;
    if(data?.payload){applyOverview(data.payload);latestHeartbeat=data.heartbeat_at;
      const elapsed=Date.now()-Date.parse(latestHeartbeat);
      connectionStatus(elapsed<135000,elapsed<135000?'Online':'Sem sinal');
    } else {connectionStatus(false,'Aguardando dados');}
  }catch(e){connectionStatus(false,'Sem conexão');}
  finally{loading=false;}
}
function factoryFormatStatus(status){return ({pending:'Na fila',running:'Executando',done:'Concluído',failed:'Falhou',interrupted:'Interrompido'})[status]||status||'Aguardando';}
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
 validation.textContent=plan.error||`${plan.count.toLocaleString('pt-BR')} nome(s), de ${plan.names[0]} até ${plan.names.at(-1)}.`;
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
 const flag=$('#factoryCurrentBadge');flag.textContent=factoryFormatStatus(current?.status).toUpperCase();
 flag.className=`badge ${current?.status==='done'?'done':current?.status==='failed'?'failed':current?.status==='running'?'running':''}`;
 $('#factoryCreated').textContent=Number(current?.created_count||0).toLocaleString('pt-BR');
 $('#factorySkipped').textContent=Number(current?.skipped_count||0).toLocaleString('pt-BR');
 const processed=Number(current?.processed_count||0),total=Number(current?.count||0);
 $('#factoryProcessed').textContent=`${processed}/${total}`;
 $('#factoryProgressBar').style.width=`${total?Math.round(processed/total*100):0}%`;
 $('#factoryNow').textContent=current?.last_label|| (current?.status==='pending'?'Lote aguardando worker':'Nenhum lote iniciado.');
 $('#factoryPhase').textContent=current?.last_error||current?.phase||'Aguardando comando do proprietário';
 $('#factoryEvents').textContent=Array.isArray(current?.events)&&current.events.length?current.events.slice(-20).map(e=>`[${shortTime(e.at)}] ${e.text}`).join('\n'):'Nenhum evento.';
 $('#factoryJobList').innerHTML=factoryRuns.length?factoryRuns.map(j=>`<div class="factory-job"><div><strong>${safe(j.prefix)}${safe(String(j.start_index).padStart(Math.max(2,String(j.count).length,String(j.start_index+j.count-1).length),'0'))}–${safe(j.prefix)}${safe(String(j.start_index+j.count-1).padStart(Math.max(2,String(j.count).length,String(j.start_index+j.count-1).length),'0'))}</strong><small>${safe(fmtTime(j.created_at))} · ${safe(j.created_count)} criada(s) · ${safe(j.skipped_count)} ignorada(s)</small></div><span class="badge ${safe(j.status)}">${safe(factoryFormatStatus(j.status))}</span></div>`).join(''):'<p class="empty">Nenhum lote registrado.</p>';
}
async function refreshFactory(){
 if(!account||!db)return;
 const {data,error}=await db.from('oguri_factory_jobs').select('id,owner_id,prefix,start_index,count,status,processed_count,created_count,skipped_count,phase,last_label,last_error,events,created_at,started_at,completed_at').order('created_at',{ascending:false}).limit(15);
 if(error){if(state.view==='factory')toast('Factory: execute a migração SQL no Supabase antes de usar esta aba.');factoryAvailable=false;return;}
 factoryRuns=data||[];factoryAvailable=true;renderFactory();
}
async function startFactory(event){
 event.preventDefault();
 if(!account||!db||factoryBusy)return;
 const plan=factoryNames();
 if(plan.error)return toast(plan.error);
 if(!$('#factoryAck').checked)return toast('Confirme a operação antes de iniciar.');
 const message=`Iniciar Factory para ${plan.count} conta(s) (${plan.names[0]} até ${plan.names.at(-1)})? O processo pode desvincular o slot Steam atual e será interrompido no primeiro erro.`;
 if(!confirm(message))return;
 const button=$('#factoryStartButton');button.disabled=true;
 try{
   const {error}=await db.from('oguri_factory_jobs').insert({owner_id:account.id,prefix:plan.prefix,start_index:plan.start,count:plan.count});
   if(error)throw error;
   $('#factoryAck').checked=false;
   toast('Lote criado. O Northflank iniciará quando não houver dailies em andamento.');
   await refreshFactory();
 }catch(e){toast('Não foi possível criar lote: '+String(e.message||e).slice(0,140));}
 finally{previewFactory();}
}
async function clearHistory(){
  if(!account||!confirm('Limpar histórico e logs do worker? O total de Carats será preservado.'))return;
  const {error}=await db.from('oguri_panel_commands').insert({owner_id:account.id,kind:'clear_history'});
  if(error)toast('Não foi possível solicitar a limpeza.');
  else toast('Limpeza solicitada. O histórico será removido após o ciclo ativo terminar.');
}
$$('.nav').forEach(button=>button.addEventListener('click',()=>view(button.dataset.view)));
$$('[data-goto]').forEach(button=>button.addEventListener('click',()=>view(button.dataset.goto)));
$('#overviewAccounts').addEventListener('click',e=>{if(e.target.matches('.more'))e.target.closest('.account-mini')?.classList.toggle('open');});
$('#clearHistoryMini').addEventListener('click',clearHistory);
$('#clearHistory').addEventListener('click',clearHistory);
$('#clearLogs').addEventListener('click',clearHistory);
$('#accountFilter').addEventListener('input',renderAccounts);
$('#factoryPrefix').addEventListener('input',()=>{autoFactoryIndex();previewFactory();});
$('#factoryCount').addEventListener('input',previewFactory);
$('#factoryStart').addEventListener('input',()=>{factoryStartChanged=true;previewFactory();});
$('#factoryForm').addEventListener('submit',startFactory);
$('#factoryRefresh').addEventListener('click',refreshFactory);
$('#refreshHistory').addEventListener('click',refresh);
$('#jobList').addEventListener('click',e=>{const id=e.target.closest('[data-job]')?.dataset.job;if(id){state.selected=id;renderHistory();}});
$('#logout').addEventListener('click',async()=>{if(db)await db.auth.signOut();showLogin();});
$('#authForm').addEventListener('submit',async e=>{
  e.preventDefault();if(!db)return showLogin('Site ainda não foi configurado no GitHub Pages.');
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
setInterval(()=>$('#clock').textContent=new Date().toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}),1000);
let lastFactoryRefresh=0;
setInterval(()=>{if(account){refresh();if(state.view==='factory'||Date.now()-lastFactoryRefresh>30000){lastFactoryRefresh=Date.now();refreshFactory();}}},12000);
window.addEventListener('focus',()=>{if(account)refresh();});
if(!db)showLogin('Configure VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY no GitHub Pages.');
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
