// 브라우저 테스트용 가짜 Supabase. 실제 서버 없이 sessionStorage 에 DB 를 흉내 냅니다 (RLS·공유·기록·스키마 버전 포함).
// 가짜 Supabase (DB는 localStorage '__fakedb'에 → 탭·새로고침 사이 공유)
// window.__net: 'up' | 'lost'(저장 후 응답 유실,1회) | 'hang'(응답 없음) | 'rls'(권한 오류,1회) | 'anon'(로그인 없이 요청)
const KEY='__fakedb';
const load=()=>{ const d=JSON.parse(sessionStorage.getItem(KEY)||'{"transactions":[],"settings":[],"writes":0}'); d.shopping_items=d.shopping_items||[]; d.push_subscriptions=d.push_subscriptions||[]; d.ledger_members=d.ledger_members||[]; d.ledger_invites=d.ledger_invites||[]; d.activity_log=d.activity_log||[]; d.tx_comments=d.tx_comments||[]; d.board_posts=d.board_posts||[]; d.board_comments=d.board_comments||[]; d.todos=d.todos||[]; d.todo_checks=d.todo_checks||[]; d.logSeq=d.logSeq||0; return d; };
const save=db=>sessionStorage.setItem(KEY,JSON.stringify(db));
const netErr={message:'TypeError: Failed to fetch',code:''};
const rlsErr={message:'new row violates row-level security policy for table "transactions"',code:'42501'};
const delay=()=>new Promise(r=>setTimeout(r,40));
async function exec(fn, isWrite){
  await delay();
  if(!navigator.onLine || sessionStorage.getItem('__down')) return {data:null,error:netErr};
  if(isWrite && window.__net==='hang') return new Promise(()=>{});
  if(isWrite && window.__net==='rls'){ window.__net='up'; return {data:null,error:rlsErr}; }
  if(isWrite && window.__net==='anon') return {data:null,error:rlsErr};
  const db=load(); const out=fn(db); save(db);
  if(isWrite && window.__net==='lost'){ window.__net='up'; return {data:null,error:netErr}; }
  return out; }
