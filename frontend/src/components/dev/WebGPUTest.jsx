
import { useState } from "react";
import { detectWebGPU } from "../../services/capabilities/webgpu";

export default function WebGPUTest() {
    const [result, setResult] = useState(null);
    const [loading, setLoading] = useState(false);

    async function handleDetection() {
        setLoading(true);

        try {
            const capabilities = await detectWebGPU();
            setResult(capabilities);
        } finally {
            setLoading(false);
        }
    }

    return (
        <div>
            <h2>WebGPU Capability Test</h2>

            <button onClick={handleDetection} disabled={loading}>
                {loading ? "Checking..." : "Check WebGPU"}
            </button>

            {result && (
                <pre>
                    {JSON.stringify(result, null, 2)}
                </pre>
            )}
        </div>
    );
}
