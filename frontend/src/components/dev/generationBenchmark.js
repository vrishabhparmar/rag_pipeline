import { WebLLMModelManager } from "../../services/models/implementations/WebLLMModelManager";
import { WEBLLM_MODELS } from "../../services/providers/config/modelCatelog";
import { detectWebGPU } from "../../services/capabilities/webgpu";

const PROMPT_MESSAGES = [
    {
        role: "user",
        content: "Explain Retrieval-Augmented Generation in 3 concise sentences.",
    },
];

async function getStorageMB() {
    if (!navigator.storage?.estimate) return null;
    const { usage } = await navigator.storage.estimate();
    return Number((usage / (1024 * 1024)).toFixed(1));
}

function getHeapMB() {
    if (!performance.memory) return null;
    return Number((performance.memory.usedJSHeapSize / (1024 * 1024)).toFixed(1));
}

export async function benchmarkGenerationModels() {
    const webgpu = await detectWebGPU();
    console.log("WebGPU Capability:", webgpu);

    if (!webgpu.supported) {
        console.warn("WebGPU unavailable; cannot benchmark WebLLM.");
        return [];
    }

    const manager = new WebLLMModelManager();
    const results = [];

    for (const model of WEBLLM_MODELS) {
        const storageBeforeMB = await getStorageMB();
        const heapBeforeMB = getHeapMB();

        try {
            console.log(`--- Benchmarking ${model.name} (${model.modelId}) ---`);

            // 1. Load time
            const loadStart = performance.now();
            await manager.loadModel(model.id);
            const loadTimeMs = performance.now() - loadStart;

            // 2. Stream generation -> TTFT & tokens/sec
            const genStart = performance.now();
            let firstTokenTime = null;
            let chunkCount = 0;

            for await (const chunk of manager.stream({ messages: PROMPT_MESSAGES })) {
                if (!chunk) continue;
                if (firstTokenTime === null) {
                    firstTokenTime = performance.now();
                }
                chunkCount++;
            }

            const genEnd = performance.now();
            const ttftMs = firstTokenTime ? firstTokenTime - genStart : null;
            const decodeSec = firstTokenTime ? (genEnd - firstTokenTime) / 1000 : 0;
            const tokensPerSec = decodeSec > 0 ? chunkCount / decodeSec : 0;

            const storageAfterMB = await getStorageMB();
            const heapAfterMB = getHeapMB();

            results.push({
                id: model.id,
                status: "PASS",
                loadTimeMs: Number(loadTimeMs.toFixed(0)),
                ttftMs: ttftMs ? Number(ttftMs.toFixed(0)) : null,
                chunks: chunkCount,
                tokensPerSec: Number(tokensPerSec.toFixed(2)),
                cacheDeltaMB:
                    storageBeforeMB !== null && storageAfterMB !== null
                        ? Number((storageAfterMB - storageBeforeMB).toFixed(1))
                        : null,
                heapDeltaMB:
                    heapBeforeMB !== null && heapAfterMB !== null
                        ? Number((heapAfterMB - heapBeforeMB).toFixed(1))
                        : null,
                error: null,
            });
        } catch (error) {
            results.push({
                id: model.id,
                status: "FAIL",
                error: error.message || String(error),
            });
        } finally {
            await manager.unloadModel().catch(() => { });
        }
    }

    console.table(results);
    return results;
}