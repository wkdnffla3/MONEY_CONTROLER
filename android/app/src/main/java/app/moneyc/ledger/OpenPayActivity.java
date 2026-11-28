package app.moneyc.ledger;

import android.app.Activity;
import android.app.NotificationManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

/**
 * "기록할까요?" 알림의 "바로 기록" 버튼 → 여기(화면 없음).
 * 알림 버튼은 눌러도 알림이 저절로 사라지지 않아서, 알림을 지운 뒤 가계부를 #paysave=<글> 로 엶.
 * 외부 앱이 부를 수 없게 exported=false, 주소는 이 앱 웹앱 주소일 때만 엶
 */
public class OpenPayActivity extends Activity {
    static final String EXTRA_URL = "url";
    static final String EXTRA_NOTIFICATION = "notification";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent in = getIntent();
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null && in.hasExtra(EXTRA_NOTIFICATION)) nm.cancel(in.getIntExtra(EXTRA_NOTIFICATION, 0));
        String url = in.getStringExtra(EXTRA_URL);
        String prefix = "https://" + getString(R.string.ledger_host) + "/";
        if (url != null && url.startsWith(prefix)) {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url), this, LauncherActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        }
        finish();
    }
}
