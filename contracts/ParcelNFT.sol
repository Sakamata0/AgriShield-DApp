// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";

/**
 * @title ParcelNFT — AgriShield Parcel Land Certificate
 *
 * @notice Each agricultural parcel is represented as a unique ERC-721 NFT
 *         minted to the farmer who owns that land.
 *
 * @dev Farmers can freely transfer their parcel NFTs to other farmers,
 *      representing real-world land sales.
 *
 *      Built-in marketplace:
 *        - A seller lists their parcel at a price (in wei). Price 0 = not for sale.
 *        - Any buyer sends the exact ETH amount to buyParcel() and receives the NFT instantly.
 *        - The seller receives the payment atomically in the same transaction.
 *        - Normal ERC-721 transfers (transferFrom / safeTransferFrom) also work
 *          freely for gifting or off-chain-agreed sales.
 *        - Any transfer (buy or direct) automatically clears the sale listing.
 *
 * @author Iskander Boughnimi & Ghazi Mouaddeb
 */
contract ParcelNFT is ERC721URIStorage {

    // ==========================================
    // STRUCTS
    // ==========================================

    struct ParcelData {
        string  farmLocation;      // e.g. "Siliana - Parcelle Nord 14"
        string  cropType;          // e.g. "Blé Dur / Céréales"
        string  ipfsMetadataHash;  // IPFS CID pointing to full off-chain deed
        uint256 linkedPolicyId;    // Corresponding AgriShield policy ID (0 if unlinked)
        address originalFarmer;    // The wallet that originally received this NFT
        uint256 mintedAt;          // Block timestamp at minting
    }

    // ==========================================
    // STATE VARIABLES
    // ==========================================

    address public immutable insurerAdmin;

    /// Auto-incrementing token ID counter (starts at 1)
    uint256 private _nextTokenId = 1;

    /// tokenId → parcel metadata
    mapping(uint256 => ParcelData) private _parcels;

    /// farmer address → list of tokenIds they currently hold
    mapping(address => uint256[]) private _farmerTokens;

    /// tokenId → sale price in wei (0 = not listed for sale)
    mapping(uint256 => uint256) public salePrice;

    // ==========================================
    // EVENTS
    // ==========================================

    event ParcelMinted(
        uint256 indexed tokenId,
        address indexed farmer,
        string  farmLocation,
        string  cropType,
        uint256 linkedPolicyId,
        string  ipfsMetadataHash
    );

    event ParcelListed(
        uint256 indexed tokenId,
        address indexed seller,
        uint256 price
    );

    event ParcelDelisted(
        uint256 indexed tokenId,
        address indexed seller
    );

    event ParcelSold(
        uint256 indexed tokenId,
        address indexed seller,
        address indexed buyer,
        uint256 price
    );

    event PolicyLinked(
        uint256 indexed tokenId,
        uint256 indexed policyId
    );

    // ==========================================
    // MODIFIER
    // ==========================================

    modifier onlyInsurer() {
        require(msg.sender == insurerAdmin, "ParcelNFT: Only insurer admin");
        _;
    }

    // ==========================================
    // CONSTRUCTOR
    // ==========================================

    constructor() ERC721("AgriShield Parcel", "AGRNFT") {
        insurerAdmin = msg.sender;
    }

    // ==========================================
    // INTERNAL HOOK — clear listing on any transfer
    // ==========================================

    /**
     * @dev Called by OpenZeppelin on every token lifecycle event (mint, transfer, burn).
     *      We use it to automatically clear any active sale listing whenever a token moves,
     *      so a buyer cannot pay the old price after the parcel has already changed hands.
     */
    function _update(
        address to,
        uint256 tokenId,
        address auth
    ) internal override returns (address) {
        address from = _ownerOf(tokenId);

        // Clear sale listing on any transfer (not on mint where from == address(0))
        if (from != address(0) && salePrice[tokenId] > 0) {
            delete salePrice[tokenId];
        }

        // Update the _farmerTokens index:
        // Remove tokenId from the previous owner's list
        if (from != address(0)) {
            _removeFromFarmerList(from, tokenId);
        }
        // Add tokenId to the new owner's list
        if (to != address(0)) {
            _farmerTokens[to].push(tokenId);
        }

        return super._update(to, tokenId, auth);
    }

    // ==========================================
    // MINTING (Insurer Admin only)
    // ==========================================

    /**
     * @notice Mints a parcel NFT to a farmer.
     *
     * @param _farmer           Wallet address of the parcel owner.
     * @param _farmLocation     Human-readable location, e.g. "Siliana - Parcelle Nord 14".
     * @param _cropType         Crop cultivated on the parcel, e.g. "Blé Dur".
     * @param _ipfsMetadataHash IPFS CID of the full off-chain parcel deed JSON.
     * @param _linkedPolicyId   AgriShield policy ID to link (pass 0 if not yet subscribed).
     * @param _tokenURI         Full token URI (typically ipfs://<CID>).
     * @param _initialPrice     Initial sale price in wei. Pass 0 to mint as not-for-sale.
     *
     * @return tokenId The newly minted token ID.
     */
    function mintParcel(
        address _farmer,
        string  calldata _farmLocation,
        string  calldata _cropType,
        string  calldata _ipfsMetadataHash,
        uint256 _linkedPolicyId,
        string  calldata _tokenURI,
        uint256 _initialPrice
    ) external onlyInsurer returns (uint256) {
        require(_farmer != address(0), "ParcelNFT: Invalid farmer address");
        require(bytes(_farmLocation).length > 0, "ParcelNFT: Farm location required");

        uint256 tokenId = _nextTokenId++;

        _safeMint(_farmer, tokenId);
        _setTokenURI(tokenId, _tokenURI);

        _parcels[tokenId] = ParcelData({
            farmLocation:     _farmLocation,
            cropType:         _cropType,
            ipfsMetadataHash: _ipfsMetadataHash,
            linkedPolicyId:   _linkedPolicyId,
            originalFarmer:   _farmer,
            mintedAt:         block.timestamp
        });

        // Optionally list for sale at mint time
        if (_initialPrice > 0) {
            salePrice[tokenId] = _initialPrice;
            emit ParcelListed(tokenId, _farmer, _initialPrice);
        }

        emit ParcelMinted(
            tokenId,
            _farmer,
            _farmLocation,
            _cropType,
            _linkedPolicyId,
            _ipfsMetadataHash
        );

        return tokenId;
    }

    // ==========================================
    // MARKETPLACE — List, Delist, Buy
    // ==========================================

    /**
     * @notice Owner lists their parcel for sale at a given price.
     * @dev Set `_price` to 0 to remove the listing (delist).
     *
     * @param _tokenId  The parcel token ID to list.
     * @param _price    Sale price in wei. 0 = remove listing.
     */
    function listParcel(uint256 _tokenId, uint256 _price) external {
        require(ownerOf(_tokenId) == msg.sender, "ParcelNFT: You do not own this parcel");

        salePrice[_tokenId] = _price;

        if (_price > 0) {
            emit ParcelListed(_tokenId, msg.sender, _price);
        } else {
            emit ParcelDelisted(_tokenId, msg.sender);
        }
    }

    /**
     * @notice Buys a listed parcel by sending the exact ETH sale price.
     * @dev The NFT is transferred to the buyer and the seller receives the ETH
     *      atomically in the same transaction. The listing is cleared automatically
     *      by the _update() hook.
     *
     * @param _tokenId The parcel token ID to purchase.
     */
    function buyParcel(uint256 _tokenId) external payable {
        uint256 price = salePrice[_tokenId];
        require(price > 0, "ParcelNFT: This parcel is not listed for sale");
        require(msg.value == price, "ParcelNFT: Incorrect ETH amount sent");

        address seller = ownerOf(_tokenId);
        require(seller != msg.sender, "ParcelNFT: You already own this parcel");

        // Transfer NFT from seller to buyer
        // _update() hook fires here: clears salePrice and updates _farmerTokens
        _transfer(seller, msg.sender, _tokenId);

        // Pay the seller
        (bool success, ) = payable(seller).call{value: msg.value}("");
        require(success, "ParcelNFT: ETH transfer to seller failed");

        emit ParcelSold(_tokenId, seller, msg.sender, price);
    }

    // ==========================================
    // ADMIN — Link policy after minting
    // ==========================================

    /**
     * @notice Links or updates the AgriShield policy ID on a parcel token.
     * @dev Only the insurer admin can call this.
     *
     * @param _tokenId   The parcel NFT token ID.
     * @param _policyId  The on-chain policy ID from AgriShield.sol.
     */
    function linkPolicy(uint256 _tokenId, uint256 _policyId) external onlyInsurer {
        require(_ownerOf(_tokenId) != address(0), "ParcelNFT: Token does not exist");
        _parcels[_tokenId].linkedPolicyId = _policyId;
        emit PolicyLinked(_tokenId, _policyId);
    }

    // ==========================================
    // VIEW / GETTER FUNCTIONS
    // ==========================================

    /**
     * @notice Returns all parcel token IDs currently held by a farmer address.
     */
    function getFarmerParcels(address _farmer) external view returns (uint256[] memory) {
        return _farmerTokens[_farmer];
    }

    /**
     * @notice Returns the full on-chain metadata struct for a given token.
     */
    function getParcelData(uint256 _tokenId) external view returns (ParcelData memory) {
        require(_ownerOf(_tokenId) != address(0), "ParcelNFT: Token does not exist");
        return _parcels[_tokenId];
    }

    /**
     * @notice Returns whether a parcel is listed for sale and at what price.
     * @return listed  True if the parcel is currently listed.
     * @return price   The sale price in wei (0 if not listed).
     */
    function getListingInfo(uint256 _tokenId) external view returns (bool listed, uint256 price) {
        price  = salePrice[_tokenId];
        listed = price > 0;
    }

    /**
     * @notice Returns the total number of parcel NFTs ever minted.
     */
    function totalMinted() external view returns (uint256) {
        return _nextTokenId - 1;
    }

    // ==========================================
    // INTERNAL HELPERS
    // ==========================================

    /**
     * @dev Removes a tokenId from a farmer's _farmerTokens array.
     *      Swaps the target element with the last element and pops — O(1) removal.
     */
    function _removeFromFarmerList(address farmer, uint256 tokenId) internal {
        uint256[] storage tokens = _farmerTokens[farmer];
        uint256 len = tokens.length;
        for (uint256 i = 0; i < len; i++) {
            if (tokens[i] == tokenId) {
                tokens[i] = tokens[len - 1];
                tokens.pop();
                break;
            }
        }
    }
}
