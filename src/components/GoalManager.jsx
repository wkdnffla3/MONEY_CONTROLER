import { useState } from 'react';
import { iconOf, useCategories } from '../lib/categories';
import { formatAmountInput, parseAmount, todayStr, won } from '../lib/format';
import { MAX_AMOUNT, MAX_TAG_LEN, newId } from '../lib/outbox';
import { GOAL_NAME_MAX, goalHint, goalProgress, MAX_GOALS } from '../lib/goals';

const PRESETS = [1000000, 3000000, 5000000, 10000000];
const ymLabel = (ym) => { const [y, m] = ym.split('-').map(Number); return `${y}년 ${m}월`; };
const dayLabel = (d) => { const [y, m, dd] = d.split('-').map(Number); return `${y}년 ${m}월 ${dd}일`; };

/**
 * 저축 목표 만들기·고치기·지우기, 모은 돈 더하기.
 * onSave(목록, 안내 문구, 지운 항목?) — 지우면 알림에 되돌리기
 */
export default function GoalManager({ goals, txs, tags = [], onSave }) {
  const [editing, setEditing] = useState(goals.length ? null : 'new'); // null | 'new' | 목표 id
  const [adding, setAdding] = useState(null); // 모은 돈 더하는 목표 id
  const [addAmt, setAddAmt] = useState('');
  const today = todayStr();
  const cats = useCategories();

  if (editing) {
    const goal = editing === 'new' ? null : goals.find((g) => g.id === editing);
    return (
      <GoalForm goal={goal} tags={tags} canCancel={goals.length > 0} onCancel={() => setEditing(null)}
        onDone={(g) => {
          const exists = goals.some((x) => x.id === g.id);
          onSave(exists ? goals.map((x) => (x.id === g.id ? g : x)) : [...goals, g], exists ? '저축 목표를 고쳤어요' : `"${g.name}" 목표를 만들었어요`);
          setEditing(null);
        }} />
    );
  }

  const addSaved = (g) => {
    const n = parseAmount(addAmt);
    if (!n) return;
    const base = Math.min(MAX_AMOUNT, (g.base || 0) + n);
    onSave(goals.map((x) => (x.id === g.id ? { ...x, base } : x)), `"${g.name}"에 ${won(n)}을 더했어요`);
    setAdding(null);
    setAddAmt('');
  };

  return (
    <div className="form">
      <p className="hint">목표에 지출 카테고리(예: 저축)나 태그를 연결하면, 그렇게 기록한 지출이 자동으로 모은 돈에 더해져요. 따로 모은 돈은 "모은 돈 더하기"로 넣어요.</p>
      <ul className="rule-list goal-list">
        {goals.map((g, i) => {
          const p = goalProgress(g, txs, today);
          return (
            <li key={g.id} className={p.reached ? 'done' : ''}>
              <div className="ic">{p.reached ? '🎉' : '🐷'}</div>
              <div className="meta">
                <div className="cat">{g.name}</div>
                <div className="memo">
                  <span className="num">{won(p.saved)}</span> / <span className="num">{won(g.target)}</span> ({p.pct}%) · {goalHint(p, g)}
                </div>
                <div className={`bar ${p.overdue ? 'warn' : ''}`}><span style={{ width: `${p.pct}%` }} /></div>
                <div className="memo">
                  {g.cat || g.tag
                    ? <>자동: {[g.cat && `${iconOf(cats, 'expense', g.cat)} ${g.cat}`, g.tag && `#${g.tag}`].filter(Boolean).join(' · ')} ({dayLabel(g.since)}부터){p.thisMonth ? ` · 이번 달 ${won(p.thisMonth)}` : ''}</>
                    : '직접 더한 금액만'}
                  {g.due ? ` · 목표 ${ymLabel(g.due)}` : ''}
                </div>
                {adding === g.id && (
                  <form className="goal-add" onSubmit={(e) => { e.preventDefault(); addSaved(g); }}>
                    <div className="amount-input sm">
                      <input aria-label="더할 금액" inputMode="numeric" placeholder="0" autoFocus maxLength={16} value={addAmt}
                        onChange={(e) => setAddAmt(formatAmountInput(parseAmount(e.target.value)))} />
                      <span>원</span>
                    </div>
                    <button type="button" className="btn ghost sm" onClick={() => { setAdding(null); setAddAmt(''); }}>취소</button>
                    <button type="submit" className="btn primary sm">더하기</button>
                  </form>
                )}
              </div>
              <div />
              <div className="rule-actions">
                {adding !== g.id && !p.reached && <button type="button" className="linkbtn" onClick={() => { setAdding(g.id); setAddAmt(''); }}>모은 돈 더하기</button>}
                <button type="button" className="linkbtn" onClick={() => setEditing(g.id)}>수정</button>
                <button type="button" className="linkbtn danger-text"
                  onClick={() => onSave(goals.filter((x) => x.id !== g.id), `"${g.name}" 목표를 지웠어요`, { item: g, index: i })}>삭제</button>
              </div>
            </li>
          );
        })}
      </ul>
      {goals.length < MAX_GOALS
        ? <button type="button" className="btn ghost" onClick={() => setEditing('new')}>+ 저축 목표 만들기</button>
        : <p className="hint">저축 목표는 {MAX_GOALS}개까지 만들 수 있어요.</p>}
      <p className="hint">목표를 지워도 내역은 그대로예요. 함께 쓰는 가계부라면 참여자 모두 같은 목표를 봐요.</p>
    </div>
  );
}

