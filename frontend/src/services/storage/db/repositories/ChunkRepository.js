import { db } from "../schema";

export class ChunkRepository {
    async saveChunksForSet(chunkSetId, chunks, stats) {
        await db.transaction("rw", db.chunks, db.chunkSets, async () => {
            if (chunks.length > 0) {
                await db.chunks.bulkAdd(chunks);
            }

            const updatedCount = await db.chunkSets.update(chunkSetId, {
                status: "processing",
                chunkCount: chunks.length,
                stats,
                updatedAt: Date.now(),
            });

            if (updatedCount === 0) {
                throw new Error(`Chunk set not found: ${chunkSetId}`);
            }
        });
    }

    async getByChunkSet(chunkSetId) {
        return db.chunks
            .where("chunkSetId")
            .equals(chunkSetId)
            .sortBy("position");
    }

    async getById(chunkId) {
        return db.chunks.get(chunkId);
    }

    async getByRevision(documentRevisionId) {
        return db.chunks
            .where("documentRevisionId")
            .equals(documentRevisionId)
            .toArray();
    }

    async searchInChunkSet(chunkSetId, query) {
        const chunks = await this.getByChunkSet(chunkSetId);
        const normalized = query.trim().toLowerCase();
        if (!normalized) return chunks;
        return chunks.filter((c) => c.text.toLowerCase().includes(normalized));
    }

    async deleteByChunkSet(chunkSetId) {
        return db.chunks.where("chunkSetId").equals(chunkSetId).delete();
    }
}