// Tests de gestures.js:  node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import {
  GestureController, HandShape, Hysteresis, Track, VERSIONS, palmFacing, fingerRatio, FINGERS,
  isTimeOut, isCrossed, isWavePose, waveMotion, isThumbUp, isGood, isFinish, isBad, assignHands,
} from "../gestures.js";
import { makeHand, OPEN, FIST, POINT, THUMB, LITTLE } from "./hands.mjs";

const FPS = 30;
const DT = 1000 / FPS;

// Ejecuta el controlador sobre una secuencia de fotogramas y devuelve las acciones con su instante
function run(ctrl, frames, t0 = 0) {
  const out = [];
  frames.forEach((f, i) => {
    const t = t0 + i * DT;
    const r = ctrl.update({ right: f.right ?? null, left: f.left ?? null, t });
    for (const a of r.actions) out.push({ ...a, t });
  });
  return out;
}
const repeat = (n, frame) => Array.from({ length: n }, (_, i) => (typeof frame === "function" ? frame(i) : frame));
const right = (pose, opts = {}) => makeHand({ hand: "Right", ...pose, ...opts });
const left = (pose, opts = {}) => makeHand({ hand: "Left", ...pose, ...opts });

// --- Formas de la mano ------------------------------------------------------------
test("posturas: palma abierta, puño e índice", () => {
  const shape = new HandShape("Right");
  assert.equal(shape.update(right(OPEN), 4 / 3).pose, "open");
  shape.reset();
  assert.equal(shape.update(right(FIST), 4 / 3).pose, "fist");
  shape.reset();
  assert.equal(shape.update(right(POINT), 4 / 3).pose, "point");
});

test("dedo extendido ≈ 1,35 y doblado ≈ 0,7 (cociente punta/PIP respecto a la muñeca)", () => {
  const open = right(OPEN).world;
  const fist = right(FIST).world;
  const [tip, pip] = FINGERS.index;
  assert.ok(fingerRatio(open, tip, pip) > 1.25);
  assert.ok(fingerRatio(fist, tip, pip) < 0.95);
});

test("las medidas no cambian con la distancia a la cámara", () => {
  const near = new HandShape("Right").update(right(OPEN, { scale: 3 }), 4 / 3);
  const far = new HandShape("Right").update(right(OPEN, { scale: 0.8 }), 4 / 3);
  assert.equal(near.pose, far.pose);
  assert.ok(Math.abs(near.ratios.index - far.ratios.index) < 1e-9);
});

test("orientación de la palma: signo según la mano", () => {
  assert.ok(palmFacing(right(OPEN).world, "Right") > 0.9);
  assert.ok(palmFacing(right(OPEN, { facing: "back" }).world, "Right") < -0.9);
  assert.ok(palmFacing(left(OPEN).world, "Left") > 0.9);
  assert.ok(palmFacing(left(OPEN, { facing: "back" }).world, "Left") < -0.9);
});

test("palma abierta muy inclinada no cuenta como 'dedos hacia arriba'", () => {
  const shape = new HandShape("Right");
  assert.equal(shape.update(right(OPEN, { tilt: Math.PI / 2.2 }), 4 / 3).pose, "none");
});

test("histéresis: un valor que oscila cerca del umbral no hace parpadear el estado", () => {
  const values = [1.3, 1.17, 1.2, 1.17, 1.2, 1.17];
  const withH = new Hysteresis({ on: 1.25, off: 1.12, above: true });
  const without = new Hysteresis({ on: 1.25, off: 1.12, above: true });
  const a = values.map((v) => withH.update(v, true));
  const b = values.map((v) => without.update(v, false));
  assert.deepEqual(a, [true, true, true, true, true, true]);
  const changes = b.slice(1).filter((s, i) => s !== b[i]).length;
  assert.ok(changes >= 4); // sin histéresis cambia en casi cada fotograma
});

// --- Defensas -----------------------------------------------------------------------------
const POINTING = [{ name: "prueba", test: (R) => R?.pose === "point", holdMs: 500 }];
const pointing = (n) => repeat(n, { right: right(POINT) });

test("hold: hay que mantener el gesto holdMs y se dispara una sola vez", () => {
  const acts = run(new GestureController({ customGestures: POINTING }), pointing(45)); // 1,5 s
  assert.equal(acts.length, 1);
  assert.ok(acts[0].latencyMs >= 500 && acts[0].latencyMs < 600);
});

