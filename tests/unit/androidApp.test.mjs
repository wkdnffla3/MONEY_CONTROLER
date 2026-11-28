// 안드로이드 앱 받기 링크 (lib/androidApp.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeApkUrl, showAndroidApp } from '../../src/lib/androidApp.js';

const URL1 = 'https://github.com/o/r/releases/latest/download/ledger.apk';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';

test('https 주소만 받음', () => {
  assert.equal(safeApkUrl(` ${URL1} `), URL1);
  assert.equal(safeApkUrl('http://example.com/a.apk'), '');
  assert.equal(safeApkUrl('javascript:alert(1)'), '');
  assert.equal(safeApkUrl('https://u:p@example.com/a.apk'), '');
  assert.equal(safeApkUrl('not a url'), '');
  assert.equal(safeApkUrl(undefined), '');
});

test('안드로이드 기기에서만, 앱 안에서는 숨김', () => {
  assert.equal(showAndroidApp(URL1, ANDROID, false), true);
  assert.equal(showAndroidApp(URL1, ANDROID, true), false);
  assert.equal(showAndroidApp(URL1, IPHONE, false), false);
  assert.equal(showAndroidApp('', ANDROID, false), false);
  assert.equal(showAndroidApp(URL1, undefined, false), false);
});
