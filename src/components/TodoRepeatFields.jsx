import { WEEKDAYS } from '../lib/format';
import { MAX_EVERY } from '../lib/outbox';
import { NTH, dowOf, nextOn, ruleText } from '../lib/todoRepeat';

const FREQ = [[null, '안 함'], ['day', '매일'], ['week', '매주'], ['month', '매달'], ['year', '매년']];
const UNIT = { day: '일', week: '주', month: '달', year: '년' };

/** 시작일에 맞춘 처음 규칙 */
export const newRule = (freq, due) => ({
  freq, every: 1, active: true, end: null, count: null, from: null,
  ...(freq === 'week' ? { days: [dowOf(due)] } : {}),
  ...(freq === 'month' ? { day: Number(due.slice(8)) } : {}),
});

/** 반복 입력칸. rule 이 null 이면 반복 안 함. due = 시작일 */
export default function TodoRepeatFields({ rule, due, onChange, onFreq }) {
  const set = (o) => onChange({ ...rule, ...o });
  const d = due ? Number(due.slice(8)) : 1;
  const dow = due ? dowOf(due) : 0;
  const nth = Math.min(4, Math.ceil(d / 7));
  const same = (days) => [...rule.days].sort().join() === days.join();
  // 매달: 지금 고른 것 + 시작일에서 고를 수 있는 것
  const monthOpts = rule?.freq === 'month' ? [
    ...(rule.nth ? [{ day: null, nth: rule.nth, dow: rule.dow }] : [{ day: rule.day, nth: null, dow: null }]),
    { day: d, nth: null, dow: null }, { day: 31, nth: null, dow: null },
    { day: null, nth, dow }, { day: null, nth: 5, dow },
  ].filter((o, i, a) => a.findIndex((x) => x.day === o.day && x.nth === o.nth && x.dow === o.dow) === i) : [];
  const first = rule && due && rule.every > 0 && (rule.freq !== 'week' || rule.days.length > 0)
    ? nextOn({ due, rule: { ...rule, active: true, from: null, end: null } }, due) : null;

  return (
    <div className="field todo-repeat">
      <label>반복</label>
      <div className="chips">
        {FREQ.map(([k, label]) => (
          <button key={label} type="button" className="chip" aria-pressed={(rule?.freq ?? null) === k} onClick={() => onFreq(k)}>{label}</button>
        ))}
      </div>
      {rule && (
        <>
          <div className="todo-every">
            <input type="number" inputMode="numeric" min="1" max={MAX_EVERY[rule.freq]} aria-label="반복 간격" value={rule.every || ''}
              onChange={(e) => set({ every: parseInt(e.target.value, 10) || 0 })} />
            <span>{UNIT[rule.freq]}{rule.after ? ' 뒤' : '마다'}</span>
          </div>
          <div className="chips" role="group" aria-label="반복 기준">
            <button type="button" className="chip" aria-pressed={!rule.after} onClick={() => set({ after: false })}>정해진 날짜</button>
            <button type="button" className="chip" aria-pressed={!!rule.after} onClick={() => set({ after: true, count: null })}>끝낸 날부터</button>
          </div>
          {rule.freq === 'week' && !rule.after && (
            <div className="chips">
              {[1, 2, 3, 4, 5, 6, 0].map((k) => (
                <button key={k} type="button" className="chip todo-dow" aria-pressed={rule.days.includes(k)} aria-label={`${WEEKDAYS[k]}요일`}
                  onClick={() => set({ days: rule.days.includes(k) ? rule.days.filter((x) => x !== k) : [...rule.days, k] })}>{WEEKDAYS[k]}</button>
              ))}
              <button type="button" className="chip" aria-pressed={same([1, 2, 3, 4, 5])} onClick={() => set({ days: [1, 2, 3, 4, 5] })}>평일</button>
              <button type="button" className="chip" aria-pressed={same([0, 6])} onClick={() => set({ days: [0, 6] })}>주말</button>
            </div>
          )}
          {rule.freq === 'month' && !rule.after && (
            <div className="chips">
              {monthOpts.map((o) => (
                <button key={`${o.day}-${o.nth}-${o.dow}`} type="button" className="chip"
                  aria-pressed={o.nth ? rule.nth === o.nth && rule.dow === o.dow : !rule.nth && rule.day === o.day} onClick={() => set(o)}>
                  {o.nth ? `${NTH[o.nth]}${o.nth === 5 ? '' : ' 주'} ${WEEKDAYS[o.dow]}요일` : o.day === 31 ? '말일' : `${o.day}일`}
                </button>
              ))}
            </div>
          )}
          <div className="chips">
            <button type="button" className="chip" aria-pressed={!rule.end && rule.count == null} onClick={() => set({ end: null, count: null })}>계속</button>
            <button type="button" className="chip" aria-pressed={!!rule.end && rule.count == null} onClick={() => set({ end: rule.end || due, count: null })}>날짜까지</button>
            {!rule.after && <button type="button" className="chip" aria-pressed={rule.count != null} onClick={() => set({ end: null, count: rule.count ?? 10 })}>횟수까지</button>}
          </div>
          {rule.count != null && (
            <div className="todo-every">
              <input type="number" inputMode="numeric" min="1" max="200" aria-label="반복 횟수" value={rule.count || ''}
                onChange={(e) => set({ count: parseInt(e.target.value, 10) || 0 })} />
              <span>번까지</span>
            </div>
          )}
          {rule.end && rule.count == null && (
            <input type="date" aria-label="반복 끝나는 날" value={rule.end} onChange={(e) => set({ end: e.target.value || due })} />
          )}
          {first && <p className="hint">{ruleText(rule, due)} · {rule.after ? '다음 차례는' : '첫 번째는'} {Number(first.slice(5, 7))}월 {Number(first.slice(8))}일</p>}
        </>
      )}
    </div>
  );
}