test("hold: un gesto breve no se dispara; sin defensas, sí y en el primer fotograma", () => {
  assert.equal(run(new GestureController({ customGestures: POINTING }), pointing(9)).length, 0);
  const acts = run(new GestureController({ customGestures: POINTING, defenses: VERSIONS.sinDefensas }), pointing(9));
  assert.deepEqual(acts.map((a) => a.t), [0]);
});

test("cooldown: dos gestos seguidos, el segundo espera; sin defensas no", () => {
  const two = [...POINTING, { name: "puño", test: (R) => R?.pose === "fist", holdMs: 0 }];
  const frames = [...pointing(17), ...repeat(10, { right: right(FIST) })];
  assert.deepEqual(run(new GestureController({ customGestures: two }), frames).map((a) => a.name), ["prueba"]);
  assert.deepEqual(run(new GestureController({ customGestures: two, defenses: VERSIONS.sinDefensas }), frames).map((a) => a.name), ["prueba", "puño"]);
});

// --- Gestos propios: T (pausar) y X (silenciar) -------------------------------------------
const A = 4 / 3;
const summary = (hand) => new HandShape(hand.name).update(hand, A);

// T: mano izquierda horizontal (dedos hacia la izquierda de la imagen) a la altura 0,45;
// derecha vertical con la punta del corazón tocándola por debajo
const tHorizontal = () => left(OPEN, { x: 0.65, y: 0.45, tilt: -Math.PI / 2 });
const tVertical = () => right(OPEN, { x: 0.5, y: 0.45 + 0.182 * 2 });
// X: dos manos abiertas, muñecas juntas, inclinadas hacia lados opuestos
const xRight = () => right(OPEN, { x: 0.47, y: 0.75, tilt: 0.7 });
const xLeft = () => left(OPEN, { x: 0.53, y: 0.75, tilt: -0.7 });

test("T: se reconoce (y también con las manos intercambiadas)", () => {
  assert.equal(isTimeOut(summary(tVertical()), summary(tHorizontal())), true);
  const hR = right(OPEN, { x: 0.35, y: 0.45, tilt: Math.PI / 2 });
  const vL = left(OPEN, { x: 0.5, y: 0.45 + 0.182 * 2 });
  assert.equal(isTimeOut(summary(hR), summary(vL)), true);
});

test("T: dos palmas hacia arriba separadas no son una T", () => {
  assert.equal(isTimeOut(summary(right(OPEN, { x: 0.3 })), summary(left(OPEN, { x: 0.7 }))), false);
});

test("T: si la mano vertical no toca la horizontal, no es T", () => {
  const far = right(OPEN, { x: 0.5, y: 0.45 + 0.182 * 2 + 0.25 });
  assert.equal(isTimeOut(summary(far), summary(tHorizontal())), false);
});

test("X: se reconoce; dos palmas verticales juntas o una sola mano no", () => {
  assert.equal(isCrossed(summary(xRight()), summary(xLeft())), true);
  assert.equal(isCrossed(summary(right(OPEN, { x: 0.45 })), summary(left(OPEN, { x: 0.55 }))), false);
  assert.equal(isCrossed(summary(xRight()), null), false);
});

test("X: un puño y una palma (no todas las manos abiertas) no es X", () => {
  assert.equal(isCrossed(summary(right(FIST, { x: 0.47, y: 0.75, tilt: 0.7 })), summary(xLeft())), false);
});

// --- Signos de la BSL --------------------------------------------------------------------------
const UP = -Math.PI / 2; // derecha con el pulgar hacia arriba; la izquierda, +π/2
const thumbR = (o) => right(THUMB, { tilt: UP, x: 0.3, ...o });
const thumbL = (o) => left(THUMB, { tilt: -UP, x: 0.7, ...o });

test("pulgar arriba: se reconoce en cada mano y a cualquier distancia", () => {
  for (const scale of [0.8, 2, 3]) {
    assert.equal(isThumbUp(summary(thumbR({ scale }))), true);
    assert.equal(isThumbUp(summary(thumbL({ scale }))), true);
  }
});

test("pulgar arriba: no lo son el puño, la mano abierta, el pulgar de lado ni el pulgar abajo", () => {
  const no = [
    right(FIST), right(FIST, { tilt: UP }), right(OPEN), right(OPEN, { tilt: UP }), right(POINT),
    right(THUMB), right(THUMB, { tilt: -UP }), right(LITTLE),
  ];
  for (const hand of no) assert.equal(isThumbUp(summary(hand)), false);
  assert.equal(isThumbUp(null), false);
});

