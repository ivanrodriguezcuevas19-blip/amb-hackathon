// signs.js — Vocabulario de signos (lógica pura, sin DOM: se prueba con node --test).
//
// Cuatro signos de la BSL (british-sign.co.uk), simplificados para poder reconocerlos con reglas, y dos gestos
// propios que NO son BSL. Qué se simplificó en cada uno: PLAN_DE_TRABAJO.md, §0.3.
// La frase va en inglés: es un profesor de inglés y la voz habla a su alumnado.
// Para cambiar un signo basta con tocar esta lista: index.js no sabe qué signos hay (pinta las fichas).
// Después: node audio/generar.mjs (plan B de la voz).
import {
  GestureController, VERSIONS, isWavePose, waveMotion, isGood, isBad, isFinish, isTimeOut, isCrossed,
} from "./gestures.js";

// gesture: descripción del gesto que ve el profesor. source: de dónde sale el signo.
// image (opcional): signos/ no está en git por la licencia de las ilustraciones; la ficha funciona sin ella.
export const SIGNS = [
  { name: "hello", phrase: "Good morning, everyone!", gesture: "Saluda con la mano abierta junto a la cabeza", source: "BSL", image: "signos/hello.jpeg", pose: isWavePose, motion: waveMotion },
  // 0,7 s: da tiempo a que aparezca la segunda mano de FINISH
  { name: "good", phrase: "Well done!", gesture: "Pulgar arriba con una sola mano", source: "BSL", image: "signos/bsl-good.png", test: isGood, holdMs: 700 },
  { name: "bad", phrase: "Not quite, try again.", gesture: "Puño con el meñique hacia arriba", source: "BSL", image: "signos/bsl-bad.png", test: isBad, holdMs: 500 },
  { name: "finish", phrase: "Time's up, pens down.", gesture: "Los dos pulgares arriba", source: "BSL", image: "signos/bsl-finished.png", test: isFinish, holdMs: 500 },
  { name: "silencio", phrase: "Silence, please.", gesture: "Manos cruzadas en X", source: "gesto propio", test: isCrossed, holdMs: 500 },
  { name: "descanso", phrase: "Let's take a break.", gesture: "T de «tiempo muerto»", source: "gesto propio", test: isTimeOut, holdMs: 500 },
];

// Devuelve un reconocedor: update({ right, left, t, aspect }) → { signs, progress }; setDefenses(VERSIONS.…)
//   signs: signos reconocidos en este fotograma [{ name, phrase, latencyMs }]
//   progress: anillos de "manteniendo el signo" [{ hand, progress, name }]
export function createSignRecognizer(signs = SIGNS) {
  const byName = new Map(signs.map((s) => [s.name, s]));
  const controller = new GestureController({ defenses: VERSIONS.final, customGestures: signs });
  return {
    setDefenses: (defenses) => controller.setDefenses(defenses),
    update(frame) {
      const { actions, feedback } = controller.update(frame);
      return { signs: actions.map((a) => ({ ...a, phrase: byName.get(a.name).phrase })), progress: feedback };
    },
  };
}
