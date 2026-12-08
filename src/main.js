import {createClient} from '@supabase/supabase-js';
import {requestDailyRestart, getDailyRestartPending} from './restart-commands.js';
import {dailyUiState, shortPhase, hideInternals} from './daily-status.js';
import {PRESETS, DEFAULT_ACCENT, applyAccent, loadAccent, normalizeHex, hexToHsl, hslToHex, barTone} from './theme.js';
import {logoInner} from './logo.js';
import {stageText,stageTone,hiddenStage,teamRankUp} from './stage-format.js';
import {sealSteamLogin,steamLoginProblem,STEAM_STATUS,steamActive} from './steam-box.js';

applyAccent(loadAccent(),{persist:false});
document.getElementById('i-mark').innerHTML=logoInner('mk');

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_PUBLIC_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const db = SUPABASE_URL && SUPABASE_PUBLIC_KEY
  ? createClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY, {auth:{persistSession:true,autoRefreshToken:true}})
  : null;

const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const safe = v => String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtTime = d => d ? new Date(d).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}) : '—';
const shortTime = d => d ? new Date(d).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'}) : '—';
const terminal = s => ['done','partial','failed','interrupted','skipped'].includes(s);
const STATUS = {done:'Concluída',partial:'Parcial',failed:'Falha',interrupted:'Interrompida',running:'Executando',
  queued:'Na fila',cancelling:'Parando',skipped:'Ignorada',paused:'Pausada',pending:'Na fila'};
const statusLabel = s => STATUS[s] || s || '—';
const pill = s => `<span class="pill ${safe(s)}">${safe(statusLabel(s))}</span>`;
const sentence = s => {const t=String(s||'').toLocaleLowerCase('pt-BR');return t.charAt(0).toLocaleUpperCase('pt-BR')+t.slice(1);};

// Stage values come from the worker (already secret-free). Classify for colour only.
const tone = stageTone;
const stagesMarkup = record => {
  const cells=[];
  for(const [section,items] of Object.entries(record?.sections||{}))
    for(const [name,raw] of Object.entries(items||{})){
      if(hiddenStage(section,name))continue;
      const value=stageText(name,raw);
      cells.push(`<div class="stage-cell ${section==='SALDO'?'':tone(value)}"><small>${safe(section)} · ${safe(name)}</small><span>${safe(hideInternals(value))}</span></div>`);
    }
  return cells.length?`<div class="stages">${cells.join('')}</div>`:'<p class="empty">Sem etapas registradas ainda.</p>';
};

const state={accounts:[],jobs:[],last:null,running:null,readiness:{},scheduler:{},carats:{totalEarned:0,ratePerMinute:0},steam:null,selected:null,view:'overview'};
let account=null,latestHeartbeat=null,loading=false,toastTimer=null;
let factoryRuns=[],factoryBusy=false,factoryStartChanged=false;
let restartBusy=false,restartQueued=false,restartCommandError=false;
let caratTarget=0,caratVisible=null,caratTimer=null;
const openItems=new Set();
const qSource={o:new Map(),h:new Map()};
const LIST_CAP=250;
// Skip DOM work when nothing changed (big lists made every poll janky).
const htmlCache=new Map();
function setHTML(sel,html){if(htmlCache.get(sel)===html)return;htmlCache.set(sel,html);$(sel).innerHTML=html;}
const qItem=(a,p,phase)=>{const k=`${p}${a.index}`;return `<button type="button" class="q-item" data-q="${safe(k)}"><span class="idx">${safe(a.index)}/${safe(a.total)}</span><div><b>${safe(a.label)}${teamRankUp(a)?`<span class="rank-up" title="Team Rank subiu">▲ ${safe(teamRankUp(a))}</span>`:''}</b><small>${safe(phase)}</small></div>${pill(a.status)}${openItems.has(k)?`<div class="q-detail">${stagesMarkup(a)}</div>`:''}</button>`;};
const debounce=(fn,ms=150)=>{let t;return(...x)=>{clearTimeout(t);t=setTimeout(()=>fn(...x),ms);};};

const PENDING_KEY='oguri-daily-switch-pending-v2';
const pendingToggles=(()=>{try{const raw=JSON.parse(sessionStorage.getItem(PENDING_KEY)||'[]');const cut=Date.now()-90000;
  return new Map((Array.isArray(raw)?raw:[]).filter(([id,v])=>/^\d{6,20}$/.test(String(id))&&typeof v?.desired==='boolean'&&Number(v.at)>cut));}catch{return new Map();}})();
const persistToggles=()=>{try{sessionStorage.setItem(PENDING_KEY,JSON.stringify([...pendingToggles]));}catch{}};

function toast(message){const n=$('#toast');n.textContent=message;n.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>n.classList.remove('show'),5000);}

function currentJob(){
  return (state.running&&state.jobs.find(j=>j.id===state.running))||
    (state.scheduler.jobId&&state.jobs.find(j=>j.id===state.scheduler.jobId))||state.last||state.jobs[0]||null;
}

function setCarats(data,first=false){
  state.carats=data||state.carats;
  const target=Math.max(0,Math.floor(Number(state.carats.totalEarned)||0));
  $('#caratRate').textContent=`+${Number(state.carats.ratePerMinute||0).toLocaleString('pt-BR',{maximumFractionDigits:1})}/min`;
  const el=$('#caratCount');
  if(first||caratVisible===null||target<=caratVisible||matchMedia('(prefers-reduced-motion: reduce)').matches){
    caratVisible=target;el.textContent=target.toLocaleString('pt-BR');return;}
  cancelAnimationFrame(caratTimer);
  const from=caratVisible,start=performance.now(),dur=900;
  const step=now=>{const t=Math.min(1,(now-start)/dur),v=Math.round(from+(target-from)*(1-(1-t)**3));
    if(v!==caratVisible){caratVisible=v;el.textContent=v.toLocaleString('pt-BR');}
    if(t<1)caratTimer=requestAnimationFrame(step);};
  caratTimer=requestAnimationFrame(step);
}
function view(name){
  state.view=name;
  $$('.view').forEach(e=>e.classList.toggle('visible',e.id===`view-${name}`));
  $$('.nav').forEach(e=>e.classList.toggle('active',e.dataset.view===name));
  $('#currentViewName').textContent={overview:'Painel',accounts:'Contas',steam:'Steam',factory:'Factory',runs:'Histórico',diag:'Diagnóstico',settings:'Ajustes'}[name]||'Painel';
  if(name==='factory')void refreshFactory();
  if(name==='settings')renderSettings();
  if(name==='accounts')void refreshRequests();
  if(name==='steam')void refreshSteam();
  render();
}

