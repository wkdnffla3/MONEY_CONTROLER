package ledger.server.api;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import ledger.server.auth.CurrentUser;
import ledger.server.db.RlsJdbc;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 내역 읽기 — PostgREST 의 GET /rest/v1/transactions?select=..&order=id.asc&offset=..&limit=.. 와 같은 뜻.
 * <ul>
 *   <li>어느 가계부 줄인지는 서버가 정하지 않는다. RLS(current_ledger())가 정한다.</li>
 *   <li>없는 칸을 달라고 하면 42703 → 화면이 한 단계 아래 칸 묶음으로 다시 시도(DB 업데이트 전 대비).</li>
 *   <li>한 번에 최대 1,000줄 (Supabase 와 같음) → 화면의 fetchAll 이 나눠 받는다.</li>
 * </ul>
 */
@RestController
@RequestMapping("/api")
public class TransactionsController {
    static final int MAX_ROWS = 1000;
    private static final Pattern IDENT = Pattern.compile("[a-z_][a-z0-9_]{0,62}");
    private final RlsJdbc db;
    private final CurrentUser currentUser;

    public TransactionsController(RlsJdbc db, CurrentUser currentUser) {
        this.db = db;
        this.currentUser = currentUser;
    }

    @GetMapping(value = "/transactions", produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<String> list(HttpServletRequest req,
                                       @RequestParam(defaultValue = "*") String select,
                                       @RequestParam(defaultValue = "id.asc") String order,
                                       @RequestParam(defaultValue = "0") int offset,
                                       @RequestParam(defaultValue = "1000") int limit) {
        UUID uid = currentUser.of(req).orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "PGRST301", "로그인이 필요해요"));
        String dir = switch (order) {
            case "id.asc" -> "asc";
            case "id.desc" -> "desc";
            default -> throw new ApiException(HttpStatus.BAD_REQUEST, "PGRST100", "order 는 id.asc / id.desc 만 돼요");
        };
        if (offset < 0 || limit < 0) throw new ApiException(HttpStatus.BAD_REQUEST, "PGRST103", "범위가 잘못됐어요");
        int n = Math.min(limit, MAX_ROWS);
        String cols = columns(select);
        // 칸 이름은 정규식으로 검사한 뒤 따옴표로 감싸 넣음 → 주입 불가. 없는 칸은 DB 가 42703 을 냄
        String sql = "select coalesce(json_agg(t), '[]'::json)::text from (select " + cols
                + " from public.transactions order by id " + dir + " limit ? offset ?) t";
        String json = db.asUser(uid, jdbc -> jdbc.sql(sql).param(n).param(offset).query(String.class).single());
        return ResponseEntity.ok(json);
    }

    static String columns(String select) {
        if (select.equals("*")) return "*";
        List<String> list = Arrays.stream(select.split(",")).map(String::trim).toList();
        if (list.isEmpty() || list.size() > 40 || Set.copyOf(list).size() != list.size())
            throw new ApiException(HttpStatus.BAD_REQUEST, "PGRST100", "select 가 잘못됐어요");
        for (String c : list)
            if (!IDENT.matcher(c).matches()) throw new ApiException(HttpStatus.BAD_REQUEST, "PGRST100", "칸 이름이 잘못됐어요: " + c);
        return String.join(",", list.stream().map(c -> '"' + c + '"').toList());
    }
}