// sessionStorage '__legacy'=1 → DB 업데이트(003) 전 상태: member_id / members 칸이 없음
const LV=()=>Number(sessionStorage.getItem('__legacy')||0); // 0=최신, 1=003 전, 2=004 전, 3=005 전
const tableMissing=(t)=>(t==='shopping_items' && LV()>0 && LV()<4) || (t==='push_subscriptions' && LV()>0 && LV()<7) || ((t==='activity_log'||t==='tx_comments') && LV()>0) || (BOARD_T.includes(t) && NO21()) || (t==='todos' && NO23()) || (t==='todo_checks' && NO24()); // 4 = 006 전(005까지 적용)
// 021(게시판): sessionStorage '__no021' 이거나 옛 단계면 테이블 없음. 쓴 사람만 고치고 지움, 고칠 수 있는 칸은 제목·내용뿐, 시각은 서버가 정함
const BOARD_T=['board_posts','board_comments'];
const NO21=()=>LV()>0||!!sessionStorage.getItem('__no021');
// 023(할 일): sessionStorage '__no023' 이거나 옛 단계면 테이블 없음
const NO23=()=>LV()>0||!!sessionStorage.getItem('__no023');
// 024(반복 할 일): sessionStorage '__no024' 이거나 023 전이면 todos.rule 칸·todo_checks 테이블 없음
const NO24=()=>NO23()||!!sessionStorage.getItem('__no024');
// 025(가계부 기록·할 일 복원): '__no025' 이거나 024 전이면 todos.pay 칸·restore_todos 없음
const NO25=()=>NO24()||!!sessionStorage.getItem('__no025');
// 027(추가 설정): '__no027' 이거나 025 전이면 todos.opts 칸 없음
const NO27=()=>NO25()||!!sessionStorage.getItem('__no027');
const AUTHORED=['tx_comments',...BOARD_T];
const mine=(table,r)=>!AUTHORED.includes(table)||r.author===UID();
const checkErr={data:null,error:{code:'23514',message:'violates check constraint'}};
const boardBad=(table,r)=>table==='board_posts'?(!String(r.title||'').trim()||r.title.length>60||String(r.body||'').length>2000):(!String(r.body||'').trim()||r.body.length>500);
const noTable=(t)=>({data:null,error:{code:'PGRST205',message:`Could not find the table 'public.${t}' in the schema cache`}});
const NEW6={tx:['tags','card_id','inst_months'], st:['cards']};
// 5 = 007 전(006까지 적용): device_id 칸, push_subscriptions 테이블 없음 / 6 = 008 전: favorites 칸·공유 함수 없음
// 017(버전): sessionStorage '__no017' 이거나 옛 단계면 version·ver 칸 없음
const NO17=()=>LV()>0||!!sessionStorage.getItem('__no017');
// 029(내역 시각): sessionStorage '__no029' 이거나 옛 단계면 transactions.tx_time 칸 없음
const NO29=()=>LV()>0||!!sessionStorage.getItem('__no029');
const MISSING=()=>{ const m=MISSING0(); if(NO29()) m.transactions=[...(m.transactions||[]),'tx_time']; if(NO17()){ m.transactions=[...(m.transactions||[]),'version']; m.shopping_items=[...(m.shopping_items||[]),'version']; m.settings=[...(m.settings||[]),'ver']; } if(NO27()) m.todos=NO24()?['rule','pay','opts']:NO25()?['pay','opts']:['opts']; if(NO19() && !(m.settings||[]).includes('goals')) m.settings=[...(m.settings||[]),'goals']; return m; };
const VER_T=['transactions','shopping_items','todos'];
// 019(저축 목표): sessionStorage '__no019' 이거나 옛 단계면 goals 칸 없음, save_setting 도 goals 를 모름
const NO19=()=>LV()>0||!!sessionStorage.getItem('__no019');
const SET_COLS0=['budget','members','recurring','categories','cat_budgets','cards','favorites','dismissed_subs','goals'];
const SET_COLS=SET_COLS0;
const content=(r)=>{ const o={...r}; delete o.version; delete o.device_id; return JSON.stringify(Object.keys(o).sort().map(k=>[k,o[k]])); };
// 내용이 바뀌면 version +1 (017 흉내). 설정은 바뀐 칸만 ver +1
const bump=(table,before,after)=>{ if(NO17() && table!=='todos') return after;
  if(VER_T.includes(table)){ const v=before.version??1; return {...after, version: content(before)===content({...after}) ? v : v+1}; }
  if(table==='settings'){ const ver={...(before.ver||{})}; for(const c of SET_COLS) if(JSON.stringify(before[c])!==JSON.stringify(after[c])) ver[c]=(ver[c]||0)+1; return {...after, ver}; }
  return after; };
const colVal=(r,k)=>k==='version'?(r.version??1):k==='user_id'?rowLedger(r):r[k];
const MISSING0=()=>{ const lv=LV(); const D=lv>0&&lv<6?['device_id']:[]; const F=lv>0?(lv===7?['dismissed_subs']:['favorites','dismissed_subs']):[];
  if(lv===1) return {transactions:['member_id',...NEW6.tx,...D], settings:['members','recurring','categories','cat_budgets',...NEW6.st,...F], shopping_items:D};
  if(lv===2) return {transactions:[...NEW6.tx,...D], settings:['recurring','categories','cat_budgets',...NEW6.st,...F], shopping_items:D};
  if(lv===3||lv===4) return {transactions:[...NEW6.tx,...D], settings:[...NEW6.st,...F], shopping_items:D};
  return {transactions:D, settings:F, shopping_items:D, push_subscriptions:[]}; };
