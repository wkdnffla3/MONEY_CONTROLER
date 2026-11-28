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
            startActivity(new Intent(this, LauncherActivity.class));
        }
        finish();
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
