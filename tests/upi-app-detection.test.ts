import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAppSpecificUpiUrl,
  buildGenericUpiIntentUrl,
  detectClientPlatform,
  extractUpiId,
  formatCopyPaymentDetails,
  isChromiumAndroidBrowser,
  parseUpiUriParams,
  readNativeUpiBridge,
  resolveVisibleUpiApps,
  UPI_APP_CATALOG,
} from '@/lib/payments/upiApps';

const SAMPLE_UPI =
  'upi://pay?pa=kgfadmin%40okicici&pn=KGF%20LUDO&am=499.97&tr=ORD_1234ABCD&tn=Wallet_Deposit&cu=INR';

test('detectClientPlatform accurately distinguishes Android, iOS/iPadOS, and Desktop', () => {
  assert.equal(
    detectClientPlatform(
      'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/125.0.0.0 Mobile Safari/537.36'
    ),
    'android'
  );
  assert.equal(
    detectClientPlatform(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1'
    ),
    'ios'
  );
  // iPadOS Safari reports MacIntel with touch points > 1
  assert.equal(
    detectClientPlatform(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15',
      'MacIntel',
      5
    ),
    'ios'
  );
  assert.equal(
    detectClientPlatform(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36',
      'Win32',
      0
    ),
    'desktop'
  );
  assert.equal(
    isChromiumAndroidBrowser(
      'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/125.0.0.0 Mobile Safari/537.36'
    ),
    true
  );
});

test('parseUpiUriParams and extractUpiId preserve exact fractional amount and order reference', () => {
  const parsed = parseUpiUriParams(SAMPLE_UPI);
  assert.ok(parsed);
  assert.equal(parsed.pa, 'kgfadmin@okicici');
  assert.equal(parsed.pn, 'KGF LUDO');
  assert.equal(parsed.am, '499.97');
  assert.equal(parsed.tr, 'ORD_1234ABCD');
  assert.equal(parsed.tn, 'Wallet_Deposit');
  assert.equal(parsed.cu, 'INR');

  assert.equal(extractUpiId(SAMPLE_UPI), 'kgfadmin@okicici');
  assert.equal(extractUpiId(SAMPLE_UPI, 'override@ybl'), 'override@ybl');
  assert.equal(parseUpiUriParams('javascript:alert(1)'), null);

  const generic = buildGenericUpiIntentUrl(SAMPLE_UPI);
  assert.ok(generic.startsWith('upi://pay?'));
  assert.ok(generic.includes('am=499.97'));
  assert.ok(generic.includes('tr=ORD_1234ABCD'));
});

test('Android Chrome intent:// and iOS official app URL schemes construct safely without WhatsApp', () => {
  const gpay = UPI_APP_CATALOG.find((a) => a.id === 'gpay')!;
  const phonepe = UPI_APP_CATALOG.find((a) => a.id === 'phonepe')!;
  const paytm = UPI_APP_CATALOG.find((a) => a.id === 'paytm')!;
  const bhim = UPI_APP_CATALOG.find((a) => a.id === 'bhim')!;

  const androidGpay = buildAppSpecificUpiUrl({
    app: gpay,
    upiString: SAMPLE_UPI,
    platform: 'android',
    useChromeIntent: true,
    fallbackUrl: 'https://kgfludo.in/wallet?upi_unavailable=gpay',
  });
  assert.ok(androidGpay.startsWith('intent://pay?'));
  assert.ok(androidGpay.includes('scheme=upi'));
  assert.ok(androidGpay.includes('package=com.google.android.apps.nbu.paisa.user'));
  assert.ok(androidGpay.includes('S.browser_fallback_url=https%3A%2F%2Fkgfludo.in%2Fwallet%3Fupi_unavailable%3Dgpay'));

  const iosGpay = buildAppSpecificUpiUrl({ app: gpay, upiString: SAMPLE_UPI, platform: 'ios' });
  const iosPhonePe = buildAppSpecificUpiUrl({ app: phonepe, upiString: SAMPLE_UPI, platform: 'ios' });
  const iosPaytm = buildAppSpecificUpiUrl({ app: paytm, upiString: SAMPLE_UPI, platform: 'ios' });
  const iosBhim = buildAppSpecificUpiUrl({ app: bhim, upiString: SAMPLE_UPI, platform: 'ios' });

  assert.ok(iosGpay.startsWith('gpay://upi/pay?'));
  assert.ok(iosPhonePe.startsWith('phonepe://pay?'));
  assert.ok(iosPaytm.startsWith('paytmmp://pay?'));
  assert.ok(iosBhim.startsWith('bhim://upi/pay?'));

  // Never includes WhatsApp auto-launch in supported app catalog
  assert.equal(UPI_APP_CATALOG.some((a) => a.id.includes('whatsapp' as any)), false);
});

