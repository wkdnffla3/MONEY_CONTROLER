import { useMemo } from 'react';
import { won } from '../lib/format';
import { goalHint, sortGoals } from '../lib/goals';

const SHOW = 3;

/** 가계부 화면의 저축 목표 카드 (진행 중인 것 먼저 최대 3개) */
export default function SavingsGoalsCard({ goals, txs, today, onManage }) {
  const rows = useMemo(() => sortGoals(goals, txs, today), [goals, txs, today]);
  return (
    <div className="card goals-card">
      <h2>저축 목표 <button type="button" className="linkbtn" onClick={onManage}>{goals.length ? '관리' : '만들기'}</button></h2>
      {!rows.length ? (
        <div className="empty-mini">
          여행·비상금처럼 모으고 싶은 돈을 정해 두면<br />얼마나 모았는지, 매달 얼마씩 모으면 되는지 알려드려요.<br />
          <button type="button" className="btn ghost" style={{ marginTop: 10 }} onClick={onManage}>저축 목표 만들기</button>
        </div>
      ) : (
        <ul className="goal-rows">
          {rows.slice(0, SHOW).map(({ goal, p }) => (
            <li key={goal.id} className={p.reached ? 'done' : ''}>
              <div className="budget-top">
                <span className="goal-name">{goal.name}</span>
                <span className="num">{p.pct}%</span>
              </div>
              <div className={`bar ${p.overdue ? 'warn' : ''}`}><span style={{ width: `${p.pct}%` }} /></div>
              <div className="budget-foot">
                <b className="num">{won(p.saved)}</b> / <span className="num">{won(goal.target)}</span> · {goalHint(p, goal)}
              </div>
            </li>
          ))}
          {rows.length > SHOW && <li className="budget-foot"><button type="button" className="linkbtn" onClick={onManage}>목표 {rows.length - SHOW}개 더 보기</button></li>}
        </ul>
      )}
    </div>
  );
}
