// Tests de muestras.js (características, k-NN y validación dejando fuera a una persona):  node --test tests/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  NOTHING,
  FEATURE_LENGTH,
  features,
  createKnn,
  makeSample,
  parseSamples,
  serializeSamples,
  countSamples,
  leaveOnePersonOut,
  matrixToMarkdown,
} from "../muestras.js";
import { makeHand, OPEN, FIST, POINT } from "./hands.mjs";

// Generador pseudoaleatorio con semilla: los tests dan siempre lo mismo
function rng(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

// Ruido de unos milímetros en cada punto, como el temblor de MediaPipe
function jitter(hand, rand, mm = 0.003) {
  const n = () => (rand() - 0.5) * 2 * mm;
  return {
    landmarks: hand.landmarks.map((p) => ({ x: p.x + n() / 2, y: p.y + n() / 2, z: p.z })),
    world: hand.world.map((p) => ({ x: p.x + n(), y: p.y + n(), z: p.z + n() })),
  };
}

// Tres "personas": cada una a otra distancia (scale), en otro sitio de la imagen y con otra inclinación
const PEOPLE = {
  ana: { scale: 1.6, dx: -0.05, tilt: 0.08 },
  beto: { scale: 2.0, dx: 0.0, tilt: 0.0 },
  carla: { scale: 2.5, dx: 0.06, tilt: -0.08 },
};

// Poses de una persona. silencio = manos cruzadas en X; descanso = T; puno y senala = una mano; nada = mano
// abierta suelta (gesticular).
function pose(sign, person) {
  const { scale, dx, tilt } = PEOPLE[person];
  const R = (o) => makeHand({ hand: "Right", scale, ...o });
  const L = (o) => makeHand({ hand: "Left", scale, ...o });
  switch (sign) {
    case "silencio":
      return { right: R({ ...OPEN, x: 0.47 + dx, y: 0.75, tilt: 0.7 + tilt }), left: L({ ...OPEN, x: 0.53 + dx, y: 0.75, tilt: -0.7 - tilt }) };
    case "descanso":
      return { right: R({ ...OPEN, x: 0.5 + dx, y: 0.45 + 0.182 * scale, tilt }), left: L({ ...OPEN, x: 0.65 + dx, y: 0.45, tilt: -Math.PI / 2 }) };
    case "puno":
      return { right: R({ ...FIST, x: 0.5 + dx, y: 0.7, tilt }), left: null };
    case "senala":
      return { right: R({ ...POINT, x: 0.5 + dx, y: 0.7, tilt }), left: null };
    case NOTHING:
      return { right: R({ ...OPEN, x: 0.6 + dx, y: 0.8, tilt: 1.2 + tilt, facing: "side" }), left: null };
  }
}

// Unas cuantas muestras por persona y signo, con ruido
function dataset(signs, people = Object.keys(PEOPLE), perSign = 12, seed = 7) {
  const rand = rng(seed);
  const out = [];
  for (const person of people) {
    for (const sign of signs) {
      for (let i = 0; i < perSign; i++) {
        const p = pose(sign, person);
        out.push(
          makeSample({
            person,
            sign,
            right: p.right && jitter(p.right, rand),
            left: p.left && jitter(p.left, rand),
            t: i,
          }),
        );
      }
    }
  }
  return out;
}

const close = (a, b, eps = 1e-6) => a.every((v, i) => Math.abs(v - b[i]) < eps);

test("sin manos no hay características; con manos, el vector tiene siempre la misma longitud", () => {
  assert.equal(features({ right: null, left: null }), null);
  assert.equal(features(pose("puno", "beto")).length, FEATURE_LENGTH);
  assert.equal(features(pose("silencio", "beto")).length, FEATURE_LENGTH);
});

test("la forma no depende de dónde esté la mano ni de lo lejos que esté", () => {
  const near = makeHand({ hand: "Right", ...POINT, x: 0.3, y: 0.6, scale: 3 });
  const far = makeHand({ hand: "Right", ...POINT, x: 0.7, y: 0.8, scale: 1.2 });
  assert.ok(close(features({ right: near, left: null }), features({ right: far, left: null })));
});

test("la mano izquierda se espeja: la misma forma da el mismo vector que la derecha", () => {
  const r = features({ right: makeHand({ hand: "Right", ...POINT }), left: null });
  const l = features({ right: null, left: makeHand({ hand: "Left", ...POINT }) });
  const half = (FEATURE_LENGTH - 2) / 2;
  assert.ok(close(r.slice(0, half), l.slice(half, 2 * half)));
});

test("signos de dos manos: la posición de una mano respecto a la otra entra en el vector", () => {
  const x = features(pose("silencio", "beto"));
  const t = features(pose("descanso", "beto"));
  assert.notDeepEqual(x.slice(-2), [0, 0]);
  assert.notDeepEqual(x.slice(-2), t.slice(-2));
  assert.deepEqual(features(pose("puno", "beto")).slice(-2), [0, 0]);
});

test("k-NN: entrenado con dos personas reconoce a la tercera", () => {
  const signs = ["silencio", "descanso", "puno", "senala", NOTHING];
  const data = dataset(signs).map((s) => ({ ...s, features: features(s) }));
  const knn = createKnn(data.filter((s) => s.person !== "carla"));
  for (const s of data.filter((s) => s.person === "carla")) {
    const r = knn.classify(s.features);
    assert.equal(r.name, s.sign);
    assert.ok(r.confidence > 0.5);
  }
});

test("k-NN sin muestras o sin vector devuelve null", () => {
  assert.equal(createKnn([]).classify([1, 2, 3]), null);
  assert.equal(createKnn([{ sign: "a", features: [0] }]).classify(null), null);
});

test("dejando fuera a una persona: con signos bien distintos, la matriz es diagonal", () => {
  const signs = ["silencio", "descanso", "puno", "senala", NOTHING];
  const r = leaveOnePersonOut(dataset(signs));
  assert.deepEqual(r.people, ["ana", "beto", "carla"]);
  assert.deepEqual(r.labels, [...signs].sort());
  assert.equal(r.accuracy, 1);
  for (const real of r.labels) {
    for (const pred of r.labels) assert.equal(r.matrix[real][pred], real === pred ? 36 : 0);
  }
  for (const p of r.people) assert.deepEqual(r.perPerson[p], { hits: 60, total: 60, accuracy: 1 });
});

test("dos signos con la misma forma se confunden y la matriz lo enseña", () => {
  // "gemelo" se graba con la misma pose que "puno": el k-NN no puede separarlos
  const data = dataset(["puno", "senala"]).concat(
    dataset(["puno"], undefined, 12, 99).map((s) => ({ ...s, sign: "gemelo" })),
  );
  const r = leaveOnePersonOut(data);
  assert.equal(r.matrix.senala.senala, 36);
  const mixed = r.matrix.puno.gemelo + r.matrix.gemelo.puno;
  assert.ok(mixed > 20, `esperaba confusión entre puno y gemelo, hubo ${mixed}`);
  assert.ok(r.accuracy < 0.9);
});

test("dejando fuera a una persona hace falta más de una persona", () => {
  assert.throws(() => leaveOnePersonOut(dataset(["puno"], ["ana"])), /dos personas/);
});

test("las muestras se guardan redondeadas y se leen igual", () => {
  const s = makeSample({ person: "ana", sign: "puno", ...pose("puno", "ana") });
  assert.equal(String(s.right.world[8].x).split(".")[1]?.length <= 4, true);
  const { samples, rejected } = parseSamples(serializeSamples([s]));
  assert.equal(rejected, 0);
  assert.deepEqual(samples[0], s);
});

test("al leer se descartan las muestras rotas sin tumbar el fichero", () => {
  const ok = makeSample({ person: " ana ", sign: "puno", ...pose("puno", "ana") });
  const short = { ...ok, right: { ...ok.right, world: ok.right.world.slice(0, 20) } };
  const nan = { ...ok, right: { ...ok.right, landmarks: ok.right.landmarks.map((p, i) => (i ? p : { ...p, x: NaN })) } };
  const nobody = { ...ok, person: "" };
  const noHands = { ...ok, right: null, left: null };
  // JSON convierte NaN en null: también debe rechazarse
  const { samples, rejected } = parseSamples(JSON.stringify([ok, short, nan, nobody, noHands]));
  assert.equal(samples.length, 1);
  assert.equal(samples[0].person, "ana");
  assert.equal(rejected, 4);
  assert.throws(() => parseSamples('{"otra":"cosa"}'), /fichero de muestras/);
});

test("recuento por persona y signo", () => {
  const c = countSamples(dataset(["puno", "senala"], ["ana", "beto"], 3));
  assert.deepEqual(c.people, ["ana", "beto"]);
  assert.deepEqual(c.signs, ["puno", "senala"]);
  assert.equal(c.counts.ana.puno, 3);
});

test("la matriz en Markdown tiene una fila por signo y el acierto", () => {
  const md = matrixToMarkdown(leaveOnePersonOut(dataset(["puno", "senala"])));
  assert.match(md, /\| \*\*puno\*\* \| 36 \| 0 \| 100 % \|/);
  assert.match(md, /Acierto total: 100 % \(72 muestras\)/);
  assert.match(md, /ana 100 % \(24\/24\)/);
});
