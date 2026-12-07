// 스프링 서버 어댑터 — 0단계 시험(시제품). 아직 앱에서 쓰지 않음 (src/lib/supabase.js 는 그대로).
//
// supabase 클라이언트와 "같은 모양"으로 동작해서 화면 코드를 고치지 않고 서버만 바꿀 수 있게 함.
// 지금은 읽기 하나만: 내역 불러오기
//   supabase.from('transactions').select(칸 묶음).order('id', { ascending: true }).range(a, b)
// → GET <스프링>/api/transactions?select=..&order=id.asc&offset=a&limit=b-a+1
// 이 모양이 아닌 요청(쓰기, eq, 다른 테이블, auth, rpc, channel)은 그대로 원래 supabase 클라이언트로 보냄.
// 오류는 supabase-js 와 같은 { data: null, error: { code, message } } 모양 → useLedger 의 칸 묶음 대체(42703)·
// 보낼 목록 재시도 판단(outbox.js isRetryable)이 지금처럼 동작.

const NET_ERROR = { message: 'TypeError: Failed to fetch', code: '' };

/** 스프링으로 보낼 수 있는 요청인지: [[메서드, 인자], ...] → 쿼리 문자열 또는 null */
export function springQuery(table, calls) {
  if (table !== 'transactions') return null;
  let select = null, order = null, range = null;
  for (const [m, args] of calls) {
    if (m === 'select' && select === null && args.length <= 1) select = args[0] ?? '*';
    else if (m === 'order' && order === null && args[0] === 'id') order = args[1]?.ascending === false ? 'id.desc' : 'id.asc';
    else if (m === 'range' && range === null && Number.isInteger(args[0]) && Number.isInteger(args[1]) && args[1] >= args[0] && args[0] >= 0) range = [args[0], args[1]];
    else return null;
  }
  if (select === null) return null;
  const p = new URLSearchParams({ select: String(select).replace(/\s+/g, '') });
  p.set('order', order || 'id.asc');
  if (range) { p.set('offset', String(range[0])); p.set('limit', String(range[1] - range[0] + 1)); }
  return p.toString();
}

/**
 * @param {object} supabase  원래 클라이언트 (스프링이 아직 못 하는 일은 모두 여기로)
 * @param {{ url: string | (() => string), getToken: () => Promise<string|null>, fetch?: typeof fetch, timeoutMs?: number }} opts
 */
export function createBackend(supabase, { url, getToken, fetch: doFetch = (...a) => globalThis.fetch(...a), timeoutMs = 10000 }) {
  const baseUrl = () => String(typeof url === 'function' ? url() : url || '').replace(/\/+$/, '');

  async function callSpring(query) {
    const base = baseUrl();
    if (!base) return { data: null, error: { message: '스프링 서버 주소가 없어요', code: '' } };
    let token = null;
    try { token = await getToken(); } catch { /* 로그인 없음 */ }
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
    try {
      const res = await doFetch(`${base}/api/transactions?${query}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        signal: ctl?.signal,
      });
      const body = await res.json().catch(() => null);
      if (res.ok) return { data: Array.isArray(body) ? body : [], error: null, status: res.status };
      const err = body && typeof body === 'object' && 'code' in body
        ? { code: String(body.code ?? ''), message: String(body.message ?? ''), details: body.details ?? null, hint: body.hint ?? null }
        : { code: '', message: `HTTP ${res.status}` };
      return { data: null, error: err, status: res.status };
    } catch {
      return { data: null, error: NET_ERROR, status: 0 };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // 부른 메서드를 적어 두었다가, await 할 때 스프링으로 보낼지 원래 클라이언트로 다시 부를지 정함
  function from(table) {
    const calls = [];
    const run = () => {
      const q = springQuery(table, calls);
      if (q) return callSpring(q);
      return calls.reduce((b, [m, args]) => b[m](...args), supabase.from(table));
    };
    const builder = new Proxy({}, {
      get(_, prop) {
        if (prop === 'then') return (ok, fail) => Promise.resolve(run()).then(ok, fail);
        if (prop === 'catch') return (fail) => Promise.resolve(run()).catch(fail);
        if (prop === 'finally') return (f) => Promise.resolve(run()).finally(f);
        if (typeof prop === 'symbol') return undefined;
        return (...args) => { calls.push([prop, args]); return builder; };
      },
    });
    return builder;
  }

  return new Proxy(supabase, {
    get(target, prop) {
      if (prop === 'from') return from;
      const v = target[prop];
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}
