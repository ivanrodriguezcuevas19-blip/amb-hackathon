# Plan de trabajo · Hackathon de Inteligencia Ambiental · Equipo 9

**Proyecto:** «Signos de aula a voz», un asistente en el navegador para un **profesor sordo de inglés** en el aula.
El profesor hace un signo de un vocabulario acotado de clase; el sistema lo reconoce, se lo enseña con su
confianza y, si el profesor no lo cancela, lo dice **en voz alta y en inglés** al alumnado. Además escucha el aula y le avisa
**por luz o vibración** cuando un alumno habla o hay ruido.

> Es un prototipo de hackathon: el objetivo **no** es traducir la BSL completa, sino un vocabulario de
> 6 signos (4 de la BSL y 2 gestos propios) que funcione en directo, con dos señales, estado perceptible y un fallo previsto bien resuelto.

| Rol | Persona | Responde de | Pregunta que le puede caer |
|---|---|---|---|
| Percepción (+ integración y repositorio) | Iván Rodríguez | MediaPipe, clasificador de signos, CLAP y umbrales | ¿Qué entra al modelo y qué sale? |
| Interacción | Dante Pérez | `state.js`, voz, avisos por color/vibración, cuenta atrás, cancelación y deshacer | ¿Cómo sabe la persona qué ha entendido el sistema? |
| Pruebas | Keneth Ruiz | Vocabulario BSL, grabación de datos, matriz de confusión, tests, prueba cruzada, `FALLOS.md` | ¿Cuándo se equivoca y qué pasa entonces? |

---

## 0. Estado del código: léelo primero (también vuestros agentes de IA)

**Rama base:** `main` (el esqueleto ya está fusionado). **Estado:** la cadena completa funciona con el vocabulario de
la demo (§0.3), reconocido con reglas. **Los umbrales de los signos BSL solo están probados con manos sintéticas:
falta calibrarlos con la cámara.** Sigue siendo provisional la segunda señal (volumen en vez de CLAP).

Escenario: un profesor sordo **británico** de inglés. Los signos son de la **BSL** (British Sign Language), no de la LSE.

### 0.1 Qué funciona hoy

Cámara → MediaPipe (21 puntos por mano) → 6 signos (4 de la BSL + 2 gestos propios, §0.3) → voz local en inglés (`en-GB`)
del sistema → historial con hora + destello verde en el portátil + vibración en el S24.
Tests: `node --test tests/*.test.mjs` (100 tests: `gestures.js`, `signs.js`, `server.mjs`, `state.js`, `alerts.js`, `speech.js`, `muestras.js` y `volumen.js`; en Node ≥ 22 `node --test tests/` falla porque toma la carpeta como un archivo).

### 0.2 Cómo arrancarlo

1. En el Mac, en la carpeta del repositorio:
   - **Con el móvil:** `./demo.sh`. Pide la contraseña de administrador, permite a `node` recibir conexiones
     en el cortafuegos de macOS **solo mientras corre el servidor** y lo vuelve a bloquear al parar (Ctrl+C,
     cerrar la terminal o si el servidor falla). Así no queda nada abierto ni hay que acordarse de cerrarlo.
   - **Solo el portátil** (sin móvil): `node server.mjs`. No toca el cortafuegos.
   - Node ≥ 18; no hace falta `npm install`.
2. En el Mac, abrir **http://localhost:8000** → «Activar cámara». Sin cámara o sin internet, las teclas 1–6 simulan los signos. No abrir `index.html` con doble clic ni con
   otro servidor: sin `server.mjs` no hay vibración (el portátil lo indica: «sin servidor»).
3. Móvil: activar el **hotspot del S24** y conectar el Mac a él. En Chrome del S24, abrir la URL que imprime el
   servidor en la línea «Móvil (mismo hotspot)» y tocar «Activar avisos». Subir a mano el tiempo de bloqueo
   de pantalla (§3.3). En el portátil, «Probar móvil» tiene que hacerlo vibrar y poner «conectado».
4. **Si el móvil se queda cargando** y en la terminal no aparece ninguna línea `← <ip> GET …`, la petición no
   llega al Mac:
   - ¿Se arrancó con `./demo.sh` y no con `node server.mjs`? Sin el script, el cortafuegos de macOS bloquea a
     `node` y el móvil se queda cargando sin error.
   - ¿El Mac está conectado al hotspot del S24? ¿Se abrió la IP de la interfaz correcta? (El servidor imprime
     la interfaz de cada IP.)
   - No es por usar `http`: una página `http` carga igual; sin `https` solo se pierde el *Wake Lock*.
