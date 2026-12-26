import './App.css'
import WebGPUTest from './components/dev/WebGPUTest'
import { benchmarkGenerationModels } from './components/dev/generationBenchmark'
import DocumentUploader from './components/documents/DocumentUploader'
import { pdfParserSmokeTest } from './components/dev/pdfParserSmokeTest'
import { normalizeTest } from './components/dev/normalizeTest.js'
import { ingestionTest } from './components/dev/ingestionTest.js'
import { ingestionRevisionTest } from './components/dev/injestionRevisionTest.js'
import { testTokenCounter } from './components/dev/tokenCounterSmokeTest.js'
import { testFixedChunking } from './components/dev/fixedChunkingTests.js'
import { testSentenceChunking } from './components/dev/sentenceChunkingTest.js'
import { testRecursiveChunking } from './components/dev/recursiveChunkingTest.js'
import { testSemanticChunking } from './components/dev/semanticChunkingTest.js'
import { testChunkSetRepository } from './components/dev/chunkSetRespositoryTest.js'
import { testChunkPersistence } from './components/dev/chunkPersistenceTest.js'
import { testEmbeddingService } from './components/dev/embeddingServiceTest.js'
import { testEmbeddingPersistence } from './components/dev/embeddingPersistenceTest.js'
import { testDocumentProcessing } from './components/dev/documentProcessingTest.js'
import { testEndToEndPDFPipeline, testFailureAndRecovery, verifyPersistedRevision } from './components/dev/endToEndPipelineTest.js'
import { useState } from 'react'
import { WorkspaceTestView } from './components/dev/workSpaceTestView.jsx'
function App() {

  const [id, setId] = useState('')

  const handleVerifyPersistedRevision = async () => {
    try {
      await verifyPersistedRevision(id)
    } catch (error) {
      console.error('Error:', error)
    }
  }

  return (
    <>
      <section id="center">
        {/* <WebGPUTest /> */}
        {/* <h1>rag pipeline</h1> */}
        {/* <button onClick={benchmarkGenerationModels}>Test WebLLM</button> */}
        {/* <DocumentUploader onFileValidated={handleValidatedFile} /> */}
        {/* <button onClick={pdfValidatorSmokeTest}>Test PDF Validator</button> */}
        {/* <button onClick={pdfParserSmokeTest}>Test PDF Parser</button>
        <button onClick={normalizeTest}>Test Normalize</button>
        <button onClick={ingestionTest}>Test Ingestion</button>
        <button onClick={ingestionRevisionTest}>Test Ingestion Revision</button>
        <button onClick={testTokenCounter}>Test Token Counter</button> */}
        {/* <button onClick={testFixedChunking}>Test Fixed Chunking</button> */}
        {/* <button onClick={testSentenceChunking}>Test Sentence Chunking</button> */}
        {/* <button onClick={testRecursiveChunking}>Test Recursive Chunking</button> */}
        {/* <button onClick={testSemanticChunking}>Test Semantic Chunking</button>
        <button onClick={testChunkSetRepository}>Test Chunk Set Repository</button>
        <button onClick={testChunkPersistence}>Test Chunk Persistence</button>
        <button onClick={testEmbeddingService}>Test Embedding Service</button>
        <button onClick={testEmbeddingPersistence}>Test Embedding Persistence</button>
        <button onClick={testDocumentProcessing}>Test Document Processing</button>
        <button onClick={testEndToEndPDFPipeline}>Test End-to-End PDF Pipeline</button>
        <button onClick={testFailureAndRecovery}>Test Failure and Recovery</button>
        <input type="text" value={id} onChange={(e) => setId(e.target.value)} />
        <button onClick={handleVerifyPersistedRevision}>Verify Persisted Revision</button> */}
        <WorkspaceTestView />
      </section>
    </>
  )
}

export default App
