package app.moneyc.ledger.kt

import app.moneyc.ledger.kt.core.extractLinks
import app.moneyc.ledger.kt.data.*
import java.nio.file.Files
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.Assert.*
import org.junit.Test

class RepositoryTest {
    private class FakeBackend : Backend {
        var refreshes = 0
        var valid = "t0"
        var refreshError: BackendException? = null
        var fetchError: BackendException? = null
        var gate: CompletableDeferred<Unit>? = null
        fun session(t: String, exp: Long = 10_000) = Session("u1", "a@b.c", t, "r-$t", exp)
        override suspend fun signIn(email: String, password: String) = session("t0")
        override suspend fun signOut(session: Session) = throw BackendException("", offline = true)
        override suspend fun refresh(session: Session): Session { refreshError?.let { throw it }; refreshes++; valid = "t$refreshes"; return session(valid) }
        override suspend fun fetch(session: Session): Snapshot {
            gate?.await(); fetchError?.let { throw it }
            if (session.accessToken != valid) throw BackendException("JWT expired", 401)
            return Snapshot("L1", buildJsonArray { addJsonObject { put("id", "a"); put("모르는칸", 1) } }, null, 5)
        }
    }
    private class MemSessions(var s: Session? = null) : SessionStore { override fun read() = s; override fun write(s: Session?) { this.s = s } }
    private val dir = Files.createTempDirectory("ledger").toFile()
    private val files = FileSnapshotStore(dir)
    private val b = FakeBackend()
    private fun repo(store: SessionStore, nowMs: Long = 0) = LedgerRepository(b, store, files) { nowMs }

    @Test fun `받은 사본은 그대로 남고 다른 계정에는 안 보인다`() = runBlocking {
        val r = repo(MemSessions()); r.signIn("a@b.c", "x"); r.load()
        val c = repo(MemSessions(b.session("t0"))); c.restore()
        assertTrue(c.cached()!!.tx.toString().contains("모르는칸"))
        assertNull(files.read("다른계정"))
    }

    @Test fun `끝나 가는 로그인 표는 동시에 불러와도 한 번만 새로 받는다`() = runBlocking {
        val store = MemSessions(b.session("t0", exp = 30)); val r = repo(store); r.restore()
        List(5) { async { r.load() } }.awaitAll()
        assertEquals(1, b.refreshes); assertEquals("t1", store.s!!.accessToken)
    }

    @Test fun `서버가 표를 거절하면 새로 받아 다시 시도한다`() = runBlocking {
        b.valid = "other"; val r = repo(MemSessions(b.session("t0"))); r.restore()
        r.load(); assertEquals(1, b.refreshes)
    }

    @Test fun `인터넷이 없으면 로그인과 사본을 지키고, 서버가 거절하면 지운다`() = runBlocking {
        val store = MemSessions(); val r = repo(store); r.signIn("a@b.c", "x"); r.load()
        b.valid = "other"; b.refreshError = BackendException("", offline = true)
        assertTrue(runCatching { r.load() }.exceptionOrNull() is BackendException)
        assertNotNull(store.s); assertNotNull(r.cached())
        b.refreshError = BackendException("Invalid Refresh Token", 400)
        assertTrue(runCatching { r.load() }.exceptionOrNull() is SignedOutException)
        assertNull(store.s); assertNull(files.read("u1"))
    }

    @Test fun `로그아웃한 뒤 늦게 온 응답은 저장하지 않는다`() = runBlocking {
        val store = MemSessions(); val r = repo(store); r.signIn("a@b.c", "x")
        b.gate = CompletableDeferred()
        val late = async { runCatching { r.load() } }
        kotlinx.coroutines.yield()
        r.signOut() // 서버에 닿지 못해도 이 기기에서는 로그아웃
        b.gate!!.complete(Unit)
        assertTrue(late.await().exceptionOrNull() is SignedOutException)
        assertNull(store.s); assertNull(files.read("u1"))
    }

    @Test fun `서버 요청 - 쪽 나눠 읽기, 옛 DB, 오류 구분`() = runBlocking {
        val seen = mutableListOf<String>()
        var noTime = false; var status = 200
        val server = MockWebServer()
        server.dispatcher = object : Dispatcher() { override fun dispatch(request: RecordedRequest): MockResponse {
            val u = request.path!!
            synchronized(seen) { seen += "${request.method} $u ${request.getHeader("Authorization")}" }
            val q = u.substringAfter('?', "")
            val (code, body) = when {
                u.startsWith("/auth") -> if (status == 200) 200 to """{"access_token":"T","refresh_token":"R","expires_in":3600,"user":{"id":"u1","email":"a@b.c"}}""" else status to """{"code":400,"error_code":"invalid_credentials","msg":"Invalid login credentials"}"""
                "my_ledger" in u -> 200 to """{"ledger_id":"L9"}"""
                "settings" in u -> 200 to "[]"
                noTime && "tx_time" in q -> 400 to """{"code":"42703","message":"column transactions.tx_time does not exist"}"""
                "offset=0" in q -> 200 to """[{"id":"a"},{"id":"b"}]"""
                else -> 200 to """[{"id":"c"}]"""
            }
            return MockResponse().setResponseCode(code).setBody(body)
        } }
        server.start()
        val port = server.port
        try {
            val s = SupabaseBackend("http://127.0.0.1:${server.port}", "anon", { 1_000_000 }, pageSize = 2)
            val login = s.signIn("a@b.c", "pw")
            assertEquals(4600, login.expiresAt)
            val snap = s.fetch(login)
            assertEquals("L9", snap.ledgerId); assertEquals(3, snap.tx.size); assertNull(snap.settings)
            assertTrue(seen.any { "order=id.asc&offset=2&limit=2 Bearer T" in it })
            noTime = true
            assertEquals(3, s.fetch(login).tx.size)
            status = 400
            assertEquals("이메일 또는 비밀번호가 맞지 않아요.", koError(runCatching { s.signIn("a@b.c", "x") }.exceptionOrNull()!!))
        } finally { server.shutdown() }
        val down = runCatching { SupabaseBackend("http://127.0.0.1:$port", "anon").signIn("a", "b") }.exceptionOrNull() as BackendException
        assertTrue(down.offline)
    }

    @Test fun `메모 링크`() {
        assertEquals(listOf("https://a.com/x", "https://ko.wikipedia.org/wiki/서울_(도시)"), extractLinks("(https://a.com/x). https://ko.wikipedia.org/wiki/서울_(도시), javascript:alert(1)"))
    }
}
