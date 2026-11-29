package app.moneyc.ledger;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.util.Random;

/** 카드 알림 자동 저장: 연결 키·주소 계산 */
public class PayLinkTest {
    @Test
    public void 연결_키는_64자리_16진수_무작위() {
        String a = PayLink.newToken(), b = PayLink.newToken();
        assertEquals(64, a.length());
        assertTrue(PayLink.validToken(a));
        assertNotEquals(a, b);
        assertEquals(PayLink.newToken(new Random(1)), PayLink.newToken(new Random(1)));
        assertFalse(PayLink.validToken("ABC"));
        assertFalse(PayLink.validToken(a.toUpperCase()));
        assertFalse(PayLink.validToken(null));
    }

    @Test
    public void 웹앱_연결_주소와_수정_주소() {
        assertEquals("https://ledger.example/#paylink=" + "ab".repeat(32), PayLink.linkUrl("ledger.example", "ab".repeat(32)));
        assertEquals("https://ledger.example/ledger-config.json", PayLink.configUrl("ledger.example"));
        assertEquals("https://ledger.example/?tx=pay-1a2b", PayLink.editUrl("ledger.example", "pay-1a2b"));
    }

    @Test
    public void 설정_파일에서_https_서버_주소만() {
        assertEquals("https://abc.supabase.co", PayLink.supabaseUrlFrom("{\"supabaseUrl\":\"https://abc.supabase.co\"}\n"));
        assertEquals("https://db.home.test:8443", PayLink.supabaseUrlFrom("{ \"supabaseUrl\" : \"https://db.home.test:8443\" }"));
        assertNull(PayLink.supabaseUrlFrom("{\"supabaseUrl\":\"http://abc.supabase.co\"}"));
        assertNull(PayLink.supabaseUrlFrom("{\"supabaseUrl\":\"\"}"));
        assertNull(PayLink.supabaseUrlFrom("{\"supabaseUrl\":\"https://evil.example/@x\"}"));
        assertNull(PayLink.supabaseUrlFrom(null));
        assertEquals("https://abc.supabase.co/functions/v1/pay-save", PayLink.functionUrl("https://abc.supabase.co"));
        assertEquals("https://abc.supabase.co/functions/v1/pay-save", PayLink.functionUrl("https://abc.supabase.co/"));
        assertNull(PayLink.functionUrl(null));
        assertNull(PayLink.functionUrl("http://abc.supabase.co"));
    }

    @Test
    public void 저장_알림_요약() {
        assertEquals("스타벅스 45,000원 · 카페·간식", PayLink.summary("스타벅스", 45000, "카페·간식"));
        assertEquals("결제 1,000원", PayLink.summary(" ", 1000, ""));
    }
}
