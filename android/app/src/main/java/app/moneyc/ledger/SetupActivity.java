package app.moneyc.ledger;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.util.TypedValue;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * 카드 알림 설정 화면 (안드로이드 화면, 웹앱 밖).
 * 1) 알림 접근 허용  2) 알림 표시 허용(안드로이드 13+)  3) 절전 예외  4) 앱별 켜기·끄기  5) 자동 저장(선택)  6) 테스트 알림
 * 화면으로 돌아올 때마다(onResume) 상태를 다시 그림
 */
public class SetupActivity extends Activity {
    private LinearLayout root;
    private boolean checking;      // 자동 저장 연결 확인 중
    private String checkMsg;       // 연결 확인 결과 안내

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        ScrollView scroll = new ScrollView(this);
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        int p = dp(20);
        root.setPadding(p, p, p, p);
        scroll.addView(root);
        setContentView(scroll);
    }

    @Override
    protected void onResume() {
        super.onResume();
        render();
        // 웹앱에서 "연결하기"를 누르고 돌아왔으면 바로 확인
        if (Prefs.pendingToken(this) != null && !Prefs.linked(this)) checkLink();
    }

    private void render() {
        root.removeAllViews();
        boolean listening = Prefs.listenerEnabled(this);
        boolean canNotify = Notifier.canNotify(this);

        text("카드 결제 알림으로 가계부 입력", 20, true);
        text("카드 앱이나 문자로 결제 알림이 오면 \"가계부에 기록할까요?\" 알림을 띄워요. 누르면 금액·가맹점·날짜가 채워진 입력 창이 열리고, 저장은 직접 눌러요.\n"
            + "알림 내용은 이 휴대폰 안에서만 읽고 서버로 보내지 않아요. (아래 5번 자동 저장을 켜면 결제 알림 글만 가계부 서버로 보내 바로 저장해요)", 14, false);

        section("1. 알림 접근 허용", listening ? "✅ 허용됨" : "필요해요: 설정에서 \"가계부\"를 켜 주세요");
        if (!listening) button("알림 접근 설정 열기", v -> open(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)));

        if (Build.VERSION.SDK_INT >= 33) {
            section("2. 알림 표시 허용", canNotify ? "✅ 허용됨" : "필요해요: \"기록할까요?\" 알림과 푸시 알림을 보여 주려면 허용해 주세요");
            if (!canNotify) button("알림 허용하기", v -> requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, 1));
        }

        section("3. 절전 예외 (권장)", "삼성 휴대폰 등은 절전 기능이 알림 읽기를 멈출 수 있어요. 배터리 최적화 목록에서 \"가계부\"를 \"최적화 안 함\"으로 바꿔 주세요.");
        button("배터리 최적화 설정 열기", v -> open(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)));

        section("4. 알림을 읽을 앱", "결제 알림을 보낸 앱이 여기에 나타나요. 문자와 카드 앱에서 같은 결제가 두 번 오면 하나를 꺼 주세요.");
        List<String> apps = new ArrayList<>(Prefs.seenApps(this));
        Collections.sort(apps);
        if (apps.isEmpty()) text("아직 없어요. 카드로 결제하면 그 카드 앱이 나타나요.", 13, false);
        for (String pkg : apps) {
            Switch sw = new Switch(this);
            sw.setText(appLabel(pkg));
            sw.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
            sw.setChecked(Prefs.isAppEnabled(this, pkg));
            sw.setOnCheckedChangeListener((b, on) -> Prefs.setAppEnabled(this, pkg, on));
            sw.setPadding(0, dp(8), 0, dp(8));
            root.addView(sw);
        }

        renderAuto();

        section("6. 확인", "예시 결제 알림으로 \"기록할까요?\" 알림을 띄워 봐요. 누르면 입력 창이 채워져 열려야 해요.\n"
            + "\"바로 기록\" 버튼은 입력 창 없이 바로 저장해요. 테스트로 눌렀다면 저장 안내의 \"되돌리기\"를 눌러 지워 주세요.");
        button("테스트 알림 보내기", v -> Notifier.askToRecord(this, "[테스트] 신한카드 승인\n12,000원 일시불\n" + today() + " 12:30 테스트카페", System.currentTimeMillis()));

        View gap = new View(this);
        gap.setMinimumHeight(dp(16));
        root.addView(gap);
        button("가계부 열기", v -> { startActivity(MainActivity.ledgerIntent(this)); finish(); });
    }

    // ---- 5. 자동 저장 (카드 알림을 확인 없이 바로 저장, 서버 함수 pay-save) ----
    private void renderAuto() {
        String pending = Prefs.pendingToken(this);
        if (Prefs.linked(this)) {
            String name = Prefs.autoName(this);
            section("5. 자동 저장 (선택)", "✅ 가계부와 연결됨" + (name.isEmpty() ? "" : " (" + name + ")") + "\n"
                + "결제 알림이 오면 묻지 않고 바로 가계부에 저장한 뒤 \"저장했어요\" 알림으로 알려 줘요. 알림의 \"되돌리기\"로 지우거나 눌러서 고칠 수 있어요.\n"
                + "이때 결제 알림 글을 가계부 서버로 보내요. 취소·금액을 못 읽은 알림은 예전처럼 \"기록할까요?\"로 물어봐요.");
            Switch sw = new Switch(this);
            sw.setText("결제 알림을 자동으로 저장");
            sw.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
            sw.setChecked(Prefs.autoOn(this));
            sw.setOnCheckedChangeListener((b, on) -> Prefs.setAutoOn(this, on));
            sw.setPadding(0, dp(8), 0, dp(8));
            root.addView(sw);
            int q = AutoSaver.queued(this);
            if (q > 0) text("인터넷이 연결되면 보낼 결제 " + q + "건이 있어요.", 13, false);
            button("연결 끊기", v -> new AlertDialog.Builder(this)
                .setMessage("자동 저장 연결을 끊을까요? 다음부터는 \"기록할까요?\"로 물어봐요.")
                .setPositiveButton("끊기", (d, w) -> AutoSaver.run(() -> {
                    AutoSaver.unlink(getApplicationContext());
                    runOnUiThread(this::render);
                }))
                .setNegativeButton("취소", null)
                .show());
        } else if (pending != null) {
            section("5. 자동 저장 (선택)", checking ? "연결을 확인하는 중…"
                : (checkMsg != null ? checkMsg + "\n" : "") + "가계부 화면에서 \"연결하기\"를 눌렀다면 \"연결 확인\"을 눌러 주세요.");
            button("연결 확인", v -> checkLink());
            button("가계부 화면 다시 열기", v -> openLink(pending));
            button("연결 그만두기", v -> { Prefs.cancelLink(this); checkMsg = null; render(); });
        } else {
            section("5. 자동 저장 (선택)", "결제 알림이 오면 \"기록할까요?\"를 묻지 않고 바로 가계부에 저장해요. "
                + "가계부 화면에서 이 휴대폰을 한 번 연결하면 돼요(비밀번호는 이 앱에 저장하지 않아요).\n"
                + "켜면 결제 알림 글이 가계부 서버로 보내져요. 연결은 가계부 → 설정 → 카드 알림 자동 저장에서 언제든 끊을 수 있어요.");
            button("가계부와 연결하기", v -> startLink());
        }
    }

    /** 서버 주소를 받고 → 이 휴대폰의 연결 키를 만들어 → 가계부 화면을 #paylink=<키> 로 엶 (사람이 "연결하기"를 눌러야 연결됨) */
    private void startLink() {
        String host = getString(R.string.ledger_host);
        Toast.makeText(this, "가계부 화면을 여는 중…", Toast.LENGTH_SHORT).show();
        AutoSaver.run(() -> {
            String url = PayLink.functionUrl(PayApi.fetchSupabaseUrl(host));
            runOnUiThread(() -> {
                if (url == null) {
                    Toast.makeText(this, "가계부 서버 주소를 받지 못했어요. 인터넷 연결을 확인해 주세요.", Toast.LENGTH_LONG).show();
                    return;
                }
                String token = PayLink.newToken();
                Prefs.startLink(this, token, url);
                checkMsg = null;
                openLink(token);
            });
        });
    }

    private void openLink(String token) {
        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(PayLink.linkUrl(getString(R.string.ledger_host), token)), this, LauncherActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    private void checkLink() {
        String token = Prefs.pendingToken(this);
        if (token == null || checking) return;
        checking = true;
        render();
        AutoSaver.run(() -> {
            String name = AutoSaver.ping(getApplicationContext(), token);
            runOnUiThread(() -> {
                checking = false;
                if (name == null) checkMsg = "아직 연결되지 않았어요.";
                else if (name.isEmpty()) checkMsg = "인터넷 연결을 확인해 주세요.";
                else {
                    Prefs.finishLink(this, name);
                    checkMsg = null;
                    Toast.makeText(this, "자동 저장을 켰어요", Toast.LENGTH_SHORT).show();
                }
                if (!isFinishing()) render();
            });
        });
    }
    private void open(Intent i) {
        try { startActivity(i); } catch (RuntimeException e) { startActivity(new Intent(Settings.ACTION_SETTINGS)); }
    }

    private String appLabel(String pkg) {
        try {
            PackageManager pm = getPackageManager();
            ApplicationInfo ai = pm.getApplicationInfo(pkg, 0);
            return pm.getApplicationLabel(ai) + "  (" + pkg + ")";
        } catch (PackageManager.NameNotFoundException e) {
            return pkg;
        }
    }

    private static String today() {
        java.util.Calendar c = java.util.Calendar.getInstance();
        return String.format(java.util.Locale.ROOT, "%02d/%02d", c.get(java.util.Calendar.MONTH) + 1, c.get(java.util.Calendar.DAY_OF_MONTH));
    }

    private void section(String title, String desc) {
        View gap = new View(this);
        gap.setMinimumHeight(dp(18));
        root.addView(gap);
        text(title, 16, true);
        text(desc, 13, false);
    }

    private void text(String s, int sp, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setPadding(0, dp(4), 0, dp(4));
        root.addView(t);
    }

    private void button(String label, View.OnClickListener l) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setOnClickListener(l);
        root.addView(b);
    }

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }
}
