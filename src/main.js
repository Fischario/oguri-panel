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
function view(name){state.view=name;$$('.view').forEach(e=>e.classList.toggle('visible',e.id===`view-${name}`));$$('.nav').forEach(e=>e.classList.toggle('active',e.dataset.view===name));if(name==='runs'||name==='logs')renderHistory();window.scrollTo?.({top:0,behavior:'instant'});}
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
 $('#runStatus').textContent=job?.status==='running'?'Processamento automático':job?'Aguardando próximo reset':'Aguardando ciclo automático';
 $('#jobLabel').textContent=String(job?.status||'Inativo').toUpperCase();
 const phase=Number(job?.progress?.percent||0);const percent=total?Math.min(100,Math.round(((processed+(state.running?phase/100:0))/total)*100)):0;
 $('#progressBar').style.width=`${percent}%`;$('#progressPercent').textContent=`${percent}%`;
 $('#progressPhase').textContent=job?.progress?.phase||'Aguardando execução';
 $('#overviewAccounts').innerHTML=accounts.length?accounts.map(a=>`<div class="account-mini" data-account-index="${safe(a.index)}"><div><div class="name">${safe(a.label||'Conta')}</div><div class="phase-mini">${safe(a.phase||'Aguardando')}</div></div><span class="status ${safe(a.status)}">${safe(statusLabel(a.status))}</span><button class="more" type="button" aria-label="Detalhes da conta">⌄</button><div class="account-mini-details">${stageMarkup(a)}</div></div>`).join(''):'<p class="empty">Aguardando o motor autônomo iniciar as contas do ciclo.</p>';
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
function render(){renderOverview();renderAccounts();renderHistory();renderSettings();}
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
  try{await verifyOwner(session.user);account=session.user;showApp();await refresh();}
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
setInterval(()=>{if(account)refresh();},12000);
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