test('Native wrapper bridge shows only installed apps; Desktop shows none; iOS labels unconfirmed as Try opening app', () => {
  // Desktop yields empty app list -> triggers QR/Copy fallback
  const desktopApps = resolveVisibleUpiApps({
    platform: 'desktop',
    upiString: SAMPLE_UPI,
    useChromeIntent: false,
  });
  assert.equal(desktopApps.length, 0);

  // Android native bridge reporting strictly PhonePe + BHIM hides GPay, Paytm, CRED, Amazon Pay
  const bridge = readNativeUpiBridge({
    KGFNativeUPI: {
      getInstalledUpiApps: () => JSON.stringify(['com.phonepe.app', 'in.org.npci.upiapp']),
    },
  });
  assert.equal(bridge.hasBridge, true);
  assert.deepEqual(bridge.installedAppIds, ['phonepe', 'bhim']);

  const androidBridgeApps = resolveVisibleUpiApps({
    platform: 'android',
    upiString: SAMPLE_UPI,
    useChromeIntent: true,
    nativeBridge: bridge,
  });
  assert.deepEqual(
    androidBridgeApps.map((o) => o.app.id),
    ['phonepe', 'bhim']
  );
  assert.equal(androidBridgeApps[0].status, 'confirmed');

  // Android standard browser hides unconfirmed apps and exposes confirmed only + OS system picker separately
  const androidWebConfirmedOnly = resolveVisibleUpiApps({
    platform: 'android',
    upiString: SAMPLE_UPI,
    useChromeIntent: true,
    confirmedAppIds: new Set(['gpay']),
    unavailableAppIds: new Set(['paytm']),
  });
  assert.deepEqual(
    androidWebConfirmedOnly.map((o) => o.app.id),
    ['gpay']
  );

  // iOS standard browser never falsely labels unconfirmed apps as installed, hides unavailable ones, promotes confirmed
  const iosApps = resolveVisibleUpiApps({
    platform: 'ios',
    upiString: SAMPLE_UPI,
    useChromeIntent: false,
    confirmedAppIds: new Set(['phonepe']),
    unavailableAppIds: new Set(['cred']),
  });
  assert.equal(iosApps[0].app.id, 'phonepe');
  assert.equal(iosApps[0].status, 'confirmed');
  assert.equal(iosApps[0].badgeLabel, 'Confirmed');

  const gpayIos = iosApps.find((o) => o.app.id === 'gpay');
  assert.ok(gpayIos);
  assert.equal(gpayIos.status, 'try_open');
  assert.equal(gpayIos.badgeLabel, 'Try opening app');
  assert.equal(gpayIos.actionLabel, 'Try opening Google Pay');

  assert.equal(iosApps.some((o) => o.app.id === 'cred'), false);
});

test('formatCopyPaymentDetails includes UPI ID, exact amount, payee name, and reference ID', () => {
  const formatted = formatCopyPaymentDetails({
    upiId: 'kgfadmin@okicici',
    payeeName: 'KGF LUDO',
    amount: 499.97,
    orderId: 'ORD_1234ABCD',
  });
  assert.ok(formatted.includes('UPI ID: kgfadmin@okicici'));
  assert.ok(formatted.includes('Exact Amount: ₹499.97'));
  assert.ok(formatted.includes('Payee Name: KGF LUDO'));
  assert.ok(formatted.includes('Reference: ORD_1234ABCD'));
});
