package app.moneyc.ledger;

import java.nio.charset.StandardCharsets;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 알림 글이 카드 결제 알림처럼 보이는지 판단하고, 웹앱으로 넘길 주소를 만듦.
 * 금액·가맹점·날짜를 자세히 읽는 일은 웹앱(src/lib/payText.js)이 함 → 여기서는 "결제 같음"만 가볍게 거름.
 * 안드로이드 기능을 쓰지 않는 순수 자바라 단위 테스트로 확인함 (app/src/test).
 */
public final class PayDetector {
    private PayDetector() {}

    public static final int MAX_TEXT = 2000;

    private static final Pattern AMOUNT = Pattern.compile("\\d[\\d,]*\\s*원");
    private static final Pattern KEYWORD = Pattern.compile("승인|결제|사용|일시불|할부|체크카드|신용카드|출금");
    // 결제가 아닌 알림 (광고·청구 예정·입금 등)
    private static final Pattern NOT_PAY = Pattern.compile("광고|이벤트|혜택|쿠폰|캐시백\\s*지급|청구\\s*예정|결제\\s*예정|결제일\\s*안내|명세서|입금|충전\\s*완료|한도\\s*안내");

    /** 금액(○○원)과 결제 낱말이 있고, 광고·청구 안내·입금 같은 말이 없으면 결제 알림으로 봄 */
    public static boolean looksLikePayment(String text) {
        if (text == null) return false;
        String t = text.trim();
        if (t.isEmpty() || t.length() > MAX_TEXT) return false;
        return AMOUNT.matcher(t).find() && KEYWORD.matcher(t).find() && !NOT_PAY.matcher(t).find();
    }

    /** 알림의 제목·본문 조각을 줄바꿈으로 합침 (빈 것·겹치는 것은 뺌: 긴 본문이 짧은 본문을 포함하면 긴 것만) */
    public static String join(CharSequence... parts) {
        Set<String> out = new LinkedHashSet<>();
        for (CharSequence p : parts) {
            if (p == null) continue;
            String s = p.toString().trim();
            if (s.isEmpty()) continue;
            boolean covered = false;
            for (String o : out) if (o.contains(s)) { covered = true; break; }
            if (covered) continue;
            out.removeIf(s::contains);
            out.add(s);
        }
        String joined = String.join("\n", out);
        return joined.length() > MAX_TEXT ? joined.substring(0, MAX_TEXT) : joined;
    }

    /** "기록할까요?" 알림에 보여 줄 한 줄 (금액이 든 줄 우선, 최대 80자) */
    public static String summary(String text) {
        if (text == null) return "";
        String best = "";
        for (String line : text.split("\\r?\\n")) {
            String l = line.trim();
            if (l.isEmpty()) continue;
            if (best.isEmpty()) best = l;
            if (AMOUNT.matcher(l).find()) { best = l; break; }
        }
        return best.length() > 80 ? best.substring(0, 79) + "…" : best;
    }

    /** 웹앱 주소: https://주소/#pay=<알림 글>. # 뒷부분은 서버로 가지 않아 알림 글이 기기 밖으로 나가지 않음 */
    public static String payUrl(String host, String text) { return payUrl(host, text, 0); }

    /** at: 카드 알림이 온 시각(밀리초). 있으면 "&at=<시각>" 을 붙여 웹앱이 그 날짜·시각으로 채움 (글 안의 & 는 %26 이라 겹치지 않음) */
    public static String payUrl(String host, String text, long at) {
        return "https://" + host + "/#pay=" + encode(text == null ? "" : text) + atPart(at);
    }

    /** "바로 기록" 주소: 웹앱이 입력 창 없이 바로 저장 (되돌리기 가능). 웹앱 src/lib/shareTarget.js 의 PAY_SAVE_HASH */
    public static String paySaveUrl(String host, String text) { return paySaveUrl(host, text, 0); }

    public static String paySaveUrl(String host, String text, long at) {
        return "https://" + host + "/#paysave=" + encode(text == null ? "" : text) + atPart(at);
    }

    private static String atPart(long at) { return at > 0 ? "&at=" + at : ""; }

    /** 자바스크립트 encodeURIComponent 와 같은 규칙 (공백은 %20, +는 쓰지 않음) */
    public static String encode(String s) {
        StringBuilder b = new StringBuilder();
        for (byte x : s.getBytes(StandardCharsets.UTF_8)) {
            int c = x & 0xff;
            if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')
                    || c == '-' || c == '_' || c == '.' || c == '!' || c == '~' || c == '*' || c == '\'' || c == '(' || c == ')') {
                b.append((char) c);
            } else {
                b.append('%').append(Character.toUpperCase(Character.forDigit(c >> 4, 16))).append(Character.toUpperCase(Character.forDigit(c & 15, 16)));
            }
        }
        return b.toString();
    }

    /** 첫 금액 (테스트·요약용). 없으면 0 */
    static long firstAmount(String text) {
        if (text == null) return 0;
        Matcher m = AMOUNT.matcher(text);
        if (!m.find()) return 0;
        try { return Long.parseLong(m.group().replaceAll("[^0-9]", "")); } catch (NumberFormatException e) { return 0; }
    }
}
