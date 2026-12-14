// grabador.js — Pegamento con el navegador del grabador de muestras: cámara, tomas de 3 s y ficheros.
//
// Cada toma guarda unos 10 fotogramas por segundo de una persona haciendo un signo, como puntos de MediaPipe
// (nunca la imagen). Las muestras de los tres se juntan cargando los JSON de cada uno, y la matriz de confusión
// se calcula dejando fuera a una persona (muestras.js; también por terminal con tools/matriz.mjs).
import {
  FilesetResolver,
  HandLandmarker,
  DrawingUtils,
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.2/vision_bundle.mjs";
import { SIGNS } from "./signs.js";
import {
  NOTHING,
  features,
  createKnn,
  makeSample,
  parseSamples,
  serializeSamples,
  countSamples,
  leaveOnePersonOut,
  matrixToMarkdown,
} from "./muestras.js";

const MEDIAPIPE_VERSION = "1.2.2";
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const COUNTDOWN_MS = 3000; // tiempo para colocarse antes de grabar
const TAKE_MS = 3000; // duración de una toma
const SAMPLE_EVERY_MS = 100; // unas 10 muestras por segundo: más seguidas serían casi iguales
const STORAGE_KEY = "grabador-muestras-v1";

const stateEl = document.querySelector("#state");
const stateLabelEl = document.querySelector("#stateLabel");
const statePhraseEl = document.querySelector("#statePhrase");
const video = document.querySelector("#webcam");
const canvas = document.querySelector("#overlay");
const ctx = canvas.getContext("2d");
const personEl = document.querySelector("#person");
const signEl = document.querySelector("#sign");
const btnRecord = document.querySelector("#btnRecord");
const liveEl = document.querySelector("#live");
const countsHeadEl = document.querySelector("#countsHead");
const countsEl = document.querySelector("#counts");
const evaluationEl = document.querySelector("#evaluation");
const btnCopy = document.querySelector("#btnCopy");

let handLandmarker;
let drawingUtils;
let lastVideoTime = -1;
let samples = loadStored();
let knn = null; // k-NN con todas las muestras, para ver en vivo qué reconoce
let take = null; // toma en curso: { phase: "countdown" | "recording", start, person, sign, id, last, n }
let lastMarkdown = "";

function setState(kind, label, phrase = "") {
  if (stateEl.dataset.state !== kind) stateEl.dataset.state = kind;
  if (stateLabelEl.textContent !== label) stateLabelEl.textContent = label;
  if (statePhraseEl.textContent !== phrase) statePhraseEl.textContent = phrase;
}

// Copia de seguridad en el navegador por si se cierra la pestaña. Puede fallar (modo privado, sin espacio):
// lo que vale es el JSON descargado.
function loadStored() {
  try {
    return parseSamples(localStorage.getItem(STORAGE_KEY) ?? "[]").samples;
  } catch {
    return [];
  }
}
function store() {
  try {
    localStorage.setItem(STORAGE_KEY, serializeSamples(samples));
  } catch (error) {
    console.warn("No se pudo guardar en el navegador; descarga el JSON", error);
  }
}

function changed() {
  store();
  renderCounts();
  const train = samples.map((s) => ({ sign: s.sign, features: features(s) }));
  knn = train.length ? createKnn(train) : null;
}

function renderCounts() {
  const { people, signs, counts } = countSamples(samples);
  countsHeadEl.replaceChildren();
  countsEl.replaceChildren();
  if (!people.length) {
    countsEl.innerHTML = '<tr class="empty"><td>Todavía no hay muestras.</td></tr>';
    return;
  }
  const head = document.createElement("tr");
  for (const text of ["", ...signs]) {
    const th = document.createElement("th");
    th.textContent = text;
    head.append(th);
  }
  countsHeadEl.append(head);
  for (const p of people) {
    const tr = document.createElement("tr");
    for (const text of [p, ...signs.map((s) => counts[p][s] ?? 0)]) {
      const td = document.createElement("td");
      td.textContent = text;
      tr.append(td);
    }
    countsEl.append(tr);
  }
}

function startTake() {
  const person = personEl.value.trim().toLowerCase();
  const sign = signEl.value.trim().toLowerCase();
  if (!person || !sign) {
    setState("warn", "Escribe la persona y el signo antes de grabar");
    return;
  }
  if (take) return;
  take = { phase: "countdown", start: performance.now(), person, sign, id: Date.now(), last: 0, n: 0 };
  btnRecord.disabled = true;
}

function endTake() {
  const { person, sign, n } = take;
  take = null;
  btnRecord.disabled = false;
  changed();
  if (n === 0) setState("warn", "No se grabó nada: no se veía ninguna mano", sign);
  else setState("idle", `Guardadas ${n} muestras de ${person}`, sign);
}

function findHand(result, name) {
  const i = result.handedness.findIndex((c) => c[0].categoryName === name);
  return i < 0 ? null : { landmarks: result.landmarks[i], world: result.worldLandmarks[i] };
}

function onFrame(result) {
  const now = performance.now();
  const aspect = video.videoWidth / video.videoHeight || 4 / 3;
  const frame = { right: findHand(result, "Right"), left: findHand(result, "Left"), aspect };
  const visible = frame.right || frame.left;

  if (take?.phase === "countdown") {
    const left = COUNTDOWN_MS - (now - take.start);
    if (left > 0) setState("countdown", `Colócate: grabo «${take.sign}» en ${Math.ceil(left / 1000)} s`, take.sign);
    else Object.assign(take, { phase: "recording", start: now });
  }
  if (take?.phase === "recording") {
    const left = TAKE_MS - (now - take.start);
    if (visible && now - take.last >= SAMPLE_EVERY_MS) {
      samples.push(makeSample({ person: take.person, sign: take.sign, ...frame, take: take.id }));
      take.last = now;
      take.n++;
    }
    setState("speaking", `Grabando… ${Math.ceil(Math.max(0, left) / 1000)} s · ${take.n} muestras`, take.sign);
    if (left <= 0) endTake();
  }

  // En vivo: qué diría el k-NN con lo grabado hasta ahora (para ver si un signo necesita más tomas)
  if (!take) {
    const guess = knn && visible ? knn.classify(features(frame)) : null;
    liveEl.textContent = guess
      ? `En vivo: «${guess.name}» (${Math.round(guess.confidence * 100)} % de los vecinos)`
      : knn
        ? "En vivo: no veo ninguna mano"
        : "";
  }
}

function drawHands(result) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (const landmarks of result.landmarks) {
    drawingUtils.drawConnectors(landmarks, HandLandmarker.HAND_CONNECTIONS, { color: "#00e0ff", lineWidth: 3 });
    drawingUtils.drawLandmarks(landmarks, { color: "#ff6f00", lineWidth: 1, radius: 4 });
  }
}

