package ledger.server.js;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.time.ZoneId;
import org.graalvm.polyglot.Context;
import org.graalvm.polyglot.Engine;
import org.graalvm.polyglot.HostAccess;
import org.graalvm.polyglot.PolyglotAccess;
import org.graalvm.polyglot.Source;
import org.graalvm.polyglot.Value;
import org.graalvm.polyglot.io.IOAccess;

/**
 * 브라우저·Edge Function 이 함께 쓰는 JS 파일(supabase/functions/_shared/*.js)을 자바 안에서 그대로 실행 (GraalJS).
 * 같은 파일을 쓰므로 payTxId(자동 저장 내역 ID) 같은 결과가 어긋날 수 없다.
 *
 * <p>JS 에는 파일·네트워크·자바 클래스 접근을 주지 않는다(순수 계산만). Context 는 여러 스레드에서 동시에 쓸 수 없어서
 * 시험판은 synchronized 로 하나만 쓴다 (운영에선 스레드마다 Context 또는 풀).
 */
public final class SharedJs implements AutoCloseable {
    private static final Engine ENGINE = Engine.newBuilder("js").option("engine.WarnInterpreterOnly", "false").build();
    private final Context ctx;
    private final Value payText;
    private final Value notifyMessage;
    private final Value json;

    public SharedJs(Path sharedDir, ZoneId zone) {
        ctx = Context.newBuilder("js")
            .engine(ENGINE)
            .allowHostAccess(HostAccess.NONE)
            .allowIO(IOAccess.NONE)
            .allowPolyglotAccess(PolyglotAccess.NONE)
            .allowCreateThread(false)
            .timeZone(zone)
            // ES 모듈을 eval 하면 export 묶음을 돌려주게
            .option("js.esm-eval-returns-exports", "true")
            .build();
        payText = module(sharedDir.resolve("payText.js"));
        notifyMessage = module(sharedDir.resolve("notifyMessage.js"));
        json = ctx.eval("js", "JSON");
    }

    private Value module(Path file) {
        try {
            String code = Files.readString(file, StandardCharsets.UTF_8);
            // .mjs 이름 = ES 모듈로 읽음 → 결과가 모듈의 export 묶음
            Source src = Source.newBuilder("js", code, file.getFileName().toString().replace(".js", ".mjs")).build();
            return ctx.eval(src);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /** null 이면 JS null 로 */
    public synchronized String payTxId(String text) {
        return payText.getMember("payTxId").execute(text).asString();
    }

    public synchronized String pushTopic(String tag) {
        return notifyMessage.getMember("pushTopic").execute(tag).asString();
    }

    /** parsePayText 결과를 JSON 문자열로 (오늘 = 그 날짜 낮 12시, 이 Context 의 시간대) */
    public synchronized String parsePayTextJson(String text, LocalDate today) {
        Value date = ctx.eval("js", "(y, m, d) => new Date(y, m - 1, d, 12)")
            .execute(today.getYear(), today.getMonthValue(), today.getDayOfMonth());
        Value r = payText.getMember("parsePayText").execute(text, date);
        return json.getMember("stringify").execute(r).asString();
    }

    @Override
    public synchronized void close() {
        ctx.close();
    }
}
