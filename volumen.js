// volumen.js — Segunda señal provisional: ¿suena algo en el aula? (lógica pura, sin DOM, con tests)
// Puerta de volumen (RMS) del micro con histéresis. Es la primera etapa que prevé el plan (§3.5); CLAP la
// completará para distinguir la voz del ruido mandando el mismo evento { type: "student", speaking } a state.js.
// shortcut: el volumen no distingue a un alumno de una silla o del proyector; cambiar por CLAP (audio-worker.js).

// Umbral en RMS de muestras en [-1, 1]. Se ajusta en el aula desde el panel «Ruido del aula» o con ?umbral=0.05.
export const DEFAULT_THRESHOLD = 0.03;
export const THRESHOLD_RANGE = { min: 0.005, max: 0.2 };
const clamp = (v, { min, max } = THRESHOLD_RANGE) => Math.min(max, Math.max(min, v));

// El primer candidato que sea un número positivo (URL, guardado…); si ninguno vale, el de por defecto
export function pickThreshold(...candidates) {
  return clamp(candidates.map(Number).find((v) => v > 0) ?? DEFAULT_THRESHOLD);
}

// Umbral a partir del ruido de fondo: percentil 95 (ignora algún golpe suelto) con un margen de 1,5
export function calibrateThreshold(levels) {
  const sorted = [...levels].sort((a, b) => a - b);
  return clamp((sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0) * 1.5);
}

// Nivel ↔ posición 0–1 en escala logarítmica (el oído también lo es): la comparten el control y la barra
const LOG_SPAN = Math.log(THRESHOLD_RANGE.max / THRESHOLD_RANGE.min);
export const toScale = (level) => Math.log(clamp(level) / THRESHOLD_RANGE.min) / LOG_SPAN;
export const fromScale = (position) => THRESHOLD_RANGE.min * Math.exp(position * LOG_SPAN);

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
    get threshold() {
      return threshold;
    },
    setThreshold(v) {
      threshold = v;
    },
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
