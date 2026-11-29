package app.moneyc.ledger;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** 서버 함수(pay-save) 호출. 백그라운드 스레드에서만 부름 */
final class PayApi {
    private PayApi() {}

    static final class Result {
        final int code;          // HTTP 상태, 연결 실패면 0
        final JSONObject body;   // 응답 JSON (없으면 빈 객체)
        Result(int code, JSONObject body) { this.code = code; this.body = body == null ? new JSONObject() : body; }
        boolean offline() { return code == 0 || code >= 500; }
        String status() { return body.optString("status", ""); }
    }

    static Result call(String functionUrl, String token, JSONObject payload) {
        if (functionUrl == null || !PayLink.validToken(token)) return new Result(401, null);
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(functionUrl).openConnection();
            c.setConnectTimeout(10000);
            c.setReadTimeout(15000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            c.setRequestProperty("x-pay-token", token);
            byte[] data = payload.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream o = c.getOutputStream()) { o.write(data); }
            int code = c.getResponseCode();
            InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
            String text = in == null ? "" : read(in);
            JSONObject body;
            try { body = new JSONObject(text); } catch (Exception e) { body = null; }
            return new Result(code, body);
        } catch (IOException | RuntimeException e) {
            return new Result(0, null);
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** 웹앱의 /ledger-config.json 에서 서버 주소 (실패하면 null) */
    static String fetchSupabaseUrl(String host) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(PayLink.configUrl(host)).openConnection();
            c.setConnectTimeout(10000);
            c.setReadTimeout(10000);
            c.setInstanceFollowRedirects(false);
            if (c.getResponseCode() != 200) return null;
            return PayLink.supabaseUrlFrom(read(c.getInputStream()));
        } catch (IOException | RuntimeException e) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static String read(InputStream in) throws IOException {
        try (InputStream s = in; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int n, total = 0;
            while ((n = s.read(buf)) > 0) {
                total += n;
                if (total > 64 * 1024) break; // 응답은 작음
                out.write(buf, 0, n);
            }
            return out.toString("UTF-8");
        }
    }
}
