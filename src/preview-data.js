// Synthetic data for the local design preview (npm run dev → /#preview).
// Loaded only in dev builds; contains no real account data.
export function previewPayload(){
  const now=Date.now();
  const names=Array.from({length:42},(_,i)=>`Exemplo${String(i+1).padStart(2,'0')}`);
  const accounts=names.map((label,i)=>({trainer_id:String(100000000+i*7919),label,enabled:i%9!==4,available:i!==40,carats:i%5===3?undefined:18000+((i*7919)%9000),
    ...(i===41?{manual:true,linked:false}:{})}));
  const statuses=['done','done','done','partial','done','failed','done','done','done','done','done','done','partial','done','done','done','done','done',...Array(8).fill('running'),'queued','queued'];
  const steamNames=['yakuzanagashi','musumelabrat04','oguri_alt1','oguri_alt2','oguri_alt3','oguri_alt4','oguri_alt5','oguri_alt6','oguri_alt7','oguri_alt8','oguri_alt9','oguri_alt10','oguri_alt11','oguri_alt12','oguri_alt13','oguri_alt14'];
  const jobAccounts=statuses.map((status,i)=>({index:i+1,total:38,label:names[i],status,percent:status==='running'?(i*13)%95:status==='queued'?0:100,carats:status==='queued'?undefined:23000+i*41,caratsGain:status==='done'||status==='partial'?1325:undefined,steam:status==='running'?steamNames[i-18]:undefined,
    phase:status==='running'?['Auto Career','Corridas diárias','Team Trials','Missões'][i%4]+` · Steam ${steamNames[i-18]}`:status==='queued'?'Na fila':status==='failed'?'HTTP 403 em tool/start_session':'Concluída',
    sections:{MISSÕES:{Diárias:'COLETADA',Semanais:status==='partial'?'PENDENTE':'COLETADA'},
      DAILIES:{'Team Rank':i===2?'SUBIU F → D1 · 40.558 pts':'RANK F (2.261 pts) · JÁ NO MÁXIMO COM AS VETERANS ATUAIS',
        'Daily Race':i%3===1?'LIBERA COM TEAM RANK MAIOR · ATUAL F':'3 CORRIDAS'},
      GUILDA:{Guilda:i%3===1?'INDISPONÍVEL · API 205':'NADA PENDENTE'},PRESENTES:{Caixa:'12 RECEBIDOS'},SALDO:{Carats:String(1200+i*37)},
      ...(status==='failed'?{SISTEMA:{Diagnóstico:'HTTP 403 em tool/start_session · TYPE=text/html'}}:{})}}));
  const job={id:'00000000-0000-4000-8000-000000000001',status:'running',startedAt:new Date(now-38*60000).toISOString(),
    progress:{total:38,percent:62,phase:'Corridas diárias'},accounts:jobAccounts,
    logs:Array.from({length:14},(_,i)=>({at:new Date(now-(14-i)*90000).toISOString(),text:`Conta ${names[i]}: etapa concluída`}))};
  const old={id:'00000000-0000-4000-8000-000000000002',status:'done',startedAt:new Date(now-86400000).toISOString(),
    accounts:jobAccounts.map(a=>({...a,status:'done',phase:'Concluída'}))};
  return {
    accounts,
    jobs:{jobs:[job,old],running:job.id,last:old},
    readiness:{readyForDailies:true,writesEnabled:true,hasSteam:true,hasClient:true,
      clientVersions:{appVersion:'1.36.0',resourceVersion:'10009100',source:'confirmed_session'}},
    scheduler:{enabled:true,state:'running',cycleKey:'2026-12-02',cycleStatus:'running',attempts:1,maxAttempts:3,resetTime:'12:00',jobId:job.id},
    carats:{totalEarned:184230,ratePerMinute:41.5},
    steams:{total:16,dailies:10,tails:[],list:steamNames.map((name,i)=>({name,tail:String(1000+i),busy:i<8?'dailies':i<13?'factory':'',ok:true}))},
    steam:{enabled:true,configured:true,steamIdTail:'0245',busy:false,publicKey:'BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='},
  };
}
export function previewSteamRequest(){
  return {id:'s1',account_name:'exemplo_login',status:'needs_code',guard_kind:'app',message:'Aprove o login no app Steam do celular, ou digite o código do Steam Guard.',created_at:new Date().toISOString()};
}
export function previewRequests(){
  const at=new Date().toISOString();
  return [
    {id:'r3',kind:'remove',trainer_id:'100031676',label:null,status:'pending',message:'Fora das dailies. Será removida quando a rodada atual (ou a Factory) terminar.',created_at:at},
    {id:'r2',kind:'add',trainer_id:'100324679',label:'Exemplo42',status:'done',message:'Conta Exemplo42 adicionada na posição 42. O primeiro acesso (Data Link) acontece na próxima rodada de dailies.',created_at:at},
    {id:'r1',kind:'add',trainer_id:'100007919',label:'Repetida',status:'error',message:'Esta conta já está cadastrada (Exemplo02).',created_at:at},
  ];
}
