<template>
  <div class="collect-page">
    <header class="collect-header">
      <div class="header-left">
        <span class="badge" :class="isOnline ? 'badge-green' : 'badge-amber'">
          {{ isOnline ? '局域网在线' : '离线暂存模式' }}
        </span>
        <button
          v-if="pendingSyncCount > 0"
          type="button"
          class="badge badge-accent sync-btn"
          :disabled="syncing"
          @click="runSync"
        >
          {{ syncing ? '补传中...' : `待补传 ${pendingSyncCount} 条 · 点击同步` }}
        </button>
      </div>
      <RoleBadge role="collect" />
    </header>

    <!-- STEP 1: Pre-binding batch & speaker -->
    <main v-if="!sessionReady" class="setup-wrap">
      <section class="card setup-card">
        <p class="setup-eyebrow">采集前绑定</p>
        <h1 class="setup-title">请先选定批次与录音人</h1>
        <p class="setup-desc">
          绑定后每条录音都会自动标记发音人与设备编号，避免不同受访人的声音混在一起。
        </p>

        <div v-if="bootError" class="error-banner">{{ bootError }}</div>

        <div class="form-group">
          <label class="field-label">当前采集批次</label>
          <select v-model="selectedBatchId" class="select big-select">
            <option :value="null" disabled>请选择批次</option>
            <option v-for="b in batches" :key="b.id" :value="b.id">
              {{ b.name }}（{{ b.code }}）
            </option>
          </select>
        </div>

        <div class="form-group">
          <label class="field-label">当前录音人 / 发音人</label>
          <select v-model="selectedSpeakerId" class="select big-select">
            <option :value="null" disabled>请选择录音人</option>
            <option v-for="s in filteredSpeakers" :key="s.id" :value="s.id">
              {{ s.name }} · {{ s.code }} {{ s.age_group ? `(${s.age_group})` : '' }}
            </option>
          </select>
        </div>

        <button
          type="button"
          class="btn btn-primary setup-cta"
          :disabled="!selectedBatchId || !selectedSpeakerId || loadingWords"
          @click="startSession"
        >
          {{ loadingWords ? '加载词表中...' : '开始田野采集' }}
        </button>
      </section>
    </main>

    <!-- STEP 2: Single-card minimal collector -->
    <main v-else class="collect-main">
      <!-- Slim session bar -->
      <div class="session-bar">
        <div class="session-info">
          <strong>{{ currentSpeaker?.name }}</strong>
          <span class="mono muted">{{ currentSpeaker?.code }}</span>
          <span class="sep">·</span>
          <span class="muted">{{ currentBatch?.name }}</span>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" @click="changeSpeaker">切换录音人</button>
      </div>

      <!-- Progress bar -->
      <div class="progress-wrap">
        <div class="progress-meta">
          <span>第 {{ currentIndex + 1 }} / {{ words.length }} 词</span>
          <span>已录 <strong>{{ recordedWordsCount }}</strong> · 已跳过 {{ skippedWordsCount }}</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" :style="{ width: progressPercent + '%' }"></div>
        </div>
      </div>

      <!-- Focus Word Card -->
      <section v-if="currentWord" class="word-card card">
        <div class="word-meta">
          <span class="badge">{{ currentWord.category || '通用' }}</span>
          <span class="mono muted">{{ currentWord.code }}</span>
          <span class="badge" :class="statusBadgeClass(currentWord.status)">
            {{ statusLabel(currentWord) }}
          </span>
        </div>

        <div class="headword">{{ currentWord.headword }}</div>

        <p v-if="currentWord.hint" class="word-hint">提示：{{ currentWord.hint }}</p>
        <p v-if="currentWord.example_sentence" class="word-example">“{{ currentWord.example_sentence }}”</p>

        <!-- Waveform / Recorder state -->
        <div class="wave-area">
          <WaveformCanvas :stream="mediaStream" :active="isRecording" />
          <div class="timer-row">
            <span v-if="isRecording" class="rec-dot"></span>
            <span class="mono timer-text">{{ formattedTimer }}</span>
            <span v-if="previewBlob && !isRecording" class="badge badge-green">已暂存待确认</span>
          </div>
        </div>

        <!-- Playback preview of just-recorded take -->
        <div v-if="previewUrl && !isRecording" class="preview-box">
          <audio :src="previewUrl" controls class="audio-player"></audio>
          <div v-if="currentWord.recorded_count > 0" class="take-mode-toggle">
            <button
              type="button"
              class="mode-chip"
              :class="{ active: takeMode === 'rerecord' }"
              @click="takeMode = 'rerecord'"
            >
              同人重录（替换上次）
            </button>
            <button
              type="button"
              class="mode-chip"
              :class="{ active: takeMode === 'variant' }"
              @click="takeMode = 'variant'"
            >
              保留多份（变体对照）
            </button>
          </div>
        </div>

        <p v-if="micError" class="error-banner" style="margin: 10px 0 0">{{ micError }}</p>
        <p v-if="toastMsg" class="toast-inline">{{ toastMsg }}</p>

        <!-- Primary huge touch controls: ONLY Record / Rerecord / Skip / Next -->
        <div class="control-stack">
          <button
            v-if="!isRecording && !previewBlob"
            type="button"
            class="btn btn-primary btn-huge"
            @click="startRecording"
          >
            {{ currentWord.recorded_count > 0 ? '● 再录一份' : '● 开始录音' }}
          </button>

          <button
            v-else-if="isRecording"
            type="button"
            class="btn btn-stop btn-huge"
            @click="stopRecording"
          >
            ■ 停止录音
          </button>

          <template v-else>
            <button
              type="button"
              class="btn btn-green btn-huge"
              :disabled="saving"
              @click="confirmSaveAndNext"
            >
              {{ saving ? '保存中...' : '✓ 确认保存 · 下一条' }}
            </button>
          </template>

          <div class="secondary-row">
            <button
              type="button"
              class="btn btn-secondary btn-tall"
              :disabled="isRecording"
              @click="handleRerecordClick"
            >
              ↺ 重录
            </button>

            <button
              type="button"
              class="btn btn-secondary btn-tall"
              :disabled="isRecording"
              @click="openSkipModal"
            >
              跳过
            </button>

            <button
              type="button"
              class="btn btn-secondary btn-tall"
              :disabled="isRecording || currentIndex >= words.length - 1"
              @click="goNext"
            >
              下一条 →
            </button>
          </div>
        </div>
      </section>

      <div class="prev-next-strip">
        <button type="button" class="btn btn-ghost btn-sm" :disabled="currentIndex <= 0 || isRecording" @click="goPrev">
          ← 返回上一条
        </button>
        <span class="muted" style="font-size: 13px">每次聚焦一词，可随时跳过</span>
      </div>
    </main>

    <!-- Skip Reason Modal -->
    <div v-if="showSkipModal" class="modal-backdrop" @click.self="showSkipModal = false">
      <div class="modal-panel">
        <h3 style="margin: 0 0 8px">跳过“{{ currentWord?.headword }}”</h3>
        <p style="margin: 0 0 14px; font-size: 14px; color: var(--muted)">
          无需勉强录入。请轻点一个原因，方便后续统计漏词与代际差异：
        </p>

        <div class="reason-grid">
          <button
            v-for="reason in skipReasons"
            :key="reason"
            type="button"
            class="reason-chip"
            :class="{ active: selectedSkipReason === reason }"
            @click="selectedSkipReason = reason"
          >
            {{ reason }}
          </button>
        </div>

        <input
          v-model="skipNote"
          class="input"
          placeholder="可选补充说明（如：只听说过，不会念）"
          style="margin-top: 12px"
        />

        <div style="display: flex; gap: 10px; justify-content: flex-end; margin-top: 18px">
          <button type="button" class="btn btn-secondary btn-sm" @click="showSkipModal = false">取消</button>
          <button type="button" class="btn btn-primary btn-sm" :disabled="saving" @click="confirmSkip">
            {{ saving ? '提交中...' : '确认跳过并下一条' }}
          </button>
        </div>
      </div>
    </div>

    <!-- Warm, Restrained Milestone Gratitude Overlay -->
    <MilestoneOverlay
      :visible="milestone.visible"
      :eyebrow="milestone.eyebrow"
      :title="milestone.title"
      :message="milestone.message"
      :primary-text="milestone.primaryText"
      @close="milestone.visible = false"
    />
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import RoleBadge from '../components/RoleBadge.vue'
import WaveformCanvas from '../components/WaveformCanvas.vue'
import MilestoneOverlay from '../components/MilestoneOverlay.vue'
import { apiFetch } from '../lib/api.js'
import { getDeviceId, generateClientId } from '../lib/deviceLock.js'
import { enqueuePending, listPending, flushPendingQueue } from '../lib/offlineQueue.js'

