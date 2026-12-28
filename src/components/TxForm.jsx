import { useEffect, useId, useRef, useState } from 'react';
import { useCategories } from '../lib/categories';
import AddCategoryChip from './AddCategoryChip';
import TagInput from './TagInput';
import { useFormData } from '../lib/formData';
import { colorVar } from '../lib/members';
import { INSTALLMENT_OPTIONS } from '../lib/cards';
import { SHARED_LABEL, memberColor } from '../lib/members';
import { formatAmountInput, parseAmount } from '../lib/format';
import { MAX_MEMO, isTimeStr } from '../lib/outbox';
import MemoLinks from './MemoLinks';
import { backfillCount } from '../lib/recurring';
import { MAX_PAY_TEXT, clockTime, matchCard, parsePayText } from '../lib/payText';

const QUICK = [1000, 5000, 10000, 50000];
const quickLabel = (v) => (v >= 10000 ? `+${v / 10000}만` : `+${v / 1000}천`);
const MAX_AMOUNT = 9_999_999_999;
// 시각 입력칸 값 → 'HH:MM:SS' (브라우저에 따라 초가 0이면 'HH:MM'으로 줌), 비면 ''
const normTime = (v) => (/^\d{2}:\d{2}$/.test(v) ? `${v}:00` : v || '');

/**
 * 내역 입력/수정 폼.
 * initial 이 있으면 수정 모드(삭제 버튼 표시), 없으면 새 내역.
 * prefill 은 새 내역의 처음 값 (즐겨찾기에서 열 때). 날짜는 defaultDate.
 * onSubmit(data, { repeat }) 는 Promise 를 돌려줘야 함 — 성공하면 새 내역 모드에서 입력값을 비움.
 * repeat: 새 내역에서 "🔁 매달 반복"을 켰는지 (canRepeat=false 면 버튼 꺼짐: 반복 내역이 가득 참)
 */
