package app.moneyc.ledger.kt.data

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put

private const val PAGE = 1000 // 서버가 한 번에 주는 최대 줄 수
private const val MAX_PAGES = 500
private const val TX_COLS = "id,type,amount,category,memo,date,created_at,member_id,tags,card_id,inst_months,tx_time"

class SupabaseBackend(
    private val url: String,
    private val key: String,
    private val now: () -> Long = System::currentTimeMillis,
    private val pageSize: Int = PAGE,
) : Backend {

    override suspend fun signIn(email: String, password: String): Session =
        session(call("POST", "/auth/v1/token?grant_type=password", null, buildJsonObject { put("email", email); put("password", password) }))

    override suspend fun refresh(session: Session): Session =
        session(call("POST", "/auth/v1/token?grant_type=refresh_token", null, buildJsonObject { put("refresh_token", session.refreshToken) }))

    override suspend fun signOut(session: Session) {
        call("POST", "/auth/v1/logout?scope=local", session.accessToken, JsonObject(emptyMap()))
    }

    override suspend fun fetch(session: Session): Snapshot = coroutineScope {
        val token = session.accessToken
        val startedAt = now()
        // 어느 가계부를 볼지는 서버가 정함 (공유 가계부 참여 중이면 그 가계부)
        val ledger = async {
            try {
                (call("POST", "/rest/v1/rpc/my_ledger", token, JsonObject(emptyMap())) as? JsonObject).text("ledger_id") ?: session.userId
            } catch (e: BackendException) {
                if (e.missingSchema) session.userId else throw e
            }
        }
        val settings = async { (call("GET", "/rest/v1/settings?select=*&limit=1", token) as? JsonArray)?.firstOrNull() as? JsonObject }
        val tx = async {
            try { allRows(token, TX_COLS) } catch (e: BackendException) { if (e.missingSchema) allRows(token, "*") else throw e }
        }
        Snapshot(ledger.await(), tx.await(), settings.await(), startedAt)
    }

    /** ID 순으로 1,000줄씩 끝까지 (웹앱 lib/fetchAll.js 와 같은 방법) */
    private suspend fun allRows(token: String, cols: String): JsonArray {
        val rows = ArrayList<JsonElement>()
        for (page in 0 until MAX_PAGES) {
            val list = call("GET", "/rest/v1/transactions?select=$cols&order=id.asc&offset=${page * pageSize}&limit=$pageSize", token) as? JsonArray
                ?: throw BackendException("서버 응답을 읽지 못했어요.")
            rows.addAll(list)
            if (list.size < pageSize) break
        }
        return JsonArray(rows)
    }

    private fun session(e: JsonElement): Session {
        val o = e as? JsonObject
        val user = o?.get("user") as? JsonObject
        val expiresIn = (o?.get("expires_in") as? JsonPrimitive)?.longOrNull ?: 3600
        return Session(
            userId = user.text("id") ?: throw BackendException("서버 응답을 읽지 못했어요."),
            email = user.text("email").orEmpty(),
            accessToken = o.text("access_token") ?: throw BackendException("서버 응답을 읽지 못했어요."),
            refreshToken = o.text("refresh_token") ?: throw BackendException("서버 응답을 읽지 못했어요."),
            expiresAt = now() / 1000 + expiresIn, // 휴대폰 시계가 틀려도 맞게, 받은 순간부터 셈
        )
    }

    private suspend fun call(method: String, path: String, token: String?, body: JsonObject? = null): JsonElement = withContext(Dispatchers.IO) {
        val c = try { URL(url + path).openConnection() as HttpURLConnection } catch (e: IOException) { throw BackendException(e.message.orEmpty(), offline = true) }
        try {
            c.requestMethod = method
            c.connectTimeout = 10_000
            c.readTimeout = 20_000
            c.instanceFollowRedirects = false // 로그인 표를 다른 주소로 보내지 않게
            c.setRequestProperty("apikey", key)
            c.setRequestProperty("Authorization", "Bearer ${token ?: key}")
            c.setRequestProperty("Accept", "application/json")
            if (body != null) {
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json")
                c.outputStream.use { it.write(body.toString().toByteArray()) }
            }
            val status = c.responseCode
            val text = (if (status < 400) c.inputStream else c.errorStream)?.use { it.readBytes().toString(Charsets.UTF_8) }.orEmpty()
            if (status in 200..299) {
                if (text.isBlank()) JsonNull else Json.parseToJsonElement(text)
            } else {
                val err = runCatching { Json.parseToJsonElement(text) as? JsonObject }.getOrNull()
                val message = err.text("message") ?: err.text("msg") ?: err.text("error_description") ?: "HTTP $status"
                throw BackendException(message, status, err.text("code") ?: err.text("error_code") ?: "", offline = status >= 500)
            }
        } catch (e: IOException) {
            throw BackendException(e.message.orEmpty(), offline = true)
        } catch (e: SerializationException) {
            throw BackendException("서버 응답을 읽지 못했어요.", offline = true) // 와이파이 로그인 화면 등이 대신 응답한 경우
        } finally {
            c.disconnect()
        }
    }
}

private fun JsonObject?.text(k: String): String? = (this?.get(k) as? JsonPrimitive)?.contentOrNull