const deviceId = getDeviceId()

// Bootstrap state
const batches = ref([])
const speakers = ref([])
const skipReasons = ref(['年轻人不会说', '无对应说法', '发音不确定', '其他'])
const milestoneInterval = ref(30)
const bootError = ref('')

// Pre-binding state
const selectedBatchId = ref(null)
const selectedSpeakerId = ref(null)
const sessionReady = ref(false)
const loadingWords = ref(false)

// Collection state
const words = ref([])
const currentIndex = ref(0)
const sessionRecordedDelta = ref(0)

// Network & offline queue state
const isOnline = ref(navigator.onLine)
const pendingSyncCount = ref(0)
const syncing = ref(false)

// Recording state
const isRecording = ref(false)
const mediaStream = ref(null)
let mediaRecorder = null
let chunks = []
let timerHandle = null
let syncInterval = null
const elapsedMs = ref(0)
const previewBlob = ref(null)
const previewUrl = ref('')
const takeMode = ref('rerecord') // 'rerecord' | 'variant'
const saving = ref(false)
const micError = ref('')
const toastMsg = ref('')

// Skip modal
const showSkipModal = ref(false)
const selectedSkipReason = ref('年轻人不会说')
const skipNote = ref('')

// Milestone overlay
const milestone = ref({
  visible: false,
  eyebrow: '阶段致谢',
  title: '辛苦您了',
  message: '',
  primaryText: '继续下一组'
})

