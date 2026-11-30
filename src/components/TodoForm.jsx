import { useState } from 'react';
import { isDateStr, isValidTodoRule, MAX_MEMO, MAX_TODO } from '../lib/outbox';
import { SHARED_LABEL, findMember, memberColor } from '../lib/members';
import { nextDay } from '../lib/todos';
import { endOfCount, historyOf, nextOn, streak } from '../lib/todoRepeat';
import TodoRepeatFields, { newRule } from './TodoRepeatFields';
import { useCategories } from '../lib/categories';
import { useFormData } from '../lib/formData';
import { formatAmountInput, parseAmount } from '../lib/format';
import MemoLinks from './MemoLinks';

/** 할 일 추가·수정. onSubmit({ title, due, memberId, memo, rule, pay }), onDelete() */
export default function TodoForm({ id, initial, prefill, checks = {}, members = [], defaultMemberId = null, today, onSubmit, onDelete }) {
  const validId = (id) => (id && members.some((m) => m.id === id) ? id : null);
  const [title, setTitle] = useState(initial?.title || prefill?.title || '');
  const [due, setDue] = useState(initial?.due || prefill?.due || '');
  const [memberId, setMemberId] = useState(validId(initial ? initial.memberId : defaultMemberId));
  const [memo, setMemo] = useState(initial?.memo || '');
  const [rule, setRule] = useState(initial?.rule || null);
  const [pay, setPay] = useState(initial?.pay || null); // 완료하면 가계부에 기록 (025)
  const cats = useCategories().expense;
  const { cards } = useFormData();
  const payCats = pay && !cats.some((c) => c.name === pay.category) ? [...cats, { name: pay.category, icon: '📦' }] : cats;
  const [error, setError] = useState('');

  const submit = (e) => {
    e.preventDefault();
    if (!title.trim()) { setError('할 일을 입력해 주세요.'); return; }
    if (due && !isDateStr(due)) { setError('마감일을 다시 확인해 주세요.'); return; }
    let r = null;
    if (rule) {
      if (!due) { setError('반복을 시작할 날짜를 골라 주세요.'); return; }
      r = { ...rule };
      if (r.count != null && !(r.count >= 1 && r.count <= 200)) { setError('횟수는 1~200번으로 적어 주세요.'); return; }
      if (r.freq === 'week' && !r.days.length) { setError('반복할 요일을 골라 주세요.'); return; }
      if (!isValidTodoRule(r)) { setError('반복 간격이나 끝나는 날을 다시 확인해 주세요.'); return; }
      if (r.count) r.end = endOfCount(r, due, r.count);
      const ok = nextOn({ due, rule: { ...r, active: true, from: null } }, due);
      if ((r.count && !r.end) || !ok) { setError('이 조건으로는 반복되는 날이 없어요. 끝나는 날을 다시 확인해 주세요.'); return; }
    }
    onSubmit({ title: title.trim(), due: due || null, memberId, memo: memo.trim(), rule: r,
      pay: pay ? { ...pay, cardId: cards.some((c) => c.id === pay.cardId) ? pay.cardId : null } : null });
  };

  const changeFreq = (freq) => {
    setError('');
    if (!freq) { setRule(null); return; }
    const start = due || today;
    if (!due) setDue(start);
    if (rule?.freq !== freq) setRule({ ...newRule(freq, start), ...(rule ? { active: rule.active, end: rule.end, count: rule.count, from: rule.from } : {}) });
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
        <label htmlFor="td-due">{rule ? '시작일' : <>마감일 <span style={{ fontWeight: 400 }}>(없어도 돼요)</span></>}</label>
        <input id="td-due" type="date" value={due} onChange={(e) => changeDue(e.target.value)} />
        <div className="chips todo-due">
          {[['오늘', today], ['내일', nextDay(today)], ['없음', '']].map(([label, v]) => (
            <button key={label} type="button" className="chip" aria-pressed={due === v} onClick={() => changeDue(v)}>{label}</button>
          ))}
        </div>
      </div>
      <TodoRepeatFields rule={rule} due={due} onChange={(r) => { setRule(r); setError(''); }} onFreq={changeFreq} />
      {members.length > 0 && (
        <div className="field">
          <label>담당</label>
          <div className="chips">
            {members.map((m) => (
              <button key={m.id} type="button" className="chip" aria-pressed={memberId === m.id} onClick={() => setMemberId(m.id)}>
                <span className="dot" style={{ background: memberColor(m) }} />{m.name}
              </button>
            ))}
            <button type="button" className="chip" aria-pressed={memberId === null} onClick={() => setMemberId(null)}>
              <span className="dot" style={{ background: memberColor(null) }} />{SHARED_LABEL}
            </button>
          </div>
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
