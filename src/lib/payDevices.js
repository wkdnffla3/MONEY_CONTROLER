// 카드 알림 자동 저장: 안드로이드 앱 연결 기기 (supabase/020_pay_devices.sql)
// 안드로이드 앱이 만든 연결 키를 "https://…/#paylink=<키>" 로 넘겨주면, 사람이 확인한 뒤 이 계정에 연결함.
// 키는 서버에 해시로만 저장되고, 웹앱은 키를 기기에 남기지 않음 (주소의 # 뒤는 서버로 전송되지 않음)
import { supabase } from './supabase';
import { isMissingFn } from './household';

export const PAY_LINK_HASH = '#paylink=';
export const MAX_PAY_DEVICES = 5;
export const PAY_DEVICE_NAME_MAX = 30;
const TOKEN_RE = /^[0-9a-f]{64}$/;

/** 주소의 #paylink=<키> → 키 (형식이 틀리면 '') */
export function payLinkFromHash(hash = typeof window === 'undefined' ? '' : window.location.hash) {
  if (typeof hash !== 'string' || !hash.startsWith(PAY_LINK_HASH)) return '';
  const t = hash.slice(PAY_LINK_HASH.length).trim().toLowerCase();
  return TOKEN_RE.test(t) ? t : '';
}

/** 오류 → 사람이 읽을 문구 */
export function payDeviceError(e) {
  if (isMissingFn(e)) return 'DB 업데이트(supabase/020_pay_devices.sql)가 필요해요. 관리자에게 실행을 부탁해 주세요.';
  const m = String(e?.message || '');
  if (/too_many_devices/.test(m)) return `연결할 수 있는 기기는 계정당 ${MAX_PAY_DEVICES}대까지예요. 안 쓰는 기기를 먼저 끊어 주세요.`;
  if (/token_taken|bad_token/.test(m)) return '연결 정보가 올바르지 않아요. 안드로이드 앱의 "카드 알림 설정"에서 다시 연결해 주세요.';
  if (/bad_name/.test(m)) return `기기 이름은 1~${PAY_DEVICE_NAME_MAX}자로 적어 주세요.`;
  if (/fetch|network|timeout/i.test(m)) return '인터넷 연결을 확인하고 다시 시도해 주세요.';
  return '처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
}

export async function linkPayDevice(token, name, personId) {
  const { data, error } = await supabase.rpc('create_pay_device', { p_token: token, p_name: String(name || '').trim(), p_person: personId || null });
  if (error) throw error;
  return data;
}

/** 내 계정에 연결된 기기 목록. 020 전이면 { missing: true } */
export async function listPayDevices() {
  const { data, error } = await supabase.rpc('list_pay_devices');
  if (error) {
    if (isMissingFn(error)) return { missing: true, list: [] };
    throw error;
  }
  return { missing: false, list: Array.isArray(data) ? data : [] };
}

export async function unlinkPayDevice(id) {
  const { error } = await supabase.rpc('delete_pay_device', { p_id: id });
  if (error) throw error;
}

/** "3분 전", "어제" 같은 마지막 사용 시각 */
export function usedAgo(iso, now = Date.now()) {
  if (!iso) return '아직 저장한 적 없음';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const min = Math.max(0, Math.round((now - t) / 60000));
  if (min < 1) return '방금 저장';
  if (min < 60) return `${min}분 전 저장`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h}시간 전 저장`;
  const d = Math.round(h / 24);
  return d < 2 ? '어제 저장' : `${d}일 전 저장`;
}