const filteredSpeakers = computed(() => {
  if (!selectedBatchId.value) return speakers.value
  const match = speakers.value.filter((s) => !s.batch_id || s.batch_id === selectedBatchId.value)
  return match.length ? match : speakers.value
})

const currentBatch = computed(() => batches.value.find((b) => b.id === selectedBatchId.value) || null)
const currentSpeaker = computed(() => speakers.value.find((s) => s.id === selectedSpeakerId.value) || null)
const currentWord = computed(() => words.value[currentIndex.value] || null)

const recordedWordsCount = computed(() => words.value.filter((w) => w.status === 'recorded').length)
const skippedWordsCount = computed(() => words.value.filter((w) => w.status === 'skipped').length)
const progressPercent = computed(() => {
  if (!words.value.length) return 0
  const done = words.value.filter((w) => w.status === 'recorded' || w.status === 'skipped').length
  return Math.round((done / words.value.length) * 100)
})

const formattedTimer = computed(() => {
  const sec = Math.floor(elapsedMs.value / 1000)
  const mm = String(Math.floor(sec / 60)).padStart(2, '0')
  const ss = String(sec % 60).padStart(2, '0')
  return `${mm}:${ss}`
})

function statusLabel(w) {
  if (w.status === 'recorded') return `已录 ${w.recorded_count} 份`
  if (w.status === 'skipped') return `已跳过${w.latest_skip_reason ? '：' + w.latest_skip_reason : ''}`
  return '待收录'
}

