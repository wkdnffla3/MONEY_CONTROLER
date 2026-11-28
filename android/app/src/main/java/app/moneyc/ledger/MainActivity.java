package app.moneyc.ledger;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.os.Bundle;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

import java.util.Collections;

/**
 * 앱 아이콘을 누르면 여기로 옴.
 * 카드 알림 읽기를 아직 켜지 않았고 안내를 본 적도 없으면 설정 안내를 먼저, 아니면 바로 가계부(웹앱).
 * 아이콘을 길게 누르면 "카드 알림 설정" 바로가기.
 */
public class MainActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        addSetupShortcut();
        if (!Prefs.setupShown(this) && !Prefs.listenerEnabled(this)) {
            Prefs.markSetupShown(this);
            startActivity(new Intent(this, SetupActivity.class));
        } else {
            startActivity(ledgerIntent(this));
        }
        finish();
    }

    /**
     * 가계부(웹앱)를 여는 인텐트. 반드시 새 작업(NEW_TASK) + 주소를 붙여서 연다.
     * androidbrowserhelper 의 LauncherActivity 는 NEW_TASK 없이 열리면 자기를 새 작업으로 다시 여는데,
     * 그때 앞의 것이 아직 살아 있으면 "이미 열려 있음"으로 보고 주소 없는 새 화면을 바로 닫아 버림 (= 아무 일도 안 일어남)
     */
    static Intent ledgerIntent(android.content.Context c) {
        return new Intent(Intent.ACTION_VIEW, android.net.Uri.parse(c.getString(R.string.launch_url)), c, LauncherActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    private void addSetupShortcut() {
        if (Build.VERSION.SDK_INT < 25) return;
        try {
            ShortcutManager sm = getSystemService(ShortcutManager.class);
            if (sm == null) return;
            Intent i = new Intent(Intent.ACTION_VIEW, null, this, SetupActivity.class);
            ShortcutInfo s = new ShortcutInfo.Builder(this, "setup")
                .setShortLabel(getString(R.string.shortcut_setup))
                .setIcon(Icon.createWithResource(this, R.mipmap.ic_launcher))
                .setIntent(i)
                .build();
            sm.setDynamicShortcuts(Collections.singletonList(s));
        } catch (RuntimeException ignored) {
            // 바로가기는 없어도 됨
        }
    }
}
