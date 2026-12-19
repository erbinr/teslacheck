# Tesla Delivery Checklist

Checklist PWA (es / pt / en) para revisar un Tesla Model 3 el día de la entrega: 89 puntos con estado OK / Problema / N/A, notas, matrícula, VIN, campos personalizados, barra de progreso apilada por estado, idioma ES·PT·EN, tema auto/claro/oscuro, resumen de incidencias y PDF imprimible. HTML + CSS + JS vanilla, sin build.

## Recorrido por cards

Los puntos se agrupan en **14 cards en el orden en que se recorre el coche**, dentro de 6 fases: en casa (1), al llegar (2), vuelta exterior (3–6), dentro (7–12), antes de firmar (13) y después (14). Cada card indica puntos, minutos estimados y quién la suele hacer (persona A fuera, persona B dentro).

- **15 puntos críticos** (`"crit": true` en `checklist.json`) bloquean la firma: van primero en su card, con borde naranja.
- **Evaluación rápida**: la card muestra abierto solo el punto en curso, con botones grandes; al marcar pasa al siguiente pendiente. «Problema» abre la nota (¿dónde exactamente?). «Marcar N pendientes como OK» con deshacer durante 5 s. Al terminar, botón a la siguiente parada.

## Revisión compartida (opcional)

«Compartir esta revisión» genera un código de 4 palabras y un número (p. ej. `faro-lince-sal-mar-47`, ~38 bits) con su QR. Quien lo tiene abre la misma lista en otro móvil (el QR lleva a `/#join=<código>`) y cada marca llega a los demás al momento. Se pueden asignar cards a cada persona, filtrar «Mis cards» y repartirlas automáticamente. Sin conexión, los cambios se guardan y se envían al volver.

- **Cifrado de extremo a extremo** (`sync.js`): el código se estira con PBKDF2-SHA-256 (600 000 iteraciones) y da el id de la sala, una clave AES-GCM-256 y una clave HMAC para nombrar cada entrada. El servidor solo ve nombres opacos, texto cifrado y marcas de tiempo. El código nunca sale del móvil (el `#join=` del enlace no se envía al servidor).
- **Conflictos**: cada punto guarda `{v, t, by}` (valor, marca de tiempo, quién); gana el cambio más reciente por campo, y si dos personas tocan el mismo punto a la vez, se avisa en la fila.
- **Servidor** (`sync/`): Worker de Cloudflare con un Durable Object por sala (WebSocket con hibernación, plan gratuito). Límites: 12 conexiones y 3000 entradas por sala, mensajes de 16 KB; la sala se borra tras 30 días sin uso. `functions/sync/[room].js` (Pages Function) enruta `/sync/<sala>` del mismo dominio al Durable Object, así que la CSP sigue siendo `connect-src 'self'`.
- Sin compartir, la app no hace ninguna llamada de red. Si el servidor no está configurado, compartir muestra «servidor no disponible» y todo sigue guardándose en el móvil.

## Privacidad

**Sin compartir, la app no comunica ningún dato.** Todo se guarda en `localStorage` del dispositivo. Si compartes una revisión, sus datos viajan y se guardan cifrados (ver arriba) y el servidor no puede leerlos. Sin analítica, sin cookies, sin llamadas de red salvo cargar la propia app (la CSP en `_headers` lo impone). Funciona offline tras la primera carga (service worker red-primero con respaldo en caché).

## Aviso legal

**Esta app no está afiliada a Tesla, Inc.** Es solo una guía de ayuda y sugerencia: los autores no se hacen responsables de nada (decisiones tomadas, defectos no detectados, errores u omisiones, ni del uso de la información). Confirma siempre con Tesla y las fuentes oficiales. El aviso aparece en la cabecera, el pie y el PDF, en es/pt/en (`disclaimer` en `i18n/*.json`).

## Guardado

Cada revisión se guarda en `localStorage` (`tc:list:<id>`, con `tc:active` apuntando a la abierta; se pueden tener varias y cambiar entre ellas). El estado v1 (`tc:state:v1`) se migra solo al abrir la app y se conserva intacto. Todo lo que escribes se guarda (debounce de 200 ms) y de inmediato al cambiar de pestaña, desenfocar o cerrar (`visibilitychange`, `pagehide`, `beforeunload`, `blur`). Solo se borra con *Reiniciar*. Muestra un indicador «Guardado» y un aviso rojo si el navegador no deja guardar (cuota o modo privado). Pide `navigator.storage.persist()` para que el navegador no borre los datos.

## Créditos

La estructura y los 63 ítems originales (traducidos a pt/en y adaptados a Portugal en 2 ítems: V16 y documentos) proceden de la [checklist de entrega de Pedidos Tesla](https://pedidostesla.pages.dev/checklist) de **EdaL (Enrique DC)**. Los 26 ítems añadidos llevan su fuente enlazada (o vienen de la experiencia del autor) en la app (`checklist.json`): Tesla Portugal FAQ, r/TeslaPortugal, Tesla Service Manual, Abstract Ocean, teslaowners.uk, r/teslamotors y AccessoriesForTesla.
Los puntos legales/administrativos son orientativos: confirma con tu asesor y las fuentes oficiales.

## Desarrollo

```
python3 -m http.server 8000   # http://localhost:8000
node tools/check.mjs          # i18n completo en es/pt/en, cobertura de cards, críticos primero, textos usados, precache del SW
cd sync && npm install && npm run dev                          # servidor de sincronización local en :8787
# en la consola del navegador: localStorage.setItem('tc:sync','ws://localhost:8787')
node tools/e2e-sync.mjs       # dos móviles simulados con Playwright (requiere lo anterior)
```

Estructura: `checklist.json` (fases > cards > ítems con `crit`, `min`, `who`), `i18n/*.json` (textos), `app.js`, `sync.js` (cifrado y WebSocket), `words.js` (256 palabras del código), `styles.css` (incluye `@media print`), `sw.js`, `manifest.webmanifest`, `icons/`, `fonts/` (Barlow, OFL), `vendor/qrcode.mjs` (MIT, Kazuhiko Arase), `sync/` (Worker), `functions/` (Pages Function).
Al cambiar cualquier archivo servido, añade nuevos archivos a `ASSETS`.

## Despliegue (Cloudflare Pages)

Sitio estático: sin comando de build, directorio de salida `/` (raíz). Conecta el repo en Cloudflare Pages (rama de producción `main`) o `npx wrangler pages deploy . --project-name teslacheck`. Añade el dominio personalizado en el proyecto Pages.

Para activar la revisión compartida (todo en el plan gratuito):

1. `cd sync && npm install && npx wrangler deploy` crea el Worker `teslacheck-sync` con su Durable Object.
2. En el proyecto de Pages: Settings › Bindings › Add › Durable Object namespace, nombre `ROOMS`, namespace del Worker `teslacheck-sync` (clase `Room`). Vuelve a desplegar.
3. Comprueba que `https://<dominio>/sync/<32 hex>` responde 426 (espera WebSocket). Sin el paso 2 responde 503 y la app sigue funcionando sin compartir.

## Licencia

MIT. Incluye la tipografía Barlow (SIL OFL 1.1, `fonts/OFL.txt`) y qrcode-generator de Kazuhiko Arase (MIT, cabecera en `vendor/qrcode.mjs`).
