// gestures.js — De los 21 puntos de la mano a los signos (posturas, movimiento y defensas).
//
// Este módulo no usa el DOM ni MediaPipe: recibe las manos que devuelve assignHands()
// ({ landmarks, world }) y el instante, y devuelve qué gestos se han reconocido. Así se
// puede probar con Node (tests/gestures.test.mjs) con manos sintéticas, sin cámara.
// Viene de la P2; los gestos del mando (activación, puño, deslizar, volumen) se quitaron.
//
// Recordatorio de coordenadas (Tutorial 4):
//  - landmarks: x e y normalizadas (0–1) en la imagen QUE RECIBE EL MODELO, que
//    NO está en espejo (solo la vista se voltea con CSS). y crece hacia abajo.
//  - worldLandmarks: metros, origen en el centro de la mano. Se usan para la
//    FORMA de la mano (no cambian al acercarse o alejarse).
//  - handedness: "Left"/"Right" son las manos de la persona.

// ---------------------------------------------------------------------------
// 1. Puntos clave
// ---------------------------------------------------------------------------
export const LM = {
  WRIST: 0,
  THUMB_IP: 3,
  THUMB_TIP: 4,
  INDEX_MCP: 5,
  INDEX_PIP: 6,
  INDEX_TIP: 8,
  MIDDLE_MCP: 9,
  MIDDLE_PIP: 10,
  MIDDLE_TIP: 12,
  RING_PIP: 14,
  RING_TIP: 16,
  PINKY_MCP: 17,
  PINKY_PIP: 18,
  PINKY_TIP: 20,
};

// Los cuatro dedos largos: [punta, articulación PIP]
export const FINGERS = {
  index: [LM.INDEX_TIP, LM.INDEX_PIP],
  middle: [LM.MIDDLE_TIP, LM.MIDDLE_PIP],
  ring: [LM.RING_TIP, LM.RING_PIP],
  pinky: [LM.PINKY_TIP, LM.PINKY_PIP],
};

// ---------------------------------------------------------------------------
// 2. Parámetros (umbrales y tiempos). Todos se justifican en la memoria.
// ---------------------------------------------------------------------------
export const DEFAULTS = {
  // Dedo extendido/doblado: cociente distancia(punta, muñeca) / distancia(PIP, muñeca).
  // Extendido ≈ 1,4–1,5; doblado en puño ≈ 0,8; a medias (sujetando un vaso) ≈ 1,0–1,1.
  // Con histéresis: se entra en "extendido" por encima de extOn y se sale por debajo
  // de extOff; se entra en "doblado" por debajo de foldOn y se sale por encima de foldOff.
  fingers: { extOn: 1.25, extOff: 1.12, foldOn: 0.95, foldOff: 1.05 },
  // Pulgar: distancia(punta del pulgar, MCP del índice) / tamaño de la mano.
  // Con el pulgar recogido sobre el puño ≈ 0,4–0,6; separado ≈ 0,8–1.
  thumb: { foldOn: 0.75, foldOff: 0.85 },
  // "Dedos hacia arriba": componente vertical del vector muñeca→MCP del corazón en la
  // imagen (1 = vertical hacia arriba, 0 = horizontal). 0,6 ≈ hasta unos 53° de inclinación.
  fingersUpMin: 0.6,
  hold: {
    staticMs: 500, // gestos estáticos que no fijan su holdMs
  },
  cooldownMs: 800, // tras cada gesto se ignoran los demás durante 0,8 s
  // Al mover la mano rápido, el desenfoque hace que MediaPipe pierda los dedos durante
  // unos fotogramas y la postura deja de reconocerse. La trayectoria no se borra hasta
  // que la postura falta más de gapMs: así un gesto rápido no se corta a medias.
  gapMs: 250,
};

// "Sin defensas" = solo los gestos (para enseñar el problema de Midas).
export const VERSIONS = {
  final: { hold: true, hysteresis: true, cooldown: true, feedback: true },
  sinDefensas: { hold: false, hysteresis: false, cooldown: false, feedback: false },
};

// ---------------------------------------------------------------------------
// 3. Medidas sobre los puntos
// ---------------------------------------------------------------------------
export function dist3(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
}

// Tamaño de la mano: muñeca → MCP del corazón (0→9), en metros (world)
export function handSize(world) {
  return dist3(world[LM.WRIST], world[LM.MIDDLE_MCP]);
}