/* ---------------- overview ---------------- */
function renderOverview(){
  const job=currentJob();
  const accounts=job?.accounts||[];
  const enabled=state.accounts.filter(a=>a.enabled).length;
  const total=job?.progress?.total||accounts[0]?.total||enabled;
  const count=s=>accounts.filter(a=>a.status===s).length;
  const processed=accounts.filter(a=>terminal(a.status)).length;
  $('#countAccounts').textContent=enabled.toLocaleString('pt-BR');
  $('#countGood').textContent=count('done');
  $('#countPartial').textContent=count('partial');
  $('#countFailed').textContent=count('failed')+count('interrupted');
  $('#countProcessed').textContent=`${processed}/${total||0}`;
  const running=job?.status==='running';
  const live=running?(job.progress?.percent||0)/100:0;
  const percent=total?Math.min(100,Math.round((processed+live)/total*100)):0;
  $('#progressFill').style.transform=`scaleX(${percent/100})`;
  $('#progressRunner').style.transform=`translateX(${percent}%)`;
  $('#progressPercent').textContent=`${percent}%`;

  const issues=state.readiness.blockedReasons||[];
  const restartWaiting=restartQueued||!!state.scheduler.restartPending;
  const queuedFactory=factoryRuns.find(j=>['pending','running'].includes(j.status));
  const u=dailyUiState({scheduler:state.scheduler,job,issues,factoryRecovery:state.readiness.factoryRecovery||{},
    factoryActive:queuedFactory?.status==='running',factoryPaused:factoryIsPaused(queuedFactory),
    restartWaiting,restartBusy,restartCommandError});
  $('#runStatus').textContent=u.title;
  const label=$('#jobLabel');label.textContent=sentence(u.label);
  label.className=`pill ${u.tone==='error'?'err':running?'running':u.label==='FINALIZADO'?'ok':''}`;
  // Show the REAL cause on failure (worker already strips secrets).
  const detail=u.tone==='error'&&job?.error?hideInternals(job.error):u.detail;
  $('#progressPhase').textContent=detail||'—';
  $('#progressPhase').classList.toggle('phase-error',u.tone==='error');
  const rb=$('#restartDailies');
  rb.disabled=restartBusy||restartWaiting||!state.scheduler.enabled;
  rb.classList.toggle('requested',restartWaiting);
  $('#restartButtonLabel').textContent=restartBusy?'Enviando…':restartWaiting?'Reinício solicitado':'Reiniciar dailies';
  $('#nextReset').textContent=`Reset ${state.scheduler.resetTime||'12:00'} BRT`;

  const banner=$('#issueBanner');
  const errors=[...issues];
  if(state.scheduler.reason&&['blocked','cooldown','exhausted'].includes(state.scheduler.state))errors.push(state.scheduler.reason);
  if(job?.status==='failed'&&job.error)errors.unshift(job.error);
  const uniq=[...new Set(errors.filter(Boolean).map(hideInternals))];
  banner.hidden=!uniq.length;
  banner.className=`alert ${job?.status==='failed'||state.scheduler.state==='exhausted'?'err':''}`;
  banner.innerHTML=uniq.length?`<b>Atenção</b><ul>${uniq.slice(0,5).map(x=>`<li>${safe(x)}</li>`).join('')}</ul>`:'';

  // Live account
  const now=running?accounts.find(a=>a.status==='running')||accounts.at(-1):accounts.at(-1);
  $('#liveIndex').textContent=now?`${now.index}/${now.total}`:'—';
  setHTML('#liveHead',now?`<div class="live-name"><strong>${safe(now.label)}</strong>${pill(now.status)}</div>`:
    '<p class="empty">Nenhuma conta processada neste ciclo.</p>');
  setHTML('#liveBody',now?`<small class="muted">${safe(hideInternals(now.phase||''))}</small>${stagesMarkup(now)}`:'');
  setLiveBar(now);

  const feed=(job?.logs||[]).slice(-30).reverse().map(l=>`${shortTime(l.at)}  ${hideInternals(l.text)}`).join('\n');
  const logBox=$('#liveLog');const feedText=feed||'Sem atividades.';
  if(logBox.textContent!==feedText)logBox.textContent=feedText;
  const term=$('#queueFilter').value.trim().toLowerCase();
  const list=accounts.filter(a=>!term||String(a.label).toLowerCase().includes(term)).slice().reverse();
  qSource.o=new Map(list.map(a=>[`o${a.index}`,a]));
  setHTML('#overviewAccounts',list.length?list.slice(0,LIST_CAP).map(a=>qItem(a,'o',shortPhase(a.phase||'',80))).join('')+
    (list.length>LIST_CAP?`<p class="more-note">+${list.length-LIST_CAP} contas · use o filtro</p>`:''):'<p class="empty">Fila vazia.</p>');
}

// The running account's bar is one persistent element: only its value changes,
// so CSS can glide between updates instead of redrawing it at the new width.
let liveBarKey=null;
function setLiveBar(now){
  const wrap=$('#liveBarWrap'),bar=$('#liveBar');
  wrap.hidden=!now;if(!now){liveBarKey=null;return;}
  const key=`${now.index}:${now.label}`,value=Math.max(0,Math.min(1,(Number(now.percent)||0)/100));
  if(key!==liveBarKey){
    // New account: start from empty without animating backwards.
    bar.style.transition='none';bar.style.transform='scaleX(0)';void bar.offsetWidth;bar.style.transition='';
    liveBarKey=key;
  }
  bar.style.transform=`scaleX(${value})`;
  wrap.classList.toggle('running',now.status==='running');
}

/* ---------------- accounts ---------------- */
// Account management requests (setup/contas-manuais.sql). The worker applies
// them within ~30 s; until then the list below shows them as queued.
let accountRequests=[],requestsMissing=false,orderDraft=null;
const pendingRemovals=()=>new Set(accountRequests.filter(r=>r.kind==='remove'&&r.status==='pending').map(r=>String(r.trainer_id)));
function accountTags(a,removing){
  if(removing)return '<span class="tag" style="color:var(--err)">removendo</span>';
  if(a.available===false)return '<span class="tag" style="color:var(--warn)">pendente</span>';
  if(pendingToggles.has(String(a.trainer_id)))return '<span class="tag" style="color:var(--cyan)">na fila</span>';
  if(a.manual&&!a.linked)return '<span class="tag" style="color:var(--accent-text)">aguardando Data Link</span>';
  return '';
}
function syncOrderDraft(){
  if(!orderDraft)return;
  const ids=new Set(state.accounts.map(a=>String(a.trainer_id)));
  orderDraft=orderDraft.filter(id=>ids.has(id));
  for(const a of state.accounts)if(!orderDraft.includes(String(a.trainer_id)))orderDraft.push(String(a.trainer_id));
}
function renderAccounts(){
  const term=$('#accountFilter').value.trim().toLowerCase();
  const scope=$('#accountScope').value;
  const removing=pendingRemovals();
  syncOrderDraft();
  const byId=new Map(state.accounts.map(a=>[String(a.trainer_id),a]));
  const ordered=orderDraft?orderDraft.map(id=>byId.get(id)):state.accounts;
  const list=ordered.filter(a=>{
    if(term&&!String(a.label).toLowerCase().includes(term)&&!String(a.trainer_id).includes(term))return false;
    if(scope==='on')return a.enabled; if(scope==='off')return !a.enabled&&a.available!==false;
    if(scope==='pending')return a.available===false; return true;
  });
  $('#accountCount').textContent=`· ${list.length} de ${state.accounts.length}`;
  $('#accountsList').classList.toggle('ordering',!!orderDraft);
  if(orderDraft){
    const last=orderDraft.length;
    setHTML('#accountsList',list.length?list.map(a=>{
      const id=String(a.trainer_id),pos=orderDraft.indexOf(id)+1,gone=removing.has(id);
      return `<div class="acct ${a.enabled?'':'off'}" data-row="${safe(id)}">
        <input class="pos" type="number" min="1" max="${last}" value="${pos}" data-pos="${safe(id)}" aria-label="Posição de ${safe(a.label)}">
        <div class="acct-name"><b>${safe(a.label)}</b><small>${safe(id)}</small> ${accountTags(a,gone)}</div>
        <div class="row gap acct-actions">
          <button class="btn ghost small" type="button" data-move="-1" data-id="${safe(id)}" ${pos===1?'disabled':''} aria-label="Subir ${safe(a.label)}">↑</button>
          <button class="btn ghost small" type="button" data-move="1" data-id="${safe(id)}" ${pos===last?'disabled':''} aria-label="Descer ${safe(a.label)}">↓</button>
          <button class="btn ghost small danger" type="button" data-remove="${safe(id)}" ${gone||a.available===false?'disabled':''}>Remover</button>
        </div></div>`;
    }).join(''):'<p class="empty">Nenhuma conta encontrada.</p>');
    return;
  }
  setHTML('#accountsList',list.length?list.slice(0,600).map(a=>{
    const id=String(a.trainer_id),pending=pendingToggles.has(id),available=a.available!==false,gone=removing.has(id);
    return `<div class="acct ${a.enabled?'':'off'}"><div><b>${safe(a.label)}</b><small>${safe(id)}</small> ${accountTags(a,gone)}</div>
      <label class="switch"><input class="account-toggle" type="checkbox" data-trainer-id="${safe(id)}" ${a.enabled?'checked':''} ${pending||!available||gone?'disabled':''} aria-label="Dailies de ${safe(a.label)}"><span></span></label></div>`;
  }).join('')+(list.length>600?`<p class="more-note">+${list.length-600} contas · use a busca</p>`:''):'<p class="empty">Nenhuma conta encontrada.</p>');
}

