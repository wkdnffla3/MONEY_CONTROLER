package app.moneyc.ledger.kt.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.AutofillNode
import androidx.compose.ui.autofill.AutofillType
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalAutofill
import androidx.compose.ui.platform.LocalAutofillTree
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp

private val EMAIL = Regex("""^\S+@\S+\.\S+$""")

@OptIn(ExperimentalComposeUiApi::class)
@Composable
fun LoginScreen(busy: Boolean, message: String?, onSignIn: (String, String) -> Unit, onWeb: (String) -> Unit) {
    var email by rememberSaveable { mutableStateOf("") }
    var pw by remember { mutableStateOf("") } // 비밀번호는 화면 상태로도 저장하지 않음
    var check by remember { mutableStateOf<String?>(null) }
    val submit = {
        check = when {
            !EMAIL.matches(email.trim()) -> "이메일 주소를 확인해 주세요."
            pw.isEmpty() -> "비밀번호를 입력해 주세요."
            else -> null
        }
        if (check == null && !busy) onSignIn(email, pw)
    }
    Column(
        Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Spacer(Modifier.height(48.dp))
        Text("가계부", style = MaterialTheme.typography.headlineLarge, fontWeight = FontWeight.Bold)
        Text("웹앱에서 쓰던 이메일과 비밀번호로 로그인해 주세요.", color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(8.dp))
        OutlinedTextField(
            email, { email = it }, Modifier.fillMaxWidth().autofill(AutofillType.EmailAddress) { email = it },
            label = { Text("이메일") }, singleLine = true, enabled = !busy,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
        )
        OutlinedTextField(
            pw, { pw = it }, Modifier.fillMaxWidth().autofill(AutofillType.Password) { pw = it },
            label = { Text("비밀번호") }, singleLine = true, enabled = !busy, visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { submit() }),
        )
        (check ?: message)?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        Button(submit, Modifier.fillMaxWidth().height(52.dp), enabled = !busy) { Text(if (busy) "로그인하는 중…" else "로그인") }
        TextButton({ onWeb("") }, Modifier.align(Alignment.CenterHorizontally)) { Text("회원가입·비밀번호 찾기는 웹앱에서") }
    }
}

/** 비밀번호 관리자가 채울 수 있게 */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun Modifier.autofill(type: AutofillType, onFill: (String) -> Unit): Modifier {
    val fill by rememberUpdatedState(onFill)
    val node = remember { AutofillNode(listOf(type), onFill = { fill(it) }) }
    val autofill = LocalAutofill.current
    LocalAutofillTree.current += node
    return onGloballyPositioned { node.boundingBox = it.boundsInWindow() }
        .onFocusChanged { if (node.boundingBox != null) autofill?.run { if (it.isFocused) requestAutofillForNode(node) else cancelAutofillForNode(node) } }
}
