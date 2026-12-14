import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { DEFAULT_FEE_CONFIG } from '@/lib/utils/fee';
import { DEFAULT_REFERRAL_SETTINGS } from '@/lib/referral/types';
import { DEFAULT_TELEGRAM_SUPPORT_URL } from '@/lib/utils/telegram';

export const revalidate = 30;

/**
 * Serves non-sensitive public landing & platform configuration with short edge caching
 * so unauthenticated visitors do not need to load the full Firestore client SDK on initial load.
 */
export async function GET() {
  try {
    const [landingSnap, platformSnap, referralSnap, cmsSnap] = await Promise.all([
      adminDb.collection('settings').doc('landing_page').get(),
      adminDb.collection('settings').doc('platform').get(),
      adminDb.collection('settings').doc('referrals').get(),
      adminDb.collection('settings').doc('cms').get(),
    ]);

    const landing = landingSnap.exists ? landingSnap.data() : null;
    const platformRaw = platformSnap.exists ? platformSnap.data() : null;
    const referralsRaw = referralSnap.exists ? referralSnap.data() : null;
    const cms = cmsSnap.exists ? cmsSnap.data() : null;

    const payload = {
      landingSettings: landing
        ? {
            heroHeadline: landing.heroHeadline || undefined,
            heroSubhead: landing.heroSubhead || undefined,
            activePlayers: landing.activePlayers || undefined,
            winnersTicker: Array.isArray(landing.winnersTicker) ? landing.winnersTicker : undefined,
          }
        : null,
      platformSettings: platformRaw
        ? {
            matchPricing: Array.isArray(platformRaw.matchPricing) ? platformRaw.matchPricing : undefined,
            feeConfig: platformRaw.feeConfig || DEFAULT_FEE_CONFIG,
            resultVerification: platformRaw.resultVerification || { autoSettleMode: 'ADMIN_REVIEW' },
            announcements: Array.isArray(platformRaw.announcements) ? platformRaw.announcements : [],
            maintenanceMode: Boolean(platformRaw.maintenanceMode),
            supportTelegramUrl: platformRaw.supportTelegramUrl || cms?.telegramUrl || DEFAULT_TELEGRAM_SUPPORT_URL,
            supportEmail: platformRaw.supportEmail || cms?.supportEmail || 'support@kgfludo.com',
            emergencyFreezes: platformRaw.emergencyFreezes || undefined,
          }
        : null,
      referralSettings: referralsRaw
        ? {
            enabled: referralsRaw.enabled ?? DEFAULT_REFERRAL_SETTINGS.enabled,
            commissionPercentage:
              typeof referralsRaw.commissionPercentage === 'number'
                ? referralsRaw.commissionPercentage
                : DEFAULT_REFERRAL_SETTINGS.commissionPercentage,
            minWithdrawal:
              typeof referralsRaw.minWithdrawal === 'number'
                ? referralsRaw.minWithdrawal
                : DEFAULT_REFERRAL_SETTINGS.minWithdrawal,
          }
        : null,
      cmsTelegramRaw: typeof cms?.telegramUrl === 'string' ? cms.telegramUrl : '',
      cmsSupportEmail:
        typeof cms?.supportEmail === 'string' && cms.supportEmail.trim()
          ? cms.supportEmail.trim()
          : 'support@kgfludo.com',
    };

    return NextResponse.json(payload, {
      headers: {
        'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=120',
      },
    });
  } catch (error) {
    console.warn('[PublicSettings API] Fallback due to error:', error);
    return NextResponse.json(
      { landingSettings: null, platformSettings: null, referralSettings: null, cmsTelegramRaw: '', cmsSupportEmail: 'support@kgfludo.com' },
      {
        status: 200,
        headers: {
          'Cache-Control': 'public, s-maxage=10, stale-while-revalidate=30',
        },
      }
    );
  }
}
