// 스프링 어댑터 브라우저 시험용 빌드 → tests/.build/e2e-spring/
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../e2e/build.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const OUT_SPRING = path.resolve(here, '../.build/e2e-spring');

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildApp({ out: OUT_SPRING, supabaseModule: path.join(here, 'spring-client.js') });
  console.log('built tests/.build/e2e-spring');
}
