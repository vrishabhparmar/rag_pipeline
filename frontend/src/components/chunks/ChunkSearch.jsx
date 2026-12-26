export default function ChunkSearch({
    filters,
    onChangeFilters,
    availablePages = [],
    availableSplitLevels = [],
}) {
    const update = (patch) => {
        onChangeFilters({ ...filters, ...patch });
    };

    return (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginBottom: "12px" }}>
            <input
                type="search"
                placeholder="Search chunk text..."
                value={filters.query}
                onChange={(e) => update({ query: e.target.value })}
            />

            <select
                value={filters.pageNumber}
                onChange={(e) => update({ pageNumber: e.target.value })}
            >
                <option value="all">All pages</option>
                {availablePages.map((p) => (
                    <option key={p} value={String(p)}>
                        Page {p}
                    </option>
                ))}
            </select>

            <select
                value={filters.splitLevel}
                onChange={(e) => update({ splitLevel: e.target.value })}
            >
                <option value="all">All split levels</option>
                {availableSplitLevels.map((lvl) => (
                    <option key={lvl} value={lvl}>
                        {lvl}
                    </option>
                ))}
            </select>

            <input
                type="number"
                placeholder="Min tokens"
                value={filters.minTokens}
                onChange={(e) => update({ minTokens: e.target.value })}
                style={{ width: "90px" }}
            />

            <input
                type="number"
                placeholder="Max tokens"
                value={filters.maxTokens}
                onChange={(e) => update({ maxTokens: e.target.value })}
                style={{ width: "90px" }}
            />

            <label>
                <input
                    type="checkbox"
                    checked={filters.onlyWarnings}
                    onChange={(e) => update({ onlyWarnings: e.target.checked })}
                />{" "}
                Warnings / Split only
            </label>

            <button
                type="button"
                onClick={() =>
                    onChangeFilters({
                        query: "",
                        pageNumber: "all",
                        splitLevel: "all",
                        minTokens: "",
                        maxTokens: "",
                        onlyWarnings: false,
                    })
                }
            >
                Reset
            </button>
        </div>
    );
}