const REQ_KIND={add:'Adicionar',remove:'Remover',reorder:'Nova ordem',factory_password:'Senha da Factory'};
let factoryPwdReq=null; // latest 'factory_password' request (status only; the password never comes back)
const REQ_STATUS={pending:['pending','Na fila'],done:['done','Aplicado'],error:['failed','Recusado']};
function renderRequests(){
  const box=$('#accountRequests');
  if(requestsMissing){
    box.innerHTML='<p class="muted small">Para ativar, rode o arquivo <b>setup/contas-manuais.sql</b> no SQL Editor do Supabase.</p>';return;}
  setHTML('#accountRequests',accountRequests.length?accountRequests.map(r=>{
    const [cls,label]=REQ_STATUS[r.status]||['pending',r.status];
    const who=r.kind==='reorder'?'':` · ${safe(r.label||'')} ${r.trainer_id?`<span class="mono">${safe(r.trainer_id)}</span>`:''}`;
    return `<div class="f-job"><div><b>${safe(REQ_KIND[r.kind]||r.kind)}${who}</b><small>${safe(r.message||'Aguardando o worker…')}</small></div><span class="pill ${cls}">${safe(label)}</span></div>`;
  }).join(''):'<p class="muted small">Nenhum pedido ainda.</p>');
}
async function refreshRequests(){
  if(!account||!db)return;
  const {data,error}=await db.from('oguri_account_requests')
    .select('id,kind,trainer_id,label,status,message,created_at,processed_at')
    .neq('kind','factory_password').order('created_at',{ascending:false}).limit(8);
  if(error){
    requestsMissing=['42P01','PGRST205'].includes(error.code)||/does not exist|schema cache/i.test(error.message||'');
    renderRequests();return;
  }
  requestsMissing=false;accountRequests=data||[];
  htmlCache.delete('#accountsList');renderRequests();if(state.view==='accounts')renderAccounts();
}
function toggleManage(open=$('#accountManage').hidden){
  $('#accountManage').hidden=!open;$('#accountAddToggle').setAttribute('aria-expanded',String(open));
  if(open){renderRequests();void refreshRequests();setTimeout(()=>$('#addLabel').focus(),0);}
}
async function addAccount(event){
  event.preventDefault();
  if(!account||!db)return;
  const label=$('#addLabel').value.trim(),trainer=$('#addTrainer').value.trim(),password=$('#addPassword').value;
  const v=$('#addValidation');v.textContent='';
  if(requestsMissing){v.textContent='Rode setup/contas-manuais.sql no Supabase antes.';return;}
  // Same rules as the worker (sanitize.validLabel) and the SQL function.
  if(!label||[...label].length>15||/[<>\u0000-\u001f]/.test(label)){v.textContent='Nome com 1 a 15 caracteres, sem < ou >.';return;}
  if(!/^\d{6,20}$/.test(trainer)){v.textContent='Trainer ID: só números (6 a 20).';return;}
  if(!password||password.length>64||/[\u0000-\u001f]/.test(password)){v.textContent='Senha do Data Link: 1 a 64 caracteres.';return;}
  const known=state.accounts.find(a=>String(a.trainer_id)===trainer);
  if(known){v.textContent=`Já cadastrada como ${known.label}.`;return;}
  if(state.accounts.some(a=>String(a.label).toLowerCase()===label.toLowerCase())){v.textContent='Já existe uma conta com este nome.';return;}
  const btn=$('#addSubmit');btn.disabled=true;
  try{
    const {error}=await db.rpc('oguri_request_account_add',{p_trainer_id:trainer,p_label:label,p_password:password});
    if(error)throw error;
    $('#accountAddForm').reset();
    toast(`${label} enviada. O worker adiciona em até 30 s.`);
    await refreshRequests();
  }catch(error){v.textContent=error?.message||'Não foi possível enviar o pedido.';}
  finally{btn.disabled=false;}
}
function startOrganize(){
  if(orderDraft)return stopOrganize();
  orderDraft=state.accounts.map(a=>String(a.trainer_id));
  if(!$('#accountManage').hidden)toggleManage(false);
  $('#accountOrganize').setAttribute('aria-pressed','true');$('#accountOrganize').textContent='Fechar';
  $('#orderBar').hidden=false;$('#accountsHint').hidden=true;htmlCache.delete('#accountsList');renderAccounts();
}
function stopOrganize(){
  orderDraft=null;
  $('#accountOrganize').setAttribute('aria-pressed','false');$('#accountOrganize').textContent='Organizar';
  $('#orderBar').hidden=true;$('#accountsHint').hidden=false;htmlCache.delete('#accountsList');renderAccounts();
}
function moveTo(id,position){
  const from=orderDraft.indexOf(id);if(from<0)return;
  const to=Math.max(0,Math.min(orderDraft.length-1,position-1));
  orderDraft.splice(from,1);orderDraft.splice(to,0,id);
  htmlCache.delete('#accountsList');renderAccounts();
  const focus=$(`[data-pos="${CSS.escape(id)}"]`);focus?.scrollIntoView({block:'nearest'});
}
function orderClick(event){
  if(!orderDraft)return;
  const move=event.target.closest('[data-move]');
  if(move){const id=move.dataset.id;moveTo(id,orderDraft.indexOf(id)+1+Number(move.dataset.move));
    $(`[data-move="${move.dataset.move}"][data-id="${CSS.escape(id)}"]`)?.focus();return;}
  const rm=event.target.closest('[data-remove]');
  if(rm)void removeAccount(rm.dataset.remove);
}
function orderInput(event){
  const el=event.target.closest('[data-pos]');
  if(!el||!orderDraft)return;
  const n=Number(el.value);if(Number.isInteger(n)&&n>=1)moveTo(el.dataset.pos,n);
}
async function saveOrder(){
  if(!orderDraft||!db)return;
  const current=state.accounts.map(a=>String(a.trainer_id));
  if(orderDraft.join()===current.join()){stopOrganize();toast('A ordem não mudou.');return;}
  const btn=$('#orderSave');btn.disabled=true;
  try{
    const {error}=await db.rpc('oguri_request_account_reorder',{p_trainer_ids:orderDraft});
    if(error)throw error;
    stopOrganize();toast('Nova ordem enviada. O worker aplica em até 30 s.');
    await refreshRequests();
  }catch(error){toast(`Não foi possível salvar a ordem (${error?.message||'erro'}).`);}
  finally{btn.disabled=false;}
}
async function removeAccount(id){
  const row=state.accounts.find(a=>String(a.trainer_id)===id);
  if(!row||!db)return;
  if(!confirm(`Remover ${row.label} (${id})?\n\nEla sai das dailies na hora e é apagada da lista quando nenhuma rodada estiver em andamento. Uma cópia fica guardada no cofre, para o caso de engano.`))return;
  try{
    const {error}=await db.rpc('oguri_request_account_remove',{p_trainer_id:id});
    if(error)throw error;
    toast(`Remoção de ${row.label} enviada.`);
    await refreshRequests();
  }catch(error){toast(`Não foi possível remover (${error?.message||'erro'}).`);}
}
async function toggleAccount(event){
  const el=event.target.closest('.account-toggle');
  if(!el||!account||!db)return;
  const id=el.dataset.trainerId,row=state.accounts.find(a=>String(a.trainer_id)===id);
  if(!row||row.available===false||pendingToggles.has(id)){renderAccounts();return;}
  const entry={desired:el.checked,at:Date.now()};
  pendingToggles.set(id,entry);persistToggles();renderAccounts();
  try{
    const {error}=await db.rpc('oguri_set_account_daily_enabled',{p_trainer_id:id,p_enabled:entry.desired});
    if(error)throw error;
    await refresh();
  }catch(error){
    if(pendingToggles.get(id)===entry)pendingToggles.delete(id);
    persistToggles();htmlCache.delete('#accountsList');toast(`Não foi possível alterar a conta (${error?.code||error?.message||'erro'}).`);renderAccounts();
  }
}

