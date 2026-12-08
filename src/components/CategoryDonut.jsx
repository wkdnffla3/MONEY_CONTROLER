import { useMemo, useState } from 'react';
import { colorOf, useCategories } from '../lib/categories';
import { won } from '../lib/format';
import { sharePercents } from '../lib/members';

const R = 52;
const C = 2 * Math.PI * R;
const REST = '그 외';

export default function CategoryDonut({ expenses, total }) {
  const cats = useCategories();
  const color = (name) => colorOf(cats, name);
  const [open, setOpen] = useState(false);
  // all = 큰 순 전체, rows = 그래프·범례(6개 넘으면 5개 + "그 외"), rest = "그 외"에 들어간 것
  const { all, rows, rest } = useMemo(() => {
    const by = {};
    for (const t of expenses) by[t.category] = (by[t.category] || 0) + (Number(t.amount) || 0);
    const all = Object.entries(by).sort((a, b) => b[1] - a[1]);
    if (all.length <= 6) return { all, rows: all, rest: [] };
    const rest = all.slice(5);
    return { all, rows: all.slice(0, 5).concat([[REST, rest.reduce((s, x) => s + x[1], 0)]]), rest };
  }, [expenses]);

  if (!total) {
    return (
      <div className="card">
        <h2>카테고리별 지출</h2>
        <div className="empty-mini">이 달 지출이 아직 없어요.</div>
      </div>
    );
  }

  // 비율 합이 99%·101%가 되지 않게 (사람별 합계와 같은 방식). "그 외" = 펼친 줄들의 합
  const allPcs = sharePercents(all.map(([, v]) => v), total);
  const pcs = rest.length ? allPcs.slice(0, 5).concat([allPcs.slice(5).reduce((a, b) => a + b, 0)]) : allPcs;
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
          {rows.map(([cat, v], i) => (cat === REST && rest.length ? (
            <li key={REST} className="legend-rest">
              <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
                <span className="sw" style={{ background: color(cat) }} />
                <span className="nm">{cat} {rest.length}개 <span className="pc">{pcs[i]}%</span> <span className="chev" aria-hidden="true">{open ? '▴' : '▾'}</span></span>
                <span className="num" style={{ fontSize: 12.5 }}>{won(v)}</span>
              </button>
            </li>
          ) : (
            <li key={cat}>
              <span className="sw" style={{ background: color(cat) }} />
              <span className="nm">{cat} <span className="pc">{pcs[i]}%</span></span>
              <span className="num" style={{ fontSize: 12.5 }}>{won(v)}</span>
            </li>
          )))}
        </ul>
      </div>
      {open && rest.length > 0 && (
        <ul className="legend legend-more" aria-label="그 외 카테고리">
          {rest.map(([cat, v], i) => (
            <li key={cat}>
              <span className="sw" style={{ background: color(REST) }} />
              <span className="nm">{cat} <span className="pc">{allPcs[5 + i]}%</span></span>
              <span className="num" style={{ fontSize: 12.5 }}>{won(v)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
