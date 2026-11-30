# 🌾 AgriShield : Micro-Assurance Paramétrique Agricole Décentralisée sur Ethereum

> **Module :** Blockchain (IGL4 - Semestre 1)  
> **Enseignante :** Mme Nourhene Ellouze  
> **Établissement :** Faculté des Sciences de Tunis (FST) — Université de Tunis El Manar  
> **Étudiants :**  
> * **Iskander Boughnimi :** Conception théorique, Smart Contracts Solidity (`AgriShield.sol`, `ParcelNFT.sol`), Sécurité & Modificateurs RBAC, Tests unitaires.  
> * **Ghazi Mouaddeb :** Architecture On/Off-chain, Backend & Base SQLite, Intégration Pinata IPFS, Oracle Météo Open-Meteo, Interface Web3 DApp.  
> *(Projet mené en étroite collaboration conjointe et équitable sur l'ensemble des phases)*  
> **Année universitaire :** 2026 – 2027  
> **Dépôt GitHub :** [https://github.com/Sakamata0/AgriShield-DApp](https://github.com/Sakamata0/AgriShield-DApp) (Branche `main`)  

---

## 1. Contexte & Problématique

Dans le secteur agricole méditerranéen (particulièrement en Tunisie), les agriculteurs subissent de plein fouet les aléas climatiques (sécheresses récurrentes, vagues de chaleur extrêmes, déficit hydrique).

### 1.1 Limites du modèle centralisé traditionnel (Web2)
* **Lenteur excessive des indemnisations :** L'agriculteur sinistré doit déposer un dossier papier, attendre le passage d'experts mandatés sur le terrain et la décision de commissions d'évaluation. Les délais de remboursement s'étalent sur **6 à 12 mois**, menant souvent les petites exploitations à l'endettement ou à la faillite.
* **Conflit d'intérêts structurel :** L'assureur centralisé réalise un profit supérieur lorsqu'il refuse d'indemniser ou conteste l'ampleur du sinistre.
* **Frais de gestion prohibitifs :** Les coûts administratifs de traitement des dossiers excluent les petits exploitants, rendant la *micro-assurance* classique non viable économiquement.
* **Opacité des critères :** Absence de registre transparent, vérifiable et infalsifiable attestant des conditions météo et de l'état d'éligibilité.

### 1.2 La Solution AgriShield
**AgriShield** remplace l'expert d'assurance par un **Smart Contract autonome** couplé à une source de données météo certifiée (**Oracle Météo**).
Dès qu'une station météo ou un relevé satellite officiel atteste d'un franchissement de seuil paramétrique contractuel (ex. précipitations &le; 20 mm durant la phase critique de culture) :
1. L'Oracle transmet la mesure au Smart Contract.
2. Le contrat valide les conditions mathématiques et la validité temporelle.
3. **L'indemnité est débloquée et versée instantanément sur le wallet Ethereum de l'agriculteur (< 15 secondes / 1 bloc EVM)**, sans intervention humaine, sans délai d'attente et sans litige possible.

---

## 2. Comparatif : Centralisé (Web2) vs AgriShield (Web3)

| Critère | Assurance Agricole Traditionnelle (Web2) | **AgriShield (Blockchain EVM)** |
| :--- | :--- | :--- |
| **Gestion du sinistre** | Déclaration manuelle + expertise humaine lente et contestable | Déclenchement paramétrique automatique (*Parametric Oracle*) |
| **Délai d'indemnisation** | 6 à 12 mois | **Instantané (< 15 secondes / 1 bloc EVM)** |
| **Garantie des fonds** | Dépend de la trésorerie et du bon vouloir de l'assureur | Fonds **séquestrés et verrouillés** dans le pool du contrat (*Escrow*) |
| **Frais de traitement** | 20% à 35% de frais de gestion et d'intermédiaires | Uniquement les frais de gas Ethereum |
| **Règles d'indemnisation** | Clauses contractuelles papier complexes et ambiguës | Code Solidity public, vérifiable, immuable (*Code is Law*) |
| **Titres de propriété** | Registres cadastraux centralisés parfois inaccessibles | **NFT ERC-721 (`ParcelNFT.sol`)** représentant la parcelle avec métadonnées IPFS |
| **Stockage des données** | Serveurs privés opaques et vulnérables | Séparation On-Chain (règles & fonds) / Off-Chain (IPFS Pinata & SQLite) |

---

## 3. Architecture Globale : Séparation On-Chain vs Off-Chain

Pour respecter les contraintes de coût en gas et de confidentialité des données personnelles (RGPD / vie privée), aucune donnée personnelle volumineuse n'est stockée on-chain.

```
                                  +-------------------------------------------------------------+
                                  |                 DApp Interface Web (HTML5 / Tailwind)       |
                                  |                   Ethers.js v5 + Connecteur MetaMask        |
                                  +------------------------------+------------------------------+
                                                                 |
                                       +-------------------------+-------------------------+
                                       | HTTP POST / GET                                   | JSON-RPC (Web3Provider)
                                       v                                                   v
          +-------------------------------------------------------+       +-----------------------------------------------+
          |               BACKEND SERVICES (Node.js)              |       |             ON-CHAIN (Ethereum / EVM)         |
          +-------------------------------------------------------+       +-----------------------------------------------+
          | • Express/HTTP API Server (Port 5000)                 |       | • AgriShield.sol (Smart Contract Principal)   |
          | • SQLite Local Database (backend/agrishield.sqlite)   |       |   - Solvabilité & Séquestre strict            |
          | • Service IPFS Pinata (Pinning Cloud + Gateway Dédié) |       |   - Modificateurs RBAC (Insurer, Oracle, etc.)|
          | • Oracle Météo Automatisé (backend/weatherOracle.js)  |       |   - Machine à états des polices d'assurance   |
          | • Scheduler Périodique (backend/oracleScheduler.js)   |       | • ParcelNFT.sol (Certificats Fonciers ERC-721)|
          +---------------------------+---------------------------+       |   - Titre foncier agricole tokenisé           |
                                      |                                   |   - Marketplace intégrée (vente & achat ETH)  |
            +-------------------------+-------------------------+         | • Événements d'audit (Audit Logs)             |
            |                                                   |         +-----------------------------------------------+
            v                                                   v
  +-------------------------------+             +-------------------------------+
  |    OFF-CHAIN STORAGE (IPFS)   |             |   ORACLE EXTERNE (Open-Meteo) |
  +-------------------------------+             +-------------------------------+
  | • Métadonnées complètes JSON  |             | • API Open-Meteo gratuite     |
  | • Titres de cadastre foncier  |             | • Données historiques ERA5    |
  | • Coordonnées GPS / Polygones |             | • Géocodage auto par ville    |
  | • Hash CID immuable (SHA-256) |             | • Déclencheur autonome        |
  +-------------------------------+             +-------------------------------+
```

### Réponse aux recommandations architecturales :
* **Hachage & persistance sécurisés côté Backend :** Le calcul du hash IPFS et la construction du document de métadonnées sont traités et certifiés par le backend Node.js (`backend/server.js`), éliminant les vulnérabilités liées à un hachage purement client.
* **Double persistance Off-Chain :** Les données sont indexées localement dans une base SQLite native (`agrishield.sqlite`) et épinglées sur le réseau IPFS via l'API Pinata Cloud avec passerelle dédiée.

---

## 4. Spécification des Smart Contracts Solidity

Le projet repose sur deux contrats intelligents rédigés en **Solidity `^0.8.20`**, testés et conformes aux standards EVM :

### 4.1 `AgriShield.sol` — Contrat d'Assurance Paramétrique
* **Contrôle d'accès (RBAC) :**
  * `insurerAdmin` : Déploie le contrat, alimente le pool de liquidité (`fundLiquidityPool`), retire le surplus de liquidité disponible (`withdrawSurplus`).
  * `farmer` : Souscrit une police (`subscribePolicy`) en versant la prime en ETH.
  * `weatherOracle` : Adresse autorisée unique habilitée à soumettre les relevés météorologiques (`reportWeatherData`).
* **Protection stricte de la solvabilité (Séquestre) :**
  À chaque souscription, le contrat exige :
  $$\text{totalLiquidityPool} \ge \text{totalLockedPayouts} + \text{payoutAmount}$$
  L'assureur ne peut souscrire aucune police s'il ne dispose pas de la couverture intégrale en réserve. De même, la fonction `withdrawSurplus` interdit à l'assureur de retirer les fonds engagés pour les polices actives.
* **Protection anti-réentrance :** Modificateur `nonReentrant` et respect strict du pattern *Checks-Effects-Interactions* (CEI).
* **Gestion des risques :**
  * Risque `0` (**Sécheresse**) : Sinistre avéré si $\text{mesure} \le \text{seuil}$ (ex: &le; 20 mm).
  * Risque `1` (**Canicule**) : Sinistre avéré si $\text{mesure} \ge \text{seuil}$ (ex: &ge; 40 °C).

### 4.2 `ParcelNFT.sol` — Titres Fonciers Agricoles Décentralisés (ERC-721)
* Développé selon la norme OpenZeppelin `ERC721URIStorage`.
* Chaque parcelle souscrite ou enregistrée peut être mintée sous forme de **NFT unique** pour l'agriculteur.
* Le `tokenURI` contient l'URL IPFS (`ipfs://<CID>`) pointant vers le titre foncier complet off-chain.
* **Marketplace intégrée :**
  * `listParcel(tokenId, priceInWei)` : L'agriculteur met en vente son titre foncier.
  * `buyParcel(tokenId)` : Tout acheteur peut envoyer le montant en ETH requis pour acquérir instantanément et de façon atomique la parcelle. Le vendeur reçoit les fonds dans la même transaction.

---

## 5. Machine à États des Polices (*State Machine*)

```mermaid
stateDiagram-v2
    [*] --> Inactive : Déclaration initiale
    Inactive --> Active : subscribePolicy() + Paiement de la prime ETH
    Active --> ClaimPaid : reportWeatherData() [Seuil franchi -> Indemnisation instantanée]
    Active --> Expired : checkExpiration() [Durée écoulée sans sinistre]
    ClaimPaid --> [*]
    Expired --> [*]
```

* **`Inactive (0)` :** État par défaut avant souscription.
* **`Active (1)` :** Prime payée, indemnité garantie et séquestrée dans le pool, sous surveillance de l'Oracle.
* **`ClaimPaid (2)` :** Sinistre confirmé par l'Oracle météo. L'indemnité (`payoutAmount`) est virée immédiatement vers le wallet de l'agriculteur.
* **`Expired (3)` :** La période de garantie est expirée sans survenance de catastrophe. Les fonds séquestrés sont libérés au bénéfice du pool.

---

## 6. Services Backend, Base SQLite & Oracle Autonome

Le dossier `backend/` intègre l'ensemble de la couche off-chain :

### 6.1 Serveur API REST (`backend/server.js`)
* Développé en Node.js avec les modules natifs et SQLite (`node:sqlite`).
* **Endpoints disponibles :**
  * `POST /api/pin-metadata` : Construit l'objet JSON standardisé, l'épingle sur Pinata IPFS et l'enregistre en base SQLite.
  * `GET /api/parcels` : Récupère la liste de toutes les parcelles indexées.
  * `GET /api/parcels/:cid` : Récupère les métadonnées détaillées d'une parcelle via son CID.
  * `POST /api/link-policy` : Associe l'ID de la police on-chain au CID IPFS off-chain.

### 6.2 Base de Données SQLite (`backend/database.js`)
* Fichier de base de données : `backend/agrishield.sqlite`.
* **Tables gérées :**
  * `parcels_ipfs` : ID, `policy_id`, `farmer_address`, `farm_location`, `crop_type`, `cadastre_deed_ref`, `duration_days`, `ipfs_cid`, `pinata_url`, `json_metadata`, `created_at`.
  * `weather_oracle_logs` : ID, `policy_id`, `station_id`, `recorded_value`, `is_disaster`, `reported_at`.

### 6.3 Épinglage IPFS & Pinata Cloud (`backend/pinataService.js`)
* Intégration de l'API REST de Pinata avec support JWT / API Key.
* Passerelle dédiée configurée : `https://maroon-geographical-partridge-92.mypinata.cloud/ipfs/<CID>`.
* Mode de secours (*fallback offline*) générant un CID cryptographique déterministe en l'absence de réseau.

### 6.4 Oracle Météo Autonome (`backend/weatherOracle.js` & `backend/oracleScheduler.js`)
* Utilise l'API officielle **Open-Meteo** (gratuite, sans clé requise, données de réanalyse ERA5).
* **Fonctionnement du script :**
  1. Parcourt les polices actives sur le contrat `AgriShield.sol`.
  2. Extrait le nom de la ville à partir de `farmLocation` (ex. "Siliana", "Kairouan", "Béja").
  3. Interroge le service de géocodage Open-Meteo pour obtenir latitude et longitude.
  4. Récupère les mesures réelles (précipitations cumulées ou températures maximales).
  5. Signe et diffuse la transaction Ethereum `reportWeatherData(policyId, recordedValue)` via la clé privée du compte Oracle autorisé.
* `oracleScheduler.js` planifie cette exécution périodique via `node-cron`.

---

## 7. Structure Complète du Projet

```
AgriShield-DApp/
├── contracts/
│   ├── AgriShield.sol             # Smart Contract principal d'assurance paramétrique
│   └── ParcelNFT.sol              # Smart Contract ERC-721 pour les titres fonciers
├── backend/
│   ├── server.js                  # Serveur REST API (Port 5000)
│   ├── database.js                # Gestionnaire SQLite natif (node:sqlite)
│   ├── agrishield.sqlite          # Fichier de base de données SQLite local
│   ├── pinataService.js           # Intégration Pinata Cloud IPFS & Gateway dédié
│   ├── weatherOracle.js           # Oracle météo autonome basé sur Open-Meteo API
│   ├── oracleScheduler.js         # Planificateur cron pour l'Oracle météo
│   ├── package.json               # Dépendances Node.js du backend
│   └── .env.example               # Modèle des variables d'environnement
├── dapp/
│   ├── index.html                 # Interface Web DApp (Tailwind CSS, FontAwesome)
│   └── app.js                     # Logique Web3, Ethers.js v5 & MetaMask
├── offchain_data/
│   ├── README.md                  # Documentation du stockage off-chain
│   ├── parcel_POL-1.json          # Exemple de métadonnées off-chain police 1
│   └── parcel_POL-2.json          # Exemple de métadonnées off-chain police 2
├── test/
│   └── AgriShield_Tests.sol       # Tests unitaires Solidity pour Remix VM
├── .gitignore                     # Exclusion des fichiers temporaires, caches & .env
└── README.md                      # Documentation officielle du projet
```

---

## 8. Environnement Technique & Versions

| Composant | Version Utilisée | Rôle dans le projet |
| :--- | :--- | :--- |
| **Solidity** | `^0.8.20` | Langage des Smart Contracts (EVM Cancun / Shanghai) |
| **OpenZeppelin Contracts** | `v5.x` | Standard ERC721URIStorage pour `ParcelNFT.sol` |
| **Node.js** | `v20.x` à `v26.7.0` | Exécution du serveur backend et de la base native `node:sqlite` |
| **Ganache UI / CLI** | `v7.9.x` (Port `7545`) | Simulateur de nœud Ethereum local avec comptes pré-financés |
| **MetaMask** | `v11.x` | Portefeuille Web3 et signature des transactions |
| **Ethers.js** | `v5.7.2` (DApp) / `v6.x` (Backend) | Connexion Web3 JSON-RPC et interaction avec les contrats |
| **IPFS / Pinata** | API REST v1/v2 Pinata | Stockage décentralisé des métadonnées et certificats fonciers |
| **Open-Meteo API** | v1 (Archive & Geocoding) | Données météorologiques réelles en temps réel et historiques |

---

## 9. Guide Pas à Pas : Installation et Déploiement

### Étape 1 : Cloner le Répertoire
```bash
git clone https://github.com/Sakamata0/AgriShield-DApp.git
cd AgriShield-DApp
```

### Étape 2 : Configurer et Démarrer le Backend
```bash
cd backend
npm install
cp .env.example .env
```
Éditez le fichier `.env` si vous souhaitez utiliser votre propre clé Pinata ou clé d'Oracle :
```env
PORT=5000
RPC_URL=http://127.0.0.1:7545
ORACLE_PRIVATE_KEY=0x...
CONTRACT_ADDRESS=0x...
PINATA_JWT=...
PINATA_GATEWAY=https://maroon-geographical-partridge-92.mypinata.cloud/ipfs/
```
Lancez le serveur backend :
```bash
npm start
# Le serveur démarre sur http://localhost:5000 avec SQLite et Pinata connectés
```

### Étape 3 : Déployer les Contrats sur Remix IDE (ou Ganache)
1. Ouvrez **[https://remix.ethereum.org](https://remix.ethereum.org)**.
2. Copiez `contracts/AgriShield.sol` et compilez avec Solidity `0.8.20`.
3. Sous l'onglet **Deploy & Run Transactions** :
   * Choisissez `Injected Provider - MetaMask` (relié à votre Ganache) ou `Remix VM`.
   * **Assureur (Compte 1)** : Déploie `AgriShield` en passant l'adresse de l'**Oracle (Compte 2)** en argument de constructeur `_weatherOracle`, avec une valeur de **2 ETH** dans le champ `Value` (financement initial du pool).
4. *(Optionnel)* Déployez `contracts/ParcelNFT.sol` pour les certificats fonciers.
5. Copiez l'adresse du contrat déployé.

### Étape 4 : Lancer l'Interface Web (DApp)
```bash
# Dans le dossier racine du projet ou dossier dapp/
cd dapp
python -m http.server 3000
```
1. Ouvrez votre navigateur sur **`http://localhost:3000`**.
2. Connectez votre compte MetaMask.
3. Renseignez l'adresse du contrat déployé dans le champ supérieur et cliquez sur **Connecter Contrat**.

---

## 10. Scénarios de Démonstration (Soutenance)

Le projet intègre des scénarios guidés directement testables depuis la DApp :

### 🟢 Scénario 1 : Chemin Nominal (Succès d'Indemnisation Autonome)
1. **Rôle Agriculteur :**
   * Renseignez une parcelle (ex. "Siliana - Parcelle Nord 14"), culture "Blé Dur", risque Sécheresse (&le; 20 mm).
   * Cliquez sur **Souscrire la Police** en versant la prime (0.05 ETH).
   * Le backend épingle les métadonnées complètes sur Pinata IPFS et stocke l'enregistrement en SQLite.
2. **Déclenchement Oracle Autonome :**
   * L'Oracle relève les conditions réelles via Open-Meteo ou via le script `node backend/weatherOracle.js`.
   * Dès qu'une valeur &le; 20 mm est transmise, l'événement `ClaimPaid` est émis par l'EVM.
   * **Résultat :** L'agriculteur reçoit instantanément l'indemnité de **0.25 ETH** sur son portefeuille.

### 🔴 Scénario 2 : Rejet de Sécurité RBAC (Attaque d'Usurpation de l'Oracle)
1. Depuis la DApp, sous l'encadré *Scénario 2*, cliquez sur le bouton **Simuler Attaque Oracle**.
2. L'agriculteur (ou un attaquant externe) tente d'appeler directement `reportWeatherData(policyId, 10)` pour s'auto-indemniser.
3. **Résultat :** L'EVM bloque immédiatement la transaction avec le message de revert :  
   `"AgriShield: Only authorized Weather Oracle allowed"`. Aucun fonds n'est transféré.

### 🔴 Scénario 3 : Rejet de Retrait Illicite (Protection du Séquestre)
1. Sous l'encadré *Scénario 3*, cliquez sur **Simuler Retrait Excessif**.
2. L'assureur tente de vider le pool alors que des fonds sont verrouillés pour garantir des polices actives.
3. **Résultat :** Rejet immédiat par l'EVM avec le revert :  
   `"AgriShield: Insufficient free liquidity (funds locked in active policies)"`. Les fonds des agriculteurs sont inviolables.

---

## 11. Perspectives d'Évolution Académiques

* **Réseau multi-oracles décentralisé :** Intégration d'un quorum de validation multi-stations pour éliminer tout point unique de défaillance.
* **Modèle actuariel dynamique :** Calcul algorithmique on-chain de la prime d'assurance en fonction de l'historique pluviométrique des 10 dernières années de la région.
* **Pools de réassurance communautaires :** Permettre à des investisseurs tiers de fournir de la liquidité au pool sous forme de parts de staking avec rendement partagé.

---

## 12. Licence & Auteurs

Ce projet est réalisé dans le cadre du cursus de Master IGL4 à la Faculté des Sciences de Tunis (FST).  
* **Auteurs :** Iskander Boughnimi & Ghazi Mouaddeb  
* **Licence :** MIT  
