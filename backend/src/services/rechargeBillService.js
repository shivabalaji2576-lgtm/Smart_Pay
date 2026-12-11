const {
  ServiceProvider,
  RechargePlan,
  SavedBiller,
  RechargeTransaction,
  BillPayment,
} = require('../models/RechargeAndBill');
const { Transaction } = require('../models/Transaction');
const { withOptionalTransaction } = require('../config/db');
const {
  BILL_CATEGORIES,
  TRANSACTION_TYPES,
  TRANSACTION_CATEGORIES,
  TRANSACTION_STATUSES,
  NOTIFICATION_CATEGORIES,
} = require('../constants');
const ApiError = require('../utils/ApiError');
const { generateReference, formatMoney } = require('../utils/helpers');
const { debitWalletWithLedger } = require('./walletService');
const { verifyUserTransactionPin } = require('./pinService');
const { createAndDispatchNotification } = require('./notificationService');
const { logAudit } = require('./auditService');

function validateCustomerIdentifier(category, customerNumber) {
  const val = String(customerNumber || '').trim();
  if (!val || val.length < 4) {
    throw new ApiError(400, 'Valid customer / consumer number is required.', 'INVALID_CUSTOMER_ID');
  }
  if (category === BILL_CATEGORIES.MOBILE_PREPAID && !/^[6-9]\d{9}$/.test(val)) {
    throw new ApiError(400, 'Mobile prepaid recharge requires a valid 10-digit mobile number.', 'INVALID_CUSTOMER_ID');
  }
  if (category === BILL_CATEGORIES.DTH && !/^[A-Za-z0-9-]{6,16}$/.test(val)) {
    throw new ApiError(400, 'DTH recharge requires a valid 6-16 character Customer ID.', 'INVALID_CUSTOMER_ID');
  }
  return val;
}

function mapCategoryToTransactionCategory(billCategory) {
  if (billCategory === BILL_CATEGORIES.FASTAG) return TRANSACTION_CATEGORIES.FASTAG;
  if (billCategory === BILL_CATEGORIES.EDUCATION) return TRANSACTION_CATEGORIES.EDUCATION;
  if (billCategory === BILL_CATEGORIES.INSURANCE) return TRANSACTION_CATEGORIES.INSURANCE;
  if (billCategory === BILL_CATEGORIES.LOAN_REPAYMENT) return TRANSACTION_CATEGORIES.LOAN;
  if ([BILL_CATEGORIES.MOBILE_PREPAID, BILL_CATEGORIES.DTH].includes(billCategory)) {
    return TRANSACTION_CATEGORIES.RECHARGE;
  }
  return TRANSACTION_CATEGORIES.UTILITIES;
}

