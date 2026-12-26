import { IngestionService } from "../ingestion/IngestionService";
import { ChunkSetRepository } from "../storage/db/repositories/ChunkSetRepository";
import { ChunkRepository } from "../storage/db/repositories/ChunkRepository";
import { EmbeddingRepository } from "../storage/db/repositories/EmbeddingRepository";
import { ChunkingService } from "../chunking/ChunkingService";
import { TransformersTokenCounter } from "../chunking/tokenizers/TransformersTokenCounter";
import { TransformersEmbeddingProvider } from "../providers/implementations/embeddings/TransformersEmbeddingProvider";
import { EmbeddingService } from "../embeddings/EmbeddingService";
import { DocumentProcessingService } from "./DocumentProcessingService";
import {
    EMBEDDING_MODELS,
    DEFAULT_EMBEDDING_MODEL,
} from "../providers/implementations/embeddings/embeddingModelCatelog";

const defaultModel = EMBEDDING_MODELS.find((m) => m.id === DEFAULT_EMBEDDING_MODEL);

export const DEFAULT_EMBEDDING_MODEL_KEY = "transformers/all-MiniLM-L6-v2";

export const chunkSetRepo = new ChunkSetRepository();
export const chunkRepo = new ChunkRepository();
export const embeddingRepo = new EmbeddingRepository();
export const ingestionService = new IngestionService();

const tokenCounter = new TransformersTokenCounter({ modelId: defaultModel.modelId });
const embeddingProvider = new TransformersEmbeddingProvider();
const embeddingService = new EmbeddingService({
    embeddingProvider,
    modelId: defaultModel.modelId,
    modelKey: DEFAULT_EMBEDDING_MODEL_KEY,
    dimensions: defaultModel.dimensions,
    batchSize: 16,
    device: "wasm",
});

export const documentProcessingService = new DocumentProcessingService({
    chunkSetRepository: chunkSetRepo,
    chunkRepository: chunkRepo,
    embeddingRepository: embeddingRepo,
    chunkingService: new ChunkingService(),
    embeddingService,
    tokenCounter,
});