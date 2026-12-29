package app.moneyc.ledger.kt.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/** 로그인이 풀려서 다시 로그인해야 함 */
class SignedOutException : Exception("로그인이 풀렸어요. 다시 로그인해 주세요.")

/** 로그인 상태와 가계부 사본 관리. 가계부 데이터는 읽기만 함 (1단계) */
class LedgerRepository(
    private val backend: Backend,
    private val sessions: SessionStore,
    private val snapshots: SnapshotStore,
    private val now: () -> Long = System::currentTimeMillis,
) {
    private val lock = Mutex()
    private var session: Session? = null

    /** 저장된 로그인으로 시작. 없으면 null */
    suspend fun restore(): Session? = lock.withLock { withContext(Dispatchers.IO) { sessions.read() }.also { session = it } }

    suspend fun cached(): Snapshot? = session?.let { s -> withContext(Dispatchers.IO) { snapshots.read(s.userId) } }

    suspend fun signIn(email: String, password: String): Session = lock.withLock {
        val s = backend.signIn(email, password)
        save(s)
        s
    }

    /** 서버에서 새로 받아 사본까지 갱신 */
    suspend fun load(): Snapshot {
        val s = fresh(rejected = null)
        val snap = try {
            backend.fetch(s)
        } catch (e: BackendException) {
            if (!e.unauthorized) throw e
            backend.fetch(fresh(rejected = s.accessToken)) // 표가 막 끝난 경우: 새로 받아 한 번만 다시
        }
        lock.withLock {
            // 받는 사이 로그아웃했거나 다른 계정이 됐으면 사본을 남기지 않음
            if (session?.userId != s.userId) throw SignedOutException()
            withContext(Dispatchers.IO) { runCatching { snapshots.write(s.userId, snap) } } // 저장 공간이 없어도 화면에는 보여 줌
        }
        return snap
    }

    /** 인터넷이 없어도 이 기기에서는 항상 로그아웃됨 */
    suspend fun signOut() {
        val old = session
        lock.withLock { forget() }
        if (old != null) withTimeoutOrNull(5_000) { runCatching { backend.signOut(old) } }
    }

    // 새 표는 한 번에 하나만 받음 (같은 refresh 토큰을 두 번 쓰면 서버가 로그인을 끊을 수 있음)
    private suspend fun fresh(rejected: String?): Session = lock.withLock {
        val s = session ?: throw SignedOutException()
        if (s.accessToken != rejected && s.expiresAt - now() / 1000 > 60) return s
        try {
            // 새 표를 받는 도중 화면이 닫혀도 끝까지 저장 (안 그러면 옛 토큰만 남아 로그인이 풀림)
            withContext(NonCancellable) { backend.refresh(s).also { save(it) } }
        } catch (e: BackendException) {
            if (e.offline || e.status == 429 || e.status == 0) throw e
            forget()
            throw SignedOutException()
        }
    }

    private suspend fun save(s: Session) = withContext(NonCancellable + Dispatchers.IO) { sessions.write(s); session = s }
    private suspend fun forget() = withContext(NonCancellable + Dispatchers.IO) { session = null; sessions.write(null); snapshots.clear() }
}
