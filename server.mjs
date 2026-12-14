// server.mjs — Sirve la app en el Mac y reenvía los avisos al móvil del profesor. Node ≥ 18, sin dependencias.
//
// Uso:  node server.mjs        (puerto 8000; otro: PORT=8080 node server.mjs)
//   - En el Mac:  http://localhost:8000          (localhost es contexto seguro: cámara y micro funcionan)
//   - En el S24:  http://IP-del-Mac:8000/movil.html   (el Mac conectado al hotspot del S24)
//
// Rutas:
//   GET  /eventos  → Server-Sent Events para movil.html (cada aviso es un evento "aviso" con JSON)
//   POST /aviso    → solo desde el propio Mac; reenvía el JSON a todos los móviles → { moviles }
//   GET  /estado   → { moviles }: cuántos móviles están escuchando (para mostrar «móvil desconectado»)
//   GET  /<fichero>→ ficheros estáticos de esta carpeta (sin ficheros ocultos ni fuera de la carpeta)
import http from "node:http";
import os from "node:os";
import { readFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
};
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const MAX_BODY = 4096;
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export function createServer({ root = ROOT, keepAliveMs = 15000 } = {}) {
  const phones = new Set();

  const json = (res, status, data) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(data));
  };

  function events(req, res) {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
    res.write("retry: 1000\n\n"); // si se corta, el móvil se reconecta al segundo
    phones.add(res);
    // Comentario periódico para que el hotspot o el navegador no cierren la conexión inactiva
    const ping = setInterval(() => res.write(": ping\n\n"), keepAliveMs);
    res.on("close", () => {
      clearInterval(ping);
      phones.delete(res);
    });
  }

  function alert(req, res) {
    // Solo la app del propio Mac puede hacer vibrar el móvil, no cualquiera del hotspot
    if (!LOOPBACK.has(req.socket.remoteAddress)) return json(res, 403, { error: "solo desde este equipo" });
    // Contra DNS rebinding: una web externa que resuelva a 127.0.0.1 llega con su propio Host
    if (!LOCAL_HOST.test(req.headers.host ?? "")) return json(res, 403, { error: "Host no válido" });
    // Exigir JSON obliga a otras webs abiertas en el Mac a pasar por CORS (que no permitimos)
    if (!req.headers["content-type"]?.startsWith("application/json")) return json(res, 415, { error: "JSON" });
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > MAX_BODY) req.destroy();
    });
    req.on("end", () => {
      let data;
      try {
        data = JSON.parse(body);
      } catch {
        return json(res, 400, { error: "JSON no válido" });
      }
      for (const phone of phones) phone.write(`event: aviso\ndata: ${JSON.stringify(data)}\n\n`);
      json(res, 200, { moviles: phones.size });
    });
  }

  async function file(req, res) {
    let path;
    try {
      path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    } catch {
      return json(res, 400, { error: "ruta no válida" });
    }
    if (path === "/") path = "/index.html";
    const full = resolve(join(root, path));
    const type = TYPES[extname(full)];
    const hidden = path.split("/").some((part) => part.startsWith("."));
    if (!full.startsWith(resolve(root) + sep) || hidden || !type) return json(res, 404, { error: "no existe" });
    try {
      const content = await readFile(full);
      res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" });
      res.end(content);
    } catch {
      json(res, 404, { error: "no existe" });
    }
  }

  const server = http.createServer((req, res) => {
    let pathname;
    try {
      pathname = new URL(req.url, "http://x").pathname;
    } catch {
      return json(res, 400, { error: "URL no válida" }); // sin esto, una URL rara tumba el servidor
    }
    if (req.method === "GET" && pathname === "/eventos") return events(req, res);
    if (req.method === "POST" && pathname === "/aviso") return alert(req, res);
    if (req.method === "GET" && pathname === "/estado") return json(res, 200, { moviles: phones.size });
    if (req.method === "GET") return file(req, res);
    json(res, 405, { error: "método no permitido" });
  });
  server.phones = phones;
  return server;
}

// IPs de este equipo en la red local (la del hotspot es la que hay que abrir en el móvil)
function lanAddresses() {
  return Object.entries(os.networkInterfaces()).flatMap(([name, addrs]) =>
    addrs.filter((a) => a.family === "IPv4" && !a.internal).map((a) => ({ name, ip: a.address })),
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 8000;
  const server = createServer();
  // Cada petición que llega de fuera del Mac (el móvil). Si el móvil «se queda cargando» y aquí no sale
  // nada, la petición no llega: cortafuegos de macOS, IP equivocada o el Mac no está en el hotspot.
  server.on("request", (req) => {
    if (!LOOPBACK.has(req.socket.remoteAddress)) console.log(`← ${req.socket.remoteAddress} ${req.method} ${req.url}`);
  });
  server.listen(port, "0.0.0.0", () => {
    console.log(`App (en este Mac):  http://localhost:${port}`);
    const lan = lanAddresses();
    for (const { name, ip } of lan) console.log(`Móvil (mismo hotspot), interfaz ${name}: http://${ip}:${port}/movil.html`);
    if (!lan.length) console.log("Sin red local: conecta el Mac al hotspot del móvil.");
    console.log("Si el móvil se queda cargando: arranca con ./demo.sh (cortafuegos de macOS). Más en PLAN_DE_TRABAJO.md §0.2.");
  });
}
