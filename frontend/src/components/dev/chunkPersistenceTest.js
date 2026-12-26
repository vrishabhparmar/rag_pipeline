import { ChunkSetRepository } from "../../services/storage/db/repositories/ChunkSetRepository";
import { ChunkRepository } from "../../services/storage/db/repositories/ChunkRepository";
import { validateGeneratedChunks } from "../../services/chunking/utils/validateGeneratedChunks";

function assert(condition, message) {
    if (!condition) {
        throw new Error(`Assertion failed: ${message}`);
    }
}

function makeTestChunks({ projectId, documentRevisionId, chunkSetId, count = 3 }) {
    const now = Date.now();
    return Array.from({ length: count }, (_, i) => ({
        id: crypto.randomUUID(),
        projectId,
        documentRevisionId,
        chunkSetId,
        position: i,
        text: `Chunk ${i} preserves exact text and metadata.`,
        tokenCount: 40 + i * 10,
        metadata: { startPage: 1, endPage: 1, strategy: "fixed-size" },
        createdAt: now,
    }));
}

export async function testChunkPersistence() {
    const chunkSetRepo = new ChunkSetRepository();
    const chunkRepo = new ChunkRepository();

    const projectId = `proj-cp-${Date.now()}`;
    const revisionId = `rev-cp-${Date.now()}`;
    const createdSetIds = [];

    try {
        // 1. Create a chunk set
        const chunkSet = await chunkSetRepo.create({
            projectId,
            documentRevisionId: revisionId,
            strategy: "fixed-size",
            config: { chunkSize: 400, overlap: 50, minChunkSize: 30, maxChunkSize: 510 },
        });
        createdSetIds.push(chunkSet.id);

        // 2. Validate generated chunks (valid + warning for < minChunkSize + hard error)
        const chunks = makeTestChunks({
            projectId,
            documentRevisionId: revisionId,
            chunkSetId: chunkSet.id,
            count: 3,
        });
        chunks[2].tokenCount = 15; // Below minChunkSize=30 -> should produce a warning, not throw

        const validation = validateGeneratedChunks(chunks, {
            projectId,
            documentRevisionId: revisionId,
            chunkSetId: chunkSet.id,
            maxChunkSize: 510,
            minChunkSize: 30,
        });
        assert(validation.valid === true && validation.warnings.length === 1, "Expected 1 small-chunk warning");

        // Hard error check (> maxChunkSize)
        const invalidChunks = [{ ...chunks[0], tokenCount: 600 }];
        let hardErrorThrew = false;
        try {
            validateGeneratedChunks(invalidChunks, {
                projectId,
                documentRevisionId: revisionId,
                chunkSetId: chunkSet.id,
                maxChunkSize: 510,
                minChunkSize: 30,
            });
        } catch {
            hardErrorThrew = true;
        }
        assert(hardErrorThrew, "Expected validateGeneratedChunks to throw on > maxChunkSize");
        console.log("1-2. Chunk validation (warning + hard error) PASS");

        // 3. Persist chunks atomically + verify chunk-set stats
        const stats = {
            totalChunks: chunks.length,
            totalTokens: chunks.reduce((s, c) => s + c.tokenCount, 0),
            averageTokens: 35,
            minTokens: 15,
            maxTokens: 50,
            totalCharacters: chunks.reduce((s, c) => s + c.text.length, 0),
            generationDurationMs: 12.5,
        };
        await chunkRepo.saveChunksForSet(chunkSet.id, chunks, stats);

        const updatedSet = await chunkSetRepo.getById(chunkSet.id);
        assert(updatedSet.chunkCount === 3, `Expected chunkCount=3, got ${updatedSet.chunkCount}`);
        assert(updatedSet.stats?.totalTokens === stats.totalTokens, "Stats mismatch on chunk set");
        console.log("3. Atomic chunk persistence & stats PASS");

        // 4. Retrieve by chunkSetId & verify ordering + unchanged fields
        const retrieved = await chunkRepo.getByChunkSet(chunkSet.id);
        assert(retrieved.length === 3, `Expected 3 chunks, got ${retrieved.length}`);
        retrieved.forEach((c, idx) => {
            assert(c.position === idx, `Expected position ${idx}, got ${c.position}`);
            assert(c.text === chunks[idx].text, `Text altered at ${idx}`);
            assert(c.tokenCount === chunks[idx].tokenCount, `tokenCount altered at ${idx}`);
            assert(c.metadata.startPage === 1, `Metadata altered at ${idx}`);
        });

        const single = await chunkRepo.getById(chunks[1].id);
        assert(single?.id === chunks[1].id, "getById() failed");

        const searchMatches = await chunkRepo.searchInChunkSet(chunkSet.id, "Chunk 1");
        assert(searchMatches.length === 1 && searchMatches[0].id === chunks[1].id, "searchInChunkSet() failed");
        console.log("4. Retrieval, ordering, & search PASS");

        // 5. Duplicate IDs fail & failed transaction rolls back completely
        const rollbackSet = await chunkSetRepo.create({
            projectId,
            documentRevisionId: revisionId,
            strategy: "fixed-size",
            config: { chunkSize: 400, overlap: 50 },
        });
        createdSetIds.push(rollbackSet.id);

        const dupChunks = makeTestChunks({
            projectId,
            documentRevisionId: revisionId,
            chunkSetId: rollbackSet.id,
            count: 2,
        });
        // Force a duplicate primary key on the second item
        dupChunks[1].id = dupChunks[0].id;

        let txFailed = false;
        try {
            await chunkRepo.saveChunksForSet(rollbackSet.id, dupChunks, stats);
        } catch {
            txFailed = true;
        }
        assert(txFailed, "Expected duplicate chunk ID to fail bulkAdd");

        const leftover = await chunkRepo.getByChunkSet(rollbackSet.id);
        assert(leftover.length === 0, `Expected 0 leftover chunks after rollback, got ${leftover.length}`);
        console.log("5. Duplicate rejection & transaction rollback PASS");

        console.log("ALL 2.6.2 CHUNK PERSISTENCE TESTS PASSED!");
        return { passed: true };
    } catch (error) {
        console.error("Chunk persistence test failed:", error);
        throw error;
    } finally {
        for (const id of createdSetIds) {
            await chunkSetRepo.deleteCascade(id).catch(() => { });
        }
    }
}