<template>
  <div class="interview-page">
    <header class="topbar">
      <div>
        <span class="badge badge-amber">纯提示端 · 无麦克风</span>
        <h1 class="top-title">采访话题与追问提示</h1>
      </div>
      <RoleBadge role="interview" />
    </header>

    <main v-if="loading" class="center-tip">正在加载采访题库...</main>
    <main v-else-if="error" class="center-tip error">{{ error }}</main>

    <main v-else class="layout">
      <!-- Topic selector strip -->
      <nav class="topic-tabs" aria-label="话题列表">
        <button
          v-for="(t, i) in topics"
          :key="t.id"
          type="button"
          class="topic-pill"
          :class="{ active: i === currentIndex }"
          @click="currentIndex = i"
        >
          <span class="mono">{{ t.code }}</span>
          <span>{{ t.title }}</span>
        </button>
      </nav>

      <!-- Active prompt card -->
      <section v-if="currentTopic" class="prompt-card card">
        <div class="card-head">
          <span class="badge badge-green">{{ currentTopic.stage_label || '常规' }}</span>
          <span class="mono muted">{{ currentIndex + 1 }} / {{ topics.length }}</span>
        </div>

        <h2 class="topic-heading">{{ currentTopic.title }}</h2>

        <div class="block">
          <h3>核心提问</h3>
          <ul class="prompt-list">
            <li v-for="(q, idx) in currentTopic.prompts" :key="idx">
              {{ q }}
            </li>
          </ul>
        </div>

        <div v-if="currentTopic.follow_ups?.length" class="block followups">
          <h3>可顺势追问</h3>
          <ul class="followup-list">
            <li v-for="(f, idx) in currentTopic.follow_ups" :key="idx">
              {{ f }}
            </li>
          </ul>
        </div>

        <div v-if="currentTopic.tips" class="tips-box">
          <strong>采集提示：</strong>{{ currentTopic.tips }}
        </div>

        <div class="nav-row">
          <button
            type="button"
            class="btn btn-secondary"
            :disabled="currentIndex <= 0"
            @click="currentIndex--"
          >
            ← 上一个话题
          </button>
          <button
            type="button"
            class="btn btn-primary"
            :disabled="currentIndex >= topics.length - 1"
            @click="currentIndex++"
          >
            下一个话题 →
          </button>
        </div>
      </section>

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
            <option v-for="s in speakers" :key="s.id" :value="s.id">{{ s.name }} ({{ s.code }})</option>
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
import { ref, computed, onMounted } from 'vue'
import RoleBadge from '../components/RoleBadge.vue'
import { apiFetch } from '../lib/api.js'
import { getDeviceId } from '../lib/deviceLock.js'

const loading = ref(true)
const error = ref('')
const topics = ref([])
const batches = ref([])
const speakers = ref([])
const currentIndex = ref(0)

const selectedBatchId = ref(null)
const selectedSpeakerId = ref(null)
const noteText = ref('')
const savingNote = ref(false)
const noteSavedTip = ref('')

const currentTopic = computed(() => topics.value[currentIndex.value] || null)

async function loadBootstrap() {
  loading.value = true
  error.value = ''
  try {
    const data = await apiFetch('/api/interview/bootstrap')
    topics.value = data.topics || []
    batches.value = data.batches || []
    speakers.value = data.speakers || []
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
        topicId: currentTopic.value?.id || null,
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

.topic-tabs {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  padding-bottom: 6px;
  margin-bottom: 14px;
}

.topic-pill {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 9px 14px;
  border-radius: 999px;
  border: 1.5px solid var(--line);
  background: var(--surface);
  font-size: 14px;
  font-weight: 600;
  color: var(--muted);
}

.topic-pill.active {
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

.topic-heading {
  margin: 12px 0 18px;
  font-size: 28px;
  line-height: 1.25;
}

.block h3 {
  margin: 0 0 10px;
  font-size: 14px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--muted);
}

.prompt-list {
  margin: 0 0 20px;
  padding-left: 20px;
  font-size: 20px;
  line-height: 1.6;
}
.prompt-list li {
  margin-bottom: 10px;
}

.followups {
  background: var(--surface-alt);
  padding: 14px 16px;
  border-radius: var(--radius-sm);
  margin-bottom: 16px;
}

.followup-list {
  margin: 0;
  padding-left: 18px;
  font-size: 16px;
  color: var(--ink);
}
.followup-list li {
  margin-bottom: 6px;
}

.tips-box {
  font-size: 14px;
  color: var(--amber);
  background: var(--amber-soft);
  padding: 10px 14px;
  border-radius: var(--radius-sm);
  margin-bottom: 20px;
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
