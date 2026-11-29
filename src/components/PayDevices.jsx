import { useEffect, useState } from 'react';
import {
  MAX_PAY_DEVICES, PAY_DEVICE_NAME_MAX, linkPayDevice, listPayDevices, payDeviceError, unlinkPayDevice, usedAgo,
} from '../lib/payDevices';

// 카드 알림 자동 저장: 안드로이드 앱 연결 기기 (020)
//  linkToken 이 있으면(안드로이드 앱이 #paylink= 로 엶) 맨 위에 "이 휴대폰 연결" 확인 양식
export default function PayDevices({ linkToken = '', members = [], meId = null, online = true, onToast, onLinked }) {
  const [state, setState] = useState({ loading: true, missing: false, list: [], error: '' });
  const [token, setToken] = useState(linkToken);
  const [name, setName] = useState('내 안드로이드폰');
  const [person, setPerson] = useState(meId && members.some((m) => m.id === meId) ? meId : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [linked, setLinked] = useState(false);

  const load = () => listPayDevices()
    .then(({ missing, list }) => setState({ loading: false, missing, list, error: '' }))
    .catch((e) => setState((s) => ({ ...s, loading: false, error: payDeviceError(e) })));
  useEffect(() => { load(); }, []);

  const link = async (e) => {
    e.preventDefault();
    if (busy) return;
    const n = name.trim();
    if (!n || n.length > PAY_DEVICE_NAME_MAX) { setError(`기기 이름은 1~${PAY_DEVICE_NAME_MAX}자로 적어 주세요.`); return; }
    if (!online) { setError('인터넷에 연결된 뒤 연결할 수 있어요.'); return; }
    setBusy(true);
    try {
      await linkPayDevice(token, n, person);
      setToken('');
      setLinked(true);
      onLinked?.();
      load();
    } catch (err) {
      setError(payDeviceError(err));
    } finally {
      setBusy(false);
    }
  };

  const unlink = async (d) => {
    if (!window.confirm(`"${d.name}" 연결을 끊을까요? 그 휴대폰은 결제 알림을 더 이상 자동으로 저장하지 않아요.`)) return;
    try {
      await unlinkPayDevice(d.id);
      onToast?.('연결을 끊었어요');
      load();
    } catch (err) {
      onToast?.(payDeviceError(err));
    }
  };

  const personName = (id) => members.find((m) => m.id === id)?.name;

  return (
    <div className="form pay-devices">
      {token ? (
        <form className="pay-link" onSubmit={link} noValidate>
          <p className="pay-link-q"><b>📲 이 휴대폰을 연결할까요?</b></p>
          <p className="hint">연결하면 이 휴대폰의 가계부 앱이 카드 결제 알림을 읽어 <b>확인 없이 바로</b> 가계부에 저장해요.
            저장할 때마다 알림으로 알려 주고, 알림의 "되돌리기"로 지울 수 있어요. 내가 연 링크가 아니라면 연결하지 마세요.</p>
          <div className="field">
            <label htmlFor="pd-name">기기 이름</label>
            <input id="pd-name" maxLength={PAY_DEVICE_NAME_MAX} value={name} onChange={(e) => { setName(e.target.value); setError(''); }} />
          </div>
          {members.length > 0 && (
            <div className="field">
              <span className="label">누가 쓴 걸로 기록할까요?</span>
              <div className="chips">
                {members.map((m) => (
                  <button key={m.id} type="button" className="chip" aria-pressed={person === m.id} onClick={() => setPerson(m.id)}>{m.name}</button>
                ))}
                <button type="button" className="chip" aria-pressed={!person} onClick={() => setPerson(null)}>공동</button>
              </div>
            </div>
          )}
          <div className="err" aria-live="polite">{error}</div>
          <div className="form-actions">
            <button type="button" className="btn ghost" onClick={() => { setToken(''); setError(''); }}>연결 안 함</button>
            <button type="submit" className="btn primary" disabled={busy || state.missing}>{busy ? '연결하는 중…' : '연결하기'}</button>
          </div>
        </form>
      ) : linked ? (
        <p className="pay-linked">✅ 연결했어요. 안드로이드 앱의 <b>카드 알림 설정</b>으로 돌아가 주세요.</p>
      ) : null}

      {state.missing ? (
        <p className="notice show">DB 업데이트(<code>supabase/020_pay_devices.sql</code>)를 실행하면 쓸 수 있어요.</p>
      ) : (
        <>
          <p className="hint">안드로이드 가계부 앱의 <b>카드 알림 설정 → 자동 저장 → 가계부와 연결하기</b>를 누르면 여기에 연결돼요. 내 계정의 연결 기기만 보여요.</p>
          {state.error && <p className="err">{state.error}</p>}
          {state.loading ? <p className="hint">불러오는 중…</p> : state.list.length === 0 ? (
            <p className="hint empty">연결된 기기가 없어요.</p>
          ) : (
            <ul className="rule-list pay-device-list">
              {state.list.map((d) => (
                <li key={d.id}>
                  <div className="ic">📱</div>
                  <div className="meta">
                    <div className="cat">{d.name}</div>
                    <div className="memo">{usedAgo(d.last_used_at)}{personName(d.person_id) ? ` · ${personName(d.person_id)}` : ''}</div>
                  </div>
                  <div className="rule-actions">
                    <button type="button" className="linkbtn danger-text" onClick={() => unlink(d)}>연결 끊기</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="hint">기기는 계정당 {MAX_PAY_DEVICES}대까지 연결할 수 있어요. 휴대폰을 잃어버렸다면 여기서 연결을 끊어 주세요.
            자동 저장할 때 결제 알림 글이 가계부 서버로 보내지고, 내역을 만든 뒤 글은 남기지 않아요.</p>
        </>
      )}
    </div>
  );
}
