/**
 * Store browser supported model configurations
 */

export const WEBLLM_MODELS = [
    {
        id: "qwen-1.5b", // This is our application id
        name: "Qwen 2.5 1.5B Instruct",
        modelId: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC", // This is the exact identifier WebLLM expects
        estimatedVramMB: 1629.75, // is catalog metadata, not a measurement of total application memory.
        provider: "webllm",
    },
    {
        id: "llama-1b",
        name: "Llama 3.2 1B Instruct",
        modelId: "Llama-3.2-1B-Instruct-q4f16_1-MLC",
        estimatedVramMB: 879.04,
        provider: "webllm",
    },
];

export const DEFAULT_WEBLLM_MODEL = "qwen-1.5b";

