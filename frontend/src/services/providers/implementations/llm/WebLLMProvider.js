/**
 * Implement that contract using WebLLM
 * 
 * Few important things to understand:
 * 1. The provider owns the engine. Components should not directly import or manipulate MLCEngine.
 * 2. Initialization is asynchronous. It includes model download (if not cached) and runtime initialization.
 * 
 */

import { CreateMLCEngine } from "@mlc-ai/web-llm";
import { LLMProvider } from "../../interfaces/LLMProvider.js";

export class WebLLMProvider extends LLMProvider {
    constructor() {
        super();

        this.engine = null;
        this.modelId = null;
        this.status = "idle";
    }

    async initialize({ modelId, onProgress }) {
        if (!modelId) {
            throw new Error("A WebLLM model ID is required.");
        }

        if (this.status === "loading") {
            throw new Error("A model is already being initialized.");
        }

        this.status = "loading";

        try {
            this.engine = await CreateMLCEngine(modelId, {
                initProgressCallback: (progress) => {
                    onProgress?.(progress);
                },
            });

            this.modelId = modelId;
            this.status = "ready";

            return {
                modelId: this.modelId,
                status: this.status,
            };
        } catch (error) {
            this.engine = null;
            this.modelId = null;
            this.status = "error";

            throw error;
        }
    }

    async generate({
        messages,
        temperature = 0.7,
        maxTokens = 512,
    }) {
        if (!this.engine || this.status !== "ready") {
            throw new Error("WebLLM is not initialized.");
        }

        const response = await this.engine.chat.completions.create({
            messages,
            temperature,
            max_tokens: maxTokens,
            stream: false,
        });

        return response.choices[0]?.message?.content ?? "";
    }
    /**
     * Why use async * ??
     * - Async allows asynchronous operations
     * - * allows function to become a generator 
     * - yield sends one value to the caller while keeping the genrator paused 
     * - The next iteration resumes execution until value is yielded
     */
    async *stream({
        messages,
        temperature = 0.7,
        maxTokens = 512,
    }) {
        if (!this.engine || this.status !== "ready") {
            throw new Error("WebLLM is not initialized.");
        }

        const chunks = await this.engine.chat.completions.create({
            messages,
            temperature,
            max_tokens: maxTokens,
            stream: true,
        });

        for await (const chunk of chunks) {
            const content = chunk.choices[0]?.delta?.content ?? "";

            if (content) {
                yield content;
            }
        }
    }

    /**
     * dispose() unloads the model. This gives us a way to release GPU resources when switching models or leaving the runtime.
     */
    async dispose() {
        const engine = this.engine;

        // Clear our references even if unloading fails.
        this.engine = null;
        this.modelId = null;
        this.status = "idle";

        if (engine) {
            await engine.unload();
        }
    }
}