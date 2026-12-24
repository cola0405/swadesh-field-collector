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
          绑定后每条录音都会自动标记发音人与设备编号，音频以原生 WAV 格式保存。关闭网页后再次打开会自动回到上次进度。
        </p>

        <p v-if="endNotice" class="notice-banner">{{ endNotice }}</p>
        <div v-if="bootError" class="error-banner">{{ bootError }}</div>

        <div class="form-group">
          <label class="field-label">当前采集批次</label>
          <select v-model="selectedBatchId" class="select big-select">
            <option :value="null" disabled>请选择批次</option>
            <option v-for="b in batches" :key="b.id" :value="b.id">
              {{ b.name }}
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

        <p v-if="selectedBatchId || selectedSpeakerId" class="setup-hint">
          本次使用词表：<strong>{{ effectiveListName }}</strong>
          <span v-if="effectiveMilestone"> · 每完成 {{ effectiveMilestone }} 条弹出致谢提示</span>
        </p>

        <button
          type="button"
          class="btn btn-primary setup-cta"
          :disabled="!selectedBatchId || !selectedSpeakerId || loadingWords"
          @click="startSession"
        >
          {{ loadingWords ? '加载词表中...' : '开始方言语料采集' }}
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
          <span class="sep">·</span>
          <span class="badge">{{ wordListName || '默认词表' }}</span>
        </div>
        <div class="session-actions">
          <button type="button" class="btn btn-ghost btn-sm" :disabled="isRecording || saving" @click="changeSpeaker">
            切换录音人
          </button>
          <button type="button" class="btn btn-secondary btn-sm" :disabled="isRecording || saving" @click="openEndConfirm">
            提前结束
          </button>
        </div>
      </div>

      <!-- Progress bar -->
      <div class="progress-wrap">
        <div class="progress-meta">
          <span>第 {{ currentIndex + 1 }} / {{ words.length }} 词</span>
          <span>词汇 <strong>{{ wordRecordedCount }}</strong>/{{ words.length }} · 例句 <strong>{{ sentenceRecordedCount }}</strong>/{{ totalSentenceCount }}</span>
          <span>每 {{ milestoneInterval }} 条致谢</span>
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
        </div>

        <div class="headword">{{ currentWord.headword }}</div>

        <p v-if="currentWord.hint" class="word-hint">提示：{{ currentWord.hint }}</p>

        <div class="example-box" :class="{ empty: !currentWord.has_sentence }">
          <span class="example-label">参考例句</span>
          <span v-if="currentWord.has_sentence" class="example-text">“{{ currentWord.example_sentence }}”</span>
          <span v-else class="example-text muted">该词条暂无参考例句，仅收录词汇</span>
        </div>

        <!-- 两个收录目标的独立状态 -->
        <div class="target-row">
          <div class="target-pill" :class="targetPillClass(currentWord, 'word')">
            <span class="target-name">词汇收录</span>
            <span class="target-state">{{ targetLabel(currentWord, 'word') }}</span>
          </div>
          <div class="target-pill" :class="currentWord.has_sentence ? targetPillClass(currentWord, 'sentence') : 'disabled'">
            <span class="target-name">例句收录</span>
            <span class="target-state">{{ currentWord.has_sentence ? targetLabel(currentWord, 'sentence') : '无参考例句' }}</span>
          </div>
        </div>

        <!-- Waveform / Recorder state -->
        <div class="wave-area">
          <WaveformCanvas :stream="mediaStream" :active="isRecording" />
          <div class="timer-row">
            <span v-if="isRecording" class="rec-dot"></span>
            <span class="mono timer-text">{{ formattedTimer }}</span>
            <span v-if="isRecording" class="badge badge-accent">正在录{{ itemTypeLabel(activeItemType) }}</span>
            <span v-if="previewBlob && !isRecording" class="badge badge-green">WAV 已暂存待确认</span>
          </div>
        </div>

        <!-- Playback preview of just-recorded take -->
        <div v-if="previewUrl && !isRecording" class="preview-box">
          <div class="preview-title">试听 · {{ itemTypeLabel(activeItemType) }}（原生 WAV）</div>
          <audio :src="previewUrl" controls class="audio-player"></audio>
          <div v-if="activeTargetRecordedCount > 0" class="take-mode-toggle">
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

        <!-- Primary touch controls -->
        <div class="control-stack">
          <template v-if="!isRecording && !previewBlob">
            <div class="record-choice-grid">
              <button
                type="button"
                class="btn btn-primary btn-huge choice-btn"
                @click="startRecording('word')"
              >
                <span class="choice-main">● 收录词汇</span>
                <span class="choice-sub">
                  {{ (currentWord.word?.recorded_count || 0) > 0 ? `已录 ${currentWord.word.recorded_count} 份 · 点击再录` : '点击开始录音' }}
                </span>
              </button>
              <button
                type="button"
                class="btn btn-green btn-huge choice-btn"
                :disabled="!currentWord.has_sentence"
                @click="startRecording('sentence')"
              >
                <span class="choice-main">● 收录例句</span>
                <span class="choice-sub">
                  {{ !currentWord.has_sentence
                    ? '暂无参考例句'
                    : (currentWord.sentence?.recorded_count || 0) > 0
                      ? `已录 ${currentWord.sentence.recorded_count} 份 · 点击再录`
                      : '点击开始录音' }}
                </span>
              </button>
            </div>
          </template>

          <button
            v-else-if="isRecording"
            type="button"
            class="btn btn-stop btn-huge"
            @click="stopRecording"
          >
            ■ 停止录音（{{ itemTypeLabel(activeItemType) }}）
          </button>

          <button
            v-else
            type="button"
            class="btn btn-green btn-huge"
            :disabled="saving"
            @click="confirmSaveAndNext"
          >
            {{ saveButtonLabel }}
          </button>

          <div class="secondary-row">
            <button
              type="button"
              class="btn btn-secondary btn-tall"
              :disabled="isRecording || (activeItemType === 'sentence' && !currentWord.has_sentence)"
              @click="handleRerecordClick"
            >
              ↺ 重录
            </button>

            <button
              type="button"
              class="btn btn-secondary btn-tall"
              :disabled="isRecording || (activeItemType === 'sentence' && !currentWord.has_sentence)"
              @click="openSkipModal"
            >
              跳过{{ itemTypeLabel(activeItemType) }}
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
        <span class="muted" style="font-size: 13px">词汇与例句可分别收录，进度自动保存</span>
      </div>
    </main>

    <!-- Skip Reason Modal -->
    <div v-if="showSkipModal" class="modal-backdrop" @click.self="showSkipModal = false">
      <div class="modal-panel">
        <h3 style="margin: 0 0 8px">跳过「{{ currentWord?.headword }}」的{{ itemTypeLabel(activeItemType) }}</h3>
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

    <!-- Early End Confirm Modal -->
    <div v-if="showEndConfirm" class="modal-backdrop" @click.self="showEndConfirm = false">
      <div class="modal-panel">
        <h3 style="margin: 0 0 8px">提前结束本次采集？</h3>
        <p style="margin: 0 0 12px; font-size: 14px; color: var(--muted)">
          已确认保存的进度会保留，下次打开本页可继续采集；当前未确认的录音不会保存。
        </p>
        <div class="end-summary">
          <div><span>已录词汇</span><strong>{{ wordRecordedCount }} / {{ words.length }}</strong></div>
          <div><span>已录例句</span><strong>{{ sentenceRecordedCount }} / {{ totalSentenceCount }}</strong></div>
          <div><span>已跳过</span><strong>{{ wordSkippedCount + sentenceSkippedCount }} 条</strong></div>
        </div>
        <div style="display: flex; gap: 10px; justify-content: flex-end; margin-top: 18px">
          <button type="button" class="btn btn-secondary btn-sm" @click="showEndConfirm = false">继续采集</button>
          <button type="button" class="btn btn-primary btn-sm" @click="confirmEndSession">确认结束</button>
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
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import RoleBadge from '../components/RoleBadge.vue'
import WaveformCanvas from '../components/WaveformCanvas.vue'
import MilestoneOverlay from '../components/MilestoneOverlay.vue'
import { apiFetch } from '../lib/api.js'
import { getDeviceId, generateClientId } from '../lib/deviceLock.js'
import { enqueuePending, listPending, flushPendingQueue } from '../lib/offlineQueue.js'

