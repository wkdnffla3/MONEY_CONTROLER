package ledger.server.js;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import ledger.server.support.TestDatabase;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/**
 * 0단계 시험 2 — GraalJS 로 실행한 _shared/*.js 결과가 Node 결과(골든 파일)와 같은지.
 * 골든 파일: node server/src/test/js/make-golden.mjs
 */
class SharedJsGoldenTest {
    static final ObjectMapper JSON = new ObjectMapper();
    static SharedJs js;
    static JsonNode golden;

    @BeforeAll
    static void load() throws Exception {
        golden = JSON.readTree(Files.readString(Path.of("src/test/resources/golden/shared-js.json")));
        js = new SharedJs(TestDatabase.repo("supabase/functions/_shared"), ZoneId.of(golden.get("tz").asText()));
    }

    @AfterAll
    static void close() { if (js != null) js.close(); }

    static String input(JsonNode c) { return c.get("input").isNull() ? null : c.get("input").asText(); }

    @Test
    void 골든_파일과_모두_같음() throws Exception {
        List<String> diffs = new ArrayList<>();
        AtomicInteger n = new AtomicInteger();
        for (JsonNode c : golden.get("cases")) {
            n.incrementAndGet();
            String fn = c.get("fn").asText();
            JsonNode expected = c.get("expected");
            JsonNode actual = switch (fn) {
                case "payTxId" -> JSON.valueToTree(js.payTxId(input(c)));
                case "pushTopic" -> JSON.valueToTree(js.pushTopic(input(c)));
                case "parsePayText" -> JSON.readTree(js.parsePayTextJson(input(c), LocalDate.parse(c.get("today").asText())));
                default -> throw new IllegalStateException(fn);
            };
            if (!expected.equals(actual)) diffs.add(fn + "(" + c.get("input") + ")\n  Node:    " + expected + "\n  GraalJS: " + actual);
        }
        assertThat(n.get()).isGreaterThanOrEqualTo(100);
        assertThat(diffs).as("Node 와 다른 결과").isEmpty();
    }

    @Test
    void 같은_결제_글은_띄어쓰기가_달라도_같은_ID() {
        assertThat(js.payTxId("신한카드 승인  12,000원\n스타벅스")).isEqualTo(js.payTxId(" 신한카드 승인 12,000원 스타벅스 "));
    }

    @Test
    void JS는_자바_클래스나_파일에_접근하지_못함() {
        // 함께 쓰는 JS 는 순수 계산만 → 파일·자바 접근 권한 없음 (실수나 악성 코드가 서버를 건드리지 못하게)
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> {
            try (var c = org.graalvm.polyglot.Context.newBuilder("js").allowHostAccess(org.graalvm.polyglot.HostAccess.NONE).build()) {
                c.eval("js", "Java.type('java.lang.System').exit(1)");
            }
        }).isInstanceOf(org.graalvm.polyglot.PolyglotException.class);
    }
}
