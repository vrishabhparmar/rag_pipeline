## What is WebLLM?

## Where the model is stored after downloading?
- WebLLM downloads model artifacts (weights and associated configuration/tokenizer files) and uses browser-managed storage to cache them.
- In the normal WebLLM browser setup, the model artifacts are cached using the `Cache API`, which is backed by browser-managed storage.
- These means model is not stored in your project
- The browser manages the cache, associated with your website's origin

## Why does the model load so fast the second time?

WebLLM seperates two expensive operations
1. First Initialization: This involves loading the model from disk into memory and attaching it to the GPU
    - Download model weights and configuration files from the model hosting server
    - Store downloaded artifacts in browser cache.
    - Initialize the WebGPU runtime.
    - Load model weights into GPU-accessible memory.
    - Model becomes ready for inference.

2. Second Initialization: This involves loading the model weights from the cache into memory and attaching it to the GPU
    - Read model artifacts from browser cache instead of downloading them again.
    - Initialize the WebGPU runtime.
    - Load weights into GPU-accessible memory.
    - Model becomes ready.

WebLLM unloads the model from the runtime, but the downloaded files remain cached.

When you reload the page, WebLLM can reuse those files.

## LLM manager 
- With this users can select different models, see downloaded progress, runs experiments. 
- `LLMManager` manages the provider's lifecycle, model switching, loading state, and operation conflicts.

#### Components involded in LLM manager

1. Model catalog: Available models and metadata
2. WebLLMProvider: Initialization, generation, streaming, disposal
3. LLMManager: Load, unload, switch, operation coordination
4. Runtime state: Current model, status, progress, errors
5. UI: Model selection and runtime controls

    Runtime States
    - Idle (no model loaded)
    - Loading (Downloading or Initializing)
    - Ready (Model loaded and ready for inference)
    - Error (Inference error or loading error)
    - Generating 
    - Unloading

Also track, 
    currentModelId, progress, progressText, error, activeOperation

The manager will expose a snapshot and subscription API. Later, Zustand can subscribe to these updates without making the manager depend on Zustand.

### WASM vs WebGPU

WASM
- WebAssembly, runs model operations through WebAssembly, generally using the CPU.
- Broad browser compatilibity
- Doesn't require WebGPU.
- Useful fallback.
- Performance depends on CPU and WASM optimizations.

WebGPU
- Uses the browser's WebGPU API to execute supported model operations on the GPU.
- Can accelerate tensor operations.
- Requires compatible browser and hardware.
- GPU memory is shared with other browser workloads.
- Initialization and data transfer overhead can affect small workloads

WebGPU isn't automatically faster for every model or input size. We should measure it rather than assume it.

### Batching size for chunks

### Web Workers

The objective is to move embeddings inference away from the browser main thread without changing how the rest of RAG studio interacts with the embedding provider

Currently Inference competes with the UI work on the same thread. This is problematic for the UX, as the UI can freeze. 

How can we solve this? We can use web workers. The worker has its own JavaScript execution thread. It can perform inference while the main thread handles UI work.

![alt text](image.png)

Component =>	Responsibility
React=>	Initiates embedding requests and displays progress
Embedding provider=>	Maintains the existing provider interface
Worker client=>	Handles communication, request IDs and responses
Embedding worker=>	Loads model and performs inference
Transformers.js=>	Tokenization and embedding generation

An important distinction: the worker will own the Transformers.js pipeline and model instance. We should not initialize another copy in the main thread

#### Worker communication contract

Workers cannot directly call functions in the main thread. They communicate through messages using postMessage().

We'll define a small message protocol.

#### Main thread -> Worker

Message type -> Payload -> Purpose 

- INITIALIZE -> modelId, device, dtype, -> Load the embedding model
- EMBED -> text, batchsize -> Generate embeddings
- DISPOSE -> (none) -> Release the embedding model

#### Worker -> Main thread

Message type -> Payload -> Purpose

- PROGRESS -> status, progress, file -> Report model loading progress
- SUCCESS -> requestId, result, -> Return operation result
- ERROR -> requestId, error -> Return operation error

Every request should have a unique `requestId`. This lets us match responses to the correct operation.

```javascript
// Main thread
worker.postMessage({
    type: "EMBED",
    requestId: "req-001",
    payload: {
        texts: ["First document", "Second document"],
        batchSize: 16
    }
});
```

The three worker-related files have distinct responsibilities:
- embedding.worker.js: actual model initialization and inference.
- EmbeddingWorkerClient.js: communication between the main thread and worker.
- embeddingMessages.js: shared message type definitions/constants.

TransformersEmbeddingProvider.js becomes the public-facing adapter. Its initialize(), embed() and dispose() methods will delegate to the worker client.

#### Implementation details
1. Create worker protocol: Define message types and request/response structure.
2. Implement embedding worker: Move Transformers.js initialization and inference into the worker.
3. Implement worker client: Handle requests, responses, progress events and errors.
4. Refactor TransformersEmbeddingProvider: Delegate its existing methods to the worker client
5. Test and benchmark: Compare main-thread and worker execution, verify UI responsiveness and validate WebGPU/WASM.

![alt text](image-1.png)



