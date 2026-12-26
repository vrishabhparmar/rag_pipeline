/** @abstract */
export class EmbeddingService {
    /**
     * @param {Array<Object>} chunks
     * @param {{ onProgress?: (p: Object) => void, onBatch?: (records: Array<Object>) => Promise<void>, signal?: AbortSignal, modelKey?: string }} [options]
     */
    async generateForChunks(chunks, options) {
        throw new Error("generateForChunks() must be implemented");
    }
}