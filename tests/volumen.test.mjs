// Tests de volumen.js:  node --test tests/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { rms, createVolumeGate, pickThreshold, calibrateThreshold, toScale, fromScale, THRESHOLD_RANGE, DEFAULT_THRESHOLD } from "../volumen.js";

// Pasa un nivel constante cada 16 ms de t0 a t1 y devuelve el último estado
function feed(gate, level, t0, t1) {
  let on = false;
  for (let t = t0; t <= t1; t += 16) on = gate.update(level, t);
  return on;
}

test("rms: silencio 0, señal constante su valor absoluto", () => {
  assert.equal(rms(new Float32Array(128)), 0);
  assert.equal(rms([0.5, -0.5, 0.5, -0.5]), 0.5);
  assert.equal(rms([]), 0);
});

test("un golpe corto (< onMs) no cuenta como alumno hablando", () => {
  const gate = createVolumeGate({ threshold: 0.1 });
  assert.equal(feed(gate, 0.5, 0, 200), false);
  assert.equal(feed(gate, 0, 216, 1000), false);
});

test("sonido seguido enciende tras onMs y las pausas entre palabras no lo apagan", () => {
  const gate = createVolumeGate({ threshold: 0.1, onMs: 300, offMs: 800 });
  assert.equal(feed(gate, 0.5, 0, 280), false);
  assert.equal(feed(gate, 0.5, 296, 400), true);
  assert.equal(feed(gate, 0, 416, 900), true); // pausa de ~500 ms
  assert.equal(feed(gate, 0.5, 916, 1000), true);
});

test("silencio seguido apaga tras offMs", () => {
  const gate = createVolumeGate({ threshold: 0.1, onMs: 300, offMs: 800 });
  feed(gate, 0.5, 0, 400);
  assert.equal(feed(gate, 0, 416, 1150), true); // ~730 ms de silencio: aún encendida
  assert.equal(feed(gate, 0, 1166, 1300), false);
});

test("reset la apaga al momento (lo usa index.js mientras habla nuestra voz)", () => {
  const gate = createVolumeGate({ threshold: 0.1 });
  feed(gate, 0.5, 0, 400);
  gate.reset();
  assert.equal(gate.update(0.5, 416), false);
});

test("setThreshold cambia el umbral en marcha, sin encender ni apagar de golpe", () => {
  const gate = createVolumeGate({ threshold: 0.1, onMs: 300, offMs: 800 });
  assert.equal(feed(gate, 0.05, 0, 1000), false);
  gate.setThreshold(0.02);
  assert.equal(gate.threshold, 0.02);
  assert.equal(gate.update(0.05, 1016), false); // sigue necesitando onMs
  assert.equal(feed(gate, 0.05, 1032, 1400), true);
  gate.setThreshold(0.1);
  assert.equal(gate.update(0.05, 1416), true); // y offMs para apagarse
  assert.equal(feed(gate, 0.05, 1432, 2300), false);
});

test("umbral inicial: URL > guardado > por defecto; lo que no es válido se salta y se respeta el rango", () => {
  assert.equal(pickThreshold("0.05", "0.1"), 0.05);
  assert.equal(pickThreshold(null, "0.1"), 0.1);
  assert.equal(pickThreshold(null, null), DEFAULT_THRESHOLD);
  for (const bad of ["", "abc", "0", "-1"]) assert.equal(pickThreshold(bad, "0.1"), 0.1, bad);
  assert.equal(pickThreshold("5", null), THRESHOLD_RANGE.max);
  assert.equal(pickThreshold("0.0001", null), THRESHOLD_RANGE.min);
});

test("calibrar: percentil 95 × 1,5 dentro del rango; un golpe suelto no lo dispara", () => {
  const noise = Array.from({ length: 100 }, (_, i) => (i + 1) / 10000); // 0,0001…0,01: p95 = 0,0095
  assert.ok(Math.abs(calibrateThreshold(noise) - 0.01425) < 1e-9);
  assert.ok(Math.abs(calibrateThreshold([...Array(99).fill(0.01), 0.9]) - 0.015) < 1e-9);
  assert.equal(calibrateThreshold(Array(50).fill(0)), THRESHOLD_RANGE.min);
  assert.equal(calibrateThreshold(Array(50).fill(0.5)), THRESHOLD_RANGE.max);
});

test("escala logarítmica: extremos en 0 y 1, ida y vuelta, y sin salirse con silencio o gritos", () => {
  assert.equal(toScale(THRESHOLD_RANGE.min), 0);
  assert.equal(toScale(THRESHOLD_RANGE.max), 1);
  for (const v of [0.005, 0.03, 0.1, 0.2]) assert.ok(Math.abs(fromScale(toScale(v)) - v) < 1e-9);
  assert.equal(toScale(0), 0);
  assert.equal(toScale(1), 1);
});
