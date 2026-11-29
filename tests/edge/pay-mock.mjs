// pay-save 테스트용 가짜 Supabase (service_role): 표 몇 개 + pay_device_auth RPC
export const db = { settings: [], transactions: [], pay_devices: [], ledger_members: [], calls: [] };
export const LIMIT = { n: 200 };

export function createClient() {
  return {
    rpc(fn, args) {
      db.calls.push([fn, args]);
      if (fn !== 'pay_device_auth') return Promise.resolve({ data: null, error: { message: 'no fn' } });
      const d = db.pay_devices.find((x) => x.token === args.p_token);
      if (!d) return Promise.resolve({ data: [], error: null });
      if (args.p_count) {
        if ((d.count || 0) >= LIMIT.n) return Promise.resolve({ data: null, error: { code: '54000', message: 'rate_limited' } });
        d.count = (d.count || 0) + 1;
      }
      const m = db.ledger_members.find((x) => x.user_id === d.account_id);
      return Promise.resolve({ data: [{ device_id: d.id, account_id: d.account_id, ledger_id: m ? m.ledger_id : d.account_id, person_id: d.person_id ?? null, name: d.name }], error: null });
    },
    from(t) {
      const st = { f: [], del: false, ins: null, order: null, limit: null, sel: false };
      const rows = () => db[t].filter((r) => st.f.every((f) => f(r)));
      const b = {
        select() { st.sel = true; return b; },
        delete() { st.del = true; return b; },
        insert(row) { st.ins = row; return b; },
        eq(k, v) { st.f.push((r) => r[k] === v); return b; },
        order(k, o = {}) { st.order = [k, o.ascending === false ? -1 : 1]; return b; },
        limit(n) { st.limit = n; return b; },
        maybeSingle() { return Promise.resolve({ data: rows()[0] || null, error: null }); },
        then(res, rej) {
          let out;
          if (st.ins) {
            if (db[t].some((r) => r.id === st.ins.id)) out = { data: null, error: { code: '23505', message: 'duplicate key' } };
            else { db[t].push({ ...st.ins }); out = { data: null, error: null }; }
          } else if (st.del) {
            const gone = rows();
            db[t] = db[t].filter((r) => !gone.includes(r));
            out = { data: st.sel ? gone.map((r) => ({ id: r.id })) : null, error: null };
          } else {
            let r = rows();
            if (st.order) r = [...r].sort((a, c) => (a[st.order[0]] > c[st.order[0]] ? 1 : -1) * st.order[1]);
            if (st.limit != null) r = r.slice(0, st.limit);
            out = { data: r, error: null };
          }
          return Promise.resolve(out).then(res, rej);
        },
      };
      return b;
    },
  };
}
