// 코틀린 앱(android-native) 빌드에 필요한 서버 주소와 공개용(anon) 키를 android-native/ledger.properties 에 만듦.
// 둘 다 배포된 웹앱 파일에 이미 공개돼 있는 값. 관리자 키(service_role)면 저장하지 않고 멈춤.
//   node scripts/native-config.mjs [웹앱 주소]
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../android-native/', import.meta.url);
const host = /^LEDGER_HOST=(.+)$/m.exec(readFileSync(new URL('gradle.properties', root), 'utf8'))[1].trim();
const base = (process.argv[2] || `https://${host}`).replace(/\/$/, '');

const get = async (path) => {
  const r = await fetch(base + path);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.text();
};
const roleOf = (key) => {
  if (key.startsWith('sb_publishable_')) return 'anon';
  try { return JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role; } catch { return null; }
};

const { supabaseUrl } = JSON.parse(await get('/ledger-config.json'));
if (!/^https:\/\/[A-Za-z0-9.-]+$/.test(supabaseUrl || '')) throw new Error('웹앱에서 서버 주소를 찾지 못했어요.');
const files = [...(await get('/')).matchAll(/\/assets\/[\w.-]+\.js/g)].map((m) => m[0]);
let key = null;
for (const f of new Set(files)) {
  const found = (await get(f)).match(/eyJ[\w-]+\.[\w-]+\.[\w-]+|sb_publishable_[\w-]+/g) || [];
  key = found.find((k) => roleOf(k) === 'anon') || null;
  if (key) break;
}
if (!key) throw new Error('웹앱에서 공개용(anon) 키를 찾지 못했어요. android-native/ledger.properties 에 직접 적어 주세요.');

const out = new URL('ledger.properties', root);
writeFileSync(out, `SUPABASE_URL=${supabaseUrl}\nSUPABASE_ANON_KEY=${key}\n`);
console.log(`만들었어요: ${fileURLToPath(out)} (깃허브에는 올라가지 않음)`);
