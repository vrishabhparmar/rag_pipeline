import { WebLLMModelManager } from "../../services/models/implementations/WebLLMModelManager";

const manager = new WebLLMModelManager();

manager.subscribe((state) => {
    console.log("[LLM Runtime]", state);
});

export async function testLLMLifecycle() {
    try {
        // 1. Load the default model
        console.log("Loading Qwen...");

        await manager.loadModel("qwen-1.5b");

        console.log("Model loaded:", manager.getSnapshot());

        // 2. Generate a normal response
        const response = await manager.generate({
            messages: [
                {
                    role: "user",
                    content: "Explain embeddings in simple terms.",
                },
            ],
        });

        console.log("Generation:", response);

        // 3. Stream a response
        console.log("Starting stream...");

        for await (const token of manager.stream({
            messages: [
                {
                    role: "user",
                    content: "Explain vector databases.",
                },
            ],
        })) {
            console.log(token);
        }

        // 4. Switch to another model
        console.log("Switching to Llama 3.2 1B...");

        await manager.switchModel("llama-1b");

        console.log("New model:", manager.getSnapshot());

        // 5. Unload the model
        await manager.unloadModel();

        console.log("Final state:", manager.getSnapshot());

    } catch (error) {
        console.error("Lifecycle test failed:", error);
    }
}