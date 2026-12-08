// Tests de speech.js:  node --test tests/*.test.mjs
// Solo la parte pura (elegir voz, watchdog, audios del plan B). Que suene se prueba a mano en Chrome.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { pickVoice, maxSpeechMs } from "../speech.js";
import { DEFAULTS } from "../state.js";
import { SIGNS } from "../signs.js";

const v = (name, lang, localService = true) => ({ name, lang, localService });

// Lo que lista Chrome en un Mac (resumido)
const MAC = [
  v("Albert", "en-US"),
  v("Bad News", "en-US"),
  v("Bubbles", "en-US"),
  v("Eddy (English (UK))", "en-GB"),
  v("Daniel", "en-GB"),
  v("Samantha", "en-US"),
  v("Google UK English Male", "en-GB", false),
  v("Mónica", "es-ES"),
];

test("en un Mac elige Daniel (en-GB, local)", () => {
  assert.equal(pickVoice(MAC).name, "Daniel");
});

test("nunca elige una voz remota: el texto no sale del portátil", () => {
  assert.equal(pickVoice([v("Google UK English Male", "en-GB", false)]), null);
});

test("nunca elige las voces de efectos de macOS (Albert, Bad News, Bubbles…)", () => {
  assert.equal(pickVoice([v("Albert", "en-US"), v("Bad News", "en-US"), v("Bubbles", "en-US")]), null);
  assert.equal(pickVoice([v("Bad News", "en-US"), v("Samantha", "en-US")]).name, "Samantha");
});

test("sin preferidas, la primera del idioma pedido; si no hay, cualquier inglesa", () => {
  assert.equal(pickVoice([v("Samantha", "en-US"), v("Eddy (English (UK))", "en-GB")]).name, "Eddy (English (UK))");
  assert.equal(pickVoice([v("Mónica", "es-ES"), v("Samantha", "en-US")]).name, "Samantha");
  assert.equal(pickVoice([v("Mónica", "es-ES")]), null);
});

test("se puede pedir otro acento", () => {
  assert.equal(pickVoice(MAC, { lang: "en-US", preferred: [] }).name, "Samantha");
});

test("el watchdog de speech.js salta antes que el de state.js (que recibe un ttsEnd normal)", () => {
  for (const { phrase } of SIGNS) {
    const stateMs = DEFAULTS.speakBaseMs + DEFAULTS.speakPerCharMs * phrase.length;
    assert.ok(maxSpeechMs(phrase) < stateMs, phrase);
    assert.ok(maxSpeechMs(phrase) > 1500, phrase); // y da tiempo a decirla
  }
});

test("plan B: cada frase del vocabulario tiene su audio pregrabado", (t) => {
  const url = new URL("../audio/manifest.json", import.meta.url);
  const manifest = existsSync(url) ? JSON.parse(readFileSync(url, "utf8")) : {};
  const missing = SIGNS.map((s) => s.phrase).filter((p) => !manifest[p]);
  // No se falla (solo se puede regenerar en macOS): se avisa para no quedarse sin plan B en la feria
  if (missing.length) t.diagnostic(`Faltan audios para ${missing.join(" | ")}: ejecuta node audio/generar.mjs`);
  for (const file of Object.values(manifest)) assert.ok(existsSync(new URL(`../audio/${file}`, import.meta.url)), file);
});
