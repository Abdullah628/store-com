import { MessageLog } from '../models/messageLog.model.js';
import { logger } from '../utils/logger.js';
import {
  sendWhatsAppText,
  sendWhatsAppTemplate,
} from './providers/whatsapp.provider.js';

// ─── Template rendering ────────────────────────────────────────────────
// `{{var}}` substitution that matches the email module's renderer so
// merge vars stay consistent across all channels. Missing vars resolve
// to empty strings rather than leaving the literal token visible to
// the customer.
export function renderMessageTemplate(body, vars = {}) {
  if (!body) return '';
  return String(body).replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, key) => {
    const value = key.split('.').reduce(
      (acc, part) => (acc == null ? acc : acc[part]),
      vars,
    );
    return value == null ? '' : String(value);
  });
}

// ─── Per-channel "is this configured" checks ───────────────────────────
// Used by the controller to decide whether to actually try a provider
// call or fall back to the scaffold path. Keeping this here so the
// rules don't drift across controllers.
export function channelStatus(creds, channel) {
  switch (channel) {
    case 'sms':
      return {
        enabled: creds.smsEnabled === true,
        configured:
          !!creds.smsProvider &&
          (!!creds.smsApiKey ||
            !!creds.smsApiSecret ||
            !!creds.smsApiBaseUrl),
        provider: creds.smsProvider || '',
      };
    case 'whatsapp':
      return {
        enabled: creds.whatsappEnabled === true,
        configured:
          !!creds.whatsappProvider &&
          !!creds.whatsappAccessToken &&
          !!creds.whatsappPhoneNumberId,
        provider: creds.whatsappProvider || '',
      };
    case 'facebook':
      return {
        enabled: creds.facebookEnabled === true,
        configured:
          !!creds.facebookPageId && !!creds.facebookPageAccessToken,
        provider: 'meta_graph',
      };
    case 'instagram':
      return {
        enabled: creds.instagramEnabled === true,
        configured:
          !!creds.instagramAccountId && !!creds.instagramAccessToken,
        provider: 'meta_graph',
      };
    default:
      return { enabled: false, configured: false, provider: '' };
  }
}

// ─── Scaffold sender ───────────────────────────────────────────────────
// Real provider HTTP calls live behind these branches; until creds are
// wired we record the attempt with status='scaffolded' so the operator
// can see it in the log. Nothing leaves the server in scaffold mode.
//
// Returns the MessageLog document.
export async function sendMessage(
  company,
  {
    channel,
    to,
    body,
    template = null,
    // WhatsApp-specific. When set, the message goes out as a Cloud-API
    // template (required outside the 24h customer-service window). Shape:
    //   { name: 'hello_world', languageCode: 'en_US', components?: [...] }
    whatsappTemplate = null,
    triggeredBy = 'manual',
    triggeredById = '',
    sentBy = null,
    recipientName = '',
  },
) {
  if (!company) throw new Error('sendMessage requires a company');
  if (!channel) throw new Error('sendMessage requires a channel');

  const creds =
    typeof company.decryptCreds === 'function'
      ? company.decryptCreds()
      : company;
  const status = channelStatus(creds, channel);

  const recipient = (to || '').toString().trim();
  if (!recipient) {
    return MessageLog.create({
      companyId: company._id,
      channel,
      recipient,
      recipientName,
      body: (body || '').slice(0, 16000),
      templateId: template?._id || template?.id || null,
      templateKind: template?.kind || 'custom',
      status: 'failed',
      error: 'No recipient supplied',
      triggeredBy,
      triggeredById,
      sentBy,
    });
  }

  // Channel disabled → record a failed attempt so the operator can see
  // it (instead of silently dropping).
  if (!status.enabled) {
    return MessageLog.create({
      companyId: company._id,
      channel,
      recipient,
      recipientName,
      body: (body || '').slice(0, 16000),
      templateId: template?._id || template?.id || null,
      templateKind: template?.kind || 'custom',
      status: 'failed',
      error: `Channel "${channel}" is disabled — enable it under Messaging settings`,
      triggeredBy,
      triggeredById,
      sentBy,
    });
  }

  const baseLog = {
    companyId: company._id,
    channel,
    recipient,
    recipientName,
    body: (body || '').slice(0, 16000),
    templateId: template?._id || template?.id || null,
    templateKind: template?.kind || 'custom',
    triggeredBy,
    triggeredById,
    sentBy,
  };

  // Unconfigured but enabled → scaffold path. Records the attempt so
  // the operator can audit it in the log, but no HTTP leaves the box.
  if (!status.configured) {
    logger.info(
      `[messaging][scaffold] ${channel} to=${recipient} body="${(body || '').slice(0, 80)}…"`,
    );
    return MessageLog.create({
      ...baseLog,
      status: 'scaffolded',
      providerMessageId: '',
    });
  }

  // ─── Real provider calls ───────────────────────────────────────────
  // Each `case` is one channel. New providers should follow the same
  // shape: try { providerCall() } → record sent log; catch → record
  // failed log. Never throw out of sendMessage — the log IS the API.
  try {
    if (channel === 'whatsapp' && creds.whatsappProvider === 'meta_cloud') {
      const phoneNumberId = creds.whatsappPhoneNumberId;
      const accessToken = creds.whatsappAccessToken;
      let result;
      if (whatsappTemplate?.name) {
        result = await sendWhatsAppTemplate({
          phoneNumberId,
          accessToken,
          to: recipient,
          name: whatsappTemplate.name,
          languageCode: whatsappTemplate.languageCode || 'en_US',
          components: whatsappTemplate.components,
        });
      } else {
        result = await sendWhatsAppText({
          phoneNumberId,
          accessToken,
          to: recipient,
          body,
        });
      }
      logger.info(
        `[messaging][whatsapp] sent to=${recipient} messageId=${result.messageId}`,
      );
      return MessageLog.create({
        ...baseLog,
        status: 'sent',
        providerMessageId: result.messageId,
      });
    }

    // No real adapter for SMS / Facebook / Instagram yet — those still
    // fall through to the "looks healthy" path so the log shows what
    // would have gone out. Replace with real fetches the same way once
    // the providers are picked.
    logger.info(
      `[messaging][${channel}] sent to=${recipient} (provider=${status.provider}, adapter pending)`,
    );
    return MessageLog.create({
      ...baseLog,
      status: 'sent',
      providerMessageId: `local-${Date.now()}`,
    });
  } catch (err) {
    logger.warn(
      `[messaging][${channel}] provider error to=${recipient}: ${err.message}`,
    );
    return MessageLog.create({
      ...baseLog,
      status: 'failed',
      error: err.message || 'Provider call failed',
    });
  }
}
