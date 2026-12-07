package ledger.server.api;

import java.sql.SQLException;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/**
 * DB 오류를 Postgres 오류 코드 그대로 돌려준다 (supabase-js 가 받던 것과 같은 모양).
 * 화면의 보낼 목록(outbox.js isRetryable)이 코드로 "다시 보낼지/버릴지"를 정하므로 코드를 바꾸면 안 된다.
 */
@RestControllerAdvice
public class PgErrorAdvice {

    @ExceptionHandler(ApiException.class)
    ResponseEntity<Map<String, Object>> api(ApiException e) {
        return body(e.status, e.code, e.getMessage());
    }

    @ExceptionHandler(DataAccessException.class)
    ResponseEntity<Map<String, Object>> db(DataAccessException e) {
        SQLException sql = find(e);
        String code = sql == null ? null : sql.getSQLState();
        if (code == null || code.startsWith("08")) {
            // 연결 실패 = 잠깐 실패 → 503 (outbox 가 다시 보냄)
            return body(HttpStatus.SERVICE_UNAVAILABLE, code == null ? "" : code, "database unavailable");
        }
        return body(statusOf(code), code, sql.getMessage());
    }

    /** PostgREST 의 상태 코드 규칙과 비슷하게 */
    static HttpStatus statusOf(String code) {
        if (code.equals("42501")) return HttpStatus.FORBIDDEN;
        if (code.equals("23505") || code.equals("23503") || code.equals("LV409")) return HttpStatus.CONFLICT;
        if (code.startsWith("57") || code.startsWith("53")) return HttpStatus.SERVICE_UNAVAILABLE;
        return HttpStatus.BAD_REQUEST;
    }

    private static SQLException find(Throwable t) {
        for (; t != null; t = t.getCause()) if (t instanceof SQLException s) return s;
        return null;
    }

    private static ResponseEntity<Map<String, Object>> body(HttpStatus status, String code, String message) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("code", code);
        m.put("message", message);
        m.put("details", null);
        m.put("hint", null);
        return ResponseEntity.status(status).body(m);
    }
}