function statusBadgeClass(status) {
  if (status === 'recorded') return 'badge-green'
  if (status === 'skipped') return 'badge-amber'
  return ''
}

function showToast(msg) {
  toastMsg.value = msg
  setTimeout(() => {
    if (toastMsg.value === msg) toastMsg.value = ''
  }, 2400)
}

async function refreshPendingCount() {
  try {
    const list = await listPending()
    pendingSyncCount.value = list.length
  } catch {
    pendingSyncCount.value = 0
  }
}

async function runSync() {
  if (syncing.value) return
  syncing.value = true
  try {
    const res = await flushPendingQueue()
    pendingSyncCount.value = res.remaining
    if (res.uploaded > 0 || res.reconciled > 0) {
      showToast(`已完成补传对账（补传 ${res.uploaded}，去重确认 ${res.reconciled}）`)
      if (sessionReady.value) {
        await loadWords(false)
      }
    }
  } finally {
    syncing.value = false
  }
}

async function loadBootstrap() {
  bootError.value = ''
  try {
    const data = await apiFetch('/api/collect/bootstrap')
    batches.value = data.batches || []
    speakers.value = data.speakers || []
    skipReasons.value = data.skipReasons || skipReasons.value
    milestoneInterval.value = data.defaultMilestone || 30

    if (batches.value.length === 1) {
      selectedBatchId.value = batches.value[0].id
    }
  } catch (e) {
    bootError.value = '暂无法连接本地服务端，请确认电脑端已启动。'
  }
}

async function loadWords(jumpToFirstPending = true) {
  if (!selectedBatchId.value || !selectedSpeakerId.value) return
  loadingWords.value = true
  try {
    const data = await apiFetch(
      `/api/collect/words?batchId=${selectedBatchId.value}&speakerId=${selectedSpeakerId.value}`
    )
    words.value = data.items || []
    const batch = currentBatch.value
    if (batch?.milestone_interval) {
      milestoneInterval.value = batch.milestone_interval
    }
    if (jumpToFirstPending) {
      const idx = words.value.findIndex((w) => w.status === 'pending')
      currentIndex.value = idx >= 0 ? idx : 0
    }
  } catch (e) {
    bootError.value = e.message || '加载词表失败'
  } finally {
    loadingWords.value = false
  }
}

async function startSession() {
  sessionRecordedDelta.value = 0
  await loadWords(true)
  if (words.value.length) {
    sessionReady.value = true
    resetPreview()
  }
}

function changeSpeaker() {
  stopRecordingCleanup()
  resetPreview()
  sessionReady.value = false
}

function resetPreview() {
  if (previewUrl.value) {
    URL.revokeObjectURL(previewUrl.value)
    previewUrl.value = ''
  }
  previewBlob.value = null
  elapsedMs.value = 0
  micError.value = ''
  takeMode.value = currentWord.value?.recorded_count > 0 ? 'rerecord' : 'primary'
}

function pickBestMimeType() {
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus'
  ]
  if (typeof MediaRecorder === 'undefined') return ''
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported?.(c)) return c
  }
  return ''
}

async function startRecording() {
  micError.value = ''
  resetPreview()

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    micError.value = '当前页面无法访问麦克风。若通过局域网 IP 访问，请使用 https:// 模式（npm run start:https）。'
    return
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    mediaStream.value = stream
    chunks = []
    const mimeType = pickBestMimeType()
    mediaRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)

    mediaRecorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data)
    }

    mediaRecorder.onstop = () => {
      const blob = new Blob(chunks, { type: mediaRecorder.mimeType || 'audio/webm' })
      previewBlob.value = blob
      previewUrl.value = URL.createObjectURL(blob)
      stopStreamTracks()
    }

    mediaRecorder.start()
    isRecording.value = true
    const startTs = Date.now()
    timerHandle = setInterval(() => {
      elapsedMs.value = Date.now() - startTs
    }, 100)
  } catch (err) {
    micError.value = err?.name === 'NotAllowedError'
      ? '麦克风权限被拒绝，请在浏览器地址栏允许访问麦克风。'
      : '无法打开麦克风：' + (err?.message || '未知错误')
    stopStreamTracks()
  }
}