export default function TxForm({ initial, prefill, defaultDate, onSubmit, onDelete, autoFocus, members = [], defaultMemberId = null, canRepeat = true, repeatRule = null }) {
  const seed = initial || prefill || null;
  const uid = useId();
  const amountRef = useRef(null);
  const [type, setType] = useState(seed?.type || 'expense');
  const [amount, setAmount] = useState(seed?.amount ? formatAmountInput(seed.amount) : '');
  const CATS = useCategories();
  const [category, setCategory] = useState(seed?.category || CATS[seed?.type || 'expense'][0].name);
  // 날짜·할부: 결제 문자 공유로 열 때는 문자 속 날짜·할부로
  const [date, setDate] = useState(initial?.date || prefill?.date || defaultDate);
  // 시각: 수정은 그 내역의 시각(없으면 빈칸), 새 내역은 지금 시각이 흘러가다가 사람이 고치면 멈춤 (저장할 때의 시각으로 기록)
  const [time, setTime] = useState(() => (initial ? initial.time || '' : prefill?.time || clockTime()));
  const timeTouched = useRef(!!initial || !!prefill?.time);
  useEffect(() => {
    if (initial) return undefined;
    const t = setInterval(() => { if (!timeTouched.current) setTime(clockTime()); }, 1000);
    return () => clearInterval(t);
  }, [initial]);
  const [memo, setMemo] = useState(seed?.memo || '');
  const { cards, tags: tagSuggestions, categoryFor = {} } = useFormData();
  const [tags, setTags] = useState(seed?.tags || []);
  // 결제수단: null = 현금·체크카드 등, 카드 id = 신용카드 (삭제된 카드면 현금으로 보임)
  const [cardId, setCardId] = useState(seed?.cardId && cards.some((c) => c.id === seed.cardId) ? seed.cardId : null);
  const [inst, setInst] = useState(initial?.inst || (seed?.cardId ? prefill?.inst : 0) || 1);
  // 결제 문자 붙여넣기 (새 내역만): 클립보드를 못 읽으면 직접 붙여 넣는 칸을 엶
  const [payOpen, setPayOpen] = useState(false);
  const [payText, setPayText] = useState('');
  const [payMsg, setPayMsg] = useState('');
  // 누가: 등록된 사람 id 또는 null(공동). 삭제된 사람이 지정돼 있던 내역은 공동으로 보임
  const validId = (id) => (id && members.some((m) => m.id === id) ? id : null);
  // 즐겨찾기로 열면 그 즐겨찾기의 사람(공동이면 공동), 아니면 이 기기의 '나'
  const [memberId, setMemberId] = useState(() => (initial ? validId(initial.memberId) : prefill ? validId(prefill.memberId) : validId(defaultMemberId)));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // 새 내역: 매달 반복으로도 등록 / 수정: 반복 켜기·끄기 (repeatRule = 이 내역과 연결된 규칙)
  const [repeat, setRepeat] = useState(!!(initial && repeatRule));
  // 새 내역 입력칸이 계속 떠 있는 동안(PC 오른쪽) 자정이 지나 기본 날짜가 바뀌면, 사용자가 날짜를 직접 바꾸지 않았을 때만 따라감
  const lastDefault = useRef(defaultDate);
  useEffect(() => {
    if (initial || defaultDate === lastDefault.current) return;
    const prev = lastDefault.current;
    lastDefault.current = defaultDate;
    setDate((d) => (d === prev ? defaultDate : d));
  }, [defaultDate, initial]);
  const submitting = useRef(false); // 저장 버튼 연타로 같은 내역이 두 번 만들어지는 것 방지

  // 수정 중인 내역의 카테고리가 삭제된 경우에도 그대로 보이게(말없이 바뀌지 않게) 목록 끝에 붙여 둠
  const cats = initial && initial.type === type && !CATS[type].some((c) => c.name === initial.category)
    ? [...CATS[type], { name: initial.category, icon: '📦' }]
    : CATS[type];
  const activeCategory = cats.some((c) => c.name === category) ? category : cats[0].name;

  const changeType = (t) => {
    setType(t);
    if (!CATS[t].some((c) => c.name === category)) setCategory(CATS[t][0].name);
  };

  // 결제 문자 → 금액·날짜·가맹점(메모가 비어 있을 때)·카드·할부·카테고리(같은 가맹점에 예전에 쓴 것). 저장은 사람이 직접
  const applyPay = (text) => {
    const r = parsePayText(text);
    if (r.cancel) { setPayMsg('승인 취소 문자예요. 원래 내역을 찾아 지우거나 고쳐 주세요.'); return false; }
    if (!r.ok) { setPayMsg('결제 금액을 찾지 못했어요. 카드 결제 문자를 통째로 붙여 넣어 주세요.'); return false; }
    setType('expense');
    setAmount(formatAmountInput(Math.min(r.amount, MAX_AMOUNT)));
    if (r.date) setDate(r.date);
    if (r.time) { setTime(r.time); timeTouched.current = true; }
    if (r.merchant && !memo.trim()) setMemo(r.merchant.slice(0, MAX_MEMO));
    const cid = matchCard(cards, r.cardHint);
    if (cid) { setCardId(cid); setInst(r.inst); }
    const cat = categoryFor[r.merchant.trim().toLowerCase()];
    if (cat && CATS.expense.some((c) => c.name === cat)) setCategory(cat);
    else if (!CATS.expense.some((c) => c.name === category)) setCategory(CATS.expense[0].name);
    setPayOpen(false); setPayText('');
    setPayMsg(`결제 문자에서 ${[r.date && '날짜', r.time && '시각', r.merchant && '가맹점', cid && '카드'].filter(Boolean).concat('금액').join('·')}을 읽었어요. 확인하고 저장해 주세요.`);
    return true;
  };
  const pasteFromClipboard = async () => {
    setPayMsg('');
    try {
      const text = await navigator.clipboard?.readText?.();
      if (text && text.trim()) { if (!applyPay(text)) { setPayText(text.slice(0, MAX_PAY_TEXT)); setPayOpen(true); } return; }
    } catch { /* 권한 거절·지원 안 함 → 직접 붙여 넣는 칸 */ }
    setPayOpen(true);
  };

  const addQuick = (v) => {
    setAmount(v ? formatAmountInput(parseAmount(amount) + v) : '');
    amountRef.current?.focus();
  };

  const submit = async (e) => {
    e.preventDefault();
    if (submitting.current) return;
    const n = parseAmount(amount);
    if (!n) { setError('금액을 입력해 주세요.'); amountRef.current?.focus(); return; }
    if (n > MAX_AMOUNT) { setError('금액이 너무 커요.'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { setError('날짜를 선택해 주세요.'); return; }
    const t = !initial && !timeTouched.current ? clockTime() : normTime(time);
    if (t && !isTimeStr(t)) { setError('시각을 다시 확인해 주세요.'); return; }
    setError('');
    submitting.current = true;
    setBusy(true);
    try {
      // 지운 카드가 골라져 있던 내역(수정): 현금으로, 할부도 일시불로
      const card = type === 'expense' && cardId && cards.some((c) => c.id === cardId) ? cardId : null;
      const instBlocked = card && inst > 1;
      // 수정: 이미 반복 중이면 그대로 둘 수 있음(가득 차도). 새로 켜는 건 자리가 있을 때만
      const repeatOn = initial && repeatRule ? repeat : repeat && canRepeat && !instBlocked;
      await onSubmit({
        type,
        amount: n,
        category: activeCategory,
        memo: memo.trim(),
        date,
        time: t || null,
        memberId: validId(memberId),
        tags,
        // 수입에는 카드·할부 없음
        cardId: card,
        inst: card ? inst : 1,
        createdAt: initial?.createdAt || Date.now(),
      }, { repeat: repeatOn });
      if (!initial) { timeTouched.current = false; setTime(clockTime()); setAmount(''); setMemo(''); setMemberId(validId(defaultMemberId)); setTags([]); setInst(1); setRepeat(false); setPayMsg(''); }
    } catch {
      // 오류 알림은 상위(App)에서 토스트로 표시
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  return (
    <form className="form" onSubmit={submit} noValidate>
      <div className="typeswitch" role="group" aria-label="유형">
        {[['expense', '지출'], ['income', '수입']].map(([t, label]) => (
          <button key={t} type="button" data-t={t} aria-pressed={type === t} onClick={() => changeType(t)}>{label}</button>
        ))}
      </div>

      {!initial && (
        <div className="pay-paste">
          {!payOpen ? (
            <button type="button" className="btn ghost sm" onClick={pasteFromClipboard}>📋 결제 문자 붙여넣기</button>
          ) : (
            <div className="pay-box">
              <textarea aria-label="결제 문자" rows={4} maxLength={MAX_PAY_TEXT} autoFocus value={payText}
                placeholder="카드 결제 문자나 알림 내용을 길게 눌러 복사한 뒤 여기에 붙여 넣으세요"
                onChange={(e) => setPayText(e.target.value)} />
              <div className="pay-actions">
                <button type="button" className="btn ghost sm" onClick={() => { setPayOpen(false); setPayText(''); setPayMsg(''); }}>닫기</button>
                <button type="button" className="btn primary sm" disabled={!payText.trim()} onClick={() => applyPay(payText)}>읽기</button>
              </div>
            </div>
          )}
          {payMsg && <p className="hint pay-msg" aria-live="polite">{payMsg}</p>}
        </div>
      )}

      <div className="field">
        <label htmlFor={`${uid}-amt`}>금액</label>
        <div className="amount-input">
          <input
            id={`${uid}-amt`}
            ref={amountRef}
            inputMode="numeric"
            autoComplete="off"
            placeholder="0"
            autoFocus={autoFocus}
            value={amount}
            onChange={(e) => setAmount(formatAmountInput(parseAmount(e.target.value)))}
          />
          <span>원</span>
        </div>
        <div className="quick">
          {QUICK.map((v) => <button key={v} type="button" onClick={() => addQuick(v)}>{quickLabel(v)}</button>)}
          <button type="button" onClick={() => addQuick(0)}>지우기</button>
        </div>
      </div>

      <div className="field">
        <label>카테고리</label>
        <div className="chips">
          {cats.map(({ name: c, icon }) => (
            <button key={c} type="button" className="chip" aria-pressed={c === activeCategory} onClick={() => setCategory(c)}>
              {icon} {c}
            </button>
          ))}
          <AddCategoryChip type={type} onAdded={setCategory} />
        </div>
      </div>

      {members.length > 0 && (
        <div className="field">
          <label>누가</label>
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

      {type === 'expense' && cards.length > 0 && (
        <div className="field">
          <label>결제수단</label>
          <div className="chips">
            <button type="button" className="chip" aria-pressed={cardId === null} onClick={() => { setCardId(null); setInst(1); }}>💵 현금·기타</button>
            {cards.map((c) => (
              <button key={c.id} type="button" className="chip" aria-pressed={cardId === c.id} onClick={() => setCardId(c.id)}>
                <span className="dot" style={{ background: colorVar(c.color) }} />{c.name}
              </button>
            ))}
          </div>
          {cardId && (
            <div className="inst-row">
              <label htmlFor={`${uid}-inst`}>할부</label>
              <select id={`${uid}-inst`} className="select sm" value={inst} onChange={(e) => setInst(Number(e.target.value))}>
                {INSTALLMENT_OPTIONS.map((n) => <option key={n} value={n}>{n === 1 ? '일시불' : `${n}개월`}</option>)}
              </select>
              {inst > 1 && parseAmount(amount) > 0 && (
                <span className="hint">월 약 {Math.floor(parseAmount(amount) / inst).toLocaleString('ko-KR')}원 · 가계부엔 산 날 전액으로 기록</span>
              )}
            </div>
          )}
        </div>
      )}

      <div className="row2">
        <div className="field">
          <label htmlFor={`${uid}-date`}>날짜·시각</label>
          <div className="date-time">
            <input id={`${uid}-date`} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            <input id={`${uid}-time`} type="time" step="1" aria-label="시각" value={time}
              onChange={(e) => { timeTouched.current = true; setTime(normTime(e.target.value)); }} />
          </div>
        </div>
        <div className="field">
          <label htmlFor={`${uid}-memo`}>메모</label>
          <input id={`${uid}-memo`} maxLength={MAX_MEMO} placeholder="예: 점심, 편의점, 링크" value={memo} onChange={(e) => setMemo(e.target.value)} />
          <MemoLinks text={memo} />
        </div>
      </div>

      {initial && repeatRule ? (
        <div className="repeat-row">
          <button type="button" className="chip repeat-toggle" aria-pressed={repeat} onClick={() => setRepeat((v) => !v)}>🔁 매달 반복</button>
          <span className="hint">
            {repeat
              ? <>매달 {repeatRule.day}일 반복 중{repeatRule.active ? '' : ' (일시정지)'} · 금액·날짜 등 규칙은 ☰ → 반복 내역에서 바꿔요</>
              : '저장하면 반복을 해제해요. 다음 달부터 자동으로 기록되지 않고, 이미 기록된 내역은 그대로 남아요'}
          </span>
        </div>
      ) : (() => {
        const instBlock = type === 'expense' && cardId && inst > 1;
        const day = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Number(date.slice(8, 10)) : null;
        const fill = repeat && day ? backfillCount(date) : 0;
        return (
          <div className="repeat-row">
            <button type="button" className="chip repeat-toggle" aria-pressed={repeat && !instBlock && canRepeat}
              disabled={instBlock || !canRepeat} onClick={() => setRepeat((v) => !v)}>🔁 매달 반복</button>
            <span className="hint">
              {!canRepeat ? '반복 내역이 가득 찼어요 (최대 100개)'
                : instBlock ? '할부는 반복으로 등록할 수 없어요'
                : repeat && day ? <>매달 {day}일에 자동으로 기록돼요{fill > 0 ? ` · 지난달까지 빠진 ${fill}개월도 바로 채워요` : ''}. ☰ → 반복 내역에서 고치거나 끌 수 있어요</>
                : '월세·통신비·구독료·월급처럼 매달 같은 날 생기면 켜 두세요'}
            </span>
          </div>
        );
      })()}

      <div className="field">
        <label htmlFor={`${uid}-tags`}>태그</label>
        <TagInput id={`${uid}-tags`} value={tags} onChange={setTags} suggestions={tagSuggestions} />
      </div>

      <div className="err" aria-live="polite">{error}</div>
      <div className="form-actions">
        {initial && onDelete && <button type="button" className="btn danger" onClick={onDelete}>삭제</button>}
        <button type="submit" className="btn primary" disabled={busy}>{initial ? '수정 완료' : '저장'}</button>
      </div>
    </form>
  );
}
