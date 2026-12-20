import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Gift,
  Megaphone,
  ShieldCheck,
  Sparkles,
  Store,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import api from '../../services/api';
import { ShimmerBlock } from '../common/MotionPrimitives';
import { resolveBackendOrigin } from '../../utils/runtimeUrls';
import { formatDate } from '../../utils/format';

const GRADIENT_MAP = {
  INDIGO_TEAL: 'from-[#5146E5] via-[#4338CA] to-[#12B8A6]',
  ROYAL_BLUE: 'from-[#17233C] via-[#3730A3] to-[#4F46E5]',
  EMERALD_TEAL: 'from-[#0F766E] via-[#12B8A6] to-[#16A34A]',
  AMBER_CORAL: 'from-[#4338CA] via-[#B45309] to-[#EA580C]',
  SLATE_INDIGO: 'from-[#1E293B] via-[#312E81] to-[#5146E5]',
};

const PLACEMENT_META = {
  HOMEPAGE_BANNER: { label: 'Featured Highlight', Icon: Sparkles },
  RECHARGE_BILL_OFFERS: { label: 'Recharge & Bills', Icon: Zap },
  REWARDS_REFERRAL: { label: 'Rewards & Referral', Icon: Gift },
  MERCHANT_OFFERS: { label: 'Merchant Offer', Icon: Store },
  PARTNER_SERVICES: { label: 'Partner Service', Icon: Wallet },
};

const DISMISSED_STORAGE_KEY = 'smartpay_dismissed_ads_v1';