5. **Si el móvil dice «sin vibración»**, la página lo explica al tocar «Activar avisos» (y con «Probar vibración»):
   - **iPhone (cualquier navegador, también Chrome): no puede vibrar.** En iOS todos los navegadores usan el
     motor de Safari (WebKit), y WebKit no tiene `navigator.vibrate`. No se arregla con ajustes ni cambiando de
     navegador. Ese iPhone solo recibe el **color a pantalla completa y el texto** del aviso. Para la demo con
     vibración hace falta un **Android** (el S24 del plan). Comprobado el 8-dic con un iPhone 17 Pro y Chrome.
   - **Android y la página se abrió desde otra app** (WhatsApp, lector de QR, Gmail…): esa app la abre en su
     navegador interno, que bloquea la vibración. Copiar la dirección y pegarla en la barra de Chrome.
   - **Android, Firefox:** abrirla en Chrome o Samsung Internet.
   - **Android, Chrome, y aun así no vibra:** quitar el modo silencio y No molestar y activar la vibración en
     Ajustes › Sonidos y vibración (el navegador no puede saberlo: `vibrate()` devuelve `true` igual).
   - Ojo: el portátil marca el móvil como «Conectado» aunque no pueda vibrar (solo sabe que hay una conexión
     abierta). Mirar siempre el mensaje del propio móvil.
6. Por qué no se permite `node` para siempre: la regla vale para **cualquier** programa de `node` en
   **cualquier** red (p. ej. un WiFi público). Si se apaga el Mac en mitad de la demo, la regla se queda hasta
   la próxima vez que se ejecute `./demo.sh`. Ojo: al terminar, el script quita la regla de `node` aunque ya
   la tuvieras de antes.

### 0.3 Vocabulario: BSL simplificada y dos gestos propios

Fuente: ilustraciones del diccionario de british-sign.co.uk. La lista está en `SIGNS` (`signs.js`) y los
umbrales, en las constantes `WAVE`, `THUMB_UP` y `LITTLE_UP` de `gestures.js`.

| Signo | Cómo es en la BSL | Qué reconocemos (simplificación) | Frase |
|---|---|---|---|
| `hello` (HELLO) | Saludar con la mano junto a la cabeza | Una mano abierta, palma a la cámara, **en la parte alta de la imagen** (no hay puntos de la cara) y ≥ 2 cambios de sentido en 1,2 s | «Good morning, everyone!» |
| `good` (GOOD) | Pulgar arriba y movimiento corto hacia delante, con **una o dos manos** | Pulgar arriba mantenido 0,7 s, **solo con una mano** (con dos es `finish`); no se pide el movimiento | «Well done!» |
| `bad` (BAD) | Puño con el meñique arriba y movimiento corto hacia delante | Meñique arriba mantenido 0,5 s; no se pide el movimiento | «Not quite, try again.» |
| `finish` (FINISHED) | Dos pulgares arriba que hacen un pequeño círculo hacia fuera | Los dos pulgares arriba 0,5 s; no se pide el círculo | «Time's up, pens down.» |
| `silencio` | **Gesto propio, no BSL** | Manos cruzadas en X, 0,5 s | «Silence, please.» |
| `descanso` | **Gesto propio, no BSL** | T de «tiempo muerto», 0,5 s | «Let's take a break.» |

- Hacer el signo completo (con su movimiento) también vale: las reglas no exigen que la mano esté quieta.
- `good` se mantiene 0,7 s, y no 0,5 s, para que dé tiempo a que aparezca la segunda mano de `finish`.
- Memoria: contar estas simplificaciones, y sobre todo que GOOD con dos manos (correcto en BSL) se lee como FINISHED.
- **Imágenes:** van en `signos/` (`hello.jpeg`, `bsl-good.png`, `bsl-bad.png`, `bsl-finished.png`), en git desde el
  14-dic. Son de british-sign.co.uk y los derechos son de sus autores; sin ellas, la app funciona igual.
- Para cambiar un signo: `SIGNS`, sus tests y `node audio/generar.mjs`.

### 0.4 Archivos, dueño y qué falta