const SESSION_KEY = 'swadesh_collect_session_v1'
const deviceId = getDeviceId()

// Bootstrap state
const batches = ref([])
const speakers = ref([])
const skipReasons = ref(['不会说', '无对应说法', '发音不确定', '其他'])
const milestoneInterval = ref(30)
const wordListName = ref('')
const bootError = ref('')

// Pre-binding state
const selectedBatchId = ref(null)
const selectedSpeakerId = ref(null)
const sessionReady = ref(false)
const loadingWords = ref(false)
const endNotice = ref('')

// Collection state
const words = ref([])
const currentIndex = ref(0)
const activeItemType = ref('word') // 'word' | 'sentence'
const sessionRecordedDelta = ref(0)

// Network & offline queue state
const isOnline = ref(navigator.onLine)
const pendingSyncCount = ref(0)
const syncing = ref(false)

// Recording state (Web Audio -> PCM 16bit mono WAV)
const isRecording = ref(false)
const mediaStream = ref(null)
let audioCtx = null
let sourceNode = null
let processorNode = null
let muteGainNode = null
let sampleRate = 0
let pcmChunks = []
let pcmLength = 0
let timerHandle = null
let syncInterval = null
const elapsedMs = ref(0)
const previewBlob = ref(null)
const previewUrl = ref('')
const takeMode = ref('rerecord') // 'rerecord' | 'variant'
const saving = ref(false)
const micError = ref('')
const toastMsg = ref('')

