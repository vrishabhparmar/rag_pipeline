import { ChunkSetRepository } from "../../services/storage/db/repositories/ChunkSetRepository";

function assert(condition, message) {
    if (!condition) {
        throw new Error(`Assertion failed: ${message}`);
    }
}

export async function testChunkSetRepository() {
    const repo = new ChunkSetRepository();
    const projectId = `proj-cs-test-${Date.now()}`;
    const revisionId = `rev-cs-test-${Date.now()}`;
    const createdIds = [];

    try {
        // 1. Create chunk set & verify all required fields
        const configA = { chunkSize: 400, overlap: 50, minChunkSize: 30, maxChunkSize: 510 };
        const created = await repo.create({
            projectId,
            documentRevisionId: revisionId,
            strategy: "fixed-size",
            config: configA,
            embeddingModelKey: "transformers/all-MiniLM-L6-v2",
        });
        createdIds.push(created.id);

        assert(typeof created.id === "string" && created.id.length > 0, "Expected valid chunkSet id");
        assert(created.projectId === projectId, "projectId mismatch");
        assert(created.documentRevisionId === revisionId, "documentRevisionId mismatch");
        assert(created.strategy === "fixed-size", "strategy mismatch");
        assert(created.config.chunkSize === 400 && created.config.overlap === 50, "config mismatch");
        assert(created.status === "pending", `Expected status="pending", got ${created.status}`);
        assert(created.embeddingStatus === "pending", "Expected embeddingStatus='pending'");
        assert(created.chunkCount === 0, "Expected initial chunkCount=0");
        assert(created.stats === null && created.error === null, "Expected initial stats/error to be null");
        assert(Number.isFinite(created.createdAt) && Number.isFinite(created.updatedAt), "Expected timestamps");
        console.log("1. Create chunk set PASS");

        // 2. Retrieve chunk set
        const fetched = await repo.getById(created.id);
        assert(Boolean(fetched) && fetched.id === created.id, "getById() failed to retrieve chunk set");
        console.log("2. Retrieve chunk set PASS");

        // 3. Update processing status
        const startedAt = Date.now();
        await repo.updateStatus(created.id, "processing", { startedAt, chunkCount: 12 });
        const processing = await repo.getById(created.id);
        assert(processing.status === "processing", "Expected status='processing'");
        assert(processing.startedAt === startedAt && processing.chunkCount === 12, "Expected extra fields updated");
        console.log("3. Update processing status PASS");

        // 4. Mark failure
        await repo.markFailed(created.id, new Error("Simulated embedding failure"), "embedding");
        const failed = await repo.getById(created.id);
        assert(failed.status === "failed", "Expected status='failed'");
        assert(failed.error?.message === "Simulated embedding failure", "Expected error message");
        assert(failed.error?.stage === "embedding", "Expected error stage='embedding'");
        assert(Number.isFinite(failed.error?.timestamp), "Expected error timestamp");
        console.log("4. Mark failure PASS");

        // 5. Mark completion (also clears previous error)
        const stats = { totalChunks: 12, totalTokens: 4200, averageTokens: 350 };
        await repo.markCompleted(created.id, stats);
        const completed = await repo.getById(created.id);
        assert(completed.status === "completed", "Expected status='completed'");
        assert(completed.embeddingStatus === "completed", "Expected embeddingStatus='completed'");
        assert(completed.stats?.totalChunks === 12, "Expected stats persisted");
        assert(Number.isFinite(completed.completedAt), "Expected completedAt timestamp");
        assert(completed.error === null, "Expected error cleared on completion");
        console.log("5. Mark completion PASS");

        // 6. Multiple chunk sets for the same revision (different strategies/configs remain independent)
        const configB = {
            chunkSize: 300,
            overlap: 30,
            minChunkSize: 30,
            maxChunkSize: 510,
            similarityThreshold: 0.55,
        };
        const secondSet = await repo.create({
            projectId,
            documentRevisionId: revisionId,
            strategy: "semantic",
            config: configB,
            embeddingModelKey: "transformers/all-MiniLM-L6-v2",
        });
        createdIds.push(secondSet.id);

        await repo.markCancelled(secondSet.id, "chunking");
        const cancelled = await repo.getById(secondSet.id);
        assert(cancelled.status === "cancelled", "Expected status='cancelled' on second set");

        const revisionSets = await repo.getByRevision(revisionId);
        assert(revisionSets.length === 2, `Expected 2 chunk sets for revision, got ${revisionSets.length}`);

        const firstStillIntact = revisionSets.find((s) => s.id === created.id);
        const secondStillIntact = revisionSets.find((s) => s.id === secondSet.id);
        assert(
            firstStillIntact.strategy === "fixed-size" &&
            firstStillIntact.config.chunkSize === 400 &&
            firstStillIntact.status === "completed",
            "First chunk set was unexpectedly altered"
        );
        assert(
            secondStillIntact.strategy === "semantic" &&
            secondStillIntact.config.chunkSize === 300 &&
            secondStillIntact.config.similarityThreshold === 0.55 &&
            secondStillIntact.status === "cancelled",
            "Second chunk set configuration/status mismatch"
        );
        console.log("6. Multiple independent chunk sets per revision PASS");

        console.log("ALL 2.6.1 CHUNK-SET REPOSITORY TESTS PASSED!");
        return { passed: true };
    } catch (error) {
        console.error("ChunkSetRepository test failed:", error);
        throw error;
    } finally {
        for (const id of createdIds) {
            await repo.deleteCascade(id).catch(() => { });
        }
    }
}