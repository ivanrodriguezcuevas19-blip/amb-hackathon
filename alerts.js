// alerts.js — Avisos para el profesor sordo: vibración en su móvil + destello en el portátil (rol: Interacción).
//
// Un aviso por cada `kind` que emite state.js (ALERT_KINDS) más «prueba». El móvil no decide nada: vibra con
// el patrón y pinta el color y la palabra que le llegan. Los avisos se cambian solo aquí.
//
// Los patrones se distinguen por el RITMO, no solo por la duración, para reconocerlos en el bolsillo sin mirar
// (formato de navigator.vibrate: [vibra, pausa, vibra, …] en ms):
//
//   cuentaAtras  ·          1 toque corto     «ojo, voy a decirlo» (aún puedes cancelar)
//   hablando     ▬          1 largo           «lo estoy diciendo»
//   alumno       ▬ ▬        2 medios          «un alumno está hablando»
//   esperando    · ▬        corto + largo     «tu frase espera a que termine el alumno»
//   cancelado    ▬ ·        largo + corto     «no lo he dicho»
//   noEntendido  · · ·      3 cortos          «no te he entendido, repite»
//   prueba       · ·        2 cortos          botón «Probar móvil»
//
// Colores: los de style.css (§1 del plan). El destello nunca supera 3 por segundo (riesgo fotosensible).
export const ALERTS = {
  cuentaAtras: { label: "Voy a decir", color: "#e8a317", vibrate: [80] },
  hablando: { label: "Diciendo", color: "#1e8a4f", vibrate: [400] },
  alumno: { label: "Habla un alumno", color: "#2d6bd6", vibrate: [250, 150, 250] },
  esperando: { label: "Espero al alumno", color: "#2d6bd6", vibrate: [80, 150, 400] },
  cancelado: { label: "No lo he dicho", color: "#55607a", vibrate: [400, 150, 80] },
  noEntendido: { label: "No te he entendido", color: "#c93636", vibrate: [80, 80, 80, 80, 80] },
  prueba: { label: "Prueba", color: "#6a1b9a", vibrate: [100, 100, 100] },
};

export const FLASH_MIN_GAP_MS = 400; // ≤ 2,5 destellos por segundo

// Lo que se manda al móvil (lógica pura, con tests). Falla si el tipo no existe: mejor un error que un aviso mudo.
export function alertPayload(kind, text = "") {
  const alert = ALERTS[kind];
  if (!alert) throw new Error(`Aviso desconocido: ${kind}`);
  return { kind, text, ...alert };
}

// Cuándo puede salir el siguiente destello: ahora, o cuando pasen FLASH_MIN_GAP_MS desde el anterior
export function nextFlashAt(now, lastFlash) {
  return Math.max(now, lastFlash + FLASH_MIN_GAP_MS);
}

let lastFlash = -Infinity;
let flashTimer = null;
let queuedColor = null;

// Un destello de 400 ms. Si llega otro demasiado pronto (p. ej. «Voy a decir» y en seguida «No lo he dicho»)
// no se pierde: se retrasa hasta que pase el hueco mínimo, y si se acumulan varios sale solo el último.
function flash(color) {
  const now = performance.now();
  const at = nextFlashAt(now, lastFlash);
  queuedColor = color;
  if (at > now) {
    flashTimer ??= setTimeout(() => {
      flashTimer = null;
      showFlash(queuedColor);
    }, at - now);
    return;
  }
  showFlash(color);
}

function showFlash(color) {
  const el = document.querySelector("#flash");
  if (!el) return;
  lastFlash = performance.now();
  el.style.background = color;
  el.classList.remove("on");
  void el.offsetWidth; // reinicia la animación si llegan dos avisos seguidos
  el.classList.add("on");
}

// Devuelve cuántos móviles lo han recibido, o null si no hay server.mjs (p. ej. en GitHub Pages)
export async function alertTeacher(kind, text = "") {
  const payload = alertPayload(kind, text);
  flash(payload.color);
  try {
    const res = await fetch("/aviso", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return res.ok ? (await res.json()).moviles : null;
  } catch {
    return null;
  }
}
