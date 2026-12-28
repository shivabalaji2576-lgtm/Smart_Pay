const STORAGE_KEY = 'smartpay_frontend_ads_v1';
const IMPRESSION_KEY = 'smartpay_frontend_ad_impressions_v1';
const ADS_UPDATED_EVENT = 'smartpay:ads-updated';
const LIVE_DISPLAY_CAP = 5;

function createSeedAds() {
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  return [
    {
      id: 'ad-home-autopay',
      title: 'Zero-Fee Simulated Transfers & Smart AutoPay',
      description:
        'Sample campaign: Manage recurring utility schedules and verified transfers cleanly from one dashboard.',
      advertiserName: 'SmartPay Product Showcase',
      placement: 'HOMEPAGE_BANNER',
      callToActionText: 'Manage AutoPay',
      destinationUrl: '/autopay',
      imageUrl: '',
      startDate: new Date(now - 2 * day).toISOString(),
      endDate: new Date(now + 45 * day).toISOString(),
      status: 'ACTIVE',
      priority: 95,
      targetAudience: 'ALL',
      gradientTheme: 'INDIGO_TEAL',
      isSample: true,
      impressionCount: 24,
      clickCount: 6,
    },
    {
      id: 'ad-recharge-hub',
      title: 'Mobile Prepaid, DTH & Utility Plan Hub',
      description:
        'Sample offer: Compare 5G data packs, browse DTH bundles, and enable timely bill due reminders.',
      advertiserName: 'SmartBill Hub (Sample)',
      placement: 'RECHARGE_BILL_OFFERS',
      callToActionText: 'Explore Plans',
      destinationUrl: '/recharge-bills?tab=MOBILE_PREPAID',
      imageUrl: '',
      startDate: new Date(now - 2 * day).toISOString(),
      endDate: new Date(now + 30 * day).toISOString(),
      status: 'ACTIVE',
      priority: 90,
      targetAudience: 'ALL',
      gradientTheme: 'ROYAL_BLUE',
      isSample: true,
      impressionCount: 19,
      clickCount: 4,
    },
    {
      id: 'ad-rewards-referral',
      title: 'Share Your SmartPay ID & Referral Demo',
      description:
        'Sample rewards promo: Invite friends to test instant simulated transfers and split bills together safely.',
      advertiserName: 'SmartPay Community (Sample)',
      placement: 'REWARDS_REFERRAL',
      callToActionText: 'View SmartPay ID',
      destinationUrl: '/profile',
      imageUrl: '',
      startDate: new Date(now - 2 * day).toISOString(),
      endDate: new Date(now + 30 * day).toISOString(),
      status: 'ACTIVE',
      priority: 85,
      targetAudience: 'ALL',
      gradientTheme: 'EMERALD_TEAL',
      isSample: true,
      impressionCount: 15,
      clickCount: 3,
    },
    {
      id: 'ad-merchant-qr',
      title: 'FreshMart Organics Verified Merchant Showcase',
      description:
        'Sample merchant highlight: Verify official store QR codes with QR Shield before confirming checkouts.',
      advertiserName: 'FreshMart Organics (Sample Merchant)',
      placement: 'MERCHANT_OFFERS',
      callToActionText: 'Open QR Shield',
      destinationUrl: '/scan-pay',
      imageUrl: '',
      startDate: new Date(now - 2 * day).toISOString(),
      endDate: new Date(now + 30 * day).toISOString(),
      status: 'ACTIVE',
      priority: 80,
      targetAudience: 'ALL',
      gradientTheme: 'AMBER_CORAL',
      isSample: true,
      impressionCount: 22,
      clickCount: 5,
    },
    {
      id: 'ad-partner-fastag',
      title: 'Highway FASTag & Broadband Partner Hub',
      description:
        'Sample partner spotlight: Connect supported broadband and highway toll accounts under approved partner services.',
      advertiserName: 'SmartPay Partners (Sample)',
      placement: 'PARTNER_SERVICES',
      callToActionText: 'View FASTag',
      destinationUrl: '/recharge-bills?tab=FASTAG',
      imageUrl: '',
      startDate: new Date(now - 2 * day).toISOString(),
      endDate: new Date(now + 30 * day).toISOString(),
      status: 'ACTIVE',
      priority: 75,
      targetAudience: 'ALL',
      gradientTheme: 'SLATE_INDIGO',
      isSample: true,
      impressionCount: 14,
      clickCount: 2,
    },
    {
      id: 'ad-expired-sample',
      title: 'Seasonal Utility Drive (Expired Sample)',
      description:
        'Expired sample campaign retained solely for Admin Dashboard reporting and archive verification.',
      advertiserName: 'CityGrid Power (Sample)',
      placement: 'RECHARGE_BILL_OFFERS',
      callToActionText: 'View Utility Hub',
      destinationUrl: '/recharge-bills?tab=ELECTRICITY',
      imageUrl: '',
      startDate: new Date(now - 30 * day).toISOString(),
      endDate: new Date(now - 2 * day).toISOString(),
      status: 'EXPIRED',
      priority: 50,
      targetAudience: 'ALL',
      gradientTheme: 'INDIGO_TEAL',
      isSample: true,
      impressionCount: 120,
      clickCount: 15,
    },
  ];
}

