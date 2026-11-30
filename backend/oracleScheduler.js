// backend/oracleScheduler.js
// AgriShield – Monthly Oracle Scheduler
// -----------------------------------------------------------------------
// Runs continuously (e.g. via `node oracleScheduler.js` or a PM2 process).
// Triggers the weather oracle job on the 1st of every month at 06:00 UTC.
//
// To start:   node oracleScheduler.js
// With PM2:   pm2 start oracleScheduler.js --name agrishield-oracle
// -----------------------------------------------------------------------

'use strict';

const cron = require('node-cron');

// Cron expression: minute hour day month weekday
//   "0 6 1 * *" => every 1st of the month at 06:00 UTC
const CRON_SCHEDULE = process.env.ORACLE_CRON || '0 6 1 * *';

console.log('====================================================');
console.log('🕐  AgriShield Oracle Scheduler Started');
console.log(`    Schedule: "${CRON_SCHEDULE}"`);
console.log(`    Next run will fire on the 1st of each month at 06:00 UTC`);
console.log('====================================================\n');

cron.schedule(CRON_SCHEDULE, async () => {
  console.log(`\n[${new Date().toISOString()}] ⏰ Cron triggered — launching oracle job…`);
  try {
    // Dynamically require so it always re-reads env and re-connects to chain
    // Clear require cache to allow re-import on each run
    delete require.cache[require.resolve('./weatherOracle')];
    // weatherOracle.js executes its job on require (runOracleJob() is called at module load)
    require('./weatherOracle');
  } catch (err) {
    console.error('❌ Scheduler: failed to launch oracle job:', err.message);
  }
}, {
  timezone: 'UTC',
});

// Keep the process alive
process.on('SIGINT', () => {
  console.log('\n🛑 Oracle scheduler stopped.');
  process.exit(0);
});
