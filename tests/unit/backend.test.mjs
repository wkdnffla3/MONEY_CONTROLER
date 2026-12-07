// 스프링 어댑터 시제품(src/lib/backend.js): 허락된 모양의 내역 읽기만 스프링으로, 나머지는 원래 클라이언트로
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBackend, springQuery } from '../../src/lib/backend.js';
import { fetchAll } from '../../src/lib/fetchAll.js';

const fakeSupabase = () => {
  const log = [];
  const builder = (table) => {
    const b = new Proxy({}, { get: (_, p) => p === 'then' ? (ok) => ok({ data: [{ via: 'supabase', table }], error: null }) : (...a) => { log.push([table, p, a]); return b; } });
    return b;
  };
  return { log, from: builder, auth: { getSession: async () => ({ data: { session: null } }) }, rpc: (fn) => ({ fn }) };
};

test('springQuery: fetchAll 모양만 허락', () => {
  assert.equal(springQuery('transactions', [['select', ['id,amount']], ['order', ['id', { ascending: true }]], ['range', [1000, 1999]]]),
    'select=id%2Camount&order=id.asc&offset=1000&limit=1000');
  assert.equal(springQuery('transactions', [['select', ['id']], ['eq', ['id', 'x']]]), null);
  assert.equal(springQuery('transactions', [['upsert', [{}]]]), null);
  assert.equal(springQuery('settings', [['select', ['*']]]), null);
  assert.equal(springQuery('transactions', [['order', ['amount']], ['select', ['id']]]), null);
});

test('fetchAll 이 1,000줄씩 스프링에서 받음 (2,345줄 → 3번)', async () => {
  const urls = [];
  const all = Array.from({ length: 2345 }, (_, i) => ({ id: 't' + String(i).padStart(5, '0') }));
  const fetch = async (u, init) => {
    urls.push(u);
    assert.equal(init.headers.Authorization, 'Bearer tok');
    const p = new URL(u).searchParams;
    const off = Number(p.get('offset')), lim = Math.min(Number(p.get('limit')), 1000);
    return { ok: true, status: 200, json: async () => all.slice(off, off + lim) };
  };
  const sb = fakeSupabase();
  const be = createBackend(sb, { url: 'http://spring.test/', getToken: async () => 'tok', fetch });
  const r = await fetchAll(() => be.from('transactions').select('id,type'));
  assert.equal(r.error, null);
  assert.equal(r.data.length, 2345);
  assert.equal(urls.length, 3);
  assert.match(urls[0], /^http:\/\/spring\.test\/api\/transactions\?select=id%2Ctype&order=id\.asc&offset=0&limit=1000$/);
  assert.deepEqual(sb.log, []);
});

test('다른 요청은 원래 클라이언트로 (쓰기·eq·다른 테이블·rpc·auth)', async () => {
  const sb = fakeSupabase();
  const be = createBackend(sb, { url: 'http://spring.test', getToken: async () => null, fetch: async () => assert.fail('스프링으로 가면 안 됨') });
  assert.equal((await be.from('transactions').select('version').eq('id', '__probe__')).data[0].via, 'supabase');
  assert.equal((await be.from('transactions').upsert({ id: 'a' })).data[0].via, 'supabase');
  assert.equal((await be.from('settings').select('*').maybeSingle()).data[0].table, 'settings');
  assert.deepEqual(be.rpc('my_ledger'), { fn: 'my_ledger' });
  assert.equal(typeof be.auth.getSession, 'function');
  assert.deepEqual(sb.log.map((x) => x[1]), ['select', 'eq', 'upsert', 'select', 'maybeSingle']);
});

test('오류는 supabase-js 모양: 없는 칸 42703 → 칸 묶음 대체 가능, 연결 실패 → 다시 보낼 오류', async () => {
  const sb = fakeSupabase();
  const missing = createBackend(sb, { url: 'http://s', getToken: async () => 't',
    fetch: async () => ({ ok: false, status: 400, json: async () => ({ code: '42703', message: 'column transactions.x does not exist', details: null, hint: null }) }) });
  const r = await missing.from('transactions').select('id,x').order('id', { ascending: true }).range(0, 999);
  assert.deepEqual([r.data, r.error.code], [null, '42703']);
  const down = createBackend(sb, { url: 'http://s', getToken: async () => 't', fetch: async () => { throw new TypeError('Failed to fetch'); } });
  const d = await down.from('transactions').select('id');
  assert.deepEqual(d.error, { message: 'TypeError: Failed to fetch', code: '' });
});
