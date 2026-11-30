// backend/database.js
// SQLite database management using native Node.js module (node:sqlite)
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

const dbPath = path.join(__dirname, 'agrishield.sqlite');
const db = new DatabaseSync(dbPath);

// Initialize schema
function initDatabase() {
    db.exec(`
        CREATE TABLE IF NOT EXISTS parcels_ipfs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            policy_id INTEGER DEFAULT 0,
            farmer_address TEXT,
            farm_location TEXT NOT NULL,
            crop_type TEXT NOT NULL,
            cadastre_deed_ref TEXT NOT NULL,
            duration_days INTEGER NOT NULL,
            ipfs_cid TEXT NOT NULL UNIQUE,
            pinata_url TEXT NOT NULL,
            json_metadata TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS weather_oracle_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            policy_id INTEGER NOT NULL,
            station_id TEXT NOT NULL,
            recorded_value REAL NOT NULL,
            is_disaster INTEGER NOT NULL,
            reported_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
    `);
    console.log('[Database] SQLite initialized at:', dbPath);
}

// Insert new parcel off-chain record
function insertParcelRecord({ policyId, farmerAddress, farmLocation, cropType, cadastreDeedRef, durationDays, ipfsCid, pinataUrl, jsonMetadata }) {
    const stmt = db.prepare(`
        INSERT INTO parcels_ipfs (policy_id, farmer_address, farm_location, crop_type, cadastre_deed_ref, duration_days, ipfs_cid, pinata_url, json_metadata)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const result = stmt.run(
        policyId || 0,
        farmerAddress || '',
        farmLocation,
        cropType,
        cadastreDeedRef,
        durationDays || 30,
        ipfsCid,
        pinataUrl,
        typeof jsonMetadata === 'string' ? jsonMetadata : JSON.stringify(jsonMetadata)
    );
    return result.lastInsertRowid;
}

// Get all parcels
function getAllParcels() {
    const stmt = db.prepare('SELECT * FROM parcels_ipfs ORDER BY id DESC');
    return stmt.all();
}

// Get parcel by IPFS CID
function getParcelByCid(cid) {
    const stmt = db.prepare('SELECT * FROM parcels_ipfs WHERE ipfs_cid = ?');
    return stmt.get(cid);
}

// Update policy ID once confirmed on Ethereum
function updatePolicyId(ipfsCid, policyId) {
    const stmt = db.prepare('UPDATE parcels_ipfs SET policy_id = ? WHERE ipfs_cid = ?');
    stmt.run(policyId, ipfsCid);
}

module.exports = {
    initDatabase,
    insertParcelRecord,
    getAllParcels,
    getParcelByCid,
    updatePolicyId
};
