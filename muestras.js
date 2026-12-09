// muestras.js — Muestras de signos para el k-NN: características, clasificador y validación (lógica pura, sin DOM).
//
// Las muestras se graban en grabador.html y se guardan como puntos de MediaPipe (nunca imágenes).
// Aquí se convierten en características, se clasifican con un k-NN y se mide el acierto dejando fuera a una
// persona: se entrena con las demás y se prueba con ella (PLAN_DE_TRABAJO.md, §3.1). Así se ve si el
// reconocimiento aguantará con gente que no grabó muestras, como en la feria.
import { LM, handSize, handSize2D } from "./gestures.js";

// Clase para "no es ningún signo" (gesticular, rascarse, manos en reposo). Se graba como un signo más:
// sin ella el k-NN siempre elige el signo más parecido, aunque la persona no esté signando.
export const NOTHING = "nada";
export const FORMAT_VERSION = 1;

const PER_HAND = 1 + 20 * 3; // presencia + 20 puntos (sin la muñeca, que es el origen) en x, y, z
export const FEATURE_LENGTH = 2 * PER_HAND + 2; // mano derecha, mano izquierda y posición de una respecto a la otra

// Peso de la posición relativa de las manos frente a la forma: en un signo de dos manos importa tanto cómo
// están colocadas una respecto a la otra (cruzadas, en T) como la forma de cada una.
const RELATIVE_WEIGHT = 2;
// Peso de la presencia de cada mano: separa los signos de una mano de los de dos
const PRESENCE_WEIGHT = 3;

// Forma de una mano: los 21 puntos de world con origen en la muñeca, divididos por el tamaño de la mano
// (muñeca → MCP del corazón, que no cambia al cerrar la mano). La izquierda se espeja (x → −x) para que una
// misma forma dé el mismo vector con las dos manos.
function handShape(hand, mirror) {
  const w = hand.world;
  const size = handSize(w) || 1;
  const out = [PRESENCE_WEIGHT];
  for (let i = 1; i < 21; i++) {
    out.push(((mirror ? -1 : 1) * (w[i].x - w[LM.WRIST].x)) / size);
    out.push((w[i].y - w[LM.WRIST].y) / size);
    out.push((w[i].z - w[LM.WRIST].z) / size);
  }
  return out;
}

// Vector de características de un fotograma: { right, left, aspect } con { landmarks, world } o null.
// Devuelve null si no hay ninguna mano (sin manos no hay nada que clasificar).
export function features({ right, left, aspect = 4 / 3 }) {
  if (!right && !left) return null;
  const empty = () => new Array(PER_HAND).fill(0);
  const vec = [...(right ? handShape(right, false) : empty()), ...(left ? handShape(left, true) : empty())];
  if (right && left) {
    // Muñeca izquierda respecto a la derecha, en la imagen y en tamaños de mano
    const a = right.landmarks[LM.WRIST];
    const b = left.landmarks[LM.WRIST];
    const size = (handSize2D(right.landmarks, aspect) + handSize2D(left.landmarks, aspect)) / 2 || 1;
    vec.push((RELATIVE_WEIGHT * (b.x - a.x) * aspect) / size, (RELATIVE_WEIGHT * (b.y - a.y)) / size);
  } else {
    vec.push(0, 0);
  }
  return vec;
}

function distance(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
}

// k-NN: samples = [{ sign, features }]. classify(vector) → { name, confidence, distance }
//   confidence: fracción de los k vecinos que votan al ganador (1 = todos de acuerdo)
//   distance: distancia media de los vecinos del ganador (grande = el fotograma no se parece a nada grabado)
export function createKnn(samples, { k = 5 } = {}) {
  const train = samples.filter((s) => s.features);
  return {
    size: train.length,
    classify(vector) {
      if (!vector || train.length === 0) return null;
      const nearest = train
        .map((s) => ({ sign: s.sign, d: distance(vector, s.features) }))
        .sort((x, y) => x.d - y.d)
        .slice(0, k);
      const votes = new Map();
      for (const { sign, d } of nearest) {
        const v = votes.get(sign) ?? { n: 0, d: 0 };
        votes.set(sign, { n: v.n + 1, d: v.d + d });
      }
      // Gana el más votado; si empatan, el que tiene los vecinos más cerca
      const [name, best] = [...votes].sort((x, y) => y[1].n - x[1].n || x[1].d - y[1].d)[0];
      return { name, confidence: best.n / nearest.length, distance: best.d / best.n };
    },
  };
}

// Redondea los puntos para que el JSON no pese de más (4 decimales: décimas de milímetro en world)
const round = (v) => Math.round(v * 1e4) / 1e4;
const pack = (hand) =>
  hand && {
    landmarks: hand.landmarks.map((p) => ({ x: round(p.x), y: round(p.y), z: round(p.z) })),
    world: hand.world.map((p) => ({ x: round(p.x), y: round(p.y), z: round(p.z) })),
  };