| Archivo | Dueño | Estado | Qué falta |
|---|---|---|---|
| `index.html`, `style.css`, `index.js` | Iván (integración) | Interfaz de la demo, con `state.js` conectado (Dante): fichas, defensas on/off, modo proyector (P), teclas 1–9, cuenta atrás, cancelación, espera en azul, historial con lo cancelado; micro conectado con `volumen.js` (la tecla A queda de respaldo); panel «Ruido del aula» con el nivel en directo, el umbral y «Calibrar silencio» | Cambiar la puerta de volumen por CLAP (mismo evento `{ type: "student", speaking }`); zona de interés (§3.4); «no veo tu mano» (fallo 8) |
| `gestures.js` | Iván | Con tests: posturas, movimiento de HELLO (`Track`), hold, histéresis y cooldown. Se han quitado los gestos del mando de la P2 | Calibrar `WAVE`, `THUMB_UP` y `LITTLE_UP` con la cámara |
| `signs.js` | Iván (vocabulario: Keneth) | Vocabulario de la demo con reglas, con tests (§0.3) | k-NN (§3.1), si llega; HELLO lleva movimiento y un k-NN estático no lo distingue |
| `speech.js` | Dante | Hecho, con tests: voz local preferida (Daniel; nunca las voces de efectos de macOS), `stop()`, watchdog y plan B con audios pregrabados (`?voz=audio` lo fuerza) | Probar en el portátil de la feria qué voz elige |
| `audio/` | Dante | Audios del plan B (`.wav` con la voz Daniel) + `manifest.json` | Regenerarlos con `node audio/generar.mjs` (macOS) cuando cambie el vocabulario |
| `alerts.js` | Dante | Hecho, con tests: un aviso por cada tipo de `state.js` (color, palabra y ritmo de vibración propio) | Comprobar en el S24 que los ritmos se distinguen en el bolsillo |
| `movil.html` | Dante | Funciona: vibra, cambia de color y enseña la palabra del aviso y la frase | — |
| `server.mjs` | Iván | Funciona, con tests | Nada, salvo que cambie el contrato (§0.5) |
| `state.js` | Dante | Hecho, con tests, y conectado en `index.js` | Signo «corrección» (deshacer) el día 11 |
| `audio-worker.js` | Iván | **No existe** | CLAP en un Web Worker (§2, §3.5) |
| `muestras.js` | Keneth | Hecho, con tests: características (21 puntos con origen en la muñeca, escalados por `handSize`, la izquierda espejada, + posición de una mano respecto a la otra), k-NN, validación dejando fuera a una persona y matriz en Markdown | Que Iván use `features()` y `createKnn()` en `signs.js` o diga qué cambiar |
| `grabador.html`, `grabador.js`, `grabador.css` | Keneth | Hecho: tomas de 3 s (~10 muestras/s, solo puntos), recuento por persona y signo, juntar los JSON de los tres, deshacer, k-NN en vivo y matriz en la página | Grabar los signos definitivos y «nada» con los tres |
| `tools/matriz.mjs` | Keneth | Hecho: `node tools/matriz.mjs muestras-*.json` saca la matriz en Markdown para `FALLOS.md` | — |
| `tests/` | Keneth | **Keneth, ojo:** en `gestures` se han borrado los tests de la P2 de activación, puño (cerrar), deslizar y volumen, porque ese código ya no existe, y se han añadido los de la BSL. También: `signs`, `server`, `state`, `alerts`, `speech`, `muestras` | La matriz con muestras reales de los tres |

### 0.5 Contratos entre módulos (no romperlos sin avisar y actualizar aquí)

- `signs.js`: `SIGNS` (la interfaz pinta una ficha por signo con `phrase`, `gesture`, `source` = `BSL | gesto propio` e
  `image`, opcional);
  `createSignRecognizer().update({ right, left, t, aspect })` →
  `{ signs: [{ name, phrase, latencyMs }], progress: [{ hand, progress, name }] }`; `setDefenses(VERSIONS.final | VERSIONS.sinDefensas)`.
- `volumen.js`: `createVolumeGate({ threshold, onMs, offMs })` → `{ threshold, setThreshold(v), update(level, t) → on, reset() }`.
  Con él, `index.js` manda `{ type: "student", speaking }` a `state.js` (CLAP mandará el mismo evento).
  Umbral inicial: `?umbral=` en la URL > `localStorage` («umbral») > `DEFAULT_THRESHOLD`, siempre dentro de `THRESHOLD_RANGE`.
- `speech.js`: `initSpeech()` → voz (`{ name, lang, prerecorded? }`) o `null`; `speak(text)` → `true` si va a sonar;
  `stop()` la corta. `speech` (un `EventTarget`) emite `ttsStart` y `ttsEnd` con `detail.text`; `ttsEnd` sale
  siempre una vez por cada `ttsStart` (`detail.reason`: `end | stopped | error | watchdog`). Con ellos `state.js`
  ignora el micro (fallo 3).
- `state.js`: `createStateMachine(opciones)` → `{ update(evento) → acciones[], view(t) }`. Eventos:
  `tick`, `sign {name, phrase}`, `lowConfidence`, `hands {visible}`, `student {speaking}`, `cancel`, `ttsStart`,
  `ttsEnd`, todos con `t` en ms. Acciones: `speak {phrase}`, `stopSpeech`, `alert {kind, text}`,
  `history {phrase, result}`, `watchdog`. `view(t)` → `{ state, phrase, remainingMs, studentSpeaking, micIgnored }`
  con `state` ∈ `idle | countdown | waiting | speaking | notUnderstood`. `ALERT_KINDS` lista los avisos que emite.
- `alerts.js`: `ALERTS = { tipo: { label, color, vibrate } }` con un tipo por cada `ALERT_KINDS` de `state.js` más
  `prueba`; `alertTeacher(tipo, texto)` → nº de móviles que lo recibieron, o `null` si no hay servidor. Un tipo
  desconocido lanza un error. Al móvil le llega `{ kind, text, label, color, vibrate }`.
- `server.mjs`: `POST /aviso` (JSON, solo desde el propio Mac) se reenvía tal cual a `GET /eventos`
  (Server-Sent Events, evento `aviso`); `GET /estado` → `{ moviles }`.

### 0.6 Atajos del esqueleto (deuda conocida)

