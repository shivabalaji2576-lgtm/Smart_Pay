const AUTOPAY_INSTRUCTION_MODES = Object.freeze([
  {
    code: 'AUTO_EXECUTE',
    label: 'Auto-Debit Automatically',
    description: 'Automatically debit the renewal amount on the due date within your max debit limit.',
  },
  {
    code: 'NOTIFY_BEFORE_DEBIT',
    label: 'Notify Before Debit',
    description: 'Send an advance reminder alert before due date, then auto-debit on schedule unless paused.',
  },
  {
    code: 'MANUAL_APPROVAL',
    label: 'Manual Approval Each Cycle',
    description: 'Hold due renewals for your one-tap approval instead of auto-debiting unattended.',
  },
]);

const SUBSCRIPTION_PLANS = Object.freeze([
  {
    planCode: 'STREAMFLIX_ULTRA',
    name: 'StreamFlix 4K Ultra',
    serviceProvider: 'StreamFlix India',
    category: 'STREAMING',
    popular: true,
    description: '4K HDR streaming across 4 screens with Dolby Atmos and offline downloads.',
    features: ['4K Ultra HD + HDR10', 'Watch on 4 screens simultaneously', 'Offline downloads on mobile & tablet'],
    defaultInstructionMode: 'AUTO_EXECUTE',
    cycles: {
      MONTHLY: { label: 'Monthly', amount: 649, suggestedCap: 750, savingsNote: 'Flexible monthly billing' },
      QUARTERLY: { label: 'Quarterly', amount: 1799, suggestedCap: 2000, savingsNote: 'Save ₹148 vs monthly' },
      YEARLY: { label: 'Yearly', amount: 6499, suggestedCap: 7000, savingsNote: '2 months free annually' },
    },
  },
  {
    planCode: 'CINEWAVE_PRIME',
    name: 'CineWave Prime Entertainment',
    serviceProvider: 'CineWave Media',
    category: 'STREAMING',
    popular: true,
    description: 'Ad-free cinema premieres, live sports coverage, and music streaming bundle.',
    features: ['4K Originals & live sports', 'Ad-free streaming', 'Zero convenience fee perks'],
    defaultInstructionMode: 'NOTIFY_BEFORE_DEBIT',
    cycles: {
      MONTHLY: { label: 'Monthly', amount: 299, suggestedCap: 350, savingsNote: 'Standard monthly access' },
      YEARLY: { label: 'Yearly', amount: 1499, suggestedCap: 1800, savingsNote: 'Save 58% with annual plan' },
    },
  },
  {
    planCode: 'SONICBEATS_HIFI',
    name: 'SonicBeats HiFi Family',
    serviceProvider: 'SonicBeats Audio',
    category: 'STREAMING',
    popular: false,
    description: 'Lossless studio-grade audio, curated playlists, and ad-free podcasts for up to 6 profiles.',
    features: ['24-bit Lossless HiFi audio', 'Up to 6 family profiles', 'Offline podcast & mixtape sync'],
    defaultInstructionMode: 'AUTO_EXECUTE',
    cycles: {
      MONTHLY: { label: 'Monthly', amount: 179, suggestedCap: 250, savingsNote: 'Monthly family pass' },
      YEARLY: { label: 'Yearly', amount: 1499, suggestedCap: 1800, savingsNote: 'Save ₹649 per year' },
    },
  },
  {
    planCode: 'FIBERNET_300',
    name: 'FiberNet 300 Mbps Unlimited',
    serviceProvider: 'FiberNet Broadband',
    category: 'TELECOM_BROADBAND',
    popular: true,
    description: 'High-speed symmetrical home fiber broadband with unlimited monthly data and OTT perks.',
    features: ['300 Mbps upload & download', 'Truly unlimited monthly data', 'Priority outage SLA'],
    defaultInstructionMode: 'NOTIFY_BEFORE_DEBIT',
    cycles: {
      MONTHLY: { label: 'Monthly', amount: 999, suggestedCap: 1200, savingsNote: 'Regular monthly fiber bill' },
      QUARTERLY: { label: 'Quarterly', amount: 2799, suggestedCap: 3200, savingsNote: 'Save ₹198 every quarter' },
      YEARLY: { label: 'Yearly', amount: 9999, suggestedCap: 11000, savingsNote: '2 months free on annual cycle' },
    },
  },
  {
    planCode: 'SWIFTTEL_5G_POSTPAID',
    name: 'SwiftTel 5G Postpaid Max',
    serviceProvider: 'SwiftTel Telecom',
    category: 'TELECOM_BROADBAND',
    popular: false,
    description: 'Unlimited 5G data, unlimited voice calling, and 100 GB monthly rollover bank.',
    features: ['Unlimited 5G high-speed data', '100 GB data rollover', '100 SMS/day + roaming pack'],
    defaultInstructionMode: 'AUTO_EXECUTE',
    cycles: {
      MONTHLY: { label: 'Monthly', amount: 599, suggestedCap: 750, savingsNote: 'Monthly postpaid AutoPay' },
      QUARTERLY: { label: 'Quarterly', amount: 1699, suggestedCap: 2000, savingsNote: 'Save ₹98 quarterly' },
    },
  },
  {
    planCode: 'CLOUDVAULT_2TB',
    name: 'CloudVault 2TB Pro',
    serviceProvider: 'CloudVault Cloud',
    category: 'CLOUD_AI',
    popular: false,
    description: 'Zero-knowledge encrypted 2 TB cloud storage with automatic mobile and desktop backups.',
    features: ['2 TB encrypted storage vault', 'Auto mobile photo & doc backup', '30-day version recovery'],
    defaultInstructionMode: 'AUTO_EXECUTE',
    cycles: {
      MONTHLY: { label: 'Monthly', amount: 299, suggestedCap: 400, savingsNote: 'Monthly cloud storage' },
      YEARLY: { label: 'Yearly', amount: 2999, suggestedCap: 3500, savingsNote: 'Save ₹589 annually' },
    },
  },
  {
    planCode: 'WORKSUITE_AI',
    name: 'WorkSuite AI Productivity',
    serviceProvider: 'WorkSuite Cloud',
    category: 'CLOUD_AI',
    popular: true,
    description: 'AI writing assistant, cloud docs workspace, custom domain email, and 1 TB drive storage.',
    features: ['AI document & email drafting', '1 TB encrypted drive', 'Ad-free calendar & video rooms'],
    defaultInstructionMode: 'MANUAL_APPROVAL',
    cycles: {
      MONTHLY: { label: 'Monthly', amount: 499, suggestedCap: 650, savingsNote: 'Monthly AI pro seat' },
      YEARLY: { label: 'Yearly', amount: 4999, suggestedCap: 5500, savingsNote: 'Save ₹989 annually' },
    },
  },
  {
    planCode: 'FITPULSE_PRO',
    name: 'FitPulse All-Access Pass',
    serviceProvider: 'FitPulse Wellness',
    category: 'FITNESS_LIFESTYLE',
    popular: false,
    description: 'Nationwide club access, coach check-ins, live workout classes, and nutrition guidance.',
    features: ['Unlimited gym & studio access', 'Weekly coach progress review', 'Custom meal planner'],
    defaultInstructionMode: 'NOTIFY_BEFORE_DEBIT',
    cycles: {
      MONTHLY: { label: 'Monthly', amount: 1299, suggestedCap: 1500, savingsNote: 'Flexible monthly fitness' },
      QUARTERLY: { label: 'Quarterly', amount: 3499, suggestedCap: 4000, savingsNote: 'Save ₹398 quarterly' },
      YEARLY: { label: 'Yearly', amount: 11999, suggestedCap: 13500, savingsNote: 'Best value annual pass' },
    },
  },
  {
    planCode: 'NEWSDAILY_DIGITAL',
    name: 'NewsDaily Digital All-Access',
    serviceProvider: 'NewsDaily Media',
    category: 'NEWS_LEARNING',
    popular: false,
    description: 'Unlimited ad-free investigative journalism, daily e-paper, and morning audio briefings.',
    features: ['Ad-free web & app reading', 'Daily PDF e-paper edition', 'Weekend research briefings'],
    defaultInstructionMode: 'AUTO_EXECUTE',
    cycles: {
      MONTHLY: { label: 'Monthly', amount: 199, suggestedCap: 300, savingsNote: 'Monthly digital access' },
      YEARLY: { label: 'Yearly', amount: 1799, suggestedCap: 2200, savingsNote: 'Save 25% annually' },
    },
  },
]);

function getPlanByCode(planCode) {
  return SUBSCRIPTION_PLANS.find((p) => p.planCode === planCode) || null;
}

module.exports = {
  AUTOPAY_INSTRUCTION_MODES,
  SUBSCRIPTION_PLANS,
  getPlanByCode,
};
