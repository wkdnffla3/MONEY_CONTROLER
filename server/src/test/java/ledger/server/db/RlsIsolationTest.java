package ledger.server.db;

import static ledger.server.support.TestDatabase.A;
import static ledger.server.support.TestDatabase.B;
import static ledger.server.support.TestDatabase.C;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.zaxxer.hikari.HikariDataSource;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import ledger.server.support.TestDatabase;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.simple.JdbcClient;

/** 0단계 시험 1 — 스프링(JDBC 풀)을 거쳐도 RLS 가 지켜지는지 */
class RlsIsolationTest {
    static TestDatabase db;
    static HikariDataSource pool; // 풀 크기 1: 모든 요청이 같은 연결을 돌려 씀 → 설정이 새면 바로 드러남
    static RlsJdbc rls;

    @BeforeAll
    static void up() {
        db = TestDatabase.create();
        System.out.println("[0단계] Postgres = " + TestDatabase.kind());
        for (int i = 0; i < 5; i++) db.insertTx(A, "a" + i, 1000 + i, "2026-12-0" + (i + 1));
        for (int i = 0; i < 3; i++) db.insertTx(B, "b" + i, 2000 + i, "2026-12-0" + (i + 1));
        // C 는 A 의 가계부에 참여 (공유 가계부, 008)
        db.exec("insert into public.ledger_members (user_id, ledger_id) values ('" + C + "', '" + A + "')");
        pool = db.apiPool(1);
        rls = new RlsJdbc(pool);
    }

    @AfterAll
    static void down() { if (pool != null) pool.close(); }

    static String sqlState(Throwable t) {
        for (; t != null; t = t.getCause()) if (t instanceof java.sql.SQLException s) return s.getSQLState();
        return null;
    }

    static List<String> ids(UUID uid) {
        return rls.asUser(uid, j -> j.sql("select id from public.transactions order by id").query(String.class).list());
    }

    @Test
    void 사용자_A와_B를_번갈아_요청해도_섞이지_않음() {
        for (int round = 0; round < 50; round++) {
            assertThat(ids(A)).containsExactly("a0", "a1", "a2", "a3", "a4");
            assertThat(ids(B)).containsExactly("b0", "b1", "b2");
        }
    }

    @Test
    void 공유_가계부_참여자는_주인_가계부를_봄() {
        assertThat(ids(C)).containsExactly("a0", "a1", "a2", "a3", "a4");
    }

    @Test
    void 요청이_끝나면_연결에_사용자와_역할이_남지_않음() {
        ids(A);
        Map<String, Object> left = JdbcClient.create(pool).sql(
                "select current_user as role, coalesce(current_setting('request.jwt.claim.sub', true), '') as sub")
            .query().singleRow();
        assertThat(left.get("role")).isEqualTo(TestDatabase.API_USER);
        assertThat(left.get("sub")).isEqualTo("");
    }

    @Test
    void 요청_중_오류가_나도_다음_요청에_남지_않음() {
        assertThatThrownBy(() -> rls.asUser(A, j -> j.sql("select * from no_such_table").query().listOfRows()))
            .isInstanceOf(DataAccessException.class);
        assertThat(ids(B)).containsExactly("b0", "b1", "b2");
    }

    @Test
    void B가_A의_가계부에_쓰려고_하면_권한_오류() {
        assertThatThrownBy(() -> rls.asUser(B, j -> j.sql(
                "insert into public.transactions (id, user_id, type, amount, category, date) values ('x1', ?, 'expense', 1, '식비', '2026-12-01')")
                .param(A).update()))
            .satisfies(e -> assertThat(sqlState(e)).isEqualTo("42501"));
        // B 가 A 의 줄을 고치거나 지우려 해도 0줄 (보이지 않으니까)
        int n = rls.asUser(B, j -> j.sql("update public.transactions set amount = 1 where id = 'a0'").update());
        assertThat(n).isZero();
    }

    @Test
    void 역할을_설정하지_않은_쿼리는_실패함() {
        // RlsJdbc 를 거치지 않고 바로 쿼리 → ledger_api 는 NOINHERIT 라 테이블 권한이 없음
        assertThatThrownBy(() -> JdbcClient.create(pool).sql("select id from public.transactions").query().listOfRows())
            .satisfies(e -> assertThat(sqlState(e)).isEqualTo("42501"));
    }

    @Test
    void 테이블_주인_계정으로_접속하면_서버가_뜨지_않음() {
        try (HikariDataSource owner = db.ownerPool(1)) {
            // 왜 막아야 하나: 주인(슈퍼유저)으로 역할을 안 바꾸면 RLS 가 꺼져서 모든 가계부가 보임
            List<String> all = JdbcClient.create(owner).sql("select id from public.transactions").query(String.class).list();
            assertThat(all).hasSize(8);
            assertThatThrownBy(() -> new RlsJdbc(owner)).isInstanceOf(DbRoleGuard.UnsafeDbRoleException.class);
        }
    }

    @Test
    void 테이블을_가진_일반_계정도_막음() {
        db.exec("do $$ begin if not exists (select 1 from pg_roles where rolname='ledger_owner_t') then "
            + "create role ledger_owner_t login noinherit password 'x'; end if; end $$; "
            + "grant authenticated to ledger_owner_t; grant create on schema public to ledger_owner_t; "
            + "set role ledger_owner_t; create table if not exists public.owned_t(id int); reset role;");
        HikariDataSource ds = new HikariDataSource();
        ds.setJdbcUrl(db.apiUrl);
        ds.setUsername("ledger_owner_t");
        ds.setPassword("x");
        ds.setMaximumPoolSize(1);
        try (ds) {
            assertThatThrownBy(() -> new RlsJdbc(ds)).isInstanceOf(DbRoleGuard.UnsafeDbRoleException.class)
                .hasMessageContaining("주인");
        }
    }
}
