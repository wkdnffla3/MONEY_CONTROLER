package app.moneyc.ledger.kt

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import app.moneyc.ledger.kt.core.parseLedger
import app.moneyc.ledger.kt.ui.LedgerTheme
import app.moneyc.ledger.kt.ui.LoginScreen
import app.moneyc.ledger.kt.ui.MainScreen
import app.moneyc.ledger.kt.ui.UiState
import java.io.File
import java.time.LocalDate
import kotlinx.serialization.json.*
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** 휴대폰 없이 화면을 그려 눌러 봄. 그림은 app/build/screens/ 에 남음 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi", application = android.app.Application::class)
class ScreenTest {
    @get:Rule val ui = createAndroidComposeRule<ComponentActivity>()

    private val today = LocalDate.parse("2026-12-29")
    private val golden = Json.parseToJsonElement(javaClass.getResource("/golden.json")!!.readText()).jsonObject
    private val data = parseLedger(golden["tx"]!!.jsonArray, golden["settings"]!!.jsonObject["base"]!!.jsonObject)
    private val opened = mutableListOf<String>()

    private fun show(dark: Boolean = false, content: @Composable () -> Unit) = ui.setContent {
        LedgerTheme(dark) { Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background, content = content) }
    }
    private fun main(state: UiState.Ready, dark: Boolean = false, onSignOut: () -> Unit = {}) = show(dark) { MainScreen(state, today, {}, onSignOut) { opened += it } }
    private fun shot(name: String) {
        ui.waitForIdle()
        val v = ui.activity.window.decorView
        val bmp = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888)
        ui.runOnUiThread { v.draw(Canvas(bmp)) }
        File("build/screens").apply { mkdirs() }.resolve("$name.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun `홈과 달 옮기기`() {
        main(UiState.Ready("a@b.c", data, 1))
        ui.onNodeWithText("2,429,990원").assertIsDisplayed()
        shot("home")
        ui.onNodeWithContentDescription("이전 달").performClick()
        ui.onNodeWithText("2026년 11월").assertIsDisplayed()
        ui.onNodeWithText("11월 잔액").assertIsDisplayed()
        ui.onNodeWithContentDescription("웹앱에서 내역 입력").performClick()
        assertEquals(listOf("?action=add"), opened)
    }

    @Test fun `내역 검색하고 자세히 보고 뒤로`() {
        main(UiState.Ready("a@b.c", data, 1))
        ui.onNodeWithText("내역").performClick()
        shot("list")
        ui.onNode(hasSetTextAction()).performTextInput("trip")
        ui.onNodeWithText("1건").assertIsDisplayed()
        ui.onNode(hasText("-12,000원") and hasClickAction()).performClick()
        ui.onNodeWithText("2026년 12월 29일 화요일 (오늘)").assertIsDisplayed()
        shot("detail")
        ui.runOnUiThread { ui.activity.onBackPressedDispatcher.onBackPressed() }
        ui.onNodeWithText("1건").assertIsDisplayed() // 검색어가 그대로 남음
    }

    @Test fun `어두운 화면과 더보기, 로그아웃 확인`() {
        var out = 0
        main(UiState.Ready("a@b.c", data, 1), dark = true) { out++ }
        shot("home-dark")
        ui.onNodeWithText("더보기").performClick()
        shot("more-dark")
        ui.onNodeWithText("로그아웃").performClick()
        assertEquals(0, out)
        ui.onAllNodesWithText("로그아웃").onLast().performClick()
        assertEquals(1, out)
    }

    @Test fun `인터넷이 없을 때 안내`() {
        main(UiState.Ready("a@b.c", data, 1_798_500_000_000, error = "서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요."))
        ui.onNodeWithText("받은 내용을 보여 드려요.", substring = true).assertIsDisplayed()
        shot("offline")
    }

    @Test fun `로그인 입력 확인`() {
        val sent = mutableListOf<Pair<String, String>>()
        show { LoginScreen(false, null, { e, p -> sent += e to p }) {} }
        ui.onNodeWithText("로그인").performClick()
        ui.onNodeWithText("이메일 주소를 확인해 주세요.").assertIsDisplayed()
        ui.onNodeWithText("이메일").performTextInput("a@b.c")
        ui.onNodeWithText("비밀번호").performTextInput("secret")
        shot("login")
        ui.onNodeWithText("로그인").performClick()
        assertEquals(listOf("a@b.c" to "secret"), sent)
    }
}