- Sin CLAP, «habla un alumno» es **el volumen del micro** por encima de un umbral (`volumen.js`, ajustable en el panel «Ruido del aula»):
  no distingue la voz de una silla o del proyector. La tecla A sigue simulándolo como respaldo.
- Aún no llega ningún evento `lowConfidence` a `state.js`: lo mandará el k-NN cuando dude.
- **Bajar la mano demasiado pronto cancela la frase.** Tras HELLO lo natural es bajar la mano, pero la cuenta atrás
  (0,8 s) lo toma como «cancelar». Hay que mantenerla arriba hasta el verde: se ensaya, no se ha tocado `state.js`.
- `isCrossed` (P2) no comprueba que las manos se crucen: con las muñecas juntas y los dedos abiertos en V también
  salta `silencio`.
- En el modo proyector, Esc sale de pantalla completa (lo decide Chrome) y no cancela: ahí se cancela bajando las manos.
- Un signo simulado con el teclado no se cancela por no haber manos; si la cámara ve una y luego desaparece, sí.
- HELLO usa la altura en la imagen, no la cabeza: depende de cómo esté encuadrada la cámara (§3.4).
- `grabador.js` tiene su propio `findHand()`: si MediaPipe etiqueta igual las dos manos, pierde una. La app ya usa
  `assignHands()` de `gestures.js`, que lo corrige (Keneth: cambiarlo antes de grabar muestras de `finish`).
- Sin CLAP (la segunda señal es solo volumen), sin zona de interés y sin «no veo tu mano».
- `grep -rn "shortcut:" *.js` lista los atajos marcados en el código.

### 0.7 Reglas para trabajar (personas y agentes de IA)

- Una rama por tarea, creada desde `main` (`git switch -c <rol>/<tarea>`). Nada de commits directos a `main`:
  se fusiona cuando los tests pasan y el resto del equipo lo ha visto.
- Cada uno toca solo los archivos de su rol (§0.4). Lo que cruce roles se conecta por los contratos de §0.5.
- La lógica va en módulos puros (sin DOM ni imports del CDN) con su test en `tests/`. `node --test tests/`
  tiene que pasar antes de cada push.
- Comentarios y textos de la interfaz en español; módulos ES sin *bundler* ni `npm install`.
- No subir PDF (salvo `FallosEquipo 9.pdf`), `.env` ni grabaciones de vídeo o audio de personas (para el k-NN se
  guardan landmarks, no imágenes). `.gitignore` ya excluye los demás PDF.
- Si cambias un contrato, el vocabulario o el estado de un archivo, actualiza este §0 en el mismo commit.
- Cada bloque de cambios se apunta en el registro de §0.8, también en el mismo commit.

### 0.8 Registro de cambios

Lo más reciente, arriba. Rama `integracion/signos-bsl-y-demo`, fusionada con `main` el 14-dic.

- **14-dic · Ilustraciones y fallos de la feria.** Se suben `signos/` (4 ilustraciones de british-sign.co.uk, hasta ahora
  fuera de git por la licencia) y `FallosEquipo 9.pdf` (los tres fallos de la feria
  y el canal de respuesta). Sin cambios de código, solo comentarios. **Falta confirmar el permiso de las ilustraciones.**
- **14-dic · Bloque 3, interfaz de la demo.** Fichas con ilustración, gesto, frase, origen y tecla; barra de «manteniendo»
  y, al reconocerse, ficha en verde con la latencia (**sin %**: las reglas no dan una confianza real; con k-NN saldrá de
  sus votos). Interruptor «Defensas: on/off». Modo proyector (P) con el subtítulo para la clase: solo lo que ya se está
  diciendo, 8 s, y marco con el color de estado. Teclas 1–9 simulan el signo n.º N, también sin cámara y **sin internet**
  (MediaPipe se carga aparte). Fuera los textos «LSE» y «Esqueleto». Comprobado en Chrome con cámara simulada: GOOD de
  extremo a extremo con MediaPipe real (sobre su ilustración), cancelar bajando la mano y con Esc, y arranque sin
  MediaPipe ni imágenes. De la revisión: los tiempos ya no dependen de que MediaPipe funcione, calibrar no dispara avisos
  y la tecla A no se queda pulsada al cambiar de ventana. **Falta probarlo con una persona delante de la cámara.**
- **14-dic · Bloque 2, umbral de ruido.** Panel «Ruido del aula»: nivel del micro en directo (azul = habla un alumno),
  umbral con control deslizante logarítmico (0,005–0,2) y «Calibrar silencio (3 s)» (percentil 95 × 1,5). El umbral se
  recuerda en el navegador; `?umbral=` manda sobre él. `setThreshold()` en `volumen.js`. Comprobado en Chrome con un
  micro simulado; **falta probarlo con el ruido real del aula**.
- **14-dic · Bloque 1, vocabulario BSL.** HELLO, GOOD, BAD y FINISHED con reglas, más los dos gestos propios (§0.3).
  Fuera de `gestures.js` los gestos del mando de la P2 y sus tests. `assignHands()` reparte dos manos con la misma
  etiqueta. El hold tolera perder una mano ≤ 250 ms. `signos/` fuera de git por la licencia; `server.mjs` sirve
  `.jpeg`, `.jpg` y `.webp`. Audios regenerados. Con MediaPipe real solo se ha comprobado GOOD, sobre su ilustración;
  **falta calibrar con la cámara**.

