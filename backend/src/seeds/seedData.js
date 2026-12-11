const argon2 = require('argon2');
const User = require('../models/User');
const Wallet = require('../models/Wallet');
const { Transaction, LedgerEntry } = require('../models/Transaction');
const { Beneficiary } = require('../models/Beneficiary');
const { Merchant, MerchantVerification } = require('../models/Merchant');
const { Subscription, SubscriptionPayment } = require('../models/Subscription');
const { FraudReport, KnownRiskIdentifier } = require('../models/FraudAndQr');
const { Notification, NotificationPreference, NotificationTemplate } = require('../models/Notification');
const { LinkedBankAccount } = require('../models/OnboardingAndBank');
const { ServiceProvider, RechargePlan, SavedBiller, BillPayment } = require('../models/RechargeAndBill');
const { Budget } = require('../models/SupportAndGovernance');
const { Advertisement } = require('../models/Advertisement');
const {
  ROLES,
  BILL_CATEGORIES,
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  TRANSACTION_CATEGORIES,
  SUBSCRIPTION_STATUSES,
  MANDATE_STATUSES,
  RISK_LEVELS,
  NOTIFICATION_CATEGORIES,
  MERCHANT_VERIFICATION_STATUSES,
  FRAUD_REPORT_STATUSES,
  AD_PLACEMENTS,
  AD_STATUSES,
  AD_AUDIENCES,
  AD_GRADIENTS,
} = require('../constants');
const { generateReference } = require('../utils/helpers');
const { initSqliteDatabase, syncUserAndWalletToSqlite, recordSqlTransaction } = require('../config/sqliteDb');

const DEMO_PASSWORD = 'SmartPay@2026!';

