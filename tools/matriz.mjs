// tools/matriz.mjs — Matriz de confusión dejando fuera a una persona, por terminal.
// Uso:  node tools/matriz.mjs muestras-ana.json muestras-beto.json …  [--k 5]
// Junta los JSON del grabador (grabador.html) y saca la matriz en Markdown, lista para FALLOS.md.
import { readFile } from "node:fs/promises";
import { parseSamples, countSamples, leaveOnePersonOut, matrixToMarkdown } from "../muestras.js";

const args = process.argv.slice(2);
const kAt = args.indexOf("--k");
const k = kAt >= 0 ? Number(args[kAt + 1]) : 5;
const files = args.filter((a, i) => a !== "--k" && i !== kAt + 1);

if (!files.length || !Number.isInteger(k) || k < 1) {
  console.error("Uso: node tools/matriz.mjs muestras-*.json [--k 5]");
  process.exit(1);
}

const key = (s) => `${s.person}|${s.sign}|${s.take}|${s.t}`;
const seen = new Set();
const samples = [];
let rejected = 0;
for (const file of files) {
  const parsed = parseSamples(await readFile(file, "utf8"));
  rejected += parsed.rejected;
  for (const s of parsed.samples) {
    if (seen.has(key(s))) continue; // la misma muestra en dos ficheros cuenta una vez
    seen.add(key(s));
    samples.push(s);
  }
}

const { people, signs, counts } = countSamples(samples);
console.log(`Muestras: ${samples.length}${rejected ? ` (${rejected} descartadas por estar rotas)` : ""}`);
for (const p of people) console.log(`  ${p}: ${signs.map((s) => `${s} ${counts[p][s] ?? 0}`).join(", ")}`);
console.log(`\nk-NN con k = ${k}, dejando fuera a una persona cada vez:\n`);
try {
  console.log(matrixToMarkdown(leaveOnePersonOut(samples, { k })));
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
