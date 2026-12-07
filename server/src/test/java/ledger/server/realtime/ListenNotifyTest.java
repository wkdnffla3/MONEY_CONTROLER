package ledger.server.realtime;

import static ledger.server.support.TestDatabase.A;
import static ledger.server.support.TestDatabase.B;
import static org.assertj.core.api.Assertions.assertThat;

import com.zaxxer.hikari.HikariDataSource;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import ledger.server.db.RlsJdbc;
import ledger.server.realtime.PgChangeListener.Change;
import ledger.server.support.TestDatabase;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/** 0단계 시험 4 — 테스트 DB 에서 LISTEN/NOTIFY 로 바뀐 줄 알림 받기 */
class ListenNotifyTest {
    static TestDatabase db;
    static HikariDataSource pool;
    static RlsJdbc rls;
    static PgChangeListener listener;
    static final LinkedBlockingQueue<Change> forA = new LinkedBlockingQueue<>();
    static final LinkedBlockingQueue<Change> forB = new LinkedBlockingQueue<>();

    @BeforeAll
    static void up() throws Exception {
        db = TestDatabase.create();
        db.runScript(TestDatabase.repo("server/src/test/resources/sql/notify-poc.sql"));
        pool = db.apiPool(2);
        rls = new RlsJdbc(pool);
        // 리스너도 테이블 주인이 아닌 ledger_api 계정 (LISTEN 은 권한이 필요 없음)
        listener = new PgChangeListener(() -> {
            try {
                return DriverManager.getConnection(db.apiUrl, TestDatabase.API_USER, TestDatabase.API_PASSWORD);
            } catch (SQLException e) {
                throw new IllegalStateException(e);
            }
        }).start();
        listener.subscribe(A, forA::add);
        listener.subscribe(B, forB::add);
    }

    @AfterAll
    static void down() throws Exception {
        if (listener != null) listener.close();
        if (pool != null) pool.close();
    }

    static void insert(String id) {
        rls.asUser(A, j -> j.sql("insert into public.transactions (id, type, amount, category, date) values (?, 'expense', 1000, '식비', '2026-12-07')")
            .param(id).update());
    }

    @Test
    void 저장하면_그_가계부_구독자만_알림을_받음() throws Exception {
        forA.clear();
        forB.clear();
        insert("n1");
        Change c = forA.poll(5, TimeUnit.SECONDS);
        assertThat(c).isEqualTo(new Change("transactions", "INSERT", "n1", A));
        rls.asUser(A, j -> j.sql("delete from public.transactions where id = 'n1'").update());
        // 지운 줄도 가계부 ID 가 실려서 다른 가계부에는 가지 않음 (Supabase 실시간은 지운 ID 가 모두에게 감)
        assertThat(forA.poll(5, TimeUnit.SECONDS)).isEqualTo(new Change("transactions", "DELETE", "n1", A));
        assertThat(forB.poll(500, TimeUnit.MILLISECONDS)).isNull();
    }

    @Test
    void 되돌린_저장은_알림이_없음_커밋된_뒤에만_감() throws Exception {
        forA.clear();
        try {
            rls.asUser(A, j -> {
                j.sql("insert into public.transactions (id, type, amount, category, date) values ('n2', 'expense', 1, '식비', '2026-12-07')").update();
                throw new IllegalStateException("되돌리기");
            });
        } catch (IllegalStateException expected) {
            // 트랜잭션 롤백
        }
        assertThat(forA.poll(700, TimeUnit.MILLISECONDS)).isNull();
    }
}
