// backend/weatherOracle.js
// AgriShield – Automated Weather Oracle
// -----------------------------------------------------------------------
// Runs once a month (via cron or manual trigger).
// 1. Fetches last-30-days historical temperature & precipitation data from
//    Weatherstack API for each active policy's farm location.
// 2. Derives a single representative value (avg temp OR total precip) that
//    maps to reportWeatherData(_policyId, _recordedValue) on-chain.
// 3. Signs and broadcasts the transaction using the oracle's private key.
// -----------------------------------------------------------------------

'use strict';

const { ethers } = require('ethers');
const axios = require('axios');
require('dotenv').config({ path: __dirname + '/.env' });

// ── Environment variables (all set in backend/.env) ──────────────────────────
const {
  WEATHERSTACK_API_KEY,   // Your Weatherstack paid-plan API key
  RPC_URL,                // JSON-RPC endpoint (e.g. Hardhat, Sepolia, Polygon)
  ORACLE_PRIVATE_KEY,     // Private key of the oracle wallet (never commit!)
  CONTRACT_ADDRESS,       // Deployed AgriShield contract address
} = process.env;

// ── Minimal ABI: only the functions the oracle needs ─────────────────────────
const AGRISHIELD_ABI = [
  // Read all active policies for a given farmer — not needed here, we iterate nextPolicyId
  "function nextPolicyId() view returns (uint256)",
  "function policies(uint256) view returns (uint256 id, address farmer, string farmLocation, string cropType, uint8 riskType, uint256 threshold, uint256 premiumAmount, uint256 payoutAmount, uint256 startTime, uint256 duration, uint8 status, string ipfsMetadataHash)",
  "function reportWeatherData(uint256 _policyId, uint256 _recordedValue) external",
];

// PolicyStatus enum mirrors the Solidity enum
const PolicyStatus = { Inactive: 0, Active: 1, ClaimPaid: 2, Expired: 3 };
// RiskType enum mirrors the Solidity enum
const RiskType = { Drought: 0, Heatwave: 1 };

// ── Weatherstack historical endpoint ─────────────────────────────────────────
const WEATHERSTACK_BASE = 'http://api.weatherstack.com/historical';

/**
 * Fetches historical weather data for a location over the last 30 days.
 * Returns { totalPrecipMm, avgTempC } — the two metrics AgriShield uses.
 *
 * @param {string} location  Farm location string (e.g. "Siliana, Tunisia")
 * @returns {Promise<{ totalPrecipMm: number, avgTempC: number }>}
 */
async function fetchLast30DaysWeather(location) {
  // Build the 30-day window ending yesterday (Weatherstack needs complete days)
  const endDate   = new Date();
  endDate.setDate(endDate.getDate() - 1);           // yesterday
  const startDate = new Date(endDate);
  startDate.setDate(startDate.getDate() - 29);      // 30 days back

  const fmt = (d) => d.toISOString().split('T')[0]; // YYYY-MM-DD

  const params = {
    access_key:            WEATHERSTACK_API_KEY,
    query:                 location,
    historical_date_start: fmt(startDate),
    historical_date_end:   fmt(endDate),
    hourly:                0,              // daily summaries only
    units:                 'm',           // metric: °C, mm
  };

  console.log(`  [Weatherstack] Fetching ${fmt(startDate)} → ${fmt(endDate)} for "${location}" …`);

  const response = await axios.get(WEATHERSTACK_BASE, { params, timeout: 15000 });

  if (response.data.error) {
    throw new Error(`Weatherstack error: ${JSON.stringify(response.data.error)}`);
  }

  const historical = response.data.historical; // keyed by "YYYY-MM-DD"
  if (!historical || Object.keys(historical).length === 0) {
    throw new Error(`No historical data returned for "${location}"`);
  }

  let totalPrecipMm = 0;
  let sumTemp       = 0;
  let dayCount      = 0;

  for (const [date, dayData] of Object.entries(historical)) {
    // precip field: total precipitation in mm for the day
    const precip  = typeof dayData.precip   === 'number' ? dayData.precip   : 0;
    // avg_temp: daily average temperature in °C
    const avgTemp = typeof dayData.avg_temp === 'number' ? dayData.avg_temp : 0;

    totalPrecipMm += precip;
    sumTemp       += avgTemp;
    dayCount++;
  }

  const avgTempC = dayCount > 0 ? sumTemp / dayCount : 0;

  console.log(`  [Weatherstack] Days received: ${dayCount}`);
  console.log(`  [Weatherstack] Total precip:  ${totalPrecipMm.toFixed(2)} mm`);
  console.log(`  [Weatherstack] Avg temp:      ${avgTempC.toFixed(2)} °C`);

  return {
    totalPrecipMm: Math.round(totalPrecipMm),   // mm — integer for on-chain
    avgTempC:      Math.round(avgTempC),         // °C — integer for on-chain
  };
}

