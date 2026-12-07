# Manual de Ejecución Consolidado (`docs/EXECUTE.md`)

Sigue estos pasos en orden de arriba a abajo en tu máquina host. No omitas ningún paso.

---

## 0. Precondiciones del host

Verifica que todas estas herramientas estén instaladas y configuradas:

```bash
node --version          # Debe ser >= v20.x.x
npm --version           # Debe existir (ej. >= 10.x)
java -version           # Debe ser OpenJDK 17
echo "$ANDROID_HOME"    # Ruta válida al Android SDK (platform-tools, build-tools, platforms/android-29+)
echo "$ANDROID_NDK_HOME" # Ruta válida al Android NDK r26+
which aarch64-linux-musl-gcc # Solo si vas a compilar libbash.so desde fuentes
```

---

## 1. Paso 1 — Colocar binarios nativos (`arm64-v8a`)

### 1.1 Descargar `libnode.so` (`nodejs-mobile` v18.20.4)
Descarga el release oficial `nodejs-mobile-v18.20.4-android.zip` desde:
`https://github.com/nodejs-mobile/nodejs-mobile/releases`

Extrae `bin/arm64-v8a/libnode.so` a:
```bash
mkdir -p app/src/main/jniLibs/arm64-v8a
cp /ruta/al/zip/bin/arm64-v8a/libnode.so app/src/main/jniLibs/arm64-v8a/libnode.so
```

### 1.2 Compilar `libbash.so` (GNU bash 5.2.37 estático con musl)
```bash
curl -LO https://ftp.gnu.org/gnu/bash/bash-5.2.37.tar.gz
tar xzf bash-5.2.37.tar.gz && cd bash-5.2.37
CC=aarch64-linux-musl-gcc CFLAGS="-O2 -static" LDFLAGS="-static" \
  ./configure --host=aarch64-linux-musl --without-bash-malloc --enable-static-link
make -j$(nproc)
cp bash ../app/src/main/jniLibs/arm64-v8a/libbash.so
cd ..
```

### 1.3 Instalar dependencias Node y compilar `better_sqlite3.node` con NDK
```bash
cd server && npm install && cd ..

export TOOLCHAIN="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/linux-x86_64"
export CC="$TOOLCHAIN/bin/aarch64-linux-android29-clang"
export CXX="$TOOLCHAIN/bin/aarch64-linux-android29-clang++"
export AR="$TOOLCHAIN/bin/llvm-ar"

cd server/node_modules/better-sqlite3
npx node-gyp rebuild --target=18.20.4 --arch=arm64 --dist-url=https://nodejs.org/dist

mkdir -p ../../../app/src/main/assets/server/node_modules/better-sqlite3/build/Release
cp build/Release/better_sqlite3.node ../../../app/src/main/assets/server/node_modules/better-sqlite3/build/Release/
cd ../../..
```
> Si `node-gyp` falla por diferencias en los headers de Node, descarga los headers de `nodejs-mobile` v18.20.4 desde `https://github.com/nodejs-mobile/nodejs-mobile/releases` y pasa `--nodedir=<ruta-a-headers-nodejs-mobile>`.

### 1.4 Calcular hashes y verificar arquitectura ELF
```bash
sha256sum app/src/main/jniLibs/arm64-v8a/libnode.so
sha256sum app/src/main/jniLibs/arm64-v8a/libbash.so
sha256sum app/src/main/assets/server/node_modules/better-sqlite3/build/Release/better_sqlite3.node
file app/src/main/jniLibs/arm64-v8a/*.so
```
**Criterio de éxito:** `file` debe reportar `ELF 64-bit ... ARM aarch64`. Pega los hashes obtenidos en `docs/NATIVE_BINARIES.md`.

---

## 2. Paso 2 — Ejecutar `./build.sh`

```bash
chmod +x build.sh
./build.sh
```
Qué hace:
1. Valida `node >= 20`, `npm`, `java 17`, `$ANDROID_HOME`, `$ANDROID_NDK_HOME`, `libnode.so` y `libbash.so`.
2. Genera `app/debug.keystore` si no existe.
3. Ejecuta `npm install`, compila `plugin-api` → `sdk` → `server`, corre `npm test` y empaqueta `app/src/main/assets/server/bundle.cjs` + `prompts/*.txt`.
4. Ejecuta `./gradlew assembleRelease`.

**Salida esperada:** `app/build/outputs/apk/release/app-release.apk`.

---

## 3. Paso 3 — Verificar la APK firmada y sus `.so`

```bash
APKSIGNER="$ANDROID_HOME/build-tools/$(ls "$ANDROID_HOME/build-tools" | sort -V | tail -n 1)/apksigner"
"$APKSIGNER" verify --verbose app/build/outputs/apk/release/app-release.apk
unzip -l app/build/outputs/apk/release/app-release.apk | grep -E 'lib/arm64-v8a/(libnode|libbash|libpty_bridge|libnode_bridge)\.so'
```
Pega las salidas en `docs/BUILD_LOG.md`.

---

## 4. Paso 4 — Instalar y verificar arranque en Android 10+

```bash
adb install -r app/build/outputs/apk/release/app-release.apk
adb shell am start -n ai.opencode.android/.MainActivity
adb logcat | grep -E "OpenCode|OPENCODE_READY_PORT|sqlite ok"
```

---

## 5. Paso 5 — Rellenar `docs/ACCEPTANCE.md`

Ejecuta los 13 comandos de verificación listados en `docs/ACCEPTANCE.md`, pega la salida real en cada fila y actualiza cada estado a `PASS`, `FAIL` o `BLOCKED`.

---

## 6. Protocolo de fallo

Si cualquier paso falla, **no continúes ni apliques parches a ciegas**. Copia la salida completa del comando fallido junto con el contexto de tu host usando el siguiente prompt de iteración:

```text
# PROMPT DE ITERACIÓN (usar cuando un paso falle)

Paso N del BUILD_LOG.md falló.

Salida real del comando:
<pegar toda la salida, sin cortar>

Contexto del host:
- OS: <uname -a>
- Node: <node --version>
- npm: <npm --version>
- JDK: <java -version>
- ANDROID_HOME: <echo $ANDROID_HOME>
- ANDROID_NDK_HOME: <echo $ANDROID_NDK_HOME>

Instrucciones:
1. Diagnostica la causa exacta del fallo.
2. Corrige SOLO el archivo o comando responsable. No reescribas lo
   que no está roto.
3. Devuelve: (a) el diff exacto del archivo corregido, (b) la línea
   corregida del BUILD_LOG.md, (c) si el fallo revela un bug de diseño
   más profundo, dilo explícitamente antes de parchear.
4. No declares "completado" sin que el comando relevante pase.
```
