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
    static void askToRecord(Context c, String payText) {
        if (!canNotify(c)) return;
        ensureChannel(c);
        String url = PayDetector.payUrl(c.getString(R.string.ledger_host), payText);
        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse(url), c, LauncherActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        int id = payText.hashCode();
        PendingIntent pi = PendingIntent.getActivity(c, id, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        // "바로 기록": 입력 창 없이 저장 (웹앱이 되돌리기 안내). 같은 알림 글이면 웹앱이 같은 ID로 저장해 두 번 눌러도 한 건
        Intent save = new Intent(c, OpenPayActivity.class)
            .putExtra(OpenPayActivity.EXTRA_URL, PayDetector.paySaveUrl(c.getString(R.string.ledger_host), payText))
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
}