function GoalForm({ goal, tags, canCancel, onCancel, onDone }) {
  const cats = useCategories();
  const [name, setName] = useState(goal?.name || '');
  const [target, setTarget] = useState(formatAmountInput(goal?.target || 0));
  const [base, setBase] = useState(formatAmountInput(goal?.base || 0));
  const [due, setDue] = useState(goal?.due || '');
  const [cat, setCat] = useState(goal ? goal.cat ?? null : (cats.expense.find((c) => c.name === '저축')?.name ?? null));
  const [tag, setTag] = useState(goal?.tag || '');
  const [since, setSince] = useState(goal?.since || todayStr());
  const [error, setError] = useState('');
  const catList = !cat || cats.expense.some((c) => c.name === cat) ? cats.expense : [...cats.expense, { name: cat, icon: '📦' }];

  const submit = (e) => {
    e.preventDefault();
    const n = name.trim();
    const t = parseAmount(target);
    const b = parseAmount(base);
    const tg = tag.trim().replace(/^#/, '');
    if (!n) { setError('목표 이름을 입력해 주세요 (예: 여행, 비상금).'); return; }
    if (!t) { setError('목표 금액을 입력해 주세요.'); return; }
    if (t > MAX_AMOUNT || b > MAX_AMOUNT) { setError('금액이 너무 커요.'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(since)) { setError('언제부터 쌓을지 날짜를 골라 주세요.'); return; }
    if (due && due < todayStr().slice(0, 7) && due !== goal?.due) { setError('목표 달은 이번 달 이후로 골라 주세요.'); return; }
    onDone({
      id: goal?.id || newId().slice(0, 40), name: n.slice(0, GOAL_NAME_MAX), target: t, base: b, since,
      cat: cat || null, tag: tg ? tg.slice(0, MAX_TAG_LEN) : null, due: /^\d{4}-\d{2}$/.test(due) ? due : null,
    });
  };

  return (
    <form className="form" onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor="gl-name">목표 이름</label>
        <input id="gl-name" autoFocus maxLength={GOAL_NAME_MAX} placeholder="예: 제주 여행, 비상금" value={name}
          onChange={(e) => { setName(e.target.value); setError(''); }} />
      </div>
      <div className="field">
        <label htmlFor="gl-target">목표 금액</label>
        <div className="amount-input">
          <input id="gl-target" inputMode="numeric" placeholder="0" maxLength={16} value={target}
            onChange={(e) => { setError(''); setTarget(formatAmountInput(parseAmount(e.target.value))); }} />
          <span>원</span>
        </div>
        <div className="quick">
          {PRESETS.map((v) => <button key={v} type="button" onClick={() => { setError(''); setTarget(formatAmountInput(v)); }}>{v / 10000}만</button>)}
        </div>
      </div>
      <div className="row2">
        <div className="field">
          <label htmlFor="gl-base">이미 모은 돈</label>
          <div className="amount-input">
            <input id="gl-base" inputMode="numeric" placeholder="0" maxLength={16} value={base}
              onChange={(e) => setBase(formatAmountInput(parseAmount(e.target.value)))} />
            <span>원</span>
          </div>
        </div>
        <div className="field">
          <label htmlFor="gl-due">목표 달 (선택)</label>
          <input id="gl-due" type="month" value={due} onChange={(e) => { setDue(e.target.value); setError(''); }} />
        </div>
      </div>
      <div className="field">
        <label>자동으로 더할 지출 카테고리</label>
        <div className="chips">
          <button type="button" className="chip" aria-pressed={!cat} onClick={() => setCat(null)}>연결 안 함</button>
          {catList.map(({ name: c, icon }) => (
            <button key={c} type="button" className="chip" aria-pressed={cat === c} onClick={() => setCat(c)}>{icon} {c}</button>
          ))}
        </div>
      </div>
      <div className="row2">
        <div className="field">
          <label htmlFor="gl-tag">또는 태그 (선택)</label>
          <input id="gl-tag" list="gl-tags" maxLength={MAX_TAG_LEN + 1} placeholder="예: 여행" value={tag} onChange={(e) => setTag(e.target.value)} />
          <datalist id="gl-tags">{tags.map((t) => <option key={t} value={t} />)}</datalist>
        </div>
        <div className="field">
          <label htmlFor="gl-since">언제부터 쌓을지</label>
          <input id="gl-since" type="date" value={since} onChange={(e) => setSince(e.target.value)} />
        </div>
      </div>
      <p className="hint">고른 카테고리나 태그로 "{dayLabel(/^\d{4}-\d{2}-\d{2}$/.test(since) ? since : todayStr())}" 이후에 기록한 지출이 모은 돈에 더해져요. 예: 적금에 넣은 돈을 "저축" 카테고리 지출로 기록.</p>
      <div className="err" aria-live="polite">{error}</div>
      <div className="form-actions">
        {canCancel && <button type="button" className="btn ghost" onClick={onCancel}>취소</button>}
        <button type="submit" className="btn primary">{goal ? '수정 완료' : '만들기'}</button>
      </div>
    </form>
  );
}

