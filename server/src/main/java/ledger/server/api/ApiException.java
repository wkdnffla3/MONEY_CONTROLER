package ledger.server.api;

import org.springframework.http.HttpStatus;

/** PostgREST 와 같은 모양의 오류 {code, message, details, hint} 로 내보낼 오류 */
public class ApiException extends RuntimeException {
    public final HttpStatus status;
    public final String code;

    public ApiException(HttpStatus status, String code, String message) {
        super(message);
        this.status = status;
        this.code = code;
    }
}
