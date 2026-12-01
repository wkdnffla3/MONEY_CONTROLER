import { useState } from 'react';
import { isDateStr, isValidTodoRule, MAX_MEMO, MAX_TODO } from '../lib/outbox';
import { SHARED_LABEL, findMember, memberColor } from '../lib/members';
import { GOAL_TEXT, goalEnd, nextDay } from '../lib/todos';
import { BEFORES, timeText } from '../../supabase/functions/_shared/todoAlarm.js';
import { assigneeOf, endOfCount, historyOf, nextOn, occView, streak } from '../lib/todoRepeat';
import TodoRepeatFields, { newRule } from './TodoRepeatFields';
import { useCategories } from '../lib/categories';
import { useFormData } from '../lib/formData';
import { formatAmountInput, parseAmount } from '../lib/format';
import MemoLinks from './MemoLinks';

const blank = (o) => { const x = Object.fromEntries(Object.entries(o).filter(([, v]) => v != null)); return Object.keys(x).length ? x : null; };
const dayText = (d) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일`;

function MemberChips({ members, value, onChange }) {
  return (
    <div className="chips">
      {members.map((m) => (
        <button key={m.id} type="button" className="chip" aria-pressed={value === m.id} onClick={() => onChange(m.id)}>
          <span className="dot" style={{ background: memberColor(m) }} />{m.name}
        </button>
      ))}
      <button type="button" className="chip" aria-pressed={value === null} onClick={() => onChange(null)}>
        <span className="dot" style={{ background: memberColor(null) }} />{SHARED_LABEL}
      </button>
    </div>
  );
}

/** 이번 것만 고치기: 이 차례의 이름·날짜·담당·시각·메모. 전체와 같은 값은 저장하지 않음 */
function OnceForm({ initial, occ, members, onSubmit }) {
  const ex = initial.opts?.ex?.[occ] || {};
  const v = occView(initial, occ, ex.date || occ);
  const base = occView({ ...initial, opts: { ...initial.opts, ex: undefined } }, occ);
  const known = (id) => (id && members.some((m) => m.id === id) ? id : null);
  const [title, setTitle] = useState(v.title);
  const [date, setDate] = useState(v.due);
  const [memberId, setMemberId] = useState(known(v.memberId));
  const [at, setAt] = useState(v.at || '');
  const [memo, setMemo] = useState(v.memo || '');
  const [error, setError] = useState('');
  const submit = (e) => {
    e.preventDefault();
    if (!title.trim()) { setError('할 일을 입력해 주세요.'); return; }
    if (!isDateStr(date)) { setError('날짜를 다시 확인해 주세요.'); return; }
    const x = {};
    if (title.trim() !== base.title) x.title = title.trim();
    if (memo.trim() !== (base.memo || '')) x.memo = memo.trim();
    if (date !== occ) x.date = date;
    if (memberId !== known(base.memberId)) x.memberId = memberId;
    if ((at || null) !== base.at) x.at = at || null;
    onSubmit(Object.keys(x).length ? x : null, occ);
  };
  return (
    <form className="form" onSubmit={submit} noValidate>
      <p className="hint">{dayText(occ)} 차례만 바뀌고, 다른 날은 그대로예요.</p>
      <div className="field">
        <label htmlFor="to-title">할 일</label>
        <input id="to-title" maxLength={MAX_TODO} value={title} onChange={(e) => { setTitle(e.target.value); setError(''); }} />
      </div>
      <div className="field">
        <label htmlFor="to-date">이번에 할 날</label>
        <input id="to-date" type="date" value={date} onChange={(e) => { setDate(e.target.value); setError(''); }} />
      </div>
      {members.length > 0 && <div className="field"><label>이번 담당</label><MemberChips members={members} value={memberId} onChange={setMemberId} /></div>}
      <div className="field">
        <label htmlFor="to-at">알림 시각</label>
        <div className="todo-at">
          <input id="to-at" type="time" step="300" value={at} onChange={(e) => setAt(e.target.value)} />
          {at && <button type="button" className="linkbtn" onClick={() => setAt('')}>끄기</button>}
        </div>
      </div>
      <div className="field">
        <label htmlFor="to-memo">메모</label>
        <input id="to-memo" maxLength={MAX_MEMO} value={memo} onChange={(e) => setMemo(e.target.value)} />
      </div>
      <div className="err" aria-live="polite">{error}</div>
      <div className="form-actions">
        {Object.keys(ex).length > 0 && <button type="button" className="btn" onClick={() => onSubmit(null, occ)}>원래대로</button>}
        <button type="submit" className="btn primary">이번 것만 저장</button>
      </div>
    </form>
  );
}

/** 할 일 추가·수정. occ: 누른 반복 차례의 날짜 → "이번 것만"을 고를 수 있음 */
export default function TodoForm(props) {
  const { initial, occ, members = [], onSubmit } = props;
  const [once, setOnce] = useState(false);
  if (!occ || !initial?.rule || initial.rule.after) return <FullForm {...props} />;
  return (
    <>
      <div className="chips todo-scope" role="group" aria-label="고치는 범위">
        <button type="button" className="chip" aria-pressed={!once} onClick={() => setOnce(false)}>앞으로 모두</button>
        <button type="button" className="chip" aria-pressed={once} onClick={() => setOnce(true)}>이번 것만</button>
      </div>
      {once ? <OnceForm initial={initial} occ={occ} members={members} onSubmit={onSubmit} /> : <FullForm {...props} />}
    </>
  );
}

/** 전체 고치기. onSubmit({ title, due, memberId, memo, rule, pay, opts }), onDelete() */
function FullForm({ id, initial, prefill, checks = {}, members = [], defaultMemberId = null, today, onSubmit, onDelete }) {
  const validId = (id) => (id && members.some((m) => m.id === id) ? id : null);
  const [title, setTitle] = useState(initial?.title || prefill?.title || '');
  const [due, setDue] = useState(initial?.due || prefill?.due || '');
  const [memberId, setMemberId] = useState(validId(initial ? initial.memberId : defaultMemberId));
  const [memo, setMemo] = useState(initial?.memo || '');
  const [rule, setRule] = useState(initial?.rule || null);
  const [goal, setGoal] = useState(initial ? initial.opts?.goal || null : prefill?.goal || null); // 주·월 목표
  const [at, setAt] = useState(initial?.opts?.at || '');
  const [before, setBefore] = useState(initial?.opts?.before || 0);
  const [turn, setTurn] = useState(() => { const a = (initial?.opts?.turn || []).filter((x) => members.some((m) => m.id === x)); return a.length >= 2 ? a : null; });
  const [pay, setPay] = useState(initial?.pay || null); // 완료하면 가계부에 기록 (025)
  const cats = useCategories().expense;
  const { cards } = useFormData();
  const payCats = pay && !cats.some((c) => c.name === pay.category) ? [...cats, { name: pay.category, icon: '📦' }] : cats;
  const [error, setError] = useState('');

  const submit = (e) => {
    e.preventDefault();
    if (!title.trim()) { setError('할 일을 입력해 주세요.'); return; }
    if (due && !isDateStr(due)) { setError('마감일을 다시 확인해 주세요.'); return; }
    if (goal && !due) { setError('어느 주·달의 목표인지 날짜를 골라 주세요.'); return; }
    if (rule && turn && turn.length < 2) { setError('번갈아 맡을 사람을 두 명 이상 골라 주세요.'); return; }
    let r = null;
    if (rule) {
      if (!due) { setError('반복을 시작할 날짜를 골라 주세요.'); return; }
      r = { ...rule };
      if (!r.after) { delete r.after; delete r.prev; }
      if (r.count != null && !(r.count >= 1 && r.count <= 200)) { setError('횟수는 1~200번으로 적어 주세요.'); return; }
      if (r.freq === 'week' && !r.days.length) { setError('반복할 요일을 골라 주세요.'); return; }
      if (!isValidTodoRule(r)) { setError('반복 간격이나 끝나는 날을 다시 확인해 주세요.'); return; }
      if (r.count) r.end = endOfCount(r, due, r.count);
      const ok = nextOn({ due, rule: { ...r, active: true, from: null } }, due);
      if ((r.count && !r.end) || !ok) { setError('이 조건으로는 반복되는 날이 없어요. 끝나는 날을 다시 확인해 주세요.'); return; }
    }
    const hasDay = due && !goal;
    const opts = blank({ goal: r ? null : goal, at: hasDay && at ? at : null, before: hasDay && at && before ? before : null,
      turn: r && turn ? turn : null, ex: r && !r.after ? initial?.opts?.ex : null, by: initial?.opts?.by });
    onSubmit({ title: title.trim(), due: goal ? goalEnd(goal, due) : due || null, memberId: r && turn ? null : memberId, opts, memo: memo.trim(), rule: r,
      pay: pay ? { ...pay, cardId: cards.some((c) => c.id === pay.cardId) ? pay.cardId : null } : null });
  };

  const changeFreq = (freq) => {
    setError('');
    if (!freq) { setRule(null); return; }
    const start = due || today;
    if (!due) setDue(start);
    setGoal(null);
    if (rule?.freq !== freq) setRule({ ...newRule(freq, start), ...(rule ? { active: rule.active, end: rule.end, count: rule.count, from: rule.from, ...(rule.after ? { after: true } : {}) } : {}) });
  };
  const changeDue = (v) => {
    setDue(v); setError('');
    // 시작일을 따라 정해진 요일·날짜였으면 새 시작일에 맞춤 (새로 만들 때만)
    if (rule && v && due && !initial?.rule) {
      const was = newRule(rule.freq, due);
      const now = newRule(rule.freq, v);
      if (rule.freq === 'week' && String(was.days) === String(rule.days)) setRule({ ...rule, days: now.days });
      if (rule.freq === 'month' && was.day === rule.day) setRule({ ...rule, day: now.day });
    }
  };
  const nextOcc = rule && turn?.length > 1 && due ? nextOn({ due, rule: { ...rule, active: true } }, rule.after ? due : today) : null;
  const nowTurn = nextOcc ? findMember(members, assigneeOf({ due, rule, opts: { turn } }, nextOcc))?.name : '';
  const history = initial?.rule && id ? historyOf(id, checks) : [];
  const run = history.length ? streak(id, initial, checks, today) : 0;

  return (
    <form className="form" onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor="td-title">할 일</label>
        <input id="td-title" autoFocus maxLength={MAX_TODO} placeholder="예: 관리비 내기, 세탁소 들르기" value={title}
          onChange={(e) => { setTitle(e.target.value); setError(''); }} />
      </div>
      <div className="field">
        <label htmlFor="td-due">{goal ? `${goal === 'week' ? '어느 주' : '어느 달'} (그 안의 아무 날)` : rule ? (rule.after ? '다음 차례' : '시작일') : <>마감일 <span style={{ fontWeight: 400 }}>(없어도 돼요)</span></>}</label>
        <input id="td-due" type="date" value={due} onChange={(e) => changeDue(e.target.value)} />
        <div className="chips todo-due">
          {[['오늘', today], ['내일', nextDay(today)], ['없음', '']].map(([label, v]) => (
            <button key={label} type="button" className="chip" aria-pressed={!goal && due === v} onClick={() => { setGoal(null); changeDue(v); }}>{label}</button>
          ))}
          {!rule && Object.entries(GOAL_TEXT).map(([k, label]) => (
            <button key={k} type="button" className="chip" aria-pressed={goal === k && due === goalEnd(k, today)} onClick={() => { setGoal(k); changeDue(goalEnd(k, today)); }}>{label}</button>
          ))}
        </div>
      </div>
      <TodoRepeatFields rule={rule} due={due} onChange={(r) => { setRule(r); setError(''); }} onFreq={changeFreq} />
      {members.length > 0 && (
        <div className="field">
          <label>담당</label>
          {!(rule && turn) && <MemberChips members={members} value={memberId} onChange={setMemberId} />}
          {rule && members.length > 1 && (
            <label className="check todo-turn">
              <input type="checkbox" checked={!!turn} onChange={(e) => { setError(''); setTurn(e.target.checked ? [...members.filter((m) => m.id === memberId), ...members.filter((m) => m.id !== memberId)].slice(0, 10).map((m) => m.id) : null); }} />
              번갈아 맡기
            </label>
          )}
          {rule && turn && (
            <>
              <div className="chips" role="group" aria-label="번갈아 맡을 사람">
                {[...turn, ...members.map((m) => m.id).filter((x) => !turn.includes(x))].map((x) => {
                  const m = findMember(members, x); const k = turn.indexOf(x);
                  return (
                    <button key={x} type="button" className="chip" aria-pressed={k >= 0}
                      onClick={() => { setError(''); setTurn(k >= 0 ? turn.filter((y) => y !== x) : [...turn, x].slice(0, 10)); }}>
                      <span className="dot" style={{ background: memberColor(m) }} />{k >= 0 ? `${k + 1}. ` : ''}{m.name}
                    </button>
                  );
                })}
              </div>
              <p className="hint">누른 순서대로 돌아가며 맡아요. 건너뛴 차례도 한 번으로 세요.{nowTurn ? ` 다음은 ${nowTurn}님이에요.` : ''}</p>
            </>
          )}
        </div>
      )}
      {due && !goal && (
        <div className="field">
          <label htmlFor="td-at">알림 시각 <span style={{ fontWeight: 400 }}>(없어도 돼요)</span></label>
          <div className="todo-at">
            <input id="td-at" type="time" step="300" value={at} onChange={(e) => setAt(e.target.value)} />
            {at && (
              <>
                <select className="select sm" aria-label="미리 알림" value={before} onChange={(e) => setBefore(Number(e.target.value))}>
                  {BEFORES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                </select>
                <button type="button" className="linkbtn" onClick={() => setAt('')}>끄기</button>
              </>
            )}
          </div>
          {at && <p className="hint">{timeText(at)}{before ? ' 기준으로 미리' : '에'} 알려요. 푸시는 5분쯤 늦을 수 있어요.</p>}
        </div>
      )}
      <div className="field todo-pay">
        <label className="check">
          <input type="checkbox" checked={!!pay} onChange={(e) => setPay(e.target.checked ? { amount: 0, category: cats[0].name, cardId: null } : null)} />
          완료하면 가계부에 기록
        </label>
        {pay && (
          <>
            <div className="amount-input sm">
              <input inputMode="numeric" aria-label="기록할 금액" placeholder="그때 입력" value={pay.amount ? formatAmountInput(pay.amount) : ''}
                onChange={(e) => setPay({ ...pay, amount: parseAmount(formatAmountInput(parseAmount(e.target.value))) || 0 })} />
              <span>원</span>
            </div>
            <div className="row2">
              <select className="select sm" aria-label="기록할 카테고리" value={pay.category} onChange={(e) => setPay({ ...pay, category: e.target.value })}>
                {payCats.map((c) => <option key={c.name} value={c.name}>{c.icon} {c.name}</option>)}
              </select>
              {cards.length > 0 && (
                <select className="select sm" aria-label="기록할 결제수단" value={cards.some((c) => c.id === pay.cardId) ? pay.cardId : ''} onChange={(e) => setPay({ ...pay, cardId: e.target.value || null })}>
                  <option value="">현금·체크카드</option>
                  {cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              )}
            </div>
            <p className="hint">완료를 누르면 채워진 지출 입력창이 열려요. 저장은 직접 눌러요.</p>
          </>
        )}
      </div>
      <div className="field">
        <label htmlFor="td-memo">메모</label>
        <input id="td-memo" maxLength={MAX_MEMO} value={memo} onChange={(e) => setMemo(e.target.value)} />
        <MemoLinks text={memo} />
      </div>
      {history.length > 0 && (
        <div className="field">
          <label>최근 기록{run > 1 ? ` · 🔥 ${run}번 연속` : ''}</label>
          <ul className="todo-history">
            {history.slice(0, 10).map((c) => (
              <li key={c.date}><span>{c.date.replace(/-/g, '.')}</span>
                <span>{c.status === 'skip' ? '건너뜀' : `✓ ${findMember(members, c.by)?.name || ''} 완료`}</span></li>
            ))}
          </ul>
        </div>
      )}
      <div className="err" aria-live="polite">{error}</div>
      <div className="form-actions">
        {onDelete && <button type="button" className="btn danger" onClick={onDelete}>삭제</button>}
        <button type="submit" className="btn primary">{initial ? '수정 완료' : '추가'}</button>
      </div>
    </form>
  );
}
