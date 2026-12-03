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
import { createSignRecognizer } from "./signs.js";
import { speech, initSpeech, speak } from "./speech.js";
import { alertTeacher } from "./alerts.js";

const MEDIAPIPE_VERSION = "1.2.2"; // la misma que en el import de arriba
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const stripEl = document.querySelector("#strip");
const btnCamera = document.querySelector("#btnCamera");
const video = document.querySelector("#webcam");
const canvas = document.querySelector("#overlay");
const ctx = canvas.getContext("2d");
const historyEl = document.querySelector("#history");
const phoneEl = document.querySelector("#phone");

let handLandmarker;
let delegate;
let drawingUtils;
let lastVideoTime = -1;
let voice = null;
let speaking = false;
const recognizer = createSignRecognizer();

function setStrip(text, kind = "") {
  if (stripEl.textContent !== text) stripEl.textContent = text;
  stripEl.className = kind;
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
  if (!speaking) {
    if (progress.length) setStrip(`Manteniendo «${progress[0].name}»…`);
    else if (voice) setStrip("Esperando un signo");
  }
  for (const sign of signs) say(sign);
}

// shortcut: dice el signo en cuanto se reconoce, sin cuenta atrás ni cancelación; eso es state.js (Dante)
async function say({ phrase }) {
  const spoken = speak(phrase);
  if (!spoken) setStrip(`No hay voz local en español: «${phrase}» no se ha dicho en voz alta`, "warn");
  addHistory(phrase, spoken);
  const phones = await alertTeacher("hablando", phrase);
  showPhones(phones);
}

function addHistory(phrase, spoken) {
  const li = document.createElement("li");
  const time = new Date().toLocaleTimeString("es-ES");
  li.textContent = `${time} · ${phrase}${spoken ? "" : " (sin voz)"}`;
  historyEl.prepend(li);
}

function showPhones(count) {
  phoneEl.textContent = count === null ? "sin servidor (node server.mjs)" : count > 0 ? "conectado" : "desconectado";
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
  setStrip(`Diciendo: «${e.detail.text}»`, "speaking");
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
  pollPhones();
  setInterval(pollPhones, 3000);

  const [, v] = await Promise.all([createHandLandmarker(), initSpeech()]);
  voice = v;
  document.querySelector("#env").textContent = [
    `MediaPipe Tasks Vision ${MEDIAPIPE_VERSION} · delegado: ${delegate}`,
    `Voz: ${voice ? `${voice.name} (${voice.lang}, local)` : "ninguna local en español"}`,
    `Contexto seguro (cámara): ${window.isSecureContext ? "sí" : "no"}`,
  ].join("\n");
  if (voice) setStrip("Listo: activa la cámara");
  else setStrip("No hay voz local en español: los signos no se dirán en voz alta", "warn");

  btnCamera.disabled = false;
  btnCamera.addEventListener("click", async () => {
    btnCamera.disabled = true;
    try {
      await startCamera();
      btnCamera.hidden = true;
      requestAnimationFrame(predictWebcam);
    } catch (error) {
      console.error(error);
      setStrip(`Error con la cámara: ${error.message}`, "warn");
      btnCamera.disabled = false;
    }
  });
}

try {
  await app();
} catch (error) {
  console.error(error);
  setStrip(`Error: ${error.message}`, "warn");
}
