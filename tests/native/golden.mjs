// 웹앱과 코틀린 앱(android-native)의 규칙 비교 자료.
// 진짜 웹앱 화면·함수를 정해진 입력으로 돌려 나온 숫자·문구를 golden.json 에 적어 두고,
// 코틀린 테스트(GoldenTest)가 같은 입력으로 같은 결과를 내는지 확인함.
//   node tests/native/golden.mjs          지금 웹 결과가 golden.json 과 같은지 확인 (웹 규칙만 바꾸면 실패)
//   node tests/native/golden.mjs --write  웹 결과로 다시 만듦 → 이어서 코틀린 테스트를 돌려 앱도 맞추기
import { build } from 'esbuild';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const target = `${root}android-native/app/src/test/resources/golden.json`;

// ---- 정해진 입력 (서버에서 받는 모양 그대로) ----
const row = (id, type, amount, category, date, x = {}) => ({
  id, type, amount, category, memo: '', date, created_at: 1, member_id: null, tags: [], card_id: null, inst_months: 1, tx_time: null, ...x,
});
const tx = [
  row('a1', 'expense', 12000, '식비', '2026-12-29', { memo: '김밥 Cafe', tx_time: '12:30:00', member_id: 'm1', tags: ['회식', 'Trip'] }),
  row('a2', 'expense', 4500, '카페·간식', '2026-12-29', { tx_time: '09:05:10', member_id: 'm2', card_id: 'c1', created_at: 5 }),
  row('a3', 'expense', 7000, '식비', '2026-12-29', { created_at: 9, member_id: 'gone' }),
  row('a4', 'expense', 3300, '없는카테고리', '2026-12-29', { created_at: 20 }),
  row('shop-x', 'expense', 58210, '생활용품', '2026-12-03', { memo: '마트 https://example.com/a', card_id: 'c1', inst_months: 3 }),
  row('rec-r1-2026-12', 'expense', 500000, '주거·통신', '2026-12-01', { memo: '월세' }),
  row('i1', 'income', 3000000, '월급', '2026-12-25', { member_id: 'm1', tx_time: '10:00:00' }),
  row('i2', 'income', 15000, '용돈', '2026-12-29', { tx_time: '23:59:59' }),
  row('p1', 'expense', 80000, '식비', '2026-11-10', { member_id: 'm1' }),
  row('p2', 'expense', 40000, '교통', '2026-11-30'),
  row('p3', 'income', 2900000, '월급', '2026-11-25'),
  row('j1', 'expense', 99999, '식비', '2027-01-02'),
  row('f1', 'expense', 1000, '식비', '2024-02-29'),
  row('f2', 'expense', 1000, '교통', '2024-02-10'),
  row('f3', 'expense', 1000, '교육', '2024-02-10'),
  row('f4', 'expense', 50, '식비', '2024-01-31'),
];
const rule = (id, amount, day, x = {}) => ({ id, type: 'expense', amount, category: '주거·통신', memo: '', memberId: null, day, start: '2026-01', end: null, last: '2026-11', active: true, ...x });
const base = {
  budget: 700000,
  members: [{ id: 'm1', name: '하늘', color: 0 }, { id: 'm2', name: 'Bora', color: 3 }],
  cards: [{ id: 'c1', name: '신한 Deep', payDay: 14, closeDay: 1, color: 0 }],
  recurring: [rule('r1', 500000, 1, { last: '2026-12' }), rule('r2', 33000, 31), rule('r3', 9900, 30, { category: '문화·여가', srcTx: 'a2' }), rule('r4', 7777, 30, { active: false }), rule('r5', 1000000, 30, { type: 'income' })],
  categories: null,
  cat_budgets: { 식비: 20000, '주거·통신': 520000, '생활용품': 60000, '문화·여가': 30000 },
};
const custom = { expense: [{ name: '식비', icon: '🍜' }, { name: '기타', icon: '🧩' }], income: [{ name: '월급', icon: '💰' }] };
const SETTINGS = {
  base,
  tight: { ...base, budget: 600000, cat_budgets: { 식비: 19000 } },
  over: { ...base, budget: 500000 },
  none: { budget: 0, members: [], cards: [], recurring: [], categories: custom, cat_budgets: {} },
  // 형식이 틀린 칸: 그 칸만 빈 값으로
  broken: { budget: 700000, members: [{ id: 'm1', name: '열두자를넘는아주아주긴이름입니다', color: 0 }], cards: [{ id: 'c1', name: 'x', payDay: 40, closeDay: 1, color: 0 }], recurring: [rule('r2', 33000, 31), rule('r2', 1, 31)], categories: { expense: [], income: [] }, cat_budgets: { 식비: -1 } },
};
const CASES = [];
for (const s of Object.keys(SETTINGS)) for (const today of ['2026-12-29', '2026-12-31', '2026-12-01']) for (const ym of ['2026-12', '2026-11', '2027-01']) CASES.push({ settings: s, today, ym, who: 'all' });
for (const who of ['m1', 'm2', 'shared']) CASES.push({ settings: 'base', today: '2026-12-29', ym: '2026-12', who });
for (const ym of ['2024-02', '2025-05']) CASES.push({ settings: 'none', today: '2024-02-29', ym, who: 'all' });
const QUERIES = ['', '식비', 'cafe', 'TRIP', '#회식', '#', '하늘', '공동', 'deep', ' 없음 '];

