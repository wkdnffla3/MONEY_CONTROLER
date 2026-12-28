package app.moneyc.ledger;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

/** "가계부에 기록할까요?" 알림. 누르면 가계부가 #pay=<알림 글> 로 열려 입력 창이 채워짐 (저장은 사람이 직접) */
final class Notifier {
    private Notifier() {}

    static final String CHANNEL = "pay";

    static boolean canNotify(Context c) {
        return Build.VERSION.SDK_INT < 33
            || c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }

    static void ensureChannel(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, c.getString(R.string.channel_name), NotificationManager.IMPORTANCE_DEFAULT);
        ch.setDescription(c.getString(R.string.channel_desc));
        nm.createNotificationChannel(ch);
    }

    /** 결제 알림 글로 "기록할까요?" 알림 띄우기 */
    static void askToRecord(Context c, String payText) { askToRecord(c, payText, 0); }

    /** at: 카드 알림이 온 시각(밀리초, 모르면 0) → 웹앱이 그 날짜·시각으로 채움 */
    static void askToRecord(Context c, String payText, long at) {
        if (!canNotify(c)) return;
        ensureChannel(c);
        String url = PayDetector.payUrl(c.getString(R.string.ledger_host), payText, at);
        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse(url), c, LauncherActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        int id = payText.hashCode();
        PendingIntent pi = PendingIntent.getActivity(c, id, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        // "바로 기록": 입력 창 없이 저장 (웹앱이 되돌리기 안내). 같은 알림 글이면 웹앱이 같은 ID로 저장해 두 번 눌러도 한 건
        Intent save = new Intent(c, OpenPayActivity.class)
            .putExtra(OpenPayActivity.EXTRA_URL, PayDetector.paySaveUrl(c.getString(R.string.ledger_host), payText, at))
            .putExtra(OpenPayActivity.EXTRA_NOTIFICATION, id)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent savePi = PendingIntent.getActivity(c, id * 31 + 7, save, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        Intent settings = new Intent(c, SetupActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent settingsPi = PendingIntent.getActivity(c, 1, settings, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CHANNEL) : new Notification.Builder(c);
        b.setSmallIcon(R.drawable.ic_stat_pay)
            .setContentTitle(c.getString(R.string.ask_title))
            .setContentText(PayDetector.summary(payText))
            .setStyle(new Notification.BigTextStyle().bigText(payText))
            .setContentIntent(pi)
            .setAutoCancel(true)
            .addAction(new Notification.Action.Builder((android.graphics.drawable.Icon) null, "바로 기록", savePi).build())
            .addAction(new Notification.Action.Builder((android.graphics.drawable.Icon) null, "알림 설정", settingsPi).build())
            .setColor(c.getColor(R.color.brand));
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm != null) nm.notify(id, b.build());
    }

    // ---- 카드 알림 자동 저장 ----
    static final String CHANNEL_AUTO = "auto";

    private static void ensureAutoChannel(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(CHANNEL_AUTO) != null) return;
        // 카드 앱이 이미 소리로 알렸으니 저장 안내는 조용히
        NotificationChannel ch = new NotificationChannel(CHANNEL_AUTO, "자동 저장 안내", NotificationManager.IMPORTANCE_LOW);
        ch.setDescription("결제 알림을 가계부에 자동으로 저장하면 알려요 (되돌리기·수정)");
        nm.createNotificationChannel(ch);
    }

    private static Notification.Builder autoBuilder(Context c) {
        ensureAutoChannel(c);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CHANNEL_AUTO) : new Notification.Builder(c);
        return b.setSmallIcon(R.drawable.ic_stat_pay).setColor(c.getColor(R.color.brand)).setAutoCancel(true);
    }

    private static PendingIntent openUrl(Context c, int req, String url) {
        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse(url), c, LauncherActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, req, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static void post(Context c, int id, Notification n) {
        if (!canNotify(c)) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm != null) nm.notify(id, n);
    }

    /** 저장했어요: 누르면 수정 창, "되돌리기"는 서버에서 지움 */
    static void saved(Context c, String payText, org.json.JSONObject r) {
        int id = payText.hashCode();
        String txId = r.optString("id");
        String host = c.getString(R.string.ledger_host);
        Intent undo = new Intent(c, UndoReceiver.class).putExtra(UndoReceiver.EXTRA_TX, txId).putExtra(UndoReceiver.EXTRA_NOTIFICATION, id);
        PendingIntent undoPi = PendingIntent.getBroadcast(c, id * 31 + 11, undo, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        PendingIntent edit = openUrl(c, id * 31 + 13, PayLink.editUrl(host, txId));
        Notification.Builder b = autoBuilder(c)
            .setContentTitle("💳 가계부에 저장했어요")
            .setContentText(PayLink.summary(r.optString("memo"), r.optLong("amount"), r.optString("category")))
            .setContentIntent(edit)
            .addAction(new Notification.Action.Builder((android.graphics.drawable.Icon) null, "되돌리기", undoPi).build())
            .addAction(new Notification.Action.Builder((android.graphics.drawable.Icon) null, "수정", edit).build());
        post(c, id, b.build());
    }

    /** 인터넷이 없어 보관함 (연결되면 저장 알림으로 바뀜) */
    static void queued(Context c, String payText, long at) {
        Notification.Builder b = autoBuilder(c)
            .setContentTitle("인터넷이 연결되면 가계부에 저장할게요")
            .setContentText(PayDetector.summary(payText))
            .setContentIntent(openUrl(c, payText.hashCode() * 31 + 17, PayDetector.payUrl(c.getString(R.string.ledger_host), payText, at)));
        post(c, payText.hashCode(), b.build());
    }

    static void cancelFor(Context c, String payText) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm != null) nm.cancel(payText.hashCode());
    }

    /** 웹앱에서 연결을 끊었거나 키가 사라짐 → 다시 연결 안내 */
    static void linkLost(Context c) {
        Intent settings = new Intent(c, SetupActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent pi = PendingIntent.getActivity(c, 3, settings, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b = autoBuilder(c)
            .setContentTitle("자동 저장 연결이 끊겼어요")
            .setContentText("다시 켜려면 카드 알림 설정에서 가계부와 연결해 주세요. 그동안은 \"기록할까요?\"로 물어볼게요.")
            .setContentIntent(pi);
        post(c, 3, b.build());
    }

    /** 짧은 안내 (되돌리기 결과 등), 몇 초 뒤 사라짐 */
    static void info(Context c, int id, String title, String text) {
        Notification.Builder b = autoBuilder(c).setContentTitle(title).setContentText(text);
        if (Build.VERSION.SDK_INT >= 26) b.setTimeoutAfter(6000);
        post(c, id, b.build());
    }}