function predictWebcam() {
  if (video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const result = handLandmarker.detectForVideo(video, performance.now());
    drawHands(result);
    onFrame(result);
  }
  requestAnimationFrame(predictWebcam);
}

function download() {
  if (!samples.length) return;
  const who = [...new Set(samples.map((s) => s.person))].join("-");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([serializeSamples(samples)], { type: "application/json" }));
  link.download = `muestras-${who}-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}

// Juntar los JSON de los tres. Una muestra repetida (mismo fichero cargado dos veces) no se duplica.
async function loadFiles(files) {
  const key = (s) => `${s.person}|${s.sign}|${s.take}|${s.t}`;
  const seen = new Set(samples.map(key));
  let added = 0;
  let rejected = 0;
  for (const file of files) {
    try {
      const parsed = parseSamples(await file.text());
      rejected += parsed.rejected;
      for (const s of parsed.samples) {
        if (seen.has(key(s))) continue;
        seen.add(key(s));
        samples.push(s);
        added++;
      }
    } catch (error) {
      setState("warn", `${file.name} no es un fichero de muestras: ${error.message}`);
      return;
    }
  }
  changed();
  setState("idle", `Cargadas ${added} muestras${rejected ? ` (${rejected} descartadas por estar rotas)` : ""}`);
}

function undoLastTake() {
  const last = samples.at(-1);
  if (!last) return;
  samples = samples.filter((s) => s.take !== last.take);
  changed();
  setState("idle", "Última toma borrada", last.sign);
}

function evaluate() {
  try {
    const result = leaveOnePersonOut(samples);
    lastMarkdown = matrixToMarkdown(result);
    renderMatrix(result);
    btnCopy.hidden = false;
  } catch (error) {
    evaluationEl.textContent = error.message;
    btnCopy.hidden = true;
  }
}

function renderMatrix({ labels, matrix, perPerson, accuracy, total }) {
  const table = document.createElement("table");
  table.className = "log matrix";
  const head = document.createElement("tr");
  for (const text of ["real ↓ / predicho →", ...labels]) {
    const th = document.createElement("th");
    th.textContent = text;
    head.append(th);
  }
  table.append(head);
  for (const real of labels) {
    const tr = document.createElement("tr");
    const name = document.createElement("td");
    name.textContent = real;
    tr.append(name);
    for (const pred of labels) {
      const td = document.createElement("td");
      const n = matrix[real][pred];
      td.textContent = n;
      if (n > 0) td.className = real === pred ? "hit" : "miss";
      tr.append(td);
    }
    table.append(tr);
  }
  const summary = document.createElement("p");
  summary.className = "accuracy";
  summary.textContent =
    `Acierto total: ${Math.round(accuracy * 100)} % de ${total} muestras. Por persona: ` +
    Object.entries(perPerson)
      .map(([p, v]) => `${p} ${Math.round(v.accuracy * 100)} %`)
      .join(", ");
  evaluationEl.replaceChildren(table, summary);
}

async function createHandLandmarker() {
  const vision = await FilesetResolver.forVisionTasks(WASM_URL);
  const options = { baseOptions: { modelAssetPath: MODEL_URL }, runningMode: "VIDEO", numHands: 2 };
  for (const candidate of ["GPU", "CPU"]) {
    try {
      options.baseOptions.delegate = candidate;
      handLandmarker = await HandLandmarker.createFromOptions(vision, options);
      return;
    } catch (error) {
      console.warn(`No se pudo crear la tarea con ${candidate}:`, error);
    }
  }
  throw new Error("No se pudo crear HandLandmarker");
}

async function startCamera() {
  video.srcObject = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
    audio: false,
  });
  await video.play();
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  drawingUtils = new DrawingUtils(ctx);
}

async function app() {
  // Sugerencias: los signos de signs.js y «nada». Se puede escribir cualquier otro (p. ej. otros de la BSL).
  const list = document.querySelector("#signList");
  for (const name of [...SIGNS.map((s) => s.name), NOTHING]) {
    const option = document.createElement("option");
    option.value = name;
    list.append(option);
  }
  document.querySelector("#btnDownload").addEventListener("click", download);
  document.querySelector("#fileInput").addEventListener("change", (e) => loadFiles([...e.target.files]));
  document.querySelector("#btnUndo").addEventListener("click", undoLastTake);
  document.querySelector("#btnClear").addEventListener("click", () => {
    if (!samples.length || !confirm("¿Borrar todas las muestras? Descarga antes el JSON si las quieres.")) return;
    samples = [];
    changed();
  });
  document.querySelector("#btnEvaluate").addEventListener("click", evaluate);
  btnCopy.addEventListener("click", async () => {
    await navigator.clipboard.writeText(lastMarkdown);
    btnCopy.textContent = "Copiado";
    setTimeout(() => (btnCopy.textContent = "Copiar en Markdown"), 1500);
  });
  btnRecord.addEventListener("click", startTake);
  document.addEventListener("keydown", (e) => {
    if (e.key.toLowerCase() === "g" && !["INPUT", "TEXTAREA"].includes(e.target.tagName) && !btnRecord.disabled) {
      startTake();
    }
  });
  changed();

  await createHandLandmarker();
  setState("idle", "Listo. Activa la cámara para empezar.");
  const btnCamera = document.querySelector("#btnCamera");
  btnCamera.disabled = false;
  btnCamera.addEventListener("click", async () => {
    btnCamera.disabled = true;
    try {
      await startCamera();
      document.querySelector("#cameraEmpty").hidden = true;
      btnRecord.disabled = false;
      setState("idle", "Escribe tu nombre y el signo, y pulsa Grabar");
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
