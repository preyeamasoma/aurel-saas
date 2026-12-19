export default { test: { env: { NODE_ENV: 'test', PAYSTACK_SECRET_KEY: 'sk_test_unit', PAYSTACK_PRO_PLAN_CODE: 'PLN_test' }, fileParallelism: false, testTimeout: 30000, hookTimeout: 60000 } };
