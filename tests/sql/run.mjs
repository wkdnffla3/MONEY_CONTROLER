// SQL·RLS 테스트 러너: 테스트마다 빈 DB를 새로 만들어
//   Supabase 흉내(supabase-shim.sql) → schema.sql(또는 옛 스키마 + 마이그레이션) → 테스트 파일
// 순서로 psql 에 넣고, 결과 표의 PASS/FAIL 을 셉니다.
//
// 실행: npm run test:sql
// 접속 정보는 psql 표준 환경 변수를 그대로 씁니다 (기본값: localhost:5432, postgres/postgres)
//   PGHOST PGPORT PGUSER PGPASSWORD
// 실제 Supabase 프로젝트에는 절대 연결하지 마세요. 테스트가 DB를 만들고 지웁니다.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const env = { PGHOST: 'localhost', PGPORT: '5432', PGUSER: 'postgres', PGPASSWORD: 'postgres', PGOPTIONS: '-c client_min_messages=warning', ...process.env };
if (/supabase\.(co|com)/.test(env.PGHOST)) { console.error('PGHOST 가 Supabase 입니다. 로컬 Postgres 에서만 실행하세요.'); process.exit(2); }

const shim = path.join(here, 'supabase-shim.sql');
const schema = path.join(root, 'supabase/schema.sql');
const mig = (n) => path.join(root, 'supabase', n);
// pg_cron·pg_net 은 Supabase 에만 있는 확장 → "create extension" 줄을 뺀 사본을 적용 (흉내는 shim 에 있음)
const noExt = (n) => {
  const out = path.join(root, 'tests/.build/sql', n);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, fs.readFileSync(mig(n), 'utf8').replace(/^[ \t]*create extension[^;]*;/gim, '-- (테스트) $&'));
  return out;
};
const SUITES = [
  { name: 'security', files: [schema, 'security.test.sql'] },
  { name: 'sharing', files: [schema, 'sharing.test.sql'] },
  { name: 'history', files: [schema, 'history.test.sql'] },
  { name: 'restore', files: [schema, 'restore.test.sql'] },
  { name: 'memo200', files: [schema, 'memo200.test.sql'] },
  // 이미 쓰던 DB에 011 을 덧붙였을 때 (제약 이름이 설치마다 달라도 동작하는지)
  { name: 'memo200-upgrade', files: [path.join(here, 'fixtures/schema_pre011.sql'), mig('011_memo_200.sql'), 'memo200.test.sql'] },
  { name: 'rename', files: [schema, 'rename.test.sql'] },
  // 이미 쓰던 DB에 011 → 012 → 013 을 차례로 실행한 경우
  { name: 'rename-upgrade', files: [path.join(here, 'fixtures/schema_pre011.sql'), mig('011_memo_200.sql'), mig('012_push_endpoint_hosts.sql'), mig('013_rename_category.sql'), 'rename.test.sql'] },
  { name: 'delete-account', files: [schema, 'delete-account.test.sql'] },
  { name: 'recurring100', files: [schema, 'recurring100.test.sql'], vars: { migration: mig('015_recurring_100.sql'), mig011: mig('011_memo_200.sql') } },
  // 이미 쓰던 DB(011 전 = 50개 제한 이름이 제각각)에 011 → 015
  { name: 'recurring100-upgrade', files: [path.join(here, 'fixtures/schema_pre011.sql'), mig('011_memo_200.sql'), mig('015_recurring_100.sql'), 'recurring100.test.sql'], vars: { migration: mig('015_recurring_100.sql'), mig011: mig('011_memo_200.sql') } },
  { name: 'backup', files: [schema, 'backup.test.sql'] },
  { name: 'backup-upgrade', files: [path.join(here, 'fixtures/schema_pre011.sql'), mig('011_memo_200.sql'), mig('012_push_endpoint_hosts.sql'), mig('013_rename_category.sql'), mig('014_restore_backup.sql'), 'backup.test.sql'] },
  { name: 'push-endpoint', files: [schema, 'push-endpoint.test.sql'] },
  { name: 'push-endpoint-upgrade', files: [path.join(here, 'fixtures/schema_pre011.sql'), mig('011_memo_200.sql'), 'push-endpoint-upgrade.test.sql'], vars: { migration: mig('012_push_endpoint_hosts.sql') } },
  { name: 'versions', files: [schema, 'versions.test.sql'] },
  // 이미 쓰던 DB에 011 → 017 을 차례로 실행한 경우
  { name: 'versions-upgrade', files: [path.join(here, 'fixtures/schema_pre011.sql'), ...['011_memo_200.sql', '012_push_endpoint_hosts.sql', '013_rename_category.sql', '014_restore_backup.sql', '015_recurring_100.sql', '016_delete_account.sql', '017_versions.sql'].map(mig), 'versions.test.sql'] },
  { name: 'report', files: [schema, noExt('009_report_schedule.sql'), 'report.test.sql'], vars: { migration: noExt('009_report_schedule.sql') } },
  { name: 'goals', files: [schema, 'goals.test.sql'] },
  // 이미 쓰던 DB에 011 → 017 → 019 를 차례로 실행한 경우
  { name: 'goals-upgrade', files: [path.join(here, 'fixtures/schema_pre011.sql'), ...['011_memo_200.sql', '012_push_endpoint_hosts.sql', '013_rename_category.sql', '014_restore_backup.sql', '015_recurring_100.sql', '016_delete_account.sql', '017_versions.sql', '019_savings_goals.sql'].map(mig), 'goals.test.sql'] },
  { name: 'pay-devices', files: [schema, 'pay-devices.test.sql'] },
  // 이미 쓰던 DB(011 전)에 020 만 덧붙인 경우
  { name: 'pay-devices-upgrade', files: [path.join(here, 'fixtures/schema_pre011.sql'), mig('020_pay_devices.sql'), 'pay-devices.test.sql'] },
  { name: 'board', files: [schema, 'board.test.sql'], vars: { migration: mig('021_board.sql'), mig022: mig('022_board_device.sql') } },
  // 이미 쓰던 DB(011 전)에 021 → 022 만 덧붙인 경우
  { name: 'board-upgrade', files: [path.join(here, 'fixtures/schema_pre011.sql'), mig('021_board.sql'), mig('022_board_device.sql'), 'board.test.sql'], vars: { migration: mig('021_board.sql'), mig022: mig('022_board_device.sql') } },
  { name: 'todos', files: [schema, 'todos.test.sql'], vars: { migration: mig('023_todos.sql') } },
  // 이미 쓰던 DB(011 전)에 023 만 덧붙인 경우 (017·021·022 없이)
  { name: 'todos-upgrade', files: [path.join(here, 'fixtures/schema_pre011.sql'), mig('023_todos.sql'), 'todos.test.sql'], vars: { migration: mig('023_todos.sql') } },
  { name: 'todo-repeat', files: [schema, 'todo-repeat.test.sql'], vars: { migration: mig('024_todo_repeat.sql'), mig023: mig('023_todos.sql') } },
  // 이미 쓰던 DB(011 전)에 023 → 024 만 덧붙인 경우
  { name: 'todo-repeat-upgrade', files: [path.join(here, 'fixtures/schema_pre011.sql'), mig('023_todos.sql'), mig('024_todo_repeat.sql'), 'todo-repeat.test.sql'], vars: { migration: mig('024_todo_repeat.sql'), mig023: mig('023_todos.sql') } },
  { name: 'todo-pay', files: [schema, 'todo-pay.test.sql'], vars: { migration: mig('025_todo_pay_backup.sql') } },
  // 이미 쓰던 DB(011 전)에 023 → 024 → 025 만 덧붙인 경우
  { name: 'todo-pay-upgrade', files: [path.join(here, 'fixtures/schema_pre011.sql'), ...['023_todos.sql', '024_todo_repeat.sql', '025_todo_pay_backup.sql'].map(mig), 'todo-pay.test.sql'], vars: { migration: mig('025_todo_pay_backup.sql') } },
  { name: 'todo-push', files: [schema, noExt('009_report_schedule.sql'), noExt('026_todo_push_schedule.sql'), 'todo-push.test.sql'], vars: { migration: noExt('026_todo_push_schedule.sql') } },
  { name: 'todo-options', files: [schema, noExt('009_report_schedule.sql'), noExt('028_todo_alarm_schedule.sql'), 'todo-options.test.sql'], vars: { migration: mig('027_todo_options.sql'), mig028: noExt('028_todo_alarm_schedule.sql') } },
  // 이미 쓰던 DB(011 전)에 023 → 027 을 덧붙인 경우
  { name: 'todo-options-upgrade', files: [path.join(here, 'fixtures/schema_pre011.sql'), ...['023_todos.sql', '024_todo_repeat.sql', '025_todo_pay_backup.sql', '027_todo_options.sql'].map(mig), noExt('009_report_schedule.sql'), noExt('028_todo_alarm_schedule.sql'), 'todo-options.test.sql'], vars: { migration: mig('027_todo_options.sql'), mig028: noExt('028_todo_alarm_schedule.sql') } },
  { name: 'tx-time', files: [schema, 'tx-time.test.sql'], vars: { migration: mig('029_tx_time.sql') } },
  // 이미 쓰던 DB(011 전)에 011 → 017 → 029 를 차례로 실행한 경우
  { name: 'tx-time-upgrade', files: [path.join(here, 'fixtures/schema_pre011.sql'), ...['011_memo_200.sql', '012_push_endpoint_hosts.sql', '013_rename_category.sql', '014_restore_backup.sql', '015_recurring_100.sql', '016_delete_account.sql', '017_versions.sql', '029_tx_time.sql'].map(mig), 'tx-time.test.sql'], vars: { migration: mig('029_tx_time.sql') } },
  // 접근 권한을 자동으로 주지 않는 새 Supabase 프로젝트 (2026-05-30 이후)
  { name: 'table-grants', files: [path.join(here, 'fixtures/no_default_grants.sql'), schema, 'table-grants.test.sql'], vars: { migration: mig('030_table_grants.sql') } },
  { name: 'card-due', files: [schema, noExt('009_report_schedule.sql'), noExt('018_card_due_schedule.sql'), 'card-due.test.sql'], vars: { migration: noExt('018_card_due_schedule.sql') } },
];

