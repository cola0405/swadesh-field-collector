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
        <!-- 全部问题一屏铺开，现场直接挑最顺的问题问 -->
        <div class="list-head">
          <span class="badge badge-green">共 {{ questions.length }} 题</span>
          <span class="list-tip">点卡片设为「当前提问」，再点一次取消；不用按顺序问</span>
        </div>

        <ol class="question-list">
          <li v-for="(q, i) in questions" :key="q.id">
            <button
              type="button"
              class="q-card"
              :class="{ active: activeQuestionId === q.id }"
              :aria-pressed="activeQuestionId === q.id"
              @click="toggleActive(q)"
            >
              <span class="q-no" :class="{ active: activeQuestionId === q.id }">{{ i + 1 }}</span>
              <span class="q-main">
                <span class="q-text">{{ q.content }}</span>
                <span v-if="activeQuestionId === q.id || notesByQuestion[q.id]" class="q-foot">
                  <span v-if="activeQuestionId === q.id" class="q-flag q-flag-current">当前提问</span>
                  <span v-if="notesByQuestion[q.id]" class="q-flag q-flag-note">
                    已记 {{ notesByQuestion[q.id] }} 条笔记
                  </span>
                </span>
              </span>
            </button>
          </li>
        </ol>
      </template>

      <!-- Lightweight text-only field notes (no mic, no recording state) -->
      <section class="notes-card card">
        <div class="notes-head">
          <h3>文字笔记（可选，供后台导出摘要）</h3>
          <span v-if="noteSavedTip" class="badge badge-green">{{ noteSavedTip }}</span>
        </div>

        <p class="notes-linked">
          <template v-if="activeQuestion">
            将关联到当前提问：<strong>第 {{ activeQuestionNo }} 题</strong>
          </template>
          <template v-else>未选择当前提问（可在上方点选一题，笔记会关联到该题）</template>
        </p>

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
const activeQuestionId = ref(null)
const notesByQuestion = ref({})

const selectedBatchId = ref(null)
const selectedSpeakerId = ref(null)
const noteText = ref('')
const savingNote = ref(false)
const noteSavedTip = ref('')

const activeQuestion = computed(
  () => questions.value.find((q) => q.id === activeQuestionId.value) || null
)
const activeQuestionNo = computed(() =>
  questions.value.findIndex((q) => q.id === activeQuestionId.value) + 1
)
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

watch([selectedBatchId, selectedSpeakerId], () => {
  refreshNoteCounts()
})

function toggleActive(q) {
  activeQuestionId.value = activeQuestionId.value === q.id ? null : q.id
}

async function refreshNoteCounts() {
  try {
    const qs = new URLSearchParams()
    if (selectedBatchId.value) qs.set('batchId', selectedBatchId.value)
    if (selectedSpeakerId.value) qs.set('speakerId', selectedSpeakerId.value)
    const query = qs.toString()
    const data = await apiFetch(`/api/interview/notes${query ? `?${query}` : ''}`)
    const map = {}
    for (const n of data.notes || []) {
      if (n.question_id) map[n.question_id] = (map[n.question_id] || 0) + 1
    }
    notesByQuestion.value = map
  } catch {
    // 笔记计数只做现场提示，失败不影响主流程
  }
}

async function loadBootstrap() {
  loading.value = true
  error.value = ''
  try {
    const data = await apiFetch('/api/interview/bootstrap')
    questions.value = data.questions || []
    batches.value = data.batches || []
    speakers.value = data.speakers || []
    if (
      activeQuestionId.value &&
      !questions.value.some((q) => q.id === activeQuestionId.value)
    ) {
      activeQuestionId.value = null
    }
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
  const linkedQuestionId = activeQuestion.value?.id || null
  try {
    await apiFetch('/api/interview/notes', {
      method: 'POST',
      body: {
        batchId: selectedBatchId.value,
        speakerId: selectedSpeakerId.value,
        questionId: linkedQuestionId,
        content: noteText.value.trim(),
        deviceId: getDeviceId()
      }
    })
    if (linkedQuestionId) {
      notesByQuestion.value = {
        ...notesByQuestion.value,
        [linkedQuestionId]: (notesByQuestion.value[linkedQuestionId] || 0) + 1
      }
    }
    noteText.value = ''
    noteSavedTip.value = '已保存'
    setTimeout(() => { noteSavedTip.value = '' }, 2500)
  } catch (e) {
    alert(e.message || '保存失败')
  } finally {
    savingNote.value = false
  }
}

onMounted(async () => {
  await loadBootstrap()
  if (!error.value) refreshNoteCounts()
})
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
  margin-bottom: 14px;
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

.list-head {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}

.list-tip {
  font-size: 13px;
  color: var(--muted);
}

.question-list {
  list-style: none;
  margin: 0 0 18px;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.q-card {
  width: 100%;
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 14px 14px;
  border-radius: var(--radius);
  border: 1.5px solid var(--line);
  background: var(--surface);
  text-align: left;
  transition: border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
}

.q-card.active {
  border-color: var(--green);
  background: var(--green-soft);
  box-shadow: 0 4px 14px rgba(45, 106, 79, 0.12);
}

.q-no {
  flex: 0 0 auto;
  width: 32px;
  height: 32px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--surface-alt);
  color: var(--muted);
  font-size: 15px;
  font-weight: 800;
}

.q-no.active {
  background: var(--green);
  color: #fff;
}

.q-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.q-text {
  font-size: 18px;
  line-height: 1.6;
  font-weight: 600;
  color: var(--ink);
  word-break: break-word;
}

.q-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.q-flag {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  line-height: 1.6;
}

.q-flag-current {
  background: var(--green);
  color: #fff;
}

.q-flag-note {
  background: var(--amber-soft);
  color: var(--amber);
}

.notes-card {
  padding: 18px 20px;
}

.notes-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}
.notes-head h3 {
  margin: 0;
  font-size: 15px;
}

.notes-linked {
  margin: 0 0 12px;
  font-size: 13px;
  color: var(--muted);
}
.notes-linked strong {
  color: var(--ink);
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
  .q-text {
    font-size: 17px;
  }
}
</style>
