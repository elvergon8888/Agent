package ai.opencode.android.service

import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.os.Binder
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import ai.opencode.android.MainActivity
import ai.opencode.android.OpenCodeApp
import ai.opencode.android.R
import ai.opencode.android.data.prefs.SecurePrefs
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.io.File
import java.net.ServerSocket

object NodeBridge {
    init {
        runCatching { System.loadLibrary("node_bridge") }
    }

    external fun startNodeWithArguments(libNodePath: String, arguments: Array<String>): Int
    external fun setEnv(key: String, value: String)
}

class ServerService : Service() {
    inner class LocalBinder : Binder() {
        fun getService(): ServerService = this@ServerService
    }

    private val binder = LocalBinder()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var wakeLock: PowerManager.WakeLock? = null
    private var nodeProcess: Process? = null

    private val _serverPort = MutableStateFlow<Int?>(null)
    val serverPort: StateFlow<Int?> = _serverPort.asStateFlow()

    private val _serverStatus = MutableStateFlow("Starting...")
    val serverStatus: StateFlow<String> = _serverStatus.asStateFlow()

    override fun onBind(intent: Intent?): IBinder = binder

    override fun onCreate() {
        super.onCreate()
        val pm = getSystemService(PowerManager::class.java)
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "OpenCode::ServerWakeLock").apply {
            acquire(12 * 60 * 60 * 1000L)
        }
        startForeground(NOTIFICATION_ID, buildNotification(getString(R.string.server_notification_idle)))
        bootNodeServer()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        return START_STICKY
    }

    fun updateActiveSessionNotification(sessionTitle: String) {
        val nm = getSystemService(android.app.NotificationManager::class.java)
        nm.notify(NOTIFICATION_ID, buildNotification("Session: $sessionTitle"))
    }

    private fun buildNotification(content: String): Notification {
        val intent = Intent(this, MainActivity::class.java)
        val pending = PendingIntent.getActivity(
            this,
            0,
            intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        return NotificationCompat.Builder(this, OpenCodeApp.CHANNEL_SERVER)
            .setContentTitle(getString(R.string.server_notification_title))
            .setContentText(content)
            .setSmallIcon(android.R.drawable.ic_menu_manage)
            .setContentIntent(pending)
            .setOngoing(true)
            .build()
    }

    private fun bootNodeServer() {
        scope.launch {
            try {
                val prefs = SecurePrefs(applicationContext)
                val serverDir = File(filesDir, "server").apply { mkdirs() }
                val workspaceDir = File(prefs.customWorkspacePath ?: File(filesDir, "workspace").absolutePath)
                    .apply { mkdirs() }
                val configDir = File(filesDir, ".config/opencode").apply { mkdirs() }
                val binDir = File(filesDir, "bin").apply { mkdirs() }

                extractAssetDir("server", serverDir)

                val ephemeralPort = ServerSocket(0).use { it.localPort }
                val nativeLibDir = applicationInfo.nativeLibraryDir
                val bashCandidate = File(nativeLibDir, "libbash.so").takeIf { it.exists() }
                    ?: File(binDir, "bash").takeIf { it.exists() }

                val pathEnv = listOf(
                    nativeLibDir,
                    binDir.absolutePath,
                    "/system/bin"
                ).joinToString(":")

                val envMap = mutableMapOf(
                    "PATH" to pathEnv,
                    "HOME" to filesDir.absolutePath,
                    "OPENCODE_PORT" to ephemeralPort.toString(),
                    "OPENCODE_WORKSPACE" to workspaceDir.absolutePath,
                    "OPENCODE_CONFIG_DIR" to configDir.absolutePath,
                    "OPENCODE_DB_PATH" to File(configDir, "opencode.db").absolutePath,
                    "OPENCODE_PROMPTS_DIR" to File(serverDir, "prompts").absolutePath,
                    "OPENCODE_AUTOSTART" to "1"
                )
                bashCandidate?.let { envMap["OPENCODE_BASH_PATH"] = it.absolutePath }
                envMap.putAll(prefs.getAllApiKeys())

                val bundleFile = File(serverDir, "bundle.cjs")
                val libNode = File(nativeLibDir, "libnode.so")
                val nodeExe = File(nativeLibDir, "libnode_bin.so").takeIf { it.exists() }
                    ?: File(binDir, "node").takeIf { it.exists() }

                if (libNode.exists() && bundleFile.exists()) {
                    _serverStatus.value = "Running (nodejs-mobile) on 127.0.0.1:$ephemeralPort"
                    envMap.forEach { (k, v) -> NodeBridge.setEnv(k, v) }
                    _serverPort.value = ephemeralPort
                    NodeBridge.startNodeWithArguments(
                        libNode.absolutePath,
                        arrayOf("node", bundleFile.absolutePath)
                    )
                } else if (nodeExe != null && bundleFile.exists()) {
                    val pb = ProcessBuilder(nodeExe.absolutePath, bundleFile.absolutePath)
                    pb.directory(workspaceDir)
                    pb.environment().putAll(envMap)
                    pb.redirectErrorStream(true)
                    val proc = pb.start()
                    nodeProcess = proc
                    _serverPort.value = ephemeralPort
                    _serverStatus.value = "Running on 127.0.0.1:$ephemeralPort"
                    proc.inputStream.bufferedReader().forEachLine { line ->
                        if (line.startsWith("OPENCODE_READY_PORT=")) {
                            line.substringAfter("=").toIntOrNull()?.let { _serverPort.value = it }
                        }
                    }
                } else {
                    _serverStatus.value = "Awaiting libnode.so & bundle.cjs (port $ephemeralPort reserved)"
                    _serverPort.value = ephemeralPort
                }
            } catch (t: Throwable) {
                _serverStatus.value = "Error: ${t.message}"
            }
        }
    }

    private fun extractAssetDir(assetPath: String, targetDir: File) {
        val list = assets.list(assetPath) ?: return
        if (list.isEmpty()) {
            assets.open(assetPath).use { input ->
                targetDir.parentFile?.mkdirs()
                targetDir.outputStream().use { output -> input.copyTo(output) }
            }
        } else {
            targetDir.mkdirs()
            for (child in list) {
                extractAssetDir("$assetPath/$child", File(targetDir, child))
            }
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        nodeProcess?.destroy()
        wakeLock?.let { if (it.isHeld) it.release() }
        scope.cancel()
    }

    companion object {
        private const val NOTIFICATION_ID = 1001
    }
}