// Tamaño de la mano en la imagen, en unidades de alto de imagen.
// x está normalizada por el ancho e y por el alto: x * aspect las pone en la misma escala.
export function handSize2D(landmarks, aspect) {
  const a = landmarks[LM.WRIST];
  const b = landmarks[LM.MIDDLE_MCP];
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y);
}

// Cociente punta/PIP respecto a la muñeca: > 1 extendido, < 1 doblado
export function fingerRatio(world, tip, pip) {
  const wrist = world[LM.WRIST];
  return dist3(world[tip], wrist) / dist3(world[pip], wrist);
}

// El pulgar se dobla hacia la palma, no hacia la muñeca: comparar su punta con la
// muñeca como en los otros dedos no distingue bien. Medimos lo cerca que queda de
// la base del índice, relativo al tamaño de la mano.
export function thumbRatio(world) {
  return dist3(world[LM.THUMB_TIP], world[LM.INDEX_MCP]) / handSize(world);
}

// Normal de la palma: producto vectorial (muñeca→MCP índice) × (muñeca→MCP meñique).
// Devuelve el vector unitario.
export function palmNormal(world) {
  const w = world[LM.WRIST];
  const a = sub(world[LM.INDEX_MCP], w);
  const b = sub(world[LM.PINKY_MCP], w);
  const n = { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
  const len = Math.hypot(n.x, n.y, n.z) || 1;
  return { x: n.x / len, y: n.y / len, z: n.z / len };
}

// > 0 si la palma mira a la cámara (1 = de frente), < 0 si se ve el dorso.
// Con la imagen sin voltear, en la mano IZQUIERDA con la palma a la cámara el índice
// queda a la izquierda del meñique en la imagen, y el producto da z > 0; en la
// DERECHA es al revés. Por eso el signo depende de la mano.
// ⚠ Comprobado con geometría y tests; verificadlo con vuestra cámara antes de fiarse del umbral.
export function palmFacing(world, handName) {
  const nz = palmNormal(world).z;
  return handName === "Left" ? nz : -nz;
}

// Componente "hacia arriba" del vector muñeca→MCP del corazón en la imagen
export function fingersUp(landmarks, aspect) {
  const a = landmarks[LM.WRIST];
  const b = landmarks[LM.MIDDLE_MCP];
  const dx = (b.x - a.x) * aspect;
  const dy = b.y - a.y;
  return -dy / (Math.hypot(dx, dy) || 1);
}

// Dirección de la mano en la imagen: vector unitario muñeca → MCP del corazón
// (x escalada por aspect). (0, -1) = dedos hacia arriba; (±1, 0) = mano horizontal.
export function handDirection(landmarks, aspect) {
  const a = landmarks[LM.WRIST];
  const b = landmarks[LM.MIDDLE_MCP];
  const dx = (b.x - a.x) * aspect;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
}

// Distancia en la imagen entre dos puntos, en unidades de alto (x escalada por aspect)
export function imageDistance(a, b, aspect) {
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y);
}

// Distancia en la imagen de un punto p al segmento a–b
export function pointSegmentDistance(p, a, b, aspect) {
  const ax = a.x * aspect, bx = b.x * aspect, px = p.x * aspect;
  const vx = bx - ax, vy = b.y - a.y;
  const len2 = vx * vx + vy * vy || 1;
  const u = Math.max(0, Math.min(1, ((px - ax) * vx + (p.y - a.y) * vy) / len2));
  return Math.hypot(px - (ax + u * vx), p.y - (a.y + u * vy));
}

function sub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: (a.z ?? 0) - (b.z ?? 0) };
}

// ---------------------------------------------------------------------------
// 4. Histéresis: un umbral para entrar en un estado y otro para salir
// ---------------------------------------------------------------------------
export class Hysteresis {
  // above = true: el estado se activa cuando el valor SUPERA "on" y se desactiva al
  // bajar de "off" (on > off). above = false: al revés (on < off).
  constructor({ on, off, above }) {
    Object.assign(this, { on, off, above, state: false });
  }
  update(value, enabled = true) {
    if (!enabled) {
      // Sin histéresis: un solo umbral, el punto medio
      const mid = (this.on + this.off) / 2;
      this.state = this.above ? value > mid : value < mid;
    } else if (this.above) {
      if (!this.state && value > this.on) this.state = true;
      else if (this.state && value < this.off) this.state = false;
    } else {
      if (!this.state && value < this.on) this.state = true;
      else if (this.state && value > this.off) this.state = false;
    }
    return this.state;
  }
  reset() {
    this.state = false;
  }
}

