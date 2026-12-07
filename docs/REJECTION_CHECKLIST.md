# Checklist de Rechazo (`docs/REJECTION_CHECKLIST.md`)

- [x] `--nodedir=$ANDROID_NDK_HOME` eliminado en `docs/NATIVE_BINARIES.md` y `docs/BUILD_LOG.md` (nota agregada para headers de `nodejs-mobile` si hiciera falta).
- [x] `gopls` marcado como **OPCIONAL** con comando `go build -o ...` en `docs/NATIVE_BINARIES.md`.
- [x] Hashes SHA-256 marcados como **"calcular en host"** con comandos `sha256sum` listos.
- [x] `docs/EXECUTE.md` generado con las 7 secciones obligatorias y `# PROMPT DE ITERACIÓN`.
- [x] `ENTREGA.md` en la raíz con **"Listo para ejecutar: SÍ"**.
- [x] Cero placeholders / `TODO`s en el código fuente (solo plantillas de salida en `docs/BUILD_LOG.md` y `docs/ACCEPTANCE.md`).
- [x] Coherencia cruzada verificada: 24 hooks, 21 endpoints HTTP/SSE, 12 eventos SSE, 7 tablas SQLite + índices y 10 tools built-in.
- [x] `build.sh` con `set -euo pipefail`, validación de precondiciones con `exit 1`, keystore automático y verificación final de firma y `.so`.