// Modals
const showSkipModal = ref(false)
const selectedSkipReason = ref('不会说')
const skipNote = ref('')
const showEndConfirm = ref(false)

// Milestone overlay
const milestone = ref({
  visible: false,
  eyebrow: '阶段致谢',
  title: '辛苦您了',
  message: '',
  primaryText: '继续下一组'
})

const filteredSpeakers = computed(() => {
  if (!selectedBatchId.value) return []
  return speakers.value.filter((s) => s.batch_id === selectedBatchId.value)
})

watch(selectedBatchId, (batchId) => {
  if (!selectedSpeakerId.value) return
  const spk = speakers.value.find((s) => s.id === selectedSpeakerId.value)
  if (!spk || spk.batch_id !== batchId) {
    selectedSpeakerId.value = null
  }
})

const currentBatch = computed(() => batches.value.find((b) => b.id === selectedBatchId.value) || null)
const currentSpeaker = computed(() => speakers.value.find((s) => s.id === selectedSpeakerId.value) || null)
const currentWord = computed(() => words.value[currentIndex.value] || null)

const effectiveListName = computed(() => {
  if (!selectedBatchId.value && !selectedSpeakerId.value) return ''
  return (
    currentSpeaker.value?.word_list_name ||
    currentBatch.value?.word_list_name ||
    '默认词表'
  )
})
const effectiveMilestone = computed(() => {
  if (!selectedBatchId.value && !selectedSpeakerId.value) return 0
  return Math.max(5, Number(currentBatch.value?.milestone_interval) || Number(milestoneInterval.value) || 30)
})

const totalSentenceCount = computed(() => words.value.filter((w) => w.has_sentence).length)
const wordRecordedCount = computed(() => words.value.filter((w) => w.word?.status === 'recorded').length)
const wordSkippedCount = computed(() => words.value.filter((w) => w.word?.status === 'skipped').length)
const sentenceRecordedCount = computed(
  () => words.value.filter((w) => w.has_sentence && w.sentence?.status === 'recorded').length
)
const sentenceSkippedCount = computed(
  () => words.value.filter((w) => w.has_sentence && w.sentence?.status === 'skipped').length
)

const progressPercent = computed(() => {
  const total = words.value.length + totalSentenceCount.value
  if (!total) return 0
  const wordDone = words.value.filter((w) => w.word && w.word.status !== 'pending').length
  const sentenceDone = words.value.filter((w) => w.has_sentence && w.sentence && w.sentence.status !== 'pending').length
  return Math.round(((wordDone + sentenceDone) / total) * 100)
})

const activeTargetRecordedCount = computed(() => {
  const w = currentWord.value
  if (!w) return 0
  return w[activeItemType.value]?.recorded_count || 0
})

