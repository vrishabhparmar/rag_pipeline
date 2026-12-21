import './App.css'
import WebGPUTest from './components/dev/WebGPUTest'
import { benchmarkGenerationModels } from './components/dev/generationBenchmark'
function App() {
  return (
    <>
      <section id="center">
        <WebGPUTest />
        <h1>rag pipeline</h1>
        <button onClick={benchmarkGenerationModels}>Test WebLLM</button>
      </section>
    </>
  )
}

export default App
