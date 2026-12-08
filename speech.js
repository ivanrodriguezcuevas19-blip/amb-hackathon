// speech.js — Voz para el alumnado (rol: Interacción).
//
// Dice las frases en inglés (es un profesor de inglés) con una voz LOCAL del sistema (todo en el dispositivo).
// Plan B: audios pregrabados en audio/ (los genera `node audio/generar.mjs`), si no hay voz local en inglés o si
// se fuerza con ?voz=audio en la URL.
//
// Contrato con el resto (no cambiarlo sin avisar):
//   initSpeech() → { name, lang, prerecorded? } o null si no hay ni voz ni audios
//   speak(text)  → true si va a sonar
//   stop()       → corta lo que esté sonando (acción "stopSpeech" de state.js)
//   speech (EventTarget) emite "ttsStart" y "ttsEnd" con detail.text. ttsEnd sale SIEMPRE una sola vez por cada
//   ttsStart (también al cortarla, si falla o si el navegador no avisa del final: watchdog). state.js lo usa para
//   ignorar el micro mientras habla (fallo 3). En ttsEnd, detail.reason: "end" | "stopped" | "error" | "watchdog".
export const speech = new EventTarget();

// Inglés británico; si no, cualquier inglés. Cambiar aquí si se prefiere en-US.
export const VOICE_LANG = "en-GB";
// Por orden de preferencia (macOS: Daniel; Windows: Microsoft George/Hazel; si no, la primera que encaje)
export const PREFERRED_VOICES = ["Daniel", "Serena", "Kate", "Oliver", "Microsoft George", "Microsoft Hazel"];
// Voces de efectos de macOS que Chrome lista como inglesas y locales: nunca delante de una clase
const NOVELTY = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Junior|Ralph|Fred|Kathy)\b/;

// Elige la voz (lógica pura, con tests). Solo voces locales: el texto no sale del portátil.
export function pickVoice(voices, { lang = VOICE_LANG, preferred = PREFERRED_VOICES } = {}) {
  const ok = voices.filter((v) => v.localService && v.lang?.replace("_", "-").startsWith("en") && !NOVELTY.test(v.name));
  const sameLang = (v) => v.lang.replace("_", "-") === lang;
  for (const name of preferred) {
    const v = ok.find((v) => v.name.startsWith(name) && sameLang(v)) ?? ok.find((v) => v.name.startsWith(name));
    if (v) return v;
  }
  return ok.find(sameLang) ?? ok[0] ?? null;
}

// Tiempo máximo razonable para decir una frase; si no llega onend antes, salta el watchdog (fallo 9).
// Algo menos que el de state.js, para que state.js reciba el ttsEnd normal en vez de usar el suyo.
export function maxSpeechMs(text) {
  return 1500 + 80 * text.length;
}

let voice = null;
let audios = null; // Map frase → URL del audio pregrabado
let current = null; // lo que está sonando: { text, stop(), timer }

// Las voces llegan de forma asíncrona (evento voiceschanged); en algunos navegadores ya están.
function loadVoices() {
  const now = speechSynthesis.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    speechSynthesis.addEventListener("voiceschanged", () => resolve(speechSynthesis.getVoices()), { once: true });
    setTimeout(() => resolve(speechSynthesis.getVoices()), 2000); // por si el evento no llega
  });
}

async function loadAudios() {
  try {
    const res = await fetch("audio/manifest.json");
    if (!res.ok) return null;
    const manifest = await res.json(); // { "Silence, please.": "silence-please.m4a", … }
    return new Map(Object.entries(manifest).map(([text, file]) => [text, `audio/${file}`]));
  } catch {
    return null;
  }
}

// Devuelve la voz elegida, la «voz» de los audios pregrabados o null si no hay nada
export async function initSpeech() {
  const forceAudio = new URLSearchParams(location.search).get("voz") === "audio";
  audios = await loadAudios();
  if (!forceAudio && "speechSynthesis" in window) voice = pickVoice(await loadVoices());
  if (voice) return voice;
  if (audios?.size) return { name: `Audios pregrabados (${audios.size})`, lang: VOICE_LANG, prerecorded: true };
  return null;
}

// Cierra lo que esté sonando y emite su ttsEnd (una sola vez)
function finish(reason) {
  if (!current) return;
  const { text, timer } = current;
  clearTimeout(timer);
  current = null;
  speech.dispatchEvent(new CustomEvent("ttsEnd", { detail: { text, reason } }));
}

function begin(text, stopFn) {
  current = { text, stop: stopFn, timer: setTimeout(() => {
    console.warn("speech: no llegó el final de la voz; watchdog");
    stopFn();
    finish("watchdog");
  }, maxSpeechMs(text)) };
  speech.dispatchEvent(new CustomEvent("ttsStart", { detail: { text } }));
}

export function stop() {
  if (!current) return;
  current.stop();
  finish("stopped");
}

export function speak(text) {
  stop(); // nunca dos frases a la vez
  if (voice) return speakTTS(text);
  const url = audios?.get(text);
  if (url) return playAudio(text, url);
  return false;
}

function speakTTS(text) {
  speechSynthesis.cancel(); // Chrome a veces deja la cola atascada: se vacía antes de hablar
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = voice.lang;
  u.onend = () => current?.utterance === u && finish("end");
  u.onerror = (e) => {
    // "interrupted"/"canceled" salen al llamar a stop(): ya se emitió ttsEnd
    if (current?.utterance !== u) return;
    console.warn("speechSynthesis:", e.error); // p. ej. "not-allowed" si no hubo clic antes
    finish("error");
  };
  begin(text, () => speechSynthesis.cancel());
  current.utterance = u;
  speechSynthesis.speak(u);
  return true;
}

function playAudio(text, url) {
  const audio = new Audio(url);
  audio.onended = () => current?.audio === audio && finish("end");
  audio.onerror = () => current?.audio === audio && finish("error");
  begin(text, () => audio.pause());
  current.audio = audio;
  audio.play().catch((e) => {
    console.warn("audio:", e.message);
    if (current?.audio === audio) finish("error");
  });
  return true;
}
