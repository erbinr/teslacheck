// Pages Function: /sync/<sala> → Durable Object del Worker teslacheck-sync (binding ROOMS).
// Sin binding configurado responde 503 y la app sigue funcionando sin sincronizar.
const ROOM=/^[0-9a-f]{32}$/;
export async function onRequest({request,env,params}){
  if(!ROOM.test(params.room))return new Response('Not found',{status:404});
  if(!env.ROOMS)return new Response('Sync not configured',{status:503});
  const origin=request.headers.get('Origin'),self=new URL(request.url).origin;
  if(origin&&origin!==self)return new Response('Forbidden',{status:403});
  return env.ROOMS.get(env.ROOMS.idFromName(params.room)).fetch(request);
}