async function seedDatabase({ force = false } = {}) {
  initSqliteDatabase();
  const existingUsers = await User.countDocuments();
  if (existingUsers > 0 && !force) {
    return { skipped: true, message: 'Database already contains seeded users.' };
  }

  const passwordHash = await argon2.hash(DEMO_PASSWORD, { type: argon2.argon2id });

  const usersSpec = [
    {
      fullName: 'Aarav Sharma',
      email: 'aarav@smartpay.demo',
      mobile: '9876543210',
      smartPayId: 'aarav3210@smartpay',
      upiStyleId: 'aarav@spay',
      role: ROLES.CUSTOMER,
      isVerified: true,
      initialBalance: 24500,
    },
    {
      fullName: 'Priya Patel',
      email: 'priya@smartpay.demo',
      mobile: '9876543211',
      smartPayId: 'priya3211@smartpay',
      upiStyleId: 'priya@spay',
      role: ROLES.CUSTOMER,
      isVerified: true,
      initialBalance: 18200,
    },
    {
      fullName: 'Rahul Verma',
      email: 'rahul@smartpay.demo',
      mobile: '9876543212',
      smartPayId: 'rahul3212@smartpay',
      upiStyleId: 'rahul@spay',
      role: ROLES.CUSTOMER,
      isVerified: true,
      initialBalance: 9400,
    },
    {
      fullName: 'Suspicious Seller',
      email: 'scamalert@smartpay.demo',
      mobile: '9999900001',
      smartPayId: 'scamalert0001@smartpay',
      upiStyleId: 'fastcash99@spay',
      role: ROLES.CUSTOMER,
      isVerified: false,
      isHighRiskFlagged: true,
      riskNotes: 'Multiple verified suspicious activity complaints in simulated intel.',
      initialBalance: 500,
    },
    {
      fullName: 'FreshMart Organics',
      email: 'merchant@smartpay.demo',
      mobile: '9811122233',
      smartPayId: 'freshmart@smartpay',
      upiStyleId: 'freshmart@spay',
      role: ROLES.MERCHANT,
      isVerified: true,
      initialBalance: 65000,
    },
    {
      fullName: 'Riya Support',
      email: 'support@smartpay.demo',
      mobile: '9811122244',
      smartPayId: 'support@smartpay',
      upiStyleId: 'support@spay',
      role: ROLES.SUPPORT_AGENT,
      isVerified: true,
      initialBalance: 5000,
    },
    {
      fullName: 'Karan Moderator',
      email: 'moderator@smartpay.demo',
      mobile: '9811122255',
      smartPayId: 'moderator@smartpay',
      upiStyleId: 'moderator@spay',
      role: ROLES.MODERATOR,
      isVerified: true,
      initialBalance: 5000,
    },
    {
      fullName: 'Vikram Admin',
      email: 'admin@smartpay.demo',
      mobile: '9811122266',
      smartPayId: 'admin@smartpay',
      upiStyleId: 'admin@spay',
      role: ROLES.ADMIN,
      isVerified: true,
      initialBalance: 10000,
    },
  ];

  const createdUsers = {};
  const createdWallets = {};

  for (const spec of usersSpec) {
    const user = await User.create({
      fullName: spec.fullName,
      email: spec.email,
      mobile: spec.mobile,
      smartPayId: spec.smartPayId,
      upiStyleId: spec.upiStyleId,
      role: spec.role,
      passwordHash,
      transactionPinHash: null,
      hasTransactionPin: false,
      isVerified: spec.isVerified,
      isHighRiskFlagged: Boolean(spec.isHighRiskFlagged),
      riskNotes: spec.riskNotes || '',
    });
    createdUsers[spec.email] = user;

    const wallet = await Wallet.create({
      userId: user._id,
      balance: spec.initialBalance,
      currency: 'INR',
      status: 'ACTIVE',
    });
    createdWallets[spec.email] = wallet;

    await NotificationPreference.create({ userId: user._id });

    syncUserAndWalletToSqlite({
      mongoId: user._id,
      fullName: user.fullName,
      email: user.email,
      mobile: user.mobile,
      smartPayId: user.smartPayId,
      role: user.role,
      balance: wallet.balance,
      currency: wallet.currency,
    });
  }

  const aarav = createdUsers['aarav@smartpay.demo'];
  const priya = createdUsers['priya@smartpay.demo'];
  const rahul = createdUsers['rahul@smartpay.demo'];
  const merchantUser = createdUsers['merchant@smartpay.demo'];
  const suspiciousUser = createdUsers['scamalert@smartpay.demo'];

  await LinkedBankAccount.insertMany([
    {
      userId: aarav._id,
      bankName: 'State Bank of India',
      ifscCode: 'SBIN0001024',
      accountLast4: '4821',
      accountHolderName: aarav.fullName,
      simulatedBankBalance: 38450,
      isPrimary: true,
      isSimulated: true,
    },
    {
      userId: priya._id,
      bankName: 'HDFC Bank',
      ifscCode: 'HDFC0002088',
      accountLast4: '7193',
      accountHolderName: priya.fullName,
      simulatedBankBalance: 27900,
      isPrimary: true,
      isSimulated: true,
    },
  ]);

  // Create verified Merchant & Verification Record
  const freshMart = await Merchant.create({
    userId: merchantUser._id,
    businessName: 'FreshMart Organics Pvt Ltd',
    category: 'GROCERY_RETAIL',
    merchantCode: 'MRC-FRESHMART-01',
    smartPayId: 'freshmart@smartpay',
    qrDestinationId: 'QR-DEST-FRESHMART-001',
    verificationStatus: MERCHANT_VERIFICATION_STATUSES.VERIFIED,
    registrationNumber: 'REG-2026-FM-8821',
    address: 'MG Road, Bengaluru',
    website: 'https://freshmart.smartpay.demo',
    totalSimulatedSales: 48500,
    totalTransactionsCount: 42,
  });

  await MerchantVerification.create({
    merchantId: freshMart._id,
    userId: merchantUser._id,
    businessRegDocRef: 'DOC-FM-9921-VERIFIED',
    taxId: 'GSTIN-29DEMO1234F1Z5',
    notes: 'Verified organic grocery merchant for QR Shield demo.',
    status: MERCHANT_VERIFICATION_STATUSES.VERIFIED,
    reviewerId: createdUsers['admin@smartpay.demo']._id,
    reviewNotes: 'All simulated merchant records verified.',
    reviewedAt: new Date(),
  });

  // Saved Beneficiaries for Aarav
  await Beneficiary.insertMany([
    {
      userId: aarav._id,
      beneficiaryUserId: priya._id,
      name: priya.fullName,
      smartPayId: priya.smartPayId,
      mobile: priya.mobile,
      upiStyleId: priya.upiStyleId,
      nickname: 'Priya',
      isTrusted: true,
      isFavorite: true,
    },
    {
      userId: aarav._id,
      beneficiaryUserId: rahul._id,
      name: rahul.fullName,
      smartPayId: rahul.smartPayId,
      mobile: rahul.mobile,
      upiStyleId: rahul.upiStyleId,
      nickname: 'Rahul',
      isTrusted: true,
      isFavorite: false,
    },
  ]);

  // Known Fraud / Risk Intelligence Records
  await KnownRiskIdentifier.insertMany([
    {
      identifier: 'scamalert0001@smartpay',
      riskLevel: RISK_LEVELS.HIGH_RISK,
      reason: 'Flagged in simulated fraud intelligence for lottery/refund impersonation scams.',
      reportCount: 7,
      isBlocked: true,
    },
    {
      identifier: 'fastcash99@spay',
      riskLevel: RISK_LEVELS.HIGH_RISK,
      reason: 'Multiple verified suspicious transfer reports linked to phishing.',
      reportCount: 5,
      isBlocked: true,
    },
    {
      identifier: '9999900001',
      riskLevel: RISK_LEVELS.HIGH_RISK,
      reason: 'High-risk phone identifier associated with advance-fee fraud reports.',
      reportCount: 6,
      isBlocked: true,
    },
    {
      identifier: 'qr-fake-merchant-999',
      riskLevel: RISK_LEVELS.HIGH_RISK,
      reason: 'Reported swapped QR sticker destination.',
      reportCount: 4,
      isBlocked: true,
    },
    {
      identifier: 'unverified.seller@spay',
      riskLevel: RISK_LEVELS.MEDIUM_RISK,
      reason: 'New unverified identifier with 1 pending user inquiry.',
      reportCount: 1,
      isBlocked: false,
    },
  ]);

  await FraudReport.create({
    reportRef: generateReference('FRD'),
    reporterUserId: priya._id,
    targetUserId: suspiciousUser._id,
    targetIdentifier: suspiciousUser.smartPayId,
    category: 'SCAM_IMPERSONATION',
    description: 'Requested advance fee claiming simulated cashback reward.',
    status: FRAUD_REPORT_STATUSES.VERIFIED_RISK,
    moderatorId: createdUsers['moderator@smartpay.demo']._id,
    moderatorNotes: 'Verified pattern matching multiple reports.',
    resolvedAt: new Date(),
  });

  // Sample Transactions + Ledger Entries for Aarav
  const now = new Date();
  const daysAgo = (d) => new Date(now.getTime() - d * 86400000);

  const sampleTxns = [
    {
      referenceId: generateReference('TXN'),
      userId: aarav._id,
      counterpartyUserId: null,
      type: TRANSACTION_TYPES.ADD_MONEY,
      category: TRANSACTION_CATEGORIES.WALLET_TOPUP,
      direction: 'CREDIT',
      amount: 30000,
      status: TRANSACTION_STATUSES.SUCCESS,
      description: 'Simulated Wallet Top-up via Mock Bank',
      recipientIdentifier: aarav.smartPayId,
      recipientName: 'Aarav Sharma (Self)',
      createdAt: daysAgo(18),
    },
    {
      referenceId: generateReference('TXN'),
      userId: aarav._id,
      counterpartyUserId: priya._id,
      type: TRANSACTION_TYPES.P2P_TRANSFER,
      category: TRANSACTION_CATEGORIES.TRANSFER,
      direction: 'DEBIT',
      amount: 1500,
      status: TRANSACTION_STATUSES.SUCCESS,
      description: 'Dinner split',
      recipientIdentifier: priya.smartPayId,
      recipientName: 'Priya Patel',
      createdAt: daysAgo(12),
    },
    {
      referenceId: generateReference('TXN'),
      userId: aarav._id,
      counterpartyUserId: merchantUser._id,
      type: TRANSACTION_TYPES.MERCHANT_PAYMENT,
      category: TRANSACTION_CATEGORIES.FOOD,
      direction: 'DEBIT',
      amount: 850,
      status: TRANSACTION_STATUSES.SUCCESS,
      description: 'Organic groceries - FreshMart',
      recipientIdentifier: freshMart.smartPayId,
      recipientName: freshMart.businessName,
      createdAt: daysAgo(9),
    },
    {
      referenceId: generateReference('TXN'),
      userId: aarav._id,
      type: TRANSACTION_TYPES.RECHARGE,
      category: TRANSACTION_CATEGORIES.RECHARGE,
      direction: 'DEBIT',
      amount: 299,
      status: TRANSACTION_STATUSES.SUCCESS,
      description: 'AirtelWave Prepaid 28D Unlimited',
      recipientIdentifier: '9876543210',
      recipientName: 'AirtelWave Telecom',
      createdAt: daysAgo(7),
    },
    {
      referenceId: generateReference('TXN'),
      userId: aarav._id,
      type: TRANSACTION_TYPES.BILL_PAYMENT,
      category: TRANSACTION_CATEGORIES.UTILITIES,
      direction: 'DEBIT',
      amount: 1420,
      status: TRANSACTION_STATUSES.SUCCESS,
      description: 'MetroGrid Electricity Bill',
      recipientIdentifier: 'EL-9920112',
      recipientName: 'MetroGrid Power',
      createdAt: daysAgo(5),
    },
    {
      referenceId: generateReference('TXN'),
      userId: aarav._id,
      type: TRANSACTION_TYPES.SUBSCRIPTION_RENEWAL,
      category: TRANSACTION_CATEGORIES.SUBSCRIPTION,
      direction: 'DEBIT',
      amount: 649,
      status: TRANSACTION_STATUSES.SUCCESS,
      description: 'StreamFlix HD Monthly Renewal',
      recipientIdentifier: 'streamflix@mock',
      recipientName: 'StreamFlix India',
      createdAt: daysAgo(3),
    },
    {
      referenceId: generateReference('TXN'),
      userId: aarav._id,
      type: TRANSACTION_TYPES.RECHARGE,
      category: TRANSACTION_CATEGORIES.RECHARGE,
      direction: 'DEBIT',
      amount: 499,
      status: TRANSACTION_STATUSES.FAILED,
      description: 'Mock DTH Plan Recharge (Simulated provider timeout)',
      recipientIdentifier: 'DTH-558291',
      recipientName: 'SkyView DTH',
      failureReason: 'Simulated provider gateway timeout; no funds deducted.',
      createdAt: daysAgo(2),
    },
    {
      referenceId: generateReference('TXN'),
      userId: aarav._id,
      counterpartyUserId: rahul._id,
      type: TRANSACTION_TYPES.P2P_TRANSFER,
      category: TRANSACTION_CATEGORIES.SHOPPING,
      direction: 'DEBIT',
      amount: 782,
      status: TRANSACTION_STATUSES.SUCCESS,
      description: 'Bookstore group order',
      recipientIdentifier: rahul.smartPayId,
      recipientName: 'Rahul Verma',
      createdAt: daysAgo(1),
    },
  ];

  const aaravWallet = createdWallets['aarav@smartpay.demo'];
  let runningBal = 0;
  for (const t of sampleTxns) {
    const txnDoc = await Transaction.create(t);
    if (t.status === TRANSACTION_STATUSES.SUCCESS) {
      const before = runningBal;
      const after = t.direction === 'CREDIT' ? before + t.amount : before - t.amount;
      runningBal = after;
      await LedgerEntry.create({
        entryRef: generateReference('LED'),
        transactionId: txnDoc._id,
        walletId: aaravWallet._id,
        userId: aarav._id,
        entryType: t.direction,
        amount: t.amount,
        balanceBefore: before,
        balanceAfter: after,
        description: t.description,
      });
    }
  }
  aaravWallet.balance = runningBal;
  await aaravWallet.save();

  syncUserAndWalletToSqlite({
    mongoId: aarav._id,
    fullName: aarav.fullName,
    email: aarav.email,
    mobile: aarav.mobile,
    smartPayId: aarav.smartPayId,
    role: aarav.role,
    balance: aaravWallet.balance,
    currency: aaravWallet.currency,
  });
  for (const t of sampleTxns) {
    recordSqlTransaction({
      referenceId: t.referenceId,
      userMongoId: aarav._id,
      amount: t.amount,
      direction: t.direction,
      category: t.category,
      status: t.status,
      recipientName: t.recipientName,
      description: t.description,
      createdAt: t.createdAt,
    });
  }

  // Subscriptions for Aarav (Signature Feature 1: Smart AutoPay)
  const sub1 = await Subscription.create({
    userId: aarav._id,
    name: 'StreamFlix Ultra HD',
    serviceProvider: 'StreamFlix India (Simulated)',
    category: 'STREAMING',
    amount: 649,
    billingFrequency: 'MONTHLY',
    nextRenewalDate: new Date(now.getTime() + 27 * 86400000),
    status: SUBSCRIPTION_STATUSES.ACTIVE,
    mandateStatus: MANDATE_STATUSES.AUTHORIZED,
    simulatedProviderRef: 'SIM-SUB-SF-101',
    lastPaymentStatus: 'SUCCESS',
    lastRenewalAt: daysAgo(3),
  });

  await Subscription.create({
    userId: aarav._id,
    name: 'CloudVault 2TB Storage',
    serviceProvider: 'CloudVault Inc (Simulated)',
    category: 'CLOUD_STORAGE',
    amount: 299,
    billingFrequency: 'MONTHLY',
    nextRenewalDate: new Date(now.getTime() + 4 * 86400000),
    status: SUBSCRIPTION_STATUSES.ACTIVE,
    mandateStatus: MANDATE_STATUSES.AUTHORIZED,
    simulatedProviderRef: 'SIM-SUB-CV-202',
    lastPaymentStatus: 'SUCCESS',
    lastRenewalAt: daysAgo(26),
  });

  await Subscription.create({
    userId: aarav._id,
    name: 'FitPulse Pro Gym Pass',
    serviceProvider: 'FitPulse Wellness (Simulated)',
    category: 'FITNESS',
    amount: 1299,
    billingFrequency: 'MONTHLY',
    nextRenewalDate: new Date(now.getTime() + 10 * 86400000),
    status: SUBSCRIPTION_STATUSES.PAUSE_PENDING,
    mandateStatus: MANDATE_STATUSES.PAUSED,
    simulatedProviderRef: 'SIM-SUB-FP-303',
    pauseRequestedAt: daysAgo(1),
    lastPaymentStatus: 'SUCCESS',
    providerNotes: 'Mandate paused; awaiting simulated provider confirmation for service pause.',
  });

  await SubscriptionPayment.create({
    subscriptionId: sub1._id,
    userId: aarav._id,
    amount: 649,
    status: 'SUCCESS',
    billingCycleDate: daysAgo(3),
    userDecision: 'KEEP_ACTIVE',
  });

  // Also seed sample AutoPay subscriptions for Priya and Rahul demo users
  await Subscription.insertMany([
    {
      userId: priya._id,
      name: 'MusicPlus HiFi Family',
      serviceProvider: 'MusicPlus India (Simulated)',
      category: 'STREAMING',
      amount: 179,
      billingFrequency: 'MONTHLY',
      nextRenewalDate: new Date(now.getTime() + 12 * 86400000),
      status: SUBSCRIPTION_STATUSES.ACTIVE,
      mandateStatus: MANDATE_STATUSES.AUTHORIZED,
      simulatedProviderRef: 'SIM-SUB-MP-401',
      lastPaymentStatus: 'SUCCESS',
      lastRenewalAt: daysAgo(18),
    },
    {
      userId: rahul._id,
      name: 'CloudVault 1TB Student',
      serviceProvider: 'CloudVault Inc (Simulated)',
      category: 'CLOUD_STORAGE',
      amount: 149,
      billingFrequency: 'MONTHLY',
      nextRenewalDate: new Date(now.getTime() + 9 * 86400000),
      status: SUBSCRIPTION_STATUSES.ACTIVE,
      mandateStatus: MANDATE_STATUSES.AUTHORIZED,
      simulatedProviderRef: 'SIM-SUB-CV-402',
      lastPaymentStatus: 'SUCCESS',
      lastRenewalAt: daysAgo(21),
    },
  ]);

  // Service Providers (All mandatory categories A-I)
  const providers = [
    // A. Mobile Prepaid
    { code: 'AIRTELWAVE', name: 'AirtelWave Telecom (Mock)', category: BILL_CATEGORIES.MOBILE_PREPAID, sampleCustomerFormat: '10-digit mobile number' },
    { code: 'JIOFLEX', name: 'JioFlex Wireless (Mock)', category: BILL_CATEGORIES.MOBILE_PREPAID, sampleCustomerFormat: '10-digit mobile number' },
    { code: 'VICONNECT', name: 'ViConnect Mobile (Mock)', category: BILL_CATEGORIES.MOBILE_PREPAID, sampleCustomerFormat: '10-digit mobile number' },
    // B. DTH
    { code: 'SKYVIEW_DTH', name: 'SkyView DTH (Mock)', category: BILL_CATEGORIES.DTH, sampleCustomerFormat: '10-digit Customer ID' },
    { code: 'SUNBEAM_DTH', name: 'SunBeam Digital TV (Mock)', category: BILL_CATEGORIES.DTH, sampleCustomerFormat: '11-digit Subscriber ID' },
    // C. Electricity
    { code: 'METROGRID_ELEC', name: 'MetroGrid Power Corp (Mock)', category: BILL_CATEGORIES.ELECTRICITY, sampleCustomerFormat: 'EL-XXXXXXX' },
    { code: 'STATEPOWER_ELEC', name: 'StatePower Distribution (Mock)', category: BILL_CATEGORIES.ELECTRICITY, sampleCustomerFormat: 'Consumer No. 8-12 digits' },
    // D. Water
    { code: 'AQUACARE_WATER', name: 'AquaCare Municipal Water (Mock)', category: BILL_CATEGORIES.WATER, sampleCustomerFormat: 'WTR-XXXXXX' },
    { code: 'CITYWATER_BOARD', name: 'City Water Supply Board (Mock)', category: BILL_CATEGORIES.WATER, sampleCustomerFormat: 'Account No.' },
    // E. Broadband
    { code: 'FIBERNET_BB', name: 'FiberNet GigaBroadband (Mock)', category: BILL_CATEGORIES.BROADBAND, sampleCustomerFormat: 'FB-XXXXXX' },
    { code: 'SPEEDLINK_BB', name: 'SpeedLink Wi-Fi (Mock)', category: BILL_CATEGORIES.BROADBAND, sampleCustomerFormat: 'Account ID' },
    // F. Gas
    { code: 'INDANE_LPG_MOCK', name: 'BharatFlame LPG Booking (Mock)', category: BILL_CATEGORIES.GAS_LPG, sampleCustomerFormat: 'LPG Consumer ID' },
    { code: 'CITYGAS_PIPE', name: 'CityPiped Natural Gas (Mock)', category: BILL_CATEGORIES.GAS_PIPELINE, sampleCustomerFormat: 'PNG-XXXXXX' },
    // G. FASTag
    { code: 'SMARTTAG_FASTAG', name: 'SmartTag Highway Toll (Mock)', category: BILL_CATEGORIES.FASTAG, sampleCustomerFormat: 'Vehicle Reg (e.g. KA01AB1234)' },
    { code: 'NETC_DEMO_TAG', name: 'HighwayExpress FASTag (Mock)', category: BILL_CATEGORIES.FASTAG, sampleCustomerFormat: 'Vehicle Reg Number' },
    // H. Education
    { code: 'GLOBAL_TECH_UNIV', name: 'Global Tech University (Mock)', category: BILL_CATEGORIES.EDUCATION, sampleCustomerFormat: 'Student Roll ID' },
    { code: 'NATIONAL_PUBLIC_SCH', name: 'National Public Academy (Mock)', category: BILL_CATEGORIES.EDUCATION, sampleCustomerFormat: 'Admission ID' },
    // I. Insurance & Loan
    { code: 'SHIELDLIFE_INS', name: 'ShieldLife Insurance (Mock)', category: BILL_CATEGORIES.INSURANCE, sampleCustomerFormat: 'Policy No.' },
    { code: 'FLEXFIN_LOAN', name: 'FlexFin EMI Repayment (Mock)', category: BILL_CATEGORIES.LOAN_REPAYMENT, sampleCustomerFormat: 'Loan Account No.' },
  ];
  await ServiceProvider.insertMany(providers);

  // Recharge Plans
  await RechargePlan.insertMany([
    {
      providerCode: 'AIRTELWAVE',
      category: BILL_CATEGORIES.MOBILE_PREPAID,
      planCode: 'AW-299',
      title: 'True Unlimited 5G Pack',
      amount: 299,
      validityDays: 28,
      dataAllowance: '1.5 GB/day',
      voiceBenefits: 'Unlimited Calls',
      smsBenefits: '100 SMS/day',
      isPopular: true,
      description: 'Best-selling monthly prepaid plan.',
    },
    {
      providerCode: 'AIRTELWAVE',
      category: BILL_CATEGORIES.MOBILE_PREPAID,
      planCode: 'AW-719',
      title: 'Quarterly Value 84D',
      amount: 719,
      validityDays: 84,
      dataAllowance: '2 GB/day',
      voiceBenefits: 'Unlimited Calls',
      smsBenefits: '100 SMS/day',
      isPopular: true,
      description: '84 days high-data value pack.',
    },
    {
      providerCode: 'JIOFLEX',
      category: BILL_CATEGORIES.MOBILE_PREPAID,
      planCode: 'JF-249',
      title: 'Smart 28D Starter',
      amount: 249,
      validityDays: 28,
      dataAllowance: '1 GB/day',
      voiceBenefits: 'Unlimited Calls',
      smsBenefits: '100 SMS/day',
      isPopular: true,
    },
    {
      providerCode: 'JIOFLEX',
      category: BILL_CATEGORIES.MOBILE_PREPAID,
      planCode: 'JF-899',
      title: 'Super 90D Max',
      amount: 899,
      validityDays: 90,
      dataAllowance: '2.5 GB/day + 20GB Extra',
      voiceBenefits: 'Unlimited Calls',
      smsBenefits: '100 SMS/day',
      isPopular: false,
    },
    {
      providerCode: 'VICONNECT',
      category: BILL_CATEGORIES.MOBILE_PREPAID,
      planCode: 'VC-319',
      title: 'Weekend Rollover 30D',
      amount: 319,
      validityDays: 30,
      dataAllowance: '2 GB/day',
      voiceBenefits: 'Unlimited Calls',
      smsBenefits: '100 SMS/day',
      isPopular: true,
    },
    {
      providerCode: 'SKYVIEW_DTH',
      category: BILL_CATEGORIES.DTH,
      planCode: 'SV-350',
      title: 'Family HD Entertainment',
      amount: 350,
      validityDays: 30,
      dataAllowance: '140+ HD Channels',
      voiceBenefits: 'N/A',
      smsBenefits: 'N/A',
      isPopular: true,
    },
    {
      providerCode: 'SUNBEAM_DTH',
      category: BILL_CATEGORIES.DTH,
      planCode: 'SB-260',
      title: 'Regional + Sports Pack',
      amount: 260,
      validityDays: 30,
      dataAllowance: '110 Channels',
      voiceBenefits: 'N/A',
      smsBenefits: 'N/A',
      isPopular: true,
    },
    {
      providerCode: 'SMARTTAG_FASTAG',
      category: BILL_CATEGORIES.FASTAG,
      planCode: 'FT-500',
      title: 'Highway Top-up ₹500',
      amount: 500,
      validityDays: 365,
      dataAllowance: 'Toll Wallet Credit',
      voiceBenefits: 'N/A',
      smsBenefits: 'SMS Toll Alerts',
      isPopular: true,
    },
  ]);

  // Saved Billers & Upcoming Due Bills for Aarav
  await SavedBiller.insertMany([
    {
      userId: aarav._id,
      category: BILL_CATEGORIES.ELECTRICITY,
      providerCode: 'METROGRID_ELEC',
      providerName: 'MetroGrid Power Corp (Mock)',
      customerNumber: 'EL-9920112',
      nickname: 'Home Electricity',
      isFavorite: true,
    },
    {
      userId: aarav._id,
      category: BILL_CATEGORIES.BROADBAND,
      providerCode: 'FIBERNET_BB',
      providerName: 'FiberNet GigaBroadband (Mock)',
      customerNumber: 'FB-441209',
      nickname: 'Home Fiber Wi-Fi',
      isFavorite: true,
    },
  ]);

  await BillPayment.insertMany([
    {
      userId: aarav._id,
      category: BILL_CATEGORIES.ELECTRICITY,
      providerCode: 'METROGRID_ELEC',
      providerName: 'MetroGrid Power Corp (Mock)',
      consumerNumber: 'EL-9920112',
      billNumber: 'BILL-MG-2026-12',
      amount: 1680,
      dueDate: new Date(now.getTime() + 3 * 86400000),
      status: 'DUE',
      billDetails: { unitsConsumed: '248 kWh', billingPeriod: 'Nov 2026' },
    },
    {
      userId: aarav._id,
      category: BILL_CATEGORIES.BROADBAND,
      providerCode: 'FIBERNET_BB',
      providerName: 'FiberNet GigaBroadband (Mock)',
      consumerNumber: 'FB-441209',
      billNumber: 'BILL-FB-2026-12',
      amount: 999,
      dueDate: new Date(now.getTime() + 5 * 86400000),
      status: 'DUE',
      billDetails: { plan: '300 Mbps Unlimited', billingPeriod: 'Dec 2026' },
    },
    {
      userId: aarav._id,
      category: BILL_CATEGORIES.WATER,
      providerCode: 'AQUACARE_WATER',
      providerName: 'AquaCare Municipal Water (Mock)',
      consumerNumber: 'WTR-110293',
      billNumber: 'BILL-AQ-2026-12',
      amount: 420,
      dueDate: new Date(now.getTime() + 7 * 86400000),
      status: 'DUE',
      billDetails: { billingPeriod: 'Nov 2026' },
    },
  ]);

  // Monthly Budgets for Aarav
  const monthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  await Budget.insertMany([
    { userId: aarav._id, month: monthStr, category: 'OVERALL', limitAmount: 15000, alertThresholdPercent: 80 },
    { userId: aarav._id, month: monthStr, category: TRANSACTION_CATEGORIES.FOOD, limitAmount: 4000, alertThresholdPercent: 80 },
    { userId: aarav._id, month: monthStr, category: TRANSACTION_CATEGORIES.UTILITIES, limitAmount: 3500, alertThresholdPercent: 80 },
  ]);

  // Sample Notifications for Aarav
  await Notification.insertMany([
    {
      userId: aarav._id,
      type: 'BILL_DUE_REMINDER',
      category: NOTIFICATION_CATEGORIES.RECHARGE_BILL,
      title: 'Electricity Bill Due Soon',
      message: 'Your simulated MetroGrid Power bill of ₹1,680 (EL-9920112) is due in 3 days.',
      relatedEntityType: 'BILL',
      actionUrl: '/recharge-bills',
      isRead: false,
    },
    {
      userId: aarav._id,
      type: 'SUBSCRIPTION_PAUSE_PENDING',
      category: NOTIFICATION_CATEGORIES.SUBSCRIPTION,
      title: 'Pause Requested: FitPulse Pro Gym Pass',
      message: 'AutoPay mandate paused. Awaiting simulated provider confirmation to confirm service pause.',
      relatedEntityType: 'SUBSCRIPTION',
      actionUrl: '/autopay',
      isRead: false,
    },
    {
      userId: aarav._id,
      type: 'PAYMENT_SENT',
      category: NOTIFICATION_CATEGORIES.PAYMENT,
      title: 'Payment Successful',
      message: 'Your simulated payment of ₹1,500 to Priya Patel was completed successfully.',
      relatedEntityType: 'TRANSACTION',
      actionUrl: '/transactions',
      isRead: true,
    },
  ]);

  // Admin-editable Notification Templates
  await NotificationTemplate.insertMany([
    {
      key: 'PAYMENT_SENT',
      category: NOTIFICATION_CATEGORIES.PAYMENT,
      titleTemplate: 'Payment Successful',
      bodyTemplate: 'Your simulated payment of ₹{{amount}} to {{recipient}} was completed successfully.',
    },
    {
      key: 'HIGH_RISK_WARNING',
      category: NOTIFICATION_CATEGORIES.SECURITY,
      titleTemplate: 'High-Risk Recipient Warning',
      bodyTemplate: 'Warning: {{recipient}} has high-risk indicators. Review the warning before proceeding.',
    },
    {
      key: 'SUBSCRIPTION_RENEWAL_UPCOMING',
      category: NOTIFICATION_CATEGORIES.SUBSCRIPTION,
      titleTemplate: 'Upcoming AutoPay Renewal',
      bodyTemplate: 'Your subscription {{name}} (₹{{amount}}) is scheduled to renew on {{date}}.',
    },
  ]);

  // Sample Promotional Advertisements (5 active placements + 1 expired sample for Admin CTR review)
  const adNow = new Date();
  const adIn30Days = new Date(adNow.getTime() + 30 * 24 * 60 * 60 * 1000);
  const adIn45Days = new Date(adNow.getTime() + 45 * 24 * 60 * 60 * 1000);
  const adTwoDaysAgo = new Date(adNow.getTime() - 2 * 24 * 60 * 60 * 1000);
  const adThirtyDaysAgo = new Date(adNow.getTime() - 30 * 24 * 60 * 60 * 1000);
  const adminId = createdUsers['admin@smartpay.demo']._id;

  await Advertisement.insertMany([
    {
      title: 'Zero-Fee Simulated Transfers & Smart AutoPay',
      description: 'Sample campaign: Manage recurring utility schedules and verified transfers cleanly from one dashboard.',
      advertiserName: 'SmartPay Product Showcase',
      placement: AD_PLACEMENTS.HOMEPAGE_BANNER,
      targetPage: '/',
      callToActionText: 'Manage AutoPay',
      destinationUrl: '/autopay',
      startDate: adTwoDaysAgo,
      endDate: adIn45Days,
      status: AD_STATUSES.ACTIVE,
      priority: 95,
      targetAudience: AD_AUDIENCES.ALL,
      gradientTheme: AD_GRADIENTS.INDIGO_TEAL,
      isSample: true,
      impressionCount: 24,
      clickCount: 6,
      createdBy: adminId,
    },
    {
      title: 'Mobile Prepaid, DTH & Utility Plan Hub',
      description: 'Sample offer: Compare 5G data packs, browse DTH bundles, and enable timely bill due reminders.',
      advertiserName: 'SmartBill Hub (Sample)',
      placement: AD_PLACEMENTS.RECHARGE_BILL_OFFERS,
      targetPage: '/recharge-bills',
      callToActionText: 'Explore Plans',
      destinationUrl: '/recharge-bills?tab=MOBILE_PREPAID',
      startDate: adTwoDaysAgo,
      endDate: adIn30Days,
      status: AD_STATUSES.ACTIVE,
      priority: 90,
      targetAudience: AD_AUDIENCES.ALL,
      gradientTheme: AD_GRADIENTS.ROYAL_BLUE,
      isSample: true,
      impressionCount: 19,
      clickCount: 4,
      createdBy: adminId,
    },
    {
      title: 'Share Your SmartPay ID & Referral Demo',
      description: 'Sample rewards promo: Invite friends to test instant simulated transfers and split bills together safely.',
      advertiserName: 'SmartPay Community (Sample)',
      placement: AD_PLACEMENTS.REWARDS_REFERRAL,
      targetPage: '/profile',
      callToActionText: 'View SmartPay ID',
      destinationUrl: '/profile',
      startDate: adTwoDaysAgo,
      endDate: adIn30Days,
      status: AD_STATUSES.ACTIVE,
      priority: 85,
      targetAudience: AD_AUDIENCES.ALL,
      gradientTheme: AD_GRADIENTS.EMERALD_TEAL,
      isSample: true,
      impressionCount: 15,
      clickCount: 3,
      createdBy: adminId,
    },
    {
      title: 'FreshMart Organics Verified Merchant Showcase',
      description: 'Sample merchant highlight: Verify official store QR codes with QR Shield before confirming checkouts.',
      advertiserName: 'FreshMart Organics (Sample Merchant)',
      placement: AD_PLACEMENTS.MERCHANT_OFFERS,
      targetPage: '/scan-pay',
      callToActionText: 'Open QR Shield',
      destinationUrl: '/scan-pay',
      startDate: adTwoDaysAgo,
      endDate: adIn30Days,
      status: AD_STATUSES.ACTIVE,
      priority: 80,
      targetAudience: AD_AUDIENCES.ALL,
      gradientTheme: AD_GRADIENTS.AMBER_CORAL,
      isSample: true,
      impressionCount: 22,
      clickCount: 5,
      createdBy: adminId,
    },
    {
      title: 'Highway FASTag & Broadband Partner Hub',
      description: 'Sample partner spotlight: Connect supported broadband and highway toll accounts under approved partner services.',
      advertiserName: 'SmartPay Partners (Sample)',
      placement: AD_PLACEMENTS.PARTNER_SERVICES,
      targetPage: '/recharge-bills',
      callToActionText: 'View FASTag',
      destinationUrl: '/recharge-bills?tab=FASTAG',
      startDate: adTwoDaysAgo,
      endDate: adIn30Days,
      status: AD_STATUSES.ACTIVE,
      priority: 75,
      targetAudience: AD_AUDIENCES.ALL,
      gradientTheme: AD_GRADIENTS.SLATE_INDIGO,
      isSample: true,
      impressionCount: 14,
      clickCount: 2,
      createdBy: adminId,
    },
    {
      title: 'Seasonal Utility Drive (Expired Sample)',
      description: 'Expired sample campaign retained solely for Admin Dashboard reporting and archive verification.',
      advertiserName: 'CityGrid Power (Sample)',
      placement: AD_PLACEMENTS.RECHARGE_BILL_OFFERS,
      targetPage: '/recharge-bills',
      callToActionText: 'View Utility Hub',
      destinationUrl: '/recharge-bills?tab=ELECTRICITY',
      startDate: adThirtyDaysAgo,
      endDate: adTwoDaysAgo,
      status: AD_STATUSES.EXPIRED,
      priority: 50,
      targetAudience: AD_AUDIENCES.ALL,
      gradientTheme: AD_GRADIENTS.INDIGO_TEAL,
      isSample: true,
      impressionCount: 120,
      clickCount: 15,
      createdBy: adminId,
    },
  ]);

  return {
    skipped: false,
    message: 'SmartPay demo database seeded successfully.',
    demoPassword: DEMO_PASSWORD,
  };
}

module.exports = { seedDatabase, DEMO_PASSWORD };
