/**
 * Interface for embedding providers
 */
export class EmbeddingProvider {
    /** loads embedding model */
    async initialize() {
        throw new Error("initialize() must be implemented");
    }
    /** Converts one or more texts into vectors */
    async embed() {
        throw new Error("embed() must be implemented");
    }
    /** release the model resources */
    async dispose() {
        throw new Error("dispose() must be implemented");
    }
}