function withComputedMetrics(ad, nowMs = Date.now()) {
  const isExpired = ad.status === 'EXPIRED' || new Date(ad.endDate).getTime() < nowMs;
  const impressions = Number(ad.impressionCount || 0);
  const clicks = Number(ad.clickCount || 0);
  const ctr = impressions > 0 ? Number(((clicks / impressions) * 100).toFixed(2)) : 0;
  return {
    ...ad,
    status: isExpired ? 'EXPIRED' : ad.status,
    impressionCount: impressions,
    clickCount: clicks,
    ctr,
  };
}

function readAllAds() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = createSeedAds();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : createSeedAds();
  } catch {
    return createSeedAds();
  }
}

function writeAllAds(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ADS_UPDATED_EVENT));
  }
}

export function subscribeAdsUpdated(callback) {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(ADS_UPDATED_EVENT, callback);
  return () => window.removeEventListener(ADS_UPDATED_EVENT, callback);
}

export function getActiveAds({ placement = null, carousel = false, limit = LIVE_DISPLAY_CAP } = {}) {
  const nowMs = Date.now();
  const active = readAllAds()
    .map((ad) => withComputedMetrics(ad, nowMs))
    .filter(
      (ad) =>
        ad.status === 'ACTIVE' &&
        new Date(ad.startDate).getTime() <= nowMs &&
        new Date(ad.endDate).getTime() >= nowMs
    )
    .filter((ad) => (!carousel && placement ? ad.placement === placement : true))
    .sort((a, b) => {
      if (carousel) {
        const aHome = a.placement === 'HOMEPAGE_BANNER' ? 1 : 0;
        const bHome = b.placement === 'HOMEPAGE_BANNER' ? 1 : 0;
        if (bHome !== aHome) return bHome - aHome;
      }
      return Number(b.priority || 0) - Number(a.priority || 0);
    });

  return active.slice(0, Math.min(limit, LIVE_DISPLAY_CAP));
}

export function listAdminAds({ status = 'ALL' } = {}) {
  const nowMs = Date.now();
  const all = readAllAds()
    .map((ad) => withComputedMetrics(ad, nowMs))
    .sort((a, b) => Number(b.priority || 0) - Number(a.priority || 0));

  const filtered = status && status !== 'ALL' ? all.filter((a) => a.status === status) : all;
  const totalImpressions = all.reduce((s, a) => s + a.impressionCount, 0);
  const totalClicks = all.reduce((s, a) => s + a.clickCount, 0);
  const averageCtr =
    totalImpressions > 0 ? Number(((totalClicks / totalImpressions) * 100).toFixed(2)) : 0;

  return {
    ads: filtered,
    summary: {
      activeCount: all.filter((a) => a.status === 'ACTIVE').length,
      pausedCount: all.filter((a) => a.status === 'PAUSED').length,
      expiredCount: all.filter((a) => a.status === 'EXPIRED').length,
      liveDisplayCap: LIVE_DISPLAY_CAP,
      totalImpressions,
      totalClicks,
      averageCtr,
    },
  };
}

