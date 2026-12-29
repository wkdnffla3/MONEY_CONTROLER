package app.moneyc.ledger.kt.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import app.moneyc.ledger.kt.core.Categories
import app.moneyc.ledger.kt.core.Member

/** 웹앱 styles.css 와 같은 색 */
class LedgerColors(val income: Color, val incomeSoft: Color, val expense: Color, val palette: List<Color>, val other: Color) {
    fun category(cats: Categories, name: String): Color {
        val i = cats.expense.indexOfFirst { it.name == name }
        return if (i < 0) other else palette[i % palette.size]
    }
    // 사람 색은 웹앱 lib/members.js 처럼 1·3·2·4… 순서
    fun member(m: Member?): Color = if (m == null) other else palette[MEMBER_ORDER[m.color % MEMBER_ORDER.size]]
    private companion object { val MEMBER_ORDER = listOf(0, 2, 1, 3, 4, 5, 6, 7, 8, 9) }
}

private fun colors(vararg v: Long) = v.map { Color(it) }
private val Light = LedgerColors(
    Color(0xFF2F6FB0), Color(0xFFE1ECF7), Color(0xFFC2533A),
    colors(0xFF2F5D50, 0xFFC2533A, 0xFF2F6FB0, 0xFFD39B2A, 0xFF7B5EA7, 0xFF3F9A8C, 0xFFB5577F, 0xFF7A8A3A, 0xFF8A6D55, 0xFF5B7FA3), Color(0xFF9A9488),
)
private val Dark = LedgerColors(
    Color(0xFF7FB2E5), Color(0xFF1F2C3A), Color(0xFFE9886F),
    colors(0xFF7CC0A8, 0xFFE9886F, 0xFF7FB2E5, 0xFFE6BB5C, 0xFFB39AD8, 0xFF6FCABB, 0xFFE08BB0, 0xFFB2C46A, 0xFFC4A487, 0xFF93B4D6), Color(0xFF8F8A7F),
)
private val LightScheme = lightColorScheme(
    primary = Color(0xFF2F5D50), onPrimary = Color.White, primaryContainer = Color(0xFFDCE9E3), onPrimaryContainer = Color(0xFF1D1B17),
    secondaryContainer = Color(0xFFDCE9E3), onSecondaryContainer = Color(0xFF1D1B17),
    background = Color(0xFFF4F1EA), onBackground = Color(0xFF1D1B17), surface = Color(0xFFF4F1EA), onSurface = Color(0xFF1D1B17),
    surfaceContainer = Color(0xFFFFFDF8), surfaceContainerLow = Color(0xFFFFFDF8), surfaceContainerHigh = Color(0xFFF9F6EF), surfaceContainerHighest = Color(0xFFEDE8DC),
    surfaceVariant = Color(0xFFF9F6EF), onSurfaceVariant = Color(0xFF6F6A5F), outline = Color(0xFF9A9488), outlineVariant = Color(0xFFE4DED1), error = Color(0xFFC2533A),
)
private val DarkScheme = darkColorScheme(
    primary = Color(0xFF7CC0A8), onPrimary = Color(0xFF10201A), primaryContainer = Color(0xFF25362F), onPrimaryContainer = Color(0xFFEFEAE0),
    secondaryContainer = Color(0xFF25362F), onSecondaryContainer = Color(0xFFEFEAE0),
    background = Color(0xFF15140F), onBackground = Color(0xFFEFEAE0), surface = Color(0xFF15140F), onSurface = Color(0xFFEFEAE0),
    surfaceContainer = Color(0xFF1F1D18), surfaceContainerLow = Color(0xFF1F1D18), surfaceContainerHigh = Color(0xFF26241E), surfaceContainerHighest = Color(0xFF36332B),
    surfaceVariant = Color(0xFF26241E), onSurfaceVariant = Color(0xFFA39D90), outline = Color(0xFF8F8A7F), outlineVariant = Color(0xFF36332B), error = Color(0xFFE9886F),
)

val LocalLedgerColors = staticCompositionLocalOf { Light }

@Composable
fun LedgerTheme(dark: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    CompositionLocalProvider(LocalLedgerColors provides if (dark) Dark else Light) {
        MaterialTheme(colorScheme = if (dark) DarkScheme else LightScheme, content = content)
    }
}
