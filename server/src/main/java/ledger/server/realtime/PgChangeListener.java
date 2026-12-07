package ledger.server.realtime;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArraySet;
import java.util.function.Consumer;
import java.util.function.Supplier;
import org.postgresql.PGConnection;
import org.postgresql.PGNotification;

/**
 * 실시간 반영 최소 예제 — 0단계 시험 4.
 * DB 트리거가 pg_notify('ledger_changes', {table, op, id, ledger}) 로 바뀐 줄의 ID 만 알리고,
 * 이 리스너가 전용 연결 하나로 받아서 <b>그 가계부를 구독한 사람에게만</b> 넘긴다(클라이언트가 고르지 않음).
 * 5단계에서 SSE 로 이어 붙이고, 연결이 끊기면 다시 연결 + 화면에 "전체 다시 불러오기" 신호를 보낼 예정.
 */
public final class PgChangeListener implements AutoCloseable {
    public static final String CHANNEL = "ledger_changes";
    private static final ObjectMapper JSON = new ObjectMapper();

    public record Change(String table, String op, String id, UUID ledger) {}

    private final Supplier<Connection> connect;
    private final Map<UUID, Set<Consumer<Change>>> subscribers = new ConcurrentHashMap<>();
    private final Thread thread;
    private volatile boolean running = true;
    private volatile Connection conn;

    /** connect: 풀이 아닌 전용 연결 (LISTEN 은 연결에 붙어 있어서 풀에 돌려주면 안 됨) */
    public PgChangeListener(Supplier<Connection> connect) {
        this.connect = connect;
        this.thread = new Thread(this::loop, "pg-listen");
        this.thread.setDaemon(true);
    }

    public PgChangeListener start() throws SQLException {
        open();
        thread.start();
        return this;
    }

    private void open() throws SQLException {
        conn = connect.get();
        conn.setAutoCommit(true);
        try (Statement st = conn.createStatement()) {
            st.execute("LISTEN " + CHANNEL);
        }
    }

    /** 서버가 확인한 가계부 ID 로만 구독 */
    public Runnable subscribe(UUID ledger, Consumer<Change> onChange) {
        subscribers.computeIfAbsent(ledger, k -> new CopyOnWriteArraySet<>()).add(onChange);
        return () -> subscribers.getOrDefault(ledger, Set.of()).remove(onChange);
    }

    private void loop() {
        while (running) {
            try {
                PGNotification[] list = conn.unwrap(PGConnection.class).getNotifications(500);
                if (list == null) continue;
                for (PGNotification n : list) dispatch(n.getParameter());
            } catch (SQLException e) {
                if (!running) return;
                // 연결이 끊김 → 다시 연결 (실제로는 구독자에게 "전체 다시 불러오기"도 알림)
                try {
                    Thread.sleep(1000);
                    open();
                } catch (Exception ignored) {
                    // 다음 반복에서 다시 시도
                }
            }
        }
    }

    private void dispatch(String payload) {
        try {
            JsonNode j = JSON.readTree(payload);
            Change c = new Change(j.path("table").asText(), j.path("op").asText(), j.path("id").asText(),
                UUID.fromString(j.path("ledger").asText()));
            for (Consumer<Change> s : subscribers.getOrDefault(c.ledger(), Set.of())) s.accept(c);
        } catch (Exception e) {
            // 모양이 이상한 알림은 버림
        }
    }

    @Override
    public void close() throws Exception {
        running = false;
        thread.join(2000);
        if (conn != null) conn.close();
    }
}