---

## 1. Qué pide el enunciado y cómo lo cumplimos

| Requisito | Cómo lo cumplimos |
|---|---|
| Dos señales de laboratorios distintos | **Señal 1:** manos con MediaPipe Hand Landmarker (lab. de manos, tutorial 4). **Señal 2:** sonido del aula con CLAP en transformers.js (lab. de sonido, tutorial 5). |
| Todo en el dispositivo | Los modelos se descargan del CDN, pero el vídeo y el audio se procesan en el navegador y no se envían a ningún sitio. Voz con una voz **local** del sistema (`localService === true`). |
| Estado perceptible | **Canal principal: color, que se percibe de reojo sin leer.** Ámbar pulsante = cuenta atrás (aún se puede cancelar); verde breve = lo estoy diciendo; azul = habla un alumno; rojo corto = no te he entendido. Vibración con patrones distintos en el móvil del profesor (Samsung S24). **Apoyo secundario:** franja de texto (signo y %, «Diré "Silencio" en 0,8 s») e historial de lo dicho, con hora, para comprobar qué salió por el altavoz. |
| Un fallo previsto | **Falso positivo de signo** (el profesor gesticula al explicar: problema de Midas) → *hold* de 0,5 s + cuenta atrás + cancelación. **Falso positivo de audio** (CLAP oye la propia voz del TTS y avisa de que «habla un alumno») → el micro se ignora mientras habla el TTS y 500 ms después. |
| Canal adecuado | Persona sorda: **luz o vibración**. El enunciado pide que lo perciba «sin tener que mirar ni tocar una pantalla», así que el **canal principal es la vibración del móvil Android del profesor (S24)**, que recibe los avisos del portátil por la red local del hotspot del propio móvil (§3.3). Como apoyo, destello de color a pantalla completa en el portátil (≤ 3 destellos por segundo). La voz es para el alumnado, no para él. |
| Sin simular la discapacidad | No se prueba «haciendo de sordo». Lo que haga falta saber del perfil sale de la ficha de perfil. Para los signos se consulta un diccionario de BSL (british-sign.co.uk). |
| Nivel de ambición | Objetivo: **esperado** (dos señales fusionadas y estado perceptible) para el día 9; **avanzado** (cuándo no actuar y deshacer) para el día 14. |

---

## 2. Tecnologías

| Pieza | Tecnología | Versión / modelo | Por qué |
|---|---|---|---|
| Base | HTML + CSS + JS (módulos ES), sin bundler | — | Igual que la P1 y la P2. En la demo la sirve `server.mjs` desde el Mac en `localhost` (contexto seguro, que la cámara y el micro necesitan). GitHub Pages queda solo como copia sin vibración: desde una página https el navegador no deja llamar a una IP local. |
| Señal 1: manos | `@mediapipe/tasks-vision` · HandLandmarker | 1.2.2 (la de la P2; existe la 1.2.3) · `hand_landmarker.task` float16 | Ya lo dominamos: el bucle, el *delegate* GPU→CPU y las defensas anti-Midas están hechos en la P2. |
| Clasificador de signos | k-NN propio en JS sobre landmarks normalizados (alternativas en el §3) | — | Añadir un signo es grabar muestras, sin entrenar nada. Unas 40 líneas. |
| Señal 2: audio | **transformers.js** `@huggingface/transformers` · `zero-shot-audio-classification` | 4.3.2 · `Xenova/clap-htsat-unfused` (cuantizado, ≈160 MB, se cachea) | Cumple el requisito de transformers.js y es la base de embeddings de CLAP del enunciado. Sin entrenamiento: etiquetas de texto. |
| Captura de audio | Web Audio API (`AudioContext({ sampleRate: 48000 })` + AudioWorklet con un búfer circular de ~2 s); `getUserMedia` con `autoGainControl: false` y `noiseSuppression: false` | — | CLAP espera audio mono a 48 kHz en `Float32Array`. El AudioWorklet entrega bloques de 128 muestras y el AGC deforma los umbrales. |
| Rendimiento | Web Worker para CLAP; `device: 'webgpu'` con *fallback* a `'wasm'`; **como mucho 1 inferencia en vuelo** (si llega otra ventana mientras infiere, se descarta), una cada 1–1,5 s | — | Para que CLAP no congele MediaPipe ni acumule una cola en el worker. Hay que medirlo juntos en el portátil de la feria **antes del día 9**. |
| Voz (salida) | Web Speech API `speechSynthesis`, voz en inglés (`en-GB`) con `localService === true` (p. ej. Daniel en macOS), elegida tras el evento `voiceschanged` | — | Coste cero y latencia mínima. **Plan B: 5–6 audios pregrabados** en el repositorio (uno por signo + «Sorry, let me correct that.»): <500 KB, offline y siempre igual. Descartado un TTS de transformers.js (`mms-tts-eng`): pesa ≈200 MB más, encima de CLAP. |
| Aviso al profesor | `navigator.vibrate` en el S24 + destello en el portátil. `server.mjs`: Node sin dependencias en el Mac; la app le manda el aviso con `fetch` a `localhost` y el móvil lo recibe por Server-Sent Events (`EventSource`) en `http://IP-del-Mac:8000/movil.html` | Node ≥ 18 | El canal que percibe una persona sorda sin mirar. Va por el hotspot del S24: no necesita internet ni el WiFi de la universidad (que suele aislar a los dispositivos entre sí), y el aviso no sale de nuestros dispositivos. `vibrate` **no funciona en iPhone con ningún navegador** (todos usan WebKit, que no lo tiene; comprobado con Chrome en un iPhone 17 Pro): ahí solo llegan color y texto (§0.2, fallo 11). |
| Tests | `node --test` con manos sintéticas | — | Reutilizamos `tests/hands.mjs` de la P2. |
| Opcional (avanzado) | Whisper `onnx-community/whisper-base` (transformers.js), `language: 'spanish'` | 4.3.2 | Subtítulos de lo que pregunta un alumno, para el profesor. Solo si sobra tiempo: pesa y es lento. |

