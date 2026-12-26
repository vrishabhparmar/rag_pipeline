export default function ChunkCard({ chunk, isSelected, query = "", onSelect }) {
    const preview = chunk.text.slice(0, 180);
    const hasMore = chunk.text.length > 180;
    const hasWarning = Boolean(chunk.metadata?.warning) || chunk.metadata?.sentenceSplit;

    const renderHighlighted = (text) => {
        const q = query.trim();
        if (!q) return text;
        const idx = text.toLowerCase().indexOf(q.toLowerCase());
        if (idx === -1) return text;

        return (
            <>
                {text.slice(0, idx)}
                <mark>{text.slice(idx, idx + q.length)}</mark>
                {text.slice(idx + q.length)}
            </>
        );
    };

    return (
        <div
            onClick={() => onSelect?.(chunk)}
            style={{
                border: isSelected ? "2px solid #498cff" : "1px solid #ccc",
                padding: "10px",
                marginBottom: "8px",
                cursor: "pointer",
            }}
        >
            <div style={{ display: "flex", gap: "8px", fontSize: "12px", marginBottom: "6px" }}>
                <strong>#{chunk.position}</strong>
                <span>
                    Page {chunk.metadata?.startPage}
                    {chunk.metadata?.endPage !== chunk.metadata?.startPage
                        ? `–${chunk.metadata?.endPage}`
                        : ""}
                </span>
                <span>{chunk.tokenCount} tokens</span>
                {chunk.metadata?.splitLevel && <span>level: {chunk.metadata.splitLevel}</span>}
                {hasWarning && <span style={{ color: "#b45309" }}>[split/warning]</span>}
            </div>
            <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>
                {renderHighlighted(preview)}
                {hasMore ? "..." : ""}
            </p>
        </div>
    );
}