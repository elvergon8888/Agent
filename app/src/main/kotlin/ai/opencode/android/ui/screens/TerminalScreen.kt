package ai.opencode.android.ui.screens

import android.annotation.SuppressLint
import android.util.Base64
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import java.io.File
import kotlin.concurrent.thread

object PtyBridge {
    init {
        runCatching { System.loadLibrary("pty_bridge") }
    }

    external fun createSubprocess(
        cmd: String,
        args: Array<String>,
        envp: Array<String>,
        cwd: String,
        rows: Int,
        cols: Int
    ): IntArray?

    external fun readPty(fd: Int): ByteArray?
    external fun writePty(fd: Int, data: ByteArray): Int
    external fun resizePty(fd: Int, rows: Int, cols: Int)
    external fun closePty(fd: Int, pid: Int)
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun TerminalScreen(serverPort: Int?) {
    val context = LocalContext.current
    val webView = remember { WebView(context) }

    DisposableEffect(serverPort) {
        val nativeDir = context.applicationInfo.nativeLibraryDir
        val bashFile = File(nativeDir, "libbash.so")
        val shellCmd = if (bashFile.exists()) bashFile.absolutePath else "/system/bin/sh"
        val workspaceDir = File(context.filesDir, "workspace").apply { mkdirs() }.absolutePath
        val portStr = (serverPort ?: 4096).toString()

        val env = arrayOf(
            "TERM=xterm-256color",
            "HOME=${context.filesDir.absolutePath}",
            "PATH=$nativeDir:${context.filesDir.absolutePath}/bin:/system/bin",
            "OPENCODE_SERVER_URL=http://127.0.0.1:$portStr",
            "OPENCODE_PORT=$portStr"
        )

        val ptyInfo = runCatching {
            PtyBridge.createSubprocess(
                shellCmd,
                arrayOf(shellCmd, "-i"),
                env,
                workspaceDir,
                32,
                80
            )
        }.getOrNull()

        val fd = ptyInfo?.getOrNull(0) ?: -1
        val pid = ptyInfo?.getOrNull(1) ?: -1

        val jsBridge = object {
            @JavascriptInterface
            fun writeInput(text: String) {
                if (fd >= 0) {
                    PtyBridge.writePty(fd, text.toByteArray(Charsets.UTF_8))
                }
            }

            @JavascriptInterface
            fun resize(rows: Int, cols: Int) {
                if (fd >= 0) {
                    PtyBridge.resizePty(fd, rows, cols)
                }
            }
        }

        webView.settings.javaScriptEnabled = true
        webView.addJavascriptInterface(jsBridge, "AndroidTerminalBridge")
        webView.loadUrl("file:///android_asset/terminal/index.html")

        var running = true
        val readerThread = if (fd >= 0) {
            thread(start = true, isDaemon = true) {
                while (running) {
                    val bytes = PtyBridge.readPty(fd) ?: break
                    val b64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
                    webView.post {
                        webView.evaluateJavascript("window.appendTerminalOutput('$b64');", null)
                    }
                }
            }
        } else null

        onDispose {
            running = false
            readerThread?.interrupt()
            if (fd >= 0) PtyBridge.closePty(fd, pid)
        }
    }

    AndroidView(
        factory = { webView },
        modifier = Modifier.fillMaxSize()
    )
}
