package app.moneyc.ledger;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** "저장했어요" 알림의 되돌리기 버튼 → 서버에서 그 내역을 지움 (이 기기가 저장했고 아직 안 고친 것만). 외부 앱은 못 부름(exported=false) */
public class UndoReceiver extends BroadcastReceiver {
    static final String EXTRA_TX = "tx";
    static final String EXTRA_NOTIFICATION = "notification";

    @Override
    public void onReceive(Context context, Intent intent) {
        String tx = intent.getStringExtra(EXTRA_TX);
        int id = intent.getIntExtra(EXTRA_NOTIFICATION, 0);
        if (tx == null || !tx.startsWith("pay-")) return;
        Context c = context.getApplicationContext();
        PendingResult pr = goAsync();
        AutoSaver.run(() -> {
            try {
                String st = AutoSaver.undo(c, tx);
                if ("undone".equals(st)) Notifier.info(c, id, "되돌렸어요", "가계부에서 지웠어요.");
                else if ("gone".equals(st)) Notifier.info(c, id, "되돌리지 않았어요", "이미 지웠거나 가계부에서 고친 내역이에요.");
                else Notifier.info(c, id, "되돌리지 못했어요", "인터넷 연결을 확인하고 가계부에서 직접 지워 주세요.");
            } finally {
                pr.finish();
            }
        });
    }
}