// ---------------------------------------------------------------------------
// 5. Forma de una mano: qué dedos están extendidos o doblados y qué postura es
// ---------------------------------------------------------------------------
export class HandShape {
  constructor(name, params = DEFAULTS) {
    this.name = name;
    const f = params.fingers;
    this.ext = {};
    this.fold = {};
    for (const finger of Object.keys(FINGERS)) {
      this.ext[finger] = new Hysteresis({ on: f.extOn, off: f.extOff, above: true });
      this.fold[finger] = new Hysteresis({ on: f.foldOn, off: f.foldOff, above: false });
    }
    this.thumbFold = new Hysteresis({ on: params.thumb.foldOn, off: params.thumb.foldOff, above: false });
    this.params = params;
  }

  reset() {
    for (const h of [...Object.values(this.ext), ...Object.values(this.fold), this.thumbFold]) h.reset();
  }

  // hand = { landmarks, world } de findHand(); devuelve un resumen del fotograma
  update(hand, aspect, hysteresis = true) {
    const { landmarks, world } = hand;
    const ratios = {};
    const ext = {};
    const fold = {};
    for (const [finger, [tip, pip]] of Object.entries(FINGERS)) {
      ratios[finger] = fingerRatio(world, tip, pip);
      ext[finger] = this.ext[finger].update(ratios[finger], hysteresis);
      fold[finger] = this.fold[finger].update(ratios[finger], hysteresis);
    }
    const thumb = thumbRatio(world);
    const thumbFolded = this.thumbFold.update(thumb, hysteresis);
    const up = fingersUp(landmarks, aspect);
    const facing = palmFacing(world, this.name);
    const all = (obj) => Object.values(obj).every(Boolean);

    let pose = "none";
    if (all(ext) && up >= this.params.fingersUpMin) pose = "open";
    else if (all(fold) && thumbFolded) pose = "fist";
    else if (ext.index && fold.middle && fold.ring && fold.pinky) pose = "point";

    return {
      pose,
      allExt: all(ext),
      dir: handDirection(landmarks, aspect),
      aspect,
      ext,
      fold,
      ratios,
      thumb,
      thumbFolded,
      up,
      facing,
      wrist: landmarks[LM.WRIST],
      size2d: handSize2D(landmarks, aspect),
      landmarks,
      world,
    };
  }
}

// ¿Se tocan las dos manos? (algún punto clave de una a menos de maxSizes tamaños de
// mano de algún punto de la otra). Se usa para que colocar las manos en T o en X no cuente
// como un saludo. No basta con mirar las muñecas: en la T se tocan las puntas de los dedos
// y las muñecas quedan lejos.
const CONTACT_POINTS = [0, 4, 5, 8, 9, 12, 13, 16, 17, 20];

export function handsTogether(R, L, maxSizes = 0.6) {
  if (!R || !L) return false;
  const size = (R.size2d + L.size2d) / 2 || 1;
  let min = Infinity;
  for (const i of CONTACT_POINTS) {
    for (const j of CONTACT_POINTS) {
      min = Math.min(min, imageDistance(R.landmarks[i], L.landmarks[j], R.aspect));
    }
  }
  return min / size < maxSizes;
}

// ---------------------------------------------------------------------------
// 6. Trayectorias: posiciones de los últimos milisegundos
// ---------------------------------------------------------------------------
export class Track {
  constructor(maxMs = 1500) {
    this.maxMs = maxMs;
    this.points = [];
  }
  push(t, x, y, size) {
    this.points.push({ t, x, y, size });
    while (this.points.length && t - this.points[0].t > this.maxMs) this.points.shift();
  }
  clear() {
    this.points = [];
  }
}

// ---------------------------------------------------------------------------
// 7. El reconocedor: gestos + defensas contra el problema de Midas
// ---------------------------------------------------------------------------
// customGestures: [{ name, holdMs, test }] si es estático; [{ name, pose, motion }] si lleva movimiento
//   test(R, L) → ¿están las manos en la postura?
//   pose(H, other) → ¿cuenta esta mano para la trayectoria?  motion(track, t, aspect) → { turns, progress, since }
// update() devuelve { actions: [{ name, latencyMs }], feedback: [{ hand, progress, name }] }.
// latencyMs: tiempo desde que empezó el gesto hasta que se reconoce.
export class GestureController {
  constructor({ defenses = VERSIONS.final, params = {}, customGestures = [] } = {}) {
    this.params = mergeDeep(structuredClone(DEFAULTS), params);
    this.shapes = { Right: new HandShape("Right", this.params), Left: new HandShape("Left", this.params) };
    this.customGestures = customGestures;
    this.setDefenses(defenses);
  }

