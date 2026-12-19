# Aurel Motors dealership manager

A multi-dealership SaaS app: stock, customers, leads, test drives, deals, invoices, payments, expenses, reports and a public showroom.
All demo names, numbers and prices are fictional.

## Set up on Windows

1. Install Node.js 22 (nodejs.org) and PostgreSQL 16 (postgresql.org/download/windows). Remember the postgres password.
2. Open "SQL Shell (psql)" from the Start menu, press Enter until it asks for the password, then run:

       CREATE USER aurel WITH PASSWORD 'choose-a-password';
       CREATE DATABASE aurel OWNER aurel;
       CREATE DATABASE aurel_test OWNER aurel;

3. In a terminal, in the `server` folder:

       npm install
       copy .env.example .env
       notepad .env          (fill in the database password, JWT_SECRET and DEMO_PASSWORD)
       npm run migrate
       npm run seed
       npm run dev

4. In a second terminal, in the `client` folder:

       npm install
       npm run dev

5. Open http://localhost:5173

## Demo accounts (password = DEMO_PASSWORD)

| Email | Role |
|---|---|
| owner@aurelmotors.example | Owner |
| manager@aurelmotors.example | Manager |
| sales@aurelmotors.example | Sales |
| accountant@aurelmotors.example | Accountant |
| owner@harborlane.example | Owner of a second dealership (shows data is separate) |

Public showroom: http://localhost:5173/showroom/aurel-motors

Password reset and invite links are printed in the server terminal. There is no email sending yet.

## Commands

| Folder | Command | Does |
|---|---|---|
| server | npm run dev | Start the API (port 4000) |
| server | npm run migrate | Apply database changes |
| server | npm run seed | Add demo data (`npm run seed -- --reset` wipes and re-adds) |
| server | npm test | Run tests (wipes the TEST database only) |
| client | npm run dev | Start the web app |
| client | npm run build | Production build |

## Paystack (optional, test mode)

1. Put your test secret key (`sk_test_...`) in `PAYSTACK_SECRET_KEY`. Live keys are refused.
2. For Pro upgrades, create a monthly NGN 15,000 plan in the Paystack test dashboard and put its code in `PAYSTACK_PRO_PLAN_CODE`.
3. Set the webhook URL to `https://YOUR-API/api/paystack/webhook`. Payments are only recorded when the webhook arrives, so it needs a public URL (deploy first, or use a tunnel).

One Paystack key serves the whole app. That is fine for a demo, but before real use each dealership needs its own Paystack account, or customers' money would all reach you.

## Decisions, in plain words

- **One car, one active sale.** The database itself refuses a second one, even if two people click together.
- **Uploads are stored in the database**, so nothing is lost when the server restarts. Fine for a small app; move to file storage if it grows.
- **Cash profit** = money received, minus tax, minus expenses paid. It is not accounting profit.
- **Signing out** removes the cookie on that device. Changing a password or deactivating a user signs them out everywhere.
