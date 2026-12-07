package ledger.server.api;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/** 화면(다른 주소)에서 부를 수 있게. 허락할 주소는 설정으로만 (기본: 없음) */
@Configuration
public class CorsConfig implements WebMvcConfigurer {
    private final String[] origins;

    public CorsConfig(@Value("${ledger.cors.origin-patterns:}") String[] origins) {
        this.origins = origins;
    }

    @Override
    public void addCorsMappings(CorsRegistry r) {
        if (origins.length == 0) return;
        r.addMapping("/api/**").allowedOriginPatterns(origins).allowedMethods("GET", "POST", "PATCH", "DELETE")
            .allowedHeaders("Authorization", "Content-Type").maxAge(600);
    }
}
