#!/bin/sh
# demo.sh — Arranca server.mjs con el cortafuegos de macOS abierto para node SOLO mientras dura la demo.
#
# Uso:  ./demo.sh          (pide la contraseña de administrador una vez)
# Al parar con Ctrl+C, al cerrar la terminal o si el servidor falla, vuelve a bloquear node.
# Si el Mac se apaga de golpe, la regla se queda hasta la próxima vez que se ejecute este script.
#
# shortcut: al terminar SIEMPRE quita la regla de node, aunque ya la tuvieras permitida de antes.
set -eu

FW=/usr/libexec/ApplicationFirewall/socketfilterfw

# El script se vuelve a lanzar como root, pasándole la ruta real de node: con sudo, el PATH
# puede no incluir Homebrew. Así la limpieza final no vuelve a pedir la contraseña.
if [ "$(id -u)" -ne 0 ]; then
  NODE=$(realpath "$(command -v node)")
  exec sudo "$0" "$NODE"
fi

NODE=${1:?falta la ruta de node}
USER_NAME=${SUDO_USER:?ejecuta ./demo.sh sin sudo}
cd "$(dirname "$0")"

close() {
  "$FW" --remove "$NODE" >/dev/null 2>&1 || true
  echo "Cortafuegos: node vuelve a estar bloqueado."
}
trap close EXIT
trap 'exit 130' INT TERM HUP

"$FW" --add "$NODE" >/dev/null
"$FW" --unblockapp "$NODE" >/dev/null
echo "Cortafuegos: node permitido mientras dure la demo ($NODE)."

# El servidor corre como tu usuario, no como root
sudo -u "$USER_NAME" "$NODE" server.mjs