// Una muestra = un fotograma con manos de una persona haciendo un signo
export function makeSample({ person, sign, right, left, aspect = 4 / 3, t = Date.now(), take = 0 }) {
  return { person, sign, take, t, aspect: round(aspect), right: pack(right) ?? null, left: pack(left) ?? null };
}

function validHand(hand) {
  return (
    hand === null ||
    (Array.isArray(hand?.landmarks) &&
      Array.isArray(hand?.world) &&
      hand.landmarks.length === 21 &&
      hand.world.length === 21 &&
      [...hand.landmarks, ...hand.world].every((p) => [p.x, p.y, p.z].every(Number.isFinite)))
  );
}

// Fichero de muestras: { version, samples }. Lee el JSON de uno o varios grabadores y descarta lo que no
// sea una muestra válida (para que un fichero roto no tumbe la evaluación). Devuelve { samples, rejected }.
export function parseSamples(text) {
  const data = JSON.parse(text);
  const list = Array.isArray(data) ? data : data.samples;
  if (!Array.isArray(list)) throw new Error("No es un fichero de muestras");
  const samples = [];
  let rejected = 0;
  for (const s of list) {
    const ok =
      typeof s?.person === "string" &&
      s.person.trim() !== "" &&
      typeof s?.sign === "string" &&
      s.sign !== "" &&
      validHand(s.right ?? null) &&
      validHand(s.left ?? null) &&
      (s.right || s.left);
    if (ok) samples.push({ ...s, person: s.person.trim(), right: s.right ?? null, left: s.left ?? null });
    else rejected++;
  }
  return { samples, rejected };
}

export function serializeSamples(samples) {
  return JSON.stringify({ version: FORMAT_VERSION, samples });
}

// Recuento por persona y signo: { personas: [...], signos: [...], counts: { persona: { signo: n } } }
export function countSamples(samples) {
  const counts = {};
  for (const s of samples) {
    counts[s.person] ??= {};
    counts[s.person][s.sign] = (counts[s.person][s.sign] ?? 0) + 1;
  }
  return {
    people: Object.keys(counts).sort(),
    signs: [...new Set(samples.map((s) => s.sign))].sort(),
    counts,
  };
}

// Validación dejando fuera a una persona. Para cada persona, el k-NN se entrena con las muestras del resto y se
// prueba con las suyas. Devuelve la matriz de confusión total (filas = signo real, columnas = predicho),
// el acierto total y el de cada persona.
export function leaveOnePersonOut(samples, { k = 5 } = {}) {
  const withFeatures = samples.map((s) => ({ ...s, features: features(s) })).filter((s) => s.features);
  const people = [...new Set(withFeatures.map((s) => s.person))].sort();
  if (people.length < 2) throw new Error("Hacen falta muestras de al menos dos personas");
  const labels = [...new Set(withFeatures.map((s) => s.sign))].sort();
  const matrix = Object.fromEntries(labels.map((r) => [r, Object.fromEntries(labels.map((c) => [c, 0]))]));
  const perPerson = {};
  let hits = 0;

  for (const person of people) {
    const knn = createKnn(
      withFeatures.filter((s) => s.person !== person),
      { k },
    );
    const test = withFeatures.filter((s) => s.person === person);
    let ok = 0;
    for (const s of test) {
      const { name } = knn.classify(s.features);
      matrix[s.sign][name] = (matrix[s.sign][name] ?? 0) + 1;
      if (name === s.sign) ok++;
    }
    perPerson[person] = { hits: ok, total: test.length, accuracy: test.length ? ok / test.length : 0 };
    hits += ok;
  }
  return { labels, people, matrix, perPerson, accuracy: hits / withFeatures.length, total: withFeatures.length };
}

const pct = (v) => `${Math.round(v * 100)} %`;

// La matriz en Markdown, para FALLOS.md y la memoria
export function matrixToMarkdown(result) {
  const { labels, matrix, perPerson, accuracy, total } = result;
  const lines = [
    `| real ↓ / predicho → | ${labels.join(" | ")} | acierto |`,
    `|---|${labels.map(() => "---").join("|")}|---|`,
  ];
  for (const r of labels) {
    const row = labels.map((c) => matrix[r][c]);
    const n = row.reduce((a, b) => a + b, 0);
    lines.push(`| **${r}** | ${row.join(" | ")} | ${n ? pct(matrix[r][r] / n) : "–"} |`);
  }
  lines.push("", `Acierto total: ${pct(accuracy)} (${total} muestras).`);
  lines.push(
    "Por persona (probada sin sus muestras): " +
      Object.entries(perPerson)
        .map(([p, v]) => `${p} ${pct(v.accuracy)} (${v.hits}/${v.total})`)
        .join(", ") +
      ".",
  );
  return lines.join("\n");
}