// 当前正在收录的目标完成后，另一个目标是否也已处理完（决定保存后是否跳到下一条）
const otherTargetDone = computed(() => {
  const w = currentWord.value
  if (!w) return true
  if (activeItemType.value === 'word') return !w.has_sentence || w.sentence.status !== 'pending'
  return w.word.status !== 'pending'
})

const saveButtonLabel = computed(() => {
  if (saving.value) return '保存中...'
  const label = itemTypeLabel(activeItemType.value)
  return otherTargetDone.value ? `✓ 确认保存${label} · 下一条` : `✓ 确认保存${label}`
})

const formattedTimer = computed(() => {
  const sec = Math.floor(elapsedMs.value / 1000)
  const mm = String(Math.floor(sec / 60)).padStart(2, '0')
  const ss = String(sec % 60).padStart(2, '0')
  return `${mm}:${ss}`
})

function itemTypeLabel(type) {
  return type === 'sentence' ? '例句' : '词汇'
}

function targetLabel(w, type) {
  if (type === 'sentence' && !w.has_sentence) return '无参考例句'
  const t = w[type]
  if (!t) return '待收录'
  if (t.status === 'recorded') return `已录 ${t.recorded_count} 份`
  if (t.status === 'skipped') return `已跳过${t.latest_skip_reason ? '：' + t.latest_skip_reason : ''}`
  return '待收录'
}

function targetPillClass(w, type) {
  const t = w[type]
  if (!t) return 'pending'
  if (t.status === 'recorded') return 'done'
  if (t.status === 'skipped') return 'skipped'
  return 'pending'
}

function syncLegacyFields(word) {
  const t = word.word
  word.status = t.status
  word.recorded_count = t.recorded_count
  word.take_count = t.take_count
  word.latest_client_id = t.latest_client_id
  word.latest_take_no = t.latest_take_no
  word.latest_skip_reason = t.latest_skip_reason
  word.takes = t.takes
}

function showToast(msg) {
  toastMsg.value = msg
  setTimeout(() => {
    if (toastMsg.value === msg) toastMsg.value = ''
  }, 2800)
}

// ---------- Session persistence (关闭网页后可恢复进度) ----------
function saveSessionState() {
  if (!sessionReady.value || !selectedBatchId.value || !selectedSpeakerId.value) return
  try {
    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({
        batchId: selectedBatchId.value,
        speakerId: selectedSpeakerId.value,
        index: currentIndex.value,
        activeItemType: activeItemType.value,
        updatedAt: Date.now()
      })
    )
  } catch {
    // ignore quota / privacy mode errors
  }
}

function loadSessionState() {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const data = JSON.parse(raw)
    if (!data || !data.batchId || !data.speakerId) return null
    return data
  } catch {
    return null
  }
}

function clearSessionState() {
  try {
    localStorage.removeItem(SESSION_KEY)
  } catch {
    // ignore
  }
}

watch([currentIndex, activeItemType, selectedBatchId, selectedSpeakerId], () => {
  saveSessionState()
})

watch(currentWord, (w) => {
  if (w && activeItemType.value === 'sentence' && !w.has_sentence) {
    activeItemType.value = 'word'
  }
})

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

function pickFirstPendingIndex() {
  return words.value.findIndex(
    (w) => w.word?.status === 'pending' || (w.has_sentence && w.sentence?.status === 'pending')
  )
}

async function loadWords(jumpToFirstPending = true) {
  if (!selectedBatchId.value || !selectedSpeakerId.value) return
  loadingWords.value = true
  try {
    const data = await apiFetch(
      `/api/collect/words?batchId=${selectedBatchId.value}&speakerId=${selectedSpeakerId.value}`
    )
    words.value = data.items || []
    if (data.wordList?.name) {
      wordListName.value = data.wordList.name
    } else {
      wordListName.value = currentSpeaker.value?.word_list_name || currentBatch.value?.word_list_name || '默认词表'
    }
    if (data.milestoneInterval) {
      milestoneInterval.value = Math.max(5, Number(data.milestoneInterval) || 30)
    } else if (currentBatch.value?.milestone_interval) {
      milestoneInterval.value = Math.max(5, Number(currentBatch.value.milestone_interval) || 30)
    }
    if (jumpToFirstPending) {
      const idx = pickFirstPendingIndex()
      currentIndex.value = idx >= 0 ? idx : 0
      const w = words.value[currentIndex.value]
      if (w && w.word?.status !== 'pending' && w.has_sentence && w.sentence?.status === 'pending') {
        activeItemType.value = 'sentence'
      } else {
        activeItemType.value = 'word'
      }
    } else if (currentIndex.value > words.value.length - 1) {
      currentIndex.value = Math.max(0, words.value.length - 1)
    }
  } catch (e) {
    bootError.value = e.message || '加载词表失败'
  } finally {
    loadingWords.value = false
  }
}