// ---- 웹앱 코드를 그대로 묶어서 실행 ----
const entry = `
  import { createElement as h } from 'react';
  import { renderToStaticMarkup } from 'react-dom/server';
  import Summary from './src/components/Summary.jsx';
  import BudgetCard from './src/components/BudgetCard.jsx';
  import CategoryDonut from './src/components/CategoryDonut.jsx';
  import { CategoryBudgetCard } from './src/components/CategoryBudget.jsx';
  import TxList from './src/components/TxList.jsx';
  import { fromRow } from './src/hooks/useLedger.js';
  import { SETTINGS, sanitizeSetting } from './src/lib/outbox.js';
  import { CategoriesContext, resolveCategories } from './src/lib/categories.js';
  import { FormDataContext } from './src/lib/formData.js';
  import { filterByOwner } from './src/lib/members.js';
  import { compareMonths } from './src/lib/analysis.js';
  import { sumByType } from './src/lib/format.js';
  import { repeatMarker, upcomingThisMonth } from './src/lib/recurring.js';
  export { h, renderToStaticMarkup, Summary, BudgetCard, CategoryDonut, CategoryBudgetCard, TxList, fromRow, SETTINGS, sanitizeSetting,
    CategoriesContext, resolveCategories, FormDataContext, filterByOwner, compareMonths, sumByType, repeatMarker, upcomingThisMonth };
`;
const built = await build({
  stdin: { contents: entry, resolveDir: root, loader: 'js' }, bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
  define: { 'import.meta.env': '{}' }, logLevel: 'error',
});
const mod = { exports: {} };
new Function('module', 'exports', 'require', built.outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url));
const W = mod.exports;

const RealDate = Date;
/** 오늘을 정해 놓고 실행 */
function at(today, fn) {
  const [y, m, d] = today.split('-').map(Number);
  globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(y, m - 1, d, 12); } };
  try { return fn(); } finally { globalThis.Date = RealDate; }
}
const unesc = (s) => s.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const text = (s) => unesc(s.replace(/<[^>]*>/g, '')).trim();
const pick = (html, re) => [...html.matchAll(re)].map((m) => text(m[1]));

