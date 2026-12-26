import { db } from "../schema";

export class ChunkSetRepository {
    async create({
        id = crypto.randomUUID(),
        projectId,
        documentRevisionId,
        processingRunId = null,
        strategy,
        config,
        embeddingModelKey = null,
    }) {
        const now = Date.now();
        const chunkSet = {
            id,
            projectId,
            documentRevisionId,
            processingRunId,
            strategy,
            config,
            status: "pending",
            embeddingStatus: "pending",
            embeddingModelKey,
            chunkCount: 0,
            stats: null,
            error: null,
            createdAt: now,
            updatedAt: now,
            startedAt: null,
            completedAt: null,
        };

        await db.chunkSets.add(chunkSet);
        return chunkSet;
    }

    async getById(id) {
        return db.chunkSets.get(id);
    }

    async getByRevision(documentRevisionId) {
        return db.chunkSets
            .where("documentRevisionId")
            .equals(documentRevisionId)
            .toArray();
    }

    async updateStatus(id, status, extra = {}) {
        await db.chunkSets.update(id, {
            status,
            ...extra,
            updatedAt: Date.now(),
        });
    }

    async markCompleted(id, stats, extra = {}) {
        const now = Date.now();
        await db.chunkSets.update(id, {
            status: "completed",
            embeddingStatus: "completed",
            stats,
            ...extra,
            completedAt: now,
            updatedAt: now,
            error: null,
        });
    }

    async markFailed(id, error, stage, extra = {}) {
        await db.chunkSets.update(id, {
            status: "failed",
            ...extra,
            error: {
                message: error?.message || String(error),
                stage,
                timestamp: Date.now(),
            },
            updatedAt: Date.now(),
        });
    }

    async markCancelled(id, stage, extra = {}) {
        await db.chunkSets.update(id, {
            status: "cancelled",
            ...extra,
            error: {
                message: "Processing cancelled by user.",
                stage,
                timestamp: Date.now(),
            },
            updatedAt: Date.now(),
        });
    }

    async deleteCascade(chunkSetId) {
        const chunkSet = await db.chunkSets.get(chunkSetId);
        const chunkIds = await db.chunks
            .where("chunkSetId")
            .equals(chunkSetId)
            .primaryKeys();
        const chunkIdSet = new Set(chunkIds);

        await db.transaction(
            "rw",
            db.chunkSets,
            db.chunks,
            db.embeddings,
            async () => {
                if (chunkIds.length > 0 && chunkSet) {
                    await db.embeddings
                        .where("projectId")
                        .equals(chunkSet.projectId)
                        .filter((e) => chunkIdSet.has(e.chunkId))
                        .delete();
                    await db.chunks.bulkDelete(chunkIds);
                }
                await db.chunkSets.delete(chunkSetId);
            }
        );
    }
}