Las versiones de transformers.js y tasks-vision están comprobadas en npm. Los tamaños de los modelos son aproximados.

---

## 3. Decisiones que hay que tomar en equipo

### 3.1 Cómo reconocer los signos (la decisión más importante)

| Opción | Ventajas | Inconvenientes |
|---|---|---|
| **A. Reglas a mano** (como la P2, con `customGestures`) | Reutiliza lo hecho, se explica fácil y se prueba con manos sintéticas | Cada signo se programa a mano; frágil con signos parecidos o con movimiento |
| **B. k-NN sobre landmarks** grabados en el navegador (20–30 muestras por signo) | Añadir un signo es grabarlo; robusto a la forma de la mano; sin Python | Depende de quién grabó y de la cámara; solo signos estáticos, salvo que se añada la trayectoria |
| **C. GestureRecognizer + MediaPipe Model Maker** (entrenado en Python) | El modelo más robusto | Hace falta un *dataset* de imágenes y una *pipeline* de Python: no da tiempo |

**Recomendación:** A para el esqueleto de hoy (2 signos) y **B** a partir del viernes. Características para el
k-NN: los 21 puntos con origen en la muñeca, escalados por el tamaño de la mano (`handSize` de la P2, que mide
de la muñeca a la base del dedo medio: no cambia al cerrar la mano) y espejados si es la mano izquierda.
Las muestras se graban entre los tres, a varias distancias y ángulos, y se validan **dejando fuera a una
persona** (se entrena con dos y se prueba con la tercera): así se ve si funcionará en la feria con otra gente. Encima del k-NN se mantienen el *hold* y el *cooldown* de
`GestureController`. Criterio para elegir: si los 5 signos se distinguen por la forma de la mano, B; si
dependen del movimiento, hay que añadir el desplazamiento (`Track` de la P2) o cambiar el vocabulario.

### 3.2 Vocabulario

**Idiomas:** el profesor es sordo y signa en **BSL** (es británico); la voz dice cada signo **en inglés** al alumnado,
porque da clase de inglés. Cada signo tiene su frase en inglés (`phrase` en `signs.js`). La interfaz del profesor
sigue en español.

**Decidido:** la lista de §0.3 (HELLO, GOOD, BAD y FINISHED de la BSL, más dos gestos propios). Sustituye a la propuesta
de la ficha («silencio», «¿dudas?», «correcto», «repetimos», «descanso»), pensada para la LSE.
No inventamos signos ni simplificamos los de la BSL sin decirlo en la memoria.

### 3.3 Dónde ve el profesor el aviso (canal de salida para él)

| Opción | Ventajas | Inconvenientes |
|---|---|---|
| **Portátil en la mesa del profesor**, con destello de color en el borde o a pantalla completa | Una sola página y un solo dispositivo | Tiene que estar dentro de su campo de visión periférica |
| **Móvil Android en el bolsillo** con `navigator.vibrate` | No hay que mirar nada | La app tendría que correr en el móvil, o enviarle un evento al móvil (no son datos de cámara ni de micro, pero añade red) |
| **Bombilla inteligente** | El canal ideal según el enunciado | Hardware y API externa: fuera de alcance |

**Decidido:** vibración en el **Samsung S24** del profesor como canal principal y destello en el portátil como
apoyo. El Mac se conecta al **hotspot del S24** (vale sin datos móviles) y el móvil abre `movil.html`, servida
por `server.mjs` desde el Mac. Condiciones: la pantalla del móvil tiene que estar encendida con la página
delante (Chrome detiene las páginas en segundo plano y, al ser `http` en una IP local, no se puede pedir
*Wake Lock*: hay que subir a mano el tiempo de bloqueo); hay que tocar la página una vez para activar
`vibrate`; macOS pedirá permiso en el cortafuegos la primera vez. Mencionar la bombilla como trabajo futuro.

