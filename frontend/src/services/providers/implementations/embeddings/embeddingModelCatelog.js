export const EMBEDDING_MODELS = [
    {
        id: "minilm-l6-v2",
        name: "all-MiniLM-L6-v2",
        modelId: "onnx-community/all-MiniLM-L6-v2-ONNX",
        dimensions: 384,
        provider: "transformers",
        task: "feature-extraction",
    },
];

export const DEFAULT_EMBEDDING_MODEL = "minilm-l6-v2";