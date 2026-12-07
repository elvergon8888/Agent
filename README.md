# OpenCode Android (API 29)

Implementación nativa para Android 10 (minSdk 29, targetSdk 29) del agente de coding `opencode` (`anomalyco/opencode` v2), con servidor TypeScript (Hono + Effect-TS + Drizzle SQLite + Vercel AI SDK) embebido vía `nodejs-mobile`, UI en Kotlin + Jetpack Compose (Material 3) y terminal embebida sobre PTY POSIX.

## Requisitos del host
- **Node.js 20+** y **npm**
- **JDK 17**
- **Android SDK** (`$ANDROID_HOME` definido, platform API 29 y build-tools)
- **Android NDK r26+** (`$ANDROID_NDK_HOME` definido)
- **git** y cross-compiler **`aarch64-linux-musl-gcc`** (para compilar `libbash.so` si no usas un binario estático precompilado)

## Preparación única de binarios nativos
Coloca los binarios `arm64-v8a` siguiendo `docs/NATIVE_BINARIES.md`:
- `app/src/main/jniLibs/arm64-v8a/libnode.so`
- `app/src/main/jniLibs/arm64-v8a/libbash.so`
- `app/src/main/assets/server/node_modules/better-sqlite3/build/Release/better_sqlite3.node`

## Compilación (comando único)
```bash
./build.sh
```
`build.sh` valida todas las precondiciones, genera `app/debug.keystore` si no existe, compila los workspaces TypeScript, ejecuta los tests, genera el bundle del servidor y compila + verifica la APK firmada.

**Salida esperada:**
```text
app/build/outputs/apk/release/app-release.apk
```

## Instalación en dispositivo Android 10+
```bash
adb install -r app/build/outputs/apk/release/app-release.apk
```

## Primer arranque y verificación
1. Abre **OpenCode** y concede los permisos solicitados (Almacenamiento en API 29 y Notificaciones).
2. Verifica en `logcat` que `ServerService` arrancó en loopback:
   ```bash
   adb logcat | grep -E "OpenCode|OPENCODE_READY_PORT"
   ```
3. Abre el menú lateral → **Providers**, introduce tu API key (por ejemplo `ANTHROPIC_API_KEY` o `OPENAI_API_KEY`) y pulsa **Save Key** (se guarda en `EncryptedSharedPreferences` y se sincroniza por IPC local).
4. Regresa a **Chat** (o crea una sesión en **Sessions**) y envía tu primer prompt.