/* ---------------- steam ---------------- */
// Steam sign-in (setup/steam-e-multiusuario.sql). The worker picks the request
// up within ~15 s and then waits for Steam Guard (app approval or a code).
let steamReq=null,steamMissing=false,steamBusy=false,steamTimer=null;
function steamSetupNote(){
  if(steamMissing)return 'Para ativar, rode o arquivo <b>setup/steam-e-multiusuario.sql</b> no SQL Editor do Supabase e reinicie o worker.';
  if(!state.steam)return latestHeartbeat?'O worker ainda está numa versão antiga. Atualize o worker para cadastrar a Steam por aqui.':'Aguardando o worker ficar online.';
  if(!state.steam.enabled)return 'O banco já está pronto, mas o worker ainda não reiniciou com ele. Reinicie o worker (ou faça o próximo push).';
  return '';
}
function renderSteam(){
  const note=steamSetupNote();
  // A login that just finished counts at once (the worker's snapshot can take
  // up to a minute to say the same).
  const justDone=steamReq?.status==='done';
  const s={...(state.steam||{}),...(justDone?{configured:true,steamIdTail:steamReq.steam_id_tail||state.steam?.steamIdTail}:{})};
  const badge=$('#steamBadge');
  badge.textContent=s.configured?`Conectada${s.steamIdTail?` · final ${s.steamIdTail}`:''}`:'Não cadastrada';
  badge.className=`pill ${s.configured?'ok':'warn'}`;
  $('#steamSummary').textContent=s.configured?
    'O worker já entra sozinho com esta Steam. Entre de novo só se a sessão expirar, ou para colocar a Steam num worker novo.':
    'Entre uma vez com a conta Steam que tem o Umamusume (Global). Depois disso o worker entra sozinho.';
  // One <span>: .alert is a grid and would put each piece on its own line.
  const setup=$('#steamSetup');setup.hidden=!note;setup.innerHTML=note?`<span>${note}</span>`:'';
  const active=steamActive(steamReq?.status);
  $('#steamSubmit').disabled=!!note||steamBusy||active;
  $('#steamSubmit').textContent=active?'Login em andamento…':s.configured?'Entrar de novo':'Entrar na Steam';
  const [cls,label]=STEAM_STATUS[steamReq?.status]||['','—'];
  const rb=$('#steamReqBadge');rb.hidden=!steamReq;rb.textContent=label;rb.className=`pill ${cls}`;
  const msg=$('#steamMessage');
  msg.textContent=steamReq?(steamReq.message||(steamReq.status==='pending'?'Na fila. O worker começa em até 15 s.':'—')):'Nenhum login enviado ainda.';
  msg.classList.toggle('err',steamReq?.status==='error');
  const form=$('#steamCodeForm');form.hidden=!active;
  $('#steamCode').closest('.field').hidden=steamReq?.status!=='needs_code';
  $('#steamCodeSubmit').hidden=steamReq?.status!=='needs_code';
  clearTimeout(steamTimer);
  // While a login is open, follow it closely (Steam Guard waits for you).
  if(active&&state.view==='steam')steamTimer=setTimeout(()=>void refreshSteam(),2500);
}
async function refreshSteam(){
  if(!account||!db)return;
  const {data,error}=await db.from('oguri_steam_logins').select('id,account_name,status,guard_kind,guard_detail,message,steam_id_tail,created_at,updated_at')
    .order('created_at',{ascending:false}).limit(1);
  if(error){steamMissing=['42P01','PGRST205'].includes(error.code)||/does not exist|schema cache/i.test(error.message||'');}
  else{steamMissing=false;steamReq=data?.[0]||null;}
  if(state.view==='steam')renderSteam();
}
async function startSteamLogin(event){
  event.preventDefault();
  if(!account||!db||steamBusy)return;
  const accountName=$('#steamUser').value.trim(),password=$('#steamPassword').value,sharedSecret=$('#steamShared').value.trim();
  const v=$('#steamValidation');v.textContent='';
  const problem=steamLoginProblem({accountName,password});if(problem){v.textContent=problem;return;}
  if(state.steam?.configured&&!confirm('Já existe uma Steam cadastrada. Entrar de novo com a MESMA conta só renova a sessão; uma conta diferente será recusada se houver contas no cofre. Continuar?'))return;
  steamBusy=true;renderSteam();
  try{
    const box=await sealSteamLogin({publicKey:state.steam?.publicKey,accountName,password,sharedSecret});
    const {error}=await db.rpc('oguri_steam_login_start',{p_account_name:accountName,p_box:box});
    if(error)throw error;
    $('#steamPassword').value='';$('#steamShared').value='';
    toast('Login enviado. Fique de olho no app Steam do celular.');
    await refreshSteam();
  }catch(error){v.textContent=error?.message||'Não foi possível enviar o login.';}
  finally{steamBusy=false;renderSteam();}
}
async function sendSteamCode(event){
  event.preventDefault();
  if(!steamReq||!db)return;
  const code=$('#steamCode').value.trim().toUpperCase();
  if(!/^[A-Z0-9]{5}$/.test(code)){toast('O código tem 5 letras ou números.');return;}
  const btn=$('#steamCodeSubmit');btn.disabled=true;
  try{
    const {data,error}=await db.rpc('oguri_steam_login_code',{p_id:steamReq.id,p_code:code});
    if(error)throw error;
    $('#steamCode').value='';
    toast(data?'Código enviado ao worker.':'Este login não está mais esperando código.');
    await refreshSteam();
  }catch(error){toast(error?.message||'Não foi possível enviar o código.');}
  finally{btn.disabled=false;}
}
async function cancelSteamLogin(){
  if(!steamReq||!db)return;
  try{const {error}=await db.rpc('oguri_steam_login_cancel',{p_id:steamReq.id});if(error)throw error;toast('Login cancelado.');await refreshSteam();}
  catch(error){toast(error?.message||'Não foi possível cancelar.');}
}

