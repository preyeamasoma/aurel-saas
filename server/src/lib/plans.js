import { one } from '../db.js';
import { fail } from './core.js';

export const PLANS = {
  free: { name: 'Free', users: 2, vehicles: 10, price: 0 },
  pro: { name: 'Pro', users: null, vehicles: null, price: 1_500_000 }, // kobo, ₦15,000 a month
};

export async function usage(client, did) {
  return one(`SELECT
    (SELECT COUNT(*) FROM users WHERE dealership_id=$1 AND active)::int +
    (SELECT COUNT(*) FROM tokens WHERE dealership_id=$1 AND kind='invite' AND used_at IS NULL AND expires_at>now())::int AS users,
    (SELECT COUNT(*) FROM vehicles WHERE dealership_id=$1 AND status<>'sold')::int AS vehicles`, [did], client);
}

// call inside a transaction: the row lock stops two requests slipping past the limit together
export async function enforceLimit(client, did, kind, adding = 1) {
  const d = await one('SELECT plan FROM dealerships WHERE id=$1 FOR UPDATE', [did], client);
  const limit = PLANS[d.plan][kind];
  if (limit === null) return;
  const used = (await usage(client, did))[kind];
  if (used + adding > limit) fail(402, `The ${PLANS[d.plan].name} plan allows ${limit} ${kind === 'users' ? 'users' : 'cars in stock'}. Upgrade to Pro to add more.`);
}