async function submitRecharge({
  user,
  category,
  providerCode,
  customerNumber,
  planId = null,
  amount,
  idempotencyKey,
  simulateFailure = false,
  saveBiller = false,
  transactionPin,
}) {
  const validCustomer = validateCustomerIdentifier(category, customerNumber);
  const provider = await ServiceProvider.findOne({ code: providerCode.toUpperCase(), isActive: true });
  if (!provider) {
    throw new ApiError(404, 'Selected mock service provider not found or inactive.', 'PROVIDER_NOT_FOUND');
  }

  let plan = null;
  let finalAmount = formatMoney(amount);
  let planSummary = 'Custom Simulated Recharge';

  if (planId) {
    plan = await RechargePlan.findById(planId);
    if (!plan) throw new ApiError(404, 'Selected recharge plan not found.', 'PLAN_NOT_FOUND');
    finalAmount = plan.amount;
    planSummary = `${plan.title} (${plan.validityDays}d, ${plan.dataAllowance})`;
  }

  if (!Number.isFinite(finalAmount) || finalAmount <= 0) {
    throw new ApiError(400, 'Recharge amount must be greater than zero.', 'INVALID_AMOUNT');
  }

  if (idempotencyKey) {
    const existingTxn = await Transaction.findOne({ userId: user._id, idempotencyKey });
    if (existingTxn) {
      const existingRecharge = await RechargeTransaction.findOne({ transactionId: existingTxn._id });
      return { deduplicated: true, transaction: existingTxn, recharge: existingRecharge };
    }
  }

  await verifyUserTransactionPin({
    userId: user._id,
    pin: transactionPin,
    required: false,
    actionType: 'RECHARGE_PIN_FAILED',
    targetType: 'RechargeTransaction',
  });

  if (simulateFailure) {
    const failedTxn = await Transaction.create({
      referenceId: generateReference('TXN'),
      ...(idempotencyKey ? { idempotencyKey } : {}),
      userId: user._id,
      type: TRANSACTION_TYPES.RECHARGE,
      category: mapCategoryToTransactionCategory(category),
      direction: 'DEBIT',
      amount: finalAmount,
      status: TRANSACTION_STATUSES.FAILED,
      description: `${provider.name} - ${planSummary}`,
      recipientIdentifier: validCustomer,
      recipientName: provider.name,
      failureReason: 'Simulated telecom/operator gateway failure; no funds deducted.',
    });

    const failedRecharge = await RechargeTransaction.create({
      userId: user._id,
      transactionId: failedTxn._id,
      category,
      providerCode: provider.code,
      providerName: provider.name,
      customerNumber: validCustomer,
      planId: plan?._id || null,
      planSummary,
      amount: finalAmount,
      status: 'FAILED',
      failureReason: failedTxn.failureReason,
    });

    await createAndDispatchNotification({
      userId: user._id,
      type: 'RECHARGE_FAILED',
      category: NOTIFICATION_CATEGORIES.RECHARGE_BILL,
      title: `${category.replace('_', ' ')} Recharge Failed`,
      message: `Your simulated ₹${finalAmount} recharge for ${validCustomer} (${provider.name}) failed. No funds were deducted.`,
      relatedEntityId: failedTxn._id,
      relatedEntityType: 'RECHARGE',
      actionUrl: '/recharge-bills',
    });

    return { deduplicated: false, failed: true, transaction: failedTxn, recharge: failedRecharge };
  }

  const result = await withOptionalTransaction(async (session) => {
    const debit = await debitWalletWithLedger({
      userId: user._id,
      amount: finalAmount,
      type: TRANSACTION_TYPES.RECHARGE,
      category: mapCategoryToTransactionCategory(category),
      description: `${provider.name} Recharge (${validCustomer}) - ${planSummary}`,
      recipientIdentifier: validCustomer,
      recipientName: provider.name,
      idempotencyKey,
      metadata: { category, providerCode: provider.code, planSummary, simulated: true },
      session,
    });

    const [recharge] = await RechargeTransaction.create(
      [
        {
          userId: user._id,
          transactionId: debit.transaction._id,
          category,
          providerCode: provider.code,
          providerName: provider.name,
          customerNumber: validCustomer,
          planId: plan?._id || null,
          planSummary,
          amount: finalAmount,
          status: 'SUCCESS',
        },
      ],
      { session }
    );

    return { transaction: debit.transaction, recharge, wallet: debit.wallet };
  });

  if (saveBiller) {
    await SavedBiller.findOneAndUpdate(
      { userId: user._id, category, providerCode: provider.code, customerNumber: validCustomer },
      { providerName: provider.name, lastUsedAt: new Date() },
      { upsert: true }
    );
  }

  await createAndDispatchNotification({
    userId: user._id,
    type: 'RECHARGE_SUCCESS',
    category: NOTIFICATION_CATEGORIES.RECHARGE_BILL,
    title: 'Simulated Recharge Successful',
    message: `Simulated ₹${finalAmount} recharge via ${provider.name} for ${validCustomer} completed.`,
    relatedEntityId: result.transaction._id,
    relatedEntityType: 'RECHARGE',
    actionUrl: '/recharge-bills',
  });

  await logAudit({
    actorId: user._id,
    actorRole: user.role,
    action: 'SIMULATED_RECHARGE',
    targetType: 'RechargeTransaction',
    targetId: result.recharge._id,
    metadata: { category, providerCode: provider.code, amount: finalAmount },
  });

  return { deduplicated: false, ...result };
}

async function fetchSimulatedBill({ userId, category, providerCode, consumerNumber }) {
  const validConsumer = validateCustomerIdentifier(category, consumerNumber);
  const provider = await ServiceProvider.findOne({ code: providerCode.toUpperCase(), isActive: true });
  if (!provider) {
    throw new ApiError(404, 'Service provider not found.', 'PROVIDER_NOT_FOUND');
  }

  // Check if user already has a DUE bill for this consumer
  let bill = await BillPayment.findOne({
    userId,
    category,
    providerCode: provider.code,
    consumerNumber: validConsumer,
    status: { $in: ['DUE', 'OVERDUE'] },
  });

  if (!bill) {
    // Generate deterministic simulated bill amount from consumer number hash
    const sumChars = validConsumer.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
    const simulatedAmount = 350 + (sumChars % 2400);
    bill = await BillPayment.create({
      userId,
      category,
      providerCode: provider.code,
      providerName: provider.name,
      consumerNumber: validConsumer,
      billNumber: generateReference('BILL'),
      amount: simulatedAmount,
      dueDate: new Date(Date.now() + 5 * 86400000),
      status: 'DUE',
      billDetails: {
        billingCycle: 'Current Month (Simulated)',
        consumerId: validConsumer,
        provider: provider.name,
        disclaimer: 'Simulated bill generated for SmartPay portfolio prototype.',
      },
    });
  }

  return bill;
}

