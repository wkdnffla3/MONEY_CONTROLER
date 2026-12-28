import { useMemo } from 'react';
import { SearchIcon } from './Icons';
import { iconOf, useCategories } from '../lib/categories';
import { isRecurringTxId } from '../lib/recurring';
import { isShoppingTxId } from '../lib/shopping';
import { useFormData } from '../lib/formData';
import CalendarView from './CalendarView';
import { findMember, memberColor } from '../lib/members';
import { WEEKDAYS, sumByType, todayStr, won } from '../lib/format';

const FILTERS = [['all', '전체'], ['expense', '지출'], ['income', '수입']];

/**
 * view: 'list' | 'calendar'. 달력에서 날짜를 고르면 그날 내역만 아래에 보여줌.
 * ym: 달력용 { y, m }. onSearch: 상세 검색 열기
 */
import { hasLink } from '../lib/links';

export default function TxList({ items, filter, onFilter, query, onQuery, onOpen, members = [], view = 'list', onView, ym, day, onDay, onSearch, commentCounts = {}, isRepeat = isRecurringTxId }) {
  const { cards } = useFormData();
  const visible = useMemo(() => {
    let list = items;
    if (view === 'calendar') list = day ? list.filter((t) => t.date === day) : [];
    if (filter !== 'all') list = list.filter((t) => (t.type === 'income') === (filter === 'income'));
    const q = query.trim().toLowerCase();
    // 메모·카테고리·사람 이름('공동' 포함)·카드 이름·태그(#붙여도 됨)
    if (q) list = list.filter((t) => (t.memo || '').toLowerCase().includes(q) || (t.category || '').toLowerCase().includes(q)
      || (members.length > 0 && (findMember(members, t.memberId)?.name || '공동').toLowerCase().includes(q))
      || (t.cardId && (cards.find((c) => c.id === t.cardId)?.name || '').toLowerCase().includes(q))
      || (t.tags || []).some((x) => x.toLowerCase().includes(q.replace(/^#/, ''))));
    // 날짜 최신 순 → 같은 날은 시각 늦은 순(시각 없는 내역은 아래) → 입력한 순서
    return [...list].sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1)
      : (a.time || '') !== (b.time || '') ? ((a.time || '') < (b.time || '') ? 1 : -1)
        : (b.createdAt || 0) - (a.createdAt || 0)));
  }, [items, filter, query, members, cards, view, day]);

  const groups = useMemo(() => {
    const m = new Map();
    for (const t of visible) {
      if (!m.has(t.date)) m.set(t.date, []);
      m.get(t.date).push(t);
    }
    return [...m.entries()];
  }, [visible]);

  const today = todayStr();
  const cats = useCategories();

  return (
    <section className="card" aria-label="내역">
      <h2>
        <span>내역 {visible.length > 0 && <span style={{ fontWeight: 500, fontSize: 12.5 }}>{visible.length}건</span>}</span>
        {onView && (
          <span className="seg mini" role="group" aria-label="보기 방식">
            <button type="button" aria-pressed={view === 'list'} onClick={() => onView('list')}>목록</button>
            <button type="button" aria-pressed={view === 'calendar'} onClick={() => onView('calendar')}>달력</button>
          </span>
        )}
      </h2>
      {view === 'calendar' && <CalendarView list={items} ym={ym} selected={day} onPick={onDay} />}
      <div className="toolbar">
        <div className="seg" role="group" aria-label="유형 필터">
          {FILTERS.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={filter === key} onClick={() => onFilter(key)}>{label}</button>
          ))}
        </div>
        <label className="search">
          <span className="sr">검색</span>
          <SearchIcon />
          <input type="search" placeholder={members.length ? "메모·카테고리·이름 검색" : "메모·카테고리 검색"} value={query} onChange={(e) => onQuery(e.target.value)} />
        </label>
        {onSearch && <button type="button" className="btn ghost sm" onClick={onSearch} title="기간·금액·태그 등으로 여러 달 검색">상세 검색</button>}
      </div>

      {view === 'calendar' && !day ? (
        <div className="empty-mini">날짜를 누르면 그날 내역이 보여요.</div>
      ) : groups.length === 0 ? (
        <div className="empty">
          <div className="big">{items.length ? '🔍' : '🧾'}</div>
          <p>{items.length ? '조건에 맞는 내역이 없어요.' : <>이 달의 내역이 아직 없어요.<br />첫 수입이나 지출을 기록해 보세요.</>}</p>
        </div>
      ) : groups.map(([date, rows]) => {
        const d = new Date(`${date}T00:00:00`);
        const s = sumByType(rows);
        const label = date === today ? '오늘' : `${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEKDAYS[d.getDay()]}요일`;
        return (
          <div className="day-group" key={date}>
            <div className="day-head">
              <span>{label}</span>
              <span className="num">
                {s.inc > 0 && <span style={{ color: 'var(--income)' }}>+{won(s.inc)} </span>}
                {s.exp > 0 && `-${won(s.exp)}`}
              </span>
            </div>
            {rows.map((t) => {
              const isInc = t.type === 'income';
              return (
                <div
                  key={t.id}
                  className="tx"
                  role="button"
                  tabIndex={0}
                  onClick={() => onOpen(t.id)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(t.id); } }}
                >
                  <div className="ic" style={{ background: isInc ? 'var(--income-soft)' : 'var(--surface-2)' }}>
                    {iconOf(cats, isInc ? 'income' : 'expense', t.category)}
                  </div>
                  <div className="meta">
                    <div className="cat">{t.category}{isRepeat(t.id) && <span className="rec-mark" title="매달 반복">🔁</span>}{isShoppingTxId(t.id) && <span className="rec-mark" title="장보기에서 결제 확정">🛒</span>}{t.time && <span className="tx-time">{t.time.slice(0, 5)}</span>}</div>
                    <div className="memo">
                      {members.length > 0 && (() => {
                        const m = findMember(members, t.memberId);
                        return <span className="who-badge"><span className="dot" style={{ background: memberColor(m) }} />{m ? m.name : '공동'}</span>;
                      })()}
                      {t.memo || (members.length || t.tags?.length || t.cardId ? '' : '\u00a0')}
                      {t.cardId && (() => {
                        const c = cards.find((x) => x.id === t.cardId);
                        return c ? <span className="card-mark"> · 💳 {c.name}{(t.inst || 1) > 1 ? ` ${t.inst}개월` : ''}</span> : null;
                      })()}
                      {(t.tags || []).map((x) => <span key={x} className="tag-mark">#{x}</span>)}
                      {hasLink(t.memo) ? <span className="link-mark" title="링크 있음 (눌러서 열기)">🔗</span> : null}
                      {commentCounts[t.id] ? <span className="cm-mark" title="댓글">💬 {commentCounts[t.id]}</span> : null}
                    </div>
                  </div>
                  <div className={`amt num ${isInc ? 'inc' : ''}`}>{isInc ? '+' : '-'}{won(t.amount)}</div>
                </div>
              );
            })}
          </div>
        );
      })}
    </section>
  );
}
