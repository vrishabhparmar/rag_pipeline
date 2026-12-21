/**
 * 
 * WebGPU capability detection 
 * 
 * WebGPU provides browser applications with access to GPU compute capabilities.
 * 
 * We need to distinguish three things
 * 1. WebGPU API availability: Does the browswer exposes the navigator.gpu ?
 * 2. GPU adapter availability: Can the browser find a usable GPU adapter?
 * 3. Device initialization: Can we actually obtain a GPU device?
 * 
 * A successfull detection 
 * 
 */

async function detectBrowser() {
    if (navigator.brave && (await navigator.brave.isBrave())) {
        return "Brave";
    }

    const ua = navigator.userAgent || "";
    if (ua.includes("Edg/")) return "Edge";
    if (ua.includes("OPR/") || ua.includes("Opera")) return "Opera";
    if (ua.includes("Firefox/")) return "Firefox";
    if (ua.includes("Chrome/")) return "Chrome";
    if (ua.includes("Safari/")) return "Safari";

    return "Unknown";
}

export async function detectWebGPU() {
    // 1. Check secure context
    if (!globalThis.isSecureContext) {
        return {
            supported: false,
            status: "unavailable",
            reason: "WebGPU requires a secure context (HTTPS or localhost).",
        };
    }

    // 2. Check WebGPU API availability
    if (!navigator.gpu) {
        return {
            supported: false,
            status: "unavailable",
            reason: "WebGPU API is not available in this browser.",
        };
    }

    let adapter;
    let device;

    try {
        // 3. Request a GPU adapter
        adapter = await navigator.gpu.requestAdapter({
            powerPreference: "high-performance",
        });

        if (!adapter) {
            return {
                supported: false,
                status: "unavailable",
                reason: "No compatible GPU adapter was found.",
            };
        }

        // 4. Collect adapter information
        const info = adapter.info;

        // 5. Attempt to initialize a GPU device
        device = await adapter.requestDevice();

        const environment = {
            browser: await detectBrowser(),
            secureContext: Boolean(globalThis.isSecureContext),
            webgpuAvailable: Boolean(globalThis.navigator?.gpu),
        };

        return {
            supported: true,
            status: "available",
            adapter: {
                vendor: info.vendor || "Unknown",
                architecture: info.architecture || "Unknown",
                device: info.device || "Unknown",
                description: info.description || "Unknown",
            },
            limits: {
                maxBufferSize: device.limits.maxBufferSize,
                maxStorageBufferBindingSize:
                    device.limits.maxStorageBufferBindingSize,
                maxComputeWorkgroupSizeX:
                    device.limits.maxComputeWorkgroupSizeX,
            },
            features: Array.from(adapter.features),
            environment: environment,
        };
    } catch (error) {
        return {
            supported: false,
            status: "error",
            reason: error.message || "Failed to initialize WebGPU.",
        };
    } finally {
        // This is only a capability probe.
        // The actual model runtime will create its own device.
        device?.destroy();
    }
}