  setDefenses(defenses) {
    this.defenses = { ...defenses };
    this.reset();
  }

  reset() {
    this.cooldownUntil = -Infinity;
    this.statics = {}; // estado de cada gesto: { since, fired }
    this.tracks = {}; // trayectoria de cada gesto con movimiento y mano: { track, lostAt }
    this.shapes.Right.reset();
    this.shapes.Left.reset();
  }

  // right/left: { landmarks, world } o null. t: ms (performance.now()). aspect: ancho/alto.
  update({ right, left, t, aspect = 4 / 3 }) {
    const p = this.params;
    const d = this.defenses;
    const actions = [];
    const feedback = []; // anillos de progreso para dibujar

    const R = right ? this.shapes.Right.update(right, aspect, d.hysteresis) : null;
    const L = left ? this.shapes.Left.update(left, aspect, d.hysteresis) : null;
    if (!right) this.shapes.Right.reset();
    if (!left) this.shapes.Left.reset();

    for (const g of this.customGestures) {
      const canAct = !d.cooldown || t >= this.cooldownUntil;
      const st = g.motion
        ? this.#motion(g, R, L, t, aspect, canAct)
        : this.#static(g.name, Boolean(g.test(R, L)), d.hold ? g.holdMs ?? p.hold.staticMs : 0, t, canAct);
      if (st.fire) {
        actions.push({ name: g.name, latencyMs: st.latencyMs });
        if (d.cooldown) this.cooldownUntil = t + p.cooldownMs;
      }
      if (st.progress !== null && d.feedback && canAct) feedback.push({ hand: st.hand ?? R ?? L, progress: st.progress, name: g.name });
    }
    return { actions, feedback };
  }

  // Sigue la base del dedo corazón mientras se cumple la postura; si la postura falta, espera
  // gapMs antes de borrar la trayectoria (tolerancia a fotogramas perdidos por el desenfoque).
  #follow(key, hand, t) {
    const s = (this.tracks[key] ??= { track: new Track(), lostAt: null });
    if (hand) {
      s.lostAt = null;
      const { x, y } = hand.landmarks[LM.MIDDLE_MCP];
      s.track.push(t, x, y, hand.size2d);
    } else {
      s.lostAt ??= t;
      if (t - s.lostAt > this.params.gapMs) s.track.clear();
    }
    return s.track;
  }

  // Gesto con movimiento: no lleva hold, el propio movimiento ya dura. Se dispara una vez y no se
  // rearma hasta que la mano deja de oscilar (turns = 0): seguir saludando no repite la frase.
  #motion(g, R, L, t, aspect, canAct) {
    const s = (this.statics[g.name] ??= { fired: false });
    const together = handsTogether(R, L);
    const [a, b] = [[R, L, "R"], [L, R, "L"]].map(([hand, other, side]) => {
      const present = hand && !together && g.pose(hand, other);
      return { hand, ...g.motion(this.#follow(`${g.name}${side}`, present ? hand : null, t), t, aspect) };
    });
    const m = b.turns > a.turns ? b : a;
    if (!m.turns) s.fired = false;
    // Sin la mano delante no se dispara, aunque la trayectoria siga viva durante gapMs
    if (!m.hand || !m.turns || s.fired || !canAct) return { fire: false, progress: null };
    if (m.progress < 1) return { fire: false, progress: m.progress, hand: m.hand };
    s.fired = true;
    return { fire: true, latencyMs: t - m.since, progress: null };
  }

  // Gesto estático con tiempo de mantenimiento ("varios fotogramas") y disparo único:
  // se dispara una vez al completar holdMs y no vuelve a dispararse hasta que la
  // postura se suelta más de gapMs (rearme): perder una mano un fotograma no reinicia ni repite.
  // Sin la defensa, holdMs = 0: primer fotograma y sin tolerancia.
  #static(name, present, holdMs, t, canAct) {
    const s = (this.statics[name] ??= { since: null, fired: false, lostAt: null });
    if (!present) {
      s.lostAt ??= t;
      if (!this.defenses.hold || t - s.lostAt > this.params.gapMs) {
        s.since = null;
        s.fired = false;
      }
      return { fire: false, progress: null };
    }
    s.lostAt = null;
    if (!canAct) {
      s.since = null; // el tiempo de mantener no cuenta durante el cooldown
      return { fire: false, progress: null };
    }
    s.since ??= t;
    const progress = holdMs > 0 ? Math.min(1, (t - s.since) / holdMs) : 1;
    if (!s.fired && progress >= 1) {
      s.fired = true;
      return { fire: true, latencyMs: t - s.since, progress: null };
    }
    return { fire: false, progress: s.fired ? null : progress };
  }
}

