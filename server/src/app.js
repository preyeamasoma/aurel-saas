import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import { ZodError } from 'zod';
import { config } from './config.js';
import { authenticate, csrf } from './lib/auth.js';
import { authRouter, teamRouter } from './modules/auth.js';
import { vehicleRouter } from './modules/vehicles.js';
import { customerRouter, leadRouter, testDriveRouter } from './modules/crm.js';
import { dealRouter, invoiceRouter, paymentRouter } from './modules/sales.js';
import { expenseRouter } from './modules/money.js';
import { insightRouter } from './modules/insight.js';
import { settingsRouter, publicRouter, billingRouter, paystackRouter, webhook } from './modules/admin.js';

export const app = express();
app.set('trust proxy', config.trustProxy);
app.use(helmet());
app.post('/api/paystack/webhook', express.raw({ type: '*/*', limit: '200kb' }), webhook);
app.use(rateLimit({ windowMs: 60e3, limit: config.test ? 100000 : 600, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Slow down.' } }));
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use('/api/public', publicRouter); // no sign-in, so no CSRF token to steal
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, csrf);
app.use('/api/auth', authRouter);

const api = express.Router();
api.use(authenticate);
api.use(teamRouter);
api.use('/vehicles', vehicleRouter);
api.use('/customers', customerRouter);
api.use('/leads', leadRouter);
api.use('/test-drives', testDriveRouter);
api.use('/deals', dealRouter);
api.use('/invoices', invoiceRouter);
api.use('/payments', paymentRouter);
api.use('/expenses', expenseRouter);
api.use('/settings', settingsRouter);
api.use('/billing', billingRouter);
api.use('/paystack', paystackRouter);
api.use(insightRouter);
app.use('/api', api);

app.use((req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => {
  if (err instanceof ZodError) {
    const i = err.issues[0];
    return res.status(400).json({ error: `${i.path.join(' ').replace(/_/g, ' ') || 'Input'}: ${i.message}` });
  }
  if (err.name === 'MulterError') return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Files must be under 3 MB' : 'Upload one file at a time' });
  if (err.status && err.status < 600 && (err.name === 'Error' || err.type)) return res.status(err.status).json({ error: err.type ? 'Could not read the request' : err.message });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});
