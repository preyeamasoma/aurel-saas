import { app } from './app.js';
import { config } from './config.js';
import { q } from './db.js';

// a Pro plan that was not renewed drops back to Free
const expire = () => q(`UPDATE dealerships d SET plan='free' FROM subscriptions s WHERE s.dealership_id=d.id AND d.plan='pro' AND s.renews_until < now() - interval '3 days'`).catch((e) => console.error(e.message));
expire();
setInterval(expire, 3600e3).unref();

app.listen(config.port, (err) => {
  // Express 5 passes start-up errors to this callback, so check before saying it is running
  if (err) {
    console.error(err.code === 'EADDRINUSE' ? `Port ${config.port} is already in use. Close the other server window, or run: taskkill /IM node.exe /F` : `Could not start: ${err.message}`);
    process.exit(1);
  }
  console.log(`API running on http://localhost:${config.port}`);
});
