// index.js — Pegamento con el navegador: cámara, bucle de vídeo y DOM.
//
// ESQUELETO (PLAN_DE_TRABAJO.md, §0): cámara → signo provisional (signs.js) → voz (speech.js)
// + aviso al profesor (alerts.js → server.mjs → movil.html). Todavía NO hay: cuenta atrás ni
// cancelación (state.js), segunda señal (CLAP), zona de interés ni k-NN.
// La lógica va en módulos puros con tests (signs.js, y state.js cuando exista); aquí solo se conecta.

// Versión fijada (nunca @latest): el .mjs y los .wasm deben ser de la misma versión
import {
  FilesetResolver,
  HandLandmarker,
  DrawingUtils,
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.2/vision_bundle.mjs";
import { SIGNS, createSignRecognizer } from "./signs.js";
import { speech, initSpeech, speak } from "./speech.js";
import { alertTeacher } from "./alerts.js";

const MEDIAPIPE_VERSION = "1.2.2"; // la misma que en el import de arriba
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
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
const signCards = new Map(); // name → <li> de la ficha del signo

let handLandmarker;
let delegate;
let drawingUtils;
let lastVideoTime = -1;
let voice = null;
let speaking = false;
const recognizer = createSignRecognizer();

// Banda de estado. kind: idle | holding | speaking | warn (los colores del plan, §1).
// Se llama en cada fotograma: solo toca el DOM si algo cambia.
function setState(kind, label, phrase = "") {
  if (stateEl.dataset.state !== kind) stateEl.dataset.state = kind;
  if (stateLabelEl.textContent !== label) stateLabelEl.textContent = label;
  if (statePhraseEl.textContent !== phrase) statePhraseEl.textContent = phrase;
}

function renderSigns() {
  for (const { name, phrase, gesture } of SIGNS) {
    const li = document.createElement("li");
    const p = document.createElement("p");
    p.className = "sign-phrase";
    p.lang = "en";
    p.textContent = phrase;
    const g = document.createElement("p");
    g.className = "sign-gesture";
    g.textContent = gesture ?? name;
    li.append(p, g);
    signsEl.append(li);
    signCards.set(name, li);
  }
}

// Con GPU si se puede; si no, CPU. Para comparar: ?delegate=cpu
async function createHandLandmarker() {
  const vision = await FilesetResolver.forVisionTasks(WASM_URL);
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

function predictWebcam() {
  // detectForVideo necesita marcas de tiempo crecientes: solo procesamos fotogramas nuevos
  if (video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const result = handLandmarker.detectForVideo(video, performance.now());
    drawHands(result);
    recognize(result);
  }
  requestAnimationFrame(predictWebcam);
}

function findHand(result, name) {
  const i = result.handedness.findIndex((categories) => categories[0].categoryName === name);
  return i < 0 ? null : { landmarks: result.landmarks[i], world: result.worldLandmarks[i] };
}

function recognize(result) {
  const aspect = video.videoWidth / video.videoHeight || 4 / 3;
  const { signs, progress } = recognizer.update({
    right: findHand(result, "Right"),
    left: findHand(result, "Left"),
    t: performance.now(),
    aspect,
  });
  drawProgress(progress);
  const holding = progress[0]?.name ?? null;
  for (const [name, li] of signCards) li.classList.toggle("active", name === holding);
  if (!speaking && voice) {
    if (holding) setState("holding", "Mantén el signo…", SIGNS.find((s) => s.name === holding).phrase);
    else setState("idle", "Esperando un signo");
  }
  for (const sign of signs) say(sign);
}

// shortcut: dice el signo en cuanto se reconoce, sin cuenta atrás ni cancelación; eso es state.js (Dante)
async function say({ phrase }) {
  const spoken = speak(phrase);
  if (!spoken) setState("warn", "No hay voz local en inglés: no se ha dicho en voz alta", phrase);
  addHistory(phrase, spoken);
  const phones = await alertTeacher("hablando", phrase);
  showPhones(phones);
}

function addHistory(phrase, spoken) {
  historyEl.querySelector(".empty")?.remove();
  const tr = document.createElement("tr");
  const time = document.createElement("td");
  time.textContent = new Date().toLocaleTimeString("es-ES");
  const said = document.createElement("td");
  said.lang = "en";
  said.textContent = phrase;
  if (!spoken) {
    said.className = "muted";
    said.title = "No se dijo en voz alta: no había voz local en inglés";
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

speech.addEventListener("ttsStart", (e) => {
  speaking = true;
  setState("speaking", "Diciendo en voz alta", e.detail.text);
});
speech.addEventListener("ttsEnd", () => {
  speaking = false;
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

  const [, v] = await Promise.all([createHandLandmarker(), initSpeech()]);
  voice = v;
  document.querySelector("#env").textContent = [
    `MediaPipe Tasks Vision ${MEDIAPIPE_VERSION}, delegado ${delegate}`,
    `Voz: ${voice ? `${voice.name} (${voice.lang}, local)` : "ninguna local en inglés"}`,
    `Contexto seguro (cámara): ${window.isSecureContext ? "sí" : "no"}`,
  ].join("\n");
  if (voice) setState("idle", "Listo. Activa la cámara para empezar.");
  else setState("warn", "No hay voz local en inglés: los signos no se dirán en voz alta");

  btnCamera.disabled = false;
  btnCamera.addEventListener("click", async () => {
    btnCamera.disabled = true;
    try {
      await startCamera();
      document.querySelector("#cameraEmpty").hidden = true;
      if (voice) setState("idle", "Esperando un signo");
      requestAnimationFrame(predictWebcam);
    } catch (error) {
      console.error(error);
      setState("warn", `No se pudo activar la cámara: ${error.message}`);
      btnCamera.disabled = false;
    }
  });
}

try {
  await app();
} catch (error) {
  console.error(error);
  setState("warn", `No se pudo arrancar: ${error.message}`);
}