### 3.4 Colocación física (fijarla ya, porque condiciona los umbrales)

El portátil va en la mesa del profesor, con la webcam **mirando al profesor** y la pantalla en su campo de
visión periférica. Solo cuentan las manos dentro de una zona de interés central y con un tamaño mínimo (el
profesor está a 0,5–1,5 m). Así no hace falta distinguir al profesor de los alumnos por el tamaño de la mano.

### 3.5 Etiquetas de CLAP

CLAP funciona mejor con etiquetas en inglés y descriptivas. Primer juego:
`["a person speaking", "several people talking", "silence", "a chair moving", "applause", "a door knock"]`.
Avisamos solo de «hablan» cuando supere el umbral en 2 ventanas seguidas (histéresis, como en la P2), y de
«ruido» si varias personas hablan a la vez durante más de N s. La puerta RMS se pone **baja**, solo para no
analizar silencio absoluto, y quien decide si es voz o ruido de fondo (proyector, aire) es CLAP. Los umbrales
salen de grabaciones reales.

---

## 4. Arquitectura (cuando se cree el repositorio)

```
practica3_hackathon/
  index.html, style.css
  index.js          solo pegamento con el navegador: cámara, micro, DOM, bucle de vídeo
  state.js          máquina de estados y fusión, pura (sin DOM ni imports del CDN) → con tests
  gestures.js       forma de la mano, hold, cooldown, gestos propios y signos de la BSL → con tests
  signs.js          lógica pura: vocabulario, normalización, k-NN (sin DOM) → con tests
  audio-worker.js   CLAP en un Web Worker: recibe ventanas a 48 kHz y devuelve {etiqueta, score}
  speech.js         TTS o audio pregrabado; emite eventos ttsStart / ttsEnd
  alerts.js         patrones de color + vibración (envía el aviso a server.mjs)
  server.mjs        Node sin dependencias: sirve la app en localhost y reenvía los avisos al móvil (SSE)
  movil.html        página del S24: recibe los avisos y vibra
  audio/            audios pregrabados (plan B de la voz)
  tests/            node --test (signs.js con manos sintéticas de la P2; state.js)
  README.md, FALLOS.md
```

**Fronteras entre roles:** `speech.js` (Interacción) emite `ttsStart` y `ttsEnd`, y `state.js` los consume para
ignorar el micro. Nadie toca el código de otro rol para conectarlo: se conecta por eventos.

**Máquina de estados de un signo** (objetivo: menos de 2 s del signo a la voz):
`REPOSO → SIGNO MANTENIDO (~0,5 s, confianza ≥ umbral) → CUENTA ATRÁS (~0,8 s, ámbar; se cancela bajando la
mano) → HABLANDO (verde; micro ignorado) → REPOSO`. Son unos 1,3 s más lo que tarde en arrancar la voz.
Se quita la activación de la P2 (palma quieta 1 s): sumaba demasiada latencia y se confunde con el gesto
natural de «esperad». La defensa contra Midas pasa a ser el *hold* + la cuenta atrás + la zona de interés.
Si la confianza es baja: rojo corto + «repite» en pantalla, nunca en voz. **Watchdog:** si `onend` de
`speechSynthesis` no llega (es un fallo conocido), se sale de HABLANDO por tiempo.

**Fusión de las dos señales (mínima, para el checkpoint del día 9):** si CLAP detecta que un alumno está
hablando, la voz **espera** a que termine (el estado lo muestra en azul) y luego habla. Después del día 10
se refina: cuánto espera, si el profesor puede forzarla, etc.

---

## 5. Calendario

Hoy es el jueves 3 de diciembre.

