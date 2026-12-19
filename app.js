// Tesla Delivery Checklist: SPA vanilla. Todo queda en localStorage; sin red salvo cargar la app,
// excepto si el usuario comparte la revisión (sync.js: cifrado de extremo a extremo).
import {newSeed,validSeed,normSeed,derive,cryptoOk,Room} from './sync.js';

const LANGS={es:'Español',pt:'Português',en:'English'};
const OLD='tc:state:v1',LP='tc:list:',AK='tc:active',MK='tc:me',LK='tc:lang',TK='tc:theme';
const $=(s,r=document)=>r.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;

let QR=null,L,T,CL,lang,me,CARDS=[],BY={},room=null,peers=[],syncSt='',joinSeed='',joinOpen=false,busy='';
const ui={pin:{},conflict:{},mine:false,later:false};

// ---------- almacenamiento ----------
const rd=k=>{try{return JSON.parse(localStorage.getItem(k)||'null')}catch{return null}};
const newList=(room=null)=>({id:rid(),v:2,room,created:Date.now(),e:{},ui:{open:{'c-docs':true}}});
function lists(){const o=[];try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k&&k.startsWith(LP)){const l=rd(k);l&&l.e&&o.push(l)}}}catch{}return o.sort((a,b)=>b.created-a.created)}
function migrate(){ // v1 → v2 (el estado v1 se conserva intacto)
  const o=rd(OLD);if(!o)return null;
  const l=newList(),p=(f,v)=>{if(v!==''&&v!=null)l.e[f]={v,t:1,by:'',bid:''}};
  p('plate',o.plate);p('vin',o.vin);
  for(const [id,v] of Object.entries(o.marks||{}))p('m:'+id,v);
  for(const [id,v] of Object.entries(o.notes||{}))p('n:'+id,v);
  (o.custom||[]).forEach(c=>p('cf:'+c.id,{name:c.name||'',value:c.value||''}));
  return l;
}
function boot(){
  me=rd(MK);if(!me||!me.id){me={id:rid(),name:''};wr(MK,me)}
  let id;try{id=localStorage.getItem(AK)}catch{}
  L=(id&&rd(LP+id))||lists()[0]||migrate()||newList();
  L.ui=L.ui||{open:{}};L.ui.open=L.ui.open||{};
  activate();
}
const wr=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));return true}catch{return false}};
function activate(){try{localStorage.setItem(AK,L.id)}catch{}dirty=true;flush()}

let saveT,dirty=false,persisted=false,status='saved',quietSave=false;
const flush=()=>{clearTimeout(saveT);if(!dirty)return;
  if(wr(LP+L.id,L)){dirty=false;setStatus('saved',quietSave);quietSave=false;askPersist()}else setStatus('error')};
const save=(q)=>{quietSave=q===true&&!dirty?true:(q===true?quietSave:false);dirty=true;if(status!=='error')setStatus('saving',quietSave);clearTimeout(saveT);saveT=setTimeout(flush,200)};
function askPersist(){if(persisted)return;persisted=true;try{navigator.storage&&navigator.storage.persist&&navigator.storage.persist().catch(()=>{})}catch{}}
let hideT;
function setStatus(s,quiet){status=s;const e=document.getElementById('savestate'),b=document.getElementById('saveerr');if(!e||!T)return;
  if(!quiet){clearTimeout(hideT);e.classList.remove('off');if(s==='saved')hideT=setTimeout(()=>e.classList.add('off'),5000)}
  e.dataset.s=s;e.textContent=s==='saving'?t('saving'):s==='error'?'⚠ '+t('saveShort'):'✓ '+t('saved');
  b.hidden=s!=='error';b.textContent=s==='error'?t('saveFail'):''}
const probe=()=>{try{localStorage.setItem('tc:probe','1');localStorage.removeItem('tc:probe');return true}catch{return false}};
const pick=()=>{try{const l=localStorage.getItem(LK);if(l in LANGS)return l}catch{}
  const n=(navigator.languages||[navigator.language||'es']).map(x=>x.slice(0,2).toLowerCase()).find(x=>x in LANGS);return n||'en'};
const t=(k,v={})=>(T.ui[k]??k).replace(/\{(\w+)\}/g,(_,n)=>v[n]);

// ---------- entradas: cada campo guarda {v,t,by,bid}; gana el cambio más reciente ----------
const val=f=>L.e[f]?.v??null;
const mark=id=>val('m:'+id);
const note=id=>val('n:'+id)||'';
let lastT=0;const tick=()=>lastT=Math.max(Date.now(),lastT+1);
const sendT={};
function put(f,v,lazy){
  L.e[f]={v,t:tick(),by:me.name,bid:me.id};save();
  if(!room)return;clearTimeout(sendT[f]);
  if(lazy)sendT[f]=setTimeout(()=>room&&room.send(f,L.e[f]),500);else room.send(f,L.e[f]);
}
const flushSends=()=>{for(const f in sendT){clearTimeout(sendT[f]);delete sendT[f];room&&L.e[f]&&room.send(f,L.e[f])}};
function apply(f,rec){ // llega del servidor, que es quien decide en caso de empate
  lastT=Math.max(lastT,rec.t);const cur=L.e[f];
  if(cur&&cur.t>rec.t)return;
  if(cur&&JSON.stringify(cur.v)===JSON.stringify(rec.v)){cur.t=rec.t;return}
  if(f.startsWith('m:')&&cur&&cur.bid===me.id&&rec.bid!==me.id&&Date.now()-cur.t<10000)ui.conflict[f.slice(2)]=rec.by||t('someone');
  L.e[f]=rec;save(true);remote(f);
}
let remQ=new Set(),remT=0;
function remote(f){remQ.add(f);if(!remT)remT=requestAnimationFrame(()=>{remT=0;const q=remQ;remQ=new Set();
  const cards=new Set();let other=false;
  for(const f of q){const m=f.match(/^[mn]:(.+)$/);if(m&&BY[m[1]])cards.add(BY[m[1]].card.id);else other=true}
  if(other)soft();else{cards.forEach(c=>renderCard(c));refresh();renderShare()}})}
