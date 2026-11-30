// backend/weatherOracle.js
// AgriShield – Automated Weather Oracle
// -----------------------------------------------------------------------
// Runs once a month (via cron or manual trigger).
//
// Weather data source: Open-Meteo (https://open-meteo.com)
//   ✅ 100% free — no API key, no registration required
//   ✅ Historical data via ERA5 reanalysis (back to 1940)
//   ✅ Geocoding API included (city name → lat/lon)
//
// Flow for each Active policy:
//   1. Extract the city name from the farmLocation string
//   2. Geocode it to lat/lon via Open-Meteo Geocoding API
//   3. Fetch last-30-days daily temperature & precipitation from Open-Meteo Archive
//   4. Derive a single value (avgTempC for Heatwave, totalPrecipMm for Drought)
//   5. Sign and broadcast reportWeatherData(policyId, value) via the oracle wallet
// -----------------------------------------------------------------------

'use strict';

const { ethers } = require('ethers');
const axios      = require('axios');
require('dotenv').config({ path: __dirname + '/.env' });

// ── Environment variables (set in backend/.env) ───────────────────────────────
const {
  RPC_URL,            // Ganache: http://127.0.0.1:7545
  ORACLE_PRIVATE_KEY, // Private key of the oracle wallet (never commit!)
  CONTRACT_ADDRESS,   // Deployed AgriShield contract address
} = process.env;

// ── Open-Meteo API endpoints (free, no API key needed) ───────────────────────
const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const ARCHIVE_URL   = 'https://archive-api.open-meteo.com/v1/archive';

// ── Minimal ABI: only the functions the oracle needs ─────────────────────────
const AGRISHIELD_ABI = [
  "function nextPolicyId() view returns (uint256)",
  "function policies(uint256) view returns (uint256 id, address farmer, string farmLocation, string cropType, uint8 riskType, uint256 threshold, uint256 premiumAmount, uint256 payoutAmount, uint256 startTime, uint256 duration, uint8 status, string ipfsMetadataHash)",
  "function reportWeatherData(uint256 _policyId, uint256 _recordedValue) external",
];

// Mirrors Solidity enums
const PolicyStatus = { Inactive: 0, Active: 1, ClaimPaid: 2, Expired: 3 };
const RiskType     = { Drought: 0, Heatwave: 1 };

// ── Cache geocoding results to avoid duplicate requests ──────────────────────
const geocodeCache = {};

/**
 * Extracts the city name from a farmLocation string.
 *
 * Examples:
 *   "Siliana - Parcelle Nord 14"  →  "Siliana"
 *   "Kairouan - Parcelle B4"      →  "Kairouan"
 *   "Tunis"                       →  "Tunis"
 *
 * Strategy: take everything before the first separator (" - ", " – ", ", ", "/"),
 * then strip trailing parcel/zone keywords.
 *
 * @param {string} farmLocation  Raw farmLocation string from the policy struct
 * @returns {string}             Clean city name for geocoding
 */
function extractCityName(farmLocation) {
  const separators = [' - ', ' – ', ' / ', ', '];
  let city = farmLocation;
  for (const sep of separators) {
    if (city.includes(sep)) {
      city = city.split(sep)[0];
      break;
    }
  }
  // Strip common French/English parcel/zone trailing words
  city = city
    .replace(/\s*(Parcelle|Zone|Région|Region|Nord|Sud|Est|Ouest|Secteur|Bloc)\s*.*$/i, '')
    .trim();
  return city || farmLocation; // fallback: use full string if parsing failed
}

/**
 * Resolves a city name to { latitude, longitude } using Open-Meteo Geocoding API.
 * Results are cached in-process to avoid redundant API calls for duplicate locations.
 *
 * @param {string} cityName
 * @returns {Promise<{ latitude: number, longitude: number, resolvedName: string }>}
 */
async function geocodeCity(cityName) {
  if (geocodeCache[cityName]) {
    console.log(`  [Geocode] Cache hit for "${cityName}"`);
    return geocodeCache[cityName];
  }

  console.log(`  [Geocode] Looking up "${cityName}" …`);
  const response = await axios.get(GEOCODING_URL, {
    params: { name: cityName, count: 1, language: 'en', format: 'json' },
    timeout: 10000,
  });

  const results = response.data?.results;
  if (!results || results.length === 0) {
    throw new Error(`Geocoding: no results found for city "${cityName}"`);
  }

  const { latitude, longitude, name, country } = results[0];
  const resolvedName = `${name}, ${country}`;
  console.log(`  [Geocode] Resolved → ${resolvedName} (${latitude}, ${longitude})`);

  const result = { latitude, longitude, resolvedName };
  geocodeCache[cityName] = result;
  return result;
}

/**
 * Fetches the last 30 days of daily weather from the Open-Meteo Archive API.
 * Returns the two metrics AgriShield uses:
 *   - totalPrecipMm : 30-day cumulative precipitation (mm, integer)
 *   - avgTempC      : 30-day mean of daily average temperatures (°C, integer)
 *
 * @param {number} latitude
 * @param {number} longitude
 * @param {string} label   Human-readable label for log messages
 * @returns {Promise<{ totalPrecipMm: number, avgTempC: number }>}
 */
