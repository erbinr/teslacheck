// Verifica: claves i18n idénticas en es/pt/en, cobertura de checklist.json (fases > cards > ítems), textos usados por app.js,
// lista de palabras del código compartido, precache del SW. Uso: node tools/check.mjs
import {readFileSync,readdirSync,statSync} from 'node:fs';
import {join} from 'node:path';
const root=new URL('..',import.meta.url).pathname;
const R=f=>readFileSync(join(root,f),'utf8'),J=f=>JSON.parse(R(f));
const langs=['es','pt','en'],D=Object.fromEntries(langs.map(l=>[l,J(`i18n/${l}.json`)]));
const keys=(o,p='')=>Object.entries(o).flatMap(([k,v])=>Array.isArray(v)?[`${p}${k}[${v.length}]`,...v.flatMap((x,i)=>typeof x==='object'?keys(x,`${p}${k}[${i}].`):[])]:typeof v==='object'?keys(v,`${p}${k}.`):[p+k]);
let bad=0;const err=m=>{console.error('✗',m);bad++};
const base=new Set(keys(D.es));
for(const l of langs){const s=new Set(keys(D[l]));
  for(const k of base)if(!s.has(k))err(`${l}: falta ${k}`);
  for(const k of s)if(!base.has(k))err(`${l}: sobra ${k}`);
  const walk=(o,p)=>Object.entries(o).forEach(([k,v])=>typeof v==='string'?(v.trim()||err(`${l}: vacío ${p}${k}`)):v&&typeof v==='object'&&walk(v,`${p}${k}.`));walk(D[l],'');}
// checklist: cada ítem en una sola card; críticos primero dentro de cada card
const CL=J('checklist.json');let n=0,add=0,crit=0;const ids=new Set(),cids=new Set();
const WHO=new Set(['home','all','A','B','AB','later']);
for(const p of CL.phases){for(const l of langs)if(!D[l].phase[p.id])err(`${l}: falta fase ${p.id}`);
  for(const c of p.cards){if(cids.has(c.id))err('card duplicada '+c.id);cids.add(c.id);
    if(!WHO.has(c.who))err(`card ${c.id}: who desconocido ${c.who}`);if(!Number.isInteger(c.min))err(`card ${c.id}: min no entero`);
    for(const l of langs){if(!D[l].card[c.id])err(`${l}: falta card ${c.id}`);if(!D[l].ui['who_'+c.who])err(`${l}: falta ui.who_${c.who}`)}
    let seenNon=false;
    for(const i of c.items){n++;i.added&&add++;i.crit&&crit++;
      if(i.crit&&seenNon)err(`card ${c.id}: crítico ${i.id} después de no críticos`);if(!i.crit)seenNon=true;
      if(ids.has(i.id))err('id duplicado '+i.id);ids.add(i.id);
      if(i.added&&!i.src&&i.from!=='user')err('sin fuente '+i.id);
      for(const l of langs)if(!D[l].it[i.id])err(`${l}: falta ítem ${i.id}`);}}}
for(const l of langs){for(const id of Object.keys(D[l].it))if(!ids.has(id))err(`${l}: ítem huérfano ${id}`);
  for(const id of Object.keys(D[l].card))if(!cids.has(id))err(`${l}: card huérfana ${id}`);}
// textos de la interfaz usados en app.js
const app=R('app.js');const used=new Set([...app.matchAll(/\bt\('([A-Za-z_]+)'(?!\+)/g)].map(m=>m[1]));
for(const k of used)if(!(k in D.es.ui))err('ui sin traducir: '+k);
const dyn=/^(who_|st_|theme|ok$|bad$|na$|pendingOne$)/;
const unused=Object.keys(D.es.ui).filter(k=>!used.has(k)&&!dyn.test(k));if(unused.length)console.warn('aviso: claves ui sin uso directo:',unused.join(', '));
// palabras del código compartido
const W=[...R('words.js').matchAll(/'([a-z]+)'/g)].map(m=>m[1]);
if(W.length!==256||new Set(W).size!==256)err(`words.js: ${W.length} palabras (${new Set(W).size} únicas), deben ser 256`);
// SW precache
const sw=R('sw.js');const list=[...sw.match(/ASSETS=\[(.*?)\]/s)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]);
const files=[];const walkd=(d)=>readdirSync(join(root,d)).forEach(f=>{const p=join(d,f);if(['.git','tools','node_modules','functions','sync'].includes(f)||f.startsWith('.'))return;statSync(join(root,p)).isDirectory()?walkd(p):files.push(p)});walkd('.');
const skip=new Set(['sw.js','README.md','LICENSE','_headers','fonts/OFL.txt']);
for(const f of files)if(!skip.has(f)&&!list.includes(f))err('no precacheado: '+f);
for(const a of list)if(a!=='./'&&!files.includes(a))err('precache apunta a archivo inexistente: '+a);
console.log(`ítems: ${n} (originales ${n-add}, añadidos ${add}, críticos ${crit}); cards: ${cids.size}; claves i18n por idioma: ${base.size}; precache: ${list.length}`);
process.exit(bad?1:0);
