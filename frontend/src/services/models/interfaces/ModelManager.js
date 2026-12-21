/**
 * Model Manager
 * The ModelManager should focus on managing model lifecycle. Generation and streaming belong to the LLM provider.
 * 
 * Responsibilities
 * 1. Selecting a model
 * 2. Initializing a model
 * 3. Tracking model lifecycle
 * 4. Unloading
 * 5. Switching models
 * 
 */
export class ModelManager {
    async loadModel(modelId) {
        throw new Error("loadModel() must be implemented");
    }

    async unloadModel() {
        throw new Error("unloadModel() must be implemented");
    }

    async switchModel(modelId) {
        throw new Error("switchModel() must be implemented");
    }

    getSnapshot() {
        throw new Error("getSnapshot() must be implemented");
    }

    subscribe(listener) {
        throw new Error("subscribe() must be implemented");
    }
}