const only = process.argv.slice(2);
const psql = (args, input) => spawnSync('psql', ['-X', '-q', ...args], { env, encoding: 'utf8', input });
const admin = (sql) => {
  const r = psql(['-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', sql]);
  if (r.error) { console.error('psql 을 찾을 수 없어요. PostgreSQL 클라이언트를 설치하세요.'); process.exit(2); }
  if (r.status !== 0) { console.error(r.stderr); process.exit(2); }
};

let failed = 0, passed = 0;
for (const s of SUITES) {
  if (only.length && !only.includes(s.name)) continue;
  const db = `ledger_test_${s.name.replace(/\W/g, '_')}`;
  admin(`drop database if exists ${db} with (force)`);
  admin(`create database ${db}`);
  const files = [shim, ...s.files.map((f) => (path.isAbsolute(f) ? f : path.join(here, f)))];
  const vars = Object.entries(s.vars || {}).flatMap(([k, v]) => ['-v', `${k}=${v}`]);
  const r = psql(['-d', db, '-v', 'ON_ERROR_STOP=1', '-At', '-F', '|', ...vars, ...files.flatMap((f) => ['-f', f])]);
  const rows = (r.stdout || '').split('\n').filter((l) => /^\d+\|(PASS|FAIL)\|/.test(l));
  const bad = rows.filter((l) => l.split('|')[1] === 'FAIL');
  if (r.status !== 0 || !rows.length || bad.length) {
    failed++;
    console.log(`FAIL ${s.name}`);
    bad.forEach((l) => console.log('   ', l));
    if (r.status !== 0 || !rows.length) console.log((r.stderr || '').split('\n').slice(-15).join('\n'));
  } else {
    passed++;
    console.log(`ok   ${s.name} (${rows.length}/${rows.length})`);
  }
  if (!process.env.KEEP_DB) admin(`drop database if exists ${db} with (force)`);
}
console.log(`\nSQL 테스트: ${passed} 통과, ${failed} 실패`);
process.exit(failed ? 1 : 0);
