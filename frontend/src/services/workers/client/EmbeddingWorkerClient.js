/** Communication between the main thread and worker. */

import {
    EMBEDDING_WORKER_MESSAGES,
} from "../protocols/EmbeddingMessages.js";

export class EmbeddingWorkerClient {
    constructor() {
        console.log("EmbeddingWorkerClient:constructor")
        /** This is a Vite compatible way to create a module worker. Vite can recognize the worker dependency and bundle it correctly during development and production builds. */
        this.worker = new Worker(
            new URL("../embedding.worker.js", import.meta.url),
            { type: "module" }
        );

        this.pendingRequests = new Map();
        this.operationQueue = Promise.resolve();

        this.disposing = false;
        this.disposed = false;
        this.workerFailed = false;

        this.worker.addEventListener("message", (event) => {
            this.handleMessage(event.data);
        });

        this.worker.addEventListener("error", (event) => {
            this.handleWorkerError(
                new Error(event.message || "Embedding worker failed.")
            );
        });

        this.worker.addEventListener("messageerror", () => {
            this.handleWorkerError(
                new Error("Failed to deserialize worker message.")
            );
        });
    }

    generateRequestId() {
        return crypto.randomUUID();
    }

    handleMessage(message) {
        const { type, requestId, payload = {} } = message;

        const request = this.pendingRequests.get(requestId);

        if (!request) {
            return;
        }

        switch (type) {
            case EMBEDDING_WORKER_MESSAGES.PROGRESS:
                try {
                    request.onProgress?.(payload);
                } catch (error) {
                    console.error("Progress callback failed:", error);
                }
                break;

            case EMBEDDING_WORKER_MESSAGES.SUCCESS:
                this.pendingRequests.delete(requestId);
                request.resolve(payload);
                break;

            case EMBEDDING_WORKER_MESSAGES.ERROR:
                this.pendingRequests.delete(requestId);
                request.reject(
                    new Error(payload.message || "Worker operation failed.")
                );
                break;

            default:
                console.warn("Unknown worker response:", message);
        }
    }

    handleWorkerError(error) {
        this.workerFailed = true;

        for (const request of this.pendingRequests.values()) {
            request.reject(error);
        }

        this.pendingRequests.clear();
    }

    sendRequest(type, payload = {}, onProgress) {
        if (this.workerFailed) {
            return Promise.reject(
                new Error("Embedding worker is unavailable.")
            );
        }

        const requestId = this.generateRequestId();

        return new Promise((resolve, reject) => {
            this.pendingRequests.set(requestId, {
                resolve,
                reject,
                onProgress,
            });

            try {
                this.worker.postMessage({
                    type,
                    requestId,
                    payload,
                });
            } catch (error) {
                this.pendingRequests.delete(requestId);
                reject(error);
            }
        });
    }

    enqueue(type, payload = {}, onProgress) {
        const operation = this.operationQueue.then(() =>
            this.sendRequest(type, payload, onProgress)
        );

        // A failed operation must not break the queue.
        this.operationQueue = operation.catch(() => { });

        return operation;
    }

    initialize(config, onProgress) {
        if (this.disposing || this.disposed) {
            return Promise.reject(
                new Error("Embedding worker is being disposed.")
            );
        }

        return this.enqueue(
            EMBEDDING_WORKER_MESSAGES.INITIALIZE,
            config,
            onProgress
        );
    }

    embed(texts, { batchSize = 16, onProgress } = {}) {
        if (this.disposing || this.disposed) {
            return Promise.reject(
                new Error("Embedding worker is not available.")
            );
        }

        return this.enqueue(
            EMBEDDING_WORKER_MESSAGES.EMBED,
            { texts, batchSize },
            onProgress
        ).then((result) => result.embeddings);
    }

    async dispose() {
        if (this.disposed) {
            return;
        }

        if (this.disposePromise) {
            return this.disposePromise;
        }

        this.disposing = true;

        this.disposePromise = (async () => {
            try {
                if (!this.workerFailed) {
                    await this.enqueue(
                        EMBEDDING_WORKER_MESSAGES.DISPOSE
                    );
                }
            } finally {
                this.worker.terminate();
                this.disposed = true;
                this.disposing = false;
            }
        })();

        return this.disposePromise;
    }
}
