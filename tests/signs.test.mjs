// Tests de signs.js:  node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { createSignRecognizer } from "../signs.js";
import { makeHand, OPEN } from "./hands.mjs";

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
  assert.equal(signs[0].phrase, "Silencio, por favor");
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