// ---- 계정·공유 (008) 흉내 ----
const UID=()=>sessionStorage.getItem('__uid')||'u1';
const EMAILS={u1:'me@example.com',u2:'bob@example.com',u3:'carol@example.com'};
const ledgerOf=(db,u)=>{ const m=db.ledger_members.find(x=>x.user_id===u); return m?m.ledger_id:u; };
const OWNED=['transactions','settings','shopping_items','tx_comments','activity_log','board_posts','board_comments','todos','todo_checks'];
const LOGGED=['transactions','shopping_items'];
const strip=(r)=>{ if(!r) return null; const o={...r}; delete o.device_id; delete o.user_id; delete o.version; return o; };
const logIt=(db,table,action,before,after,id)=>{ if(LV()!==0||!LOGGED.includes(table)) return; if(action==='update'&&JSON.stringify(strip(before))===JSON.stringify(strip(after))) return;
  db.activity_log.push({id:++db.logSeq,user_id:rowLedger(after||before),actor:UID(),table_name:table,row_id:id,action,before:strip(before),after:strip(after),created_at:new Date().toISOString()}); };
const rowLedger=(r)=>r.user_id ?? 'u1'; // 예전 테스트 시드는 user_id 없이 넣음 → u1
const visible=(db,table,r)=> table==='push_subscriptions' ? (r.account_id ?? r.user_id ?? 'u1')===UID() : !OWNED.includes(table) || rowLedger(r)===ledgerOf(db,UID());
const rlsDenied=(table)=>({data:null,error:{code:'42501',message:`new row violates row-level security policy for table "${table}"`}});
const missingIn=(table, cols)=>(MISSING()[table]||[]).find(c=>cols.includes(c));
const legacy=()=>LV()>0;
function q(table){ const st={f:[],cols:'*'}; const b={
  select(c){ st.cols=c||'*'; return b }, eq(k,v){st.f.push([k,v]);return b},
  maybeSingle(){ const mc=missingIn(table, st.cols); if(mc) return exec(()=>({data:null,error:{code:'42703',message:`column ${table}.${mc} does not exist`}}));
    return exec(db=>{ const r=db[table].filter(r=>visible(db,table,r))[0]; if(!r) return {data:null,error:null}; const o={...r}; if(table==='settings'&&!NO17()) o.ver=r.ver||{}; return {data:o,error:null}; }); },
  upsert(row){ if(tableMissing(table)) return exec(()=>noTable(table), true); const mc=missingIn(table, Object.keys(row).join(',')); if(mc) return exec(()=>({error:{code:'PGRST204',message:`Could not find the '${mc}' column of '${table}' in the schema cache`}}), true);
    return exec(db=>{
    if(LV()===0 && OWNED.includes(table) && row.user_id && row.user_id!==ledgerOf(db,UID())) return rlsDenied(table);
    if(sessionStorage.getItem('__no015') && table==='settings' && Array.isArray(row.recurring) && row.recurring.length>50) return {data:null,error:{code:'23514',message:'new row for relation "settings" violates check constraint "settings_recurring_valid"'}};
    if(sessionStorage.getItem('__memo100') && (table==='transactions'||table==='shopping_items') && String(row.memo||'').length>100) return {data:null,error:{code:'23514',message:`new row for relation "${table}" violates check constraint "${table}_memo_check"`}};
    if(table==='push_subscriptions'){ row={account_id:UID(), user_id:ledgerOf(db,UID()), ...row}; if(row.user_id!==ledgerOf(db,UID())) return rlsDenied(table); }
    db.writes++;
    if(table==='settings' && row.budget>Number.MAX_SAFE_INTEGER) { return {error:{message:'value out of range for type bigint',code:'22003'}}; }
    const key=table==='settings'?'user_id':table==='push_subscriptions'?'endpoint':'id'; const i=db[table].findIndex(r=>r[key]===row[key]);
    if(i>=0){ const before=db[table][i]; db[table][i]=bump(table,before,{...db[table][i],...row}); logIt(db,table,'update',before,db[table][i],row.id); return {error:null}; }
    const _ins=(table==='settings'?{budget:0,members:[],recurring:[],categories:null,cat_budgets:{},cards:[],...row}:table==='transactions'?{member_id:null,tags:[],card_id:null,inst_months:1,...row}:row); db[table].push(_ins); logIt(db,table,'insert',null,_ins,row.id); return {error:null}; }, true); },
  insert(row){ { const mc=(table==='todos'||table==='transactions')&&!tableMissing(table)&&missingIn(table,Object.keys(row)); if(mc){ const p=exec(()=>({data:null,error:{code:'PGRST204',message:`Could not find the '${mc}' column of '${table}' in the schema cache`}}),true); return {select:()=>p, then:(a,b)=>p.then(a,b)}; } }
    if(tableMissing(table)) { const p=exec(()=>noTable(table), true); return {select:()=>p, then:(a,b)=>p.then(a,b)}; }
    let pr=null; const run=()=>(pr=pr||exec(db=>{ if(table==='tx_comments'){ row={author:UID(),created_at:new Date().toISOString(),...row}; if(row.author!==UID()||row.user_id!==ledgerOf(db,UID())) return rlsDenied(table); if(!String(row.body||'').trim()) return {error:{code:'23514',message:'check constraint'}}; }
      // 022(쓴 기기): sessionStorage '__no022' 이면 device_id 칸 없음
      if(BOARD_T.includes(table) && 'device_id' in row && sessionStorage.getItem('__no022')) return {data:null,error:{code:'PGRST204',message:`Could not find the 'device_id' column of '${table}' in the schema cache`}};
      if(BOARD_T.includes(table)){ row={author:UID(),body:'',...row,created_at:new Date().toISOString(),updated_at:null}; if(row.author!==UID()||row.user_id!==ledgerOf(db,UID())) return rlsDenied(table); if(boardBad(table,row)) return checkErr;
        if(!db[table].some(r=>r.id===row.id) && table==='board_comments' && !db.board_posts.some(p=>p.id===row.post_id&&p.user_id===row.user_id)) return {data:null,error:{code:'23503',message:'violates foreign key constraint'}}; }
      if(sessionStorage.getItem('__memo100') && (table==='transactions'||table==='shopping_items') && String(row.memo||'').length>100) return {data:null,error:{code:'23514',message:`new row for relation "${table}" violates check constraint "${table}_memo_check"`}};
      if(db[table].some(r=>r.id===row.id)) return {data:null,error:{code:'23505',message:'duplicate key value violates unique constraint'}};
      if(OWNED.includes(table) && table!=='tx_comments' && row.user_id && row.user_id!==ledgerOf(db,UID())) return rlsDenied(table);
      db.writes++; const ins=table==='transactions'?{member_id:null,tags:[],card_id:null,inst_months:1,...row}:{...row}; if(VER_T.includes(table)&&(!NO17()||table==='todos')) ins.version=1;
      db[table].push(ins); if(VER_T.includes(table)) { db.insertCalls=(db.insertCalls||0)+1; logIt(db,table,'insert',null,ins,row.id); } return {data:BOARD_T.includes(table)?[{...ins}]:VER_T.includes(table)?[{version:1}]:null,error:null}; }, true)); return {select(){ return run(); }, then(a,b){ return run().then(a,b); }}; },
  order(k,o){ st.order=[k,o&&o.ascending===false?-1:1]; return b; }, limit(n){ st.limit=n; return b; }, lt(k,v){ st.lt=[k,v]; return b; }, gte(k,v){ st.gte=[k,v]; return b; }, range(a,z){ st.range=[a,z]; return b; },
  delete(){ st.del=true; return b; },
  update(row){ st.upd=row; return b; },
  then(res,rej){ if(!st.upd && !st.del && sessionStorage.getItem('__downRead')===table) return exec(()=>({data:null,error:netErr})).then(res,rej); if(tableMissing(table)) return exec(()=>noTable(table), !!st.del).then(res,rej); const mc=!st.del && missingIn(table, st.cols); if(mc) return exec(()=>({data:null,error:{code:'42703',message:`column ${table}.${mc} does not exist`}})).then(res,rej);
    if(st.upd && BOARD_T.includes(table)) return exec(db=>{ const cols=table==='board_posts'?['title','body']:['body'];
      if(Object.keys(st.upd).some(k=>!cols.includes(k))) return {data:null,error:{code:'42501',message:`permission denied for table ${table}`}};
      const hit=db[table].filter(r=>visible(db,table,r)&&mine(table,r)&&st.f.every(([k,v])=>colVal(r,k)===v)); if(hit.some(r=>boardBad(table,{...r,...st.upd}))) return checkErr;
      db.writes++; hit.forEach(r=>Object.assign(r,st.upd,{updated_at:new Date().toISOString()})); return {data:hit.map(r=>({...r})),error:null}; }, true).then(res,rej);
    if(st.upd && (table==='todos'||table==='transactions') && missingIn(table,Object.keys(st.upd))) return exec(()=>({data:null,error:{code:'PGRST204',message:`Could not find the '${missingIn(table,Object.keys(st.upd))}' column of '${table}' in the schema cache`}}),true).then(res,rej);
    if(st.upd) return exec(db=>{ if(sessionStorage.getItem('__memo100') && (table==='transactions'||table==='shopping_items') && String(st.upd.memo||'').length>100) return {data:null,error:{code:'23514',message:`new row for relation "${table}" violates check constraint "${table}_memo_check"`}}; db.writes++; db.updateCalls=(db.updateCalls||0)+1; const hit=[];
      db[table]=db[table].map(r=>{ if(!(visible(db,table,r)&&st.f.every(([k,v])=>colVal(r,k)===v))) return r; const n=bump(table,r,{...r,...st.upd}); hit.push(n); if(st.cols!=='*') logIt(db,table,'update',r,n,r.id); return n; });
      return {data:st.cols!=='*'?hit.map(r=>({version:r.version??1})):null,error:null}; }, true).then(res,rej);
    const p = st.del ? exec(db=>{ db.writes++; const keep=[], gone=[]; for(const r of db[table]) ((visible(db,table,r)&&st.f.every(([k,v])=>colVal(r,k)===v)&&mine(table,r))?gone:keep).push(r); db[table]=keep; if(table==='board_posts') db.board_comments=db.board_comments.filter(c=>!gone.some(p=>p.id===c.post_id)); gone.forEach(r=>logIt(db,table,'delete',r,null,r.id)); return {data:st.cols!=='*'?gone.map(r=>({id:r.id})):null,error:null}; }, true)
                     : exec(db=>({data:db[table].filter(r=>visible(db,table,r)&&st.f.every(([k,v])=>r[k]===v)&&(!st.lt||r[st.lt[0]]<st.lt[1])&&(!st.gte||r[st.gte[0]]>=st.gte[1])).sort((a,c)=>st.order?(a[st.order[0]]>c[st.order[0]]?1:-1)*st.order[1]:0).slice(st.range?st.range[0]:0).slice(0,Math.min(st.limit||1e9,st.range?st.range[1]-st.range[0]+1:1e9,Number(sessionStorage.getItem('__maxRows'))||1000)).map(r=>{ const o={...r}; if(VER_T.includes(table)&&(!NO17()||table==='todos')) o.version=r.version??1; for(const c of (MISSING()[table]||[])) delete o[c]; return o; }),error:null})); return p.then(res,rej); } }; return b; }
