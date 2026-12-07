package ai.opencode.android.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import ai.opencode.android.data.sdk.ModelDto

@Composable
fun ModelsScreen(
    models: List<ModelDto>,
    currentModel: String,
    onSelectModel: (String) -> Unit,
    onSelectSmallModel: (String) -> Unit
) {
    var query by remember { mutableStateOf("") }
    val filtered = remember(models, query) {
        if (query.isBlank()) models.take(100)
        else models.filter {
            it.id.contains(query, ignoreCase = true) || it.name.contains(query, ignoreCase = true)
        }.take(100)
    }

    Column(modifier = Modifier.fillMaxSize().padding(12.dp)) {
        Text("Models Catalog (models.dev)", style = MaterialTheme.typography.titleMedium)
        Text("Active: ${currentModel.ifBlank { "default" }}", style = MaterialTheme.typography.labelSmall)
        Spacer(modifier = Modifier.height(8.dp))

        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            label = { Text("Search models...") },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true
        )
        Spacer(modifier = Modifier.height(8.dp))

        LazyColumn(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            items(filtered, key = { it.id }) { m ->
                Card(modifier = Modifier.fillMaxWidth().clickable { onSelectModel(m.id) }) {
                    Column(modifier = Modifier.padding(10.dp)) {
                        Text(m.id, style = MaterialTheme.typography.titleSmall)
                        Text(
                            "${m.name} • ctx ${m.contextLimit} • reasoning=${m.reasoning}",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            AssistChip(onClick = { onSelectModel(m.id) }, label = { Text("Use as Primary") })
                            AssistChip(onClick = { onSelectSmallModel(m.id) }, label = { Text("Use as small_model") })
                        }
                    }
                }
            }
        }
    }
}
