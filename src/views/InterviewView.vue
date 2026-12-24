<template>
  <div class="interview-page">
    <header class="topbar">
      <div>
        <span class="badge badge-amber">纯提示端 · 无麦克风</span>
        <h1 class="top-title">采访问题提示</h1>
      </div>
      <RoleBadge role="interview" />
    </header>

    <main v-if="loading" class="center-tip">正在加载采访问题...</main>
    <main v-else-if="error" class="center-tip error">{{ error }}</main>

    <main v-else class="layout">
      <section v-if="!questions.length" class="card empty-card">
        <p style="margin: 0; color: var(--muted)">管理后台尚未录入采访问题，请先在「采访题库」中添加问题。</p>
      </section>

      <template v-else>
        <!-- Question selector strip -->
        <nav class="question-tabs" aria-label="问题列表">
          <button
            v-for="(q, i) in questions"
            :key="q.id"
            type="button"
            class="q-pill"
            :class="{ active: i === currentIndex }"
            @click="currentIndex = i"
          >
            {{ i + 1 }}
          </button>
        </nav>

        <!-- Active question card -->
        <section v-if="currentQuestion" class="prompt-card card">
          <div class="card-head">
            <span class="badge badge-green">第 {{ currentIndex + 1 }} 题</span>
            <span class="mono muted">{{ currentIndex + 1 }} / {{ questions.length }}</span>
          </div>

          <h2 class="question-text">{{ currentQuestion.content }}</h2>

          <div class="nav-row">
            <button
              type="button"
              class="btn btn-secondary"
              :disabled="currentIndex <= 0"
              @click="currentIndex--"
            >
              ← 上一题
            </button>
            <button
              type="button"
              class="btn btn-primary"
              :disabled="currentIndex >= questions.length - 1"
              @click="currentIndex++"
            >
              下一题 →
            </button>
          </div>
        </section>
      </template>

      <!-- Lightweight text-only field notes (no mic, no recording state) -->
      <section class="notes-card card">
        <div class="notes-head">
          <h3>文字笔记（可选，供后台导出摘要）</h3>
          <span v-if="noteSavedTip" class="badge badge-green">{{ noteSavedTip }}</span>
        </div>

        <div class="notes-meta">
          <select v-model="selectedBatchId" class="select">
            <option :value="null">关联批次（可选）</option>
            <option v-for="b in batches" :key="b.id" :value="b.id">{{ b.name }}</option>
          </select>
          <select v-model="selectedSpeakerId" class="select">
            <option :value="null">关联受访人（可选）</option>
            <option v-for="s in filteredSpeakers" :key="s.id" :value="s.id">{{ s.name }} ({{ s.code }})</option>
          </select>
        </div>

        <textarea
          v-model="noteText"
          class="textarea"
          rows="3"
          placeholder="记录受访人提到的文化背景、谚语或新老派用法差异..."
        ></textarea>

        <div style="display: flex; justify-content: flex-end; margin-top: 10px">
          <button
            type="button"
            class="btn btn-green btn-sm"
            :disabled="!noteText.trim() || savingNote"
            @click="saveNote"
          >
            {{ savingNote ? '保存中...' : '保存文字笔记' }}
          </button>
        </div>
      </section>
    </main>
  </div>
</template>

<script setup>
// Deliberately NO microphone, NO MediaRecorder, NO Web Audio API imported here.
import { ref, computed, watch, onMounted } from 'vue'
import RoleBadge from '../components/RoleBadge.vue'
import { apiFetch } from '../lib/api.js'
import { getDeviceId } from '../lib/deviceLock.js'

const loading = ref(true)
const error = ref('')
const questions = ref([])
const batches = ref([])
const speakers = ref([])
const currentIndex = ref(0)

const selectedBatchId = ref(null)
const selectedSpeakerId = ref(null)
const noteText = ref('')
const savingNote = ref(false)
const noteSavedTip = ref('')

const currentQuestion = computed(() => questions.value[currentIndex.value] || null)
const filteredSpeakers = computed(() => {
  if (!selectedBatchId.value) return speakers.value
  return speakers.value.filter((s) => s.batch_id === selectedBatchId.value)
})

watch(selectedBatchId, () => {
  if (!selectedSpeakerId.value) return
  const spk = speakers.value.find((s) => s.id === selectedSpeakerId.value)
  if (!spk || (selectedBatchId.value && spk.batch_id !== selectedBatchId.value)) {
    selectedSpeakerId.value = null
  }
})

async function loadBootstrap() {  loading.value = true
  error.value = ''
  try {
    const data = await apiFetch('/api/interview/bootstrap')
    questions.value = data.questions || []
    batches.value = data.batches || []
    speakers.value = data.speakers || []
    if (currentIndex.value >= questions.value.length) currentIndex.value = 0
  } catch (e) {
    error.value = e.message || '加载失败'
  } finally {
    loading.value = false
  }
}

async function saveNote() {
  if (!noteText.value.trim()) return
  savingNote.value = true
  noteSavedTip.value = ''
  try {
    await apiFetch('/api/interview/notes', {
      method: 'POST',
      body: {
        batchId: selectedBatchId.value,
        speakerId: selectedSpeakerId.value,
        questionId: currentQuestion.value?.id || null,
        content: noteText.value.trim(),
        deviceId: getDeviceId()
      }
    })
    noteText.value = ''
    noteSavedTip.value = '已保存'
    setTimeout(() => { noteSavedTip.value = '' }, 2500)
  } catch (e) {
    alert(e.message || '保存失败')
  } finally {
    savingNote.value = false
  }
}

onMounted(loadBootstrap)
</script>

<style scoped>
.interview-page {
  min-height: 100vh;
  max-width: 820px;
  margin: 0 auto;
  padding: 18px 16px 40px;
}

.topbar {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 18px;
}

.top-title {
  margin: 6px 0 0;
  font-size: 22px;
}

.center-tip {
  text-align: center;
  padding: 48px 16px;
  color: var(--muted);
}
.center-tip.error {
  color: var(--danger);
}

.empty-card {
  padding: 28px 22px;
  margin-bottom: 18px;
  text-align: center;
}

.question-tabs {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  padding-bottom: 6px;
  margin-bottom: 14px;
}

.q-pill {
  flex: 0 0 auto;
  min-width: 38px;
  height: 38px;
  border-radius: 999px;
  border: 1.5px solid var(--line);
  background: var(--surface);
  font-size: 14px;
  font-weight: 700;
  color: var(--muted);
}

.q-pill.active {
  background: var(--ink);
  color: #fff;
  border-color: var(--ink);
}

.prompt-card {
  padding: 26px 22px;
  margin-bottom: 18px;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.muted {
  color: var(--muted);
  font-size: 14px;
}

.question-text {
  margin: 18px 0 24px;
  font-size: 26px;
  line-height: 1.5;
  font-weight: 700;
  color: var(--ink);
}

.nav-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.notes-card {
  padding: 18px 20px;
}

.notes-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}
.notes-head h3 {
  margin: 0;
  font-size: 15px;
}

.notes-meta {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-bottom: 10px;
}

@media (max-width: 560px) {
  .notes-meta {
    grid-template-columns: 1fr;
  }
}
</style>
