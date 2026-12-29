package app.moneyc.ledger.kt

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.statusBars
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import app.moneyc.ledger.kt.ui.LedgerTheme
import app.moneyc.ledger.kt.ui.LedgerViewModel
import app.moneyc.ledger.kt.ui.LoginScreen
import app.moneyc.ledger.kt.ui.MainScreen
import app.moneyc.ledger.kt.ui.TestDbBar
import app.moneyc.ledger.kt.ui.UiState
import java.time.LocalDate

class MainActivity : ComponentActivity() {
    private val vm: LedgerViewModel by viewModels { viewModelFactory { initializer { LedgerViewModel((application as LedgerApp).repository) } } }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            LedgerTheme {
                Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                    val state by vm.state.collectAsStateWithLifecycle()
                    var today by remember { mutableStateOf(LocalDate.now()) }
                    LifecycleResumeEffect(Unit) {
                        today = LocalDate.now() // 날짜는 기기 시간 기준. 자정을 넘겨 돌아오면 바뀜
                        vm.onReturn()
                        onPauseOrDispose {}
                    }
                    Column(Modifier.fillMaxSize()) {
                        if (BuildConfig.TEST_DB) TestDbBar()
                        // 테스트 DB 띠가 상태 표시줄 자리를 이미 비웠으면 아래 화면이 또 비우지 않게
                        Box(if (BuildConfig.TEST_DB) Modifier.weight(1f).consumeWindowInsets(WindowInsets.statusBars) else Modifier.weight(1f)) {
                            when (val s = state) {
                                UiState.Starting -> {}
                                is UiState.SignedOut -> LoginScreen(s.busy, s.message, vm::signIn, ::openWeb)
                                is UiState.Ready -> MainScreen(s, today, vm::refresh, vm::signOut, ::openWeb)
                            }
                        }
                    }
                }
            }
        }
    }

    /** 기존 가계부 앱이 있으면 그 앱으로, 없으면 브라우저로 열림 */
    private fun openWeb(path: String) {
        if (BuildConfig.WEB_URL.isEmpty()) {
            Toast.makeText(this, "테스트 DB 앱에서는 실제 웹앱을 열지 않아요.", Toast.LENGTH_LONG).show()
            return
        }
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(BuildConfig.WEB_URL + path)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, "웹앱을 열 브라우저가 없어요.", Toast.LENGTH_LONG).show()
        }
    }
}
