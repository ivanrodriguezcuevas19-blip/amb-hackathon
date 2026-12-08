// Tests de alerts.js:  node --test tests/*.test.mjs
// Solo la parte pura: el destello (DOM) y el fetch se prueban a mano con «Probar móvil».
import test from "node:test";
import assert from "node:assert/strict";
import { ALERTS, alertPayload, nextFlashAt, FLASH_MIN_GAP_MS } from "../alerts.js";
import { ALERT_KINDS } from "../state.js";

test("existe un aviso para cada tipo que emite state.js", () => {
  for (const kind of ALERT_KINDS) assert.ok(ALERTS[kind], `falta el aviso «${kind}» en alerts.js`);
});

test("todos los patrones de vibración son distintos (se reconocen sin mirar)", () => {
  const patterns = Object.values(ALERTS).map((a) => JSON.stringify(a.vibrate));
  assert.equal(new Set(patterns).size, patterns.length);
});

test("los patrones son válidos para navigator.vibrate y breves (≤ 1 s)", () => {
  for (const [kind, { vibrate }] of Object.entries(ALERTS)) {
    assert.ok(vibrate.length % 2 === 1, `${kind}: debe acabar vibrando, no en pausa`);
    assert.ok(vibrate.every((ms) => Number.isInteger(ms) && ms > 0), kind);
    assert.ok(vibrate.reduce((a, b) => a + b) <= 1000, `${kind}: demasiado largo`);
  }
});

test("cada aviso lleva una palabra en español y un color", () => {
  for (const [kind, { label, color }] of Object.entries(ALERTS)) {
    assert.ok(label?.length > 0, kind);
    assert.match(color, /^#[0-9a-f]{6}$/i, kind);
  }
});

test("alertPayload arma lo que se manda al móvil", () => {
  assert.deepEqual(alertPayload("hablando", "Silence, please."), {
    kind: "hablando",
    text: "Silence, please.",
    ...ALERTS.hablando,
  });
});

test("un tipo de aviso desconocido es un error, no un aviso mudo", () => {
  assert.throws(() => alertPayload("inventado"), /desconocido/);
});

test("destellos: nunca más de 3 por segundo", () => {
  assert.ok(1000 / FLASH_MIN_GAP_MS <= 3);
  assert.equal(nextFlashAt(1000, -Infinity), 1000); // el primero sale ya
  assert.equal(nextFlashAt(1000, 500), 1000); // ya pasó el hueco
  assert.equal(nextFlashAt(1000, 800), 800 + FLASH_MIN_GAP_MS); // demasiado pronto: se retrasa, no se pierde
});
