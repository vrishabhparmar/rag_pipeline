/** Actual model initialization and inference. */


import { pipeline, env } from "@huggingface/transformers";

import {
    EMBEDDING_WORKER_MESSAGES,
    createSuccessMessage,
    createErrorMessage,
    createProgressMessage,
} from "./protocols/EmbeddingMessages.js";

// Worker state
let extractor = null;
let currentModelId = null;
let currentDevice = null;

const { INITIALIZE, EMBED, DISPOSE } = EMBEDDING_WORKER_MESSAGES;

function sendMessage(message) {
    self.postMessage(message);
}

async function initializeModel(requestId, config) {
    const {
        modelId,
        device = "wasm",
        dtype,
    } = config;

    if (extractor && currentModelId === modelId && currentDevice === device) {
        sendMessage(
            createSuccessMessage(requestId, {
                status: "ready",
                modelId,
                cached: true,
            })
        );
        return;
    }

    // Dispose of the previous model before switching.
    if (extractor) {
        await disposeModel();
    }

    try {
        env.allowLocalModels = false;

        extractor = await pipeline("feature-extraction", modelId, {
            device,
            ...(dtype ? { dtype } : {}),
            progress_callback: (progress) => {
                sendMessage(
                    createProgressMessage(requestId, progress)
                );
            },
        });

        currentModelId = modelId;
        currentDevice = device;

        sendMessage(
            createSuccessMessage(requestId, {
                status: "ready",
                modelId,
                device,
            })
        );
    } catch (error) {
        extractor = null;
        currentModelId = null;
        currentDevice = null;

        sendMessage(createErrorMessage(requestId, error));
    }
}

async function generateEmbeddings(requestId, payload) {
    if (!extractor) {
        sendMessage(
            createErrorMessage(
                requestId,
                new Error("Embedding model is not initialized.")
            )
        );
        return;
    }

    const { texts, batchSize = 16 } = payload;

    if (
        !Array.isArray(texts) ||
        texts.length === 0 ||
        texts.some((text) => typeof text !== "string" || !text.trim())
    ) {
        sendMessage(
            createErrorMessage(
                requestId,
                new Error("Provide a non-empty array of valid texts.")
            )
        );
        return;
    }

    if (!Number.isInteger(batchSize) || batchSize <= 0) {
        sendMessage(
            createErrorMessage(
                requestId,
                new Error("Batch size must be a positive integer.")
            )
        );
        return;
    }

    try {
        const allEmbeddings = [];

        for (let i = 0; i < texts.length; i += batchSize) {
            const batch = texts.slice(i, i + batchSize);
            /** 
             * @description
             * Extracts embeddings from text
             * Mean pooling: The transformer produces token-level representations i.e One 
             *              vector per token. Mean pooling combines those representations into one 
             *              sentence-level vector.
             * Normalization: resultant vector is normalized to unit length vector. This 
             *              makes the vectors more suitable for cosine similarity calculations.
             *              It applies L2 Normalization as an explicit post-processing step.
             * 
             * @returns {Promise<number[][]>} Array of embedding vectors.
             * @throws {Error} If the model is not initialized or texts are invalid.
             */
            const output = await extractor(batch, {
                pooling: "mean",
                normalize: true,
            });

            allEmbeddings.push(...output.tolist());

            sendMessage(
                createProgressMessage(requestId, {
                    status: "embedding",
                    completed: allEmbeddings.length,
                    total: texts.length,
                    progress: Math.round(
                        (allEmbeddings.length / texts.length) * 100
                    ),
                })
            );
        }

        sendMessage(
            createSuccessMessage(requestId, {
                embeddings: allEmbeddings,
            })
        );
    } catch (error) {
        sendMessage(createErrorMessage(requestId, error));
    }
}

async function disposeModel() {
    if (extractor) {
        try {
            await extractor.dispose();
        } catch (error) {
            // Continue clearing worker state even if disposal fails.
            console.error("Failed to dispose embedding model:", error);
        }
    }

    extractor = null;
    currentModelId = null;
    currentDevice = null;
}

async function handleMessage(event) {
    const { type, requestId, payload = {} } = event.data;

    switch (type) {
        case INITIALIZE:
            await initializeModel(requestId, payload);
            break;

        case EMBED:
            await generateEmbeddings(requestId, payload);
            break;

        case DISPOSE:
            await disposeModel();

            sendMessage(
                createSuccessMessage(requestId, {
                    status: "disposed",
                })
            );
            break;

        default:
            sendMessage(
                createErrorMessage(
                    requestId,
                    new Error(`Unknown worker message type: ${type}`)
                )
            );
    }
}

self.addEventListener("message", (event) => {
    handleMessage(event).catch((error) => {
        sendMessage(createErrorMessage(event.data?.requestId, error));
    });
});
