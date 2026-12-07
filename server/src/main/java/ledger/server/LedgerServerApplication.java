package ledger.server;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/** 가계부 스프링 서버 — 0단계 시험(PoC). 운영 Supabase 에는 연결하지 않음. */
@SpringBootApplication
public class LedgerServerApplication {
    public static void main(String[] args) {
        SpringApplication.run(LedgerServerApplication.class, args);
    }
}
