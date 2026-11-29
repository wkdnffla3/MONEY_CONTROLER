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

    // ---- 카드 알림 자동 저장 (020) ----
    // 연결 키는 이 앱만 읽을 수 있는 저장소에 둠 (allowBackup=false → 백업으로 다른 기기에 옮겨지지 않음)
    private static final String AUTO_TOKEN = "autoToken";       // 연결된 키
    private static final String AUTO_PENDING = "autoPending";   // 웹앱에서 확인을 기다리는 키
    private static final String AUTO_URL = "autoUrl";           // 서버 함수 주소
    private static final String AUTO_ON = "autoOn";
    private static final String AUTO_NAME = "autoName";         // 웹앱에서 정한 기기 이름
    private static final String AUTO_QUEUE = "autoQueue";       // 인터넷이 없어 못 보낸 알림 글 (JSON 배열)

    static String autoToken(Context c) { return sp(c).getString(AUTO_TOKEN, null); }
    static String autoUrl(Context c) { return sp(c).getString(AUTO_URL, null); }
    static String autoName(Context c) { return sp(c).getString(AUTO_NAME, ""); }
    static boolean linked(Context c) { return PayLink.validToken(autoToken(c)) && autoUrl(c) != null; }
    /** 자동 저장으로 처리할지: 연결돼 있고 켜 둠 */
    static boolean autoActive(Context c) { return linked(c) && sp(c).getBoolean(AUTO_ON, true); }
    static boolean autoOn(Context c) { return sp(c).getBoolean(AUTO_ON, true); }
    static void setAutoOn(Context c, boolean on) { sp(c).edit().putBoolean(AUTO_ON, on).apply(); }

    static String pendingToken(Context c) { return sp(c).getString(AUTO_PENDING, null); }
    static void startLink(Context c, String token, String url) { sp(c).edit().putString(AUTO_PENDING, token).putString(AUTO_URL, url).apply(); }
    static void finishLink(Context c, String name) {
        String t = pendingToken(c);
        if (t == null) return;
        sp(c).edit().putString(AUTO_TOKEN, t).remove(AUTO_PENDING).putString(AUTO_NAME, name == null ? "" : name).putBoolean(AUTO_ON, true).apply();
    }
    static void cancelLink(Context c) { sp(c).edit().remove(AUTO_PENDING).apply(); }
    static void clearLink(Context c) { sp(c).edit().remove(AUTO_TOKEN).remove(AUTO_PENDING).remove(AUTO_NAME).remove(AUTO_QUEUE).apply(); }

    static synchronized String queue(Context c) { return sp(c).getString(AUTO_QUEUE, "[]"); }
    static synchronized void setQueue(Context c, String json) { sp(c).edit().putString(AUTO_QUEUE, json).apply(); }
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
