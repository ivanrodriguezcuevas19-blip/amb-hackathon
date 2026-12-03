// signs.js — Vocabulario de signos (lógica pura, sin DOM: se prueba con node --test).
//
// ESQUELETO · VOCABULARIO PROVISIONAL. Estos dos "signos" son los gestos propios de la P2,
// NO signos de la LSE. Solo sirven para que el esqueleto funcione de punta a punta.
// La frase va en inglés: es un profesor de inglés y la voz habla a su alumnado.
// Se sustituyen cuando se cierre el vocabulario (PLAN_DE_TRABAJO.md, §0 y §3.2).
// Para cambiar un signo basta con tocar esta lista: index.js no sabe qué signos hay (pinta las fichas
// con `phrase` y `gesture`, la descripción del gesto que ve el profesor).
import { GestureController, isTimeOut, isCrossed } from "./gestures.js";

export const SIGNS = [
  // Manos cruzadas en X (el «silencio» de la P2) → «Silence, please.»
  { name: "silencio", phrase: "Silence, please.", gesture: "Manos cruzadas en X", test: isCrossed, holdMs: 500 },
  // T de «tiempo muerto» (la «pausa» de la P2) → «Let's take a break.»
  { name: "descanso", phrase: "Let's take a break.", gesture: "T de «tiempo muerto»", test: isTimeOut, holdMs: 500 },
];

// Sin la activación de la P2 (palma quieta 1 s): el plan la quita (§4). Se mantienen el hold,
// la histéresis, el cooldown y el anillo de progreso.
const DEFENSES = { activation: false, hold: true, hysteresis: true, cooldown: true, feedback: true };

// Devuelve un reconocedor: update({ right, left, t, aspect }) → { signs, progress }
//   signs: signos reconocidos en este fotograma [{ name, phrase, latencyMs }]
//   progress: anillos de "manteniendo el signo" [{ hand, progress, name }]
export function createSignRecognizer(signs = SIGNS) {
  const byName = new Map(signs.map((s) => [s.name, s]));
  const controller = new GestureController({
    defenses: DEFENSES,
    customGestures: signs.map(({ name, test, holdMs }) => ({ name, action: name, test, holdMs })),
  });
  return {
    update(frame) {
      const out = controller.update(frame);
      // shortcut: GestureController sigue evaluando los gestos del mando de la P2 (puño, deslizar,
      // volumen) y, si salta uno, activa el cooldown 0,8 s. Se ignoran aquí; quitarlos con el k-NN.
      return {
        signs: out.actions
          .filter((a) => a.type === "custom")
          .map((a) => ({ name: a.name, phrase: byName.get(a.name).phrase, latencyMs: a.latencyMs })),
        progress: out.feedback.filter((f) => byName.has(f.kind)).map((f) => ({ ...f, name: f.kind })),
      };
    },
  };
}