let pendingRender=false;
const typing=()=>{const a=document.activeElement;return a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)};
function soft(){if(typing()){pendingRender=true;refresh();renderShare();return}render()}

// ---------- modelo de checklist ----------
const allItems=()=>CARDS.flatMap(c=>c.items);
const count=list=>{const c={ok:0,bad:0,na:0,pend:0};list.forEach(i=>{const m=mark(i.id);m?c[m]++:c.pend++});return c};
const firstPending=c=>c.items.find(i=>!mark(i.id));
const cur=c=>{const p=ui.pin[c.id];return p&&c.items.some(i=>i.id===p)?p:firstPending(c)?.id};
const assignee=cid=>val('a:'+cid);
const ctitle=c=>T.card[c.id];

// ---------- arranque ----------
let stT=0;
function stuck(){stT=0;const s=document.getElementById('navsent'),n=document.querySelector('nav.chips');if(s&&n)n.classList.toggle('stuck',s.getBoundingClientRect().top<-1)}
addEventListener('scroll',()=>{if(!stT)stT=requestAnimationFrame(stuck)},{passive:true});
async function init(){
  boot();lang=pick();
  CL=await (await fetch('checklist.json')).json();
  CARDS=CL.phases.flatMap(p=>p.cards.map(c=>({...c,phase:p.id})));
  CARDS.forEach((c,i)=>{c.n=i+1;c.items.forEach(it=>BY[it.id]={it,card:c})});
  await setLang(lang);
  askPersist();if(!probe())setStatus('error');
  const out=()=>{flushSends();flush()};
  addEventListener('pagehide',out);addEventListener('beforeunload',out);addEventListener('blur',out);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')out()});
  document.addEventListener('focusout',e=>{flush();if(e.target.dataset&&(e.target.dataset.note||e.target.id==='plate'||e.target.id==='vin'||e.target.dataset.cf))flushSends();
    setTimeout(()=>{if(pendingRender&&!typing()){pendingRender=false;render()}},0)},true);
  matchMedia('(prefers-color-scheme:dark)').addEventListener&&matchMedia('(prefers-color-scheme:dark)').addEventListener('change',()=>{if(curTheme()==='auto')theme('auto')});
  if('serviceWorker' in navigator&&location.protocol!=='file:')swInit();
  addEventListener('beforeprint',buildPrint);
  addEventListener('hashchange',readHash);readHash();
  connect();
}
function swInit(){
  const had=!!navigator.serviceWorker.controller;let rl=false;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(!had||rl)return;rl=true;flush();location.reload()});
  navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).then(r=>{
    r.update().catch(()=>{});
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')r.update().catch(()=>{})});
  }).catch(()=>{});
}
async function setLang(l){
  lang=l;T=await (await fetch(`i18n/${l}.json`)).json();
  try{localStorage.setItem(LK,l)}catch{}
  document.documentElement.lang=l;
  render();
}
function theme(v){
  try{v==='auto'?localStorage.removeItem(TK):localStorage.setItem(TK,v)}catch{}
  v==='auto'?delete document.documentElement.dataset.theme:document.documentElement.dataset.theme=v;
  const m=document.querySelector('meta[name=theme-color]');
  syncPills();
  if(m)m.content=(v==='light'||(v==='auto'&&!matchMedia('(prefers-color-scheme:dark)').matches))?'#e9e9e5':'#161616';
}
const ICO={
 auto:'<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
 light:'<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
 dark:'<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>'};
