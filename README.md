# Signos de aula a voz · Equipo 9

Hackathon de Inteligencia Ambiental. Un **profesor sordo de inglés** hace un signo delante del portátil; el
navegador lo reconoce con la cámara y lo dice **en voz alta y en inglés** a su alumnado. A él le avisa por un
canal que percibe sin mirar ni oír: **vibración en su móvil** y un destello de color en el portátil.

> **Estado:** la cadena funciona de punta a punta, con cuenta atrás y cancelación. El profesor es británico: cuatro
> signos son de la **BSL** (British Sign Language), simplificados, y dos son gestos propios (§0.3 del plan). Falta
> calibrar los umbrales con la cámara. La segunda señal (sonido del aula) es de momento el **volumen del micro**;
> falta CLAP para distinguir la voz del ruido.

## Plan de trabajo

Todo lo que hay que saber para seguir está en **[`PLAN_DE_TRABAJO.md`](PLAN_DE_TRABAJO.md)**:

- **§0, léelo primero:** estado del código, cómo arrancarlo, qué archivo es de quién y qué le falta,
  contratos entre módulos y reglas para trabajar (también para agentes de IA).
- §1–§3: requisitos del enunciado, tecnologías y decisiones de equipo (vocabulario, canal, colocación).
- §4–§7: arquitectura, calendario, fallos previstos y riesgos.

## Cómo probarlo

Hace falta Node ≥ 18 (sin `npm install`) y Chrome.

```sh
./demo.sh          # con el móvil: abre el cortafuegos de macOS para node solo mientras corre
node server.mjs    # sin móvil: solo el portátil
node --test tests/*.test.mjs   # tests
```

1. En el Mac, abre **http://localhost:8000** y pulsa «Activar cámara».
2. Para el móvil (Android): activa su punto de acceso, conecta el Mac a él y abre en Chrome del móvil la URL
   «Móvil (mismo hotspot)» que imprime el servidor. Toca «Activar avisos».
3. Haz un signo:

   | Signo | Gesto | Dice |
   |---|---|---|
   | HELLO (BSL) | Saluda de lado a lado con una mano abierta, en alto | «Good morning, everyone!» |
   | GOOD (BSL) | Pulgar arriba con una sola mano, 0,7 s | «Well done!» |
   | BAD (BSL) | Puño con el meñique arriba, 0,5 s | «Not quite, try again.» |
   | FINISHED (BSL) | Los dos pulgares arriba, 0,5 s | «Time's up, pens down.» |
   | Gesto propio | Manos cruzadas en X, 0,5 s | «Silence, please.» |
   | Gesto propio | T de tiempo muerto, 0,5 s | «Let's take a break.» |

   Antes de decirlo hay una cuenta atrás en ámbar: **bajar las manos** (o Esc) lo cancela, así que mantenlas arriba
   hasta el verde. Si alguien habla en el aula (o mantienes pulsada la tecla **A**), la frase espera en azul y se dice
   cuando calla.
4. Ajusta el ruido en el panel «Ruido del aula»: con la clase en silencio, pulsa **«Calibrar silencio (3 s)»**, o mueve
   el umbral a mano. La barra enseña el nivel del micro y se pone azul cuando cuenta como «habla un alumno». El umbral
   se recuerda en ese navegador; `?umbral=0.05` en la URL manda sobre el guardado.
5. Para la demo:
   - **P**: modo proyector, con la frase en grande para la clase (P o Esc para salir).
   - **Teclas 1–6**: simulan el signo de esa ficha, también sin cámara o sin internet. **Esc** cancela.
   - **«Defensas: on/off»**: sin defensas, cualquier gesto de paso dispara un signo (el problema de Midas).

Las ilustraciones de los signos son de british-sign.co.uk y **no están en el repositorio** (no tenemos permiso para
redistribuirlas): cópialas a mano en `signos/`. Sin ellas la app funciona igual.

Si el móvil se queda cargando o dice «sin vibración», mira el §0.2 del plan.

> **iPhone: no vibra con ningún navegador**, tampoco con Chrome. En iOS todos los navegadores usan el motor de
> Safari, que no permite vibrar desde una web. Un iPhone recibe los avisos solo como color y texto a pantalla
> completa. Para la vibración hace falta un móvil **Android**.

## Qué hay en el repositorio

| Archivo | Qué hace |
|---|---|
| `index.html`, `style.css`, `index.js` | La app del portátil: cámara, estado, fichas de signos y registro |
| `gestures.js`, `signs.js` | Reconocimiento de signos (lógica pura, con tests) |
| `volumen.js` | Segunda señal provisional: volumen del micro con histéresis y umbral calibrable → «habla un alumno» (con tests) |
| `state.js` | Máquina de estados: cuenta atrás, cancelación, espera si habla un alumno, watchdog (con tests) |
| `speech.js`, `audio/` | Voz local en inglés para el alumnado; audios pregrabados de plan B (`node audio/generar.mjs`) |
| `alerts.js`, `server.mjs`, `movil.html` | Avisos al profesor: destello en el portátil y vibración en el móvil |
| `demo.sh` | Arranca el servidor con el cortafuegos de macOS abierto solo durante la demo |
| `grabador.html`, `grabador.js`, `muestras.js` | Grabador de muestras para el k-NN (solo puntos de las manos) y matriz de confusión dejando fuera a una persona (`http://localhost:8000/grabador.html`; por terminal, `node tools/matriz.mjs muestras-*.json`) |
| `tests/` | `node --test tests/` |

Privacidad: el vídeo y el audio se procesan en el navegador y no salen del portátil. Los modelos se
descargan de un CDN la primera vez (y la tipografía, de Google Fonts; sin red se usa la del sistema).

Equipo: Iván Rodríguez (percepción e integración), Dante Pérez (interacción) y Keneth Ruiz (pruebas).
