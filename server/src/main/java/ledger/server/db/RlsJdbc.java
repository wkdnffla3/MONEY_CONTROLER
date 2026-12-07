package ledger.server.db;

import java.util.UUID;
import java.util.function.Function;
import javax.sql.DataSource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * DB 에 가는 유일한 길. 요청 하나 = 트랜잭션 하나이고, 그 안에서만
 * "지금 이 사람이에요"(request.jwt.claim.sub)와 역할(authenticated)을 설정한다.
 *
 * <ul>
 *   <li>set_config(..., true) / SET LOCAL → 트랜잭션이 끝나면 저절로 지워져서
 *       커넥션 풀의 다음 요청에 앞 사람의 ID 가 남지 않는다.</li>
 *   <li>접속 계정은 테이블 주인·슈퍼유저·BYPASSRLS 가 아니어야 한다(주인이면 RLS 가 조용히 꺼짐).
 *       만들 때 {@link DbRoleGuard} 로 확인하고, 맞지 않으면 서버가 뜨지 않는다.</li>
 *   <li>접속 계정은 NOINHERIT 이라 역할을 설정하지 않은 쿼리는 권한 오류(42501)로 실패한다.</li>
 * </ul>
 */
@Component
public class RlsJdbc {
    private final JdbcClient jdbc;
    private final TransactionTemplate tx;

    public RlsJdbc(DataSource dataSource) {
        DbRoleGuard.check(dataSource);
        this.jdbc = JdbcClient.create(dataSource);
        this.tx = new TransactionTemplate(new DataSourceTransactionManager(dataSource));
    }

    public <T> T asUser(UUID uid, Function<JdbcClient, T> work) {
        if (uid == null) throw new IllegalArgumentException("uid 가 없어요");
        return tx.execute(status -> {
            String sub = uid.toString();
            // Supabase 버전에 따라 auth.uid() 가 claim.sub 또는 claims->>'sub' 를 읽음 → 둘 다 설정
            jdbc.sql("select set_config('request.jwt.claim.sub', ?, true), "
                    + "set_config('request.jwt.claims', json_build_object('sub', ?::text, 'role', 'authenticated')::text, true), "
                    + "set_config('request.jwt.claim.role', 'authenticated', true)")
                .param(sub).param(sub).query().listOfRows();
            jdbc.sql("set local role authenticated").update();
            return work.apply(jdbc);
        });
    }
}