async function startSession() {
  sessionRecordedDelta.value = 0
  endNotice.value = ''
  await loadWords(true)
  if (words.value.length) {
    sessionReady.value = true
    resetPreview()
    saveSessionState()
  }
}

async function resumeSession(saved) {
  await loadWords(false)
  if (!words.value.length) return
  const idx = Number(saved.index)
  currentIndex.value = Math.min(Math.max(0, Number.isFinite(idx) ? idx : 0), words.value.length - 1)
  const w = words.value[currentIndex.value]
  const desired = saved.activeItemType === 'sentence' ? 'sentence' : 'word'
  activeItemType.value = desired === 'sentence' && !w?.has_sentence ? 'word' : desired
  resetPreview()
  sessionReady.value = true
  endNotice.value = ''
}

function changeSpeaker() {
  stopRecordingCleanup()
  resetPreview()
  sessionReady.value = false
  clearSessionState()
  endNotice.value = ''
}

function openEndConfirm() {
  showEndConfirm.value = true
}

function confirmEndSession() {
  const summary = `上次采集已结束并保存：已录词汇 ${wordRecordedCount.value} / ${words.value.length}，已录例句 ${sentenceRecordedCount.value} / ${totalSentenceCount.value}。下次开始会从待收录词条继续。`
  stopRecordingCleanup()
  resetPreview()
  showEndConfirm.value = false
  sessionReady.value = false
  clearSessionState()
  endNotice.value = summary
  if (pendingSyncCount.value > 0 && navigator.onLine) runSync()
}

function resetPreview() {
  if (previewUrl.value) {
    URL.revokeObjectURL(previewUrl.value)
    previewUrl.value = ''
  }
  previewBlob.value = null
  elapsedMs.value = 0
  micError.value = ''
  takeMode.value = (currentWord.value?.[activeItemType.value]?.recorded_count || 0) > 0 ? 'rerecord' : 'primary'
}

// ---------- Native WAV recording (Web Audio -> PCM 16bit mono) ----------
function cleanupRecorderNodes() {
  try {
    if (processorNode) {
      processorNode.onaudioprocess = null
      processorNode.disconnect()
    }
  } catch {
    // ignore
  }
  try {
    if (sourceNode) sourceNode.disconnect()
  } catch {
    // ignore
  }
  try {
    if (muteGainNode) muteGainNode.disconnect()
  } catch {
    // ignore
  }
  processorNode = null
  sourceNode = null
  muteGainNode = null
  if (audioCtx) {
    const ctx = audioCtx
    audioCtx = null
    try {
      if (ctx.state !== 'closed') ctx.close()
    } catch {
      // ignore
    }
  }
}

function stopStreamTracks() {
  if (mediaStream.value) {
    mediaStream.value.getTracks().forEach((t) => t.stop())
    mediaStream.value = null
  }
}

function encodeWav(chunks, totalLength, rate) {
  const bytesPerSample = 2
  const dataSize = totalLength * bytesPerSample
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)
  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i))
  }

  writeStr(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeStr(8, 'WAVE')
  writeStr(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * bytesPerSample, true)
  view.setUint16(32, bytesPerSample, true)
  view.setUint16(34, 16, true) // 16bit
  writeStr(36, 'data')
  view.setUint32(40, dataSize, true)

  let offset = 44
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      const s = Math.max(-1, Math.min(1, chunk[i]))
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true)
      offset += 2
    }
  }
  return new Blob([view], { type: 'audio/wav' })
}

