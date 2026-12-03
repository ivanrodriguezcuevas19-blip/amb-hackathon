// alerts.js — Avisos para el profesor sordo: vibración en su móvil + destello en el portátil (rol: Interacción).
//
// ESQUELETO: solo existen los avisos "hablando" y "prueba". Faltan los de cuenta atrás (ámbar),
// alumno hablando (azul) y no entendido (rojo) (PLAN_DE_TRABAJO.md, §0 y §1).
// El móvil no decide nada: vibra con el patrón que le llega. Los patrones se cambian solo aquí.
export const ALERTS = {
  hablando: { color: "#2e7d32", vibrate: [200] }, // verde: lo estoy diciendo
  prueba: { color: "#6a1b9a", vibrate: [100, 100, 100] }, // botón «Probar móvil»
};

const flashEl = document.querySelector("#flash");

let lastFlash = -Infinity;

// Un destello de 400 ms. Se ignoran los que lleguen antes de 400 ms (p. ej. pulsar «Probar móvil»
// muy rápido): así nunca hay más de 3 destellos por segundo (riesgo fotosensible).
function flash(color) {
  if (performance.now() - lastFlash < 400) return;
  lastFlash = performance.now();
  flashEl.style.background = color;
  flashEl.classList.remove("on");
  void flashEl.offsetWidth; // reinicia la animación si llegan dos avisos seguidos
  flashEl.classList.add("on");
}

// Devuelve cuántos móviles lo han recibido, o null si no hay server.mjs (p. ej. en GitHub Pages)
export async function alertTeacher(kind, text = "") {
  const { color, vibrate } = ALERTS[kind];
  flash(color);
  try {
    const res = await fetch("/aviso", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, text, color, vibrate }),
    });
    return res.ok ? (await res.json()).moviles : null;
  } catch {
    return null;
  }
}