function getDismissedAdIds() {
  try {
    const raw = sessionStorage.getItem(DISMISSED_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveDismissedAdId(adId) {
  try {
    const next = Array.from(new Set([...getDismissedAdIds(), adId]));
    sessionStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export function resolveBannerImageUrl(imageUrl) {
  if (!imageUrl) return '';
  if (imageUrl.startsWith('http://') || imageUrl.startsWith('https://')) {
    return imageUrl;
  }
  if (imageUrl.startsWith('/uploads/')) {
    const backendOrigin = resolveBackendOrigin();
    return `${backendOrigin}${imageUrl}`;
  }
  return '';
}

export default function AdCarousel({
  placement = 'HOMEPAGE_BANNER',
  carousel = false,
  heading = '',
  compact = false,
  autoIntervalMs = 4500,
  className = '',
}) {
  const location = useLocation();
  const navigate = useNavigate();

  // Security & compliance guard: never render advertisements on payment, PIN, trust, or confirm screens
  const isRestrictedPaymentRoute = location.pathname.startsWith('/send-money');

  const [ads, setAds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(false);
  const [dismissedIds, setDismissedIds] = useState(() => getDismissedAdIds());
  const [trackIndex, setTrackIndex] = useState(1);
  const [transitionEnabled, setTransitionEnabled] = useState(true);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [isTabHidden, setIsTabHidden] = useState(
    typeof document !== 'undefined' ? document.hidden : false
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  const touchStartXRef = useRef(null);
  const trackedImpressionsRef = useRef(new Set());
  const viewSessionKeyRef = useRef(`sp-${Math.random().toString(36).slice(2, 10)}`);
  const wrapTimeoutRef = useRef(null);

  const loadAds = useCallback(async () => {
    if (isRestrictedPaymentRoute) return;
    setLoading(true);
    setFetchError(false);
    try {
      const res = carousel
        ? await api.get('/ads/active', { params: { carousel: 'true', limit: 5 } })
        : await api.get(`/ads/placement/${placement}`);
      const list = Array.isArray(res.data?.data?.ads) ? res.data.data.ads : [];
      setAds(list.slice(0, 5));
    } catch {
      setFetchError(true);
    } finally {
      setLoading(false);
    }
  }, [carousel, placement, isRestrictedPaymentRoute]);

  useEffect(() => {
    loadAds();
  }, [loadAds]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e) => setPrefersReducedMotion(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const onVisChange = () => setIsTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, []);

  const visibleAds = useMemo(
    () => ads.filter((a) => !dismissedIds.includes(a.id)),
    [ads, dismissedIds]
  );

  // Build leading+trailing clone slides when there are multiple ads for seamless wrapping
  const slides = useMemo(() => {
    if (visibleAds.length <= 1) return visibleAds;
    return [visibleAds[visibleAds.length - 1], ...visibleAds, visibleAds[0]];
  }, [visibleAds]);

  useEffect(() => {
    setTransitionEnabled(false);
    setTrackIndex(visibleAds.length > 1 ? 1 : 0);
    const raf = requestAnimationFrame(() => {
      setTransitionEnabled(!prefersReducedMotion);
    });
    return () => cancelAnimationFrame(raf);
  }, [visibleAds.length, prefersReducedMotion]);

  const activeDotIndex =
    visibleAds.length <= 1
      ? 0
      : (trackIndex - 1 + visibleAds.length) % visibleAds.length;

  const activeAd = visibleAds[activeDotIndex] || null;

  // Record impression once per visible ad inside this view session (backend also dedupes)
  useEffect(() => {
    if (isRestrictedPaymentRoute || !activeAd) return;
    if (trackedImpressionsRef.current.has(activeAd.id)) return;
    trackedImpressionsRef.current.add(activeAd.id);
    api
      .post(`/ads/${activeAd.id}/impression`, { viewSessionKey: viewSessionKeyRef.current })
      .catch(() => {});
  }, [activeAd, isRestrictedPaymentRoute]);

  const handleNext = useCallback(() => {
    if (visibleAds.length <= 1) return;
    setTransitionEnabled(!prefersReducedMotion);
    setTrackIndex((prev) => {
      if (prefersReducedMotion) {
        const nextDot = (activeDotIndex + 1) % visibleAds.length;
        return nextDot + 1;
      }
      if (prev >= visibleAds.length + 1) return prev;
      return prev + 1;
    });
  }, [visibleAds.length, prefersReducedMotion, activeDotIndex]);

  const handlePrev = useCallback(() => {
    if (visibleAds.length <= 1) return;
    setTransitionEnabled(!prefersReducedMotion);
    setTrackIndex((prev) => {
      if (prefersReducedMotion) {
        const prevDot = (activeDotIndex - 1 + visibleAds.length) % visibleAds.length;
        return prevDot + 1;
      }
      if (prev <= 0) return prev;
      return prev - 1;
    });
  }, [visibleAds.length, prefersReducedMotion, activeDotIndex]);

  const handleGoToDot = (idx) => {
    if (visibleAds.length <= 1) return;
    setTransitionEnabled(!prefersReducedMotion);
    setTrackIndex(idx + 1);
  };

  const resetCloneBoundary = useCallback(() => {
    if (visibleAds.length <= 1) return;
    if (trackIndex === 0) {
      setTransitionEnabled(false);
      setTrackIndex(visibleAds.length);
      requestAnimationFrame(() => setTransitionEnabled(!prefersReducedMotion));
    } else if (trackIndex === visibleAds.length + 1) {
      setTransitionEnabled(false);
      setTrackIndex(1);
      requestAnimationFrame(() => setTransitionEnabled(!prefersReducedMotion));
    }
  }, [trackIndex, visibleAds.length, prefersReducedMotion]);

  // Safety fallback timer in case transitionend is skipped while tab/CSS state changes
  useEffect(() => {
    if (visibleAds.length <= 1) return undefined;
    if (trackIndex === 0 || trackIndex === visibleAds.length + 1) {
      wrapTimeoutRef.current = setTimeout(resetCloneBoundary, 560);
      return () => clearTimeout(wrapTimeoutRef.current);
    }
    return undefined;
  }, [trackIndex, visibleAds.length, resetCloneBoundary]);

  // Automatic horizontal scrolling every 4.5 seconds (pauses on hover, focus, hidden tab, or reduced motion)
  useEffect(() => {
    if (
      isRestrictedPaymentRoute ||
      visibleAds.length <= 1 ||
      isHovered ||
      isFocused ||
      isTabHidden ||
      prefersReducedMotion
    ) {
      return undefined;
    }
    const timer = setInterval(() => {
      handleNext();
    }, autoIntervalMs);
    return () => clearInterval(timer);
  }, [
    isRestrictedPaymentRoute,
    visibleAds.length,
    isHovered,
    isFocused,
    isTabHidden,
    prefersReducedMotion,
    autoIntervalMs,
    handleNext,
  ]);

  async function handleAdClick(ad) {
    try {
      await api.post(`/ads/${ad.id}/click`);
    } catch {
      // Non-blocking analytics
    }
    const dest = ad.destinationUrl || '/';
    if (dest.startsWith('/')) {
      navigate(dest);
    } else if (dest.startsWith('http://') || dest.startsWith('https://')) {
      window.open(dest, '_blank', 'noopener,noreferrer');
    }
  }

  function handleDismiss(e, adId) {
    e.stopPropagation();
    saveDismissedAdId(adId);
    setDismissedIds((prev) => (prev.includes(adId) ? prev : [...prev, adId]));
  }

  if (isRestrictedPaymentRoute) {
    return null;
  }

  if (loading) {
    return (
      <div
        className={`sp-card rounded-2xl border border-[var(--sp-border)] bg-[var(--sp-surface)] p-5 ${className}`}
      >
        <ShimmerBlock className="h-4 w-32 rounded-lg" />
        <ShimmerBlock className="mt-3 h-16 w-full rounded-xl" />
      </div>
    );
  }

  if (fetchError) {
    return (
      <div
        className={`sp-surface flex items-center justify-between rounded-2xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-4 py-3 text-xs text-[var(--sp-muted)] ${className}`}
      >
        <span>Promotional offers temporarily unavailable.</span>
        <button
          type="button"
          onClick={loadAds}
          className="font-semibold hover:underline"
          style={{ color: 'var(--sp-primary-ink)' }}
        >
          Retry
        </button>
      </div>
    );
  }

  if (visibleAds.length === 0) {
    return null;
  }

  const effectiveIndex = visibleAds.length <= 1 ? 0 : trackIndex;

  return (
    <section
      aria-label={heading || 'Promotional offers'}
      className={`space-y-2.5 ${className}`}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocusCapture={() => setIsFocused(true)}
      onBlurCapture={() => setIsFocused(false)}
    >
      {heading && (
        <div className="flex items-center justify-between px-0.5">
          <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--sp-muted)]">
            <Megaphone className="h-3.5 w-3.5" style={{ color: 'var(--sp-primary-ink)' }} />
            <span>{heading}</span>
          </h2>
          <span className="text-[10px] font-medium text-[var(--sp-muted)]">
            Sponsored • SmartPay Offers
          </span>
        </div>
      )}

      <div
        className="relative overflow-hidden rounded-2xl shadow-sm transition-shadow duration-300 hover:shadow-md"
        onTouchStart={(e) => {
          touchStartXRef.current = e.touches?.[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          if (touchStartXRef.current === null) return;
          const endX = e.changedTouches?.[0]?.clientX ?? touchStartXRef.current;
          const delta = endX - touchStartXRef.current;
          touchStartXRef.current = null;
          if (delta < -40) handleNext();
          else if (delta > 40) handlePrev();
        }}
      >
        <div
          onTransitionEnd={resetCloneBoundary}
          style={{
            transform: `translate3d(-${effectiveIndex * 100}%, 0, 0)`,
          }}
          className={`flex ${
            transitionEnabled && !prefersReducedMotion
              ? 'transition-transform duration-500 ease-out'
              : 'transition-none'
          }`}
        >
          {slides.map((ad, idx) => {
            const grad = GRADIENT_MAP[ad.gradientTheme] || GRADIENT_MAP.INDIGO_TEAL;
            const meta = PLACEMENT_META[ad.placement] || PLACEMENT_META.HOMEPAGE_BANNER;
            const PlacementIcon = meta.Icon;
            const resolvedImg = resolveBannerImageUrl(ad.imageUrl);
            const isExternal = ad.destinationUrl?.startsWith('http');

            return (
              <div
                key={`${ad.id}-${idx}`}
                className={`relative w-full shrink-0 bg-gradient-to-r ${grad} ${
                  visibleAds.length > 1
                    ? compact
                      ? 'py-4 px-11 sm:px-12 sm:py-5'
                      : 'py-5 px-11 sm:px-12 sm:py-6'
                    : compact
                    ? 'p-4 sm:p-5'
                    : 'p-5 sm:px-7 sm:py-6'
                } text-white`}
              >
                {/* Decorative translucent circles inspired by fintech promo banners */}
                <div className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-white/10" />
                <div className="pointer-events-none absolute -bottom-12 right-24 h-28 w-28 rounded-full bg-white/5" />

                {/* Top tags + Dismiss */}
                <div className="relative z-10 flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                    <span className="inline-flex items-center gap-1 rounded-full bg-black/25 px-2.5 py-0.5 uppercase tracking-wide backdrop-blur-xs">
                      <ShieldCheck className="h-3 w-3 text-[#12B8A6]" />
                      Sponsored
                    </span>
                    <span className="rounded-full bg-white/15 px-2.5 py-0.5">
                      {meta.label}
                    </span>
                    {ad.isSample && (
                      <span className="rounded-full border border-white/30 bg-white/10 px-2 py-0.5 text-[9px] uppercase tracking-wider">
                        Sample Promo
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={(e) => handleDismiss(e, ad.id)}
                    aria-label="Dismiss advertisement"
                    title="Dismiss promotion"
                    className="rounded-full bg-black/20 p-1 text-white/80 transition hover:bg-black/35 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Main responsive content */}
                <div className="relative z-10 mt-3 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className="text-[11px] font-semibold text-indigo-100">
                      {ad.advertiserName}
                    </p>
                    <h3
                      className={`${
                        compact ? 'text-base sm:text-lg' : 'text-lg sm:text-xl'
                      } font-extrabold leading-snug tracking-tight text-white`}
                    >
                      {ad.title}
                    </h3>
                    <p className="max-w-2xl text-xs leading-relaxed text-indigo-50/95 sm:text-[13px]">
                      {ad.description}
                    </p>

                    <div className="flex flex-wrap items-center gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => handleAdClick(ad)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-extrabold text-[#17233C] shadow-sm transition hover:bg-indigo-50"
                      >
                        <span>{ad.callToActionText}</span>
                        {isExternal ? (
                          <ExternalLink className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <span className="text-[11px] font-medium text-indigo-100/90">
                        Valid till {formatDate(ad.endDate)}
                      </span>
                    </div>
                  </div>

                  {/* Right visual artwork or uploaded banner image */}
                  <div className="flex shrink-0 items-center justify-end">
                    {resolvedImg ? (
                      <img
                        src={resolvedImg}
                        alt={ad.title}
                        className={`${
                          compact ? 'h-20 w-32' : 'h-24 w-36 sm:h-28 sm:w-44'
                        } rounded-xl border border-white/25 object-cover shadow-sm`}
                      />
                    ) : (
                      <div
                        className={`hidden sm:flex ${
                          compact ? 'h-16 w-16' : 'h-20 w-20'
                        } items-center justify-center rounded-2xl border border-white/25 bg-white/15 backdrop-blur-xs`}
                      >
                        <PlacementIcon className={compact ? 'h-8 w-8 text-white' : 'h-10 w-10 text-white'} />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Prev / Next Navigation Arrows */}
        {visibleAds.length > 1 && (
          <>
            <button
              type="button"
              onClick={handlePrev}
              aria-label="Previous advertisement"
              className="absolute left-2 top-1/2 z-20 -translate-y-1/2 rounded-full bg-black/25 p-1.5 text-white backdrop-blur-xs transition hover:bg-black/45"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              aria-label="Next advertisement"
              className="absolute right-2 top-1/2 z-20 -translate-y-1/2 rounded-full bg-black/25 p-1.5 text-white backdrop-blur-xs transition hover:bg-black/45"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </>
        )}
      </div>

      {/* Pagination Dots */}
      {visibleAds.length > 1 && (
        <div className="flex items-center justify-center gap-1.5 pt-0.5">
          {visibleAds.map((ad, idx) => {
            const active = idx === activeDotIndex;
            return (
              <button
                key={ad.id}
                type="button"
                onClick={() => handleGoToDot(idx)}
                aria-label={`View offer ${idx + 1}: ${ad.title}`}
                aria-current={active ? 'true' : 'false'}
                className={`h-2 rounded-full transition-all duration-300 ${
                  active
                    ? 'w-6 bg-[#5146E5] dark:bg-[#12B8A6]'
                    : 'w-2 bg-slate-300 hover:bg-slate-400 dark:bg-slate-700'
                }`}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}
