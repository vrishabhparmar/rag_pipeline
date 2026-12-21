import { ModelManager } from "../interfaces/ModelManager";
import { WEBLLM_MODELS } from '../../providers/config/modelCatelog';
import { WebLLMProvider } from '../../providers/implementations/llm/WebLLMProvider';

/**
 * 
 */
export class WebLLMModelManager extends ModelManager {
    constructor() {
        super()

        this.provider = null;

        this.state = {
            status: "idle",
            currentModelId: null,
            progress: 0,
            progressText: "",
            error: null,
            activeOperation: null,
        };

        this.listeners = new Set();
    }

    getSnapshot() {
        return { ...this.state };
    }

    subscribe(listener) {
        this.listeners.add(listener);

        return () => {
            this.listeners.delete(listener);
        };
    }

    notify() {
        const snapshot = this.getSnapshot();

        this.listeners.forEach((listener) => {
            listener(snapshot);
        });
    }

    updateState(updates) {
        this.state = {
            ...this.state,
            ...updates,
        };

        this.notify();
    }
    /**
     * This handles the Operation Locking scenario
     * Consider a scenario where User starts generating a response. 
     * While the model is generating, user selects another model.
     * The generation operation may still be using the engine.
     * 
     * We dont want this. 
     * 
     * assertIdle() method prevents another operation from starting while one is active.
     */
    assertIdle() {
        if (this.state.activeOperation) {
            throw new Error(
                `Cannot perform this operation. ${this.state.activeOperation} is in progress.`
            );
        }
    }

    async runOperation(operation, callback) {
        this.assertIdle();

        this.updateState({
            activeOperation: operation,
            error: null,
        });

        try {
            return await callback();
        } catch (error) {
            this.updateState({
                error: error.message || "An unexpected error occurred.",
            });

            throw error;
        } finally {
            this.updateState({
                activeOperation: null,
            });
        }
    }

    async loadModel(modelKey) {
        return this.runOperation("load", async () => {
            const model = WEBLLM_MODELS.find(
                (item) => item.id === modelKey
            );

            if (!model) {
                throw new Error(`Unknown model: ${modelKey}`);
            }

            if (
                this.provider &&
                this.state.currentModelId === modelKey &&
                this.state.status === "ready"
            ) {
                return this.getSnapshot();
            }

            // Release the currently loaded model before switching.
            await this.unloadCurrentModel();

            this.updateState({
                status: "loading",
                currentModelId: null,
                progress: 0,
                progressText: "Initializing model...",
                error: null,
            });

            const provider = new WebLLMProvider();
            this.provider = provider;

            try {
                await provider.initialize({
                    modelId: model.modelId,

                    onProgress: (progress) => {
                        this.updateState({
                            progress:
                                typeof progress.progress === "number"
                                    ? progress.progress
                                    : this.state.progress,

                            progressText: progress.text || "",
                        });
                    },
                });

                this.updateState({
                    status: "ready",
                    currentModelId: modelKey,
                    progress: 1,
                    progressText: "Model ready",
                });

                return this.getSnapshot();
            } catch (error) {
                try {
                    await provider.dispose();
                } catch (cleanupError) {
                    console.error("Model cleanup failed:", cleanupError);
                }

                this.provider = null;

                this.updateState({
                    status: "error",
                    currentModelId: null,
                    progress: 0,
                    progressText: "",
                });

                throw error;
            }
        });
    }

    async unloadCurrentModel() {
        if (!this.provider) {
            this.updateState({
                status: "idle",
                currentModelId: null,
            });

            return;
        }

        this.updateState({
            status: "unloading",
            progressText: "Unloading model...",
        });

        const provider = this.provider;

        try {
            await provider.dispose();
        } finally {
            this.provider = null;

            this.updateState({
                status: "idle",
                currentModelId: null,
                progress: 0,
                progressText: "",
            });
        }
    }

    async unloadModel() {
        return this.runOperation("unload", async () => {
            await this.unloadCurrentModel();
            return this.getSnapshot();
        });
    }

    async switchModel(modelKey) {
        return this.loadModel(modelKey);
    }

    async generate(options) {
        return this.runOperation("generate", async () => {
            if (!this.provider || this.state.status !== "ready") {
                throw new Error("No model is currently loaded.");
            }

            this.updateState({
                status: "generating",
            });

            try {
                return await this.provider.generate(options);
            } finally {
                this.updateState({
                    status: "ready",
                });
            }
        });
    }

    async *stream(options) {
        // This executes when the consumer starts iterating.
        this.assertIdle();

        if (!this.provider || this.state.status !== "ready") {
            throw new Error("No model is currently loaded.");
        }

        this.updateState({
            activeOperation: "stream",
            status: "generating",
            error: null,
        });

        try {
            for await (const chunk of this.provider.stream(options)) {
                yield chunk;
            }
        } catch (error) {
            this.updateState({
                error: error.message || "Streaming failed.",
            });

            throw error;
        } finally {
            this.updateState({
                activeOperation: null,
                status: this.provider ? "ready" : "idle",
            });
        }
    }
}