/* ---------------- history ---------------- */
function renderHistory(){
  if(!state.selected||!state.jobs.some(j=>j.id===state.selected))state.selected=state.jobs[0]?.id||null;
  setHTML('#jobList',state.jobs.length?state.jobs.map(j=>{
    const acc=j.accounts||[];const ok=acc.filter(a=>a.status==='done').length;
    return `<button type="button" class="job ${j.id===state.selected?'active':''}" data-job="${safe(j.id)}"><b>${safe(fmtTime(j.startedAt||j.createdAt))}</b>${pill(j.status)}<small>${acc.length} contas · ${ok} ok</small></button>`;
  }).join(''):'<p class="empty">Nenhuma execução registrada.</p>');
  const job=state.jobs.find(j=>j.id===state.selected);
  const ups=(job?.accounts||[]).filter(a=>teamRankUp(a)).length;
  setHTML('#jobDetails',job?`<div class="det-head"><h3>Dailies · ${safe(fmtTime(job.startedAt||job.createdAt))}</h3>${pill(job.status)}</div>
    ${ups?`<p class="rank-note">▲ Team Rank subiu em ${ups} conta${ups===1?'':'s'} nesta execução.</p>`:''}
    ${job.error?`<p class="err-line">${safe(hideInternals(job.error))}</p>`:''}
    <div class="list">${(()=>{const acc=job.accounts||[];qSource.h=new Map(acc.map(a=>[`h${a.index}`,a]));
      return acc.slice(0,LIST_CAP).map(a=>qItem(a,'h',hideInternals(a.phase||''))).join('')+(acc.length>LIST_CAP?`<p class="more-note">+${acc.length-LIST_CAP} contas</p>`:'')||'<p class="empty">Sem contas.</p>';})()}</div>`:
    '<p class="empty">Selecione uma execução.</p>');
}

/* ---------------- diagnostics ---------------- */
const CYCLE={waiting:'Aguardando',uncertain:'Conferindo no jogo',...STATUS};
const SCHED={disabled:'Desativado',ready:'Pronto para iniciar',running:'Executando',blocked:'Bloqueado',cooldown:'Aguardando nova tentativa',
  exhausted:'Tentativas esgotadas','waiting-reset':'Aguardando o reset','paused-factory':'Pausado pela Factory',revalidating:'Conferindo no jogo',
  'restart-stopping':'Reiniciando (parando etapa)','restart-blocked':'Reinício aguardando liberação','restart-queued':'Reinício na fila'};
function kv(pairs){return pairs.map(([k,v])=>`<div><span>${safe(k)}</span><span>${safe(v??'—')}</span></div>`).join('');}
function renderDiag(){
  const r=state.readiness,s=state.scheduler,v=r.clientVersions||{};
  const ready=!!r.readyForDailies;
  const h=$('#health');h.textContent=ready?'Pronto':'Bloqueado';h.className=`pill ${ready?'ok':'err'}`;
  $('#readinessList').innerHTML=kv([
    ['Dailies liberadas',ready?'sim':'não'],['Escrita no jogo',r.writesEnabled?'habilitada':'desabilitada'],
    ['Steam',r.hasSteam?'conectada':'desconectada'],['Perfil cliente',r.hasClient?'ok':'ausente'],
    ['Versão do jogo',v.appVersion?`APP ${v.appVersion} · RES ${v.resourceVersion} (${({confirmed_session:'confirmada',operator_override:'definida manualmente'})[v.source]||'não confirmada'})`:'não confirmada'],
    ['Factory',r.factoryRecovery?`${r.factoryRecovery.status} · ${r.factoryRecovery.label||''} ${hideInternals(r.factoryRecovery.error||r.factoryRecovery.phase||'')}`:'livre'],
    ...(r.blockedReasons||[]).map((x,i)=>[`Bloqueio ${i+1}`,hideInternals(x)]),
  ]);
  $('#schedulerList').innerHTML=kv([
    ['Ativo',s.enabled?'sim':'não'],['Ciclo',s.cycleKey],['Status do ciclo',CYCLE[s.cycleStatus]||statusLabel(s.cycleStatus)],['Estado',SCHED[s.state]||s.state||'—'],
    ['Tentativas',`${s.attempts||0}/${s.maxAttempts||0}`],['Próxima tentativa',s.nextRetryAt?fmtTime(s.nextRetryAt):'—'],
    ['Reinício pendente',s.restartPending?'sim':'não'],['Motivo',s.reason?hideInternals(s.reason):'—'],['Erro de reinício',s.restartError?hideInternals(s.restartError):'—'],
    ['Última atualização',latestHeartbeat?fmtTime(latestHeartbeat):'—'],
  ]);
  const job=currentJob();
  // Only stages that need attention: the team-rank lock and Team Rank news are not problems.
  const issuesOf=a=>Object.entries(a.sections||{}).flatMap(([sec,it])=>Object.entries(it||{})
    .filter(([n])=>sec!=='SALDO'&&!hiddenStage(sec,n)).map(([n,val])=>[sec,n,stageText(n,val)])
    .filter(([,,val])=>['warn','err'].includes(tone(val))).map(([sec,n,val])=>`${sec} · ${n}: ${hideInternals(val)}`));
  // A record marked partial only because of the old raw 205 is not listed.
  const fails=(job?.accounts||[]).filter(a=>['failed','interrupted'].includes(a.status)||(a.status==='partial'&&issuesOf(a).length));
  $('#failureList').innerHTML=(job?.error?`<div class="fail"><b>Lote</b><span class="err-line">${safe(hideInternals(job.error))}</span></div>`:'')+
    (fails.length?fails.map(a=>{
      const sys=a.sections?.SISTEMA||{};
      const pend=issuesOf(a);
      return `<div class="fail"><b>${safe(a.label)} ${pill(a.status)}</b><span class="err-line">${safe(hideInternals(sys['Diagnóstico']||a.phase||''))}</span>${pend.slice(0,6).map(p=>`<small class="muted">${safe(p)}</small>`).join('')}</div>`;
    }).join(''):(job?.error?'':'<p class="empty">Nenhuma falha no último ciclo.</p>'));
  $('#logOutput').textContent=job?.logs?.length?job.logs.slice(-150).map(l=>`[${shortTime(l.at)}] ${hideInternals(l.text)}`).join('\n'):
    'Sem atividades.';
  const alert=!ready||job?.status==='failed'||fails.some(a=>a.status==='failed');
  $('#diagAlert').hidden=!alert;
}

