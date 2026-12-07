# Android 10 (API 29) — Empaquetado y Firma

## SDK y Permisos
- `minSdk = 29`, `targetSdk = 29`, ABI principal `arm64-v8a`.
- `requestLegacyExternalStorage="true"` en `AndroidManifest.xml` habilita acceso directo a `/sdcard` en Android 10 una vez concedidos `READ_EXTERNAL_STORAGE` / `WRITE_EXTERNAL_STORAGE`. `MANAGE_EXTERNAL_STORAGE` queda declarado para API 30+.
- `ServerService` corre con `android:foregroundServiceType="dataSync"`, `WAKE_LOCK` (`PARTIAL_WAKE_LOCK`) y `POST_NOTIFICATIONS`.

## Binarios Nativos (incluidos dentro de la APK)
La APK es 100% autocontenida: todo el runtime viaja empaquetado dentro de `lib/arm64-v8a/` y `assets/server/` al compilar con `./build.sh`:
- `libnode.so` (`nodejs-mobile` `v18.20.4`, `arm64-v8a`) — cargado por `node_bridge.cpp` desde `applicationInfo.nativeLibraryDir`.
- `libbash.so` (GNU `bash` `5.2.37` estático con `musl`, `arm64`) — ejecutado por la tool `bash` y por `TerminalScreen` desde `nativeLibraryDir`.
- `libpty_bridge.so` y `libnode_bridge.so` — compilados por CMake/NDK desde `app/src/main/cpp/`.
- Consulta `docs/NATIVE_BINARIES.md` para versiones exactas, hashes SHA-256 y comandos de compilación en el host.

## Firma de la APK (`debug` vs `release`)
- `build.sh` genera automáticamente `app/debug.keystore` (`alias=androiddebugkey`, `storepass=android`) si no existe.
- Por defecto, `signingConfigs.release` en `app/build.gradle.kts` usa `debug.keystore` como fallback para pruebas locales.
- Para firma de producción, exporta antes de ejecutar `./build.sh`:
  ```bash
  export OPENCODE_KEYSTORE_PATH=/ruta/a/tu-release.keystore
  export OPENCODE_KEYSTORE_PASS=tu_store_pass
  export OPENCODE_KEY_ALIAS=tu_alias
  export OPENCODE_KEY_PASS=tu_key_pass
  ```