async function fetchLast30DaysWeather(latitude, longitude, label) {
  const fmt       = (d) => d.toISOString().split('T')[0]; // YYYY-MM-DD
  const endDate   = new Date();
  endDate.setDate(endDate.getDate() - 1);       // yesterday (complete data)
  const startDate = new Date(endDate);
  startDate.setDate(startDate.getDate() - 29);  // 30-day window

  console.log(`  [Open-Meteo] Fetching ${fmt(startDate)} → ${fmt(endDate)} for ${label} …`);

  const response = await axios.get(ARCHIVE_URL, {
    params: {
      latitude,
      longitude,
      start_date: fmt(startDate),
      end_date:   fmt(endDate),
      daily:      'temperature_2m_mean,precipitation_sum', // daily aggregates
      timezone:   'UTC',
    },
    timeout: 15000,
  });

  const daily = response.data?.daily;
  if (!daily || !daily.time || daily.time.length === 0) {
    throw new Error(`Open-Meteo returned no daily data for coordinates (${latitude}, ${longitude})`);
  }

  let totalPrecipMm = 0;
  let sumTemp       = 0;
  let dayCount      = 0;

  for (let i = 0; i < daily.time.length; i++) {
    const temp   = daily.temperature_2m_mean?.[i];
    const precip = daily.precipitation_sum?.[i];

    if (temp   != null) sumTemp       += temp;
    if (precip != null) totalPrecipMm += precip;
    dayCount++;
  }

  const avgTempC = dayCount > 0 ? sumTemp / dayCount : 0;

  console.log(`  [Open-Meteo] Days received  : ${dayCount}`);
  console.log(`  [Open-Meteo] Total precip   : ${totalPrecipMm.toFixed(2)} mm`);
  console.log(`  [Open-Meteo] Avg temp       : ${avgTempC.toFixed(2)} °C`);

  return {
    totalPrecipMm: Math.round(totalPrecipMm), // integer mm → on-chain uint256
    avgTempC:      Math.round(avgTempC),       // integer °C → on-chain uint256
  };
}

// ── Main oracle job ───────────────────────────────────────────────────────────
async function runOracleJob() {
  console.log('====================================================');
  console.log('🌦️  AgriShield Weather Oracle — Monthly Job Started');
  console.log(`    ${new Date().toISOString()}`);
  console.log('    Data source: Open-Meteo (100% free, no API key)');
  console.log('====================================================');

  // Validate required env vars (no API key needed for Open-Meteo)
  for (const [key, val] of Object.entries({ RPC_URL, ORACLE_PRIVATE_KEY, CONTRACT_ADDRESS })) {
    if (!val) throw new Error(`Missing required env var: ${key}`);
  }

  // Connect to Ganache
  const provider     = new ethers.JsonRpcProvider(RPC_URL);
  const oracleWallet = new ethers.Wallet(ORACLE_PRIVATE_KEY, provider);
  const contract     = new ethers.Contract(CONTRACT_ADDRESS, AGRISHIELD_ABI, oracleWallet);

  const networkInfo = await provider.getNetwork();

  console.log(`\n🔑 Oracle address : ${oracleWallet.address}`);
  console.log(`📄 Contract       : ${CONTRACT_ADDRESS}`);
  console.log(`⛓️  Network        : chainId ${networkInfo.chainId}\n`);

  // Discover all policies (IDs 1 … nextPolicyId-1)
  const nextId        = await contract.nextPolicyId();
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

    const [
      _id, _farmer, farmLocation, _cropType,
      riskType, threshold,
      _premium, _payout,
      _startTime, _duration,
      status,
    ] = policy;

    const riskLabel   = Number(riskType) === RiskType.Drought ? 'Drought' : 'Heatwave';
    const statusLabel = ['Inactive', 'Active', 'ClaimPaid', 'Expired'][Number(status)] ?? String(status);

    console.log(`  Farm     : ${farmLocation}`);
    console.log(`  RiskType : ${riskLabel}`);
    console.log(`  Status   : ${statusLabel}`);

    // Only process Active policies
    if (Number(status) !== PolicyStatus.Active) {
      console.log('  ⏭️  Skipping (not Active)');
      skipped++;
      continue;
    }

    // ── Step 1: Extract city name from farmLocation ───────────────────────
    const cityName = extractCityName(farmLocation);
    console.log(`  🏙️  City extracted : "${cityName}"`);

    // ── Step 2: Geocode city → lat/lon ────────────────────────────────────
    let coords;
    try {
      coords = await geocodeCity(cityName);
    } catch (err) {
      console.error(`  ❌ Geocoding failed for "${cityName}": ${err.message}`);
      errors++;
      continue;
    }

    // ── Step 3: Fetch 30-day historical weather ───────────────────────────
    let weatherValue;
    try {
      const { totalPrecipMm, avgTempC } = await fetchLast30DaysWeather(
        coords.latitude,
        coords.longitude,
        coords.resolvedName,
      );

      if (Number(riskType) === RiskType.Drought) {
        weatherValue = totalPrecipMm;
        console.log(`  📊 Drought metric  : ${weatherValue} mm total precip  (trigger if ≤ ${threshold})`);
      } else {
        weatherValue = avgTempC;
        console.log(`  📊 Heatwave metric : ${weatherValue} °C avg temp       (trigger if ≥ ${threshold})`);
      }
    } catch (err) {
      console.error(`  ❌ Weather fetch failed for "${coords.resolvedName}": ${err.message}`);
      errors++;
      continue;
    }

    // ── Step 4: Call reportWeatherData on-chain ───────────────────────────
    try {
      console.log(`  📡 Calling reportWeatherData(${policyId}, ${weatherValue}) …`);
      const tx      = await contract.reportWeatherData(BigInt(policyId), BigInt(weatherValue));
      console.log(`  ✅ TX submitted : ${tx.hash}`);
      const receipt = await tx.wait();
      console.log(`  ⛓️  Confirmed in block ${receipt.blockNumber}`);
      processed++;
    } catch (err) {
      console.error(`  ❌ TX failed for policy #${policyId}: ${err.message}`);
      errors++;
    }

    // Small inter-policy delay to prevent nonce collisions on Ganache
    await new Promise(r => setTimeout(r, 1000));
  }

  console.log('\n====================================================');
  console.log('✅ Oracle job complete.');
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
