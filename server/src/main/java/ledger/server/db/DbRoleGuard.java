package ledger.server.db;

import java.util.Map;
import javax.sql.DataSource;
import org.springframework.jdbc.core.simple.JdbcClient;

/** 접속 계정이 RLS 를 피해 가는 계정이면 서버를 띄우지 않는다. */
public final class DbRoleGuard {
    private DbRoleGuard() {}

    public static void check(DataSource ds) {
        Map<String, Object> r = JdbcClient.create(ds).sql("""
                select r.rolname, r.rolsuper, r.rolbypassrls, r.rolinherit,
                       exists (select 1 from pg_class c
                               where c.relowner = r.oid and c.relnamespace = 'public'::regnamespace) as owns_tables,
                       pg_has_role(session_user, 'authenticated', 'member') as can_be_authenticated
                from pg_roles r where r.rolname = session_user
                """).query().singleRow();
        String name = (String) r.get("rolname");
        if (Boolean.TRUE.equals(r.get("rolsuper")))
            throw new UnsafeDbRoleException(name + ": 슈퍼유저로 접속하면 RLS 가 꺼져요");
        if (Boolean.TRUE.equals(r.get("rolbypassrls")))
            throw new UnsafeDbRoleException(name + ": BYPASSRLS 계정이에요");
        if (Boolean.TRUE.equals(r.get("owns_tables")))
            throw new UnsafeDbRoleException(name + ": public 테이블 주인이라 RLS 가 꺼져요");
        if (!Boolean.TRUE.equals(r.get("can_be_authenticated")))
            throw new UnsafeDbRoleException(name + ": authenticated 역할로 바꿀 수 없어요 (grant authenticated to " + name + ")");
        if (Boolean.TRUE.equals(r.get("rolinherit")))
            throw new UnsafeDbRoleException(name + ": NOINHERIT 이어야 해요 (역할을 안 바꾼 쿼리가 실패하게)");
    }

    public static class UnsafeDbRoleException extends IllegalStateException {
        public UnsafeDbRoleException(String m) { super(m); }
    }
}
