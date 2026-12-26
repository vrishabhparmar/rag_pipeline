/**
 * Validate generated chunks before persisting.
 * Throws on hard errors; returns non-fatal warnings (e.g., < minChunkSize).
 */
export function validateGeneratedChunks(
    chunks,
    { projectId, documentRevisionId, chunkSetId, maxChunkSize = 510, minChunkSize = 30 }
) {
    if (!Array.isArray(chunks)) {
        throw new TypeError("Generated chunks must be an array.");
    }

    const seenIds = new Set();
    const warnings = [];

    chunks.forEach((chunk, index) => {
        if (!chunk || typeof chunk !== "object") {
            throw new TypeError(`Chunk at index ${index} must be an object.`);
        }
        if (typeof chunk.id !== "string" || !chunk.id.trim()) {
            throw new Error(`Chunk at index ${index} is missing a valid id.`);
        }
        if (seenIds.has(chunk.id)) {
            throw new Error(`Duplicate chunk id detected: ${chunk.id}`);
        }
        seenIds.add(chunk.id);

        if (chunk.projectId !== projectId) {
            throw new Error(`Chunk ${chunk.id} projectId mismatch.`);
        }
        if (chunk.documentRevisionId !== documentRevisionId) {
            throw new Error(`Chunk ${chunk.id} documentRevisionId mismatch.`);
        }
        if (chunk.chunkSetId !== chunkSetId) {
            throw new Error(`Chunk ${chunk.id} chunkSetId mismatch.`);
        }
        if (chunk.position !== index) {
            throw new Error(`Chunk ${chunk.id} expected position ${index}, got ${chunk.position}.`);
        }
        if (typeof chunk.text !== "string" || !chunk.text.trim()) {
            throw new Error(`Chunk ${chunk.id} has empty text.`);
        }
        if (!Number.isFinite(chunk.tokenCount) || chunk.tokenCount <= 0) {
            throw new Error(`Chunk ${chunk.id} has invalid tokenCount: ${chunk.tokenCount}.`);
        }
        if (chunk.tokenCount > maxChunkSize) {
            throw new Error(
                `Chunk ${chunk.id} exceeds maxChunkSize (${chunk.tokenCount} > ${maxChunkSize}).`
            );
        }

        const startPage = chunk.metadata?.startPage;
        const endPage = chunk.metadata?.endPage;
        if (!Number.isInteger(startPage) || startPage <= 0 || !Number.isInteger(endPage) || endPage < startPage) {
            throw new Error(`Chunk ${chunk.id} has invalid page metadata.`);
        }

        if (chunk.tokenCount < minChunkSize) {
            warnings.push({
                code: "SMALL_CHUNK",
                chunkId: chunk.id,
                position: index,
                tokenCount: chunk.tokenCount,
                message: `Chunk ${index} (${chunk.tokenCount} tokens) is below minChunkSize (${minChunkSize}).`,
            });
        }
    });

    return { valid: true, warnings };
}