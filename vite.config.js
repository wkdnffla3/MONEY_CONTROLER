import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// 안드로이드 앱(카드 알림 자동 저장)이 서버 함수 주소를 알 수 있게 빌드 때 /ledger-config.json 을 만듦.
// 들어가는 값은 VITE_SUPABASE_URL(앱 파일에도 이미 들어 있는 공개 주소)뿐. 안드로이드 앱은 웹앱 주소(고정)에서만 이 파일을 읽음
function ledgerConfig(env) {
  let supabaseUrl = '';
  try {
    const raw = String(env.VITE_SUPABASE_URL || '').trim().replace(/^['"]|['"]$/g, '');
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (u.protocol === 'https:' && !u.username && !u.password) supabaseUrl = u.origin;
  } catch { /* 주소가 없으면 빈 값 → 안드로이드 앱이 자동 저장을 켤 수 없다고 안내 */ }
  return {
    name: 'ledger-config',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'ledger-config.json', source: JSON.stringify({ supabaseUrl }) + '\n' });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    plugins: [react(), ledgerConfig(env)],
    build: {
      rollupOptions: {
        output: {
          // 자주 안 바뀌는 라이브러리는 따로 묶음 → 앱을 다시 배포해도 휴대폰이 이 파일은 다시 받지 않음
          manualChunks: {
            react: ['react', 'react-dom'],
            supabase: ['@supabase/supabase-js'],
          },
        },
      },
    },
  };
});
