package app.moneyc.ledger;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** 실행: Android Studio 에서 이 파일 오른쪽 클릭 → Run, 또는 android 폴더에서 gradlew test */
public class PayDetectorTest {
    @Test
    public void 카드_승인_알림은_결제로_봄() {
        assertTrue(PayDetector.looksLikePayment("신한카드 승인\n12,000원 일시불\n11/27 14:23 스타벅스"));
        assertTrue(PayDetector.looksLikePayment("[KB국민카드] 45,000원 3개월 할부 결제 쿠팡"));
        assertTrue(PayDetector.looksLikePayment("체크카드 출금 8,500원 김밥천국"));
    }

    @Test
    public void 광고_청구예정_입금_금액없음은_무시() {
        assertFalse(PayDetector.looksLikePayment("이번 달 결제 예정 금액은 350,000원입니다"));
        assertFalse(PayDetector.looksLikePayment("[광고] 결제하면 5,000원 캐시백 이벤트"));
        assertFalse(PayDetector.looksLikePayment("급여 입금 3,000,000원"));
        assertFalse(PayDetector.looksLikePayment("카드 승인이 완료되었습니다"));
        assertFalse(PayDetector.looksLikePayment(null));
        assertFalse(PayDetector.looksLikePayment("   "));
    }

    @Test
    public void 제목과_본문을_겹치지_않게_합침() {
        assertEquals("신한카드\n12,000원 승인 스타벅스", PayDetector.join("신한카드", "12,000원 승인 스타벅스", "12,000원 승인"));
        assertEquals("a", PayDetector.join(null, "", " a "));
    }

    @Test
    public void 요약은_금액이_든_줄() {
        assertEquals("12,000원 일시불", PayDetector.summary("신한카드 승인\n12,000원 일시불\n스타벅스"));
        assertEquals("", PayDetector.summary(null));
    }

    @Test
    public void 주소는_encodeURIComponent_와_같게() {
        assertEquals("https://example.com/#pay=%EC%8A%B9%EC%9D%B8%2012%2C000%EC%9B%90%0A(%ED%85%8C%EC%8A%A4%ED%8A%B8)",
            PayDetector.payUrl("example.com", "승인 12,000원\n(테스트)"));
        assertEquals("a-_.!~*'()b%2B", PayDetector.encode("a-_.!~*'()b+"));
    }

    @Test
    public void 바로_기록_주소는_paysave() {
        assertEquals("https://example.com/#paysave=%EC%8A%B9%EC%9D%B8%2012%2C000%EC%9B%90",
            PayDetector.paySaveUrl("example.com", "승인 12,000원"));
        assertEquals("https://example.com/#paysave=", PayDetector.paySaveUrl("example.com", null));
    }

    @Test
    public void 알림_시각은_at_으로_붙임() {
        assertEquals("https://example.com/#pay=a%26at%3D1&at=1798434245000", PayDetector.payUrl("example.com", "a&at=1", 1798434245000L));
        assertEquals("https://example.com/#paysave=a&at=5", PayDetector.paySaveUrl("example.com", "a", 5));
        assertEquals("https://example.com/#paysave=a", PayDetector.paySaveUrl("example.com", "a", 0));
    }

    @Test
    public void 첫_금액() {
        assertEquals(12000L, PayDetector.firstAmount("승인 12,000원 누적 50,000원"));
        assertEquals(0L, PayDetector.firstAmount("금액 없음"));
    }
}