async function payBill({
  user,
  billId = null,
  category,
  providerCode,
  consumerNumber,
  amount,
  idempotencyKey,
  billDetails = {},
  saveBiller = false,
  transactionPin,
}) {
  if (idempotencyKey) {
    const existingTxn = await Transaction.findOne({ userId: user._id, idempotencyKey });
    if (existingTxn) {
      const existingBill = await BillPayment.findOne({ transactionId: existingTxn._id });
      return { deduplicated: true, transaction: existingTxn, bill: existingBill };
    }
  }

  let bill = null;
  if (billId) {
    bill = await BillPayment.findOne({ _id: billId, userId: user._id });
    if (!bill) throw new ApiError(404, 'Bill record not found.', 'BILL_NOT_FOUND');
    if (bill.status === 'PAID') {
      throw new ApiError(400, 'This simulated bill has already been paid.', 'BILL_ALREADY_PAID');
    }
    category = bill.category;
    providerCode = bill.providerCode;
    consumerNumber = bill.consumerNumber;
    amount = bill.amount;
  }

  const validConsumer = validateCustomerIdentifier(category, consumerNumber);
  const provider = await ServiceProvider.findOne({ code: providerCode.toUpperCase(), isActive: true });
  if (!provider) throw new ApiError(404, 'Bill provider not found.', 'PROVIDER_NOT_FOUND');

  const finalAmount = formatMoney(amount);
  if (!Number.isFinite(finalAmount) || finalAmount <= 0) {
    throw new ApiError(400, 'Bill amount must be greater than zero.', 'INVALID_AMOUNT');
  }

  await verifyUserTransactionPin({
    userId: user._id,
    pin: transactionPin,
    required: false,
    actionType: 'BILL_PAYMENT_PIN_FAILED',
    targetType: 'BillPayment',
    targetId: bill?._id || null,
  });

  const result = await withOptionalTransaction(async (session) => {
    const debit = await debitWalletWithLedger({
      userId: user._id,
      amount: finalAmount,
      type: TRANSACTION_TYPES.BILL_PAYMENT,
      category: mapCategoryToTransactionCategory(category),
      description: `${provider.name} Bill Payment (${validConsumer})`,
      recipientIdentifier: validConsumer,
      recipientName: provider.name,
      idempotencyKey,
      metadata: { category, providerCode: provider.code, billDetails, simulated: true },
      session,
    });

    let updatedBill;
    if (bill) {
      updatedBill = await BillPayment.findOneAndUpdate(
        { _id: bill._id, status: { $in: ['DUE', 'OVERDUE'] } },
        { status: 'PAID', transactionId: debit.transaction._id, paidAt: new Date() },
        { returnDocument: 'after', session }
      );
      if (!updatedBill) {
        throw new ApiError(409, 'Bill was already paid concurrently.', 'BILL_ALREADY_PAID');
      }
    } else {
      const [created] = await BillPayment.create(
        [
          {
            userId: user._id,
            transactionId: debit.transaction._id,
            category,
            providerCode: provider.code,
            providerName: provider.name,
            consumerNumber: validConsumer,
            billNumber: generateReference('BILL'),
            amount: finalAmount,
            dueDate: new Date(),
            status: 'PAID',
            billDetails,
            paidAt: new Date(),
          },
        ],
        { session }
      );
      updatedBill = created;
    }

    return { transaction: debit.transaction, bill: updatedBill, wallet: debit.wallet };
  });

  if (saveBiller) {
    await SavedBiller.findOneAndUpdate(
      { userId: user._id, category, providerCode: provider.code, customerNumber: validConsumer },
      { providerName: provider.name, lastUsedAt: new Date() },
      { upsert: true }
    );
  }

  await createAndDispatchNotification({
    userId: user._id,
    type: 'BILL_PAYMENT_SUCCESS',
    category: NOTIFICATION_CATEGORIES.RECHARGE_BILL,
    title: 'Simulated Bill Paid',
    message: `Your simulated ₹${finalAmount} bill payment to ${provider.name} (${validConsumer}) succeeded.`,
    relatedEntityId: result.transaction._id,
    relatedEntityType: 'BILL',
    actionUrl: '/recharge-bills',
  });

  await logAudit({
    actorId: user._id,
    actorRole: user.role,
    action: 'SIMULATED_BILL_PAYMENT',
    targetType: 'BillPayment',
    targetId: result.bill._id,
    metadata: { category, providerCode: provider.code, amount: finalAmount },
  });

  return { deduplicated: false, ...result };
}

module.exports = {
  submitRecharge,
  fetchSimulatedBill,
  payBill,
};
