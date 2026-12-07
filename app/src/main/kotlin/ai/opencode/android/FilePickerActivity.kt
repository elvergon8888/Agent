package ai.opencode.android

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import java.io.File

class FilePickerActivity : ComponentActivity() {
    private val openDocLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri: Uri? ->
        if (uri == null) {
            setResult(Activity.RESULT_CANCELED)
            finish()
            return@registerForActivityResult
        }

        runCatching {
            contentResolver.takePersistableUriPermission(
                uri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION
            )
        }

        val name = queryDisplayName(uri) ?: "attachment_${System.currentTimeMillis()}"
        val destDir = File(filesDir, "workspace/.opencode/attachments").apply { mkdirs() }
        val destFile = File(destDir, name)
        contentResolver.openInputStream(uri)?.use { input ->
            destFile.outputStream().use { output -> input.copyTo(output) }
        }

        val data = Intent().apply {
            putExtra(EXTRA_FILE_NAME, name)
            putExtra(EXTRA_FILE_PATH, destFile.absolutePath)
            putExtra(EXTRA_MIME_TYPE, contentResolver.getType(uri) ?: "application/octet-stream")
        }
        setResult(Activity.RESULT_OK, data)
        finish()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        openDocLauncher.launch(arrayOf("*/*"))
    }

    private fun queryDisplayName(uri: Uri): String? {
        contentResolver.query(uri, null, null, null, null)?.use { cursor ->
            val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (idx >= 0 && cursor.moveToFirst()) {
                return cursor.getString(idx)
            }
        }
        return null
    }

    companion object {
        const val EXTRA_FILE_NAME = "extra_file_name"
        const val EXTRA_FILE_PATH = "extra_file_path"
        const val EXTRA_MIME_TYPE = "extra_mime_type"
    }
}
