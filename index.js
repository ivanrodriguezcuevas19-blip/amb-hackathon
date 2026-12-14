// index.js — Pegamento con el navegador: cámara, bucle de vídeo y DOM.
//
// Cámara → signo (signs.js) → máquina de estados (state.js: cuenta atrás, cancelación, espera si habla un
// alumno) → voz (speech.js) + aviso al profesor (alerts.js → server.mjs → movil.html).
// Segunda señal provisional: volumen del micro (volumen.js) → «habla un alumno»; CLAP la sustituirá.
// Todavía NO hay (PLAN_DE_TRABAJO.md, §0): CLAP, zona de interés ni k-NN.
// La lógica va en módulos puros con tests (signs.js, state.js); aquí solo se conecta: los eventos del navegador
// entran en `machine.update()` y las acciones que devuelve se ejecutan en `act()`.

import { SIGNS, createSignRecognizer } from "./signs.js";
import { assignHands, VERSIONS } from "./gestures.js";
import { speech, initSpeech, speak, stop as stopSpeech } from "./speech.js";
import { alertTeacher } from "./alerts.js";
import { createStateMachine, DEFAULTS } from "./state.js";
import { createVolumeGate, rms, pickThreshold, calibrateThreshold, toScale, fromScale } from "./volumen.js";

