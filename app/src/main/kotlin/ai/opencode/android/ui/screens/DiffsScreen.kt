package ai.opencode.android.ui.screens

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
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import ai.opencode.android.state.SessionUiState

@Composable
fun DiffsScreen(
    state: SessionUiState,
    onRevertToSeq: (Int) -> Unit
) {
    val diffParts = remember(state.messages) {
        state.messages.flatMap { it.parts }.filter { !it.diff.isNullOrBlank() }
    }
    val hunkDecisions = remember { mutableStateMapOf<String, String>() }

    Column(modifier = Modifier.fillMaxSize().padding(12.dp)) {
        Text("Workspace Diffs & Snapshots", style = MaterialTheme.typography.titleMedium)
        Spacer(modifier = Modifier.height(8.dp))

        if (state.snapshots.isNotEmpty()) {
            Text("Git Snapshots (revertible by seq):", style = MaterialTheme.typography.labelMedium)
            Spacer(modifier = Modifier.height(4.dp))
            state.snapshots.takeLast(5).forEach { snap ->
                Row(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = "seq #${snap.seq} (${snap.tool}) ${snap.ref.take(7)}",
                        fontFamily = FontFamily.Monospace,
                        style = MaterialTheme.typography.bodySmall
                    )
                    OutlinedButton(onClick = { onRevertToSeq(snap.seq) }) {
                        Text("Revert")
                    }
                }
            }
            Spacer(modifier = Modifier.height(10.dp))
        }

        if (diffParts.isEmpty()) {
            Text("No file diffs recorded in this session yet.", style = MaterialTheme.typography.bodyMedium)
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(diffParts, key = { it.id }) { part ->
                    val decision = hunkDecisions[part.id]
                    Card(modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(10.dp)) {
                            Text(
                                text = part.filePath ?: "Modified file",
                                style = MaterialTheme.typography.labelLarge,
                                color = MaterialTheme.colorScheme.primary
                            )
                            Spacer(modifier = Modifier.height(6.dp))
                            (part.diff ?: "").lines().take(60).forEach { line ->
                                val color = when {
                                    line.startsWith("+") -> Color(0xFF7EE787)
                                    line.startsWith("-") -> Color(0xFFF85149)
                                    else -> MaterialTheme.colorScheme.onSurface
                                }
                                Text(
                                    text = line,
                                    color = color,
                                    fontFamily = FontFamily.Monospace,
                                    style = MaterialTheme.typography.bodySmall
                                )
                            }
                            Spacer(modifier = Modifier.height(8.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(onClick = { hunkDecisions[part.id] = "accepted" }) {
                                    Text(if (decision == "accepted") "Accepted" else "Accept Hunk")
                                }
                                OutlinedButton(onClick = {
                                    hunkDecisions[part.id] = "rejected"
                                    state.snapshots.lastOrNull()?.let { onRevertToSeq(it.seq) }
                                }) {
                                    Text(if (decision == "rejected") "Rejected" else "Reject Hunk")
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
