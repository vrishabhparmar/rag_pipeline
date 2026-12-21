/**
 * Defines the common contract for LLM providers.
 * Why create this class? Because the rest of RAG Studio should communicate with an 
 * LLM through a consistent interface, without knowing whether the underlying model 
 * runs in WebLLM, Ollama, or a hosted API.
 */

export class LLMProvider {
    async initialize() {
        throw new Error("initialize() must be implemented");
    }

    async generate() {
        throw new Error("generate() must be implemented");
    }

    async stream() {
        throw new Error("stream() must be implemented");
    }

    async dispose() {
        throw new Error("dispose() must be implemented");
    }
}