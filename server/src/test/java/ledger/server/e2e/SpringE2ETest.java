package ledger.server.e2e;

import static ledger.server.support.TestDatabase.A;
import static ledger.server.support.TestDatabase.B;
import static org.assertj.core.api.Assertions.assertThat;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.stream.IntStream;
import ledger.server.LedgerServerApplication;
import ledger.server.support.TestDatabase;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/**
 * 0단계 시험 3 — 기존 브라우저 테스트(large: 내역 1,205건)를 스프링 상대로.
 * Postgres + 스프링을 띄우고, 화면(어댑터 src/lib/backend.js 를 넣은 빌드)을 Playwright 로 연다.
 * 실행: ./gradlew test --tests '*SpringE2ETest' -Pe2e   (node·npm 패키지·Playwright 크로미움 필요)
 */
@EnabledIfSystemProperty(named = "ledger.e2e", matches = "true")
@SpringBootTest(classes = LedgerServerApplication.class, webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class SpringE2ETest {
    static TestDatabase db;

    @LocalServerPort int port;

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        db = TestDatabase.create();
        int y = LocalDate.now().getYear();
        // tests/e2e/large.e2e.test.mjs 의 시드와 같은 줄 (가계부 = u1 = A)
        StringBuilder sql = new StringBuilder();
        IntStream.range(0, 1205).forEach(i -> sql.append(String.format(
            "insert into public.transactions (id,user_id,type,amount,category,memo,date,created_at) values ('t%05d','%s','expense',1000,'식비','m%d','%d-01-%02d',1);",
            i, A, i, y, i % 28 + 1)));
        db.exec(sql.toString());
        // 다른 가계부(B) 줄 — 화면에 섞이면 1,205 가 아니게 됨
        for (int i = 0; i < 7; i++) db.insertTx(B, "b" + i, 5000, y + "-01-0" + (i + 1));
        r.add("spring.datasource.url", () -> db.apiUrl);
        r.add("spring.datasource.username", () -> TestDatabase.API_USER);
        r.add("spring.datasource.password", () -> TestDatabase.API_PASSWORD);
        r.add("spring.datasource.hikari.maximum-pool-size", () -> 1);
        r.add("ledger.poc.trust-bearer-uid", () -> true);
        r.add("ledger.cors.origin-patterns", () -> "http://localhost:*,http://127.0.0.1:*");
    }

    static int run(File dir, String spring, String... cmd) throws Exception {
        ProcessBuilder pb = new ProcessBuilder(cmd).directory(dir).redirectErrorStream(true);
        pb.environment().put("SPRING_URL", spring);
        Process p = pb.start();
        String out = new String(p.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        boolean done = p.waitFor(5, TimeUnit.MINUTES);
        System.out.println("$ " + String.join(" ", cmd) + "\n" + out);
        return done ? p.exitValue() : -1;
    }

    @Test
    void 브라우저_테스트가_스프링_상대로_통과() throws Exception {
        File repo = TestDatabase.repo("").toFile().getCanonicalFile();
        String node = System.getenv().getOrDefault("NODE", "node");
        String spring = "http://localhost:" + port;
        assertThat(run(repo, spring, node, "tests/e2e-spring/build.mjs")).isZero();
        int code = run(repo, spring, List.of(node, "--test", "--test-reporter=spec", "tests/e2e-spring/large.spring.test.mjs").toArray(String[]::new));
        assertThat(code).as("node --test 결과 (위 출력 참고)").isZero();
    }
}
