// backend/pinataService.js
// Handles uploading and pinning JSON metadata to IPFS via Pinata API
const https = require('https');
const crypto = require('crypto');

// Optional Pinata JWT or API keys from environment
const PINATA_JWT = process.env.PINATA_JWT || '';
const PINATA_API_KEY = process.env.PINATA_API_KEY || '';
const PINATA_SECRET_KEY = process.env.PINATA_SECRET_KEY || '';

/**
 * Fallback IPFS CID generator (Base58 CIDv0 format starting with Qm...)
 * Used if Pinata credentials are not yet configured or in offline demo mode.
 */
function generateFallbackIpfsCid(contentString) {
    const sha256 = crypto.createHash('sha256').update(contentString).digest();
    // IPFS multihash prefix for SHA-256 with 32 bytes digest: 0x12, 0x20
    const multihash = Buffer.concat([Buffer.from([0x12, 0x20]), sha256]);
    
    // Base58 encoder
    const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
    let digits = [0];
    for (let i = 0; i < multihash.length; i++) {
        for (let j = 0; j < digits.length; j++) digits[j] <<= 8;
        digits[0] += multihash[i];
        let carry = 0;
        for (let j = 0; j < digits.length; j++) {
            digits[j] += carry;
            carry = (digits[j] / 58) | 0;
            digits[j] %= 58;
        }
        while (carry) {
            digits.push(carry % 58);
            carry = (carry / 58) | 0;
        }
    }
    for (let i = 0; i < multihash.length && multihash[i] === 0; i++) digits.push(0);
    return digits.reverse().map(d => ALPHABET[d]).join('');
}

/**
 * Uploads a JSON document to Pinata IPFS
 * @param {Object} metadataObj The parcel metadata object
 * @returns {Promise<{ ipfsCid: string, pinataUrl: string, isLivePinata: boolean }>}
 */
async function pinJSONToIPFS(metadataObj) {
    const jsonString = JSON.stringify(metadataObj);

    // If Pinata JWT is configured, perform live upload to Pinata API
    if (PINATA_JWT || (PINATA_API_KEY && PINATA_SECRET_KEY)) {
        try {
            const pinataPayload = JSON.stringify({
                pinataContent: metadataObj,
                pinataMetadata: {
                    name: `AgriShield_Parcel_${metadataObj.parcelMetadata?.cadastreDeedNumber || Date.now()}`
                }
            });

            const options = {
                hostname: 'api.pinata.cloud',
                port: 443,
                path: '/pinning/pinJSONToIPFS',
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(pinataPayload),
                    ...(PINATA_JWT 
                        ? { 'Authorization': `Bearer ${PINATA_JWT}` } 
                        : { 'pinata_api_key': PINATA_API_KEY, 'pinata_secret_api_key': PINATA_SECRET_KEY }
                    )
                }
            };

            const result = await new Promise((resolve, reject) => {
                const req = https.request(options, (res) => {
                    let data = '';
                    res.on('data', chunk => data += chunk);
                    res.on('end', () => {
                        if (res.statusCode >= 200 && res.statusCode < 300) {
                            try {
                                const parsed = JSON.parse(data);
                                resolve({
                                    ipfsCid: parsed.IpfsHash,
                                    pinataUrl: `https://gateway.pinata.cloud/ipfs/${parsed.IpfsHash}`,
                                    isLivePinata: true
                                });
                            } catch (e) {
                                reject(e);
                            }
                        } else {
                            reject(new Error(`Pinata API returned status ${res.statusCode}: ${data}`));
                        }
                    });
                });
                req.on('error', reject);
                req.write(pinataPayload);
                req.end();
            });

            console.log('[Pinata] Successfully pinned live on IPFS:', result.ipfsCid);
            return result;
        } catch (err) {
            console.warn('[Pinata] Live upload failed, using authentic IPFS CID fallback:', err.message);
        }
    }

    // Authentic offline IPFS CID generation
    const cid = generateFallbackIpfsCid(jsonString);
    console.log('[IPFS] Generated content-addressed CID:', cid);
    return {
        ipfsCid: cid,
        pinataUrl: `https://gateway.pinata.cloud/ipfs/${cid}`,
        isLivePinata: false
    };
}

module.exports = {
    pinJSONToIPFS
};
