# Deployment: Neon (database), Render (API), Vercel (web app)

These steps have not been run by the author of this code. Check each provider's current terms: as far as we know, Vercel's free plan is for non-commercial use and Render's free service sleeps when idle.

1. Push the project to a GitHub repository. Check that `.env` is not in it.
2. **Neon:** create a project and copy the connection string (it includes `sslmode=require`).
3. **Render:** new Web Service, root directory `server`, build `npm install`, start `npm run migrate && npm start`.
   Environment: `NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET`, `APP_URL` (your Vercel address), `TRUST_PROXY=2`, and Paystack values if used.
4. **Vercel:** edit `client/vercel.json` and replace `YOUR-API-NAME` with your Render service name. Import the repository with root directory `client` (framework: Vite).
5. **Paystack (test):** set the webhook to `https://YOUR-API-NAME.onrender.com/api/paystack/webhook`.
6. **Demo data (optional):** on your own computer, temporarily set `DATABASE_URL` to the Neon string and `DEMO_PASSWORD` to a strong one, then run `npm run seed`. These logins are public if you share the password.

## Before real customers use it

- Add an email service. Without one, a locked-out user cannot receive a reset link. As a stopgap, `LOG_AUTH_LINKS=true` prints links in the Render log, where only you can see them. Anyone with log access could use them, so remove it afterwards.
- Give each dealership its own Paystack account.
- Set up database backups.
- Get a proper security review. The automated tests are not a substitute.
