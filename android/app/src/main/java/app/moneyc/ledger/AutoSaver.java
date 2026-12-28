package app.moneyc.ledger;

import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 카드 알림 자동 저장: 결제 알림 글을 서버 함수(pay-save)에 보내 바로 가계부에 저장.
 * - 저장되면 "저장했어요" 알림(되돌리기·수정), 같은 결제가 또 오면(문자+카드 앱) 조용히 넘어감
 * - 취소·금액 없음 등 서버가 읽지 못한 글은 예전처럼 "기록할까요?" 알림
 * - 인터넷이 없으면 보관했다가 연결되면 보냄 (JobScheduler)
 * - 연결이 끊겼으면(웹앱에서 끊음) 연결을 지우고 "기록할까요?"로 돌아감
 */
final class AutoSaver {
    private AutoSaver() {}

    private static final ExecutorService BG = Executors.newSingleThreadExecutor();
    private static final int MAX_QUEUE = 50;
    static final int JOB_ID = 4201;

    static void run(Runnable r) { BG.execute(r); }

    /** 알림 감시 서비스에서 부름 (메인 스레드) */
    static void handle(Context ctx, String text, long at) {
        Context c = ctx.getApplicationContext();
        run(() -> {
            PayApi.Result r = send(c, text, at);
            if (r.offline()) {
                enqueue(c, text, at);
                Notifier.queued(c, text, at);
                schedule(c);
            } else {
                apply(c, text, at, r);
            }
        });
    }

    /** 보관한 글을 차례로 보냄. 다 보냈으면 true, 인터넷이 아직 없으면 false (백그라운드 스레드) */
    static boolean flush(Context c) {
        while (true) {
            JSONArray q = readQueue(c);
            if (q.length() == 0) return true;
            JSONObject item = q.optJSONObject(0);
            if (item == null || !Prefs.autoActive(c)) {
                // 자동 저장을 끈 동안 쌓인 건 "기록할까요?"로 돌려줌
                if (item != null) Notifier.askToRecord(c, item.optString("text"), item.optLong("at"));
                drop(c, 0);
                continue;
            }
            String text = item.optString("text");
            long at = item.optLong("at");
            PayApi.Result r = send(c, text, at);
            if (r.offline()) return false;
            drop(c, 0);
            apply(c, text, at, r);
        }
    }

    private static PayApi.Result send(Context c, String text, long at) {
        try {
            JSONObject p = new JSONObject().put("action", "save").put("text", text).put("tz", TimeZone.getDefault().getID()).put("at", at);
            return PayApi.call(Prefs.autoUrl(c), Prefs.autoToken(c), p);
        } catch (Exception e) {
            return new PayApi.Result(400, null);
        }
    }

    /** at: 카드 알림이 온 시각 — "기록할까요?"로 돌려줄 때도 그 시각으로 채우게 넘김 */
    private static void apply(Context c, String text, long at, PayApi.Result r) {
        String st = r.status();
        if (r.code == 200 && "saved".equals(st)) {
            Notifier.saved(c, text, r.body);
        } else if (r.code == 200 && "exists".equals(st)) {
            Notifier.cancelFor(c, text); // 같은 결제가 두 번 옴 → 이미 저장됨
        } else if (r.code == 401) {
            Prefs.clearLink(c);
            Notifier.linkLost(c);
            Notifier.askToRecord(c, text, at);
        } else {
            // skip(취소·금액 없음), 하루 한도(429), 그 밖의 오류 → 사람이 확인
            Notifier.askToRecord(c, text, at);
        }
    }

    /** 되돌리기 (백그라운드 스레드). "undone" | "gone" | 실패면 null */
    static String undo(Context c, String txId) {
        try {
            PayApi.Result r = PayApi.call(Prefs.autoUrl(c), Prefs.autoToken(c), new JSONObject().put("action", "undo").put("id", txId));
            return r.code == 200 ? r.status() : null;
        } catch (Exception e) {
            return null;
        }
    }

    /** 연결 확인 (백그라운드 스레드). 연결됐으면 기기 이름, 아직이면 null, 인터넷 문제면 "" */
    static String ping(Context c, String token) {
        try {
            PayApi.Result r = PayApi.call(Prefs.autoUrl(c), token, new JSONObject().put("action", "ping"));
            if (r.offline()) return "";
            return r.code == 200 && "ok".equals(r.status()) ? r.body.optString("name", "") : null;
        } catch (Exception e) {
            return "";
        }
    }

    /** 연결 끊기 (백그라운드 스레드): 서버에서도 지우고 이 기기의 키를 지움 */
    static void unlink(Context c) {
        try {
            PayApi.call(Prefs.autoUrl(c), Prefs.autoToken(c), new JSONObject().put("action", "unlink"));
        } catch (Exception ignored) {
            // 서버에 못 알려도 이 기기의 키는 지움 (웹앱에서도 끊을 수 있음)
        }
        Prefs.clearLink(c);
    }

    // ---- 보관 목록 ----
    private static synchronized JSONArray readQueue(Context c) {
        try { return new JSONArray(Prefs.queue(c)); } catch (Exception e) { return new JSONArray(); }
    }

    private static synchronized void enqueue(Context c, String text, long at) {
        JSONArray q = readQueue(c);
        for (int i = 0; i < q.length(); i++) {
            JSONObject o = q.optJSONObject(i);
            if (o != null && text.equals(o.optString("text"))) return;
        }
        try { q.put(new JSONObject().put("text", text).put("at", at)); } catch (Exception e) { return; }
        while (q.length() > MAX_QUEUE) q.remove(0);
        Prefs.setQueue(c, q.toString());
    }

    private static synchronized void drop(Context c, int index) {
        JSONArray q = readQueue(c);
        if (index < q.length()) q.remove(index);
        Prefs.setQueue(c, q.toString());
    }

    static int queued(Context c) { return readQueue(c).length(); }

    static void schedule(Context c) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        if (js == null) return;
        JobInfo job = new JobInfo.Builder(JOB_ID, new ComponentName(c, PayJobService.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setBackoffCriteria(30_000, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
            .build();
        js.schedule(job);
    }
}
