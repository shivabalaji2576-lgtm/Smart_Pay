export function formatINR(amount) {
  const num = Number(amount || 0);
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export function formatDateTime(dateStr) {
  if (!dateStr) return 'N/A';
  return new Date(dateStr).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDate(dateStr) {
  if (!dateStr) return 'N/A';
  return new Date(dateStr).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function getStatusTone(status) {
  const s = String(status || '').toUpperCase();
  if (
    ['SUCCESS', 'ACTIVE', 'VERIFIED', 'VERIFIED_MERCHANT', 'VERIFIED_PAYMENT_QR', 'COMPLETED', 'PAID', 'LOW_RISK', 'RESOLVED', 'APPROVED', 'APPEAL_UPHELD'].includes(s)
  ) {
    return 'success';
  }
  if (
    ['FAILED', 'HIGH_RISK', 'REPORTED_SUSPICIOUS', 'DESTINATION_MISMATCH', 'INVALID_QR', 'CANCELLED', 'REJECTED', 'SUSPENDED', 'PAYMENT_FAILED', 'OVERDUE'].includes(s)
  ) {
    return 'error';
  }
  if (
    ['PENDING', 'PAUSE_PENDING', 'CANCEL_PENDING', 'MEDIUM_RISK', 'UNKNOWN_DESTINATION', 'UNDER_REVIEW', 'REFUND_PENDING', 'REQUESTED', 'PAUSED', 'DUE', 'APPEALED', 'IN_PROGRESS'].includes(s)
  ) {
    return 'warning';
  }
  return 'neutral';
}
