// 할 일 화면에 함께 보여 주는 납부일: 카드 결제 예정일, 앞으로 기록될 반복 지출 (보기만 함, 할 일 개수에는 안 들어감)
import { cardBills } from './cards.js';
import { occurrenceDate } from './recurring.js';

const months = (from, to) => {
  const out = [];
  let [y, m] = from.slice(0, 7).split('-').map(Number);
  for (let i = 0; i < 24; i += 1) {
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    if (ym > to.slice(0, 7)) break;
    out.push(ym);
    m += 1; if (m > 12) { m = 1; y += 1; }
  }
  return out;
};

/**
 * from~to(포함)의 납부 예정: { 날짜: [{ key, kind: 'card'|'recurring', label, amount, memberId }] }
 * 카드는 청구액이 있을 때만. 반복 지출은 오늘 이후이고 그 달이 아직 기록되지 않은 것만(기록된 것은 내역에 있음)
 */
export function moneyDays({ txs = [], cards = [], recurring = [], from, to, today }) {
  const out = {};
  const put = (date, x) => { if (date >= from && date <= to) (out[date] ||= []).push(x); };
  const yms = months(from, to);
  for (const { card, bills } of cardBills(txs, cards, yms)) {
    for (const b of bills) if (b.total > 0) put(b.date, { key: `c-${card.id}-${b.ym}`, kind: 'card', label: `${card.name} 결제일`, amount: b.total, memberId: null });
  }
  for (const r of recurring) {
    if (!r.active || r.type !== 'expense') continue;
    for (const ym of yms) {
      const date = occurrenceDate(ym, r.day);
      if (date < today || ym < r.start || (r.end && ym > r.end) || (r.last && ym <= r.last)) continue;
      put(date, { key: `r-${r.id}-${ym}`, kind: 'recurring', label: r.memo || r.category, amount: r.amount, memberId: r.memberId ?? null });
    }
  }
  return out;
}
