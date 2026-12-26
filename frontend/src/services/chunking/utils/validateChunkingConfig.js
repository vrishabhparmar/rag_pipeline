export const DEFAULT_CHUNKING_CONFIG = {
    chunkSize: 400,
    overlap: 50,
    minChunkSize: 30,
    maxChunkSize: 510,
    strategy: "fixed-size",
};

/**
 * Validate and normalize chunking configuration without mutating invalid inputs.
 *
 * @param {Object} [config]
 * @param {{ modelMaxContentTokens?: number | null }} [options]
 */
export function validateChunkingConfig(config = {}, { modelMaxContentTokens } = {}) {
    if (config === null || typeof config !== "object" || Array.isArray(config)) {
        throw new TypeError("Chunking config must be a plain object.");
    }

    const resolved = {
        ...DEFAULT_CHUNKING_CONFIG,
        ...config,
    };

    const { chunkSize, overlap, minChunkSize, maxChunkSize, strategy } = resolved;

    if (typeof strategy !== "string" || !strategy.trim()) {
        throw new TypeError("strategy must be a non-empty string.");
    }

    if (!Number.isInteger(chunkSize) || chunkSize <= 0) {
        throw new RangeError("chunkSize must be a positive integer.");
    }

    if (!Number.isInteger(overlap) || overlap < 0) {
        throw new RangeError("overlap must be a non-negative integer.");
    }

    if (!Number.isInteger(minChunkSize) || minChunkSize <= 0) {
        throw new RangeError("minChunkSize must be a positive integer.");
    }

    if (!Number.isInteger(maxChunkSize) || maxChunkSize <= 0) {
        throw new RangeError("maxChunkSize must be a positive integer.");
    }

    if (chunkSize > maxChunkSize) {
        throw new RangeError(
            `chunkSize (${chunkSize}) must not exceed maxChunkSize (${maxChunkSize}).`
        );
    }

    if (overlap >= chunkSize) {
        throw new RangeError(
            `overlap (${overlap}) must be smaller than chunkSize (${chunkSize}).`
        );
    }

    if (minChunkSize > chunkSize) {
        throw new RangeError(
            `minChunkSize (${minChunkSize}) must not exceed chunkSize (${chunkSize}).`
        );
    }

    if (
        Number.isInteger(modelMaxContentTokens) &&
        modelMaxContentTokens > 0 &&
        chunkSize > modelMaxContentTokens
    ) {
        throw new RangeError(
            `chunkSize (${chunkSize}) exceeds the embedding model's effective content limit (${modelMaxContentTokens}).`
        );
    }

    if (
        resolved.separators !== undefined &&
        (!Array.isArray(resolved.separators) ||
            resolved.separators.some((s) => typeof s !== "string"))
    ) {
        throw new TypeError("separators must be an array of strings.");
    }

    if (resolved.similarityThreshold !== undefined) {
        if (
            typeof resolved.similarityThreshold !== "number" ||
            Number.isNaN(resolved.similarityThreshold) ||
            resolved.similarityThreshold < -1 ||
            resolved.similarityThreshold > 1
        ) {
            throw new RangeError("similarityThreshold must be a number between -1 and 1.");
        }
    }

    if (resolved.embeddingBatchSize !== undefined) {
        if (!Number.isInteger(resolved.embeddingBatchSize) || resolved.embeddingBatchSize <= 0) {
            throw new RangeError("embeddingBatchSize must be a positive integer.");
        }
    }

    return resolved;
}