// Prueba de extremo a extremo de la revisión compartida con dos móviles simulados.
// Requisitos: app en http://localhost:8000 (python3 -m http.server 8000), servidor en ws://localhost:8787 (cd sync && npm run dev)
// y Playwright disponible (npm i -D playwright). Uso: node tools/e2e-sync.mjs
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const U=process.env.APP||'http://localhost:8000/',WS=process.env.SYNC||'ws://localhost:8787';
let fail=0;const ok=(c,m)=>{console.log((c?'✓ ':'✗ ')+m);if(!c)fail++};
const b=await chromium.launch();const errs=[];
const mk=async n=>{const c=await b.newContext({viewport:{width:390,height:844}});
  await c.addInitScript(ws=>{if(!localStorage.getItem('tc:lang')){localStorage.setItem('tc:lang','es');localStorage.setItem('tc:sync',ws)}},WS);
  const p=await c.newPage();p.on('pageerror',e=>errs.push(n+': '+e.message));return p};
const on=p=>p.waitForFunction(()=>document.querySelector('.sst')?.dataset.st==='on',null,{timeout:20000});
const A=await mk('A'),B=await mk('B');
await A.goto(U);await A.fill('#sname','Ana');await A.click('[data-act=share]');await on(A);
const seed=await A.textContent('#seedv');ok(/^([a-z]+-){4}\d\d$/.test(seed),'código generado: '+seed);
await B.goto(U+'#join='+seed);ok(await B.inputValue('#jseed')===seed,'el enlace del QR rellena el código');
await B.fill('#jname','Rui');await B.click('#jgo');await on(B);
await B.waitForFunction(()=>document.querySelectorAll('.people li').length===2,null,{timeout:5000}).then(()=>ok(1,'B ve a 2 personas'),()=>ok(0,'B ve a 2 personas'));
await A.evaluate(()=>{document.querySelector('#card-c-arrive').open=true});
await A.click('#card-c-arrive .item.exp .k-bad');await A.keyboard.type('VIN distinto');await A.click('#plate');await A.fill('#plate','AB-12-CD');await A.click('#vin');
await B.waitForFunction(()=>/VIN distinto/.test(document.querySelector('[data-g=issues]').textContent),null,{timeout:5000}).then(()=>ok(1,'la incidencia y su nota llegan a B'),()=>ok(0,'la incidencia y su nota llegan a B'));
await B.waitForFunction(()=>document.querySelector('#plate').value==='AB-12-CD',null,{timeout:5000}).then(()=>ok(1,'la matrícula llega a B'),()=>ok(0,'la matrícula llega a B'));
await B.click('[data-act=auto]');
await A.waitForFunction(()=>/Cards \d/.test(document.querySelector('.people').textContent),null,{timeout:5000}).then(()=>ok(1,'el reparto de cards llega a A'),()=>ok(0,'el reparto de cards llega a A'));
await B.evaluate(()=>{document.querySelector('#card-c-body').open=true});await B.click('#card-c-body [data-act=allok]');
await A.waitForFunction(()=>document.querySelector('[data-cnt=c-body]').textContent==='7/7',null,{timeout:5000}).then(()=>ok(1,'«marcar pendientes» llega a A'),()=>ok(0,'«marcar pendientes» llega a A'));
await A.reload();await on(A);ok(await A.textContent('[data-cnt=c-body]')==='7/7','A conserva todo tras recargar');
const C=await mk('C');await C.goto(U+'#join=abeto-agua-aire-ajo-11');await C.fill('#jname','Eva');await C.click('#jgo');await on(C);
ok(await C.textContent('[data-g=done]')==='0','otro código abre una sala vacía');
ok(!errs.length,'sin errores de página'+(errs.length?': '+errs.join('; '):''));
await b.close();process.exit(fail?1:0);