async function startRecording(itemType = 'word') {
  if (isRecording.value) return
  if (itemType === 'sentence' && !currentWord.value?.has_sentence) return

  activeItemType.value = itemType
  micError.value = ''
  resetPreview()

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    micError.value = '当前页面无法访问麦克风。若通过局域网 IP 访问，请使用 https:// 模式（npm run start:https）。'
    return
  }
  const AudioCtx = window.AudioContext || window.webkitAudioContext
  if (!AudioCtx) {
    micError.value = '当前浏览器不支持 Web Audio 录音，请更换 Chrome / Edge / Safari 新版本。'
    return
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    mediaStream.value = stream
    audioCtx = new AudioCtx()
    if (audioCtx.state === 'suspended') await audioCtx.resume()
    sampleRate = audioCtx.sampleRate
    pcmChunks = []
    pcmLength = 0

    sourceNode = audioCtx.createMediaStreamSource(stream)
    processorNode = audioCtx.createScriptProcessor(4096, 1, 1)
    processorNode.onaudioprocess = (ev) => {
      if (!isRecording.value) return
      const input = ev.inputBuffer.getChannelData(0)
      const copy = new Float32Array(input.length)
      copy.set(input)
      pcmChunks.push(copy)
      pcmLength += copy.length
    }

    // ScriptProcessor 需要接到 destination 才会持续触发，用零增益节点避免回声
    muteGainNode = audioCtx.createGain()
    muteGainNode.gain.value = 0
    sourceNode.connect(processorNode)
    processorNode.connect(muteGainNode)
    muteGainNode.connect(audioCtx.destination)

    isRecording.value = true
    elapsedMs.value = 0
    const startTs = Date.now()
    timerHandle = setInterval(() => {
      elapsedMs.value = Date.now() - startTs
    }, 100)
  } catch (err) {
    micError.value = err?.name === 'NotAllowedError'
      ? '麦克风权限被拒绝，请在浏览器地址栏允许访问麦克风。'
      : '无法打开麦克风：' + (err?.message || '未知错误')
    cleanupRecorderNodes()
    stopStreamTracks()
  }
}

function stopRecording() {
  if (!isRecording.value) return
  isRecording.value = false
  if (timerHandle) {
    clearInterval(timerHandle)
    timerHandle = null
  }
  const recordedMs = sampleRate > 0 ? Math.round((pcmLength / sampleRate) * 1000) : elapsedMs.value
  elapsedMs.value = recordedMs
  cleanupRecorderNodes()
  stopStreamTracks()

  if (pcmLength < Math.floor(sampleRate * 0.15)) {
    pcmChunks = []
    pcmLength = 0
    micError.value = '录音时间过短，请重新录制。'
    return
  }

  const wavBlob = encodeWav(pcmChunks, pcmLength, sampleRate)
  pcmChunks = []
  pcmLength = 0
  previewBlob.value = wavBlob
  previewUrl.value = URL.createObjectURL(wavBlob)
  takeMode.value = (currentWord.value?.[activeItemType.value]?.recorded_count || 0) > 0 ? 'rerecord' : 'primary'
}

function stopRecordingCleanup() {
  if (isRecording.value) {
    isRecording.value = false
    if (timerHandle) {
      clearInterval(timerHandle)
      timerHandle = null
    }
    pcmChunks = []
    pcmLength = 0
    cleanupRecorderNodes()
  }
  stopStreamTracks()
}

function handleRerecordClick() {
  const type = activeItemType.value
  if (type === 'sentence' && !currentWord.value?.has_sentence) return
  resetPreview()
  startRecording(type)
}

function checkMilestoneAndAdvance() {
  const interval = Math.max(5, Number(milestoneInterval.value) || 30)
  const completedAll = words.value.length > 0 && words.value.every(
    (w) => w.word.status !== 'pending' && (!w.has_sentence || w.sentence.status !== 'pending')
  )

  if (completedAll) {
    milestone.value = {
      visible: true,
      eyebrow: '全部完成',
      title: `非常感谢${currentSpeaker.value?.name || '您'}！`,
      message: `本轮 ${words.value.length} 个词条及 ${totalSentenceCount.value} 条例句已全部收录完成。您的乡音是留给地方文化最珍贵的礼物。`,
      primaryText: '好的，谢谢'
    }
    return
  }

  // 按「当前词表已收录总条数」触发，断点续采/刷新页面后同样能准确命中里程碑
  const doneTotal = wordRecordedCount.value + sentenceRecordedCount.value
  if (doneTotal > 0 && doneTotal % interval === 0) {
    milestone.value = {
      visible: true,
      eyebrow: `已完成 ${doneTotal} 条`,
      title: '喝口水，歇一会儿吧',
      message: `感谢${currentSpeaker.value?.name || '您'}一直耐心帮忙！这 ${doneTotal} 条语料已经稳稳保存下来，为地方文化留存添了一笔宝贵记录。`,
      primaryText: '继续收录'
    }
  }
}

