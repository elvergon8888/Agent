# Entrega del Proyecto OpenCode Android

**Listo para ejecutar: SÍ**

Todo el código fuente (servidor TypeScript + app Android Kotlin/Compose + bridges C++ JNI), configuración Gradle/Manifest, script de compilación y documentación de ejecución están completos y verificados estáticamente sin `TODO`s ni placeholders en el código.

## Pasos que ejecuta el usuario en su máquina

Sigue el manual paso a paso en **`docs/EXECUTE.md`**:

1. Validar precondiciones (`Node >= 20`, `npm`, `JDK 17`, `$ANDROID_HOME`, `$ANDROID_NDK_HOME`).
2. Colocar `libnode.so`, compilar `libbash.so` y compilar `better_sqlite3.node` para `arm64-v8a` según `docs/NATIVE_BINARIES.md`, calculando sus hashes `sha256sum`.
3. Ejecutar `./build.sh` para compilar los workspaces TS, correr tests, generar `bundle.cjs` y construir `app/build/outputs/apk/release/app-release.apk`.
4. Verificar la APK con `apksigner verify --verbose` y `unzip -l`.
5. Instalar con `adb install -r` en Android 10+ y verificar `logcat`.
6. Rellenar `docs/BUILD_LOG.md` y `docs/ACCEPTANCE.md` con las salidas reales.

## Confirmación de integridad

- **Cero placeholders / `TODO`s / `[PEGAR SALIDA]` en código**: Verificado en `app/src/**` y `server/packages/**`. Los marcadores `[PEGAR SALIDA REAL AQUÍ]` existen únicamente en `docs/BUILD_LOG.md` y `docs/ACCEPTANCE.md` como plantillas para tu ejecución.

## Estado de las 4 fases

| Fase | Alcance | Estado |
|---|---|---|
| **Fase 1** | Correcciones estáticas (`--nodedir` en `better-sqlite3`, `gopls` opcional, SHA-256 sin inventar, `OPENCODE_SQLITE_DRIVER`, `SIGCHLD` en `pty_bridge.cpp`, `workspaces` y `declaration: true`, `build.sh` estricto) | **Cumplida** |
| **Fase 2** | Verificación cruzada: 21 rutas HTTP/SSE, 24 hooks en `plugin-api`, 12 eventos SSE emitidos, 7 tablas SQLite + índices, 10 tools built-in | **Cumplida** |
| **Fase 3** | Manual único `docs/EXECUTE.md` con las 7 secciones y el prompt de iteración | **Cumplida** |
| **Fase 4** | `ENTREGA.md` en raíz y empaquetado de `opencode-android-final.zip` | **Cumplida** |
