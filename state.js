// state.js — Máquina de estados de la respuesta (rol: Interacción). Lógica pura: sin DOM, sin timers
// y sin imports del CDN, para probarla con node --test. El tiempo `t` (ms) lo pone quien llama.
//
//   REPOSO ──signo──▶ CUENTA ATRÁS (ámbar, ~0,8 s) ──fin──▶ HABLANDO (verde) ──ttsEnd──▶ REPOSO
//                        │  bajar la mano / cancelar           ▲      └─ watchdog si onend no llega
//                        │                                     │
//                        └──fin con un alumno hablando──▶ ESPERANDO (azul) ──deja de hablar──┘
//                                                              └─ caduca (maxWaitMs) / cancelar ──▶ REPOSO
//
// Fallos previstos que resuelve (PLAN_DE_TRABAJO.md, §6):
//   1. Gesto al explicar que parece un signo → cuenta atrás cancelable bajando la mano.
//   2. Confianza baja → rojo y «repite» solo en pantalla, nunca en voz.
//   3. La voz del TTS entra por el micro → el micro se ignora mientras habla y micGuardMs después.
//   9. speechSynthesis no dispara onend → watchdog por tiempo.
//
// Uso (index.js):
//   const machine = createStateMachine();
//   for (const action of machine.update({ type: "sign", name, phrase, t })) ejecutar(action);
//   pintar(machine.view(t));
//
// Eventos de entrada (todos con `t`, en ms y creciente):
//   { type: "tick" }                         cada fotograma, para que avancen los tiempos
//   { type: "sign", name, phrase }           signs.js reconoció un signo (ya pasó el hold)
//   { type: "lowConfidence" }                duda del clasificador (fallo 2)
//   { type: "hands", visible }               ¿hay mano del profesor en la zona? (cancelar bajándola)
//   { type: "student", speaking }            CLAP: un alumno empieza / deja de hablar (ya con histéresis)
//   { type: "cancel" }                       cancelación explícita (botón, tecla o signo)
//   { type: "ttsStart" } / { type: "ttsEnd" } eventos de speech.js
//
// Acciones de salida (las ejecuta index.js; aquí no se toca nada del navegador):
//   { type: "speak", phrase }                decirlo en voz alta (speech.speak)
//   { type: "stopSpeech" }                   cortar la voz (cancelar mientras habla)
//   { type: "alert", kind, text }            alerts.alertTeacher(kind, text)
//   { type: "history", phrase, result }      fila del historial: "dicho" | "cancelado" | "caducado"
//   { type: "watchdog", phrase }             la voz no avisó del final: se salió por tiempo

export const DEFAULTS = {
  countdownMs: 800, // ámbar: tiempo para cancelar antes de hablar
  handsGoneMs: 200, // sin mano durante este tiempo en la cuenta atrás = cancelar (evita parpadeos de MediaPipe)
  micGuardMs: 500, // el micro sigue ignorado tras acabar la voz (eco de la sala)
  maxWaitMs: 10000, // si el alumno no deja de hablar en este tiempo, la frase caduca y no se dice
  notUnderstoodMs: 1200, // cuánto dura el rojo de «no te he entendido»
  speakBaseMs: 2000, // watchdog: base…
  speakPerCharMs: 100, // …más esto por carácter de la frase
};

// Tipos de aviso al profesor que emite la máquina (alerts.js tiene que definirlos todos)
export const ALERT_KINDS = ["cuentaAtras", "hablando", "esperando", "alumno", "noEntendido", "cancelado"];