async function confirmSaveAndNext() {
  if (!previewBlob.value || !currentWord.value) return
  saving.value = true

  const word = currentWord.value
  const itemType = activeItemType.value
  const target = word[itemType]
  const clientId = generateClientId()
  const resolvedTakeType =
    (target.recorded_count || 0) === 0 ? 'primary' : takeMode.value === 'variant' ? 'variant' : 'rerecord'
  const replacesClientId = resolvedTakeType === 'rerecord' ? target.latest_client_id : null
  const recordedAt = new Date().toISOString().replace('T', ' ').slice(0, 19)
  const fileName = `${word.code}_${word.headword}_${itemType === 'sentence' ? '例句' : '词汇'}.wav`
  const durationMs = elapsedMs.value || 0
  const blob = previewBlob.value

  const fd = new FormData()
  fd.append('audio', blob, fileName)
  fd.append('clientId', clientId)
  fd.append('batchId', String(selectedBatchId.value))
  fd.append('speakerId', String(selectedSpeakerId.value))
  fd.append('wordId', String(word.id))
  fd.append('itemType', itemType)
  fd.append('takeType', resolvedTakeType)
  if (replacesClientId) fd.append('replacesClientId', replacesClientId)
  fd.append('durationMs', String(durationMs))
  fd.append('deviceId', deviceId)
  fd.append('recordedAt', recordedAt)

  let offlineSaved = false
  try {
    const res = await fetch('/api/collect/upload', { method: 'POST', body: fd })
    if (!res.ok) throw new Error('server error')
    const data = await res.json()
    target.latest_client_id = data.recording?.client_id || clientId
  } catch {
    // Weak LAN / offline fallback: store durably in IndexedDB for idempotent auto-sync
    await enqueuePending({
      clientId,
      kind: 'upload',
      audioBlob: blob,
      fileName,
      batchId: selectedBatchId.value,
      speakerId: selectedSpeakerId.value,
      wordId: word.id,
      itemType,
      takeType: resolvedTakeType,
      replacesClientId,
      durationMs,
      deviceId,
      recordedAt
    })
    target.latest_client_id = clientId
    offlineSaved = true
    await refreshPendingCount()
  } finally {
    saving.value = false
  }

  target.status = 'recorded'
  target.recorded_count = (target.recorded_count || 0) + 1
  target.take_count = (target.take_count || 0) + 1
  if (itemType === 'word') syncLegacyFields(word)

  sessionRecordedDelta.value++
  const savedLabel = itemTypeLabel(itemType)
  const shouldAdvance = otherTargetDone.value
  if (!shouldAdvance) {
    activeItemType.value = itemType === 'word' ? 'sentence' : 'word'
  } else {
    activeItemType.value = 'word'
  }
  resetPreview()
  if (shouldAdvance && currentIndex.value < words.value.length - 1) {
    currentIndex.value++
  }

  if (offlineSaved) {
    showToast(
      shouldAdvance
        ? '网络波动，已本地暂存（WAV），恢复后自动补传'
        : `网络波动，已本地暂存${savedLabel}（WAV），请继续收录${itemTypeLabel(activeItemType.value)}`
    )
  } else {
    showToast(
      shouldAdvance
        ? `已保存${savedLabel}（WAV）`
        : `已保存${savedLabel}（WAV），请继续收录${itemTypeLabel(activeItemType.value)}`
    )
  }
  checkMilestoneAndAdvance()
  saveSessionState()
}

function openSkipModal() {
  if (activeItemType.value === 'sentence' && !currentWord.value?.has_sentence) return
  selectedSkipReason.value = skipReasons.value[0] || '不会说'
  skipNote.value = ''
  showSkipModal.value = true
}

