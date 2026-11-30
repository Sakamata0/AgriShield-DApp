// backend/server.js
// AgriShield Node.js Backend Server
// Provides off-chain metadata storage, Pinata/IPFS pinning, and SQLite database persistence
const http = require('http');
const path = require('path');
const fs = require('fs');

// Auto-load .env file from backend directory if present
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
    const envContent = fs.readFileSync(envPath, 'utf-8');
    envContent.split('\n').forEach(line => {
        const trimmed = line.trim();
        if (trimmed && !trimmed.startsWith('#') && trimmed.includes('=')) {
            const parts = trimmed.split('=');
            const k = parts[0].trim();
            const v = parts.slice(1).join('=').trim().replace(/^["']|["']$/g, '');
            if (!process.env[k]) {
                process.env[k] = v;
            }
        }
    });
}

const { initDatabase, insertParcelRecord, getAllParcels, getParcelByCid, updatePolicyId } = require('./database');
const { pinJSONToIPFS } = require('./pinataService');

const PORT = process.env.PORT || 5000;

// Initialize SQLite database
initDatabase();

// CORS Headers helper
function setCorsHeaders(res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

// JSON body parser helper
function parseBody(req) {
    return new Promise((resolve, reject) => {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', () => {
            try {
                resolve(body ? JSON.parse(body) : {});
            } catch (err) {
                reject(err);
            }
        });
        req.on('error', reject);
    });
}

const server = http.createServer(async (req, res) => {
    setCorsHeaders(res);

    if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
    }

    const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
    const pathname = parsedUrl.pathname;

    try {
        // ------------------------------------------------------------------
        // POST /api/pin-metadata : Pin parcel data to IPFS via Pinata & Save to SQLite
        // ------------------------------------------------------------------
        if (pathname === '/api/pin-metadata' && req.method === 'POST') {
            const body = await parseBody(req);
            const { farmLocation, cropType, durationDays, cadastreDeedRef, farmerAddress, insuranceTerms, gpsPolygon } = body;

            const deedRef = cadastreDeedRef || `TITRE-FONCIER-TN-2026-${Date.now().toString().slice(-4)}`;

            // 1. Construct comprehensive off-chain document
            const fullMetadata = {
                standard: "AgriShield-OffChain-v1",
                parcelMetadata: {
                    farmLocation: farmLocation || "Siliana - Parcelle Nord 14",
                    cropType: cropType || "Blé Dur",
                    cadastreDeedNumber: deedRef,
                    surfaceAreaHectares: 12.5,
                    gpsCoordinates: gpsPolygon || {
                        latitude: 36.0847,
                        longitude: 9.3708,
                        region: farmLocation || "Siliana"
                    }
                },
                insuranceTerms: insuranceTerms || {
                    durationDays: parseInt(durationDays) || 30
                },
                iotWeatherStation: {
                    stationId: `STATION-METEO-${(farmLocation || "REGION").split('-')[0].trim().toUpperCase()}-01`,
                    telemetryProtocol: "LoRaWAN / Satellite Feed"
                },
                timestamp: new Date().toISOString()
            };

            // 2. Upload/Pin to IPFS via Pinata
            const { ipfsCid, pinataUrl, isLivePinata } = await pinJSONToIPFS(fullMetadata);

            // 3. Save into local SQLite database
            const dbId = insertParcelRecord({
                policyId: 0,
                farmerAddress: farmerAddress || '',
                farmLocation: farmLocation || "Siliana - Parcelle Nord 14",
                cropType: cropType || "Blé Dur",
                cadastreDeedRef: deedRef,
                durationDays: parseInt(durationDays) || 30,
                ipfsCid: ipfsCid,
                pinataUrl: pinataUrl,
                jsonMetadata: fullMetadata
            });

            // 4. Save JSON backup in offchain_data folder
            const offchainDir = path.join(__dirname, '..', 'offchain_data');
            if (fs.existsSync(offchainDir)) {
                fs.writeFileSync(path.join(offchainDir, `parcel_${ipfsCid}.json`), JSON.stringify(fullMetadata, null, 2));
            }

            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
                success: true,
                ipfsCid: ipfsCid,
                pinataUrl: pinataUrl,
                dbId: dbId,
                isLivePinata: isLivePinata,
                message: "Parcel metadata successfully pinned to IPFS and indexed in database"
            }));
            return;
        }

        // ------------------------------------------------------------------
        // GET /api/parcels : Get all parcels stored in SQLite
        // ------------------------------------------------------------------
        if (pathname === '/api/parcels' && req.method === 'GET') {
            const parcels = getAllParcels();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, count: parcels.length, parcels }));
            return;
        }

        // ------------------------------------------------------------------
        // GET /api/parcels/:cid : Fetch parcel details by IPFS CID
        // ------------------------------------------------------------------
        if (pathname.startsWith('/api/parcels/') && req.method === 'GET') {
            const cid = pathname.replace('/api/parcels/', '');
            const parcel = getParcelByCid(cid);
            if (!parcel) {
                res.writeHead(404, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: 'Parcel not found for this IPFS CID' }));
                return;
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, parcel }));
            return;
        }

        // ------------------------------------------------------------------
        // POST /api/link-policy : Link on-chain policyId to IPFS CID
        // ------------------------------------------------------------------
        if (pathname === '/api/link-policy' && req.method === 'POST') {
            const { ipfsCid, policyId } = await parseBody(req);
            if (ipfsCid && policyId) {
                updatePolicyId(ipfsCid, policyId);
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true }));
            return;
        }

        // Default 404
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Endpoint not found' }));

    } catch (err) {
        console.error('[Server Error]', err);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: err.message }));
    }
});

server.listen(PORT, () => {
    const isLive = !!(process.env.PINATA_JWT || (process.env.PINATA_API_KEY && process.env.PINATA_SECRET_KEY));
    console.log(`====================================================`);
    console.log(`🌾 AgriShield Backend Server running on http://localhost:${PORT}`);
    console.log(`☁️  Pinata IPFS Cloud: ${isLive ? '🟢 LIVE CONNECTED (API Key Active)' : '🟡 Fallback Mode'}`);
    console.log(`💾 SQLite Database: Active (backend/agrishield.sqlite)`);
    console.log(`====================================================`);
});
