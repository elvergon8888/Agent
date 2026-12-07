# Registro de Compilación Ejecutable (`docs/BUILD_LOG.md`)

> Ejecuta cada paso numerado en tu máquina host siguiendo el orden indicado (detallado también en `docs/EXECUTE.md`) y pega la salida real debajo de cada bloque.

---

## Paso 1 — Preparar binarios nativos (`arm64-v8a`)

**Comandos:**
```bash
mkdir -p app/src/main/jniLibs/arm64-v8a
# 1) Descargar nodejs-mobile v18.20.4 y extraer bin/arm64-v8a/libnode.so -> app/src/main/jniLibs/arm64-v8a/libnode.so
# 2) Compilar bash 5.2.37 estático con aarch64-linux-musl-gcc -> app/src/main/jniLibs/arm64-v8a/libbash.so
file app/src/main/jniLibs/arm64-v8a/libnode.so app/src/main/jniLibs/arm64-v8a/libbash.so
sha256sum app/src/main/jniLibs/arm64-v8a/libnode.so app/src/main/jniLibs/arm64-v8a/libbash.so
```
**Criterio de éxito:** Ambos archivos existen y `file` reporta `ELF 64-bit ... ARM aarch64`.

**Salida real:**
```text
[PEGAR SALIDA REAL AQUÍ]
```

---

## Paso 2 — Instalar dependencias del monorepo (`npm install`)

**Comando:**
```bash
cd server && npm install
```
**Criterio de éxito:** Código de salida `0`, sin conflictos de peer dependencies sin resolver.

**Salida real:**
```text
[PEGAR SALIDA REAL AQUÍ]
```

---

## Paso 3 — Compilar `better-sqlite3` para `arm64-v8a` (NDK) y verificar carga en runtime

**Comandos:**
```bash
export TOOLCHAIN="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/linux-x86_64"
export CC="$TOOLCHAIN/bin/aarch64-linux-android29-clang"
export CXX="$TOOLCHAIN/bin/aarch64-linux-android29-clang++"
export AR="$TOOLCHAIN/bin/llvm-ar"

cd server/node_modules/better-sqlite3
npx node-gyp rebuild --target=18.20.4 --arch=arm64 --dist-url=https://nodejs.org/dist
mkdir -p ../../../app/src/main/assets/server/node_modules/better-sqlite3/build/Release
cp build/Release/better_sqlite3.node ../../../app/src/main/assets/server/node_modules/better-sqlite3/build/Release/
sha256sum ../../../app/src/main/assets/server/node_modules/better-sqlite3/build/Release/better_sqlite3.node
```
**Criterio de éxito:** `better_sqlite3.node` existe en `app/src/main/assets/server/node_modules/better-sqlite3/build/Release/` y el arranque del servidor imprime `sqlite ok`.

**Salida real:**
```text
[PEGAR SALIDA REAL AQUÍ]
```

---

## Paso 4 — Compilar todos los workspaces TypeScript en orden

**Comandos:**
```bash
cd server
npm run build --workspace=@opencode/plugin-api
npm run build --workspace=@opencode/sdk
npm run build --workspace=@opencode/server
```
**Criterio de éxito:** Cero errores de `tsc` en los tres paquetes.

**Salida real:**
```text
[PEGAR SALIDA REAL AQUÍ]
```

---

## Paso 5 — Ejecutar tests unitarios

**Comandos:**
```bash
cd server
npm test --workspaces --if-present
```
**Criterio de éxito:** Todos los tests (`event-store.test.ts`, `permission.test.ts`, `kernel-plugins.test.ts`) en estado `PASS` (código de salida `0`).

**Salida real:**
```text
[PEGAR SALIDA REAL AQUÍ]
```

---

## Paso 6 — Ejecutar `./build.sh` (bundle + `assembleRelease`)

**Comando:**
```bash
./build.sh
```
**Criterio de éxito:** Genera `app/build/outputs/apk/release/app-release.apk` sin errores y termina con `BUILD COMPLETADO`.

**Salida real:**
```text
[PEGAR SALIDA REAL AQUÍ]
```

---

## Paso 7 — Verificar firma y binarios empaquetados en la APK

**Comandos:**
```bash
$ANDROID_HOME/build-tools/$(ls $ANDROID_HOME/build-tools | sort -V | tail -n 1)/apksigner verify --verbose app/build/outputs/apk/release/app-release.apk
unzip -l app/build/outputs/apk/release/app-release.apk | grep -E 'lib/arm64-v8a/(libnode|libbash|libpty_bridge|libnode_bridge)\.so'
```
**Criterio de éxito:** `Verified using v1/v2/v3 scheme: true` y la lista muestra `lib/arm64-v8a/libnode.so`, `lib/arm64-v8a/libbash.so`, `lib/arm64-v8a/libpty_bridge.so` y `lib/arm64-v8a/libnode_bridge.so`.

**Salida real:**
```text
[PEGAR SALIDA REAL AQUÍ]
```