async function confirmSkip() {
  if (!currentWord.value) return
  const word = currentWord.value
  const itemType = activeItemType.value
  if (itemType === 'sentence' && !word.has_sentence) {
    showSkipModal.value = false
    return
  }
  saving.value = true
  const clientId = generateClientId()
  const recordedAt = new Date().toISOString().replace('T', ' ').slice(0, 19)

  const payload = {
    clientId,
    batchId: selectedBatchId.value,
    speakerId: selectedSpeakerId.value,
    wordId: word.id,
    itemType,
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
    showToast(`已标记跳过${itemTypeLabel(itemType)}`)
  } catch {
    await enqueuePending({ kind: 'skip', ...payload })
    await refreshPendingCount()
    showToast('已本地记录跳过，恢复后自动补传')
  } finally {
    saving.value = false
    showSkipModal.value = false
  }

  const target = word[itemType]
  if (target.status !== 'recorded') {
    target.status = 'skipped'
    target.latest_skip_reason = selectedSkipReason.value
    if (itemType === 'word') syncLegacyFields(word)
  }
  resetPreview()
  if (currentIndex.value < words.value.length - 1) {
    currentIndex.value++
  }
  checkMilestoneAndAdvance()
  saveSessionState()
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

  const saved = loadSessionState()
  if (saved) {
    if (batches.value.some((b) => b.id === saved.batchId)) selectedBatchId.value = saved.batchId
    const spk = speakers.value.find((s) => s.id === saved.speakerId)
    if (spk && spk.batch_id === selectedBatchId.value) selectedSpeakerId.value = saved.speakerId
  }

  await refreshPendingCount()
  if (navigator.onLine) await runSync()

  if (saved && selectedBatchId.value === saved.batchId && selectedSpeakerId.value === saved.speakerId) {
    await resumeSession(saved)
  }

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

.notice-banner {
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--green-soft);
  color: var(--green);
  font-size: 13px;
  line-height: 1.6;
  margin-bottom: 14px;
}

.form-group {
  margin-bottom: 16px;
}

.big-select {
  min-height: 52px;
  font-size: 16px;
}

.setup-hint {
  margin: -4px 0 8px;
  font-size: 13px;
  color: var(--muted);
  line-height: 1.6;
}
.setup-hint strong {
  color: var(--ink);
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
  flex-wrap: wrap;
}

.session-info {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  flex-wrap: wrap;
}

.session-actions {
  display: flex;
  align-items: center;
  gap: 6px;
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
  gap: 8px;
  flex-wrap: wrap;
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
  margin: 18px 0 8px;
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

.example-box {
  margin: 14px 0 0;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--surface-alt);
  display: flex;
  flex-direction: column;
  gap: 3px;
  text-align: center;
}
.example-box.empty {
  opacity: 0.85;
}
.example-label {
  font-size: 12px;
  font-weight: 700;
  color: var(--muted);
  letter-spacing: 0.04em;
}
.example-text {
  font-size: 16px;
  color: var(--ink);
}

.target-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 12px;
}
.target-pill {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border-radius: 10px;
  border: 1.5px solid var(--line);
  background: var(--surface);
  text-align: center;
}
.target-pill.done {
  border-color: #b9dcc9;
  background: var(--green-soft);
}
.target-pill.skipped {
  border-color: #f0d9b5;
  background: var(--amber-soft);
}
.target-pill.disabled {
  opacity: 0.55;
}
.target-name {
  font-size: 12px;
  font-weight: 700;
  color: var(--muted);
}
.target-state {
  font-size: 13px;
  font-weight: 700;
  color: var(--ink);
}

.wave-area {
  margin: 18px 0 12px;
}

.timer-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-top: 8px;
  flex-wrap: wrap;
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

.preview-title {
  font-size: 12px;
  font-weight: 700;
  color: var(--muted);
  margin-bottom: 6px;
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

.record-choice-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.choice-btn {
  flex-direction: column;
  gap: 2px;
  padding: 10px 8px;
  min-height: 82px;
}
.choice-main {
  font-size: 19px;
  font-weight: 800;
  line-height: 1.2;
}
.choice-sub {
  font-size: 12px;
  font-weight: 500;
  opacity: 0.88;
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
  gap: 8px;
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

.end-summary {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  border-radius: var(--radius-sm);
  background: var(--surface-alt);
  font-size: 14px;
}
.end-summary > div {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}
.end-summary span {
  color: var(--muted);
}
</style>
