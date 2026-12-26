import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../services/storage/db/schema";
import ChunkSearch from "./ChunkSearch";
import ChunkCard from "./ChunkCard";

const PAGE_SIZE = 50;

export default function ChunkList({
    chunkSetId,
    selectedChunkId,
    onSelectChunk,
}) {
    const chunks = useLiveQuery(
        () =>
            chunkSetId
                ? db.chunks.where("chunkSetId").equals(chunkSetId).sortBy("position")
                : [],
        [chunkSetId]
    );

    console.log(chunks)

    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
    const [filters, setFilters] = useState({
        query: "",
        pageNumber: "all",
        splitLevel: "all",
        minTokens: "",
        maxTokens: "",
        onlyWarnings: false,
    });

    const availablePages = useMemo(() => {
        if (!chunks) return [];
        return [...new Set(chunks.map((c) => c.metadata?.startPage).filter(Boolean))].sort(
            (a, b) => a - b
        );
    }, [chunks]);

    const availableSplitLevels = useMemo(() => {
        if (!chunks) return [];
        return [...new Set(chunks.map((c) => c.metadata?.splitLevel).filter(Boolean))];
    }, [chunks]);

    const filteredChunks = useMemo(() => {
        if (!chunks) return [];
        const q = filters.query.trim().toLowerCase();
        const minT = filters.minTokens !== "" ? Number(filters.minTokens) : null;
        const maxT = filters.maxTokens !== "" ? Number(filters.maxTokens) : null;

        return chunks.filter((chunk) => {
            if (q && !chunk.text.toLowerCase().includes(q)) return false;
            if (
                filters.pageNumber !== "all" &&
                String(chunk.metadata?.startPage) !== filters.pageNumber
            ) {
                return false;
            }
            if (
                filters.splitLevel !== "all" &&
                chunk.metadata?.splitLevel !== filters.splitLevel
            ) {
                return false;
            }
            if (minT !== null && chunk.tokenCount < minT) return false;
            if (maxT !== null && chunk.tokenCount > maxT) return false;
            if (
                filters.onlyWarnings &&
                !chunk.metadata?.warning &&
                !chunk.metadata?.sentenceSplit
            ) {
                return false;
            }
            return true;
        });
    }, [chunks, filters]);

    if (!chunkSetId) {
        return <p>Select a chunk set to inspect chunks.</p>;
    }

    if (!chunks) {
        return <p>Loading chunks...</p>;
    }

    const visibleChunks = filteredChunks.slice(0, visibleCount);

    return (
        <div>
            <ChunkSearch
                filters={filters}
                onChangeFilters={(next) => {
                    setFilters(next);
                    setVisibleCount(PAGE_SIZE);
                }}
                availablePages={availablePages}
                availableSplitLevels={availableSplitLevels}
            />

            <p>
                Showing {filteredChunks.length} of {chunks.length} chunks
            </p>

            {visibleChunks.map((chunk) => (

                <ChunkCard
                    key={chunk.id}
                    chunk={chunk}
                    query={filters.query}
                    isSelected={chunk.id === selectedChunkId}
                    onSelect={(c) => onSelectChunk?.(c)}
                />
            ))}

            {filteredChunks.length > visibleCount && (
                <button
                    type="button"
                    onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                >
                    Load more ({filteredChunks.length - visibleCount} remaining)
                </button>
            )}
        </div>
    );
}