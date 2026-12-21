import { WebLLMProvider } from "../../providers/implementations/llm/WebLLMProvider.js";
import { WEBLLM_MODELS, DEFAULT_WEBLLM_MODEL } from "../../providers/config/modelCatelog.js";

export async function testWebLLM() {
    const provider = new WebLLMProvider();

    const selectedModel = WEBLLM_MODELS.find(
        (model) => model.id === DEFAULT_WEBLLM_MODEL
    );

    try {
        console.log("Initializing:", selectedModel.name);

        await provider.initialize({
            modelId: selectedModel.modelId,
            onProgress: (progress) => {
                console.log("Loading progress:", progress);
            },
        });

        console.log("Model initialized successfully!");

        console.log("Starting streaming response...");

        let fullResponse = "";

        for await (const token of provider.stream({
            messages: [
                {
                    role: "system",
                    content: "You are a helpful AI assistant.",
                },
                {
                    role: "user",
                    content: "Explain RAG in detail with an example.",
                },
            ],
            temperature: 0.7,
            maxTokens: 100,
        })) {
            fullResponse += token;

            console.log("New token:", token);
            console.log("Full response:", fullResponse);
        }

        console.log("Streaming completed!");

    } catch (error) {
        console.error("WebLLM test failed:", error);
    } finally {
        await provider.dispose();
        console.log("Model unloaded.");
    }
}