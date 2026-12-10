import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAllowedProfileImageFile,
  isMobileCameraInputPreferred,
} from '@/lib/utils/profileImage';

test('isAllowedProfileImageFile allows gallery/camera image files and blocks non-image files', () => {
  assert.equal(isAllowedProfileImageFile({ name: 'selfie.jpg', type: 'image/jpeg' }), true);
  assert.equal(isAllowedProfileImageFile({ name: 'photo.png', type: 'image/png' }), true);
  assert.equal(isAllowedProfileImageFile({ name: 'IMG_001.HEIC', type: '' }), true);
  assert.equal(isAllowedProfileImageFile({ name: 'document.pdf', type: 'application/pdf' }), false);
  assert.equal(isAllowedProfileImageFile({ name: 'clip.mp4', type: 'video/mp4' }), false);
  assert.equal(isAllowedProfileImageFile({ name: 'app.apk', type: '' }), false);
});

test('isMobileCameraInputPreferred targets Android and iOS devices while keeping desktop on webcam flow', () => {
  assert.equal(
    isMobileCameraInputPreferred('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile'),
    true
  );
  assert.equal(
    isMobileCameraInputPreferred('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15'),
    true
  );
  assert.equal(
    isMobileCameraInputPreferred('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5),
    true
  );
  assert.equal(
    isMobileCameraInputPreferred('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0.0.0', 0),
    false
  );
});