function stopRecording() {
  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    mediaRecorder.stop()
  }
  isRecording.value = false
  if (timerHandle) {
    clearInterval(timerHandle)
    timerHandle = null
  }
}

function stopStreamTracks() {
  if (mediaStream.value) {
    mediaStream.value.getTracks().forEach((t) => t.stop())
    mediaStream.value = null
  }
}

function stopRecordingCleanup() {
  if (isRecording.value) stopRecording()
  stopStreamTracks()
}

function handleRerecordClick() {
  resetPreview()
  if (currentWord.value?.recorded_count > 0) {
    takeMode.value = 'rerecord'
  }
  startRecording()
}

function checkMilestoneAndAdvance() {
  const interval = Math.max(5, Number(milestoneInterval.value) || 30)
  const completedAll = words.value.length > 0 && words.value.every((w) => w.status === 'recorded' || w.status === 'skipped')

  if (completedAll) {
    milestone.value = {
      visible: true,
      eyebrow: '全部完成',
      title: `非常感谢${currentSpeaker.value?.name || '您'}！`,
      message: `本轮 ${words.value.length} 个词已全部记录完成。您的乡音是留给地方文化最珍贵的礼物。`,
      primaryText: '好的，谢谢'
    }
    return
  }

  if (sessionRecordedDelta.value > 0 && sessionRecordedDelta.value % interval === 0) {
    milestone.value = {
      visible: true,
      eyebrow: `已完成 ${sessionRecordedDelta.value} 条`,
      title: '喝口水，歇一会儿吧',
      message: `感谢${currentSpeaker.value?.name || '您'}一直耐心帮忙！这 ${sessionRecordedDelta.value} 个词已经稳稳保存下来，为地方文化留存添了一笔宝贵记录。`,
      primaryText: '继续收录'
    }
  }
}

async function confirmSaveAndNext() {
  if (!previewBlob.value || !currentWord.value) return
  saving.value = true

  const word = currentWord.value
  const clientId = generateClientId()
  const resolvedTakeType =
    word.recorded_count === 0 ? 'primary' : takeMode.value === 'variant' ? 'variant' : 'rerecord'
  const replacesClientId = resolvedTakeType === 'rerecord' ? word.latest_client_id : null
  const recordedAt = new Date().toISOString().replace('T', ' ').slice(0, 19)
  const ext = previewBlob.value.type.includes('mp4') ? '.m4a' : previewBlob.value.type.includes('ogg') ? '.ogg' : '.webm'
  const fileName = `${word.code}_${word.headword}${ext}`

  const fd = new FormData()
  fd.append('audio', previewBlob.value, fileName)
  fd.append('clientId', clientId)
  fd.append('batchId', String(selectedBatchId.value))
  fd.append('speakerId', String(selectedSpeakerId.value))
  fd.append('wordId', String(word.id))
  fd.append('takeType', resolvedTakeType)
  if (replacesClientId) fd.append('replacesClientId', replacesClientId)
  fd.append('durationMs', String(elapsedMs.value || 0))
  fd.append('deviceId', deviceId)
  fd.append('recordedAt', recordedAt)

  let savedLocally = false
  try {
    const res = await fetch('/api/collect/upload', { method: 'POST', body: fd })
    if (!res.ok) throw new Error('server error')
    const data = await res.json()
    word.status = 'recorded'
    word.recorded_count = (word.recorded_count || 0) + 1
    word.take_count = (word.take_count || 0) + 1
    word.latest_client_id = data.recording?.client_id || clientId
    showToast('已安全上传')
  } catch {
    // Weak LAN / offline fallback: store durably in IndexedDB for idempotent auto-sync
    await enqueuePending({
      clientId,
      kind: 'upload',
      audioBlob: previewBlob.value,
      fileName,
      batchId: selectedBatchId.value,
      speakerId: selectedSpeakerId.value,
      wordId: word.id,
      takeType: resolvedTakeType,
      replacesClientId,
      durationMs: elapsedMs.value || 0,
      deviceId,
      recordedAt
    })
    word.status = 'recorded'
    word.recorded_count = (word.recorded_count || 0) + 1
    word.latest_client_id = clientId
    savedLocally = true
    await refreshPendingCount()
    showToast('网络波动，已本地暂存，恢复后自动补传')
  } finally {
    saving.value = false
  }

  sessionRecordedDelta.value++
  resetPreview()
  if (currentIndex.value < words.value.length - 1) {
    currentIndex.value++
  }
  if (!savedLocally) {
    checkMilestoneAndAdvance()
  } else {
    checkMilestoneAndAdvance()
  }
}

