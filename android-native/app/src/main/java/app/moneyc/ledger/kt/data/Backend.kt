package app.moneyc.ledger.kt.data

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject

data class Session(
    val userId: String,
    val email: String,
    val accessToken: String,
    val refreshToken: String,
    /** 접속 표가 끝나는 때 (1970년부터 초) */
    val expiresAt: Long,
)

/** 서버에서 받은 그대로의 가계부 (모르는 칸도 버리지 않음) */
data class Snapshot(val ledgerId: String, val tx: JsonArray, val settings: JsonObject?, val fetchedAt: Long)

/** 서버와 주고받는 일은 모두 여기로. 나중에 서버를 바꾸면 이 인터페이스의 구현만 새로 만들면 됨 */
interface Backend {
    suspend fun signIn(email: String, password: String): Session
    /** 이 기기만 로그아웃 */
    suspend fun signOut(session: Session)
    suspend fun refresh(session: Session): Session
    suspend fun fetch(session: Session): Snapshot
}

/** offline: 인터넷·서버에 닿지 못함 (로그인은 그대로 둠) */
class BackendException(message: String, val status: Int = 0, val code: String = "", val offline: Boolean = false) : Exception(message) {
    /** 접속 표가 끝났거나 틀림 */
    val unauthorized get() = status == 401
    /** 없는 칸·테이블·함수 (DB 업데이트 전) */
    val missingSchema get() = code in setOf("42703", "42P01", "42883", "PGRST200", "PGRST202", "PGRST204", "PGRST205")
}

/** 서버 오류 → 쉬운 한국어 (웹앱 lib/errors.js 와 같은 문구) */
fun koError(e: Throwable): String {
    val m = e.message.orEmpty()
    fun has(re: String) = Regex(re, RegexOption.IGNORE_CASE).containsMatchIn(m)
    return when {
        e is BackendException && e.offline -> "서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요."
        has("invalid login credentials") -> "이메일 또는 비밀번호가 맞지 않아요."
        has("email not confirmed") -> "이메일 인증을 먼저 완료해 주세요. 가입할 때 받은 메일의 링크를 눌러 주세요."
        has("rate limit|too many|security purposes") -> "요청이 너무 잦아요. 잠시 후 다시 시도해 주세요."
        has("invalid api key|no api key") -> "앱의 서버 설정이 잘못됐어요. 앱을 다시 받아 주세요."
        Regex("[가-힣]").containsMatchIn(m) -> m
        else -> "문제가 생겼어요: ${m.ifBlank { e.javaClass.simpleName }}"
    }
}