function run({ settings, today, ym, who }) {
  return at(today, () => {
    const raw = SETTINGS[settings];
    const s = Object.fromEntries(Object.entries(W.SETTINGS).map(([k, d]) => [k, W.sanitizeSetting(k, raw[d.column] ?? d.empty)]));
    const [y, m] = ym.split('-').map(Number);
    const at0 = { y, m };
    const all = tx.map((r) => ({ id: r.id, ...W.fromRow(r) }));
    const month = all.filter((t) => t.date.startsWith(ym));
    const view = W.filterByOwner(month, s.members, who);
    const totals = W.sumByType(view);
    const cats = W.resolveCategories(s.categories);
    const now = new Date();
    const isNow = y === now.getFullYear() && m === now.getMonth() + 1;
    const soon = isNow ? W.upcomingThisMonth(s.recurring, now) : [];
    const html = (el) => W.renderToStaticMarkup(W.h(W.CategoriesContext.Provider, { value: cats }, W.h(W.FormDataContext.Provider, { value: { cards: s.cards, tags: [] } }, el)));

    const sum = html(W.h(W.Summary, { inc: totals.inc, exp: totals.exp, cmp: W.compareMonths(W.filterByOwner(all, s.members, who), at0) }));
    const [balance, inc, exp] = pick(sum, /<div class="v num[^"]*">(.*?)<\/div>/g);
    const [rate, compare = null] = pick(sum, /<div class="delta"[^>]*>(.*?)<\/div>/g);

    const bud = html(W.h(W.BudgetCard, { budget: s.budget, exp: W.sumByType(month).exp, ym: at0, planned: soon.reduce((a, x) => a + x.rule.amount, 0) }));
    const budget = s.budget ? { top: pick(bud, /<div class="budget-top">(.*?)<\/div>/g)[0], foot: pick(bud, /<div class="budget-foot">(.*?)<\/div>/g)[0], over: bud.includes('class="bar over"') } : null;

    const cb = html(W.h(W.CategoryBudgetCard, { catBudgets: s.catBudgets, monthTx: month, planned: soon.reduce((a, x) => ({ ...a, [x.rule.category]: (a[x.rule.category] || 0) + x.rule.amount }), {}) }));
    const catBudgets = [...cb.matchAll(/<li class="(\w*)">(.*?)<\/li>/g)].map(([, level, x]) => `${level}|${pick(x, /<span class="nm">(.*?)<\/span>/g)[0]}|${text(x.replace(/<div class="bar[\s\S]*?<\/div>/, '|').replace(/<span class="nm">.*?<\/span>/, ''))}`);

    const dn = html(W.h(W.CategoryDonut, { expenses: view.filter((t) => t.type !== 'income'), total: totals.exp }));
    const shares = [...dn.matchAll(/<li>(.*?)<\/li>/g)].map(([, x]) => text(x));

    const lists = {};
    for (const filter of ['all', 'expense', 'income']) {
      for (const query of filter === 'all' ? QUERIES : ['']) {
        const l = html(W.h(W.TxList, { items: view, filter, onFilter() {}, query, onQuery() {}, onOpen() {}, members: s.members, isRepeat: W.repeatMarker(s.recurring) }));
        const groups = l.split('<div class="day-group">').slice(1).map((g) => ({
          head: pick(g, /<div class="day-head">(.*?)<\/div>/g)[0].replace(/\s+/g, ' '),
          rows: g.split('<div class="tx" ').slice(1).map((r) => [
            pick(r, /<div class="ic"[^>]*>(.*?)<\/div>/g)[0], pick(r, /<div class="cat">(.*?)<\/div>/g)[0], pick(r, /<div class="amt num[^"]*">(.*?)<\/div>/g)[0],
          ].join('|')),
        }));
        lists[`${filter}:${query}`] = groups;
      }
    }
    return { summary: { balance, rate, inc, exp, compare }, budget, catBudgets, shares, lists };
  });
}

const golden = { note: 'tests/native/golden.mjs 가 웹앱 코드로 만든 파일. 직접 고치지 마세요', tx, settings: SETTINGS, cases: CASES.map((c) => ({ ...c, expect: run(c) })) };
const next = JSON.stringify(golden, null, 1) + '\n';
if (process.argv.includes('--write')) {
  mkdirSync(target.replace(/\/[^/]*$/, ''), { recursive: true });
  writeFileSync(target, next);
  console.log(`만들었어요: ${CASES.length}가지 경우`);
} else {
  const now = existsSync(target) ? readFileSync(target, 'utf8').replace(/\r\n/g, '\n') : '';
  if (now !== next) {
    console.error('웹앱 규칙이 코틀린 앱의 비교 자료와 달라졌어요.\nnode tests/native/golden.mjs --write 로 다시 만들고, android-native 의 단위 테스트를 돌려 코틀린 쪽도 맞춰 주세요.');
    process.exit(1);
  }
  console.log(`웹앱 규칙과 비교 자료가 같아요 (${CASES.length}가지 경우)`);
}
