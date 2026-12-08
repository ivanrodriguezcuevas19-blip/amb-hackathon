// audio/generar.mjs — Genera los audios pregrabados del plan B de la voz (rol: Interacción).
//
//   node audio/generar.mjs            (solo macOS: usa `say` y `afconvert`, sin internet)
//   node audio/generar.mjs Serena     (otra voz del sistema)
//
// Crea un .wav por cada frase de SIGNS (signs.js) más las frases extra, y audio/manifest.json, que es lo que
// lee speech.js. Volver a ejecutarlo cuando cambie el vocabulario: los .wav que ya no se usen se borran.
// Son voces sintéticas del sistema, no grabaciones de personas.
import { execFileSync } from "node:child_process";
import { readdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { SIGNS } from "../signs.js";

const DIR = fileURLToPath(new URL(".", import.meta.url));
const VOICE = process.argv[2] ?? "Daniel";
const EXTRA = ["Sorry, let me correct that."]; // el «deshacer» del día 11

// "Silence, please." → "silence-please.wav"
function fileFor(text) {
  return `${text.toLowerCase().replace(/'/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}.wav`;
}

const phrases = [...new Set([...SIGNS.map((s) => s.phrase), ...EXTRA])];
const manifest = {};
for (const text of phrases) {
  const file = fileFor(text);
  const aiff = join(DIR, `${file}.aiff`);
  execFileSync("say", ["-v", VOICE, "-o", aiff, text]);
  // Mono, 16 bits, 22 kHz: suficiente para voz y pequeño
  execFileSync("afconvert", ["-f", "WAVE", "-d", "LEI16@22050", "-c", "1", aiff, join(DIR, file)]);
  rmSync(aiff);
  manifest[text] = file;
  console.log(`${file}  ←  ${text}`);
}
for (const old of readdirSync(DIR).filter((f) => f.endsWith(".wav") && !Object.values(manifest).includes(f))) {
  rmSync(join(DIR, old));
  console.log(`borrado ${old}`);
}
writeFileSync(join(DIR, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`audio/manifest.json: ${phrases.length} frases con la voz ${VOICE}`);
