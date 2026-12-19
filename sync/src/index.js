// teslacheck-sync: una sala (Durable Object) por código de revisión compartida.
// El servidor no puede leer nada: recibe nombres opacos (k), texto cifrado (c) y marcas de tiempo (t),
// guarda la versión más reciente de cada entrada y la reenvía al resto de móviles de la sala.
import {DurableObject} from 'cloudflare:workers';

const ROOM=/^[0-9a-f]{32}$/, KEY=/^[0-9a-f]{32}$/;
const MAX_MSG=16384, MAX_C=12000, MAX_ENTRIES=3000, MAX_PEERS=12;
const TTL=30*864e5; // se borra tras 30 días sin cambios ni conexiones

export class Room extends DurableObject{
  async fetch(req){
    if(req.headers.get('Upgrade')!=='websocket')return new Response('Expected WebSocket',{status:426});
    if(this.ctx.getWebSockets().length>=MAX_PEERS)return new Response('Room full',{status:429});
    const {0:client,1:server}=new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({id:crypto.randomUUID().slice(0,8),c:null});
    await this.ctx.storage.setAlarm(Date.now()+TTL);
    return new Response(null,{status:101,webSocket:client});
  }
  async webSocketMessage(ws,raw){
    if(typeof raw!=='string'||raw.length>MAX_MSG){ws.close(1009,'Message too big');return}
    let m;try{m=JSON.parse(raw)}catch{return}
    if(m.type==='hello'){
      const a=ws.deserializeAttachment()||{};a.c=typeof m.c==='string'?m.c.slice(0,1024):null;ws.serializeAttachment(a);
      if(!m.again){const all=await this.ctx.storage.list({prefix:'e:'});ws.send(JSON.stringify({type:'snap',entries:[...all.values()]}))}
      this.peers();
    }else if(m.type==='put'){
      if(!KEY.test(m.k)||typeof m.c!=='string'||m.c.length>MAX_C||!Number.isFinite(m.t))return;
      const key='e:'+m.k,cur=await this.ctx.storage.get(key);
      if(cur&&(cur.t>m.t||(cur.t===m.t&&cur.c>=m.c))){ws.send(JSON.stringify({type:'put',...cur}));return} // el emisor tenía una versión vieja
      if(!cur){const n=(await this.ctx.storage.get('n'))||0;if(n>=MAX_ENTRIES)return;await this.ctx.storage.put('n',n+1)}
      const e={k:m.k,c:m.c,t:m.t};
      await this.ctx.storage.put(key,e);
      const out=JSON.stringify({type:'put',...e});
      for(const o of this.ctx.getWebSockets())if(o!==ws)try{o.send(out)}catch{}
      await this.ctx.storage.setAlarm(Date.now()+TTL);
    }
  }
  async webSocketClose(ws,code){try{ws.close(code===1005?1000:code,'bye')}catch{}this.peers(ws)}
  async webSocketError(ws){this.peers(ws)}
  peers(skip){
    const list=this.ctx.getWebSockets().filter(w=>w!==skip).map(w=>w.deserializeAttachment()).filter(a=>a&&a.c);
    const out=JSON.stringify({type:'peers',peers:list});
    for(const w of this.ctx.getWebSockets())if(w!==skip)try{w.send(out)}catch{}
  }
  async alarm(){
    if(this.ctx.getWebSockets().length){await this.ctx.storage.setAlarm(Date.now()+864e5);return}
    await this.ctx.storage.deleteAll();
  }
}

// Punto de entrada: /sync/<sala>. Lo usan la función de Pages (producción) y `wrangler dev` (desarrollo).
export async function route(req,ns,allowLocal){
  const url=new URL(req.url),m=url.pathname.match(/^\/sync\/([^/]+)$/);
  if(!m||!ROOM.test(m[1]))return new Response('Not found',{status:404});
  const origin=req.headers.get('Origin');
  if(origin&&origin!==url.origin&&!(allowLocal&&/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)))return new Response('Forbidden',{status:403});
  return ns.get(ns.idFromName(m[1])).fetch(req);
}
// ALLOW_LOCAL=1 solo en `npm run dev`: permite probar la app servida desde localhost en otro puerto.
export default {fetch:(req,env)=>route(req,env.ROOMS,env.ALLOW_LOCAL==='1')};