export function createAd(payload) {
  const all = readAllAds();
  const nowMs = Date.now();
  const isExpired = new Date(payload.endDate).getTime() < nowMs;
  const nextAd = {
    id: `ad-${nowMs}-${Math.random().toString(36).slice(2, 8)}`,
    title: String(payload.title || '').trim(),
    description: String(payload.description || '').trim(),
    advertiserName: String(payload.advertiserName || 'SmartPay Partner').trim(),
    placement: payload.placement || 'HOMEPAGE_BANNER',
    callToActionText: String(payload.callToActionText || 'Explore Offer').trim(),
    destinationUrl: String(payload.destinationUrl || '/').trim(),
    imageUrl: String(payload.imageUrl || '').trim(),
    startDate: payload.startDate,
    endDate: payload.endDate,
    priority: Number(payload.priority ?? 50),
    targetAudience: payload.targetAudience || 'ALL',
    gradientTheme: payload.gradientTheme || 'INDIGO_TEAL',
    status: isExpired ? 'EXPIRED' : payload.status || 'ACTIVE',
    isSample: Boolean(payload.isSample),
    impressionCount: 0,
    clickCount: 0,
  };
  writeAllAds([nextAd, ...all]);
  return withComputedMetrics(nextAd, nowMs);
}

export function updateAd(adId, payload) {
  const all = readAllAds();
  const nowMs = Date.now();
  const idx = all.findIndex((a) => a.id === adId);
  if (idx === -1) throw new Error('Advertisement not found');

  const isExpired = new Date(payload.endDate).getTime() < nowMs;
  const updated = {
    ...all[idx],
    title: String(payload.title ?? all[idx].title).trim(),
    description: String(payload.description ?? all[idx].description).trim(),
    advertiserName: String(payload.advertiserName ?? all[idx].advertiserName).trim(),
    placement: payload.placement || all[idx].placement,
    callToActionText: String(payload.callToActionText ?? all[idx].callToActionText).trim(),
    destinationUrl: String(payload.destinationUrl ?? all[idx].destinationUrl).trim(),
    imageUrl: String(payload.imageUrl ?? all[idx].imageUrl ?? '').trim(),
    startDate: payload.startDate || all[idx].startDate,
    endDate: payload.endDate || all[idx].endDate,
    priority: Number(payload.priority ?? all[idx].priority),
    targetAudience: payload.targetAudience || all[idx].targetAudience,
    gradientTheme: payload.gradientTheme || all[idx].gradientTheme,
    status: isExpired ? 'EXPIRED' : payload.status || all[idx].status,
    isSample: Boolean(payload.isSample ?? all[idx].isSample),
  };
  const next = [...all];
  next[idx] = updated;
  writeAllAds(next);
  return withComputedMetrics(updated, nowMs);
}

export function updateAdStatus(adId, nextStatus) {
  const all = readAllAds();
  const nowMs = Date.now();
  const idx = all.findIndex((a) => a.id === adId);
  if (idx === -1) throw new Error('Advertisement not found');
  if (nextStatus === 'ACTIVE' && new Date(all[idx].endDate).getTime() < nowMs) {
    throw new Error('Cannot activate an expired advertisement. Extend its expiry date first.');
  }
  const next = [...all];
  next[idx] = { ...next[idx], status: nextStatus };
  writeAllAds(next);
  return withComputedMetrics(next[idx], nowMs);
}

export function deleteAd(adId) {
  const all = readAllAds();
  writeAllAds(all.filter((a) => a.id !== adId));
}

export function recordAdImpression(adId, viewSessionKey = '') {
  try {
    const key = `${viewSessionKey}:${adId}`;
    const rawSeen = sessionStorage.getItem(IMPRESSION_KEY);
    const seen = rawSeen ? JSON.parse(rawSeen) : [];
    if (seen.includes(key)) return;
    sessionStorage.setItem(IMPRESSION_KEY, JSON.stringify([...seen.slice(-100), key]));
  } catch {
    // ignore storage errors
  }

  const all = readAllAds();
  const idx = all.findIndex((a) => a.id === adId);
  if (idx === -1) return;
  const next = [...all];
  next[idx] = { ...next[idx], impressionCount: Number(next[idx].impressionCount || 0) + 1 };
  writeAllAds(next);
}

export function recordAdClick(adId) {
  const all = readAllAds();
  const idx = all.findIndex((a) => a.id === adId);
  if (idx === -1) return;
  const next = [...all];
  next[idx] = { ...next[idx], clickCount: Number(next[idx].clickCount || 0) + 1 };
  writeAllAds(next);
}