const syncPills=()=>{const c=curTheme();document.querySelectorAll('[data-theme-set]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.themeSet===c));
  document.querySelectorAll('[data-lang-set]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.langSet===lang))};
const curTheme=()=>{try{return localStorage.getItem(TK)||'auto'}catch{return 'auto'}};

// ---------- revisión compartida ----------
const syncURL=r=>{let b='';try{b=localStorage.getItem('tc:sync')||''}catch{}
  return (b||((location.protocol==='https:'?'wss://':'ws://')+location.host))+'/sync/'+r};
const keys=new Map();
async function connect(){
  if(room){room.close();room=null}peers=[];syncSt='';
  if(!L.room)return renderShare();
  if(!cryptoOk()){syncSt='unavailable';return renderShare()}
  const seed=L.room,id=L.id;busy='deriving';renderShare();
  let K=keys.get(seed);if(!K){try{K=await derive(seed)}catch{busy='';syncSt='unavailable';return renderShare()}keys.set(seed,K)}
  busy='';if(L.id!==id||L.room!==seed)return; // cambió de lista mientras derivaba
  syncSt='connecting';
  room=new Room(K,{url:syncURL,local:()=>Object.entries(L.e).filter(([,r])=>r&&r.t),apply,
    peers:p=>{peers=p;renderShare();renderNavShare();refreshAssign()},
    status:s=>{syncSt=s;renderShare();renderNavShare()},me:()=>({id:me.id,name:me.name})});
  renderShare();
}
function readHash(){
  const m=location.hash.match(/^#join=([a-z0-9-]+)$/i);if(!m)return;
  history.replaceState(null,'',location.pathname+location.search);
  const s=normSeed(decodeURIComponent(m[1]));if(!validSeed(s))return;
  if(L.room===s)return;
  joinSeed=s;joinOpen=true;render();
  const d=$('#share');d&&d.scrollIntoView({block:'start'});toast(t('joinLink'));
  const n=$('#jname');n&&!n.value?n.focus():$('#jgo')&&$('#jgo').focus();
}
function setName(n){me.name=n.trim().slice(0,40);wr(MK,me);room&&room.hello()}
async function startShare(){
  const n=$('#sname');if(n)setName(n.value);
  if(!me.name){toast(t('nameNeeded'));n&&n.focus();return}
  if(!cryptoOk()){toast(t('cryptoFail'));return}
  L.room=newSeed();save();flush();await connect();render();toast(t('shared'));
  $('#share')&&$('#share').scrollIntoView({block:'start'});
}
async function joinRoom(){
  const s=normSeed($('#jseed').value),n=$('#jname');
  if(!validSeed(s)){toast(t('seedBad'));$('#jseed').focus();return}
  setName(n.value);if(!me.name){toast(t('nameNeeded'));n.focus();return}
  if(!cryptoOk()){toast(t('cryptoFail'));return}
  flush();
  L=lists().find(l=>l.room===s)||newList(s);L.ui=L.ui||{open:{}};
  ui.pin={};ui.conflict={};joinSeed='';joinOpen=false;activate();render();await connect();toast(t('joined'));
}
function stopShare(){
  if(!confirm(t('stopConfirm')))return;
  room&&room.close();room=null;peers=[];L.room=null;save();flush();render();toast(t('stopped'));
}
function switchList(id){
  const l=rd(LP+id);if(!l)return;flushSends();flush();
  L=l;L.ui=L.ui||{open:{}};ui.pin={};ui.conflict={};activate();render();connect();scrollTo(0,0);
}
function members(){
  const m=new Map([[me.id,{id:me.id,name:me.name||t('you'),on:!!room&&syncSt==='on',self:true}]]);
  for(const p of peers)if(p.id&&!m.has(p.id))m.set(p.id,{id:p.id,name:p.name||t('someone'),on:true});
  for(const [f,r] of Object.entries(L.e)){
    if(f.startsWith('a:')&&r.v&&r.v.id&&!m.has(r.v.id))m.set(r.v.id,{id:r.v.id,name:r.v.name||t('someone'),on:false});
    if(r.bid&&!m.has(r.bid)&&r.by)m.set(r.bid,{id:r.bid,name:r.by,on:false});}
  return [...m.values()];
}
function autoAssign(){
  const on=members().filter(p=>p.on||p.self).sort((a,b)=>a.self?-1:b.self?1:a.name.localeCompare(b.name));
  if(on.length<2){toast(t('autoAssignNeed'));return}
  const ev=on.filter((_,i)=>i%2===0),od=on.filter((_,i)=>i%2===1),k={A:0,B:0};
  for(const c of CARDS){if(c.who!=='A'&&c.who!=='B')continue;const g=c.who==='A'?ev:od,p=g[k[c.who]++%g.length];put('a:'+c.id,{id:p.id,name:p.name})}
  render();toast(t('autoAssigned'));
}

// ---------- HTML ----------
const SEG=['ok','bad','na','pend'];
const segLabel=k=>t(k==='pend'?'pendingOne':k);
const pc=(n,tot)=>tot?n/tot*100:0;
const progText=(c,tot)=>`${Math.round(pc(tot-c.pend,tot))}% ${t('completed')}: `+SEG.map(k=>`${segLabel(k)} ${c[k]} (${Math.round(pc(c[k],tot))}%)`).join(', ');
const segsHTML=(c,tot,lab)=>SEG.map(k=>{const w=pc(c[k],tot);return `<span class="sg sg-${k}" data-seg="${k}" style="width:${w}%" title="${esc(segLabel(k))}: ${c[k]} (${Math.round(w)}%)">${lab&&w>=9?Math.round(w)+'%':''}</span>`}).join('');
const legendHTML=(c,tot)=>SEG.map(k=>`<li><i class="sw sg-${k}" aria-hidden="true"></i>${esc(segLabel(k))} <b>${c[k]}</b> <span>(${Math.round(pc(c[k],tot))}%)</span></li>`).join('');
const initial=s=>esc((s||'?').trim().charAt(0).toUpperCase()||'?');
const shared=()=>!!L.room;

function tagsHTML(it){return `${it.added?`<span class="tag" title="${esc(t('addedHint'))}">${esc(t('added'))}</span>${it.src?`<span class="src"><a href="${esc(it.src)}" target="_blank" rel="noopener noreferrer">${esc(t('source'))} ↗</a></span>`:''}`:''}`}
function itemHTML(it,c,curId){
  const m=mark(it.id),x=T.it[it.id],n=note(it.id),r=L.e['m:'+it.id],noteOpen=L.ui.noteOpen&&L.ui.noteOpen[it.id];
  const exp=it.id===curId||noteOpen||(m==='bad'&&ui.pin[c.id]===it.id);
  const cls=`item ${m?'s-'+m:''} ${it.crit?'crit':''} ${exp?'exp':'cmp'}`;
  const by=shared()&&r&&r.by&&m?`<small class="by">${esc(r.by)}</small>`:'';
  if(!exp){
    const lab=m?t(m):it.crit?t('critShort'):t('pendingOne');
    return `<article class="${cls}" id="it-${it.id}"><button type="button" class="row" data-act="focus" data-id="${it.id}" data-card="${c.id}">
<span class="rt"><span class="code">${it.id}</span>${esc(x.t)}${m==='bad'&&n?`<small>${esc(n)}</small>`:''}</span><span class="chip ${m?'s-'+m:it.crit?'s-crit':''}">${esc(lab)}${by}</span></button></article>`;
  }
  const btn=(k)=>`<button type="button" class="k-${k}" data-act="mark" data-id="${it.id}" data-v="${k}" aria-pressed="${m===k}">${esc(t(k))}</button>`;
  const open=noteOpen||m==='bad'||n;
  return `<article class="${cls}" id="it-${it.id}">
<p class="ititle"><span class="code">${it.id}</span>${esc(x.t)}${it.crit?`<span class="critb">${esc(t('critical'))}</span>`:''}${tagsHTML(it)}</p>
<p class="itext">${esc(x.x)}</p>${x.tip?`<p class="tip">${esc(x.tip)}</p>`:''}
${ui.conflict[it.id]?`<p class="conflict" role="status">${esc(t('conflict',{who:ui.conflict[it.id]}))}</p>`:''}
<div class="seg" role="group" aria-label="${esc(x.t)}">${btn('ok')}${btn('bad')}${btn('na')}
<button type="button" class="nb ${n?'has':''}" data-act="note" data-id="${it.id}" data-card="${c.id}" aria-expanded="${!!open}" aria-label="${esc(t('noteToggle'))}" title="${esc(t('noteToggle'))}"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/></svg></button></div>
<div class="notebox" ${open?'':'hidden'}><label class="sr" for="n-${it.id}">${esc(t('note'))}</label><textarea id="n-${it.id}" data-note="${it.id}" placeholder="${esc(t('notePh'))}">${esc(n)}</textarea></div>
${by?`<p class="byline">${esc(t('reviewedBy'))}: ${esc(r.by)}</p>`:''}
${m&&ui.pin[c.id]===it.id?`<p class="cont"><button type="button" class="btn small" data-act="go" data-card="${c.id}">${esc(t('continue'))}</button></p>`:''}</article>`;
}
function cardBody(c){
  const cc=count(c.items),curId=cur(c),ix=CARDS.indexOf(c),nx=CARDS[ix+1],a=assignee(c.id);
  const ms=members();
  return `${shared()?`<label class="assign"><span>${esc(t('assignee'))}</span><select data-assign="${c.id}"><option value="">${esc(t('nobody'))}</option>${ms.map(p=>`<option value="${esc(p.id)}" ${a&&a.id===p.id?'selected':''}>${esc(p.name)}${p.self?` (${esc(t('you'))})`:''}</option>`).join('')}</select></label>`:''}
${c.items.map(it=>itemHTML(it,c,curId)).join('')}
<div class="cfoot">${cc.pend?`<button type="button" class="btn primary" data-act="allok" data-card="${c.id}">${esc(t('allPendingOk',{n:cc.pend}))}</button>`
  :`<p class="cdone">✓ ${esc(t('cardDone'))}</p>${nx?`<button type="button" class="btn primary" data-act="next" data-card="${nx.id}">${esc(t('next',{t:ctitle(nx)}))}</button>`:''}`}
${cc.pend<c.items.length?`<button type="button" class="btn small ghost" data-act="clear" data-card="${c.id}">${esc(t('clearCard'))}</button>`:''}</div>`;
}
function cardHead(c){
  const cc=count(c.items),done=c.items.length-cc.pend,a=assignee(c.id);
  const meta=[`${c.items.length} ${t('itemsWord')}`,c.min?t('minutes',{n:c.min}):'',t('who_'+c.who)].filter(Boolean).join(', ');
  return `<span class="cn">${c.n}</span><span class="ct"><span class="ctt">${esc(ctitle(c))}</span><small>${esc(meta)}</small></span>
<span class="cnt" data-cnt="${c.id}">${done}/${c.items.length}</span>${shared()&&a?`<span class="who" title="${esc(t('assignee'))}: ${esc(a.name)}">${initial(a.name)}</span>`:''}
<span class="sbar thin" aria-hidden="true">${segsHTML(cc,c.items.length,false)}</span>`;
}
function cardHTML(c){
  const cc=count(c.items),crit=c.items.every(i=>i.crit)||['c-arrive','c-sign','c-docs'].includes(c.id);
  return `<details class="cardx ${crit?'prio':''} ${cc.pend?'':'done'} ${cc.bad?'hasbad':''}" id="card-${c.id}" data-sec="${c.id}" ${L.ui.open[c.id]?'open':''}>
<summary>${cardHead(c)}</summary><div class="cbody">${L.ui.open[c.id]?cardBody(c):''}</div></details>`;
}
function renderCard(cid,keep){
  const c=CARDS.find(x=>x.id===cid),d=$('#card-'+cid);if(!c||!d)return;
  const cc=count(c.items);
  d.className=`cardx ${d.classList.contains('prio')?'prio':''} ${cc.pend?'':'done'} ${cc.bad?'hasbad':''}`;
  $('summary',d).innerHTML=cardHead(c);
  if(!d.open)return;
  const a=document.activeElement;
  if(!keep&&a&&d.contains(a)&&/^(TEXTAREA|SELECT|INPUT)$/.test(a.tagName)){pendingRender=true;return}
  $('.cbody',d).innerHTML=cardBody(c);
}
function phaseHTML(p){
  const mine=ui.mine&&shared(),vis=p.cards.filter(c=>!mine||(assignee(c.id)&&assignee(c.id).id===me.id));
  if(mine&&!vis.length)return '';
  return `<section class="phase" id="ph-${p.id}" aria-labelledby="h-${p.id}"><h2 id="h-${p.id}">${esc(T.phase[p.id].t)}</h2><p class="pi">${esc(T.phase[p.id].i)}</p>
${vis.map(c=>cardHTML(CARDS.find(x=>x.id===c.id))).join('')}</section>`;
}
function tipsHTML(id,title,arr){
  return `<details class="tips" id="sec-${id}" data-sec="${id}" ${L.ui.open[id]?'open':''}><summary><h2>${esc(title)}</h2><span class="cnt">${arr.length}</span></summary><div class="tip-list">${arr.map(p=>`<p><b>${esc(p.t)}.</b> ${esc(p.x)}</p>`).join('')}</div></details>`;
}
const stLabel=()=>busy?t('deriving'):syncSt?t('st_'+syncSt):'';
function qrSVG(text){
  if(!QR)return '';try{const q=QR(0,'M');q.addData(text);q.make();const n=q.getModuleCount();let d='';
    for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(q.isDark(y,x))d+=`M${x+2} ${y+2}h1v1h-1z`;
    return `<svg class="qr" viewBox="0 0 ${n+4} ${n+4}" role="img" aria-label="QR" shape-rendering="crispEdges"><rect width="${n+4}" height="${n+4}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`}catch{return ''}
}
const joinURL=()=>location.origin+location.pathname+'#join='+L.room;
function shareHTML(){
  if(!shared())return `<h2 id="h-share">${esc(t('shareTitle'))}</h2><p>${esc(t('shareIntro'))}</p><p class="muted">${esc(t('sharePrivacy'))}</p>
<label class="f">${esc(t('yourName'))}<input type="text" id="sname" value="${esc(me.name)}" placeholder="${esc(t('namePh'))}" autocomplete="nickname" maxlength="40"></label>
<div class="sact"><button type="button" class="btn primary" data-act="share">${esc(t('shareStart'))}</button><button type="button" class="btn" data-act="joinopen" aria-expanded="${joinOpen}">${esc(t('join'))}</button></div>
${joinOpen?`<form class="join" data-form="join"><label class="f">${esc(t('seedLabel'))}<input type="text" id="jseed" class="seedin" value="${esc(joinSeed)}" placeholder="faro-lince-sal-mar-47" autocomplete="off" autocapitalize="none" spellcheck="false"></label>
<label class="f">${esc(t('yourName'))}<input type="text" id="jname" value="${esc(me.name)}" placeholder="${esc(t('namePh'))}" autocomplete="nickname" maxlength="40"></label>
<button type="submit" class="btn primary" id="jgo">${esc(t('joinBtn'))}</button></form>`:''}${othersHTML()}`;
  const ms=members(),acts=activity();
  return `<h2 id="h-share">${esc(t('shareTitle'))}</h2>
<p class="sst" data-st="${esc(busy||syncSt)}" role="status">${esc(stLabel())}</p>
<div class="seedrow">${qrSVG(joinURL())}<div class="tape"><span>${esc(t('codeOf'))}</span><b id="seedv">${esc(L.room)}</b></div></div>
<p class="muted">${esc(t('qrHint'))} ${esc(t('codeSecret'))}</p>
<div class="sact"><button type="button" class="btn" data-act="copy" data-v="code">${esc(t('copyCode'))}</button><button type="button" class="btn" data-act="copy" data-v="link">${esc(t('copyLink'))}</button>${navigator.share?`<button type="button" class="btn" data-act="sendlink">${esc(t('sendLink'))}</button>`:''}</div>
<label class="f">${esc(t('yourName'))}<input type="text" id="sname" value="${esc(me.name)}" placeholder="${esc(t('namePh'))}" autocomplete="nickname" maxlength="40"></label>
<h3>${esc(t('people'))}</h3><ul class="people">${ms.map(p=>{const cs=CARDS.filter(c=>{const a=assignee(c.id);return a&&a.id===p.id}).map(c=>c.n);
  return `<li><span class="av ${p.on?'on':''}" aria-hidden="true">${initial(p.name)}</span><span class="pn"><b>${esc(p.name)}${p.self?` (${esc(t('you'))})`:''}</b><small>${cs.length?esc('Cards '+cs.join(', ')):esc(t('noCards'))}</small></span><span class="ps">${esc(p.on?t('online'):t('offlinePeer'))}</span></li>`}).join('')}</ul>
<div class="sact"><button type="button" class="btn" data-act="auto">${esc(t('autoAssign'))}</button></div>
${acts.length?`<h3>${esc(t('activity'))}</h3><ul class="feed">${acts.join('')}</ul>`:''}
<div class="sact"><button type="button" class="btn danger" data-act="stop">${esc(t('stopShare'))}</button></div>${othersHTML()}`;
}
function othersHTML(){
  const o=lists().filter(l=>l.id!==L.id);if(!o.length)return '';
  const df=new Intl.DateTimeFormat(lang==='pt'?'pt-PT':lang==='en'?'en-GB':'es-ES',{dateStyle:'medium'});
  return `<h3>${esc(t('otherLists'))}</h3><ul class="lists">${o.map(l=>{const p=l.e.plate&&l.e.plate.v,n=Object.keys(l.e).filter(k=>k.startsWith('m:')&&l.e[k].v).length;
    return `<li><span><b>${esc(p||t('untitled'))}</b><small>${esc(df.format(l.created))}, ${n}/${allItems().length}${l.room?', '+esc(t('sharedTag')):''}</small></span><button type="button" class="btn small" data-act="switch" data-id="${esc(l.id)}">${esc(t('open'))}</button><button type="button" class="btn small danger" data-act="dellist" data-id="${esc(l.id)}">${esc(t('delete'))}</button></li>`}).join('')}</ul>`;
}
function activity(){
  const tf=new Intl.DateTimeFormat(lang==='pt'?'pt-PT':lang==='en'?'en-GB':'es-ES',{hour:'2-digit',minute:'2-digit'});
  return Object.entries(L.e).filter(([f,r])=>/^[mn]:/.test(f)&&r.bid&&r.bid!==me.id&&r.t>1&&BY[f.slice(2)]).sort((a,b)=>b[1].t-a[1].t).slice(0,6).map(([f,r])=>{
    const id=f.slice(2),ti=T.it[id].t,who=r.by||t('someone');
    const x=f[0]==='n'?t('act_note',{who,t:ti}):r.v?t('act_mark',{who,t:ti,state:t(r.v)}):t('act_clear',{who,t:ti});
    return `<li><time>${esc(tf.format(r.t))}</time><span class="${f[0]==='m'&&r.v==='bad'?'bad':''}">${esc(x)}</span></li>`});
}
function renderShare(){const s=$('#share');if(!s||!T)return;if(s.contains(document.activeElement)&&typing()){const st=$('.sst',s);if(st){st.textContent=stLabel();st.dataset.st=busy||syncSt}return}s.innerHTML=shareHTML()}
function renderNavShare(){const e=$('[data-g=navshare]');if(!e)return;const n=new Set(peers.map(p=>p.id)).size;
  e.hidden=!shared();e.dataset.st=syncSt;e.querySelector('b').textContent=syncSt==='on'?(n>1?t('peopleChip',{n}):t('peopleOne')):busy||syncSt==='connecting'?t('st_connecting'):t('offShort')}
function refreshAssign(){document.querySelectorAll('select[data-assign]').forEach(s=>{if(s===document.activeElement)return;const c=CARDS.find(x=>x.id===s.dataset.assign);const d=s.closest('details');d&&renderCard(c.id)})}

function vehicleHTML(){
  const cfs=Object.entries(L.e).filter(([f,r])=>f.startsWith('cf:')&&r.v).sort((a,b)=>a[0]<b[0]?-1:1);
  return `<h2 id="h-veh">${esc(t('vehicle'))}</h2>
<div class="grid"><label class="f">${esc(t('plate'))}<input type="text" id="plate" value="${esc(val('plate')||'')}" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>
<label class="f">${esc(t('vin'))}<input type="text" id="vin" value="${esc(val('vin')||'')}" maxlength="17" autocomplete="off" autocapitalize="characters" spellcheck="false"></label></div>
<h3>${esc(t('custom'))}</h3>
<div id="cfs">${cfs.length?cfs.map(([f,r])=>{const id=f.slice(3);return `<div class="cf"><label class="f">${esc(t('fieldName'))}<input type="text" data-cf="${esc(id)}" data-k="name" value="${esc(r.v.name)}"></label><label class="f">${esc(t('fieldValue'))}<input type="text" data-cf="${esc(id)}" data-k="value" value="${esc(r.v.value)}"></label><button type="button" class="btn danger" data-act="rmcf" data-id="${esc(id)}" aria-label="${esc(t('removeField'))}">✕</button></div>`}).join(''):`<p class="muted">${esc(t('customEmpty'))}</p>`}</div>
<p class="addcf"><button type="button" class="btn" data-act="addcf">＋ ${esc(t('addField'))}</button></p>`;
}
const chip=p=>{const l=p.cards.flatMap(c=>c.items);return `${l.length-count(l).pend}/${l.length}`};
const statsHTML=c=>`<span class="pill ok">${esc(t('ok'))} ${c.ok}</span><span class="pill bad">${esc(t('bad'))} ${c.bad}</span><span class="pill">${esc(t('na'))} ${c.na}</span><span class="pill">${esc(t('pending'))} ${c.pend}</span>`;
function issuesHTML(){
  const bad=allItems().filter(i=>mark(i.id)==='bad');
  if(!bad.length)return `<p class="empty">${esc(t('noIssues'))}</p>`;
  return `<ul class="issues">${bad.map(i=>{const r=L.e['m:'+i.id];return `<li><a href="#it-${i.id}" data-goto="${i.id}">${i.id} · ${esc(T.it[i.id].t)}</a>${shared()&&r.by?` <small>${esc(r.by)}</small>`:''}${note(i.id)?`<p>${esc(note(i.id))}</p>`:''}</li>`}).join('')}</ul>`;
}
function render(){
  if(!T||!CL)return;
  const y=scrollY,fo=document.activeElement&&document.activeElement.id;
  const tot=allItems(),c=count(tot),done=tot.length-c.pend,pct=Math.round(done/tot.length*100);
  $('#app').innerHTML=`
<header class="top"><img src="favicon.svg" alt="" width="36" height="36"><h1>${esc(t('title'))}<small>${esc(t('subtitle'))}</small></h1>
<div class="ctl"><div class="pills" role="group" aria-label="${esc(t('language'))}">${Object.entries(LANGS).map(([k,v])=>`<button type="button" lang="${k}" data-lang-set="${k}" aria-pressed="${k===lang}" aria-label="${v}" title="${v}">${k.toUpperCase()}</button>`).join('')}</div>
<div class="pills theme" role="group" aria-label="${esc(t('theme'))}">${['auto','light','dark'].map(k=>{const n=t('theme'+k[0].toUpperCase()+k.slice(1));return `<button type="button" data-theme-set="${k}" aria-pressed="${k===curTheme()}" aria-label="${esc(n)}" title="${esc(n)}">${ICO[k]}</button>`}).join('')}</div></div></header>
<section class="card prog" aria-labelledby="h-prog"><div class="ph"><h2 id="h-prog">${esc(t('progress'))}</h2><b class="ppct" data-g="pct">${pct}%</b><span class="muted">${esc(t('completed'))}: <span data-g="done">${done}</span> ${esc(t('of'))} ${tot.length}</span></div>
<div class="sbar" id="gbar" role="progressbar" aria-labelledby="h-prog" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-valuetext="${esc(progText(c,tot.length))}">${segsHTML(c,tot.length,true)}</div>
<ul class="legend" data-g="legend">${legendHTML(c,tot.length)}</ul></section>
<i id="navsent" aria-hidden="true"></i><nav class="chips" aria-label="${esc(t('nav'))}"><div class="mini"><b data-g="pct2">${pct}%</b><div class="sbar" id="gbar2" aria-hidden="true">${segsHTML(c,tot.length,true)}</div></div><div class="row">
<a href="#share" class="navshare" data-g="navshare" ${shared()?'':'hidden'}><b></b></a>
${CL.phases.map(p=>`<a href="#ph-${p.id}">${esc(T.phase[p.id].t)} <b data-chip="${p.id}">${chip(p)}</b></a>`).join('')}<a href="#summary">${esc(t('summary'))}</a></div></nav>
<aside class="privacy" role="note"><p>${esc(t('privacy'))}</p><p>${esc(t('disclaimer'))}</p></aside>
<section class="card share ${shared()?'on':''}" id="share" aria-labelledby="h-share">${shareHTML()}</section>
<section class="card" aria-labelledby="h-veh">${vehicleHTML()}</section>
${tipsHTML('prep',t('before'),T.prep)}
${shared()?`<div class="filter" role="group" aria-label="${esc(t('assignee'))}"><button type="button" data-act="mine" data-v="0" aria-pressed="${!ui.mine}">${esc(t('allCards'))}</button><button type="button" data-act="mine" data-v="1" aria-pressed="${ui.mine}">${esc(t('mine'))}</button></div>`:''}
${CL.phases.map(phaseHTML).join('')||`<p class="empty">${esc(t('noCards'))}</p>`}
${tipsHTML('after',t('after'),T.after)}
<section class="card" id="summary" aria-labelledby="h-sum"><h2 id="h-sum">${esc(t('summary'))}</h2><div class="stats" data-g="stats2">${statsHTML(c)}</div><h3>${esc(t('issuesTitle'))}</h3><div data-g="issues">${issuesHTML()}</div></section>
<div class="actions"><button type="button" class="btn primary" data-act="pdf">${esc(t('pdf'))}</button><button type="button" class="btn danger" data-act="reset">${esc(t('reset'))}</button></div>
<p class="muted center">${esc(t('pdfHint'))}</p>
<footer><p>${esc(t('privacy'))}</p><p>${esc(t('disclaimer'))}</p><p>${esc(t('credit'))} <a href="https://pedidostesla.pages.dev/checklist" target="_blank" rel="noopener noreferrer">pedidostesla.pages.dev/checklist ↗</a></p><p>${esc(t('offline'))}. ${esc(t('editing'))}</p></footer>`;
  setStatus(status,true);syncPills();renderNavShare();
  scrollTo(0,y);stuck();if(fo){const e=document.getElementById(fo);e&&e.focus&&e.focus({preventScroll:true})}
}
function refresh(){ // barras y contadores sin re-render completo
  if(!$('#gbar'))return;
  const tot=allItems(),n=tot.length,c=count(tot),done=n-c.pend,pct=Math.round(done/n*100);
  $('[data-g=pct]').textContent=pct+'%';$('[data-g=done]').textContent=done;
  const gb=$('#gbar');gb.setAttribute('aria-valuenow',pct);gb.setAttribute('aria-valuetext',progText(c,n));
  $('[data-g=pct2]').textContent=pct+'%';
  SEG.forEach(k=>{[gb,$('#gbar2')].forEach(g=>{const e=g.querySelector(`[data-seg=${k}]`),w=pc(c[k],n);e.style.width=w+'%';e.textContent=w>=9?Math.round(w)+'%':'';e.title=`${segLabel(k)}: ${c[k]} (${Math.round(w)}%)`})});
  $('[data-g=legend]').innerHTML=legendHTML(c,n);
  $('[data-g=stats2]').innerHTML=statsHTML(c);$('[data-g=issues]').innerHTML=issuesHTML();
  CL.phases.forEach(p=>{const ch=$(`[data-chip=${p.id}]`);if(!ch)return;const l=p.cards.flatMap(x=>x.items);ch.textContent=chip(p);ch.parentElement.classList.toggle('done',count(l).pend===0)});
}
let undoSnap=null;
function toast(m,undo){const e=$('#toast');e.innerHTML=`<span>${esc(m)}</span>${undo?`<button type="button" data-act="undo">${esc(t('undo'))}</button>`:''}`;undoSnap=undo||null;
  clearTimeout(toast.t);toast.t=setTimeout(()=>{e.innerHTML='';undoSnap=null},undo?5000:2800)}

// ---------- acciones ----------
function focusCur(cid,scroll){
  const c=CARDS.find(x=>x.id===cid),id=c&&cur(c);if(!id)return;
  const el=$('#it-'+id);if(!el)return;
  const b=$('.seg button',el);b&&b.focus({preventScroll:true});
  if(scroll){const r=el.getBoundingClientRect();if(r.top<120||r.bottom>innerHeight-40)el.scrollIntoView({block:'center',behavior:reduced()?'auto':'smooth'})}
}
function setMark(id,v){
  const {card}=BY[id],prev=mark(id),nv=prev===v?null:v;
  delete ui.conflict[id];put('m:'+id,nv);
  if(nv==='bad'){ui.pin[card.id]=id;L.ui.noteOpen=L.ui.noteOpen||{};}
  else if(ui.pin[card.id]===id&&nv)delete ui.pin[card.id];
  renderCard(card.id,true);refresh();
  if(nv==='bad'){const ta=$('#n-'+id);ta&&ta.focus()}else focusCur(card.id,true);
}
function openCard(cid,scroll){
  const d=$('#card-'+cid);if(!d)return;L.ui.open[cid]=true;save(true);
  if(!d.open)d.open=true;else renderCard(cid,true);
  if(scroll)d.scrollIntoView({block:'start',behavior:reduced()?'auto':'smooth'});
}
document.addEventListener('submit',e=>{if(e.target.dataset.form==='join'){e.preventDefault();joinRoom()}});
document.addEventListener('click',async e=>{
  const lp=e.target.closest('[data-lang-set]');if(lp){if(lp.dataset.langSet!==lang)setLang(lp.dataset.langSet);return}
  const tp=e.target.closest('[data-theme-set]');if(tp){theme(tp.dataset.themeSet);return}
  const b=e.target.closest('[data-act]');
  if(!b){const g=e.target.closest('[data-goto]');if(g){e.preventDefault();const {card}=BY[g.dataset.goto];ui.pin[card.id]=g.dataset.goto;openCard(card.id);renderCard(card.id,true);$('#it-'+g.dataset.goto).scrollIntoView({block:'center'})}return}
  const a=b.dataset.act,id=b.dataset.id;
  if(a==='mark')setMark(id,b.dataset.v);
  else if(a==='focus'){ui.pin[b.dataset.card]=id;renderCard(b.dataset.card,true);focusCur(b.dataset.card,true)}
  else if(a==='go'){delete ui.pin[b.dataset.card];renderCard(b.dataset.card,true);focusCur(b.dataset.card,true)}
  else if(a==='note'){const nb=$('.notebox',b.closest('.item'));nb.hidden=!nb.hidden;b.setAttribute('aria-expanded',!nb.hidden);
    L.ui.noteOpen=L.ui.noteOpen||{};nb.hidden?delete L.ui.noteOpen[id]:L.ui.noteOpen[id]=true;save(true);if(!nb.hidden)$('textarea',nb).focus()}
  else if(a==='allok'){const c=CARDS.find(x=>x.id===b.dataset.card),snap=[];
    c.items.forEach(i=>{if(!mark(i.id)){snap.push(i.id);put('m:'+i.id,'ok')}});delete ui.pin[c.id];
    renderCard(c.id,true);refresh();toast(t('markedOk',{n:snap.length}),{ids:snap,card:c.id});$('.cfoot button',$('#card-'+c.id))?.focus()}
  else if(a==='undo'){const u=undoSnap;if(!u)return;u.ids.forEach(i=>put('m:'+i,null));renderCard(u.card,true);refresh();$('#toast').innerHTML='';undoSnap=null;focusCur(u.card)}
  else if(a==='next'){const o=b.closest('details');if(o){o.open=false;L.ui.open[o.dataset.sec]=false}openCard(b.dataset.card,true);setTimeout(()=>focusCur(b.dataset.card),reduced()?0:350)}
  else if(a==='clear'){const c=CARDS.find(x=>x.id===b.dataset.card);if(confirm(t('clearConfirm'))){c.items.forEach(i=>{if(mark(i.id))put('m:'+i.id,null)});delete ui.pin[c.id];renderCard(c.id,true);refresh();toast(t('cleared'))}}
  else if(a==='mine'){ui.mine=b.dataset.v==='1';render()}
  else if(a==='addcf'){const k=rid();put('cf:'+k,{name:'',value:''});render();const l=document.querySelectorAll('[data-cf][data-k=name]');[...l].find(x=>x.dataset.cf===k)?.focus()}
  else if(a==='rmcf'){put('cf:'+id,null);render()}
  else if(a==='share')startShare();
  else if(a==='joinopen'){joinOpen=!joinOpen;renderShare();joinOpen&&$('#jseed').focus()}
  else if(a==='stop')stopShare();
  else if(a==='auto')autoAssign();
  else if(a==='switch')switchList(id);
  else if(a==='dellist'){if(confirm(t('deleteConfirm'))){try{localStorage.removeItem(LP+id)}catch{}renderShare()}}
  else if(a==='copy'){const v=b.dataset.v==='code'?L.room:joinURL();try{await navigator.clipboard.writeText(v);toast(t('copied'))}catch{toast(t('copyFail'))}}
  else if(a==='sendlink'){try{await navigator.share({title:t('title'),url:joinURL()})}catch{}}
  else if(a==='pdf'){buildPrint();print()}
  else if(a==='reset'){
    if(shared()){if(!confirm(t('resetShared')))return;room&&room.close();room=null;try{localStorage.removeItem(LP+L.id)}catch{}L=newList();}
    else{if(!confirm(t('resetConfirm')))return;clearTimeout(saveT);dirty=false;L.e={};L.ui={open:{'c-docs':true}};}
    document.activeElement&&document.activeElement.blur();ui.pin={};ui.conflict={};activate();render();connect();scrollTo(0,0);toast(t('resetDone'))}
});
const onField=e=>{
  const x=e.target;if(!x.isConnected)return; // change disparado al re-renderizar: ignorar
  if(x.id==='plate'){put('plate',x.value,true)}
  else if(x.id==='vin'){const p=x.selectionStart;x.value=x.value.toUpperCase();try{x.setSelectionRange(p,p)}catch{}put('vin',x.value,true)}
  else if(x.id==='sname'||x.id==='jname'){if(e.type==='change')setName(x.value)}
  else if(x.id==='jseed'){joinSeed=x.value}
  else if(x.dataset.cf){const f='cf:'+x.dataset.cf,v={...(val(f)||{name:'',value:''})};v[x.dataset.k]=x.value;put(f,v,true)}
  else if(x.dataset.assign){if(e.type!=='change')return;const p=members().find(m=>m.id===x.value);put('a:'+x.dataset.assign,p?{id:p.id,name:p.name}:null);
    const d=x.closest('details');$('summary',d).innerHTML=cardHead(CARDS.find(c=>c.id===x.dataset.assign));renderShare()}
  else if(x.dataset.note){const id=x.dataset.note;put('n:'+id,x.value||null,true);$('[data-act=note]',x.closest('.item')).classList.toggle('has',!!x.value);$('[data-g=issues]').innerHTML=issuesHTML()}
};
document.addEventListener('input',onField);
document.addEventListener('change',onField);
document.addEventListener('toggle',e=>{const d=e.target;if(!d.dataset||!d.dataset.sec)return;L.ui.open[d.dataset.sec]=d.open;save(true);
  if(d.open&&d.classList.contains('cardx')){const b=$('.cbody',d);if(!b.children.length)b.innerHTML=cardBody(CARDS.find(c=>c.id===d.dataset.sec))}},true);

// ---------- vista de impresión (PDF vía window.print) ----------
function buildPrint(){
  if(!T)return;
  const sym={ok:'☑',bad:'⚠',na:'–'},c=count(allItems()),bad=allItems().filter(i=>mark(i.id)==='bad'),sh=shared();
  const d=new Date().toLocaleString(lang==='pt'?'pt-PT':lang==='en'?'en-GB':'es-ES',{dateStyle:'long',timeStyle:'short'});
  const cfs=Object.entries(L.e).filter(([f,r])=>f.startsWith('cf:')&&r.v&&(r.v.name||r.v.value)).map(([,r])=>[r.v.name||'—',r.v.value||'—']);
  const meta=[[t('date'),d],[t('plate'),val('plate')||'—'],[t('vin'),val('vin')||'—'],...cfs];
  const by=id=>{const r=L.e['m:'+id];return sh&&r&&r.by&&r.v?`<span class="by">${esc(r.by)}</span>`:''};
  $('#print').innerHTML=`<h1>${esc(t('title'))}</h1><div>${esc(t('subtitle'))}</div>
<table class="meta">${meta.map(([k,v])=>`<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>
<div>${esc(t('counts',{ok:c.ok,bad:c.bad,na:c.na,pend:c.pend}))}</div>
<h2>${esc(t('pdfIssues'))}</h2>
<div class="sum">${bad.length?`<ul style="margin:0;padding-left:5mm">${bad.map(i=>`<li><b>${i.id} · ${esc(T.it[i.id].t)}</b>${note(i.id)?': '+esc(note(i.id)):''}${by(i.id)}</li>`).join('')}</ul>`:esc(t('pdfNone'))}</div>
<div style="font-size:8.5pt">${esc(t('legend'))}</div>
${CL.phases.map(p=>`<h2>${esc(T.phase[p.id].t)}</h2>${p.cards.map(cd=>{const c2=CARDS.find(x=>x.id===cd.id),a=assignee(cd.id);return `<h3>${c2.n}. ${esc(ctitle(cd))}${sh&&a?` — ${esc(a.name)}`:''}</h3>${cd.items.map(i=>{const m=mark(i.id);return `<div class="row ${m==='bad'?'bad':''}"><span class="st">${m?sym[m]:'☐'}</span><span class="cd">${i.id}</span><span>${esc(T.it[i.id].t)}${i.crit?' *':''}${by(i.id)}</span>${note(i.id)?`<div class="nt">${esc(note(i.id))}</div>`:''}</div>`}).join('')}`}).join('')}`).join('')}
<p class="foot">* ${esc(t('critical'))}</p>
<div class="sign"><div>${esc(t('signatureName'))}</div><div>${esc(t('signatureDate'))}</div></div>
<p class="foot">${esc(t('generated'))}: ${esc(d)} · ${esc(t('privacy'))}</p><p class="foot">${esc(t('disclaimer'))}</p>`;
}

import('./vendor/qrcode.mjs').then(m=>{QR=m.qrcode;if(shared())renderShare()}).catch(()=>{});
init();
