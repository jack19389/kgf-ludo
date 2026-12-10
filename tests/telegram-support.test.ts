import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TELEGRAM_SUPPORT_URL,
  getTelegramHandle,
  normalizeTelegramUrl,
} from '@/lib/utils/telegram';

test('normalizeTelegramUrl normalizes handles, t.me paths, and blocks unsafe URLs', () => {
  assert.equal(normalizeTelegramUrl('@kgfludo_help'), 'https://t.me/kgfludo_help');
  assert.equal(normalizeTelegramUrl('kgfludo_admin'), 'https://t.me/kgfludo_admin');
  assert.equal(normalizeTelegramUrl('t.me/my_support'), 'https://t.me/my_support');
  assert.equal(normalizeTelegramUrl('http://telegram.me/official_admin/'), 'https://t.me/official_admin');
  assert.equal(normalizeTelegramUrl('javascript:alert(1)'), DEFAULT_TELEGRAM_SUPPORT_URL);
  assert.equal(normalizeTelegramUrl('https://evil.example.com/phish'), DEFAULT_TELEGRAM_SUPPORT_URL);
  assert.equal(normalizeTelegramUrl(''), DEFAULT_TELEGRAM_SUPPORT_URL);
});

test('getTelegramHandle formats readable Telegram handle and maps old placeholder to KGFLudo24x7', () => {
  assert.equal(getTelegramHandle('https://t.me/KGFLudo24x7'), '@KGFLudo24x7');
  assert.equal(getTelegramHandle('https://t.me/kgfludo_official'), '@KGFLudo24x7');
  assert.equal(normalizeTelegramUrl('https://t.me/kgfludo_official'), 'https://t.me/KGFLudo24x7');
  assert.equal(getTelegramHandle('@myadmin'), '@myadmin');
  assert.equal(getTelegramHandle('https://t.me/+AbCdEfGh'), 'Telegram Support');
});
