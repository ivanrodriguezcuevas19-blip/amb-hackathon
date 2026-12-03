// speech.js — Voz para el alumnado (rol: Interacción).
//
// ESQUELETO: solo elige una voz local en inglés (es un profesor de inglés) y la usa. Falta (PLAN_DE_TRABAJO.md, §0):
// watchdog si onend no llega, cola o cancelación y audios pregrabados como plan B.
//
// Contrato con el resto (no cambiarlo sin avisar): speech emite "ttsStart" y "ttsEnd" para
// que state.js ignore el micro mientras habla el TTS (fallo previsto n.º 3).
export const speech = new EventTarget();

// Inglés británico; si no hay voz local en-GB, cualquier otra inglesa local. Cambiar aquí si se prefiere en-US.
export const VOICE_LANG = "en-GB";

let voice = null;

// Las voces llegan de forma asíncrona (evento voiceschanged); en algunos navegadores ya están.
function loadVoices() {
  const now = speechSynthesis.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    speechSynthesis.addEventListener("voiceschanged", () => resolve(speechSynthesis.getVoices()), { once: true });
    setTimeout(() => resolve(speechSynthesis.getVoices()), 2000); // por si el evento no llega
  });
}

// Devuelve la voz elegida o null si no hay ninguna local en inglés (todo en el dispositivo)
export async function initSpeech() {
  if (!("speechSynthesis" in window)) return null;
  const local = (await loadVoices()).filter((v) => v.localService);
  voice = local.find((v) => v.lang === VOICE_LANG) ?? local.find((v) => v.lang.startsWith("en")) ?? null;
  return voice;
}

export function speak(text) {
  if (!voice) return false;
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = voice.lang;
  u.onstart = () => speech.dispatchEvent(new CustomEvent("ttsStart", { detail: { text } }));
  u.onend = () => speech.dispatchEvent(new CustomEvent("ttsEnd", { detail: { text } }));
  u.onerror = (e) => {
    console.warn("speechSynthesis:", e.error); // p. ej. "not-allowed" si no hubo clic antes
    u.onend();
  };
  speechSynthesis.speak(u);
  return true;
}