function openSkipModal() {
  selectedSkipReason.value = skipReasons.value[0] || '年轻人不会说'
  skipNote.value = ''
  showSkipModal.value = true
}

async function confirmSkip() {
  if (!currentWord.value) return
  saving.value = true
  const word = currentWord.value
  const clientId = generateClientId()
  const recordedAt = new Date().toISOString().replace('T', ' ').slice(0, 19)

  const payload = {
    clientId,
    batchId: selectedBatchId.value,
    speakerId: selectedSpeakerId.value,
    wordId: word.id,
    skipReason: selectedSkipReason.value,
    note: skipNote.value.trim(),
    deviceId,
    recordedAt
  }

  try {
    const res = await fetch('/api/collect/skip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
    if (!res.ok) throw new Error('skip failed')
    showToast('已标记跳过')
  } catch {
    await enqueuePending({ kind: 'skip', ...payload })
    await refreshPendingCount()
    showToast('已本地记录跳过，恢复后自动补传')
  } finally {
    saving.value = false
    showSkipModal.value = false
  }

  if (word.status !== 'recorded') {
    word.status = 'skipped'
    word.latest_skip_reason = selectedSkipReason.value
  }
  resetPreview()
  if (currentIndex.value < words.value.length - 1) {
    currentIndex.value++
  }
  checkMilestoneAndAdvance()
}

function goNext() {
  if (currentIndex.value < words.value.length - 1) {
    resetPreview()
    currentIndex.value++
  }
}

function goPrev() {
  if (currentIndex.value > 0) {
    resetPreview()
    currentIndex.value--
  }
}

function handleOnline() {
  isOnline.value = true
  runSync()
}

function handleOffline() {
  isOnline.value = false
}

onMounted(async () => {
  window.addEventListener('online', handleOnline)
  window.addEventListener('offline', handleOffline)
  await loadBootstrap()
  await refreshPendingCount()
  if (navigator.onLine) runSync()
  syncInterval = setInterval(() => {
    if (navigator.onLine && pendingSyncCount.value > 0) runSync()
  }, 15000)
})

onBeforeUnmount(() => {
  window.removeEventListener('online', handleOnline)
  window.removeEventListener('offline', handleOffline)
  if (syncInterval) clearInterval(syncInterval)
  stopRecordingCleanup()
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value)
})
</script>

<style scoped>
.collect-page {
  min-height: 100vh;
  max-width: 600px;
  margin: 0 auto;
  padding: 14px 14px 36px;
  display: flex;
  flex-direction: column;
}

.collect-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 14px;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.sync-btn {
  cursor: pointer;
}

.setup-wrap {
  flex: 1;
  display: flex;
  align-items: center;
}

