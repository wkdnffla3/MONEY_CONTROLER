// 브라우저 테스트용 클라이언트: 가짜 Supabase(로그인·설정·쓰기·실시간) + 스프링 어댑터(내역 읽기)
// 2단계의 실제 모양과 같음: 스프링이 할 줄 아는 읽기만 스프링으로, 나머지는 Supabase 로
import { createClient as createFake } from '../e2e/fake-supabase.js';
import { createBackend } from '../../src/lib/backend.js';

// 가짜 Supabase 의 사용자 → 스프링 테스트 DB(supabase-shim.sql)의 계정 UUID
const UUIDS = { u1: '00000000-0000-0000-0000-00000000000a', u2: '00000000-0000-0000-0000-00000000000b', u3: '00000000-0000-0000-0000-00000000000c' };

export function createClient(...args) {
  const fake = createFake(...args);
  return createBackend(fake, {
    url: () => window.__springUrl,
    // 시험용 서버 모드(ledger.poc.trust-bearer-uid)만 받는 토큰. 2단계에서 진짜 Supabase JWT 로 바뀜
    getToken: async () => {
      const { data } = await fake.auth.getSession();
      const id = UUIDS[data.session?.user?.id];
      return id ? `poc:${id}` : null;
    },
  });
}
