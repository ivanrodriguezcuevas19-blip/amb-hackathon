// Tests de signs.js:  node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { SIGNS, createSignRecognizer } from "../signs.js";
import { VERSIONS } from "../gestures.js";
import { makeHand, OPEN, FIST, THUMB } from "./hands.mjs";

const DT = 1000 / 30;
const right = (opts) => makeHand({ hand: "Right", ...OPEN, ...opts });
const left = (opts) => makeHand({ hand: "Left", ...OPEN, ...opts });
const X = { right: right({ x: 0.47, y: 0.75, tilt: 0.7 }), left: left({ x: 0.53, y: 0.75, tilt: -0.7 }) };
const T = { right: right({ x: 0.5, y: 0.45 + 0.182 * 2 }), left: left({ x: 0.65, y: 0.45, tilt: -Math.PI / 2 }) };

// Pasa n fotogramas iguales y devuelve los signos reconocidos
function run(rec, frame, n, t0 = 0) {
  const found = [];
  for (let i = 0; i < n; i++) found.push(...rec.update({ ...frame, t: t0 + i * DT }).signs);
  return found;
}

test("manos cruzadas mantenidas 0,5 s → «silencio», una sola vez y sin activación previa", () => {
  const signs = run(createSignRecognizer(), X, 30); // 1 s
  assert.deepEqual(signs.map((s) => s.name), ["silencio"]);
  assert.equal(signs[0].phrase, "Silence, please.");
});

test("T mantenida 0,5 s → «descanso»", () => {
  assert.deepEqual(run(createSignRecognizer(), T, 30).map((s) => s.name), ["descanso"]);
});

test("un signo de menos de 0,5 s no se dice (hold)", () => {
  assert.equal(run(createSignRecognizer(), X, 10).length, 0); // ≈ 0,33 s
});

test("mientras se mantiene el signo hay anillo de progreso con su nombre", () => {
  const rec = createSignRecognizer();
  rec.update({ ...X, t: 0 });
  const { progress } = rec.update({ ...X, t: 200 });
  assert.equal(progress[0].name, "silencio");
  assert.ok(progress[0].progress > 0 && progress[0].progress < 1);
});

// --- BSL: secuencias completas ------------------------------------------------------------------
// Pasa una función de fotograma (recibe ms) durante ms y devuelve los signos
function play(rec, ms, frameAt, t0 = 0) {
  const found = [];
  for (let t = 0; t < ms; t += DT) found.push(...rec.update({ ...frameAt(t), t: t0 + t }).signs);
  return found;
}
const names = (signs) => signs.map((s) => s.name);
// Vaivén de la mano: amplitud en x de la imagen (a cada lado) y periodo en ms
const sway = (amp, period) => (t) => amp * Math.sin((2 * Math.PI * t) / period);
const wave = (opts = {}, amp = 0.06, period = 600) => (t) => ({ right: right({ y: 0.5, x: 0.4 + sway(amp, period)(t), ...opts }) });
const thumbs = {
  right: makeHand({ hand: "Right", ...THUMB, tilt: -Math.PI / 2, x: 0.3 }),
  left: makeHand({ hand: "Left", ...THUMB, tilt: Math.PI / 2, x: 0.7 }),
};

test("HELLO: saludar 3 s lo dice una sola vez, con la latencia desde que empezó el movimiento", () => {
  const signs = play(createSignRecognizer(), 3000, wave());
  assert.deepEqual(names(signs), ["hello"]);
  assert.ok(signs[0].latencyMs > 300 && signs[0].latencyMs <= 1200, `${signs[0].latencyMs}`);
});

test("HELLO: un saludo lento (1 s por ciclo) tampoco se repite; con la izquierda también vale", () => {
  assert.deepEqual(names(play(createSignRecognizer(), 4000, wave({}, 0.06, 1000))), ["hello"]);
  const withLeft = (t) => ({ left: left({ y: 0.5, x: 0.6 + sway(0.06, 600)(t) }) });
  assert.deepEqual(names(play(createSignRecognizer(), 2000, withLeft)), ["hello"]);
});

