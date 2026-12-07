package ledger.server.auth;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Optional;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * 요청한 사람 알아내기 — 0단계 시험용.
 * 진짜 로그인 확인(Supabase JWT 검증)은 2단계에서 Spring Security 로 만든다.
 * 시험용 모드(ledger.poc.trust-bearer-uid=true)에서만 "Authorization: Bearer poc:<UUID>" 를 믿는다.
 * 기본값은 꺼짐 → 모든 요청이 401.
 */
@Component
public class CurrentUser {
    private final boolean trustBearerUid;

    public CurrentUser(@Value("${ledger.poc.trust-bearer-uid:false}") boolean trustBearerUid) {
        this.trustBearerUid = trustBearerUid;
    }

    public Optional<UUID> of(HttpServletRequest req) {
        if (!trustBearerUid) return Optional.empty();
        String h = req.getHeader("Authorization");
        if (h == null || !h.startsWith("Bearer poc:")) return Optional.empty();
        try {
            return Optional.of(UUID.fromString(h.substring("Bearer poc:".length()).trim()));
        } catch (IllegalArgumentException e) {
            return Optional.empty();
        }
    }
}