export function createStateMachine(options = {}) {
  const cfg = { ...DEFAULTS, ...options };
  let state = "idle"; // idle | countdown | waiting | speaking
  let pending = null; // { name, phrase } del signo en curso
  let deadline = 0; // fin de la cuenta atrás, de la espera o del watchdog, según el estado
  let handsGoneSince = null;
  let studentSpeaking = false;
  let micIgnoredUntil = -Infinity;
  let notUnderstoodUntil = -Infinity;
  let now = 0;

  const micIgnored = (t) => state === "speaking" || t < micIgnoredUntil;

  function toIdle() {
    state = "idle";
    pending = null;
    handsGoneSince = null;
  }

  function startCountdown(sign, t, out) {
    state = "countdown";
    pending = { name: sign.name, phrase: sign.phrase };
    deadline = t + cfg.countdownMs;
    handsGoneSince = null;
    out.push({ type: "alert", kind: "cuentaAtras", text: sign.phrase });
  }

  function startSpeaking(t, out) {
    state = "speaking";
    studentSpeaking = false; // el micro queda ignorado: no sabremos cuándo deja de hablar
    deadline = t + cfg.speakBaseMs + cfg.speakPerCharMs * pending.phrase.length;
    out.push({ type: "speak", phrase: pending.phrase });
    out.push({ type: "alert", kind: "hablando", text: pending.phrase });
    out.push({ type: "history", phrase: pending.phrase, result: "dicho" });
  }

  function finishSpeaking(t) {
    micIgnoredUntil = t + cfg.micGuardMs;
    toIdle();
  }

  function cancel(result, out) {
    out.push({ type: "alert", kind: "cancelado", text: pending.phrase });
    out.push({ type: "history", phrase: pending.phrase, result });
    toIdle();
  }

  // Lo que vence por tiempo; se comprueba antes de cada evento
  function timers(t, out) {
    if (state === "countdown" && t >= deadline) {
      if (studentSpeaking) {
        state = "waiting";
        deadline = t + cfg.maxWaitMs;
        out.push({ type: "alert", kind: "esperando", text: pending.phrase });
      } else {
        startSpeaking(t, out);
      }
    } else if (state === "waiting" && t >= deadline) {
      cancel("caducado", out);
    } else if (state === "speaking" && t >= deadline) {
      out.push({ type: "watchdog", phrase: pending.phrase });
      finishSpeaking(t);
    }
  }

  function update(event) {
    const t = Math.max(now, event.t ?? now);
    now = t;
    const out = [];
    timers(t, out);

    switch (event.type) {
      case "sign":
        if (state === "idle" || state === "countdown") startCountdown(event, t, out); // otro signo reinicia
        else if (state === "waiting") pending = { name: event.name, phrase: event.phrase }; // se dirá el último
        // hablando: se ignora (no se pisa una frase a medias)
        break;

      case "lowConfidence":
        if (state === "idle") {
          notUnderstoodUntil = t + cfg.notUnderstoodMs;
          out.push({ type: "alert", kind: "noEntendido", text: "" });
        }
        break;

      case "hands":
        if (state !== "countdown") break;
        if (event.visible) handsGoneSince = null;
        else {
          handsGoneSince ??= t;
          if (t - handsGoneSince >= cfg.handsGoneMs) cancel("cancelado", out);
        }
        break;

      case "student": {
        if (micIgnored(t)) break; // fallo 3: es nuestra propia voz
        const was = studentSpeaking;
        studentSpeaking = Boolean(event.speaking);
        if (!was && studentSpeaking && state === "idle") out.push({ type: "alert", kind: "alumno", text: "" });
        if (was && !studentSpeaking && state === "waiting") startSpeaking(t, out);
        break;
      }

      case "cancel":
        if (state === "countdown" || state === "waiting") cancel("cancelado", out);
        else if (state === "speaking") {
          out.push({ type: "stopSpeech" });
          out.push({ type: "alert", kind: "cancelado", text: pending.phrase });
          finishSpeaking(t);
        }
        break;

      case "ttsEnd":
        if (state === "speaking") finishSpeaking(t);
        break;

      // "ttsStart" y "tick" solo hacen avanzar el tiempo
    }
    return out;
  }

  // Lo que la interfaz tiene que enseñar en el instante t (no cambia el estado)
  function view(t = now) {
    let shown = state;
    if (state === "idle" && t < notUnderstoodUntil) shown = "notUnderstood";
    return {
      state: shown, // idle | countdown | waiting | speaking | notUnderstood
      phrase: pending?.phrase ?? "",
      remainingMs: state === "countdown" ? Math.max(0, deadline - t) : 0,
      studentSpeaking,
      micIgnored: micIgnored(t),
    };
  }

  return { update, view };
}
