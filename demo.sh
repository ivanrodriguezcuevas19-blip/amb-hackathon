#!/bin/sh
# demo.sh — Arranca server.mjs con el cortafuegos de macOS abierto para node SOLO mientras dura la demo.
#
# Uso:  ./demo.sh          (sin sudo: el script lo pide una vez)
# Al parar con Ctrl+C, al cerrar la terminal o si el servidor falla, vuelve a bloquear node.
# Si node ya estaba permitido antes de la demo, se respeta y no se quita.
# Si el Mac se apaga en mitad de la demo, la regla se quita la próxima vez que se ejecute este script.
set -eu

FW=/usr/libexec/ApplicationFirewall/socketfilterfw
cd "$(dirname "$0")"
MARK=.tmp/demo-firewall # existe mientras la regla la puso este script

# 1. Como tu usuario: localizar node y volver a lanzarse como root. Root hace falta para el cortafuegos
#    y para quitar la regla al final sin volver a pedir la contraseña (p. ej. al cerrar la terminal).
if [ "$(id -u)" -ne 0 ]; then
  NODE_CMD=$(command -v node || true)
  [ -x "$NODE_CMD" ] || { echo "No encuentro node. Instálalo (Node ≥ 18) y vuelve a probar." >&2; exit 1; }
  exec sudo "$0" "$(realpath "$NODE_CMD")"
fi

# 2. Como root
[ -n "${SUDO_USER:-}" ] && [ "$#" -eq 1 ] || { echo "Ejecuta ./demo.sh sin sudo." >&2; exit 1; }
NODE=$1
case "$NODE" in */node) ;; *) echo "Ruta de node no válida: $NODE" >&2; exit 1 ;; esac
[ -f "$NODE" ] && [ -x "$NODE" ] || { echo "Ruta de node no válida: $NODE" >&2; exit 1; }

# ¿Ya estaba permitido? Si lo está y no hay marca nuestra, es una regla tuya: no se toca.
OWN=1
if "$FW" --listapps | grep -qF "$NODE" && [ ! -e "$MARK" ]; then OWN=0; fi

PID=
close() {
  [ -n "$PID" ] && kill "$PID" 2>/dev/null && wait "$PID" 2>/dev/null || true
  if [ "$OWN" -eq 1 ]; then
    "$FW" --remove "$NODE" >/dev/null 2>&1 || true
    rm -f "$MARK"
    echo "Cortafuegos: node vuelve a estar bloqueado." || true
  fi
}
trap close EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

if [ "$OWN" -eq 1 ]; then
  sudo -u "$SUDO_USER" mkdir -p .tmp # como tu usuario: .tmp/ no debe quedar con dueño root
  sudo -u "$SUDO_USER" touch "$MARK"
  "$FW" --add "$NODE" >/dev/null
  "$FW" --unblockapp "$NODE" >/dev/null
  echo "Cortafuegos: node permitido mientras dure la demo ($NODE)."
else
  echo "Cortafuegos: node ya estaba permitido antes; se deja como estaba."
fi

# 3. El servidor corre como tu usuario, en segundo plano: así `wait` se interrumpe con Ctrl+C o al
#    cerrar la terminal y la limpieza se hace en el momento, sin esperar a que node termine solo.
sudo -u "$SUDO_USER" "$NODE" server.mjs &
PID=$!
wait "$PID"
