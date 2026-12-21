### Step 1: WebGPU capability detection.

WebGPU provides browser applications with access to GPU compute capabilities.

We need to distinguish three things:
1. WebGPU API availability: Does the browser expose navigator.gpu?
2. GPU adapter availability: Can the browser find a usable GPU adapter?
3. Device initialization: Can we actually obtain a GPU device?

A successful detection will return
```json

{
  "supported": true,
  "status": "available",
  "adapter": {
    "vendor": "Apple",
    "architecture": "Apple GPU",
    "device": "Unknown",
    "description": "Apple GPU"
  },
  "limits": {
    "maxBufferSize": 268435456,
    "maxStorageBufferBindingSize": 134217728,
    "maxComputeWorkgroupSizeX": 256
  },
  "features": []
}

```

### Step 2: WebLLM integration 

WebLLM provides a class called MLCEngine, which is the main interface we'll use to run models.Think of MLCEngine as the equivalent of Ollama's local model-serving runtime, except that it runs inside the browser using WebGPU.Unlike Ollama, WebLLM doesn't require a separate local server. Your React application interacts directly with its runtime.