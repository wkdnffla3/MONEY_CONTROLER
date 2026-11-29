package app.moneyc.ledger;

import java.security.SecureRandom;
import java.text.NumberFormat;
import java.util.Locale;
import java.util.Random;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 카드 알림 자동 저장의 순수 계산 (안드로이드 기능 없이 → 단위 테스트 가능)
 * - 연결 키: 이 휴대폰이 무작위로 만든 64자리 16진수. 가계부 웹앱을 #paylink=<키> 로 열어 사람이 확인하면 서버에 해시로 등록됨
 * - 서버 함수 주소: 웹앱이 빌드 때 만드는 /ledger-config.json 의 supabaseUrl + /functions/v1/pay-save
 */
final class PayLink {
    private PayLink() {}

    private static final Pattern TOKEN = Pattern.compile("^[0-9a-f]{64}$");
    private static final Pattern URL_IN_JSON = Pattern.compile("\"supabaseUrl\"\\s*:\\s*\"(https://[A-Za-z0-9.-]+(?::\\d{1,5})?)\"");

    static String newToken() { return newToken(new SecureRandom()); }

    static String newToken(Random r) {
        byte[] b = new byte[32];
        r.nextBytes(b);
        StringBuilder s = new StringBuilder(64);
        for (byte x : b) s.append(Character.forDigit((x >> 4) & 15, 16)).append(Character.forDigit(x & 15, 16));
        return s.toString();
    }

    static boolean validToken(String t) { return t != null && TOKEN.matcher(t).matches(); }

    /** 웹앱에서 연결 확인 양식을 여는 주소 (# 뒷부분은 서버로 전송되지 않음). 웹앱 src/lib/payDevices.js 의 PAY_LINK_HASH */
    static String linkUrl(String host, String token) { return "https://" + host + "/#paylink=" + token; }

    static String configUrl(String host) { return "https://" + host + "/ledger-config.json"; }

    /** /ledger-config.json 글 → https 서버 주소 (없거나 https 가 아니면 null) */
    static String supabaseUrlFrom(String json) {
        if (json == null) return null;
        Matcher m = URL_IN_JSON.matcher(json);
        return m.find() ? m.group(1) : null;
    }

    static String functionUrl(String supabaseUrl) {
        if (supabaseUrl == null || !supabaseUrl.startsWith("https://")) return null;
        String base = supabaseUrl.endsWith("/") ? supabaseUrl.substring(0, supabaseUrl.length() - 1) : supabaseUrl;
        return base + "/functions/v1/pay-save";
    }

    /** "스타벅스 45,000원 · 카페·간식" */
    static String summary(String memo, long amount, String category) {
        String won = NumberFormat.getNumberInstance(Locale.KOREA).format(amount) + "원";
        String m = memo == null || memo.trim().isEmpty() ? "결제" : memo.trim();
        return m + " " + won + (category == null || category.isEmpty() ? "" : " · " + category);
    }

    /** 내역 수정 화면 주소 (웹앱이 ?tx=<ID> 로 열면 수정 창) */
    static String editUrl(String host, String txId) { return "https://" + host + "/?tx=" + PayDetector.encode(txId == null ? "" : txId); }
}