test("HELLO: girar solo la muñeca también cuenta (se sigue la base del dedo corazón)", () => {
  const wrist = (t) => ({ right: right({ y: 0.5, tilt: sway(0.4, 600)(t) }) });
  assert.deepEqual(names(play(createSignRecognizer(), 2000, wrist)), ["hello"]);
});

test("HELLO: saludar, parar y volver a saludar son dos saludos", () => {
  const rec = createSignRecognizer();
  const first = play(rec, 1500, wave());
  play(rec, 1500, () => ({ right: right({ y: 0.5, x: 0.4 }) }), 1500);
  assert.deepEqual(names([...first, ...play(rec, 1500, wave(), 3000)]), ["hello", "hello"]);
});

test("el profesor explicando: mano quieta, baja, las dos manos, un barrido o puño no dicen nada", () => {
  const explaining = {
    quieta: wave({}, 0),
    temblor: wave({}, 0.01, 200),
    "mano baja": wave({ y: 0.75 }),
    "dorso a la cámara": wave({ facing: "back" }),
    "las dos manos": (t) => ({ ...wave()(t), left: left({ y: 0.5, x: 0.75 - sway(0.06, 600)(t) }) }),
    "un barrido": (t) => ({ right: right({ y: 0.5, x: 0.7 - (0.4 * t) / 2000 }) }),
    "puño en movimiento": wave(FIST),
  };
  for (const [name, frameAt] of Object.entries(explaining)) {
    assert.deepEqual(names(play(createSignRecognizer(), 2000, frameAt)), [], name);
  }
});

test("GOOD necesita 0,7 s y FINISH 0,5 s", () => {
  const ms = (frame) => play(createSignRecognizer(), 1500, () => frame).map((s) => [s.name, Math.round(s.latencyMs / 100)]);
  assert.deepEqual(ms({ right: thumbs.right }), [["good", 7]]);
  assert.deepEqual(ms(thumbs), [["finish", 5]]);
});

test("FINISH: si la segunda mano llega 0,6 s después, no salta GOOD; al bajar una, tampoco enseguida", () => {
  const rec = createSignRecognizer();
  const signs = play(rec, 1400, (t) => (t < 600 ? { right: thumbs.right } : thumbs));
  signs.push(...play(rec, 700, () => ({ right: thumbs.right }), 1400));
  assert.deepEqual(names(signs), ["finish"]);
});

test("cada signo tiene lo que necesitan la ficha y la voz", () => {
  assert.deepEqual(SIGNS.map((s) => s.name), ["hello", "good", "bad", "finish", "silencio", "descanso"]);
  for (const s of SIGNS) assert.ok(s.phrase && s.gesture && ["BSL", "gesto propio"].includes(s.source), s.name);
});

test("perder una mano un fotograma no reinicia el hold ni repite el signo", () => {
  const blink = (at) => (t) => (t >= at && t < at + DT ? { right: thumbs.right } : thumbs);
  const early = play(createSignRecognizer(), 800, blink(300));
  assert.deepEqual(names(early), ["finish"]);
  assert.ok(early[0].latencyMs < 600, `${early[0].latencyMs}`);
  assert.deepEqual(names(play(createSignRecognizer(), 3000, blink(1400))), ["finish"]);
});

test("HELLO: saludar durante el cooldown de otro signo y bajar la mano no lo dice después", () => {
  const rec = createSignRecognizer();
  // GOOD salta a los 0,7 s (cooldown hasta 1,5 s); saludo rápido y mano abajo justo antes de que acabe
  const signs = play(rec, 2500, (t) => (t < 720 ? { right: thumbs.right } : t < 1400 ? wave({}, 0.06, 400)(t) : {}));
  assert.deepEqual(names(signs), ["good"]);
});

test("setDefenses: sin defensas el signo salta en el primer fotograma y sin anillo; al volver, exige el hold", () => {
  const rec = createSignRecognizer();
  rec.setDefenses(VERSIONS.sinDefensas);
  const { signs, progress } = rec.update({ ...X, t: 0 });
  assert.deepEqual(names(signs), ["silencio"]);
  assert.deepEqual(progress, []);
  rec.setDefenses(VERSIONS.final);
  assert.equal(run(rec, X, 10, 100).length, 0);
  assert.deepEqual(names(run(rec, X, 10, 100 + 10 * DT)), ["silencio"]);
});