.setup-card {
  width: 100%;
  padding: 28px 22px;
}

.setup-eyebrow {
  margin: 0 0 6px;
  font-size: 13px;
  font-weight: 700;
  color: var(--accent);
}

.setup-title {
  margin: 0 0 8px;
  font-size: 24px;
}

.setup-desc {
  margin: 0 0 22px;
  font-size: 14px;
  color: var(--muted);
}

.form-group {
  margin-bottom: 16px;
}

.big-select {
  min-height: 52px;
  font-size: 16px;
}

.setup-cta {
  width: 100%;
  min-height: 56px;
  font-size: 18px;
  margin-top: 8px;
}

.error-banner {
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--danger-soft);
  color: var(--danger);
  font-size: 14px;
  margin-bottom: 14px;
}

.session-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}

.session-info {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  flex-wrap: wrap;
}

.muted {
  color: var(--muted);
}
.sep {
  color: var(--line);
}

.progress-wrap {
  margin-bottom: 14px;
}

.progress-meta {
  display: flex;
  justify-content: space-between;
  font-size: 13px;
  color: var(--muted);
  margin-bottom: 5px;
}

.progress-track {
  height: 7px;
  background: var(--surface-alt);
  border-radius: 999px;
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  background: var(--green);
  border-radius: 999px;
  transition: width 0.25s ease;
}

.word-card {
  padding: 20px 18px 22px;
}

.word-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.headword {
  margin: 22px 0 8px;
  font-size: clamp(46px, 14vw, 68px);
  font-weight: 800;
  text-align: center;
  line-height: 1.15;
  letter-spacing: 0.04em;
}

.word-hint {
  margin: 0;
  text-align: center;
  font-size: 15px;
  color: var(--muted);
}

.word-example {
  margin: 6px 0 0;
  text-align: center;
  font-size: 16px;
  color: var(--ink);
  opacity: 0.85;
}

.wave-area {
  margin: 22px 0 12px;
}

.timer-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-top: 8px;
}

.rec-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--accent);
  animation: pulseDot 1s ease-in-out infinite;
}

@keyframes pulseDot {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.4; transform: scale(0.8); }
}

.timer-text {
  font-size: 16px;
  font-weight: 700;
  color: var(--ink);
}

.preview-box {
  background: var(--surface-alt);
  padding: 12px;
  border-radius: 12px;
  margin-bottom: 14px;
}

.audio-player {
  width: 100%;
  height: 40px;
}

.take-mode-toggle {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 10px;
}

.mode-chip {
  padding: 9px 10px;
  border-radius: 8px;
  border: 1.5px solid var(--line);
  background: var(--surface);
  font-size: 13px;
  font-weight: 600;
  color: var(--muted);
}
.mode-chip.active {
  border-color: var(--green);
  background: var(--green-soft);
  color: var(--green);
}

.toast-inline {
  text-align: center;
  font-size: 14px;
  font-weight: 600;
  color: var(--green);
  margin: 6px 0 10px;
}

.control-stack {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 16px;
}

.btn-huge {
  width: 100%;
  min-height: 68px;
  font-size: 20px;
  border-radius: 16px;
}

.btn-stop {
  background: var(--ink);
  color: #fff;
}

.secondary-row {
  display: grid;
  grid-template-columns: 1fr 1fr 1.2fr;
  gap: 10px;
}

.btn-tall {
  min-height: 54px;
  font-size: 15px;
  padding: 10px 8px;
}

.prev-next-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 12px;
  padding: 0 4px;
}

.reason-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.reason-chip {
  padding: 12px 10px;
  border-radius: 10px;
  border: 1.5px solid var(--line);
  background: var(--surface);
  font-size: 14px;
  font-weight: 600;
}
.reason-chip.active {
  border-color: var(--accent);
  background: #f9e4df;
  color: var(--accent-dark);
}
</style>
