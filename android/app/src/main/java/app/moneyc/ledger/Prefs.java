package app.moneyc.ledger;

import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.provider.Settings;
import android.text.TextUtils;

import java.util.HashSet;
import java.util.Set;

/** 이 기기에만 저장하는 설정: 결제 알림을 보낸 앱 목록, 끈 앱 목록, 처음 안내를 봤는지 */
final class Prefs {
    private Prefs() {}

    private static final String FILE = "ledger";
    private static final String SEEN = "seenApps";       // 결제처럼 보이는 알림을 보낸 앱
    private static final String OFF = "ignoredApps";     // 사용자가 끈 앱
    private static final String SETUP_SHOWN = "setupShown";

    private static SharedPreferences sp(Context c) { return c.getSharedPreferences(FILE, Context.MODE_PRIVATE); }

    static void rememberApp(Context c, String pkg) {
        Set<String> seen = new HashSet<>(sp(c).getStringSet(SEEN, new HashSet<>()));
        if (seen.add(pkg)) sp(c).edit().putStringSet(SEEN, seen).apply();
    }

    static Set<String> seenApps(Context c) { return new HashSet<>(sp(c).getStringSet(SEEN, new HashSet<>())); }

    static boolean isAppEnabled(Context c, String pkg) { return !sp(c).getStringSet(OFF, new HashSet<>()).contains(pkg); }

    static void setAppEnabled(Context c, String pkg, boolean on) {
        Set<String> off = new HashSet<>(sp(c).getStringSet(OFF, new HashSet<>()));
        if (on) off.remove(pkg); else off.add(pkg);
        sp(c).edit().putStringSet(OFF, off).apply();
    }

    static boolean setupShown(Context c) { return sp(c).getBoolean(SETUP_SHOWN, false); }

    static void markSetupShown(Context c) { sp(c).edit().putBoolean(SETUP_SHOWN, true).apply(); }

    /** 설정 → 알림 접근에서 이 앱을 허용했는지 */
    static boolean listenerEnabled(Context c) {
        String flat = Settings.Secure.getString(c.getContentResolver(), "enabled_notification_listeners");
        if (TextUtils.isEmpty(flat)) return false;
        ComponentName me = new ComponentName(c, PayNotificationListener.class);
        for (String s : flat.split(":")) {
            ComponentName cn = ComponentName.unflattenFromString(s);
            if (me.equals(cn)) return true;
        }
        return false;
    }
}
