package ledger.server.api;

import static ledger.server.support.TestDatabase.A;
import static ledger.server.support.TestDatabase.B;
import static ledger.server.support.TestDatabase.C;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;
import ledger.server.LedgerServerApplication;
import ledger.server.support.TestDatabase;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/** 0단계 시험 1 — HTTP 로 GET /api/transactions 를 A·B 번갈아 (풀 크기 1) */
@SpringBootTest(classes = LedgerServerApplication.class, webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class TransactionsApiTest {
    static TestDatabase db;
    static final ObjectMapper JSON = new ObjectMapper();
    static final HttpClient HTTP = HttpClient.newHttpClient();

    @LocalServerPort int port;

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        db = TestDatabase.create();
        // A 1,205줄 (1,000줄 넘음 → 나눠 받기), B 3줄
        StringBuilder sql = new StringBuilder();
        IntStream.range(0, 1205).forEach(i -> sql.append(String.format(
            "insert into public.transactions (id,user_id,type,amount,category,memo,date,tags,created_at) values ('t%05d','%s','expense',%d,'식비','m%d','2026-01-%02d','[\"여행\"]',1);",
            i, A, 1000 + i, i, i % 28 + 1)));
        db.exec(sql.toString());
        for (int i = 0; i < 3; i++) db.insertTx(B, "b" + i, 2000 + i, "2026-12-0" + (i + 1));
        db.exec("insert into public.ledger_members (user_id, ledger_id) values ('" + C + "', '" + A + "')");
        r.add("spring.datasource.url", () -> db.apiUrl);
        r.add("spring.datasource.username", () -> TestDatabase.API_USER);
        r.add("spring.datasource.password", () -> TestDatabase.API_PASSWORD);
        r.add("spring.datasource.hikari.maximum-pool-size", () -> 1);
        r.add("ledger.poc.trust-bearer-uid", () -> true);
    }

    HttpResponse<String> get(UUID uid, String query) throws Exception {
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/transactions" + query));
        if (uid != null) b.header("Authorization", "Bearer poc:" + uid);
        return HTTP.send(b.build(), HttpResponse.BodyHandlers.ofString());
    }

    JsonNode rows(UUID uid, String query) throws Exception {
        HttpResponse<String> r = get(uid, query);
        assertThat(r.statusCode()).as(r.body()).isEqualTo(200);
        return JSON.readTree(r.body());
    }

    @Test
    void A와_B를_번갈아_요청해도_B는_A의_줄을_못_봄() throws Exception {
        for (int round = 0; round < 20; round++) {
            JsonNode b = rows(B, "?select=id,amount&order=id.asc&offset=0&limit=1000");
            assertThat(b).hasSize(3);
            b.forEach(row -> assertThat(row.get("id").asText()).startsWith("b"));
            JsonNode a = rows(A, "?select=id&order=id.asc&offset=0&limit=1000");
            assertThat(a).hasSize(1000);
            a.forEach(row -> assertThat(row.get("id").asText()).startsWith("t"));
        }
    }

    @Test
    void 천_줄씩_나눠_받으면_전부_받음_그리고_한_번에_천_줄이_최대() throws Exception {
        List<String> all = new ArrayList<>();
        for (int from = 0; ; from += 1000) {
            JsonNode page = rows(A, "?select=id&order=id.asc&offset=" + from + "&limit=5000");
            assertThat(page.size()).isLessThanOrEqualTo(1000);
            page.forEach(r -> all.add(r.get("id").asText()));
            if (page.size() < 1000) break;
        }
        assertThat(all).hasSize(1205).doesNotHaveDuplicates().isSorted();
        assertThat(rows(C, "?select=id&offset=1000&limit=1000")).hasSize(205); // 공유 참여자
    }

    @Test
    void PostgREST와_같은_모양의_값() throws Exception {
        JsonNode r = rows(A, "?select=id,type,amount,category,memo,date,created_at,member_id,tags,card_id,inst_months,version&limit=1").get(0);
        assertThat(r.get("id").asText()).isEqualTo("t00000");
        assertThat(r.get("amount").isNumber()).isTrue();
        assertThat(r.get("date").asText()).isEqualTo("2026-01-01");
        assertThat(r.get("tags").isArray()).isTrue();
        assertThat(r.get("member_id").isNull()).isTrue();
        assertThat(r.get("version").asInt()).isEqualTo(1);
    }

    @Test
    void 없는_칸이면_42703_화면이_아래_칸_묶음으로_다시_시도() throws Exception {
        HttpResponse<String> r = get(A, "?select=id,no_such_col");
        assertThat(r.statusCode()).isEqualTo(400);
        assertThat(JSON.readTree(r.body()).get("code").asText()).isEqualTo("42703");
    }

    @Test
    void 이상한_칸_이름과_로그인_없음은_거절() throws Exception {
        assertThat(get(A, "?select=id;drop%20table%20x").statusCode()).isEqualTo(400);
        assertThat(get(A, "?select=id&order=amount.asc").statusCode()).isEqualTo(400);
        HttpResponse<String> r = get(null, "");
        assertThat(r.statusCode()).isEqualTo(401);
        assertThat(JSON.readTree(r.body()).get("code").asText()).isEqualTo("PGRST301");
    }

    @Test
    void 테이블_주인_계정_설정이면_스프링이_뜨지_않음() {
        TestDatabase other = TestDatabase.create();
        String[] owner = { "--spring.datasource.url=" + other.apiUrl, "--spring.datasource.username=postgres",
            "--spring.datasource.password=postgres", "--server.port=0" };
        if (TestDatabase.kind().startsWith("Testcontainers")) {
            owner[1] = "--spring.datasource.username=test";
            owner[2] = "--spring.datasource.password=test";
        }
        assertThatThrownBy(() -> new SpringApplicationBuilder(LedgerServerApplication.class).run(owner).close())
            .hasRootCauseInstanceOf(ledger.server.db.DbRoleGuard.UnsafeDbRoleException.class);
    }
}
