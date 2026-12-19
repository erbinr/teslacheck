// Revisión compartida, opcional y cifrada de extremo a extremo.
// El código (4 palabras + número, ~38 bits) se estira con PBKDF2-SHA-256 (600 000 iteraciones) a 768 bits:
//   [0..16)  id de la sala (lo único que ve el servidor para encontrarla)
//   [32..64) clave AES-GCM-256 para el contenido
//   [64..96) clave HMAC para el nombre opaco de cada entrada
// El servidor solo guarda {k: nombre opaco, c: texto cifrado, t: marca de tiempo} y lo reenvía.
import {WORDS} from './words.js';

const te=new TextEncoder(),td=new TextDecoder();
const hex=u=>Array.from(u,b=>b.toString(16).padStart(2,'0')).join('');
const b64=u=>{let s='';for(const b of u)s+=String.fromCharCode(b);return btoa(s)};
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const WSET=new Set(WORDS);

export const normSeed=s=>String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
export const validSeed=s=>{const p=normSeed(s).split('-');return p.length===5&&p.slice(0,4).every(w=>WSET.has(w))&&/^[1-9]\d$/.test(p[4])};
export function newSeed(){const r=crypto.getRandomValues(new Uint32Array(5));return [0,1,2,3].map(i=>WORDS[r[i]&255]).concat(String(10+r[4]%90)).join('-')}
export const cryptoOk=()=>!!(globalThis.crypto&&crypto.subtle&&globalThis.WebSocket);

export async function derive(seed){
  const base=await crypto.subtle.importKey('raw',te.encode(normSeed(seed)),'PBKDF2',false,['deriveBits']);
  const bits=new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:te.encode('teslacheck-sync-v1'),iterations:600000},base,768));
  return {
    room:hex(bits.slice(0,16)),
    aes:await crypto.subtle.importKey('raw',bits.slice(32,64),'AES-GCM',false,['encrypt','decrypt']),
    mac:await crypto.subtle.importKey('raw',bits.slice(64,96),{name:'HMAC',hash:'SHA-256'},false,['sign'])};
}
async function seal(K,obj){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ct=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},K.aes,te.encode(JSON.stringify(obj))));
  const o=new Uint8Array(12+ct.length);o.set(iv);o.set(ct,12);return b64(o);
}
async function open(K,c){
  const u=unb64(c);
  return JSON.parse(td.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:u.slice(0,12)},K.aes,u.slice(12))));
}
const names=new Map();
async function nameOf(K,f){
  const id=K.room+f;if(names.has(id))return names.get(id);
  const k=hex(new Uint8Array(await crypto.subtle.sign('HMAC',K.mac,te.encode('f:'+f)))).slice(0,32);
  names.set(id,k);return k;
}

// Conexión a una sala. opts: {url(room), local():[[campo,{v,t,by}]], apply(campo,rec), peers(lista), status(estado), me():{id,name}}
export class Room{
  constructor(K,opts){this.K=K;this.o=opts;this.ws=null;this.tries=0;this.closed=false;this.st='connecting';this.server=new Map();
    this.onOnline=()=>{if(!this.ws)this.connect(0)};addEventListener('online',this.onOnline);
    this.onVis=()=>{if(document.visibilityState==='visible'&&!this.ws)this.connect(0)};document.addEventListener('visibilitychange',this.onVis);
    this.connect(0)}
  set(st){if(this.st!==st){this.st=st;this.o.status(st)}}
  connect(delay){
    clearTimeout(this.rt);
    this.rt=setTimeout(()=>{
      if(this.closed||this.ws)return;
      let ws;try{ws=new WebSocket(this.o.url(this.K.room))}catch{this.retry();return}
      this.ws=ws;this.set('connecting');let opened=false;
      ws.onopen=async()=>{opened=true;this.tries=0;ws.send(JSON.stringify({type:'hello',c:await seal(this.K,this.o.me())}))};
      ws.onmessage=e=>this.msg(e.data).catch(()=>{});
      ws.onclose=ev=>{if(this.ws===ws)this.ws=null;if(this.closed)return;
        this.set(!opened&&this.tries>=2&&navigator.onLine!==false?'unavailable':'off');this.retry()};
      ws.onerror=()=>{};
    },delay);
  }
  retry(){this.tries++;this.connect(Math.min(30000,1000*2**Math.min(this.tries,5))*(0.75+Math.random()/2))}
  async msg(raw){
    const m=JSON.parse(raw);
    if(m.type==='snap'){
      this.server=new Map();
      for(const e of m.entries||[]){this.server.set(e.k,e.t);await this.recv(e)}
      // subir lo que el servidor no tiene o tiene más antiguo (cambios hechos sin conexión)
      for(const [f,rec] of this.o.local()){const k=await nameOf(this.K,f);if(!(this.server.get(k)>=rec.t))await this.send(f,rec)}
      this.set('on');
    }else if(m.type==='put')await this.recv(m);
    else if(m.type==='peers'){
      const out=[];for(const p of m.peers||[]){try{const x=await open(this.K,p.c);out.push({sid:p.id,id:String(x.id||''),name:String(x.name||'')})}catch{}}
      this.o.peers(out);
    }
  }
  async recv(e){
    let x;try{x=await open(this.K,e.c)}catch{return} // de otra clave o corrupto: se ignora
    if(!x||typeof x.f!=='string')return;
    this.server.set(e.k,e.t);
    this.o.apply(x.f,{v:x.v??null,t:Number(e.t)||0,by:String(x.by||''),bid:String(x.bid||'')});
  }
  async send(f,rec){
    if(!this.ws||this.ws.readyState!==1)return; // se enviará en el próximo «snap» al reconectar
    const k=await nameOf(this.K,f);
    this.ws.send(JSON.stringify({type:'put',k,t:rec.t,c:await seal(this.K,{f,v:rec.v,by:rec.by,bid:rec.bid})}));
    this.server.set(k,rec.t);
  }
  async hello(){if(this.ws&&this.ws.readyState===1)this.ws.send(JSON.stringify({type:'hello',c:await seal(this.K,this.o.me()),again:true}))}
  close(){this.closed=true;clearTimeout(this.rt);removeEventListener('online',this.onOnline);document.removeEventListener('visibilitychange',this.onVis);
    if(this.ws){try{this.ws.close(1000)}catch{}this.ws=null}}
}
