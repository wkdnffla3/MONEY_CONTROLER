package app.moneyc.ledger;

import android.app.Notification;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 다른 앱(카드 앱·문자)의 알림을 읽어서, 결제 알림처럼 보이면 "가계부에 기록할까요?" 알림을 띄움.
 * - 기본: 알림 글은 이 기기 안에서만 다루고 어디에도 보내지 않음 (누르면 가계부가 #pay= 주소로 열림)
 * - 자동 저장을 켜면: 결제 알림 글만 가계부 서버 함수(pay-save)로 보내 바로 저장 (AutoSaver)
 * - 같은 글이 짧은 시간에 여러 번 오면(카드 앱이 알림을 고쳐 다시 보냄) 한 번만 물어봄
 * - 설정 화면에서 끈 앱의 알림은 무시
 */
public class PayNotificationListener extends NotificationListenerService {
    private static final long DEDUPE_MS = 3 * 60 * 1000L;
    private final Map<String, Long> recent = new LinkedHashMap<>();

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            if (sbn == null || getPackageName().equals(sbn.getPackageName())) return;
            Notification n = sbn.getNotification();
            if (n == null || (n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
            Bundle e = n.extras;
            if (e == null) return;

            CharSequence[] lines = e.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
            String text = PayDetector.join(
                e.getCharSequence(Notification.EXTRA_TITLE),
                e.getCharSequence(Notification.EXTRA_BIG_TEXT),
                e.getCharSequence(Notification.EXTRA_TEXT),
                lines == null ? null : String.join("\n", lines));
            if (!PayDetector.looksLikePayment(text)) return;

            String pkg = sbn.getPackageName();
            Prefs.rememberApp(this, pkg);
            if (!Prefs.isAppEnabled(this, pkg)) return;
            if (seenRecently(text)) return;
            // 자동 저장을 연결해 켜 두었으면 바로 저장(서버 함수), 아니면 "기록할까요?" 알림
            if (Prefs.autoActive(this)) AutoSaver.handle(this, text, sbn.getPostTime());
            else Notifier.askToRecord(this, text, sbn.getPostTime());
        } catch (RuntimeException ignored) {
            // 알림 하나를 못 읽어도 다른 알림 처리는 계속
        }
    }

    private synchronized boolean seenRecently(String text) {
        long now = System.currentTimeMillis();
        for (Iterator<Map.Entry<String, Long>> it = recent.entrySet().iterator(); it.hasNext(); ) {
            if (now - it.next().getValue() > DEDUPE_MS) it.remove();
        }
        if (recent.containsKey(text)) return true;
        recent.put(text, now);
        return false;
    }
}
