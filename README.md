# Signos de aula a voz · Equipo 9

> **ESQUELETO.** Los dos signos son provisionales (gestos de la P2, no LSE). Estado, dueños y lo que falta:
> [`PLAN_DE_TRABAJO.md`, §0](PLAN_DE_TRABAJO.md).

Un profesor sordo de inglés hace un signo; el navegador lo reconoce con la cámara y lo dice en voz alta, en inglés, al alumnado.
Al profesor le avisa con vibración en su móvil y con un destello en el portátil.

```sh
./demo.sh               # en el Mac, con el móvil: abre el cortafuegos para node solo mientras corre
node server.mjs          # en el Mac, sin móvil (Node ≥ 18, sin npm install)
# Mac:    http://localhost:8000
# Móvil:  la URL «Móvil (mismo hotspot)» que imprime el servidor, con el Mac en el hotspot del móvil
node --test tests/       # tests
```