let session=sessionStorage.getItem('__signedOut')?null:{user:{id:UID(),email:EMAILS[UID()],identities:[{}]}}; const subs=new Set();
const fnErr=(m)=>({data:null,error:{code:'P0001',message:m}});
const noFn=(fn)=>({data:null,error:{code:'PGRST202',message:`Could not find the function public.${fn} in the schema cache`}});
const RPC={
  // 017 설정 한 칸 저장 (버전 확인)
  save_setting(db,{p_col,p_value,p_base}){ if(NO17()) return noFn('save_setting');
    if(!SET_COLS.includes(p_col) || (p_col==='goals' && NO19())) return {data:null,error:{code:'22023',message:'bad_column'}};
    const lid=ledgerOf(db,UID()); let st=db.settings.find(x=>rowLedger(x)===lid);
    if(!st){ st={user_id:lid,budget:0,members:[],recurring:[],categories:null,cat_budgets:{},cards:[],favorites:[],dismissed_subs:[],goals:[],ver:{}}; db.settings.push(st); }
    const cur=(st.ver||{})[p_col]||0; db.saveSettingCalls=(db.saveSettingCalls||0)+1;
    if(p_base!=null && cur!==p_base) return {data:null,error:{code:'LV409',message:'version_conflict',details:String(cur)}};
    if(sessionStorage.getItem('__no015') && p_col==='recurring' && Array.isArray(p_value) && p_value.length>50) return {data:null,error:{code:'23514',message:'new row for relation "settings" violates check constraint "settings_recurring_valid"'}};
    if(p_col==='budget' && p_value>Number.MAX_SAFE_INTEGER) return {data:null,error:{message:'value out of range for type bigint',code:'22003'}};
    db.writes++; const i=db.settings.indexOf(st); db.settings[i]=bump('settings',st,{...st,[p_col]:p_value}); return {data:(db.settings[i].ver||{})[p_col]||0,error:null}; },
  // 016 회원 탈퇴 (sessionStorage '__no016' 이면 016 전)
  delete_account(db){ if(sessionStorage.getItem('__no016')) return noFn('delete_account');
    const me=UID();
    if(db.ledger_members.some(m=>m.ledger_id===me&&m.user_id!==me)) return {data:null,error:{code:'P0001',message:'ledger_has_members'}};
    db.writes++; db.deletedAccounts=[...(db.deletedAccounts||[]),me];
    for(const t of ['transactions','shopping_items','activity_log','push_subscriptions','todos','todo_checks']) db[t]=db[t].filter(r=>r.user_id!==me&&r.account_id!==me);
    for(const t of AUTHORED) db[t]=db[t].filter(r=>r.user_id!==me&&r.author!==me);
    db.settings=db.settings.filter(r=>r.user_id!==me); db.ledger_members=db.ledger_members.filter(m=>m.user_id!==me);
    return {data:null,error:null}; },
  // 014 백업 복원 (sessionStorage '__no014' 이면 014 전: 함수 없음)
  restore_backup(db,{p_tx=[],p_items=[],p_overwrite=false}){ if(sessionStorage.getItem('__no014')) return noFn('restore_backup');
    if(p_tx.length>1000||p_items.length>1000) return {data:null,error:{code:'22023',message:'too_many'}};
    const lid=ledgerOf(db,UID()); const r={tx_added:0,tx_updated:0,tx_skipped:0,items_added:0,items_updated:0,items_skipped:0};
    db.restoreCalls=(db.restoreCalls||0)+1; db.writes++;
    const run=(table,rows,pre)=>{ for(const row of rows){ const i=db[table].findIndex(x=>x.id===row.id);
      if(i<0){ db[table].push({...row,user_id:lid,device_id:null}); r[pre+'_added']++; continue; }
      if(rowLedger(db[table][i])!==lid){ r[pre+'_skipped']++; continue; }
      if(p_overwrite){ const cur=db[table][i]; const next={...cur,...row,user_id:lid}; if(JSON.stringify(cur)!==JSON.stringify(next)){ db[table][i]=next; r[pre+'_updated']++; } } } };
    run('transactions',p_tx,'tx'); run('shopping_items',p_items,'items');
    return {data:r,error:null}; },
  restore_todos(db,{p_todos=[],p_checks=[],p_overwrite=false}){ if(NO25()) return noFn('restore_todos');
    const lid=ledgerOf(db,UID()); const r={todos_added:0,todos_updated:0,todos_skipped:0,checks_added:0}; db.writes++;
    for(const row of p_todos){ const i=db.todos.findIndex(x=>x.id===row.id); if(i<0){ db.todos.push({...row,user_id:lid,version:1}); r.todos_added++; } else if(rowLedger(db.todos[i])!==lid) r.todos_skipped++; else if(p_overwrite){ db.todos[i]=bump('todos',db.todos[i],{...db.todos[i],...row}); r.todos_updated++; } }
    for(const row of p_checks){ const i=db.todo_checks.findIndex(x=>x.id===row.id); if(i<0){ db.todo_checks.push({...row,user_id:lid}); r.checks_added++; } else if(p_overwrite&&rowLedger(db.todo_checks[i])===lid) db.todo_checks[i]={...db.todo_checks[i],...row}; }
    return {data:r,error:null}; },
  // 013 카테고리 이름 일괄 변경 (sessionStorage '__no013' 이면 013 전: 함수 없음)
  rename_category(db,{p_type,p_from,p_to}){ if(sessionStorage.getItem('__no013')) return noFn('rename_category');
    const lid=ledgerOf(db,UID()); let n=0; db.writes++; db.renameCalls=(db.renameCalls||0)+1;
    db.transactions=db.transactions.map(r=>rowLedger(r)===lid&&r.type===p_type&&r.category===p_from?(n++,{...r,category:p_to}):r);
    return {data:n,error:null}; },
  // 020 카드 알림 자동 저장 기기 (sessionStorage '__no020' 이면 020 전: 함수 없음). 키는 해시 대신 그대로(가짜)
  create_pay_device(db,{p_token,p_name,p_person}){ if(sessionStorage.getItem('__no020')) return noFn('create_pay_device');
    if(!/^[0-9a-f]{64}$/.test(p_token||'')) return {data:null,error:{code:'22023',message:'bad_token'}};
    const nm=String(p_name||'').trim(); if(!nm||nm.length>30) return {data:null,error:{code:'22023',message:'bad_name'}};
    db.pay_devices=db.pay_devices||[]; const me=UID(); const had=db.pay_devices.find(d=>d.token===p_token);
    if(had){ if(had.account_id!==me) return {data:null,error:{code:'22023',message:'token_taken'}}; had.name=nm; had.person_id=p_person||null; return {data:had.id,error:null}; }
    if(db.pay_devices.filter(d=>d.account_id===me).length>=5) return {data:null,error:{code:'54000',message:'too_many_devices'}};
    const id='pd-'+(db.pay_devices.length+1); db.pay_devices.push({id,account_id:me,token:p_token,name:nm,person_id:p_person||null,created_at:new Date().toISOString(),last_used_at:null}); return {data:id,error:null}; },
  list_pay_devices(db){ if(sessionStorage.getItem('__no020')) return noFn('list_pay_devices');
    return {data:(db.pay_devices||[]).filter(d=>d.account_id===UID()).map(({id,name,person_id,created_at,last_used_at})=>({id,name,person_id,created_at,last_used_at})),error:null}; },
  delete_pay_device(db,{p_id}){ if(sessionStorage.getItem('__no020')) return noFn('delete_pay_device');
    const n=(db.pay_devices||[]).length; db.pay_devices=(db.pay_devices||[]).filter(d=>!(d.id===p_id&&d.account_id===UID())); return {data:db.pay_devices.length<n,error:null}; },
  my_ledger(db){ const me=UID(), lid=ledgerOf(db,me); const m=db.ledger_members.find(x=>x.user_id===me);
    return {data:{ledger_id:lid, is_owner:lid===me, person_id:m?m.person_id:null,
      people:[{user_id:lid,email:EMAILS[lid],owner:true,person_id:null}, ...db.ledger_members.filter(x=>x.ledger_id===lid).map(x=>({user_id:x.user_id,email:EMAILS[x.user_id],owner:false,person_id:x.person_id}))]},error:null}; },
  create_invite(db){ const lid=ledgerOf(db,UID()); const A='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let c=''; for(let i=0;i<10;i++) c+=A[Math.floor(Math.random()*32)];
    const exp=new Date(Date.now()+48*3600e3).toISOString(); db.ledger_invites.push({code:c,ledger_id:lid,used_by:null,expires_at:exp}); return {data:{code:c,expires_at:exp},error:null}; },
  peek_invite(db,{p_code}){ const inv=db.ledger_invites.find(x=>x.code===String(p_code).toUpperCase()); if(!inv) return fnErr('invalid_code'); if(inv.used_by) return fnErr('used');
    if(inv.ledger_id===UID()) return fnErr('own_ledger'); const st=db.settings.find(x=>rowLedger(x)===inv.ledger_id);
    return {data:{owner:EMAILS[inv.ledger_id].replace(/^(.{1,2})[^@]*/,'$1***'), members:st?st.members||[]:[], count:1+db.ledger_members.filter(x=>x.ledger_id===inv.ledger_id).length},error:null}; },
  join_ledger(db,{p_code,p_person,p_name}){ const me=UID(); const inv=db.ledger_invites.find(x=>x.code===p_code); if(!inv) return fnErr('invalid_code'); if(inv.used_by) return fnErr('used');
    if(inv.ledger_id===me) return fnErr('own_ledger'); if(db.ledger_members.some(x=>x.user_id===me)) return fnErr('already_joined'); if(db.ledger_members.some(x=>x.ledger_id===me)) return fnErr('has_members');
    let st=db.settings.find(x=>rowLedger(x)===inv.ledger_id); if(!st){ st={user_id:inv.ledger_id,budget:0,members:[],recurring:[],categories:null,cat_budgets:{},cards:[],favorites:[]}; db.settings.push(st); }
    let pid=null; const mem=st.members||[]; if(p_person && mem.some(m=>m.id===p_person)) pid=p_person; else if(p_name && mem.length<10){ pid='acct-'+me; st.members=[...mem,{id:pid,name:p_name,color:mem.length%10}]; }
    db.ledger_members.push({user_id:me,ledger_id:inv.ledger_id,person_id:pid}); inv.used_by=me;
    db.push_subscriptions.forEach(s=>{ if((s.account_id??s.user_id)===me) s.user_id=inv.ledger_id; }); return {data:{ledger_id:inv.ledger_id,person_id:pid},error:null}; },
  remove_member(db,{p_user}){ const lid=ledgerOf(db,UID()); if(!db.ledger_members.some(x=>x.user_id===p_user&&x.ledger_id===lid)) return fnErr('not_member');
    db.ledger_members=db.ledger_members.filter(x=>x.user_id!==p_user); db.push_subscriptions.forEach(s=>{ if((s.account_id??s.user_id)===p_user) s.user_id=p_user; }); return {data:null,error:null}; },
  leave_ledger(db){ return RPC.remove_member(db,{p_user:UID()}); },
};
export function createClient(){ return {
  auth:{ getSession:async()=>({data:{session}}), onAuthStateChange:(cb)=>{subs.add(cb);return {data:{subscription:{unsubscribe(){subs.delete(cb)}}}}},
    signOut:async()=>{ session=null; sessionStorage.setItem('__signedOut','1'); subs.forEach(cb=>cb('SIGNED_OUT',null)); } },
  rpc:(fn,args={})=>exec(db=>{ if(LV()!==0) return noFn(fn); const f=RPC[fn]; return f?f(db,args):noFn(fn); }, fn!=='my_ledger'&&fn!=='peek_invite'),
  from:q, channel(){const c={on(ev,f,h){ (window.__rtH=window.__rtH||[]).push([f.table,h,f,c]); return c},subscribe(){return c}};return c}, removeChannel(c){ window.__rtH=(window.__rtH||[]).filter(x=>x[3]!==c); } }; }
// 테스트에서 실시간 이벤트 흉내: window.__rt('transactions', {eventType:'INSERT', new:{...}})
// 실제 Supabase처럼: 삭제 이벤트는 기본 키만 실려서 필터(user_id=eq...) 붙은 구독엔 오지 않음, event 종류도 맞아야 함
window.__rt=(table,payload)=>{ for(const [t,h,f] of (window.__rtH||[])) {
  if(t!==table) continue; const ev=payload.eventType||'INSERT';
  if(f&&f.event&&f.event!=='*'&&f.event!==ev) continue;
  if(f&&f.filter&&ev==='DELETE') continue;
  h(payload); } };
