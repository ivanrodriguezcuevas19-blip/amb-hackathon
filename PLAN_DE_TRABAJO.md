# Plan de trabajo · Hackathon de Inteligencia Ambiental · Equipo 9

**Proyecto:** «Signos de aula a voz», un asistente en el navegador para un **profesor sordo** en el aula.
El profesor hace un signo de un vocabulario acotado de clase; el sistema lo reconoce, se lo enseña con su
confianza y, si el profesor no lo cancela, lo dice en voz alta al alumnado. Además escucha el aula y le avisa
**por luz o vibración** cuando un alumno habla o hay ruido.

> Es un prototipo de hackathon: el objetivo **no** es traducir la LSE completa, sino un vocabulario de
> 5 signos que funcione en directo, con dos señales, estado perceptible y un fallo previsto bien resuelto.

| Rol | Persona | Responde de | Pregunta que le puede caer |
|---|---|---|---|
| Percepción (+ integración y repositorio) | Iván Rodríguez | MediaPipe, clasificador de signos, CLAP y umbrales | ¿Qué entra al modelo y qué sale? |
| Interacción | Dante Pérez | `state.js`, voz, avisos por color/vibración, cuenta atrás, cancelación y deshacer | ¿Cómo sabe la persona qué ha entendido el sistema? |
| Pruebas | Keneth Ruiz | Vocabulario LSE, grabación de datos, matriz de confusión, tests, prueba cruzada, `FALLOS.md` | ¿Cuándo se equivoca y qué pasa entonces? |

---

## 1. Qué pide el enunciado y cómo lo cumplimos

| Requisito | Cómo lo cumplimos |
|---|---|
| Dos señales de laboratorios distintos | **Señal 1:** manos con MediaPipe Hand Landmarker (lab. de manos, tutorial 4). **Señal 2:** sonido del aula con CLAP en transformers.js (lab. de sonido, tutorial 5). |
| Todo en el dispositivo | Los modelos se descargan del CDN, pero el vídeo y el audio se procesan en el navegador y no se envían a ningún sitio. Voz con una voz **local** del sistema (`localService === true`). |
| Estado perceptible | **Canal principal: color, que se percibe de reojo sin leer.** Ámbar pulsante = cuenta atrás (aún se puede cancelar); verde breve = lo estoy diciendo; azul = habla un alumno; rojo corto = no te he entendido. Vibración con patrones distintos en el móvil del profesor (Samsung S24). **Apoyo secundario:** franja de texto (signo y %, «Diré "Silencio" en 0,8 s») e historial de lo dicho, con hora, para comprobar qué salió por el altavoz. |
| Un fallo previsto | **Falso positivo de signo** (el profesor gesticula al explicar: problema de Midas) → *hold* de 0,5 s + cuenta atrás + cancelación. **Falso positivo de audio** (CLAP oye la propia voz del TTS y avisa de que «habla un alumno») → el micro se ignora mientras habla el TTS y 500 ms después. |
| Canal adecuado | Persona sorda: **luz o vibración**. El enunciado pide que lo perciba «sin tener que mirar ni tocar una pantalla», así que el **canal principal es la vibración del móvil Android del profesor (S24)**, que recibe los avisos del portátil por la red local del hotspot del propio móvil (§3.3). Como apoyo, destello de color a pantalla completa en el portátil (≤ 3 destellos por segundo). La voz es para el alumnado, no para él. |
| Sin simular la discapacidad | No se prueba «haciendo de sordo». Lo que haga falta saber del perfil sale de la ficha de perfil. Para los signos se consulta un diccionario de LSE. |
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
| Voz (salida) | Web Speech API `speechSynthesis`, voz `es-ES` con `localService === true` (p. ej. Mónica en macOS), elegida tras el evento `voiceschanged` | — | Coste cero y latencia mínima. **Plan B: 5–6 audios pregrabados** en el repositorio (uno por signo + «Perdón, me corrijo»): <500 KB, offline y siempre igual. Descartado `mms-tts-spa`: pesa ≈200 MB más, encima de CLAP. |
| Aviso al profesor | `navigator.vibrate` en el S24 + destello en el portátil. `server.mjs`: Node sin dependencias en el Mac; la app le manda el aviso con `fetch` a `localhost` y el móvil lo recibe por Server-Sent Events (`EventSource`) en `http://IP-del-Mac:8000/movil.html` | Node ≥ 18 | El canal que percibe una persona sorda sin mirar. Va por el hotspot del S24: no necesita internet ni el WiFi de la universidad (que suele aislar a los dispositivos entre sí), y el aviso no sale de nuestros dispositivos. `vibrate` no funciona en iOS. |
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

Propuesta de la ficha: «silencio», «¿dudas?», «correcto», «repetimos», «descanso». **Primera tarea, antes de
programar el k-NN:** consultar cómo son en LSE (Diccionario normativo de la LSE de la CNSE, o Spread The Sign).
Es probable que algunos lleven movimiento, dos manos o contacto con la cara, y eso no lo ve un k-NN estático
de una mano: o se sustituyen por otras palabras útiles en clase cuyo signo sea estático y de una mano, o se
añade la trayectoria. Hay que decidirlo antes del viernes.
No inventamos signos ni simplificamos los de la LSE sin decirlo en la memoria.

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
  signs.js          lógica pura: normalización, k-NN, hold (sin DOM) → con tests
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
| Vie 11 (clase) | Autonomía, confirmación y **deshacer** | Reconocer el signo «corrección» | Fijar el nivel de autonomía (cuenta atrás + cancelar; «corrección» dice «Perdón, me corrijo») | Probar el deshacer |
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
| 7 | No hay voz local `es-ES` | Fallo técnico | Se usan los audios pregrabados y se avisa al cargar |
| 8 | Poca luz o mano fuera del encuadre | Falso negativo | El estado dice «no veo tu mano» |
| 10 | El móvil se desconecta o se le apaga la pantalla | Fallo técnico | El portátil indica «móvil desconectado» (el servidor sabe si hay un `EventSource` abierto) y los avisos siguen por el destello |

**Comprobación de que la respuesta llega a la persona** (para la entrega): (a) a qué distancia y en qué ángulo el
profesor percibe el destello desde la pizarra; (b) que el historial muestra exactamente lo que se dijo; (c) que
la latencia desde el signo hasta la voz es menor de 2 s. Medidlo y ponedlo en `FALLOS.md`.

---

## 7. Riesgos

- **Primera carga de CLAP (≈160 MB):** abrir la página antes de la feria para que quede en caché, y tener el
  esqueleto sin CLAP como plan B.
- **Signos de la LSE con movimiento:** si el k-NN estático no basta, cambiar el vocabulario antes de complicar el modelo.
- **Rendimiento:** MediaPipe y CLAP a la vez en un portátil normal. CLAP va en un worker y solo se ejecuta
  cuando la energía del audio supera un umbral (puerta RMS).
- **Discrepancia de fechas:** el enunciado dice que la reflexión se entrega hasta las **21:00** en un sitio y
  hasta las 23:59 en otro. Entregadla antes de las 21:00.
