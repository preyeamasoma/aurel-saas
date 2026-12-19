# Aurel Motors dealership SaaS: rules for anyone (person or AI) changing this code

Read docs/SPEC.md for requirements and docs/PROGRESS.md for status.

- Every business table has dealership_id. Take it from the signed-in user (req.did), never from the request.
- Linked records must belong to the same dealership (composite foreign keys). Keep this for new tables.
- Enforce roles on the server. Hiding a button is not security. Sales must never receive cost or profit.
- Money is integer kobo (BIGINT). No floating point money. Totals are calculated on the server.
- Revenue = payments minus reversals. Buying a car is one expense row. A trade-in is not a cash expense.
- Balances and overdue status are calculated (invoice_view), never stored.
- Use a transaction and row locks for deals, payments, invoice numbering and sign up.
- SQL values are always parameters. Column names only come from zod schemas.
- Public showroom queries select safe columns only.
- Never hard-delete an issued invoice or a payment.
- Change the database with a new file in server/migrations. Never edit one already applied.
- Before saying something works: npm test (server) and npm run build (client) must pass.
- Do not mark an item done in PROGRESS.md unless it works.
- The existing Aurel Motors website repository is read-only reference.
