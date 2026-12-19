import { createDecipheriv, createHmac, createPublicKey, constants, publicEncrypt, timingSafeEqual } from 'node:crypto';

type MomoPayload = Record<string, unknown>;

export interface MomoRecurringToken {
  value: string;
  initialOrderId: string;
  userAlias?: string;
  profileId?: string;
}

interface MomoConfiguration {
  partnerCode: string;
  accessKey: string;
  secretKey: string;
  publicKey: string;
  partnerName?: string;
  storeId?: string;
  apiBaseUrl: string;
  environment: 'sandbox' | 'production';
}

function configuredValues(): string[] {
  return [
    process.env.MOMO_PARTNER_CODE?.trim() ?? '',
    process.env.MOMO_ACCESS_KEY?.trim() ?? '',
    process.env.MOMO_SECRET_KEY?.trim() ?? '',
    process.env.MOMO_PUBLIC_KEY?.trim() ?? '',
  ];
}

export function momoProviderAvailable(): boolean {
  if (!configuredValues().every(Boolean) || !process.env.VPSCOPE_PUBLIC_ORIGIN?.trim()) return false;
  try {
    momoConfiguration();
    return true;
  } catch {
    return false;
  }
}

function momoConfiguration(): MomoConfiguration {
  const [partnerCode, accessKey, secretKey, publicKey] = configuredValues();
  if (!partnerCode || !accessKey || !secretKey || !publicKey) {
    throw new Error('Cấu hình đầy đủ MOMO_PARTNER_CODE, MOMO_ACCESS_KEY, MOMO_SECRET_KEY và MOMO_PUBLIC_KEY trong .env.');
  }
  const origin = process.env.VPSCOPE_PUBLIC_ORIGIN?.trim() ?? '';
  if (!origin) throw new Error('Cần cấu hình VPSCOPE_PUBLIC_ORIGIN để MoMo gọi IPN và trả người dùng về VPScope.');
  let parsedOrigin: URL;
  try { parsedOrigin = new URL(origin); }
  catch { throw new Error('VPSCOPE_PUBLIC_ORIGIN không hợp lệ.'); }
  if (parsedOrigin.protocol !== 'https:' && parsedOrigin.hostname !== 'localhost' && parsedOrigin.hostname !== '127.0.0.1') {
    throw new Error('VPSCOPE_PUBLIC_ORIGIN phải dùng HTTPS khi tích hợp MoMo.');
  }

  const environment = process.env.MOMO_ENVIRONMENT?.trim().toLowerCase() === 'production' ? 'production' : 'sandbox';
  const expectedBaseUrl = environment === 'production' ? 'https://payment.momo.vn' : 'https://test-payment.momo.vn';
  const apiBaseUrl = (process.env.MOMO_API_BASE_URL?.trim() || expectedBaseUrl).replace(/\/$/, '');
  const baseUrl = new URL(apiBaseUrl);
  if (baseUrl.protocol !== 'https:' || (environment === 'production' && baseUrl.hostname !== 'payment.momo.vn')
    || (environment === 'sandbox' && baseUrl.hostname !== 'test-payment.momo.vn')) {
    throw new Error('MOMO_API_BASE_URL không khớp với MOMO_ENVIRONMENT.');
  }
  const keyBytes = Buffer.byteLength(secretKey, 'utf8');
  if (![16, 24, 32].includes(keyBytes)) throw new Error('MOMO_SECRET_KEY phải có 16, 24 hoặc 32 byte để giải mã token MoMo.');
  try { createPublicKey(publicKey.replace(/\\n/g, '\n')); }
  catch { throw new Error('MOMO_PUBLIC_KEY không phải khóa RSA công khai hợp lệ.'); }

  return {
    partnerCode, accessKey, secretKey, publicKey: publicKey.replace(/\\n/g, '\n'),
    ...(process.env.MOMO_PARTNER_NAME?.trim() ? { partnerName: process.env.MOMO_PARTNER_NAME.trim() } : {}),
    ...(process.env.MOMO_STORE_ID?.trim() ? { storeId: process.env.MOMO_STORE_ID.trim() } : {}),
    apiBaseUrl, environment,
  };
}

function text(value: unknown): string {
  return value === undefined || value === null ? '' : String(value);
}

function hmacSignature(data: string, secretKey: string): string {
  return createHmac('sha256', secretKey).update(data, 'utf8').digest('hex');
}

function signatureMatches(expected: string, actual: unknown): boolean {
  const signature = text(actual).toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(signature)) return false;
  const expectedBuffer = Buffer.from(expected, 'hex');
  const actualBuffer = Buffer.from(signature, 'hex');
  return expectedBuffer.length === actualBuffer.length && timingSafeEqual(expectedBuffer, actualBuffer);
}

