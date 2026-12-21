import { TransformersEmbeddingProvider } from
    "../../services/providers/implementations/embeddings/TransformersEmbeddingProvider";

import {
    EMBEDDING_MODELS,
    DEFAULT_EMBEDDING_MODEL,
} from "../../services/providers/implementations/embeddings/embeddingModelCatelog";

export async function testEmbeddings() {
    const provider = new TransformersEmbeddingProvider();

    const model = EMBEDDING_MODELS.find(
        (item) => item.id === DEFAULT_EMBEDDING_MODEL
    );

    try {
        console.log("Loading embedding model:", model.name);

        await provider.initialize({
            modelId: model.modelId,

            onProgress: (progress) => {
                console.log("Loading progress:", progress);
            },
        });

        console.log("Embedding model initialized!");

        const texts = [
            "RAG combines retrieval with language generation.",
            "Embeddings represent text as numerical vectors.",
            "The weather is sunny today.",
        ];

        const embeddings = await provider.embed(texts);

        console.log("Embeddings:", embeddings);

        console.log("Number of vectors:", embeddings.length);

        console.log("Vector dimensions:", embeddings[0].length);

        console.log("First vector:", embeddings[0]);

        console.log(
            "First vector magnitude:",
            Math.sqrt(
                embeddings[0].reduce(
                    (sum, value) => sum + value * value,
                    0
                )
            )
        );

    } catch (error) {
        console.error("Embedding test failed:", error);
    } finally {
        await provider.dispose();
        console.log("Embedding provider disposed.");
    }
}