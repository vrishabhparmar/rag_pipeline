import { EmbeddingProvider } from "../../interfaces/EmbeddingProvider";
import { EmbeddingWorkerClient } from "../../../workers/client/EmbeddingWorkerClient";

export class TransformersEmbeddingProvider extends EmbeddingProvider {
    constructor() {
        super();
        /** @type {EmbeddingWorkerClient | null} */
        this.client = null;

        /** @type {string | null} */
        this.modelId = null;

        /** @type {"idle" | "loading" | "ready" | "error"} */
        this.status = "idle";

        /** @type {number | null} */
        this.dimensions = null;

        /** @type {"wasm" | "webgpu"}  */
        this.device = null

        this.capabilities = null
    }
    /** Loads embedding model
     * 
     * @param {Object} param0 
     * @param {string} param0.modelId 
     * @param {function(Object): void} param0.onProgress 
     * @returns {Promise<{modelId: string, status: "loading" | "ready" | "error"}>} */
    async initialize({ modelId, device = "wasm", dtype, onProgress }) {

        if (this.status === "loading") {
            throw new Error("Embedding model is already loading.");
        }

        if (!modelId) {
            throw new Error("An embedding model ID is required.");
        }

        if (!["wasm", "webgpu"].includes(device)) {
            throw new Error(`Unsupported execution device: ${device}`);
        }

        if (device === "webgpu" && !navigator.gpu) {
            throw new Error("WebGPU is not available in this browser.");
        }

        this.status = "loading";

        const client = new EmbeddingWorkerClient();
        this.client = client;


        try {

            const result = await client.initialize(
                { modelId, device, dtype },
                onProgress
            )

            this.modelId = modelId;
            this.device = device
            this.status = "ready";
            this.capabilities = {
                modelMaxLength: result.modelMaxLength,
                maxPositionEmbeddings: result.maxPositionEmbeddings,
                maxSequenceLength: result.maxSequenceLength,
                maxContentTokens: result.maxContentTokens
            }

            return {
                modelId,
                device,
                status: this.status,
                capabilities: this.capabilities
            };

        } catch (error) {

            this.client = null;
            this.modelId = null;
            this.device = null;
            this.capabilities = null;
            this.status = "error";

            throw error;
        }
    }

    /** 
     * Generates embeddings for a list of texts. 
     * 
     * @param {string[]} texts Array of texts to embed.
     * @returns {Promise<number[][]>} Array of embedding vectors.
     * @throws {Error} If the model is not initialized or texts are invalid.
     */
    async embed(texts, { batchSize = 16, allowTruncation = false, onProgress } = {}) {
        if (!this.client || this.status !== "ready") {
            throw new Error("Embedding model is not initialized.");
        }

        if (!Array.isArray(texts) || texts.length === 0) {
            throw new Error("Provide at least one text.");
        }

        if (!Number.isInteger(batchSize) || batchSize <= 0) {
            throw new Error("Batch size must be a positive integer.");
        }

        if (texts.some((text) => typeof text !== "string" || !text.trim())) {
            throw new Error("All inputs must be non-empty strings.");
        }

        return this.client.embed(texts, {
            batchSize,
            allowTruncation,
            onProgress,
        });
    }

    async dispose() {
        if (!this.client) {
            this.status = "idle";
            return;
        }

        const client = this.client;

        this.status = "unloading";

        try {
            await client.dispose();
        } finally {
            this.client = null;
            this.modelId = null;
            this.device = null;
            this.capabilities = null;
            this.status = "idle";
        }
    }
}