
import { prebuiltAppConfig } from "@mlc-ai/web-llm";

const models = prebuiltAppConfig.model_list;

console.table(
    models.map((model) => ({
        modelId: model.model_id,
        model: model.model,
        vramRequiredMB: model.vram_required_MB,
    }))
);
