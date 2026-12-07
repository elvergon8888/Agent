package ai.opencode.android.ui.screens

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp

@Composable
fun ConfigScreen(
    configText: String,
    bootAutoStart: Boolean,
    onToggleBootAutoStart: (Boolean) -> Unit,
    onSaveConfig: (String, (Result<String>) -> Unit) -> Unit
) {
    var editorText by remember { mutableStateOf(configText) }
    var statusMessage by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(configText) {
        editorText = configText
    }

    Column(modifier = Modifier.fillMaxSize().padding(12.dp)) {
        Text("Configuration (opencode.json)", style = MaterialTheme.typography.titleMedium)
        Spacer(modifier = Modifier.height(6.dp))

        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text("Start ServerService on Boot", modifier = Modifier.weight(1f))
            Switch(checked = bootAutoStart, onCheckedChange = onToggleBootAutoStart)
        }
        Spacer(modifier = Modifier.height(6.dp))

        OutlinedTextField(
            value = editorText,
            onValueChange = { editorText = it },
            modifier = Modifier.weight(1f).fillMaxWidth(),
            textStyle = TextStyle(fontFamily = FontFamily.Monospace)
        )
        Spacer(modifier = Modifier.height(8.dp))

        statusMessage?.let {
            Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.secondary)
            Spacer(modifier = Modifier.height(4.dp))
        }

        Button(onClick = {
            onSaveConfig(editorText) { res ->
                statusMessage = res.fold(
                    onSuccess = { "Saved & validated against schema." },
                    onFailure = { "Validation error: ${it.message}" }
                )
            }
        }) {
            Text("Validate & Save")
        }
    }
}