// ---------------------------------------------------------------------------
// 8. Gestos propios de la P2 (elegidos en la mini elicitación; no son BSL)
// ---------------------------------------------------------------------------
// Ambos son de dos manos y no dependen de qué mano MediaPipe etiqueta como izquierda
// o derecha: se prueban las dos combinaciones.

// DESCANSO · "T" (tiempo muerto): una mano horizontal y la otra vertical, con la punta
// de los dedos de la vertical tocando la horizontal.
export const TIMEOUT = {
  horizontalMax: 0.45, // |componente vertical| ≤ 0,45 → como mucho ~27° de inclinación
  verticalMin: 0.75, // componente hacia arriba ≥ 0,75 → al menos ~49° sobre la horizontal
  touchMax: 0.6, // punta del corazón a ≤ 0,6 tamaños de mano de la mano horizontal
};

export function isTimeOut(R, L, p = TIMEOUT) {
  if (!R || !L || !R.allExt || !L.allExt) return false;
  for (const [h, v] of [[R, L], [L, R]]) {
    if (Math.abs(h.dir.y) > p.horizontalMax || -v.dir.y < p.verticalMin) continue;
    const tip = v.landmarks[LM.MIDDLE_TIP];
    const d = pointSegmentDistance(tip, h.landmarks[LM.WRIST], h.landmarks[LM.MIDDLE_TIP], h.aspect);
    if (d / h.size2d <= p.touchMax) return true;
  }
  return false;
}

// SILENCIO · "X": las dos manos abiertas, muñecas juntas y dedos inclinados hacia
// lados opuestos (las puntas se separan mucho más que las muñecas).
export const CROSS = {
  tiltMin: 0.35, // componente horizontal de la dirección ≥ 0,35 → inclinadas ≥ ~20°
  upMin: 0.3, // y apuntando hacia arriba
  wristsMax: 1.0, // muñecas a ≤ 1 tamaño de mano
  spreadMin: 1.0, // las puntas, al menos 1 tamaño de mano más separadas que las muñecas
};

export function isCrossed(R, L, p = CROSS) {
  if (!R || !L || !R.allExt || !L.allExt) return false;
  if (-R.dir.y < p.upMin || -L.dir.y < p.upMin) return false;
  if (Math.abs(R.dir.x) < p.tiltMin || Math.abs(L.dir.x) < p.tiltMin) return false;
  if (Math.sign(R.dir.x) === Math.sign(L.dir.x)) return false;
  const size = (R.size2d + L.size2d) / 2;
  const wrists = imageDistance(R.wrist, L.wrist, R.aspect) / size;
  const tips = imageDistance(R.landmarks[LM.MIDDLE_TIP], L.landmarks[LM.MIDDLE_TIP], R.aspect) / size;
  return wrists <= p.wristsMax && tips - wrists >= p.spreadMin;
}

// ---------------------------------------------------------------------------
// 9. Signos de la BSL (british-sign.co.uk). Umbrales iniciales: calibrar con la cámara.
// ---------------------------------------------------------------------------
// HELLO: mano abierta junto a la cabeza, moviéndose de lado a lado. Sin puntos de la cara,
// «junto a la cabeza» se aproxima por «parte alta de la imagen».
export const WAVE = {
  palmFacingMin: 0.5, // palma hacia la cámara (componente z de su normal)
  wristMaxY: 0.55, // la muñeca, en la parte alta de la imagen (0 = arriba, 1 = abajo)
  windowMs: 1200, // la oscilación se mide en los últimos 1,2 s
  minTurns: 2, // cambios de sentido
  minSwing: 0.3, // cada tramo, al menos 0,3 tamaños de mano en horizontal
};

