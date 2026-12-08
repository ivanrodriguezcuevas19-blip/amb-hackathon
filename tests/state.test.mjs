// Tests de state.js:  node --test tests/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createStateMachine, ALERT_KINDS } from "../state.js";

const SIGN = { type: "sign", name: "silencio", phrase: "Silence, please." };
const OTHER = { type: "sign", name: "descanso", phrase: "Let's take a break." };

const types = (actions) => actions.map((a) => a.type);
const alerts = (actions) => actions.filter((a) => a.type === "alert").map((a) => a.kind);
const said = (actions) => actions.filter((a) => a.type === "speak").map((a) => a.phrase);

// Pasa eventos "hands" visibles cada 33 ms de t0 a t1 y junta las acciones
function holdHands(m, t0, t1, visible = true) {
  const out = [];
  for (let t = t0; t <= t1; t += 33) out.push(...m.update({ type: "hands", visible, t }));
  return out;
}

test("signo → cuenta atrás en ámbar, sin hablar todavía", () => {
  const m = createStateMachine();
  const out = m.update({ ...SIGN, t: 0 });
  assert.deepEqual(alerts(out), ["cuentaAtras"]);
  assert.deepEqual(said(out), []);
  const v = m.view(300);
  assert.equal(v.state, "countdown");
  assert.equal(v.phrase, "Silence, please.");
  assert.equal(v.remainingMs, 500);
});

test("al acabar la cuenta atrás lo dice una sola vez, avisa en verde y lo apunta en el historial", () => {
  const m = createStateMachine();
  m.update({ ...SIGN, t: 0 });
  const out = holdHands(m, 33, 1000);
  assert.deepEqual(said(out), ["Silence, please."]);
  assert.deepEqual(alerts(out), ["hablando"]);
  assert.deepEqual(out.find((a) => a.type === "history"), { type: "history", phrase: "Silence, please.", result: "dicho" });
  assert.equal(m.view().state, "speaking");
});

test("fallo 1: bajar la mano durante la cuenta atrás lo cancela y no se dice", () => {
  const m = createStateMachine();
  m.update({ ...SIGN, t: 0 });
  const out = holdHands(m, 100, 700, false);
  assert.deepEqual(said(out), []);
  assert.deepEqual(alerts(out), ["cancelado"]);
  assert.equal(out.find((a) => a.type === "history").result, "cancelado");
  assert.equal(m.view().state, "idle");
  assert.deepEqual(said(m.update({ type: "tick", t: 2000 })), []);
});

test("un parpadeo corto sin mano (MediaPipe pierde un fotograma) no cancela", () => {
  const m = createStateMachine();
  m.update({ ...SIGN, t: 0 });
  m.update({ type: "hands", visible: false, t: 100 });
  m.update({ type: "hands", visible: false, t: 200 }); // 100 ms < handsGoneMs
  m.update({ type: "hands", visible: true, t: 233 });
  assert.deepEqual(said(m.update({ type: "tick", t: 800 })), ["Silence, please."]);
});

test("cancelación explícita en la cuenta atrás", () => {
  const m = createStateMachine();
  m.update({ ...SIGN, t: 0 });
  assert.deepEqual(alerts(m.update({ type: "cancel", t: 400 })), ["cancelado"]);
  assert.deepEqual(said(m.update({ type: "tick", t: 1000 })), []);
});

test("cancelar mientras habla corta la voz", () => {
  const m = createStateMachine();
  m.update({ ...SIGN, t: 0 });
  m.update({ type: "tick", t: 800 });
  const out = m.update({ type: "cancel", t: 1000 });
  assert.deepEqual(types(out), ["stopSpeech", "alert"]);
  assert.equal(m.view().state, "idle");
});

test("otro signo durante la cuenta atrás la reinicia con la frase nueva", () => {
  const m = createStateMachine();
  m.update({ ...SIGN, t: 0 });
  m.update({ ...OTHER, t: 500 });
  assert.deepEqual(said(m.update({ type: "tick", t: 1000 })), []); // 1000 < 500 + 800
  assert.deepEqual(said(m.update({ type: "tick", t: 1300 })), ["Let's take a break."]);
});

test("un signo mientras habla se ignora (no pisa la frase)", () => {
  const m = createStateMachine();
  m.update({ ...SIGN, t: 0 });
  m.update({ type: "tick", t: 800 });
  assert.deepEqual(m.update({ ...OTHER, t: 900 }), []);
  assert.equal(m.view().phrase, "Silence, please.");
});

test("ttsEnd vuelve a reposo", () => {
  const m = createStateMachine();
  m.update({ ...SIGN, t: 0 });
  m.update({ type: "tick", t: 800 });
  m.update({ type: "ttsStart", t: 850 });
  m.update({ type: "ttsEnd", t: 2000 });
  assert.equal(m.view().state, "idle");
});