| Fecha | Objetivo | Percepción (Iván) | Interacción (Dante) | Pruebas (Keneth) |
|---|---|---|---|---|
| **Jue 3 · en clase** | Esqueleto: cámara → 1–2 signos → voz. Demo de 1 min. | Copiar la base de la P2, quitar el reproductor y dejar 2 signos por reglas | `speechSynthesis` con voz local + franja de estado mínima | Preparar el «¿y si se equivoca?» y la prueba cruzada; anotar los fallos que vean |
| Jue 3 · noche | **Reflexión individual** (150–250 palabras, 5 cuestiones) | Cada uno la suya | Cada uno la suya | Cada uno la suya |
| Vie 4 (antes de programar) | Cerrar el vocabulario y la colocación | Fijar la colocación (§3.4) | — | **Consultar los 5 signos en LSE** y proponer sustitutos (§3.2) |
| Vie 4 – Dom 6 | Señal 1 completa y señal 2 de punta a punta | k-NN; CLAP en un worker (AudioWorklet, una inferencia a la vez); **medir MediaPipe + CLAP juntos** | `state.js` (cuenta atrás, cancelación, watchdog); patrones de color y vibración; historial | Grabador de muestras (signos y audio) y sesiones de grabación con los tres; tests de `signs.js` y `state.js` |
| Lun 7 – Mar 8 | **Fusión mínima** + fallo previsto | Umbrales de CLAP; ignorar el micro con `ttsStart`/`ttsEnd` | Voz que espera si habla un alumno (azul); audios pregrabados de plan B | Matriz de confusión con validación dejando fuera a una persona; casos de fallo (§6); avisar de los fallos de la prueba cruzada a quien le toque |
| **Mié 9** | **Checkpoint (0,25):** vídeo de 1 min en Aula Global | Montar y subir el vídeo | Guion: empieza diciendo **qué necesidad atendemos**, luego las 2 señales **y su fusión** (la voz espera a que termine el alumno) | Revisar que se vean las dos señales y la fusión |
| Jue 10 (clase) | Cuándo **no** actuar | Ajustar la regla de esperar según lo visto en clase; zona de interés | Que el estado (color) diga por qué no actúa | Casos: varias personas en cámara, alumno hablando |
| Vie 11 (clase) | Autonomía, confirmación y **deshacer** | Reconocer el signo «corrección» | Fijar el nivel de autonomía (cuenta atrás + cancelar; «corrección» dice «Sorry, let me correct that.») | Probar el deshacer |
| Sáb 12 – Dom 13 | Pulir y ensayar | Precargar modelos (caché) y *fallback* CPU/WASM | Ensayo de la demo de la feria (2–3 min) | Página de fallos resueltos + comprobación de que llega al profesor |
| **Lun 14** | **Feria (1 punto)** | Cada uno responde de su rol | Cada uno prueba 2 prototipos y entrega fallo + sugerencia | Apuntar **todos** los fallos que nos digan |
| Lun 14 · tarde | Corregir los fallos de la feria | Los suyos | Los suyos | Priorizarlos y repartirlos |
| **Mar 15** | **Entrega (0,75):** repositorio, vídeo de 1 min, `FALLOS.md` | README y limpieza | Vídeo final | `FALLOS.md` (fallos señalados → cómo se resolvieron + comprobación) |

---

## 6. Fallos previstos y casos de prueba (Pruebas)

| # | Caso | Tipo | Qué hace el sistema |
|---|---|---|---|
| 1 | El profesor gesticula al explicar y parece un signo | Falso positivo | *Hold* de 0,5 s + cuenta atrás en ámbar; se cancela bajando la mano |
| 2 | Confianza baja o dos signos empatados en el k-NN | Duda | No habla; pide «repite» solo en pantalla |
| 3 | El TTS se oye por el micro y CLAP dice «habla un alumno» | Falso positivo | Micro ignorado mientras habla el TTS + 500 ms |
| 4 | Hay alumnos en el fondo de la imagen con las manos levantadas | Otra persona | Solo cuentan las manos dentro de la zona de interés y con un tamaño mínimo (§3.4) |
| 9 | `speechSynthesis` no dispara `onend` | Fallo técnico | El watchdog devuelve el sistema a REPOSO y reactiva el micro |
| 5 | Ruido de sillas o aplausos tomados por voz | Falso positivo | Histéresis de 2 ventanas + etiquetas específicas de «ruido» |
| 6 | Un alumno habla bajito y no se detecta | Falso negativo | Umbral ajustable en el panel técnico; se documenta el límite |
| 7 | No hay voz local en inglés | Fallo técnico | Se usan los audios pregrabados y se avisa al cargar |
| 8 | Poca luz o mano fuera del encuadre | Falso negativo | El estado dice «no veo tu mano» |
| 10 | El móvil se desconecta o se le apaga la pantalla | Fallo técnico | El portátil indica «móvil desconectado» (el servidor sabe si hay un `EventSource` abierto) y los avisos siguen por el destello |
| 11 | El móvil del profesor es un iPhone | Canal no disponible | iOS no permite vibrar desde la web (ningún navegador). `movil.html` lo detecta y lo dice; el aviso llega solo por color y texto en el móvil y destello en el portátil. Para vibrar, Android. Trabajo futuro: una app nativa o un reloj |

**Comprobación de que la respuesta llega a la persona** (para la entrega): (a) a qué distancia y en qué ángulo el
profesor percibe el destello desde la pizarra; (b) que el historial muestra exactamente lo que se dijo; (c) que
la latencia desde el signo hasta la voz es menor de 2 s. Medidlo y ponedlo en `FALLOS.md`.

---

## 7. Riesgos

- **Primera carga de CLAP (≈160 MB):** abrir la página antes de la feria para que quede en caché, y tener el
  esqueleto sin CLAP como plan B.
- **Signos de la BSL con movimiento:** si el k-NN estático no basta, cambiar el vocabulario antes de complicar el modelo.
- **Rendimiento:** MediaPipe y CLAP a la vez en un portátil normal. CLAP va en un worker y solo se ejecuta
  cuando la energía del audio supera un umbral (puerta RMS).
- **Discrepancia de fechas:** el enunciado dice que la reflexión se entrega hasta las **21:00** en un sitio y
  hasta las 23:59 en otro. Entregadla antes de las 21:00.