// ── Main oracle job ───────────────────────────────────────────────────────────
async function runOracleJob() {
  console.log('====================================================');
  console.log('🌦️  AgriShield Weather Oracle — Monthly Job Started');
  console.log(`    ${new Date().toISOString()}`);
  console.log('====================================================');

  // Validate config
  for (const [key, val] of Object.entries({ WEATHERSTACK_API_KEY, RPC_URL, ORACLE_PRIVATE_KEY, CONTRACT_ADDRESS })) {
    if (!val) throw new Error(`Missing env var: ${key}`);
  }

  // Connect to chain
  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const oracleWallet  = new ethers.Wallet(ORACLE_PRIVATE_KEY, provider);
  const contract = new ethers.Contract(CONTRACT_ADDRESS, AGRISHIELD_ABI, oracleWallet);

  console.log(`\n🔑 Oracle address: ${oracleWallet.address}`);
  console.log(`📄 Contract:       ${CONTRACT_ADDRESS}\n`);

  // Discover all existing policies (IDs 1 … nextPolicyId-1)
  const nextId = await contract.nextPolicyId();
  const totalPolicies = Number(nextId) - 1;
  console.log(`📋 Total policies ever created: ${totalPolicies}`);

  if (totalPolicies < 1) {
    console.log('No policies found. Exiting.');
    return;
  }

  let processed = 0;
  let skipped   = 0;
  let errors    = 0;

  for (let policyId = 1; policyId <= totalPolicies; policyId++) {
    console.log(`\n── Policy #${policyId} ──────────────────────────────────`);

    let policy;
    try {
      policy = await contract.policies(policyId);
    } catch (err) {
      console.error(`  ❌ Failed to fetch policy #${policyId}: ${err.message}`);
      errors++;
      continue;
    }

    // Destructure (matches the ABI tuple order)
    const [
      id, farmer, farmLocation, cropType,
      riskType, threshold,
      premiumAmount, payoutAmount,
      startTime, duration,
      status,
    ] = policy;

    console.log(`  Farm:     ${farmLocation}`);
    console.log(`  RiskType: ${riskType === 0n ? 'Drought' : 'Heatwave'}`);
    console.log(`  Status:   ${status}`);

    // Only process Active policies (status == 1)
    if (Number(status) !== PolicyStatus.Active) {
      console.log('  ⏭️  Skipping (not Active)');
      skipped++;
      continue;
    }

    // Fetch weather data
    let weatherValue;
    try {
      const { totalPrecipMm, avgTempC } = await fetchLast30DaysWeather(farmLocation);

      // Choose metric based on risk type
      if (Number(riskType) === RiskType.Drought) {
        // Drought: use total precipitation in mm over the 30 days
        weatherValue = totalPrecipMm;
        console.log(`  📊 Reporting precipitation: ${weatherValue} mm (threshold ≤ ${threshold})`);
      } else {
        // Heatwave: use average temperature in °C over the 30 days
        weatherValue = avgTempC;
        console.log(`  📊 Reporting temperature:   ${weatherValue} °C (threshold ≥ ${threshold})`);
      }
    } catch (err) {
      console.error(`  ❌ Weather fetch failed for "${farmLocation}": ${err.message}`);
      errors++;
      continue;
    }

    // Send on-chain transaction
    try {
      console.log(`  📡 Sending reportWeatherData(${policyId}, ${weatherValue}) …`);
      const tx = await contract.reportWeatherData(BigInt(policyId), BigInt(weatherValue));
      console.log(`  ✅ TX submitted: ${tx.hash}`);
      const receipt = await tx.wait();
      console.log(`  ⛓️  Confirmed in block ${receipt.blockNumber}`);
      processed++;
    } catch (err) {
      console.error(`  ❌ TX failed for policy #${policyId}: ${err.message}`);
      errors++;
    }

    // Small delay between policies to avoid nonce collisions
    await new Promise(r => setTimeout(r, 1000));
  }

  console.log('\n====================================================');
  console.log(`✅ Oracle job complete.`);
  console.log(`   Processed : ${processed}`);
  console.log(`   Skipped   : ${skipped}`);
  console.log(`   Errors    : ${errors}`);
  console.log('====================================================\n');
}

// ── Entry point ───────────────────────────────────────────────────────────────
runOracleJob().catch(err => {
  console.error('\n💥 Oracle job crashed:', err.message);
  process.exit(1);
});