test("GOOD es con una sola mano; con las dos es FINISH", () => {
  const [R, L] = [summary(thumbR()), summary(thumbL())];
  assert.equal(isGood(R, null), true);
  assert.equal(isGood(null, L), true);
  assert.equal(isGood(R, summary(left(OPEN))), true); // la otra mano, abierta, no molesta
  assert.equal(isGood(R, L), false);
  assert.equal(isGood(null, null), false);
  assert.equal(isFinish(R, L), true);
  assert.equal(isFinish(R, null), false);
  assert.equal(isFinish(R, summary(left(FIST))), false);
});

test("BAD: meñique arriba con cualquier mano", () => {
  assert.equal(isBad(summary(right(LITTLE)), null), true);
  assert.equal(isBad(null, summary(left(LITTLE))), true);
});

test("BAD: no lo son el puño, la mano abierta, el pulgar arriba, el meñique tumbado ni pulgar + meñique", () => {
  const no = [right(FIST), right(OPEN), thumbR(), right(LITTLE, { tilt: UP }), right({ ...LITTLE, thumb: "ext" })];
  for (const hand of no) assert.equal(isBad(summary(hand), null), false);
});

test("postura de HELLO: una mano abierta, arriba y con la palma a la cámara", () => {
  const high = { y: 0.5 };
  assert.equal(isWavePose(summary(right(OPEN, high)), null), true);
  assert.equal(isWavePose(summary(left(OPEN, high)), null), true);
  assert.equal(isWavePose(summary(right(OPEN, { y: 0.7 })), null), false); // mano baja
  assert.equal(isWavePose(summary(right(OPEN, { ...high, facing: "back" })), null), false);
  assert.equal(isWavePose(summary(right(FIST, high)), null), false);
  assert.equal(isWavePose(summary(right(OPEN, high)), summary(left(OPEN, high))), false); // las dos manos
});

// Trayectoria con tamaño de mano 0,2 y aspect 1: minSwing = 0,06 en x
function trackOf(xs, dt = 100) {
  const track = new Track();
  xs.forEach((x, i) => track.push(i * dt, x, 0.4, 0.2));
  return [track, (xs.length - 1) * dt, 1];
}

test("movimiento de HELLO: cuenta los cambios de sentido y desde cuándo", () => {
  assert.deepEqual(waveMotion(...trackOf([0.5, 0.6, 0.5, 0.6])), { turns: 2, progress: 1, since: 0 });
  assert.equal(waveMotion(...trackOf([0.5, 0.5, 0.5, 0.6, 0.5])).progress, 0.5);
});

test("movimiento de HELLO: quieta, con temblor, un solo barrido o sin puntos no oscila", () => {
  assert.equal(waveMotion(...trackOf([0.5, 0.5, 0.5, 0.5])).turns, 0);
  assert.equal(waveMotion(...trackOf([0.5, 0.53, 0.49, 0.53, 0.49])).turns, 0);
  assert.equal(waveMotion(...trackOf([0.3, 0.4, 0.5, 0.6, 0.7])).turns, 0);
  assert.equal(waveMotion(...trackOf([])).turns, 0);
});

test("movimiento de HELLO: un vaivén lento (fuera de la ventana de 1,2 s) no cuenta", () => {
  assert.ok(waveMotion(...trackOf([0.5, 0.6, 0.5, 0.6], 700)).turns < 2);
});

// --- MediaPipe → { right, left } ------------------------------------------------------------------
const mediapipe = (...hands) => ({
  landmarks: hands.map((h) => h.landmarks),
  worldLandmarks: hands.map((h) => h.world),
  handedness: hands.map((h) => [{ categoryName: h.name }]),
});

test("assignHands: cada mano por su etiqueta y null si falta", () => {
  const [r, l] = [thumbR(), thumbL()];
  const both = assignHands(mediapipe(l, r));
  assert.equal(both.right.landmarks, r.landmarks);
  assert.equal(both.left.landmarks, l.landmarks);
  assert.deepEqual(assignHands(mediapipe()), { right: null, left: null });
  assert.equal(assignHands(mediapipe(l)).right, null);
});

test("assignHands: dos manos con la misma etiqueta se reparten por posición y no se pierde ninguna", () => {
  const [r, l] = [thumbR(), { ...thumbL(), name: "Right" }];
  const { right: R, left: L } = assignHands(mediapipe(l, r));
  assert.equal(R.landmarks, r.landmarks);
  assert.equal(L.landmarks, l.landmarks);
});
