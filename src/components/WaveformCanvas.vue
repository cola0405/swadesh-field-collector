<template>
  <canvas ref="canvasRef" class="waveform-canvas" width="600" height="84"></canvas>
</template>

<script setup>
import { ref, watch, onBeforeUnmount } from 'vue'

const props = defineProps({
  stream: { type: Object, default: null },
  active: { type: Boolean, default: false }
})

const canvasRef = ref(null)
let audioCtx = null
let analyser = null
let source = null
let rafId = null

function drawIdle() {
  const canvas = canvasRef.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.strokeStyle = '#d5ccbe'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(0, canvas.height / 2)
  ctx.lineTo(canvas.width, canvas.height / 2)
  ctx.stroke()
}

function stopAudio() {
  if (rafId) {
    cancelAnimationFrame(rafId)
    rafId = null
  }
  if (source) {
    try { source.disconnect() } catch {}
    source = null
  }
  if (audioCtx) {
    try { audioCtx.close() } catch {}
    audioCtx = null
  }
  analyser = null
  drawIdle()
}

function startAudio(stream) {
  stopAudio()
  const canvas = canvasRef.value
  if (!canvas || !stream) return

  const AudioContextClass = window.AudioContext || window.webkitAudioContext
  if (!AudioContextClass) return

  audioCtx = new AudioContextClass()
  analyser = audioCtx.createAnalyser()
  analyser.fftSize = 256
  source = audioCtx.createMediaStreamSource(stream)
  source.connect(analyser)

  const bufferLength = analyser.frequencyBinCount
  const dataArray = new Uint8Array(bufferLength)
  const ctx = canvas.getContext('2d')

  const render = () => {
    if (!analyser) return
    rafId = requestAnimationFrame(render)
    analyser.getByteFrequencyData(dataArray)

    ctx.clearRect(0, 0, canvas.width, canvas.height)
    const barCount = 44
    const step = Math.floor(bufferLength / barCount)
    const gap = 4
    const barWidth = (canvas.width - gap * (barCount - 1)) / barCount
    const centerY = canvas.height / 2

    for (let i = 0; i < barCount; i++) {
      const value = dataArray[i * step] / 255
      const barH = Math.max(4, value * (canvas.height - 14))
      const x = i * (barWidth + gap)
      ctx.fillStyle = value > 0.08 ? '#c84b31' : '#d5ccbe'
      ctx.beginPath()
      ctx.roundRect(x, centerY - barH / 2, barWidth, barH, 3)
      ctx.fill()
    }
  }
  render()
}

watch(
  () => [props.active, props.stream],
  ([active, stream]) => {
    if (active && stream) {
      startAudio(stream)
    } else {
      stopAudio()
    }
  },
  { immediate: true }
)

onBeforeUnmount(stopAudio)
</script>

<style scoped>
.waveform-canvas {
  width: 100%;
  height: 76px;
  display: block;
  border-radius: 12px;
  background: var(--surface-alt);
}
</style>
