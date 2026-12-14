// Tests de server.mjs:  node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createServer } from "../server.mjs";

async function start(options) {
  const server = createServer(options);
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

// Abre /eventos como lo haría movil.html y resuelve con el primer evento "aviso"
function listen(base) {
  let req;
  const first = new Promise((resolve, reject) => {
    req = http.get(`${base}/eventos`, (res) => {
      let buf = "";
      res.on("data", (chunk) => {
        buf += chunk;
        const m = buf.match(/event: aviso\ndata: (.*)\n\n/);
        if (m) resolve(JSON.parse(m[1]));
      });
    });
    req.on("error", reject);
  });
  return { first, close: () => req.destroy() };
}

const until = async (cond) => {
  for (let i = 0; i < 100 && !cond(); i++) await new Promise((r) => setTimeout(r, 10));
};

test("un aviso enviado desde el Mac llega al móvil y se cuenta", async () => {
  const { server, base } = await start();
  const phone = listen(base);
  await until(() => server.phones.size === 1);
  assert.deepEqual(await (await fetch(`${base}/estado`)).json(), { moviles: 1 });

  const aviso = { kind: "hablando", text: "Silencio", vibrate: [200] };
  const res = await fetch(`${base}/aviso`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(aviso),
  });
  assert.deepEqual(await res.json(), { moviles: 1 });
  assert.deepEqual(await phone.first, aviso);

  phone.close();
  await until(() => server.phones.size === 0);
  assert.equal(server.phones.size, 0);
  server.close();
});

test("aviso sin JSON → 415; JSON roto → 400", async () => {
  const { server, base } = await start();
  const post = (body, type) => fetch(`${base}/aviso`, { method: "POST", headers: { "Content-Type": type }, body });
  assert.equal((await post("hola", "text/plain")).status, 415);
  assert.equal((await post("{roto", "application/json")).status, 400);
  server.close();
});

test("DNS rebinding: un aviso con un Host que no es localhost → 403", async () => {
  const { server, base } = await start();
  const status = await new Promise((resolve) => {
    const req = http.request(`${base}/aviso`, {
      method: "POST",
      headers: { Host: "atacante.example:8000", "Content-Type": "application/json" },
    }, (res) => resolve(res.statusCode));
    req.end("{}");
  });
  assert.equal(status, 403);
  server.close();
});

test("una URL malformada no tumba el servidor", async () => {
  const { server, base } = await start();
  const { port } = server.address();
  const raw = await new Promise((resolve) => {
    const sock = net.connect(port, "127.0.0.1", () => sock.end("GET http://[mal HTTP/1.1\r\nHost: localhost\r\n\r\n"));
    let out = "";
    sock.on("data", (d) => (out += d));
    sock.on("close", () => resolve(out));
  });
  assert.match(raw, /^HTTP\/1\.1 400[\s\S]*URL no válida/); // la responde server.mjs, no Node
  assert.equal((await fetch(`${base}/estado`)).status, 200); // sigue vivo
  server.close();
});

test("sirve la app pero no ficheros ocultos ni de fuera de la carpeta", async () => {
  const { server, base } = await start();
  const index = await fetch(`${base}/`);
  assert.equal(index.status, 200);
  assert.match(index.headers.get("content-type"), /text\/html/);
  for (const path of ["/%2e%2e/%2e%2e/etc/passwd", "/.git/config", "/PLAN_DE_TRABAJO.md"]) {
    assert.equal((await fetch(base + path)).status, 404, path);
  }
  server.close();
});

test("sirve las ilustraciones de los signos (.png, .jpeg y .webp) con su tipo; si faltan, 404", async () => {
  const root = mkdtempSync(join(os.tmpdir(), "signos-")); // signos/ no está en git
  const { server, base } = await start({ root });
  for (const type of ["png", "jpeg", "webp"]) {
    writeFileSync(join(root, `x.${type}`), "x");
    const res = await fetch(`${base}/x.${type}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), `image/${type}`);
  }
  assert.equal((await fetch(`${base}/no-esta.png`)).status, 404);
  server.close();
  rmSync(root, { recursive: true });
});