/* ---------------- factory ---------------- */
function factoryIsPaused(job){return job?.status==='pending'&&/^(?:Pausa de 1 hora|Pausa segura)/.test(String(job?.phase||''));}
function factoryStatus(status,phase=''){
  if(status==='pending'&&/^Pausa de 1 hora/.test(phase))return 'Pausa 1 h';
  if(status==='pending'&&/^Pausa segura/.test(phase))return 'Cedendo às dailies';
  return ({pending:'Na fila',running:'Executando',done:'Concluído',failed:'Falhou',interrupted:'Interrompido'})[status]||status||'—';
}
const FACTORY_BATCH_LIMIT=1000,FACTORY_MAX_INDEX=999999,FACTORY_NAME_LIMIT=15;
function factoryNames(){
  const prefix=$('#factoryPrefix').value.trim().normalize('NFC');
  const start=Number($('#factoryStart').value),count=Number($('#factoryCount').value);
  if(!Number.isInteger(count)||count<1||count>FACTORY_BATCH_LIMIT)return {error:'Escolha de 1 a 1.000 contas por lote.'};
  if(!Number.isInteger(start)||start<0||start+count-1>FACTORY_MAX_INDEX)return {error:'Índice deve ficar entre 0 e 999.999.'};
  const width=Math.max(2,String(count).length,String(start+count-1).length);
  const maxPrefix=FACTORY_NAME_LIMIT-width;
  if(!/^[\p{L}\p{N} _-]+$/u.test(prefix)||/ {2,}/.test(prefix))return {error:'Prefixo: letras, números, espaço, hífen ou _.'};
  if(Array.from(prefix).length>maxPrefix)return {error:`Prefixo longo: máximo ${maxPrefix} caracteres (${width} dígitos reservados).`};
  if(state.accounts.some(a=>String(a.label).toLowerCase().startsWith(prefix.toLowerCase())&&
    Array.from({length:count},(_,n)=>prefix+String(start+n).padStart(width,'0')).some(n=>n.toLowerCase()===String(a.label).toLowerCase())))
    return {error:'Algum nome do intervalo já existe nas contas.'};
  return {names:Array.from({length:count},(_,n)=>prefix+String(start+n).padStart(width,'0')),prefix,start,count,width,maxPrefix};
}
function previewFactory(){
  const p=factoryNames();
  const count=Number($('#factoryCount').value),start=Number($('#factoryStart').value);
  const width=Number.isInteger(start)&&Number.isInteger(count)&&count>0?Math.max(2,String(count).length,String(start+count-1).length):2;
  $('#factoryPrefixLimit').textContent=`Prefixo até ${Math.max(0,FACTORY_NAME_LIMIT-width)} caracteres · ${width} dígitos · nome final ≤ 15`;
  $('#factoryPreview').textContent=p.error?'—':p.names.length>5?`${p.names.slice(0,3).join(' · ')} … ${p.names.at(-1)}`:p.names.join(' · ');
  const v=$('#factoryValidation');v.textContent=p.error||`${p.count} conta(s) · ritmo máx. 10/h`;v.classList.toggle('valid',!p.error);
  $('#factoryStartButton').disabled=!!p.error||factoryBusy;
}
function autoFactoryIndex(){
  if(factoryStartChanged)return;
  const prefix=$('#factoryPrefix').value.trim(),lower=prefix.toLowerCase();
  const idx=state.accounts.map(a=>String(a.label||'')).filter(l=>l.toLowerCase().startsWith(lower))
    .map(l=>l.slice(prefix.length)).filter(s=>/^\d+$/.test(s)).map(Number);
  if(idx.length)$('#factoryStart').value=String(Math.max(...idx)+1);
}
const range=j=>{const w=Math.max(2,String(j.count).length,String(j.start_index+j.count-1).length);
  return `${j.prefix}${String(j.start_index).padStart(w,'0')} → ${j.prefix}${String(j.start_index+j.count-1).padStart(w,'0')}`;};
function renderFactory(){
  const cur=factoryRuns[0];
  factoryBusy=factoryRuns.some(j=>['pending','running'].includes(j.status));
  autoFactoryIndex();previewFactory();
  const b=$('#factoryCurrentBadge');b.textContent=factoryStatus(cur?.status,cur?.phase);
  b.className=`pill ${cur?.status==='done'?'ok':cur?.status==='failed'?'err':cur?.status==='running'?'running':cur?.status==='pending'?'warn':''}`;
  $('#factoryCreated').textContent=Number(cur?.created_count||0);
  $('#factorySkipped').textContent=Number(cur?.skipped_count||0);
  const done=Number(cur?.processed_count||0),total=Number(cur?.count||0);
  $('#factoryProcessed').textContent=`${done}/${total}`;
  $('#factoryProgressBar').style.width=`${total?Math.round(done/total*100):0}%`;
  $('#factoryProgressBar').parentElement.classList.toggle('running',cur?.status==='running');
  $('#factoryNow').textContent=cur?(cur.last_label||range(cur)):'Nenhum lote iniciado.';
  $('#factoryPhase').textContent=hideInternals(cur?.last_error||cur?.phase||'—');
  $('#factoryEvents').textContent=Array.isArray(cur?.events)&&cur.events.length?cur.events.slice(-20).map(e=>`[${shortTime(e.at)}] ${hideInternals(e.text)}`).join('\n'):'Sem atividades.';
  $('#factoryJobList').innerHTML=factoryRuns.length?factoryRuns.map(j=>`<div class="f-job"><div><b class="mono">${safe(range(j))}</b><small>${safe(fmtTime(j.created_at))} · ${safe(j.created_count)} criada(s) · ${safe(j.skipped_count)} ignorada(s)${j.last_error?` · ${safe(hideInternals(j.last_error))}`:''}</small></div><span class="pill ${j.status==='done'?'ok':j.status==='failed'?'err':j.status==='running'?'running':'warn'}">${safe(factoryStatus(j.status,j.phase))}</span></div>`).join(''):'<p class="empty">Nenhum lote registrado.</p>';
}
async function refreshFactory(){
  if(!account||!db)return;
  const {data,error}=await db.from('oguri_factory_jobs').select('id,owner_id,prefix,start_index,count,status,processed_count,created_count,skipped_count,phase,last_label,last_error,events,created_at,started_at,completed_at').order('created_at',{ascending:false}).limit(15);
  if(error){if(state.view==='factory')toast('Não foi possível ler os lotes da Factory.');return;}
  factoryRuns=data||[];renderFactory();
  const pwd=await db.from('oguri_account_requests').select('status,message,created_at')
    .eq('kind','factory_password').order('created_at',{ascending:false}).limit(1);
  if(!pwd.error){factoryPwdReq=pwd.data?.[0]||null;renderFactoryPwd();}
}
// Factory gives every new account this Data Link password. It is set once per
// user and travels like a manual account's password: the worker stores it in
// the encrypted vault and erases it from the request.
function renderFactoryPwd(){
  const el=$('#factoryPwdState');if(!el)return;
  const has=state.factory?.hasPassword===true,req=factoryPwdReq;
  let text='',tone='';
  if(req?.status==='pending')text='Enviada. O worker salva em até 30 s.';
  else if(req?.status==='error'&&!has&&!/Substituído/.test(req.message||'')){text=hideInternals(req.message||'Não foi possível salvar.');tone='bad';}
  else if(has){text='Senha definida. Para trocar, digite outra (as contas já criadas não mudam).';tone='ok';}
  else if(state.factory){text='Defina a senha antes de criar o primeiro lote.';tone='bad';}
  el.textContent=text;el.dataset.tone=tone;
}
async function saveFactoryPwd(e){
  e.preventDefault();
  if(!account||!db)return;
  const input=$('#factoryPwd'),pwd=input.value;
  if(!/^[A-Za-z0-9]{8,16}$/.test(pwd)||!/[A-Za-z]/.test(pwd)||!/[0-9]/.test(pwd))
    return toast('Senha: 8 a 16 letras e números, com pelo menos uma letra e um número.');
  const btn=$('#factoryPwdSubmit');btn.disabled=true;
  try{
    const {error}=await db.rpc('oguri_request_factory_password',{p_password:pwd});
    if(error){
      if(error.code==='PGRST202'||/function .* does not exist|schema cache/i.test(error.message||''))
        throw new Error('Rode setup/factory-senha.sql no Supabase antes.');
      throw error;
    }
    input.value='';toast('Senha enviada. O worker salva em até 30 s.');
    factoryPwdReq={status:'pending'};renderFactoryPwd();
  }catch(err){toast(err?.message||'Não foi possível enviar a senha.');}
  finally{btn.disabled=false;}
}
async function startFactory(e){
  e.preventDefault();
  if(!account||!db||factoryBusy)return;
  const p=factoryNames();if(p.error)return toast(p.error);
  if(state.factory&&!state.factory.hasPassword)return toast('Salve antes a senha do Data Link das contas novas.');
  if(!$('#factoryAck').checked)return toast('Confirme a operação antes de iniciar.');
  if(!confirm(`Criar ${p.count} conta(s), de ${p.names[0]} até ${p.names.at(-1)}?`))return;
  $('#factoryStartButton').disabled=true;
  try{
    const {error}=await db.from('oguri_factory_jobs').insert({owner_id:account.id,prefix:p.prefix,start_index:p.start,count:p.count});
    if(error)throw error;
    $('#factoryAck').checked=false;factoryStartChanged=false;toast('Lote na fila. A criação começa na próxima janela segura.');
    await refreshFactory();
  }catch(err){toast('Não foi possível criar o lote. Tente novamente.');}
  finally{previewFactory();}
}

