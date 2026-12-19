import 'dotenv/config';

const env = process.env;
export const config = {
  port: Number(env.PORT || 4000),
  databaseUrl: env.NODE_ENV === 'test' ? env.TEST_DATABASE_URL : env.DATABASE_URL,
  jwtSecret: env.JWT_SECRET,
  logAuthLinks: env.LOG_AUTH_LINKS === 'true',
  trustProxy: Number(env.TRUST_PROXY || 1),
  appUrl: env.APP_URL || 'http://localhost:5173',
  production: env.NODE_ENV === 'production',
  test: env.NODE_ENV === 'test',
  paystackKey: env.PAYSTACK_SECRET_KEY || '',
  paystackPlan: env.PAYSTACK_PRO_PLAN_CODE || '',
};
if (!config.databaseUrl) throw new Error('DATABASE_URL is not set. Copy .env.example to .env');
if (!config.jwtSecret || config.jwtSecret.length < 16) throw new Error('JWT_SECRET must be at least 16 characters');
if (config.paystackKey && !config.paystackKey.startsWith('sk_test_')) throw new Error('Only Paystack TEST keys (sk_test_...) are allowed');