export function verifyMomoPaymentIpn(payload: MomoPayload): boolean {
  const config = momoConfiguration();
  const fields = [
    `accessKey=${config.accessKey}`,
    `amount=${text(payload.amount)}`,
    `callbackToken=${text(payload.callbackToken)}`,
    `extraData=${text(payload.extraData)}`,
    `message=${text(payload.message)}`,
    `orderId=${text(payload.orderId)}`,
    `orderInfo=${text(payload.orderInfo)}`,
    `orderType=${text(payload.orderType)}`,
    `partnerClientId=${text(payload.partnerClientId)}`,
    `partnerCode=${text(payload.partnerCode)}`,
    `payType=${text(payload.payType)}`,
    `requestId=${text(payload.requestId)}`,
    `responseTime=${text(payload.responseTime)}`,
    `resultCode=${text(payload.resultCode)}`,
    `transId=${text(payload.transId)}`,
  ];
  return payload.partnerCode === config.partnerCode && signatureMatches(hmacSignature(fields.join('&'), config.secretKey), payload.signature);
}

export function verifyMomoSubscriptionEvent(payload: MomoPayload): boolean {
  const config = momoConfiguration();
  const fields = [
    `accessKey=${config.accessKey}`,
    `orderId=${text(payload.orderId)}`,
    `partnerClientId=${text(payload.partnerClientId)}`,
    `partnerCode=${text(payload.partnerCode)}`,
    `requestId=${text(payload.requestId)}`,
    `requestType=${text(payload.requestType)}`,
    `tokenType=${text(payload.tokenType)}`,
  ];
  return payload.partnerCode === config.partnerCode && payload.tokenType === 'subscription'
    && signatureMatches(hmacSignature(fields.join('&'), config.secretKey), payload.signature);
}

