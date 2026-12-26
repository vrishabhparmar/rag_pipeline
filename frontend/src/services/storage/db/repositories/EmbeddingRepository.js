import { db } from "../schema";

export class EmbeddingRepository {
    async saveBatch(records) {
        if (!records || records.length === 0) return;
        await db.embeddings.bulkPut(records);
    }

    async getByChunkAndModel(chunkId, modelKey) {
        return db.embeddings.get(`${chunkId}::${modelKey}`);
    }

    async getByChunkIdsAndModel(chunkIds, modelKey) {
        if (!chunkIds || chunkIds.length === 0) return [];
        const keys = chunkIds.map((id) => `${id}::${modelKey}`);
        const records = await db.embeddings.bulkGet(keys);
        return records.filter(Boolean);
    }

    async deleteByChunkIdsAndModel(chunkIds, modelKey) {
        if (!chunkIds || chunkIds.length === 0) return;
        const keys = chunkIds.map((id) => `${id}::${modelKey}`);
        await db.embeddings.bulkDelete(keys);
    }
}