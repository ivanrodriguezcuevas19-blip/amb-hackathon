// Tests de volumen.js:  node --test tests/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { rms, createVolumeGate } from "../volumen.js";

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