async function postMomo(path: string, body: MomoPayload): Promise<MomoPayload> {
  const config = momoConfiguration();
  const response = await fetch(`${config.apiBaseUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=UTF-8' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8_000),
  });
  const payload = await response.json().catch(() => null) as MomoPayload | null;
  if (!response.ok || !payload || typeof payload !== 'object') {
    throw new Error('Không nhận được phản hồi hợp lệ từ cổng thanh toán MoMo.');
  }
  if (payload.partnerCode && payload.partnerCode !== config.partnerCode) throw new Error('Phản hồi MoMo không khớp tài khoản merchant.');
  return payload;
}

export async function createMomoCheckout(input: {
  orderId: string;
  requestId: string;
  tokenRequestId: string;
  ownerId: string;
  ownerEmail: string;
  planId: string;
  planName: string;
  amount: number;
}): Promise<{ payUrl: string }> {
  const config = momoConfiguration();
  const origin = new URL(process.env.VPSCOPE_PUBLIC_ORIGIN!.trim()).origin;
  const redirectUrl = new URL('/goi-dich-vu', origin);
  redirectUrl.searchParams.set('paymentOrder', input.orderId);
  const ipnUrl = new URL('/api/v1/billing/providers/momo/ipn', origin).toString();
  const orderInfo = `VPScope ${input.planName} hàng tháng`;
  const extraData = '';
  const body: MomoPayload = {
    partnerCode: config.partnerCode,
    requestType: 'subscription',
    ipnUrl,
    redirectUrl: redirectUrl.toString(),
    orderId: input.orderId,
    amount: input.amount,
    lang: 'vi',
    orderInfo,
    requestId: input.requestId,
    partnerClientId: input.ownerId,
    extraData,
    subscriptionInfo: {
      partnerSubsId: `vpscope-${input.orderId.slice(0, 24)}`,
      name: `VPScope ${input.planName}`,
      subsOwner: input.ownerEmail.slice(0, 80),
      type: 'FIXED',
      recurringAmount: input.amount,
      frequency: 'MONTHLY',
    },
  };
  if (config.partnerName) body.partnerName = config.partnerName;
  if (config.storeId) body.storeId = config.storeId;
  const signed = [
    `accessKey=${config.accessKey}`, `amount=${input.amount}`, `extraData=${extraData}`,
    `ipnUrl=${ipnUrl}`, `orderId=${input.orderId}`, `orderInfo=${orderInfo}`,
    `partnerClientId=${input.ownerId}`, `partnerCode=${config.partnerCode}`,
    `redirectUrl=${redirectUrl.toString()}`, `requestId=${input.requestId}`, 'requestType=subscription',
  ].join('&');
  body.signature = hmacSignature(signed, config.secretKey);
  const result = await postMomo('/v2/gateway/api/create', body);
  if (Number(result.resultCode) !== 0 || typeof result.payUrl !== 'string') {
    throw new Error(`MoMo không tạo được yêu cầu thanh toán (mã ${text(result.resultCode) || 'không rõ'}).`);
  }
  const payUrl = new URL(result.payUrl);
  const expectedHost = config.environment === 'production' ? 'payment.momo.vn' : 'test-payment.momo.vn';
  if (payUrl.protocol !== 'https:' || payUrl.hostname !== expectedHost) throw new Error('MoMo trả về địa chỉ thanh toán không hợp lệ.');
  return { payUrl: payUrl.toString() };
}

function decryptMomoAesToken(aesToken: string, secretKey: string): MomoRecurringToken {
  const key = Buffer.from(secretKey, 'utf8');
  const decipher = createDecipheriv(`aes-${key.length * 8}-cbc`, key, Buffer.alloc(16));
  const plaintext = Buffer.concat([decipher.update(Buffer.from(aesToken, 'base64')), decipher.final()]).toString('utf8');
  const token = JSON.parse(plaintext) as Partial<MomoRecurringToken>;
  if (typeof token.value !== 'string' || typeof token.initialOrderId !== 'string') throw new Error('Token định kỳ MoMo thiếu dữ liệu bắt buộc.');
  return {
    value: token.value,
    initialOrderId: token.initialOrderId,
    ...(typeof token.userAlias === 'string' ? { userAlias: token.userAlias } : {}),
    ...(typeof token.profileId === 'string' ? { profileId: token.profileId } : {}),
  };
}

export async function retrieveMomoSubscriptionToken(input: {
  orderId: string;
  partnerClientId: string;
  callbackToken: string;
  requestId: string;
}): Promise<MomoRecurringToken> {
  const config = momoConfiguration();
  const fields = [
    `accessKey=${config.accessKey}`, `callbackToken=${input.callbackToken}`, `orderId=${input.orderId}`,
    `partnerClientId=${input.partnerClientId}`, `partnerCode=${config.partnerCode}`, `requestId=${input.requestId}`,
  ].join('&');
  const result = await postMomo('/v2/gateway/api/subscription/create', {
    partnerCode: config.partnerCode,
    callbackToken: input.callbackToken,
    requestId: input.requestId,
    orderId: input.orderId,
    partnerClientId: input.partnerClientId,
    lang: 'vi',
    signature: hmacSignature(fields, config.secretKey),
  });
  if (Number(result.resultCode) !== 0 || typeof result.aesToken !== 'string' || result.orderId !== input.orderId
    || result.partnerClientId !== input.partnerClientId) {
    throw new Error(`MoMo không cấp token định kỳ (mã ${text(result.resultCode) || 'không rõ'}).`);
  }
  return decryptMomoAesToken(result.aesToken, config.secretKey);
}

function encryptMomoToken(token: MomoRecurringToken, publicKey: string): string {
  const encrypted = publicEncrypt({ key: createPublicKey(publicKey), padding: constants.RSA_PKCS1_PADDING }, Buffer.from(JSON.stringify({ value: token.value, initialOrderId: token.initialOrderId }), 'utf8'));
  return encrypted.toString('base64');
}

export async function chargeMomoSubscription(input: {
  orderId: string;
  requestId: string;
  partnerClientId: string;
  amount: number;
  planName: string;
  token: MomoRecurringToken;
}): Promise<{ transactionId: string }> {
  const config = momoConfiguration();
  const encryptedToken = encryptMomoToken(input.token, config.publicKey);
  const extraData = '';
  const orderInfo = `Gia hạn VPScope ${input.planName}`;
  const fields = [
    `accessKey=${config.accessKey}`, `amount=${input.amount}`, `extraData=${extraData}`,
    `orderId=${input.orderId}`, `orderInfo=${orderInfo}`, `partnerClientId=${input.partnerClientId}`,
    `partnerCode=${config.partnerCode}`, `requestId=${input.requestId}`, `token=${encryptedToken}`,
  ].join('&');
  const body: MomoPayload = {
    partnerCode: config.partnerCode,
    orderId: input.orderId,
    amount: input.amount,
    requestId: input.requestId,
    token: encryptedToken,
    partnerClientId: input.partnerClientId,
    orderInfo,
    extraData,
    lang: 'vi',
    signature: hmacSignature(fields, config.secretKey),
  };
  if (config.partnerName) body.partnerName = config.partnerName;
  const result = await postMomo('/v2/gateway/api/subscription/pay', body);
  if (Number(result.resultCode) !== 0 || result.orderId !== input.orderId || result.partnerClientId !== input.partnerClientId
    || Number(result.amount) !== input.amount) {
    throw new Error(`MoMo từ chối gia hạn (mã ${text(result.resultCode) || 'không rõ'}).`);
  }
  return { transactionId: text(result.transId) };
}

export async function cancelMomoAuthorization(input: {
  orderId: string;
  requestId: string;
  partnerClientId: string;
  token: MomoRecurringToken;
}): Promise<void> {
  const config = momoConfiguration();
  const encryptedToken = encryptMomoToken(input.token, config.publicKey);
  const fields = [
    `accessKey=${config.accessKey}`, `orderId=${input.orderId}`, `partnerClientId=${input.partnerClientId}`,
    `partnerCode=${config.partnerCode}`, `requestId=${input.requestId}`, `token=${encryptedToken}`,
  ].join('&');
  const result = await postMomo('/v2/gateway/api/subscription/manage', {
    partnerCode: config.partnerCode,
    requestId: input.requestId,
    orderId: input.orderId,
    token: encryptedToken,
    partnerClientId: input.partnerClientId,
    lang: 'vi',
    action: 'cancel',
    signature: hmacSignature(fields, config.secretKey),
  });
  if (Number(result.resultCode) !== 0 || result.partnerClientId !== input.partnerClientId) {
    throw new Error(`MoMo chưa hủy được ủy quyền định kỳ (mã ${text(result.resultCode) || 'không rõ'}).`);
  }
}