/* ---------------- settings (theme) ---------------- */
let accent=loadAccent();
let hueDragging=false;
// The hue bar is painted with the current colour's saturation/lightness, so
// every point on it is exactly the colour you get by dropping the thumb there.
function paintHueBar(){
  const {s,l}=barTone(accent);
  const stops=Array.from({length:13},(_,i)=>`${hslToHex(i*30,s,l)} ${(i/12*100).toFixed(2)}%`).join(',');
  $('#themeHue').style.setProperty('--hue-bar',`linear-gradient(90deg,${stops})`);
}
function renderSettings(){
  const box=$('#themeSwatches');
  if(!box.childElementCount)box.innerHTML=PRESETS.map(p=>
    `<button type="button" class="swatch" role="radio" data-hex="${p.hex}" style="--c:${p.hex}"><i></i>${safe(p.name)}</button>`).join('');
  for(const b of box.children)b.setAttribute('aria-checked',String(b.dataset.hex===accent));
  if(!hueDragging){$('#themeHue').value=String(Math.round(hexToHsl(accent).h)%360);paintHueBar();}
  if(document.activeElement!==$('#themeHex'))$('#themeHex').value=accent;
}
let accentFrame=0;
function setAccent(hex){
  const next=normalizeHex(hex);if(!next)return;
  accent=next;
  // Sliders fire on every pixel of movement: apply once per frame.
  cancelAnimationFrame(accentFrame);
  accentFrame=requestAnimationFrame(()=>{applyAccent(accent);renderSettings();});
}
function slideHue(e){
  hueDragging=true;
  const {s,l}=barTone(accent);
  const hex=hslToHex(Number(e.target.value),s,l);
  $('#themeHex').value=hex;
  setAccent(hex);
}

/* ---------------- commands ---------------- */
async function restartDailies(){
  if(!account||!db||restartBusy||restartQueued||state.scheduler.restartPending||!state.scheduler.enabled)return;
  restartBusy=true;restartCommandError=false;renderOverview();
  try{await requestDailyRestart(db);restartQueued=true;toast('Reinício solicitado.');}
  catch(err){restartCommandError=true;toast('Não foi possível reiniciar agora. Tente novamente.');}
  finally{restartBusy=false;renderOverview();}
}
async function refreshRestart(){
  if(!account||!db)return;
  try{restartQueued=await getDailyRestartPending(db);if(!restartQueued)restartCommandError=false;renderOverview();}catch{}
}
async function clearFactoryLogs(){
  if(!account||!db)return;
  if(!confirm('Limpar os logs da Factory? Lotes concluídos ou com falha saem da lista; lotes na fila ou em andamento não são tocados. As contas criadas continuam salvas.'))return;
  const btn=$('#factoryClear');btn.disabled=true;
  try{
    const {data,error}=await db.rpc('oguri_clear_factory_logs');
    if(error)throw error;
    toast(`Logs da Factory limpos (${Number(data)||0} lote(s) removido(s)).`);
    await refreshFactory();
  }catch(err){toast('Não foi possível limpar os logs agora. Tente novamente.');}
  finally{btn.disabled=false;}
}
async function clearHistory(){
  if(!account||!confirm('Limpar o histórico de execuções? O total de Carats é mantido.'))return;
  const {error}=await db.from('oguri_panel_commands').insert({owner_id:account.id,kind:'clear_history'});
  // The worker never clears while a run is active: say so instead of
  // leaving the click looking ignored for hours.
  const busy=!!state.running||currentJob()?.status==='running';
  toast(error?'Não foi possível solicitar a limpeza.':busy?'Limpeza solicitada. Ela é aplicada quando a rodada atual terminar.':'Limpeza solicitada.');
}

/* ---------------- data ---------------- */
function render(){
  renderOverview();
  if(state.view==='accounts')renderAccounts();
  if(state.view==='runs')renderHistory();
  if(state.view==='diag')renderDiag(); else renderDiagAlertOnly();
  if(state.view==='factory')renderFactory();
  if(state.view==='steam')renderSteam();
}
function renderDiagAlertOnly(){
  const job=currentJob();
  $('#diagAlert').hidden=!(state.readiness.readyForDailies===false||job?.status==='failed'||(job?.accounts||[]).some(a=>a.status==='failed'));
}
function apply(payload){
  state.accounts=payload.accounts||[];
  for(const [id,entry] of pendingToggles){const row=state.accounts.find(a=>String(a.trainer_id)===id);if(row&&row.enabled===entry.desired)pendingToggles.delete(id);}
  persistToggles();
  state.jobs=payload.jobs?.jobs||[];state.running=payload.jobs?.running||null;state.last=payload.jobs?.last||null;
  state.readiness=payload.readiness||{};state.scheduler=payload.scheduler||{};state.steam=payload.steam||null;state.factory=payload.factory||null;renderFactoryPwd();
  setCarats(payload.carats||state.carats,caratVisible===null);
  render();
}
function link(online,text){
  $('#connection').textContent=text;
  for(const dot of [$('#connectionDot'),$('#connectionDotMobile')]){
    dot.classList.toggle('connected',online);dot.classList.toggle('stale',!online);dot.title=text;}
  $('#heartbeat').textContent=latestHeartbeat?`atualizado ${shortTime(latestHeartbeat)}`:'—';
}
async function refresh(){
  if(!account||!db||loading)return;
  loading=true;
  try{
    // One monitor row per user (multi-user schema); RLS also limits it to the owner.
    const {data,error}=await db.from('oguri_monitor_state').select('payload,heartbeat_at').eq('owner_id',account.id).maybeSingle();
    if(error)throw error;
    if(data?.payload){
      const changed=data.heartbeat_at!==latestHeartbeat;
      latestHeartbeat=data.heartbeat_at;if(changed)apply(data.payload);
      const age=Date.now()-Date.parse(latestHeartbeat);
      link(age<135000,age<135000?'Online':`Sem sinal há ${Math.round(age/60000)} min`);
    }else{
      // No worker has published for THIS user yet: show an empty panel.
      if(state.accounts.length||state.jobs.length)clearUserData();
      link(false,'Aguardando o worker desta conta');
    }
  }catch{link(false,'Sem conexão');}
  finally{loading=false;}
}

/* ---------------- auth ---------------- */
// Everything shown belongs to the signed-in user. On sign-out, or when a
// different user signs in on the same tab, wipe it all from memory and from
// the screen: the next user must never see the previous one's data.
function clearUserData(){
  Object.assign(state,{accounts:[],jobs:[],last:null,running:null,readiness:{},scheduler:{},
    carats:{totalEarned:0,ratePerMinute:0},steam:null,factory:null,selected:null});
  factoryPwdReq=null;
  latestHeartbeat=null;factoryRuns=[];factoryBusy=false;restartQueued=false;restartCommandError=false;
  accountRequests=[];requestsMissing=false;orderDraft=null;
  steamReq=null;steamMissing=false;clearTimeout(steamTimer);
  pendingToggles.clear();persistToggles();openItems.clear();
  qSource.o=new Map();qSource.h=new Map();htmlCache.clear();liveBarKey=null;
  caratVisible=null;setCarats({totalEarned:0,ratePerMinute:0},true);
  render();renderFactory();renderRequests();
  link(false,'Aguardando conexão');
}

