import { useMemo } from 'react';
import { colorOf, useCategories } from '../lib/categories';
import { won } from '../lib/format';
import { sharePercents } from '../lib/members';

const R = 52;
const C = 2 * Math.PI * R;

export default function CategoryDonut({ expenses, total }) {
  const cats = useCategories();
  const color = (name) => colorOf(cats, name);
  // 카테고리 전체를 큰 순으로 (묶지 않음)
  const rows = useMemo(() => {
    const by = {};
    for (const t of expenses) by[t.category] = (by[t.category] || 0) + (Number(t.amount) || 0);
    return Object.entries(by).sort((a, b) => b[1] - a[1]);
  }, [expenses]);

  if (!total) {
    return (
      <div className="card">
        <h2>카테고리별 지출</h2>
        <div className="empty-mini">이 달 지출이 아직 없어요.</div>
      </div>
    );
  }

  // 비율 합이 99%·101%가 되지 않게 (사람별 합계와 같은 방식)
  const pcs = sharePercents(rows.map(([, v]) => v), total);
  let offset = 0;
  const gap = rows.length > 1 ? 2 : 0;

  return (
    <div className="card">
      <h2>카테고리별 지출</h2>
      <div className="donut-wrap">
        <div className="donut">
          <svg viewBox="0 0 132 132" aria-hidden="true">
            {rows.map(([cat, v]) => {
              const len = (v / total) * C;
              const el = (
                <circle key={cat} r={R} cx="66" cy="66" fill="none" stroke={color(cat)} strokeWidth="18"
                  strokeDasharray={`${Math.max(0, len - gap)} ${C}`} strokeDashoffset={-offset}>
                  <title>{`${cat} ${won(v)}`}</title>
                </circle>
              );
              offset += len;
              return el;
            })}
          </svg>
          <div className="center"><div>최다<b>{rows[0][0]}</b></div></div>
        </div>
        <ul className="legend">
          {rows.map(([cat, v], i) => (
            <li key={cat}>
              <span className="sw" style={{ background: color(cat) }} />
              <span className="nm">{cat} <span className="pc">{pcs[i]}%</span></span>
              <span className="num" style={{ fontSize: 12.5 }}>{won(v)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
