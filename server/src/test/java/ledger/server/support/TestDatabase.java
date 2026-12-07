package ledger.server.support;

import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import io.zonky.test.db.postgres.embedded.EmbeddedPostgres;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.testcontainers.DockerClientFactory;
import org.testcontainers.containers.PostgreSQLContainer;

/**
 * 테스트용 진짜 Postgres 16.
 * Docker 가 있으면 Testcontainers(postgres:16-alpine), 없으면 내장 Postgres 16(zonky) — 둘 다 같은 SQL 을 올린다.
 * 새 DB 마다: supabase-shim.sql → supabase/schema.sql → 시험용 접속 계정 ledger_api (주인 아님, NOINHERIT, authenticated 로만 바꿀 수 있음)
 */
public final class TestDatabase {
    public static final UUID A = UUID.fromString("00000000-0000-0000-0000-00000000000a");
    public static final UUID B = UUID.fromString("00000000-0000-0000-0000-00000000000b");
    public static final UUID C = UUID.fromString("00000000-0000-0000-0000-00000000000c");
    public static final String API_USER = "ledger_api";
    public static final String API_PASSWORD = "ledger_api_test"; // 테스트 DB 전용

    private static final AtomicInteger SEQ = new AtomicInteger();
    private static Server server;

    /** 이번 실행에서 쓰는 Postgres 종류 (결과 기록용) */
    public static String kind() { return server().kind; }

    public final String name;
    public final String adminUrl;
    public final String apiUrl;

    private TestDatabase(String name) {
        this.name = name;
        this.adminUrl = server().url(name);
        this.apiUrl = this.adminUrl;
    }

    /** 스키마가 올라간 새 DB */
    public static TestDatabase create() {
        String name = "ledger_t" + SEQ.incrementAndGet() + "_" + ProcessHandle.current().pid();
        Server s = server();
        try (Connection c = s.admin("postgres"); Statement st = c.createStatement()) {
            st.execute("create database " + name);
            st.execute("do $$ begin if not exists (select 1 from pg_roles where rolname = '" + API_USER + "') then "
                + "create role " + API_USER + " login noinherit password '" + API_PASSWORD + "'; end if; end $$");
        } catch (SQLException e) {
            throw new IllegalStateException(e);
        }
        TestDatabase db = new TestDatabase(name);
        db.runScript(repo("tests/sql/supabase-shim.sql"));
        db.runScript(repo("supabase/schema.sql"));
        db.exec("grant authenticated to " + API_USER);
        return db;
    }

    public static Path repo(String rel) {
        return Path.of(System.getProperty("ledger.repoRoot", "..")).resolve(rel);
    }

    public Connection admin() throws SQLException { return server().admin(name); }

    public void exec(String sql) {
        try (Connection c = admin(); Statement st = c.createStatement()) {
            st.execute(sql);
        } catch (SQLException e) {
            throw new IllegalStateException(sql, e);
        }
    }

    /** 파일 하나를 통째로 (simple query 로 보내 $$ 블록·여러 문장을 Postgres 가 그대로 처리) */
    public void runScript(Path file) {
        try {
            exec(Files.readString(file, StandardCharsets.UTF_8));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /** 테이블 주인(슈퍼유저) 계정 풀 — "이렇게 하면 안 된다" 시험용 */
    public HikariDataSource ownerPool(int size) { return pool(server().superUser, server().superPassword, size); }

    /** 서버가 써야 하는 계정(ledger_api) 풀 */
    public HikariDataSource apiPool(int size) { return pool(API_USER, API_PASSWORD, size); }

    private HikariDataSource pool(String user, String pw, int size) {
        HikariConfig cfg = new HikariConfig();
        cfg.setJdbcUrl(apiUrl);
        cfg.setUsername(user);
        cfg.setPassword(pw);
        cfg.setMaximumPoolSize(size);
        cfg.setMinimumIdle(1);
        return new HikariDataSource(cfg);
    }

    /** 내역 한 줄 (주인 계정으로 바로 넣음 = 시드) */
    public void insertTx(UUID ledger, String id, long amount, String date) {
        exec("insert into public.transactions (id, user_id, type, amount, category, memo, date, created_at) values ('"
            + id + "', '" + ledger + "', 'expense', " + amount + ", '식비', 'm-" + id + "', '" + date + "', 1)");
    }

    // ---------------- Postgres 서버 (실행 중 한 번만 띄움) ----------------
    private static synchronized Server server() {
        if (server == null) server = startServer();
        return server;
    }

    private static Server startServer() {
        boolean docker;
        try {
            docker = DockerClientFactory.instance().isDockerAvailable();
        } catch (Throwable t) {
            docker = false;
        }
        if (docker) {
            PostgreSQLContainer<?> pg = new PostgreSQLContainer<>("postgres:16-alpine");
            pg.start();
            String base = "jdbc:postgresql://" + pg.getHost() + ":" + pg.getMappedPort(5432) + "/";
            return new Server("Testcontainers postgres:16-alpine", base, pg.getUsername(), pg.getPassword());
        }
        try {
            EmbeddedPostgres pg = EmbeddedPostgres.builder().setServerConfig("lc_messages", "C").start();
            Runtime.getRuntime().addShutdownHook(new Thread(() -> {
                try { pg.close(); } catch (IOException ignored) { }
            }));
            String base = "jdbc:postgresql://localhost:" + pg.getPort() + "/";
            String version;
            try (Connection c = DriverManager.getConnection(base + "postgres", "postgres", "postgres");
                 var rs = c.createStatement().executeQuery("show server_version")) {
                rs.next();
                version = rs.getString(1);
            }
            return new Server("내장 Postgres " + version + " (Docker 없음 → zonky)", base, "postgres", "postgres");
        } catch (IOException | SQLException e) {
            throw new IllegalStateException("테스트용 Postgres 를 띄우지 못했어요", e);
        }
    }

    private record Server(String kind, String base, String superUser, String superPassword) {
        String url(String db) { return base + db; }

        Connection admin(String db) throws SQLException {
            return DriverManager.getConnection(base + db + "?preferQueryMode=simple", superUser, superPassword);
        }
    }
}
