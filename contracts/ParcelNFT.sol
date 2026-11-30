// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";

/**
 * @title ParcelNFT — AgriShield Soulbound Parcel Certificate
 *
 * @notice Each agricultural parcel is represented as a unique, non-transferable
 *         (soulbound) NFT minted exclusively to the registered farmer who owns it.
 *
 * @dev Key properties:
 *   - ERC-721 compliant token with on-chain parcel metadata.
 *   - SOULBOUND: all transfer, approval, and operator functions are permanently
 *     disabled after minting. The token is forever tied to the farmer's wallet.
 *   - Only the insurer admin (deployer) can mint new parcel NFTs.
 *   - Each NFT stores the parcel's farm location, crop type, IPFS metadata CID,
 *     and an optional link to the corresponding AgriShield policy ID.
 *   - Designed to be used alongside AgriShield.sol in Remix IDE / Ganache.
 *
 * @author Iskander Boughnimi & Ghazi Mouaddeb
 */
contract ParcelNFT is ERC721URIStorage {

    // ==========================================
    // STRUCTS
    // ==========================================

    struct ParcelData {
        string   farmLocation;      // e.g. "Siliana - Parcelle Nord 14"
        string   cropType;          // e.g. "Blé Dur / Céréales"
        string   ipfsMetadataHash;  // IPFS CID pointing to full off-chain deed
        uint256  linkedPolicyId;    // Corresponding AgriShield policy ID (0 if unlinked)
        address  farmer;            // The wallet address that owns (and always will own) this NFT
        uint256  mintedAt;          // Block timestamp at minting
    }

    // ==========================================
    // STATE VARIABLES
    // ==========================================

    address public immutable insurerAdmin;

    /// Auto-incrementing token ID counter (starts at 1)
    uint256 private _nextTokenId = 1;

    /// tokenId → parcel metadata
    mapping(uint256 => ParcelData) private _parcels;

    /// farmer address → list of tokenIds they hold
    mapping(address => uint256[]) private _farmerTokens;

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

    /**
     * @notice Deploys the ParcelNFT contract.
     * @dev The deployer becomes the permanent insurer admin.
     */
    constructor() ERC721("AgriShield Parcel", "AGRNFT") {
        insurerAdmin = msg.sender;
    }

    // ==========================================
    // SOULBOUND ENFORCEMENT
    // Block every path that could move the token after minting.
    // ==========================================

    /**
     * @dev Internal hook called by OZ ERC-721 on every token lifecycle event.
     *      We allow minting (from == address(0)) and burning, but block all transfers.
     */
    function _update(
        address to,
        uint256 tokenId,
        address auth
    ) internal override returns (address) {
        address from = _ownerOf(tokenId);

        // Block transfers: from is not zero (not a mint) and to is not zero (not a burn)
        require(
            from == address(0) || to == address(0),
            "ParcelNFT: Soulbound token — transfers are permanently disabled"
        );

        return super._update(to, tokenId, auth);
    }

    /**
     * @dev Disable approvals — there is no point approving a transfer that can never happen.
     */
    function approve(address, uint256) public pure override(ERC721) {
        revert("ParcelNFT: Soulbound token — approvals are disabled");
    }

    /**
     * @dev Disable operator approvals for the same reason.
     */
    function setApprovalForAll(address, bool) public pure override(ERC721) {
        revert("ParcelNFT: Soulbound token — approvals are disabled");
    }

    // ==========================================
    // MINTING (Insurer Admin only)
    // ==========================================

    /**
     * @notice Mints a soulbound parcel NFT to a farmer.
     *
     * @dev The token is immediately locked to `_farmer`'s address.
     *      No one — not even the insurer — can move it afterwards.
     *
     * @param _farmer           Wallet address of the parcel owner (must be non-zero).
     * @param _farmLocation     Human-readable location, e.g. "Siliana - Parcelle Nord 14".
     * @param _cropType         Crop cultivated on the parcel, e.g. "Blé Dur".
     * @param _ipfsMetadataHash IPFS CID of the full off-chain parcel deed JSON.
     * @param _linkedPolicyId   AgriShield policy ID to link (pass 0 if not yet subscribed).
     * @param _tokenURI         Full token URI (typically ipfs://<CID>).
     *
     * @return tokenId The newly minted token ID.
     */
    function mintParcel(
        address _farmer,
        string  calldata _farmLocation,
        string  calldata _cropType,
        string  calldata _ipfsMetadataHash,
        uint256 _linkedPolicyId,
        string  calldata _tokenURI
    ) external onlyInsurer returns (uint256) {
        require(_farmer != address(0), "ParcelNFT: Invalid farmer address");
        require(bytes(_farmLocation).length > 0, "ParcelNFT: Farm location required");

        uint256 tokenId = _nextTokenId++;

        // Mint the token (goes through _update, allowed because from == address(0))
        _safeMint(_farmer, tokenId);
        _setTokenURI(tokenId, _tokenURI);

        // Store on-chain parcel metadata
        _parcels[tokenId] = ParcelData({
            farmLocation:     _farmLocation,
            cropType:         _cropType,
            ipfsMetadataHash: _ipfsMetadataHash,
            linkedPolicyId:   _linkedPolicyId,
            farmer:           _farmer,
            mintedAt:         block.timestamp
        });

        // Track which tokens this farmer holds
        _farmerTokens[_farmer].push(tokenId);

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

    /**
     * @notice Links or updates the AgriShield policy ID associated with a parcel token.
     * @dev Useful when the farmer subscribes to a policy after the NFT has been minted.
     *      Only the insurer admin can call this.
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
     * @notice Returns all parcel token IDs owned by a given farmer address.
     * @param _farmer The farmer's wallet address.
     * @return Array of token IDs.
     */
    function getFarmerParcels(address _farmer) external view returns (uint256[] memory) {
        return _farmerTokens[_farmer];
    }

    /**
     * @notice Returns the full on-chain metadata struct for a given token.
     * @param _tokenId The parcel token ID.
     * @return ParcelData struct with all stored fields.
     */
    function getParcelData(uint256 _tokenId) external view returns (ParcelData memory) {
        require(_ownerOf(_tokenId) != address(0), "ParcelNFT: Token does not exist");
        return _parcels[_tokenId];
    }

    /**
     * @notice Returns the total number of parcel NFTs ever minted.
     */
    function totalMinted() external view returns (uint256) {
        return _nextTokenId - 1;
    }
}