test("fallo 9: si onend no llega, el watchdog vuelve a reposo", () => {
  const m = createStateMachine();
  m.update({ ...SIGN, t: 0 });
  m.update({ type: "tick", t: 800 });
  assert.deepEqual(types(m.update({ type: "tick", t: 2000 })), []); // aún dentro del margen
  const out = m.update({ type: "tick", t: 800 + 2000 + 100 * SIGN.phrase.length });
  assert.deepEqual(types(out), ["watchdog"]);
  assert.equal(m.view().state, "idle");
});

test("fusión: si un alumno habla al acabar la cuenta atrás, espera en azul y lo dice cuando termina", () => {
  const m = createStateMachine();
  m.update({ type: "student", speaking: true, t: 0 });
  m.update({ ...SIGN, t: 100 });
  const wait = m.update({ type: "tick", t: 900 });
  assert.deepEqual(alerts(wait), ["esperando"]);
  assert.deepEqual(said(wait), []);
  assert.equal(m.view().state, "waiting");
  assert.deepEqual(said(m.update({ type: "student", speaking: false, t: 3000 })), ["Silence, please."]);
});

test("mientras espera, bajar la mano no cancela (ya no tiene que mantener el signo)", () => {
  const m = createStateMachine();
  m.update({ type: "student", speaking: true, t: 0 });
  m.update({ ...SIGN, t: 0 });
  m.update({ type: "tick", t: 800 });
  holdHands(m, 833, 2000, false);
  assert.equal(m.view().state, "waiting");
});

test("mientras espera, un signo nuevo sustituye a la frase pendiente", () => {
  const m = createStateMachine();
  m.update({ type: "student", speaking: true, t: 0 });
  m.update({ ...SIGN, t: 0 });
  m.update({ type: "tick", t: 800 });
  m.update({ ...OTHER, t: 1500 });
  assert.deepEqual(said(m.update({ type: "student", speaking: false, t: 2000 })), ["Let's take a break."]);
});

test("si el alumno no para en maxWaitMs, la frase caduca y no se dice", () => {
  const m = createStateMachine({ maxWaitMs: 5000 });
  m.update({ type: "student", speaking: true, t: 0 });
  m.update({ ...SIGN, t: 0 });
  m.update({ type: "tick", t: 800 });
  const out = m.update({ type: "tick", t: 5800 });
  assert.deepEqual(alerts(out), ["cancelado"]);
  assert.equal(out.find((a) => a.type === "history").result, "caducado");
  assert.deepEqual(said(m.update({ type: "student", speaking: false, t: 6000 })), []);
});

test("un alumno empieza a hablar en reposo → aviso azul, una vez por intervención", () => {
  const m = createStateMachine();
  assert.deepEqual(alerts(m.update({ type: "student", speaking: true, t: 0 })), ["alumno"]);
  assert.deepEqual(alerts(m.update({ type: "student", speaking: true, t: 1000 })), []);
  m.update({ type: "student", speaking: false, t: 2000 });
  assert.deepEqual(alerts(m.update({ type: "student", speaking: true, t: 3000 })), ["alumno"]);
});

test("fallo 3: el micro se ignora mientras habla la voz y micGuardMs después", () => {
  const m = createStateMachine();
  m.update({ ...SIGN, t: 0 });
  m.update({ type: "tick", t: 800 });
  assert.equal(m.view(900).micIgnored, true);
  assert.deepEqual(m.update({ type: "student", speaking: true, t: 1000 }), []); // es nuestra voz
  m.update({ type: "ttsEnd", t: 2000 });
  assert.deepEqual(m.update({ type: "student", speaking: true, t: 2300 }), []); // eco: 300 < 500
  assert.equal(m.view(2600).micIgnored, false);
  assert.deepEqual(alerts(m.update({ type: "student", speaking: true, t: 2600 })), ["alumno"]);
});

test("fallo 2: confianza baja → rojo solo en pantalla, nunca voz", () => {
  const m = createStateMachine();
  const out = m.update({ type: "lowConfidence", t: 0 });
  assert.deepEqual(alerts(out), ["noEntendido"]);
  assert.deepEqual(said(out), []);
  assert.equal(m.view(500).state, "notUnderstood");
  assert.equal(m.view(1500).state, "idle");
});

test("todos los avisos que emite están en ALERT_KINDS", () => {
  const m = createStateMachine({ maxWaitMs: 1000 });
  const all = [
    ...m.update({ type: "lowConfidence", t: 0 }),
    ...m.update({ type: "student", speaking: true, t: 0 }),
    ...m.update({ ...SIGN, t: 0 }),
    ...m.update({ type: "tick", t: 800 }),
    ...m.update({ type: "tick", t: 2000 }),
    ...m.update({ type: "student", speaking: false, t: 2100 }),
    ...m.update({ ...SIGN, t: 2200 }),
    ...m.update({ type: "tick", t: 3000 }),
  ];
  for (const kind of alerts(all)) assert.ok(ALERT_KINDS.includes(kind), kind);
  assert.deepEqual(new Set(alerts(all)), new Set(ALERT_KINDS));
});
