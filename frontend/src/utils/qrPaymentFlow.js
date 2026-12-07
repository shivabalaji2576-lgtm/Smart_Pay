export function getQrChallengeKey(intentId) {
  return `sp_challenge_${intentId}`;
}

export function getQrRouteForIntent(intent) {
  if (!intent || !intent.id) return '/scan-pay';
  switch (intent.workflowStatus) {
    case 'QR_SCANNED':
    case 'PAYMENT_INTENT_CREATED':
    case 'DRAFT':
      return `/qr-payment/${intent.id}`;
    case 'PAYMENT_DETAILS_REVIEWED':
    case 'REVIEWED':
      return `/qr-payment/${intent.id}/pin`;
    case 'PIN_VERIFIED':
    case 'READY_TO_CONFIRM':
    case 'READY_TO_PAY':
    case 'BLOCKED':
      return `/qr-payment/${intent.id}/confirm`;
    case 'PROCESSING':
    case 'SUCCESS':
    case 'FAILED':
    case 'PENDING':
      return `/qr-payment/${intent.id}/result`;
    case 'CANCELLED':
    default:
      return '/scan-pay';
  }
}

export function resolveQrMethodLabel(intent, transaction = null) {
  const pm = transaction?.paymentMethod || '';
  if (pm === 'EXTERNAL_TRANSFER_SIMULATED' || intent?.isExternalRecipient) {
    return 'SmartPay Simulated External UPI';
  }
  return 'SmartPay Simulated Payment';
}