// Versión fijada (nunca @latest): el .mjs y los .wasm deben ser de la misma versión
const MEDIAPIPE_VERSION = "1.2.2";
const MEDIAPIPE_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}`;
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const stateEl = document.querySelector("#state");
const stateLabelEl = document.querySelector("#stateLabel");
const statePhraseEl = document.querySelector("#statePhrase");
const btnCamera = document.querySelector("#btnCamera");
const video = document.querySelector("#webcam");
const canvas = document.querySelector("#overlay");
const ctx = canvas.getContext("2d");
const historyEl = document.querySelector("#history");
const phoneEl = document.querySelector("#phone");
const phoneLampEl = document.querySelector("#phoneLamp");
const signsEl = document.querySelector("#signs");
const btnCancel = document.querySelector("#btnCancel");
const projectorEl = document.querySelector("#projector");
const subtitleEl = document.querySelector("#subtitle");
const btnDefenses = document.querySelector("#btnDefenses");
const SUBTITLE_MS = 8000; // lo que dura el subtítulo de la clase desde que se empieza a decir
const signCards = new Map(); // name → <li> de la ficha del signo

let HandLandmarker; // de MediaPipe: se carga aparte (createHandLandmarker) para que las teclas 1–9 funcionen sin red
let DrawingUtils;
let handLandmarker;
let delegate;
let drawingUtils;
let lastVideoTime = -1;
let voice; // undefined mientras carga; null si no hay
let progress = []; // signos que se están manteniendo, antes de reconocerse: [{ hand, progress, name }]
let notice = ["idle", "Cargando el modelo de manos"]; // lo que se enseña en reposo hasta que la cámara funcione
let simulated = false; // el último signo vino del teclado y aún no se ha visto ninguna mano
let subtitleTimer;
let lastSpoken = true; // si el último "speak" sonó de verdad (para el historial)
const recognizer = createSignRecognizer();
const machine = createStateMachine();

// Micro (segunda señal). Umbral: ?umbral= en la URL > el guardado en este navegador > el de por defecto.
const THRESHOLD_KEY = "umbral";
const CALIBRATION_MS = 3000;
const gate = createVolumeGate({ threshold: pickThreshold(new URLSearchParams(location.search).get("umbral"), storedThreshold()) });
const micLevelEl = document.querySelector("#micLevel");
const noiseBarEl = document.querySelector("#noiseBar");
const thresholdEl = document.querySelector("#threshold");
const thresholdValueEl = document.querySelector("#thresholdValue");
const btnCalibrate = document.querySelector("#btnCalibrate");
let calibration = null; // { until, levels } mientras se mide el ruido de fondo
let analyser = null;
let micBuffer = null;
let keyA = false; // respaldo: la tecla A sigue simulando que habla un alumno
let lastLevelShown = 0;

// Banda de estado. kind: idle | holding | countdown | waiting | speaking | student | notUnderstood | warn
// (los colores del plan, §1). Se llama en cada fotograma: solo toca el DOM si algo cambia.
function setState(kind, label, phrase = "") {
  if (stateEl.dataset.state !== kind) stateEl.dataset.state = projectorEl.dataset.state = kind;
  if (stateLabelEl.textContent !== label) stateLabelEl.textContent = label;
  if (statePhraseEl.textContent !== phrase) statePhraseEl.textContent = phrase;
}

const phraseOf = (name) => SIGNS.find((s) => s.name === name)?.phrase ?? "";

// Pinta lo que dice state.js (view) en la banda de estado
function render() {
  const v = machine.view(performance.now());
  const holding = progress[0]?.name;
  for (const [name, li] of signCards) {
    const hold = progress.find((p) => p.name === name);
    li.classList.toggle("active", Boolean(hold));
    li.classList.toggle("recognized", phraseOf(name) === v.phrase);
    li.style.setProperty("--hold", hold?.progress ?? 0);
  }
  // Barra de la cuenta atrás: se vacía en countdownMs (CSS, sin texto que cambie en cada fotograma)
  stateEl.style.setProperty("--left", v.state === "countdown" ? v.remainingMs / DEFAULTS.countdownMs : 0);
  btnCancel.hidden = !["countdown", "waiting", "speaking"].includes(v.state);

  if (v.state === "countdown") setState("countdown", "Voy a decirlo · baja las manos para cancelar", v.phrase);
  else if (v.state === "waiting") setState("waiting", "Habla un alumno: lo diré cuando termine", v.phrase);
  else if (v.state === "speaking") setState("speaking", "Diciendo en voz alta", v.phrase);
  else if (v.state === "notUnderstood") setState("notUnderstood", "No te he entendido: repite el signo");
  else if (voice === null && notice?.[0] !== "warn") setState("warn", "No hay voz local en inglés: los signos no se dirán en voz alta");
  else if (holding) setState("holding", "Sigue con el signo…", phraseOf(holding));
  else if (v.studentSpeaking) setState("student", "Habla un alumno");
  else if (notice) setState(...notice);
  else setState("idle", "Esperando un signo");
}

// Un evento entra en la máquina y se ejecutan las acciones que devuelve
function run(event) {
  for (const action of machine.update({ t: performance.now(), ...event })) act(action);
}

function act(action) {
  switch (action.type) {
    case "speak":
      lastSpoken = speak(action.phrase);
      showSubtitle(action.phrase);
      // Si no puede sonar no llegará ttsEnd: se cierra ya (en una microtarea, fuera de este bucle de acciones)
      if (!lastSpoken) queueMicrotask(() => run({ type: "ttsEnd" }));
      break;
    case "stopSpeech":
      stopSpeech();
      showSubtitle("");
      break;
    case "alert":
      alertTeacher(action.kind, action.text).then(showPhones);
      break;
    case "history":
      addHistory(action.phrase, action.result, action.result === "dicho" && lastSpoken);
      break;
    case "watchdog":
      console.warn("state.js: la voz no avisó del final; vuelvo a reposo", action.phrase);
      break;
  }
}

// Subtítulo del modo proyector: solo lo que ya se está diciendo, nunca lo que aún se puede cancelar
function showSubtitle(text) {
  clearTimeout(subtitleTimer);
  subtitleEl.textContent = text;
  if (text) subtitleTimer = setTimeout(showSubtitle, SUBTITLE_MS, "");
}

// Un signo reconocido por la cámara o simulado con el teclado: a partir de aquí siguen el mismo camino
function recognized({ name, phrase }, detail) {
  signCards.get(name).querySelector(".sign-latency").textContent = detail;
  run({ type: "sign", name, phrase });
}

function renderSigns() {
  for (const [i, { name, phrase, gesture, source, image }] of SIGNS.entries()) {
    const li = document.createElement("li");
    if (image) {
      const img = document.createElement("img");
      img.alt = ""; // el gesto ya está descrito al lado
      img.onerror = () => img.remove(); // sin ilustración, la ficha funciona igual
      img.src = image;
      li.append(img);
    }
    const meta = document.createElement("p");
    meta.className = "sign-meta";
    const key = document.createElement("kbd");
    key.textContent = i + 1;
    meta.append(key, ` ${source}`);
    const p = document.createElement("p");
    p.className = "sign-phrase";
    p.lang = "en";
    p.textContent = phrase;
    const g = document.createElement("p");
    g.className = "sign-gesture";
    g.textContent = gesture ?? name;
    const latency = document.createElement("p");
    latency.className = "sign-latency";
    li.append(meta, p, g, latency);
    signsEl.append(li);
    signCards.set(name, li);
  }
}

// Con GPU si se puede; si no, CPU. Para comparar: ?delegate=cpu
async function createHandLandmarker() {
  const mediapipe = await import(`${MEDIAPIPE_URL}/vision_bundle.mjs`);
  ({ HandLandmarker, DrawingUtils } = mediapipe);
  const vision = await mediapipe.FilesetResolver.forVisionTasks(`${MEDIAPIPE_URL}/wasm`);
  const options = { baseOptions: { modelAssetPath: MODEL_URL }, runningMode: "VIDEO", numHands: 2 };
  const requested = new URLSearchParams(location.search).get("delegate")?.toUpperCase();
  for (const candidate of requested === "CPU" ? ["CPU"] : ["GPU", "CPU"]) {
    try {
      options.baseOptions.delegate = candidate;
      handLandmarker = await HandLandmarker.createFromOptions(vision, options);
      delegate = candidate;
      return;
    } catch (error) {
      console.warn(`No se pudo crear la tarea con ${candidate}:`, error);
    }
  }
  throw new Error("No se pudo crear HandLandmarker");
}

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("La cámara no está disponible: abre la app con node server.mjs en http://localhost:8000");
  }
  video.srcObject = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
    audio: false,
  });
  await video.play();
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  drawingUtils = new DrawingUtils(ctx);
}

// Corre desde que se abre la página: los signos simulados necesitan los tiempos de state.js aunque no haya cámara
function frame() {
  requestAnimationFrame(frame);
  listen();
  run({ type: "tick" }); // que venzan la cuenta atrás, la espera y el watchdog aunque no haya fotograma nuevo
  render();
  // Al final: si MediaPipe falla, el micro, los tiempos y las teclas siguen funcionando.
  // detectForVideo necesita marcas de tiempo crecientes: solo procesamos fotogramas nuevos
  if (drawingUtils && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const result = handLandmarker.detectForVideo(video, performance.now());
    drawHands(result);
    recognize(result);
  }
}

// Volumen del micro → evento "student" de state.js
function listen() {
  const t = performance.now();
  const view = machine.view(t);
  let loud = false;
  if (analyser) {
    analyser.getFloatTimeDomainData(micBuffer);
    const level = rms(micBuffer);
    // Mientras suena nuestra voz (y micGuardMs después) se descarta lo oído: si no, la cola de la frase
    // encendería la puerta y avisaría de un alumno al acabar cada frase (fallo 3)
    // Al calibrar tampoco cuenta: el umbral antiguo puede estar por debajo del ruido de fondo
    if (view.micIgnored || calibration) gate.reset();
    else loud = gate.update(level, t);
    calibrate(level, t, view.micIgnored);
    noiseBarEl.style.setProperty("--level", toScale(level));
    noiseBarEl.classList.toggle("on", loud);
    if (t - lastLevelShown > 250) {
      lastLevelShown = t;
      const status = calibration ? "midiendo el ruido de fondo, silencio" : view.micIgnored ? "ignorado: habla la voz" : loud ? "habla un alumno" : "silencio";
      micLevelEl.textContent = `Micro ${formatLevel(level)} · ${status}`;
    }
  }
  const speaking = loud || keyA;
  // Se reenvía mientras no cuadre con state.js, que descarta el micro mientras habla la voz
  if (speaking !== view.studentSpeaking) run({ type: "student", speaking });
}

const formatLevel = (v) => v.toLocaleString("es-ES", { minimumFractionDigits: 3, maximumFractionDigits: 3 });

// localStorage puede fallar (modo privado, datos del sitio bloqueados): entonces el umbral no se recuerda
function storedThreshold() {
  try {
    return localStorage.getItem(THRESHOLD_KEY);
  } catch {
    return null;
  }
}

function showThreshold() {
  thresholdEl.value = toScale(gate.threshold);
  thresholdValueEl.textContent = formatLevel(gate.threshold);
  thresholdEl.setAttribute("aria-valuetext", thresholdValueEl.textContent);
  noiseBarEl.style.setProperty("--threshold", toScale(gate.threshold));
}

function setThreshold(v) {
  gate.setThreshold(v);
  showThreshold();
  try {
    localStorage.setItem(THRESHOLD_KEY, v);
  } catch (error) {
    console.warn("No se pudo guardar el umbral:", error.message);
  }
}

// Junta niveles durante CALIBRATION_MS seguidos; si suena nuestra voz, empieza de nuevo
function calibrate(level, t, micIgnored) {
  if (!calibration) return;
  if (micIgnored) calibration = { until: t + CALIBRATION_MS, levels: [] };
  else if (t < calibration.until) calibration.levels.push(level);
  else {
    setThreshold(calibrateThreshold(calibration.levels));
    calibration = null;
    btnCalibrate.disabled = false;
  }
}

async function startMic(audioCtx) {
  const stream = await navigator.mediaDevices.getUserMedia({
    // Sin AGC ni supresión de ruido: deforman el volumen y el umbral dejaría de valer (plan §2)
    audio: { autoGainControl: false, noiseSuppression: false, echoCancellation: false },
  });
  analyser = audioCtx.createAnalyser();
  analyser.fftSize = 2048; // ~43 ms de audio por lectura
  micBuffer = new Float32Array(analyser.fftSize);
  audioCtx.createMediaStreamSource(stream).connect(analyser);
  btnCalibrate.disabled = false;
}

function recognize(result) {
  const aspect = video.videoWidth / video.videoHeight || 4 / 3;
  const out = recognizer.update({
    ...assignHands(result),
    t: performance.now(),
    aspect,
  });
  progress = out.progress;
  drawProgress(progress);
  // Bajar las manos durante la cuenta atrás la cancela (fallo 1); state.js tolera parpadeos cortos
  const visible = result.landmarks.length > 0;
  if (visible) simulated = false;
  if (!simulated) run({ type: "hands", visible }); // en un signo simulado nadie ha levantado las manos: no es cancelar
  for (const sign of out.signs) recognized(sign, `Reconocido en ${Math.round(sign.latencyMs)} ms`);
}

// Historial: lo que oyó la clase y, tachado, lo que no llegó a decirse (cancelado, caducado o sin voz)
const NOT_SAID = {
  cancelado: "cancelado",
  caducado: "no dicho: el alumno no terminó",
  dicho: "no sonó: no había voz local en inglés",
};
function addHistory(phrase, result, spoken) {
  historyEl.querySelector(".empty")?.remove();
  const tr = document.createElement("tr");
  const time = document.createElement("td");
  time.textContent = new Date().toLocaleTimeString("es-ES");
  const said = document.createElement("td");
  const text = document.createElement(spoken ? "span" : "s");
  text.lang = "en";
  text.textContent = phrase;
  said.append(text);
  if (!spoken) {
    said.className = "muted";
    const why = document.createElement("span");
    why.className = "why";
    why.textContent = NOT_SAID[result];
    said.append(" ", why);
  }
  tr.append(time, said);
  historyEl.prepend(tr);
}

function showPhones(count) {
  phoneEl.textContent =
    count === null ? "Sin servidor: arranca con ./demo.sh" : count > 0 ? "Conectado" : "Desconectado";
  phoneLampEl.className = count > 0 ? "lamp on" : "lamp off";
}

function drawHands(result) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (const landmarks of result.landmarks) {
    drawingUtils.drawConnectors(landmarks, HandLandmarker.HAND_CONNECTIONS, { color: "#00e0ff", lineWidth: 3 });
    drawingUtils.drawLandmarks(landmarks, { color: "#ff6f00", lineWidth: 1, radius: 4 });
  }
}

// Anillo de progreso mientras se mantiene un signo (el hold de 0,5 s)
function drawProgress(items) {
  for (const { hand, progress } of items) {
    if (!hand) continue;
    const cx = hand.landmarks[9].x * canvas.width;
    const cy = hand.landmarks[9].y * canvas.height;
    const r = Math.max(30, hand.size2d * canvas.height * 0.9);
    ctx.lineWidth = 8;
    ctx.strokeStyle = "#ffb300";
    ctx.beginPath();
    ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + progress * 2 * Math.PI);
    ctx.stroke();
  }
}

speech.addEventListener("ttsStart", () => run({ type: "ttsStart" }));
speech.addEventListener("ttsEnd", () => run({ type: "ttsEnd" }));

// Cancelar a mano: botón de la banda de estado o Esc (la forma normal es bajar las manos)
btnCancel.addEventListener("click", () => run({ type: "cancel" }));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") run({ type: "cancel" });
});

showThreshold();
thresholdEl.addEventListener("input", () => setThreshold(fromScale(Number(thresholdEl.value))));
btnCalibrate.addEventListener("click", () => {
  btnCalibrate.disabled = true;
  calibration = { until: performance.now() + CALIBRATION_MS, levels: [] };
});

// Respaldo si el micro falla o el aula es muy ruidosa: mantener pulsada la tecla A simula que habla un alumno
// (listen() lo junta con el volumen del micro).
document.addEventListener("keydown", (e) => {
  if (e.key.toLowerCase() === "a" && !e.repeat) keyA = true;
});
document.addEventListener("keyup", (e) => {
  if (e.key.toLowerCase() === "a") keyA = false;
});
window.addEventListener("blur", () => (keyA = false)); // al cambiar de ventana no llega el keyup

// Respaldo para la feria: las teclas 1–9 simulan el signo n.º N. P: modo proyector.
document.addEventListener("keydown", (e) => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return; // Cmd+1, Cmd+P… son del navegador
  if (e.key.toLowerCase() === "p") setProjector(projectorEl.hidden);
  const sign = SIGNS[Number(e.key) - 1];
  if (!sign || voice === undefined) return; // la voz aún está cargando: no sonaría
  simulated = true;
  recognized(sign, `Simulado con la tecla ${e.key}`);
});

// Pantalla completa de toda la página, no solo del subtítulo: si no, se perdería el destello.
// En Chrome, Esc sale de pantalla completa en vez de cancelar: ahí se cancela bajando las manos.
function setProjector(on) {
  projectorEl.hidden = !on;
  for (const el of document.querySelectorAll(".top, .state, .desk")) el.inert = on;
  if (on) document.documentElement.requestFullscreen().catch((e) => console.warn("Pantalla completa:", e.message));
  else if (document.fullscreenElement) document.exitFullscreen();
}
document.querySelector("#btnProjector").addEventListener("click", () => setProjector(true));
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement) setProjector(false);
  else if (projectorEl.hidden) document.exitFullscreen(); // P dos veces seguidas: se cerró antes de terminar de entrar
});

// Para enseñar el problema de Midas en directo. La cuenta atrás de state.js sigue activa.
btnDefenses.addEventListener("click", () => {
  const on = btnDefenses.getAttribute("aria-checked") !== "true";
  btnDefenses.setAttribute("aria-checked", on);
  btnDefenses.textContent = `Defensas: ${on ? "on" : "off"}`;
  recognizer.setDefenses(on ? VERSIONS.final : VERSIONS.sinDefensas);
});

async function pollPhones() {
  try {
    showPhones((await (await fetch("/estado")).json()).moviles);
  } catch {
    showPhones(null);
  }
}

async function app() {
  document.querySelector("#btnPhone").addEventListener("click", async () => {
    showPhones(await alertTeacher("prueba", "Prueba"));
  });
  renderSigns();
  pollPhones();
  setInterval(pollPhones, 3000);

  requestAnimationFrame(frame);

  const [handsError] = await Promise.all([
    createHandLandmarker().then(() => null, (error) => error),
    initSpeech().then((v) => (voice = v)),
  ]);
  document.querySelector("#env").textContent = [
    `MediaPipe Tasks Vision ${MEDIAPIPE_VERSION}, ${handsError ? "no se pudo cargar" : `delegado ${delegate}`}`,
    `Voz: ${voice ? `${voice.name} (${voice.lang}, local)` : "ninguna local en inglés"}`,
    `Contexto seguro (cámara): ${window.isSecureContext ? "sí" : "no"}`,
  ].join("\n");
  if (handsError) {
    console.error(handsError);
    notice = ["warn", `Sin reconocimiento de manos (¿hay internet?): usa las teclas 1–${SIGNS.length}`];
    return;
  }
  notice = ["idle", "Listo. Activa la cámara para empezar."];
  btnCamera.disabled = false;
  btnCamera.addEventListener("click", async () => {
    btnCamera.disabled = true;
    const audioCtx = new AudioContext(); // antes de cualquier await: Chrome solo arranca el audio dentro del clic
    try {
      await startCamera();
      document.querySelector("#cameraEmpty").hidden = true;
      notice = null;
      startMic(audioCtx).catch((error) => {
        console.error(error);
        micLevelEl.textContent = `No se pudo activar el micro (${error.message}): usa la tecla A para simular a un alumno`;
      });
    } catch (error) {
      audioCtx.close();
      console.error(error);
      notice = ["warn", `No se pudo activar la cámara: ${error.message}`];
      btnCamera.disabled = false;
    }
  });
}

try {
  await app();
} catch (error) {
  console.error(error);
  notice = ["warn", `No se pudo arrancar: ${error.message}`];
}