function hideBoot(){const b=$('#bootScreen');if(!b||b.hidden)return;b.classList.add('out');setTimeout(()=>{b.hidden=true;},260);}
function showLogin(msg=''){if(account)clearUserData();account=null;hideBoot();$('#shell').hidden=true;$('#authScreen').hidden=false;$('#authError').textContent=msg;}
function showApp(){hideBoot();$('#authError').textContent='';$('#shell').hidden=false;$('#authScreen').hidden=true;}
async function activate(session){
  if(!session?.user){showLogin();return;}
  try{
    const {data,error}=await db.from('oguri_owner_access').select('user_id').eq('user_id',session.user.id).maybeSingle();
    if(error)throw error;
    if(!data)throw new Error('Este usuário não possui acesso ao painel.');
    if(account?.id!==session.user.id)clearUserData();
    account=session.user;await refresh().catch(()=>{});showApp();await refreshFactory();await refreshRestart();
  }catch(e){await db.auth.signOut();showLogin(e.message||'Acesso indisponível.');}
}

/* ---------------- wiring ---------------- */
$$('.nav').forEach(b=>b.addEventListener('click',()=>view(b.dataset.view)));
const toggleQ=e=>{const item=e.target.closest('.q-item');if(!item)return;const k=item.dataset.q;
  const open=!openItems.has(k);if(open)openItems.add(k);else openItems.delete(k);
  const box=item.querySelector('.q-detail');
  if(open&&!box){const a=qSource[k[0]]?.get(k);if(a)item.insertAdjacentHTML('beforeend',`<div class="q-detail">${stagesMarkup(a)}</div>`);}
  else if(!open&&box)box.remove();};
$('#overviewAccounts').addEventListener('click',toggleQ);
$('#jobDetails').addEventListener('click',toggleQ);
$('#queueFilter').addEventListener('input',debounce(renderOverview));
$('#restartDailies').addEventListener('click',restartDailies);
$('#clearHistory').addEventListener('click',clearHistory);
$('#refreshHistory').addEventListener('click',refresh);
$('#accountFilter').addEventListener('input',debounce(renderAccounts));
$('#accountScope').addEventListener('change',renderAccounts);
$('#accountsList').addEventListener('change',e=>{if(orderDraft)orderInput(e);else toggleAccount(e);});
$('#accountsList').addEventListener('click',orderClick);
$('#accountsList').addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.closest('[data-pos]')){e.preventDefault();orderInput(e);}});
$('#accountAddToggle').addEventListener('click',()=>toggleManage());
$('#accountAddForm').addEventListener('submit',addAccount);
$('#accountOrganize').addEventListener('click',startOrganize);
$('#orderCancel').addEventListener('click',stopOrganize);
$('#orderSave').addEventListener('click',saveOrder);
$('#steamForm').addEventListener('submit',startSteamLogin);
$('#steamCodeForm').addEventListener('submit',sendSteamCode);
$('#steamCancel').addEventListener('click',cancelSteamLogin);
$('#factoryPrefix').addEventListener('input',()=>{autoFactoryIndex();previewFactory();});
$('#factoryCount').addEventListener('input',previewFactory);
$('#factoryStart').addEventListener('input',()=>{factoryStartChanged=true;previewFactory();});
$('#factoryForm').addEventListener('submit',startFactory);
$('#factoryPwdForm').addEventListener('submit',saveFactoryPwd);
$('#factoryRefresh').addEventListener('click',refreshFactory);
$('#factoryClear').addEventListener('click',clearFactoryLogs);
$('#jobList').addEventListener('click',e=>{const id=e.target.closest('[data-job]')?.dataset.job;if(id){state.selected=id;renderHistory();}});
const signOut=async()=>{if(db)await db.auth.signOut();showLogin();};
$('#logout').addEventListener('click',signOut);
$('#logoutMobile').addEventListener('click',signOut);
$('#themeSwatches').addEventListener('click',e=>{const b=e.target.closest('.swatch');if(b)setAccent(b.dataset.hex);});
$('#themeHue').addEventListener('input',slideHue);
for(const ev of ['change','pointerup','blur'])$('#themeHue').addEventListener(ev,()=>{hueDragging=false;paintHueBar();});
$('#themeHex').addEventListener('input',e=>{const v=e.target.value.trim();setAccent(v.startsWith('#')?v:'#'+v);});
$('#themeHex').addEventListener('blur',renderSettings);
$('#themeReset').addEventListener('click',()=>setAccent(DEFAULT_ACCENT));
$('#authForm').addEventListener('submit',async e=>{
  e.preventDefault();if(!db)return showLogin('Painel indisponível no momento.');
  const btn=$('#authSubmit');btn.disabled=true;$('#authError').textContent='';
  try{
    const {data,error}=await db.auth.signInWithPassword({email:$('#authEmail').value.trim(),password:$('#authPassword').value});
    if(error)throw error;$('#authPassword').value='';await activate(data.session);
  }catch{showLogin('E-mail, senha ou acesso inválido.');}
  finally{btn.disabled=false;}
});
setInterval(()=>{for(const [id,e] of pendingToggles)if(Date.now()-e.at>90000){pendingToggles.delete(id);persistToggles();renderAccounts();}},5000);
setInterval(()=>{$('#clock').textContent=new Date().toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});},1000);
let lastFactory=0,lastRestart=0;
setInterval(()=>{if(!account)return;refresh();
  if(state.view==='factory'||Date.now()-lastFactory>30000){lastFactory=Date.now();refreshFactory();}
  if(Date.now()-lastRestart>20000){lastRestart=Date.now();refreshRestart();}
  if(state.view==='accounts'&&accountRequests.some(r=>r.status==='pending'))refreshRequests();},10000);
window.addEventListener('focus',()=>{if(account){refresh();refreshRestart();}});
if(import.meta.env.DEV&&location.hash.startsWith('#preview')){
  // Local design preview only (npm run dev → /#preview). Not in production builds.
  import('./preview-data.js').then(({previewPayload,previewRequests,previewSteamRequest})=>{
    account={id:'preview'};showApp();latestHeartbeat=new Date().toISOString();
    link(true,'Online');apply(previewPayload());
    const q=new URLSearchParams(location.hash.slice(9));if(q.get('accent'))accent=applyAccent('#'+q.get('accent'),{persist:false});if(q.get('view'))view(q.get('view'));
    if(q.get('manage')){accountRequests=previewRequests();toggleManage(true);} if(q.get('organize'))startOrganize(); if(q.get('open')){openItems.add(q.get('open'));render();} if(q.get('steam')==='1'){steamReq=previewSteamRequest();renderSteam();} if(q.get('steam')==='new'){state.steam={...state.steam,configured:false,steamIdTail:''};steamMissing=q.get('sql')==='0';renderSteam();}
  });
}else if(!db)showLogin('Painel indisponível no momento.');
else{
  db.auth.onAuthStateChange(evt=>{if(evt==='SIGNED_OUT')showLogin();});
  db.auth.getSession().then(({data,error})=>{if(error)return showLogin('Sessão indisponível.');activate(data.session);})
    .catch(()=>showLogin('Não foi possível verificar a sessão.'));
}
