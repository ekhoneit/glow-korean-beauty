//index.js
require('dotenv').config();

const app = require('./app');
const courierConfig = require('./services/courier/courierConfig');

// Courier API settings (admin panel -> Courier Setup): load now, then refresh every minute
courierConfig.load().catch(() => {});
courierConfig.startAutoReload();
const port = process.env.PORT || 5000;

app.listen(port, () => {
    console.log(`Server listening on port ${port}`);
});

// Safety net: log unexpected async errors instead of crashing the whole API for every client.
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason?.message || reason);
});
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err?.message || err);
});

// ---- Courier auto-sync: pull Steadfast parcel statuses into orders automatically ----
// Each run is skipped while Steadfast is not set up (Courier Setup). Interval can be tuned with
// COURIER_AUTO_SYNC_MINUTES (default 15). Set it to 0 to disable.
(() => {
  const minutes = Number(process.env.COURIER_AUTO_SYNC_MINUTES ?? 15);
  if (!(minutes > 0)) {
    console.log('[courier-auto-sync] disabled (interval = 0)');
    return;
  }
  const { performBulkSync } = require('./controllers/shipmentController');
  let running = false;
  const tick = async () => {
    if (running || !courierConfig.isConfigured('steadfast')) return;
    running = true;
    try {
      const r = await performBulkSync();
      if (r.updatedCount || r.errors.length) {
        console.log(`[courier-auto-sync] checked ${r.totalChecked}, updated ${r.updatedCount}, restored ${r.restoredCount}, errors ${r.errors.length}`);
      }
    } catch (e) {
      console.error('[courier-auto-sync] failed:', e.message);
    } finally {
      running = false;
    }
  };
  setTimeout(tick, 60 * 1000);
  setInterval(tick, minutes * 60 * 1000);
  console.log(`[courier-auto-sync] enabled — every ${minutes} min`);
})();

// ---- Follow-up auto-sync: moves orders between follow-up tabs (e.g. Repeat 30d+) ----
// Interval via FOLLOWUP_AUTO_SYNC_MINUTES (default 30). Set to 0 to disable.
(() => {
  const minutes = Number(process.env.FOLLOWUP_AUTO_SYNC_MINUTES ?? 30);
  if (!(minutes > 0)) return console.log('[followup-auto-sync] disabled');
  const { performFollowUpSync } = require('./controllers/followUpController');
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const r = await performFollowUpSync();
      if (r.createdCount || r.movedCount) console.log(`[followup-auto-sync] new ${r.createdCount}, moved ${r.movedCount}`);
    } catch (e) {
      console.error('[followup-auto-sync] failed:', e.message);
    } finally {
      running = false;
    }
  };
  setTimeout(tick, 2 * 60 * 1000);
  setInterval(tick, minutes * 60 * 1000);
  console.log(`[followup-auto-sync] enabled — every ${minutes} min`);
})();

// ---- Ad spend auto-sync: reads the last days from Meta / Google and posts the daily ad expense ----
// Interval via ADS_AUTO_SYNC_MINUTES (default 60). Set to 0 to disable.
(() => {
  const minutes = Number(process.env.ADS_AUTO_SYNC_MINUTES ?? 60);
  if (!(minutes > 0)) return console.log('[ads-auto-sync] disabled');
  const adSync = require('./services/adSpendSync');
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const today = new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
      const from = new Date(Date.now() + 6 * 3600 * 1000 - 3 * 86400000).toISOString().slice(0, 10);
      const r = await adSync.ensureSynced(from, today);
      if (r.errors?.length) console.error('[ads-auto-sync]', r.errors.map((e) => `${e.platform}: ${e.message}`).join(' | '));
    } catch (e) {
      console.error('[ads-auto-sync] failed:', e.message);
    } finally {
      running = false;
    }
  };
  setTimeout(tick, 3 * 60 * 1000);
  setInterval(tick, minutes * 60 * 1000);
  console.log(`[ads-auto-sync] enabled — every ${minutes} min`);
})();

// ---- Website Connect: missed orders from the client's website + order status back to it (INTEGRATION_SYNC=off stops it) ----
require('./services/integrations/importer').start();

// ---- Make sure newer permissions (e.g. packaging.*) exist on every deployed store ----
require('./utils/defaultAccountHeads')
  .ensureAccountHeads(require('./utils/db'))
  .then((n) => { if (n) console.log(`[startup] Added ${n} missing account heads`); })
  .catch((e) => console.error('[startup] ensureAccountHeads failed:', e.message));
// PERMISSION_SYNC=off: a local run against the live database leaves the permissions as they are
if (process.env.PERMISSION_SYNC !== 'off') {
  require('./utils/ensurePermissions')
    .ensurePermissions()
    .then((n) => console.log(`[permissions] ensured ${n} permissions`))
    .catch((e) => console.error('[permissions] sync failed:', e.message));
}

// ---- Stock ledger trigger + opening balance (idempotent; no-op once installed) ----
require('./utils/inventorySetup')
  .ensureInventoryLedger(require('./utils/db'))
  .then((r) => { if (r?.installed) console.log(`[inventory] ledger trigger installed (${r.schema}), opening rows: ${r.opening}`); })
  .catch((e) => console.error('[inventory] ledger setup failed:', e.message));
