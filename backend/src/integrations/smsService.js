const env = require('../config/env');
const { logger } = require('../config/logger');

function normalizePhone(to) {
  const digits = String(to || '').replace(/\s+/g, '');
  if (digits.startsWith('+')) return digits;
  if (/^\d{10}$/.test(digits)) return `+91${digits}`;
  return `+${digits}`;
}

/**
 * Optional SMS integration adapter.
 * Supports Twilio, Fast2SMS, and MSG91 when credentials are configured in backend/.env.
 * Never claims real SMS delivery unless an external SMS provider actually accepts the request.
 */
async function sendSms({ to, message, otp = '' }) {
  if (!env.smsApiKey || env.smsProvider === 'mock') {
    logger.debug('SMS provider not configured; skipping external SMS', {
      provider: env.smsProvider,
      toMasked: to ? `***${String(to).slice(-4)}` : 'unknown',
      length: message ? message.length : 0,
    });
    return { configured: false, delivered: false, reason: 'SMS provider not configured' };
  }

  const provider = env.smsProvider.toLowerCase();

  try {
    if (provider === 'twilio' && env.smsAccountSid && env.smsFromNumber) {
      const recipient = normalizePhone(to);
      const auth = Buffer.from(`${env.smsAccountSid}:${env.smsApiKey}`).toString('base64');
      const isMessagingService = String(env.smsFromNumber).startsWith('MG');
      const body = new URLSearchParams({
        To: recipient,
        ...(isMessagingService
          ? { MessagingServiceSid: env.smsFromNumber }
          : { From: env.smsFromNumber }),
        Body: message,
      });

      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${env.smsAccountSid}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: body.toString(),
        }
      );

      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        const errText = errJson?.message || (await res.text().catch(() => ''));
        logger.warn('Twilio SMS dispatch failed', { status: res.status, code: errJson?.code, errText });
        return {
          configured: true,
          delivered: false,
          reason: `Twilio error (${res.status}${errJson?.code ? ` / ${errJson.code}` : ''}): ${String(errText).slice(0, 140)}`,
        };
      }

      return { configured: true, delivered: true, provider: 'twilio' };
    }

    if (provider === 'fast2sms') {
      const mobile10 = String(to).replace(/^\+?91/, '').replace(/\D/g, '');
      const res = await fetch('https://www.fast2sms.com/dev/bulkV2', {
        method: 'POST',
        headers: {
          authorization: env.smsApiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          route: 'otp',
          variables_values: otp || message,
          numbers: mobile10,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.return === false) {
        return {
          configured: true,
          delivered: false,
          reason: json.message || `Fast2SMS error (${res.status})`,
        };
      }
      return { configured: true, delivered: true, provider: 'fast2sms' };
    }

    if (provider === 'msg91' && env.smsTemplateId) {
      const mobileWithCc = normalizePhone(to).replace('+', '');
      const params = new URLSearchParams({
        template_id: env.smsTemplateId,
        mobile: mobileWithCc,
        otp_length: '6',
        otp_expiry: '10',
        ...(otp ? { otp } : {}),
      });
      const res = await fetch(`https://control.msg91.com/api/v5/otp?${params.toString()}`, {
        method: 'POST',
        headers: {
          authkey: env.smsApiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.type === 'error') {
        return {
          configured: true,
          delivered: false,
          reason: json.message || `MSG91 error (${res.status})`,
        };
      }
      return { configured: true, delivered: true, provider: 'msg91' };
    }

    if (provider === 'textbee') {
      const recipient = normalizePhone(to);
      const payload = {
        recipients: [recipient],
        message,
        ...(env.smsAccountSid ? { deviceId: env.smsAccountSid } : {}),
      };
      const res = await fetch('https://api.textbee.dev/api/v1/gateway/send-sms', {
        method: 'POST',
        headers: {
          'x-api-key': env.smsApiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          configured: true,
          delivered: false,
          reason: json.message || json.error || `TextBee error (${res.status})`,
        };
      }
      return { configured: true, delivered: true, provider: 'textbee' };
    }

    if (provider === 'textbelt') {
      const recipient = normalizePhone(to);
      const res = await fetch('https://textbelt.com/text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: recipient,
          message,
          key: env.smsApiKey,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        return {
          configured: true,
          delivered: false,
          reason: json.error || `Textbelt error (${res.status})`,
        };
      }
      return { configured: true, delivered: true, provider: 'textbelt' };
    }

    if (provider === 'vonage' && env.smsAccountSid && env.smsApiKey) {
      const recipient = normalizePhone(to).replace('+', '');
      const params = new URLSearchParams({
        api_key: env.smsAccountSid,
        api_secret: env.smsApiKey,
        from: env.smsFromNumber || 'SmartPay',
        to: recipient,
        text: message,
      });
      const res = await fetch('https://rest.nexmo.com/sms/json', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
      });
      const json = await res.json().catch(() => ({}));
      const firstMsg = json.messages?.[0];
      if (!res.ok || !firstMsg || firstMsg.status !== '0') {
        return {
          configured: true,
          delivered: false,
          reason: firstMsg?.['error-text'] || `Vonage error (${res.status})`,
        };
      }
      return { configured: true, delivered: true, provider: 'vonage' };
    }

    return { configured: false, delivered: false, reason: 'Unsupported or incomplete SMS config' };
  } catch (err) {
    logger.warn('SMS network failure', { provider, error: err.message });
    return { configured: true, delivered: false, reason: `SMS network error: ${err.message}` };
  }
}

module.exports = { sendSms };
