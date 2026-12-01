import { useMemo, useRef, useState } from 'react';
import { MAX_TODO } from '../lib/outbox';
import { findMember, memberColor, ownerKey, SHARED_LABEL } from '../lib/members';
import { hasLink } from '../lib/links';
import { WEEKDAYS, won } from '../lib/format';
import { addDays, assigneeOf, dowOf, mondayOf, nextDue, nextOn, ruleText } from '../lib/todoRepeat';
import { needsOpts } from '../lib/outbox';
import { timeText } from '../../supabase/functions/_shared/todoAlarm.js';
import { GOAL_TEXT, TODO_VIEWS, achievement, addMonths, dueLabel, goalEnd, goalsOn, lateTodos, monthWeeks, splitTodos, todosOn, whoToMember } from '../lib/todos';
import { moneyDays } from '../lib/todoMoney';
import WhoFilter from './WhoFilter';

const DONE_PAGE = 10;
const day = (d) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일`;
const dayOfWeek = (d) => WEEKDAYS[dowOf(d)];
const left = (list) => list.filter((t) => !t.done).length;

/**
 * 할 일 페이지 (023, 반복 024). 보기: 전체 / 일 / 주 / 월 (date = 보고 있는 날짜)
 * ready: false 면 023 전 DB, repeatReady: false 면 024 전 DB (안내만 보이고 적은 것은 기기에 보관)
 * actions: { add(data), openNew(prefill), open(id), toggle(줄), skip(줄), remove(id), move(줄 목록, 날짜), pause(id), clearDone(ids), recheck() }
 */
export default function TodoPage({ todos: allTodos, checks, members, today, ready, repeatReady, payReady, optsReady, money, who, onWho, view, onView, date, onDate, newDue, actions }) {
  const [title, setTitle] = useState('');
  const [shown, setShown] = useState(DONE_PAGE);
  const [showDone, setShowDone] = useState(true);
  const [moving, setMoving] = useState(null); // 미루기 버튼을 연 줄
  const inputRef = useRef(null);
  const todos = allTodos;
  // 담당으로 걸러 보기: 번갈아 맡거나 이번 것만 바꾼 것이 있어 할 일이 아니라 줄마다 거름
  const mine = (list) => (who === 'all' ? list : list.filter((t) => ownerKey(members, t) === who));
  const all = useMemo(() => {
    const s = splitTodos(allTodos, checks, today);
    const f = (list) => (who === 'all' ? list : list.filter((t) => ownerKey(members, t) === who));
    return { open: f(s.open), done: f(s.done), rules: who === 'all' ? s.rules : s.rules.filter((t) => (t.opts?.turn ? t.opts.turn.some((x) => ownerKey(members, { memberId: x }) === who) : ownerKey(members, t) === who)) };
  }, [allTodos, checks, today, members, who]);
  const hasOpts = Object.values(allTodos).some((t) => needsOpts(t.opts));
  const hasPay = Object.values(allTodos).some((t) => t.pay);
  // 납부일: 보고 있는 기간의 카드 결제일·앞으로 기록될 반복 지출 (사람으로 걸러 보면 반복 지출은 그 사람 것만)
  const [from, to] = view === 'month' ? [`${date.slice(0, 7)}-01`, addDays(addMonths(`${date.slice(0, 7)}-01`, 1), -1)]
    : view === 'week' ? [mondayOf(date), addDays(mondayOf(date), 6)] : [date, date];
  const pays = useMemo(() => (view === 'all' || !money.show ? {}
    : moneyDays({ txs: money.txs, cards: money.cards, recurring: money.recurring, from, to, today })), [view, money.show, money.txs, money.cards, money.recurring, from, to, today]);
  const paysOn = (d) => (pays[d] || []).filter((p) => p.kind === 'card' || who === 'all' || ownerKey(members, p) === who);
  const payRows = (d) => paysOn(d).length > 0 && (
    <ul className="todo-pays">
      {paysOn(d).map((p) => (
        <li key={p.key}><button type="button" onClick={() => money.open(p.kind)}>
          <span>{p.kind === 'card' ? '💳' : '🔁'} {p.label}</span><span className="num">{won(p.amount)}</span></button></li>
      ))}
    </ul>
  );
  const hasRule = Object.values(allTodos).some((t) => t.rule);

  const quickAdd = (e) => {
    e.preventDefault();
    const t = title.trim();
    if (t) { actions.add({ title: t, due: newDue, memberId: whoToMember(who), memo: '' }); setTitle(''); }
    inputRef.current?.focus();
  };
  const move = (list, to) => { setMoving(null); actions.move(list, to); };

  // dated: 날짜별 화면이라 마감일 표시를 줄임 (지난 것만 표시)
  const renderRow = (t, dated = false) => {
    const m = findMember(members, t.memberId);
    const by = t.done && t.repeat ? findMember(members, t.by) : null;
    const goal = t.opts?.goal;
    const due = t.done ? null : goal && t.due >= today
      ? { text: t.due === goalEnd(goal, today) ? GOAL_TEXT[goal] : `${goal === 'week' ? `${day(mondayOf(t.due))} 주` : `${Number(t.due.slice(5, 7))}월`} 안에`, state: 'soon' } : dueLabel(t.due, today);
    const once = t.repeat && t.opts?.ex?.[t.occ];
    const at = t.at || t.opts?.at;
    return (
      <li key={t.key} className={`shop-row todo-row ${t.done ? 'in-cart' : ''}`}>
        <button type="button" className="check" role="checkbox" aria-checked={t.done}
          aria-label={`${t.title} ${t.done ? '다시 할 일로' : '완료'}`} onClick={() => actions.toggle(t)}>
          {t.done && !t.skipped && <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg>}
          {t.skipped && '–'}
        </button>
        <button type="button" className="body" onClick={() => actions.open(t.id, t.repeat ? t.occ : undefined)} aria-label={`${t.title} 수정`}>
          <span className="nm">{t.repeat && <span title="반복">🔁 </span>}{t.title}</span>
          <span className="sub">
            {members.length > 0 && <span className="who-badge"><span className="dot" style={{ background: memberColor(m) }} />{m ? m.name : SHARED_LABEL}</span>}
            {due && (!dated || goal || due.state === 'late') && <span className={`todo-when ${due.state}`}>{due.text}</span>}
            {at && !t.done && <span className="todo-atmark">⏰ {timeText(at)}</span>}
            {t.opts?.turn && t.repeat && <span title="번갈아 맡기">↻ 번갈아</span>}
            {once && <span>이번만 바꿈</span>}
            {t.pay && !t.done && <span className="todo-paymark">💰 {t.pay.amount ? won(t.pay.amount) : '기록'}</span>}
            {t.skipped && <span>건너뜀</span>}
            {by && !t.skipped && <span>{by.name} 완료</span>}
            {t.memo && <span className="todo-memo">{hasLink(t.memo) ? '🔗 ' : ''}{t.memo}</span>}
          </span>
        </button>
        <span className="todo-acts">
          {!t.done && t.repeat && <button type="button" className="linkbtn" onClick={() => actions.skip(t)} aria-label={`${t.title} 건너뛰기`}>건너뛰기</button>}
          {!t.done && !t.repeat && t.due && (t.due <= today || goal) && (
            <button type="button" className="linkbtn" aria-expanded={moving === t.key} aria-label={`${t.title} 미루기`}
              onClick={() => setMoving(moving === t.key ? null : t.key)}>미루기</button>
          )}
          {!t.repeat && <button type="button" className="iconbtn sm del" onClick={() => actions.remove(t.id)} aria-label={`${t.title} 삭제`}>✕</button>}
        </span>
        {moving === t.key && !t.done && (
          <div className="todo-move">
            {goal ? (
              <>
                {t.due < today && <button type="button" className="chip" onClick={() => move([t], today)}>{goal === 'week' ? '이번 주로' : '이번 달로'}</button>}
                <button type="button" className="chip" onClick={() => move([t], goal === 'week' ? addDays(today, 7) : addMonths(`${today.slice(0, 7)}-01`, 1))}>{goal === 'week' ? '다음 주로' : '다음 달로'}</button>
              </>
            ) : (
              <>
                {t.due < today && <button type="button" className="chip" onClick={() => move([t], today)}>오늘로</button>}
                <button type="button" className="chip" onClick={() => move([t], addDays(today, 1))}>내일로</button>
                <button type="button" className="chip" onClick={() => move([t], addDays(mondayOf(today), 7))}>다음 주 월요일로</button>
              </>
            )}
          </div>
        )}
      </li>
    );
  };

  const list = (items, empty) => (items.length
    ? <ul className="shop-list">{items.map((t) => renderRow(t, true))}</ul> : <div className="empty-mini">{empty}</div>);
  const addOn = (d) => <button type="button" className="linkbtn" aria-label={`${day(d)} 할 일 추가`} onClick={() => actions.openNew({ due: d })}>+ 추가</button>;

  // 주·월 목표: 보고 있는 날이 든 주와 달
  const goals = view === 'all' ? [] : mine(goalsOn(todos, date));
  const goalBox = ['week', 'month'].map((k) => {
    const rows = goals.filter((t) => t.opts.goal === k);
    if (!rows.length && view !== k) return null;
    const cur = goalEnd(k, date) === goalEnd(k, today);
    const name = k === 'week' ? (cur ? '이번 주' : `${day(mondayOf(date))} 주`) : cur ? '이번 달' : `${Number(date.slice(5, 7))}월`;
    return (
      <section key={k} className="card todo-goals" data-goal={k}>
        <h2><span>🎯 {name} 목표{left(rows) ? ` · ${left(rows)}개 남음` : ''}</span>
          <button type="button" className="linkbtn" aria-label={`${name} 목표 추가`} onClick={() => actions.openNew({ due: goalEnd(k, date), goal: k })}>+ 추가</button></h2>
        {rows.length > 0 && <ul className="shop-list">{rows.map((t) => renderRow(t, true))}</ul>}
      </section>
    );
  });
  // 달성률: 보고 있는 주·달의 오늘 전까지 (끝낸 것은 오늘·앞으로의 것도)
  const rate = useMemo(() => (view === 'week' || view === 'month' ? achievement(allTodos, checks, from, to, today) : null), [view, allTodos, checks, from, to, today]);
  const pct = (r) => Math.round((r.done / r.total) * 100);
  const rateRows = rate?.total ? [...members.map((m) => [m.id, m.name, memberColor(m)]), ['', SHARED_LABEL, memberColor(null)]]
    .map(([id, name, color]) => {
      const parts = Object.entries(rate.by).filter(([k]) => (findMember(members, k)?.id || '') === id).map(([, v]) => v);
      return { id, name, color, total: parts.reduce((a, v) => a + v.total, 0), done: parts.reduce((a, v) => a + v.done, 0) };
    }).filter((r) => r.total && (who === 'all' || ownerKey(members, { memberId: r.id || null }) === who)) : [];
  const rateSum = rateRows.reduce((a, r) => ({ total: a.total + r.total, done: a.done + r.done }), { total: 0, done: 0 });
  const bar = (r, color) => <span className="todo-bar" aria-hidden="true"><span style={{ width: `${pct(r)}%`, background: color }} /></span>;
  const rateBox = rateSum.total > 0 && (
    <section className="card todo-rate">
      <h2><span>📊 {view === 'week' ? '주' : '월'} 달성률 {pct(rateSum)}%</span><span className="num">{rateSum.done}/{rateSum.total}</span></h2>
      {bar(rateSum)}
      {members.length > 0 && who === 'all' && (
        <ul>{rateRows.map((r) => <li key={r.id || 'shared'}><span><span className="dot" style={{ background: r.color }} /> {r.name}</span>{bar(r, r.color)}<span className="num">{pct(r)}% ({r.done}/{r.total})</span></li>)}</ul>
      )}
      <p className="hint">오늘 전까지의 할 일과 이미 끝낸 할 일로 계산해요. 건너뛴 것과 지운 할 일은 빠져요.</p>
    </section>
  );

  const late = view === 'all' ? [] : mine(lateTodos(todos, checks, today));
  // 지난 할 일: 일·월 보기에서 오늘을 볼 때 위에 모음 (주 보기는 요일별 목록에 이미 보임)
  const lateBox = late.length > 0 && (
    <section className="card todo-late">
      <h2>
        <span>지난 할 일 {late.length}개</span>
        {late.some((t) => !t.repeat) && <button type="button" className="linkbtn" onClick={() => move(late.filter((t) => !t.repeat), today)}>모두 오늘로</button>}
      </h2>
      {list(late, '')}
    </section>
  );
  const noDue = all.open.filter((t) => !t.due).length;
  const noDueHint = noDue > 0 && (
    <button type="button" className="linkbtn todo-nodue" onClick={() => onView('all')}>날짜 없는 할 일 {noDue}개는 전체에서 봐요</button>
  );
  const week = mondayOf(date);
  const range = view === 'day' ? `${day(date)} (${dayOfWeek(date)})`
    : view === 'week' ? `${day(week)} – ${day(addDays(week, 6))}` : `${date.slice(0, 4)}년 ${Number(date.slice(5, 7))}월`;
  const step = (n) => onDate(view === 'day' ? addDays(date, n) : view === 'week' ? addDays(date, n * 7) : addMonths(date, n));
  const dayList = date && view !== 'all' ? mine(todosOn(todos, checks, date)) : [];

  return (
    <div className="shop todo">
      {(ready === false || (repeatReady === false && hasRule) || (payReady === false && hasPay) || (optsReady === false && hasOpts)) && (
        <section className="card board-off" role="status">
          {ready === false ? (
            <p className="hint">할 일을 함께 쓰려면 <b>DB 업데이트(023)가 필요해요.</b> Supabase SQL Editor에서 <code>supabase/023_todos.sql</code>,
              이어서 <code>024_todo_repeat.sql</code>, <code>025_todo_pay_backup.sql</code>, <code>027_todo_options.sql</code>을 실행해 주세요. 그 전에 적은 할 일은 이 기기에 보관됐다가 자동으로 올라가요.</p>
          ) : (repeatReady !== false || !hasRule) && (payReady !== false || !hasPay) ? (
            <p className="hint">주·월 목표, 알림 시각, 번갈아 맡기, 이번 것만 고치기를 함께 쓰려면 <b>DB 업데이트(027)가 필요해요.</b> Supabase SQL Editor에서
              <code>supabase/027_todo_options.sql</code>을 실행해 주세요. 그 전에 저장한 것은 이 기기에 보관됐다가 자동으로 올라가요.</p>
          ) : repeatReady !== false || !hasRule ? (
            <p className="hint">완료하면 가계부에 기록하는 할 일을 함께 쓰려면 <b>DB 업데이트(025)가 필요해요.</b> Supabase SQL Editor에서
              <code>supabase/025_todo_pay_backup.sql</code>을 실행해 주세요. 그 전에 저장한 것은 이 기기에 보관됐다가 자동으로 올라가요.</p>
          ) : (
            <p className="hint">반복 할 일을 함께 쓰려면 <b>DB 업데이트(024)가 필요해요.</b> Supabase SQL Editor에서 <code>supabase/024_todo_repeat.sql</code>을
              실행해 주세요. 그 전에 만든 반복 할 일과 완료 표시는 이 기기에 보관됐다가 자동으로 올라가요.</p>
          )}
          <button type="button" className="btn ghost sm" onClick={actions.recheck}>다시 확인</button>
        </section>
      )}
      <div className="todo-views" role="group" aria-label="보기">
        {TODO_VIEWS.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={view === k} onClick={() => { setMoving(null); onView(k); }}>{label}</button>
        ))}
      </div>
      <WhoFilter members={members} who={who} onChange={onWho} />
      {view !== 'all' && (
        <div className="todo-nav">
          <button type="button" className="iconbtn" aria-label="이전" onClick={() => step(-1)}>‹</button>
          <b aria-live="polite">{range}</b>
          <button type="button" className="iconbtn" aria-label="다음" onClick={() => step(1)}>›</button>
          {date !== today && <button type="button" className="linkbtn" onClick={() => onDate(today)}>오늘</button>}
          <button type="button" className="chip todo-money" aria-pressed={money.show} onClick={money.toggle}>💳 납부일</button>
        </div>
      )}

      <form className="quick-add card" onSubmit={quickAdd} noValidate>
        <input ref={inputRef} value={title} maxLength={MAX_TODO} aria-label="할 일 이름"
          placeholder={newDue ? `${newDue === today ? '오늘' : day(newDue)} 할 일` : '할 일 (예: 관리비 내기)'}
          onChange={(e) => setTitle(e.target.value)} />
        <button type="submit" className="btn primary sm">추가</button>
        <button type="button" className="btn ghost sm" title="마감일·반복·담당·메모까지 입력"
          onClick={() => { actions.openNew({ title: title.trim(), due: newDue }); setTitle(''); }}>자세히</button>
      </form>

      {view === 'month' && (
        <section className="card">
          <div className="cal-head">{WEEKDAYS.map((w, i) => <div key={w} className={i === 0 ? 'sun' : i === 6 ? 'sat' : ''}>{w}</div>)}</div>
          {monthWeeks(date.slice(0, 7)).map((w) => (
            <div className="cal-week" key={w.find(Boolean)}>
              {w.map((d, i) => {
                if (!d) return <div key={i} className="cal-cell empty" />;
                const items = mine(todosOn(todos, checks, d));
                const n = left(items);
                return (
                  <button key={d} type="button" className={`cal-cell todo-cell ${d === today ? 'today' : ''} ${d === date ? 'sel' : ''} ${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}`}
                    aria-pressed={d === date} aria-label={`${day(d)} 남은 할 일 ${n}개, 끝낸 것 ${items.length - n}개${paysOn(d).length ? `, 납부 ${paysOn(d).length}건` : ''}`} onClick={() => onDate(d)}>
                    <span className="d">{Number(d.slice(8))}</span>
                    {paysOn(d).length > 0 && <span className="pay" title="납부일">💳</span>}
                    {n > 0 && <span className="n">{n}</span>}
                    {n === 0 && items.length > 0 && <span className="ok">✓</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </section>
      )}

      {(view === 'day' || view === 'month') && (
        <>
          {date === today && lateBox}
          {goalBox}
          <section className="card todo-day">
            <h2><span>{date === today ? '오늘' : `${day(date)} (${dayOfWeek(date)})`}{left(dayList) ? ` · ${left(dayList)}개 남음` : ''}</span>{addOn(date)}</h2>
            {payRows(date)}
            {(dayList.length > 0 || !paysOn(date).length) && list(dayList, '이날 할 일이 없어요.')}
          </section>
          {noDueHint}
          {rateBox}
        </>
      )}

      {view === 'week' && (
        <>
          {goalBox}
          {Array.from({ length: 7 }, (_, i) => addDays(week, i)).map((d) => {
            const items = mine(todosOn(todos, checks, d));
            return (
              <section key={d} className={`card todo-weekday ${d === today ? 'today' : ''}`} data-date={d}>
                <h2><span>{dayOfWeek(d)} · {day(d)}{d === today ? ' (오늘)' : ''}{left(items) ? ` · ${left(items)}개 남음` : ''}</span>{addOn(d)}</h2>
                {payRows(d)}
                {items.length > 0 && list(items, '')}
              </section>
            );
          })}
          {late.some((t) => t.due < week) && week === mondayOf(today) && (
            <button type="button" className="linkbtn todo-nodue" onClick={() => onView('all')}>지난주까지 남은 할 일 {late.filter((t) => t.due < week).length}개는 전체에서 봐요</button>
          )}
          {noDueHint}
          {rateBox}
        </>
      )}

      {view === 'all' && (
        <>
          <section className="card">
            <h2>할 일 <span style={{ fontWeight: 500, fontSize: 12.5 }}>{all.open.length ? `${all.open.length}개` : ''}</span></h2>
            {all.open.length === 0
              ? <div className="empty-mini">{all.done.length ? '할 일을 모두 끝냈어요.' : '할 일을 위에서 추가해 보세요.'}</div>
              : <ul className="shop-list todo-open">{all.open.map((t) => renderRow(t))}</ul>}
          </section>

          {all.rules.length > 0 && (
            <section className="card">
              <h2>🔁 반복 할 일 <span style={{ fontWeight: 500, fontSize: 12.5 }}>{all.rules.length}개</span></h2>
              <ul className="shop-list todo-rules">
                {all.rules.map((t) => {
                  const next = t.rule.after ? nextOn(t, t.due) : nextDue(t, addDays(today, 1));
                  const nextWho = next && t.opts?.turn ? findMember(members, assigneeOf(t, next))?.name : '';
                  const ended = !!t.rule.end && (t.rule.after ? t.rule.end < t.due : t.rule.end < today);
                  return (
                    <li key={t.id} className={`todo-rule ${t.rule.active && !ended ? '' : 'off'}`}>
                      <button type="button" className="body" onClick={() => actions.open(t.id)} aria-label={`${t.title} 반복 수정`}>
                        <span className="nm">{t.title}</span>
                        <span className="sub">{ruleText(t.rule, t.due)}
                          {ended ? ' · 끝남' : !t.rule.active ? ' · 멈춤' : next ? ` · 다음 ${day(next)}${nextWho ? ` ${nextWho}` : ''}` : ''}
                          {t.streak > 1 && ` · 🔥 ${t.streak}번 연속`}</span>
                      </button>
                      {!ended && <button type="button" className="linkbtn" onClick={() => actions.pause(t.id)}>{t.rule.active ? '멈추기' : '다시 시작'}</button>}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {all.done.length > 0 && (
            <section className="card">
              <h2>
                <button type="button" className="linkbtn todo-fold" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)}>
                  {showDone ? '▾' : '▸'} 완료 {all.done.length}개
                </button>
                {all.done.some((t) => !t.repeat) && (
                  <button type="button" className="linkbtn danger-text" onClick={() => actions.clearDone(all.done.filter((t) => !t.repeat).map((t) => t.id))}>완료한 것 지우기</button>
                )}
              </h2>
              {showDone && (
                <>
                  <ul className="shop-list todo-done">{all.done.slice(0, shown).map((t) => renderRow(t))}</ul>
                  {all.done.length > shown && (
                    <button type="button" className="linkbtn" onClick={() => setShown((n) => n + DONE_PAGE)}>{all.done.length - shown}개 더 보기</button>
                  )}
                </>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
