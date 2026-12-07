#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVER_DIR="$ROOT_DIR/server"
APP_DIR="$ROOT_DIR/app"
JNILIBS_ARM64="$APP_DIR/src/main/jniLibs/arm64-v8a"
ASSETS_SERVER_DIR="$APP_DIR/src/main/assets/server"
DEBUG_KEYSTORE="$APP_DIR/debug.keystore"
APK_OUT="$APP_DIR/build/outputs/apk/release/app-release.apk"

echo "==> [1/6] Validando precondiciones del entorno..."

if ! command -v node >/dev/null 2>&1; then
  echo "ERROR: 'node' no encontrado. Instala Node.js >= 20." >&2
  exit 1
fi
NODE_VER="$(node -v | sed 's/^v//')"
NODE_MAJOR="${NODE_VER%%.*}"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "ERROR: Se requiere Node.js >= 20 (encontrado: v$NODE_VER)." >&2
  exit 1
fi
echo "  - node: v$NODE_VER"

if ! command -v npm >/dev/null 2>&1; then
  echo "ERROR: 'npm' no encontrado." >&2
  exit 1
fi
echo "  - npm: $(npm -v)"

if ! command -v java >/dev/null 2>&1; then
  echo "ERROR: 'java' (JDK 17) no encontrado." >&2
  exit 1
fi
JAVA_VER="$(java -version 2>&1 | head -n 1)"
if ! echo "$JAVA_VER" | grep -qE '"17\.| 17\.'; then
  echo "ERROR: Se requiere JDK 17 (encontrado: $JAVA_VER)." >&2
  exit 1
fi
echo "  - java: $JAVA_VER"

if [ -z "${ANDROID_HOME:-}" ]; then
  echo "ERROR: ANDROID_HOME no está definido." >&2
  exit 1
fi
echo "  - ANDROID_HOME: $ANDROID_HOME"

if [ -z "${ANDROID_NDK_HOME:-}" ]; then
  echo "ERROR: ANDROID_NDK_HOME no está definido." >&2
  exit 1
fi
echo "  - ANDROID_NDK_HOME: $ANDROID_NDK_HOME"

if [ ! -f "$JNILIBS_ARM64/libnode.so" ]; then
  echo "ERROR: Falta $JNILIBS_ARM64/libnode.so" >&2
  echo "  Descarga nodejs-mobile (arm64-v8a) desde:" >&2
  echo "    https://github.com/nodejs-mobile/nodejs-mobile/releases" >&2
  echo "  y copia bin/arm64-v8a/libnode.so a $JNILIBS_ARM64/libnode.so" >&2
  exit 1
fi

if [ ! -f "$JNILIBS_ARM64/libbash.so" ]; then
  echo "ERROR: Falta $JNILIBS_ARM64/libbash.so" >&2
  echo "  Compila bash 5.2 estático para arm64 con musl:" >&2
  echo "    CC=aarch64-linux-musl-gcc CFLAGS='-O2 -static' LDFLAGS='-static' ./configure --host=aarch64-linux-musl --without-bash-malloc --enable-static-link && make -j\$(nproc) && cp bash $JNILIBS_ARM64/libbash.so" >&2
  exit 1
fi
echo "  - Binarios nativos arm64-v8a presentes: libnode.so, libbash.so"

echo "==> [2/6] Verificando keystore de debug..."
if [ ! -f "$DEBUG_KEYSTORE" ]; then
  keytool -genkeypair \
    -keystore "$DEBUG_KEYSTORE" \
    -alias androiddebugkey \
    -storepass android \
    -keypass android \
    -dname "CN=OpenCode Android" \
    -keyalg RSA \
    -keysize 2048 \
    -validity 10000
  echo "  - Generado $DEBUG_KEYSTORE"
fi

echo "==> [3/6] Instalando dependencias y compilando workspaces TypeScript..."
cd "$SERVER_DIR"
npm install
npm run build --workspace=@opencode/plugin-api
npm run build --workspace=@opencode/sdk
npm run build --workspace=@opencode/server

echo "==> [4/6] Ejecutando tests unitarios..."
npm test --workspaces --if-present

echo "==> [5/6] Empaquetando bundle del servidor en assets/server/..."
mkdir -p "$ASSETS_SERVER_DIR/prompts"
npm run bundle --workspace=@opencode/server
cp "$SERVER_DIR/packages/server/prompts/"*.txt "$ASSETS_SERVER_DIR/prompts/"

echo "==> [6/6] Compilando APK Release con Gradle..."
cd "$ROOT_DIR"
if [ -x "./gradlew" ]; then
  ./gradlew assembleRelease
elif command -v gradle >/dev/null 2>&1; then
  gradle assembleRelease
else
  echo "ERROR: No se encontró ./gradlew ni 'gradle' en PATH." >&2
  exit 1
fi

if [ ! -f "$APK_OUT" ]; then
  echo "ERROR: No se generó $APK_OUT" >&2
  exit 1
fi

APKSIGNER_BIN="${APKSIGNER_BIN:-$(find "$ANDROID_HOME/build-tools" -name apksigner 2>/dev/null | sort -V | tail -n 1)}"
if [ -z "$APKSIGNER_BIN" ] || [ ! -x "$APKSIGNER_BIN" ]; then
  echo "ERROR: No se encontró apksigner en \$ANDROID_HOME/build-tools." >&2
  exit 1
fi

echo "==> Verificando firma y binarios empaquetados en la APK..."
"$APKSIGNER_BIN" verify --verbose "$APK_OUT"
unzip -l "$APK_OUT" | grep -E 'lib/arm64-v8a/(libnode|libbash|libpty_bridge|libnode_bridge)\.so'

APK_SIZE="$(du -h "$APK_OUT" | cut -f1)"
echo "BUILD COMPLETADO: $APK_OUT ($APK_SIZE)"