// Una sola mano: gesticular con las dos manos abiertas no es saludar
export function isWavePose(H, other, p = WAVE) {
  return H.pose === "open" && H.facing >= p.palmFacingMin && H.wrist.y <= p.wristMaxY && other?.pose !== "open";
}

// Cambios de sentido horizontales de la trayectoria. Un tramo solo cuenta si recorre minSwing:
// así el temblor de la mano no suma. since: cuándo empezó el primer tramo.
export function waveMotion(track, t, aspect, p = WAVE) {
  const pts = track.points.filter((q) => t - q.t <= p.windowMs);
  if (!pts.length) return { turns: 0, progress: 0, since: null };
  const min = (p.minSwing * pts.reduce((s, q) => s + q.size, 0)) / pts.length / aspect; // en unidades de x
  let lo = pts[0];
  let hi = pts[0];
  let dir = 0; // 0 = todavía ningún tramo; ±1 = sentido del tramo en curso
  let turns = 0;
  let since = null;
  for (const q of pts) {
    if (q.x < lo.x) lo = q;
    if (q.x > hi.x) hi = q;
    if (dir <= 0 && q.x - lo.x >= min) {
      if (dir) turns++;
      since ??= lo.t;
      dir = 1;
      hi = q;
    } else if (dir >= 0 && hi.x - q.x >= min) {
      if (dir) turns++;
      since ??= hi.t;
      dir = -1;
      lo = q;
    }
  }
  return { turns, progress: Math.min(1, turns / p.minTurns), since };
}

// Pulgar arriba: los cuatro dedos doblados y la punta del pulgar claramente por encima de todos ellos.
// En coordenadas world, para que no dependa de que la mano apunte de lado o hacia la cámara.
export const THUMB_UP = {
  riseMin: 0.3, // la punta sobresale al menos 0,3 tamaños de mano
};

export function isThumbUp(H, p = THUMB_UP) {
  if (!H || !Object.values(H.fold).every(Boolean)) return false;
  const top = Math.min(...H.world.slice(LM.INDEX_MCP).map((q) => q.y)); // y crece hacia abajo
  return (top - H.world[LM.THUMB_TIP].y) / handSize(H.world) >= p.riseMin;
}

// GOOD: pulgar arriba con UNA mano (en BSL también vale con dos, pero eso aquí es FINISH)
export const isGood = (R, L) => isThumbUp(R) !== isThumbUp(L);

// FINISH: los dos pulgares arriba
export const isFinish = (R, L) => isThumbUp(R) && isThumbUp(L);

// BAD: puño con el meñique hacia arriba. Al anular solo se le pide no estar extendido: sube con el meñique.
export const LITTLE_UP = {
  upMin: 0.6, // componente vertical de la dirección del meñique ≥ 0,6 → hasta ~53° de inclinación
};

export function isLittleUp(H, p = LITTLE_UP) {
  if (!H || !H.fold.index || !H.fold.middle || H.ext.ring || !H.ext.pinky || !H.thumbFolded) return false;
  const base = H.world[LM.PINKY_MCP];
  const tip = H.world[LM.PINKY_TIP];
  return (base.y - tip.y) / (dist3(base, tip) || 1) >= p.upMin;
}

export const isBad = (R, L) => isLittleUp(R) || isLittleUp(L);

// ---------------------------------------------------------------------------
// 10. Del resultado de MediaPipe a { right, left }
// ---------------------------------------------------------------------------
// A veces etiqueta las dos manos igual (p. ej. con dos puños): entonces se reparten por posición, para no
// perder una y confundir FINISH con GOOD. Sin espejo, la mano derecha de la persona queda a la izquierda (x menor).
export function assignHands({ landmarks, worldLandmarks, handedness }) {
  const hands = landmarks.map((points, i) => ({ landmarks: points, world: worldLandmarks[i], name: handedness[i][0].categoryName }));
  if (hands.length === 2 && hands[0].name === hands[1].name) {
    hands.sort((a, b) => a.landmarks[LM.WRIST].x - b.landmarks[LM.WRIST].x);
    return { right: hands[0], left: hands[1] };
  }
  const find = (name) => hands.find((h) => h.name === name) ?? null;
  return { right: find("Right"), left: find("Left") };
}

function mergeDeep(target, source) {
  for (const [k, v] of Object.entries(source ?? {})) {
    if (v && typeof v === "object" && !Array.isArray(v)) target[k] = mergeDeep(target[k] ?? {}, v);
    else target[k] = v;
  }
  return target;
}
