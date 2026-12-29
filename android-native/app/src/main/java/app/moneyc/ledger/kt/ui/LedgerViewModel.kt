package app.moneyc.ledger.kt.ui

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.moneyc.ledger.kt.core.LedgerData
import app.moneyc.ledger.kt.core.parseLedger
import app.moneyc.ledger.kt.data.LedgerRepository
import app.moneyc.ledger.kt.data.SignedOutException
import app.moneyc.ledger.kt.data.Snapshot
import app.moneyc.ledger.kt.data.koError
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

sealed interface UiState {
    data object Starting : UiState
    data class SignedOut(val busy: Boolean = false, val message: String? = null) : UiState
    data class Ready(
        val email: String,
        /** 아직 한 번도 못 받았으면 null */
        val data: LedgerData? = null,
        val fetchedAt: Long = 0,
        val refreshing: Boolean = false,
        val error: String? = null,
    ) : UiState
}

private const val AUTO_REFRESH_MS = 30_000L

class LedgerViewModel(private val repo: LedgerRepository) : ViewModel() {
    private val _state = MutableStateFlow<UiState>(UiState.Starting)
    val state: StateFlow<UiState> = _state

    private var loading: Job? = null
    private var lastTry = 0L

    init {
        viewModelScope.launch {
            val s = repo.restore()
            if (s == null) { _state.value = UiState.SignedOut(); return@launch }
            _state.value = UiState.Ready(s.email)
            repo.cached()?.let { show(it) }
            refresh()
        }
    }

    fun signIn(email: String, password: String) {
        if ((_state.value as? UiState.SignedOut)?.busy != false) return
        _state.value = UiState.SignedOut(busy = true)
        viewModelScope.launch {
            try {
                val s = repo.signIn(email.trim(), password)
                _state.value = UiState.Ready(s.email)
                refresh()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.value = UiState.SignedOut(message = koError(e))
            }
        }
    }

    fun refresh() {
        if (_state.value !is UiState.Ready || loading?.isActive == true) return
        lastTry = System.currentTimeMillis()
        loading = viewModelScope.launch {
            ready { it.copy(refreshing = true) }
            try {
                show(repo.load())
                ready { it.copy(refreshing = false, error = null) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: SignedOutException) {
                _state.value = UiState.SignedOut(message = e.message)
            } catch (e: Exception) {
                ready { it.copy(refreshing = false, error = koError(e)) }
            }
        }
    }

    /** 앱으로 돌아왔을 때 */
    fun onReturn() { if (System.currentTimeMillis() - lastTry > AUTO_REFRESH_MS) refresh() }

    fun signOut() {
        viewModelScope.launch {
            loading?.cancelAndJoin()
            _state.value = UiState.Starting
            repo.signOut()
            _state.value = UiState.SignedOut()
        }
    }

    private suspend fun show(s: Snapshot) {
        val data = withContext(Dispatchers.Default) { parseLedger(s.tx, s.settings) }
        ready { it.copy(data = data, fetchedAt = s.fetchedAt) }
    }

    private fun ready(change: (UiState.Ready) -> UiState.Ready) = _state.update { if (it is UiState.Ready) change(it) else it }
}
