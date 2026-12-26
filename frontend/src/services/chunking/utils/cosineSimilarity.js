export function cosineSimilarity(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b)) {
        throw new TypeError("Both embeddings must be arrays.");
    }

    if (a.length === 0 || a.length !== b.length) {
        throw new Error("Embeddings must have the same non-zero dimensions.");
    }

    let dotProduct = 0;
    let magnitudeA = 0;
    let magnitudeB = 0;

    for (let i = 0; i < a.length; i++) {
        dotProduct += a[i] * b[i];
        magnitudeA += a[i] * a[i];
        magnitudeB += b[i] * b[i];
    }

    if (magnitudeA === 0 || magnitudeB === 0) {
        throw new Error("Cannot compare zero-magnitude embeddings.");
    }

    const similarity =
        dotProduct / (Math.sqrt(magnitudeA) * Math.sqrt(magnitudeB));

    // Protect against floating-point rounding outside [-1, 1].
    return Math.max(-1, Math.min(1, similarity));
}