# Binarios Nativos y Motores Empaquetados (`arm64-v8a`)

Todos los binarios nativos listados aquí se empaquetan dentro de la APK (`app/src/main/jniLibs/arm64-v8a/` o `app/src/main/assets/`) antes de ejecutar `./build.sh`. En tiempo de ejecución, Android los extrae a `applicationInfo.nativeLibraryDir` y `ServerService` los expone en `PATH` sin requerir Termux ni descargas externas en el dispositivo.

## Inventario de binarios

| Binario | Versión exacta | URL de descarga / Paquete | SHA-256 (calcular en host) | Comando de compilación / obtención | Destino final |
|---|---|---|---|---|---|
| `libnode.so` | `nodejs-mobile` `v18.20.4` (`arm64-v8a`) | `https://github.com/nodejs-mobile/nodejs-mobile/releases` (asset `nodejs-mobile-v18.20.4-android.zip`) | *Calcular en host y pegar aquí* | N/A (prebuilt oficial). Extraer `bin/arm64-v8a/libnode.so` del ZIP oficial. | `app/src/main/jniLibs/arm64-v8a/libnode.so` |
| `libbash.so` | GNU `bash` `5.2.37` (musl static `arm64`) | `https://ftp.gnu.org/gnu/bash/bash-5.2.37.tar.gz` | *Calcular en host y pegar aquí* | `CC=aarch64-linux-musl-gcc CFLAGS="-O2 -static" LDFLAGS="-static" ./configure --host=aarch64-linux-musl --without-bash-malloc --enable-static-link && make -j$(nproc) && cp bash app/src/main/jniLibs/arm64-v8a/libbash.so` | `app/src/main/jniLibs/arm64-v8a/libbash.so` |
| `better_sqlite3.node` | `better-sqlite3` `11.7.0` (ABI `nodejs-mobile` v18 = `NODE_MODULE_VERSION 108`) | Paquete npm `better-sqlite3@11.7.0` | *Calcular en host y pegar aquí* | Ver sección *Compilación de `better-sqlite3` con NDK* abajo. | `app/src/main/assets/server/node_modules/better-sqlite3/build/Release/better_sqlite3.node` |
| `typescript-language-server` | `typescript-language-server@4.3.3` + `typescript@5.7.2` | `https://registry.npmjs.org/typescript-language-server` | *Calcular en host (`npm` integrity)* | `npm install --prefix app/src/main/assets/lsp/ts typescript-language-server@4.3.3 typescript@5.7.2` | `app/src/main/assets/lsp/ts/` (copiado a `filesDir/bin/` en primer arranque) |
| `pyright` | `pyright@1.1.389` | `https://registry.npmjs.org/pyright` | *Calcular en host (`npm` integrity)* | `npm install --prefix app/src/main/assets/lsp/py pyright@1.1.389` | `app/src/main/assets/lsp/py/` (copiado a `filesDir/bin/` en primer arranque) |
| `gopls` **(OPCIONAL)** | `golang.org/x/tools/gopls@v0.16.2` (`android/arm64`) | `https://pkg.go.dev/golang.org/x/tools/gopls` | *Opcional* | Ver nota abajo. | `app/src/main/jniLibs/arm64-v8a/libgopls.so` (opcional) |

> **Nota sobre `gopls` (OPCIONAL):** Si se desea LSP Go, ejecutar `GOOS=android GOARCH=arm64 CGO_ENABLED=0 go build -o app/src/main/jniLibs/arm64-v8a/libgopls.so golang.org/x/tools/gopls` (puede requerir ajustes en `go/packages` para Android). No es requerido para el flujo principal.

## Compilación de `better-sqlite3` con Android NDK

Dado que `nodejs-mobile` `v18.20.4` no expone `node:sqlite` (disponible recién en Node `>= 22.5`), el servidor usa **`better-sqlite3` `11.7.0`** compilado contra el NDK r26+ para `arm64-v8a` (ABI `108` de Node 18):

```bash
export TOOLCHAIN="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/linux-x86_64"
export CC="$TOOLCHAIN/bin/aarch64-linux-android29-clang"
export CXX="$TOOLCHAIN/bin/aarch64-linux-android29-clang++"
export AR="$TOOLCHAIN/bin/llvm-ar"

cd server/node_modules/better-sqlite3
npx node-gyp rebuild \
  --target=18.20.4 \
  --arch=arm64 \
  --dist-url=https://nodejs.org/dist

mkdir -p ../../../app/src/main/assets/server/node_modules/better-sqlite3/build/Release
cp build/Release/better_sqlite3.node \
  ../../../app/src/main/assets/server/node_modules/better-sqlite3/build/Release/
```

Si `node-gyp` falla por diferencias en los headers de Node, descarga los headers de `nodejs-mobile` `v18.20.4` desde `https://github.com/nodejs-mobile/nodejs-mobile/releases` y pasa `--nodedir=<ruta-a-headers-nodejs-mobile>`.

## Tamaño total esperado en `app/src/main/jniLibs/arm64-v8a/`

- `libnode.so`: ~38 MB
- `libbash.so`: ~2.5 MB
- `libpty_bridge.so` + `libnode_bridge.so` + `libc++_shared.so` (generados por CMake/NDK): ~1.5 MB
- **Total base**: ~42 MB (~70 MB si se agrega `libgopls.so` opcional).

## Verificación de hashes (calcular en host)

Pegar los hashes calculados en la tabla superior tras ejecutar:

```bash
sha256sum app/src/main/jniLibs/arm64-v8a/libnode.so
sha256sum app/src/main/jniLibs/arm64-v8a/libbash.so
sha256sum app/src/main/assets/server/node_modules/better-sqlite3/build/Release/better_sqlite3.node
```
