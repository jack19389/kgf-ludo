import crypto from 'crypto';

interface PhonePeConfig {
  merchantId: string;
  saltKey: string;
  saltIndex: number;
  environment: 'UAT' | 'PROD';
}

export class PhonePeProvider {
  private config: PhonePeConfig;

  constructor() {
    this.config = {
      merchantId: process.env.PHONEPE_CLIENT_ID || 'MOCK_MERCHANT',
      saltKey: process.env.PHONEPE_CLIENT_SECRET || 'MOCK_SALT',
      saltIndex: Number(process.env.PHONEPE_CLIENT_VERSION) || 1,
      environment: (process.env.PHONEPE_ENVIRONMENT as 'UAT' | 'PROD') || 'UAT',
    };
  }

  private getBaseUrl() {
    return this.config.environment === 'PROD'
      ? 'https://api.phonepe.com/apis/hermes'
      : 'https://api-preprod.phonepe.com/apis/pg-sandbox';
  }

  public generateChecksum(payloadBase64: string, endpoint: string): string {
    const stringToSign = payloadBase64 + endpoint + this.config.saltKey;
    const sha256 = crypto.createHash('sha256').update(stringToSign).digest('hex');
    return `${sha256}###${this.config.saltIndex}`;
  }

  public verifyChecksum(payload: string, receivedChecksum: string): boolean {
    const generated = this.generateChecksum(payload, '');
    return generated === receivedChecksum;
  }

  // Abstraction for creating a payment request
  public async createPaymentRequest(orderId: string, amount: number, userId: string) {
    if (process.env.PAYMENT_MODE === 'mock') {
      return {
        success: true,
        mock: true,
        data: {
          instrumentResponse: {
            intentUrl: `upi://pay?pa=mock@upi&pn=KGF%20Ludo&am=${amount}&tr=${orderId}`,
            qrData: `mock_qr_base64_data_for_${orderId}`
          }
        }
      };
    }

    const payload = {
      merchantId: this.config.merchantId,
      merchantTransactionId: orderId,
      merchantUserId: userId,
      amount: amount * 100, // PhonePe expects amount in paise
      redirectUrl: `${process.env.NEXT_PUBLIC_APP_URL}/wallet/verify?orderId=${orderId}`,
      redirectMode: "REDIRECT",
      callbackUrl: `${process.env.NEXT_PUBLIC_APP_URL}/api/payments/webhook`,
      paymentInstrument: {
        type: "PAY_PAGE"
      }
    };

    const base64Payload = Buffer.from(JSON.stringify(payload)).toString('base64');
    const checksum = this.generateChecksum(base64Payload, '/pg/v1/pay');

    try {
      const response = await fetch(`${this.getBaseUrl()}/pg/v1/pay`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-VERIFY': checksum,
        },
        body: JSON.stringify({ request: base64Payload })
      });

      return await response.json();
    } catch (error) {
      console.error('PhonePe init error', error);
      throw error;
    }
  }
}
