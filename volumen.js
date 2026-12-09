// volumen.js — Segunda señal provisional: ¿suena algo en el aula? (lógica pura, sin DOM, con tests)
// Puerta de volumen (RMS) del micro con histéresis. Es la primera etapa que prevé el plan (§3.5); CLAP la
// completará para distinguir la voz del ruido mandando el mismo evento { type: "student", speaking } a state.js.
// shortcut: el volumen no distingue a un alumno de una silla o del proyector; cambiar por CLAP (audio-worker.js).

// RMS de muestras en [-1, 1]. Se ajusta en el aula con ?umbral=0.05 mirando el nivel en «Información técnica».
export const DEFAULT_THRESHOLD = 0.03;

export function rms(samples) {
  let sum = 0;
  for (const s of samples) sum += s * s;
  return samples.length ? Math.sqrt(sum / samples.length) : 0;
}

// onMs: sonido seguido para encenderse (un golpe o una silla que se mueve no cuentan).
// offMs: silencio seguido para apagarse (las pausas entre palabras no lo cortan).
export function createVolumeGate({ threshold = DEFAULT_THRESHOLD, onMs = 300, offMs = 800 } = {}) {
  let on = false;
  let since = null; // desde cuándo el nivel lleva del lado contrario al estado actual
  return {
    threshold,
    update(level, t) {
      if (level >= threshold !== on) {
        since ??= t;
        if (t - since >= (on ? offMs : onMs)) {
          on = !on;
          since = null;
        }
      } else since = null;
      return on;
    },
    reset() {
      on = false;
      since = null;
    },
  };
}
