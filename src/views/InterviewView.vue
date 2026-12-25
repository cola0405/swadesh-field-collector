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
      <!-- 全部问题一屏铺开，现场直接挑最顺的问题问，也可现场增删改 -->
      <div class="list-head">
        <span class="badge badge-green">共 {{ questions.length }} 题</span>
        <span class="list-tip">点卡片设为「当前提问」，不用按顺序问</span>
        <button
          type="button"
          class="btn btn-primary btn-sm add-btn"
          :disabled="adding"
          @click="openAdd"
        >
          ＋ 添加问题
        </button>
      </div>

      <section v-if="!questions.length && !adding" class="card empty-card">
        <p style="margin: 0 0 14px; color: var(--muted)">还没有采访问题，现场直接添加即可。</p>
        <button type="button" class="btn btn-primary" @click="openAdd">＋ 添加第一个问题</button>
      </section>

      <ol v-if="questions.length || adding" class="question-list">
        <!-- 新增问题表单 -->
        <li v-if="adding" class="q-card editing">
          <div class="edit-box">
            <textarea
              ref="addTextarea"
              v-model="newContent"
              class="textarea"
              rows="3"
              placeholder="输入新的采访问题..."
              @keydown.ctrl.enter.prevent="submitAdd"
              @keydown.meta.enter.prevent="submitAdd"
              @keydown.esc.stop="cancelAdd"
            ></textarea>
            <div class="edit-actions">
              <button
                type="button"
                class="btn btn-green btn-sm"
                :disabled="!newContent.trim() || saving"
                @click="submitAdd"
              >
                {{ saving ? '保存中...' : '保存' }}
              </button>
              <button type="button" class="btn btn-ghost btn-sm" :disabled="saving" @click="cancelAdd">
                取消
              </button>
              <span class="edit-tip">Ctrl+Enter 保存</span>
            </div>
          </div>
        </li>

        <li
          v-for="(q, i) in questions"
          :key="q.id"
          class="q-card"
          :class="{ active: activeQuestionId === q.id, editing: editingId === q.id }"
        >
          <!-- 编辑态 -->
          <template v-if="editingId === q.id">
            <div class="edit-row">
              <span class="q-no">{{ i + 1 }}</span>
              <div class="edit-box">
                <textarea
                  ref="editTextarea"
                  v-model="editContent"
                  class="textarea"
                  rows="3"
                  @keydown.ctrl.enter.prevent="submitEdit(q)"
                  @keydown.meta.enter.prevent="submitEdit(q)"
                  @keydown.esc.stop="cancelEdit"
                ></textarea>
                <div class="edit-actions">
                  <button
                    type="button"
                    class="btn btn-green btn-sm"
                    :disabled="!editContent.trim() || saving"
                    @click="submitEdit(q)"
                  >
                    {{ saving ? '保存中...' : '保存' }}
                  </button>
                  <button type="button" class="btn btn-ghost btn-sm" :disabled="saving" @click="cancelEdit">
                    取消
                  </button>
                  <span class="edit-tip">Ctrl+Enter 保存</span>
                </div>
              </div>
            </div>
          </template>

          <!-- 展示态 -->
          <template v-else>
            <button
              type="button"
              class="q-select"
              :aria-pressed="activeQuestionId === q.id"
              @click="toggleActive(q)"
            >
              <span class="q-no" :class="{ active: activeQuestionId === q.id }">{{ i + 1 }}</span>
              <span class="q-main">
                <span class="q-text">{{ q.content }}</span>
                <span v-if="activeQuestionId === q.id" class="q-foot">
                  <span class="q-flag q-flag-current">当前提问</span>
                </span>
              </span>
            </button>

            <div class="q-actions">
              <template v-if="pendingDeleteId === q.id">
                <button
                  type="button"
                  class="q-act q-act-danger"
                  :disabled="saving"
                  @click="confirmDelete(q)"
                >
                  {{ saving ? '删除中...' : '确认删除' }}
                </button>
                <button type="button" class="q-act" :disabled="saving" @click="pendingDeleteId = null">
                  取消
                </button>
              </template>
              <template v-else>
                <button type="button" class="q-act" @click="startEdit(q)">编辑</button>
                <button type="button" class="q-act q-act-danger" @click="askDelete(q)">删除</button>
              </template>
            </div>
          </template>
        </li>
      </ol>
    </main>
  </div>
</template>

<script setup>
// Deliberately NO microphone, NO MediaRecorder, NO Web Audio API imported here.
import { ref, nextTick, onMounted } from 'vue'
import RoleBadge from '../components/RoleBadge.vue'
import { apiFetch } from '../lib/api.js'

const loading = ref(true)
const error = ref('')
const questions = ref([])
const activeQuestionId = ref(null)

// 新增
const adding = ref(false)
const newContent = ref('')
const addTextarea = ref(null)

// 编辑
const editingId = ref(null)
const editContent = ref('')
const editTextarea = ref(null)

// 删除（二次确认）
const pendingDeleteId = ref(null)

const saving = ref(false)

function toggleActive(q) {
  pendingDeleteId.value = null
  activeQuestionId.value = activeQuestionId.value === q.id ? null : q.id
}

function focusRef(refVal) {
  const el = Array.isArray(refVal) ? refVal[0] : refVal
  el?.focus?.()
}

function openAdd() {
  editingId.value = null
  pendingDeleteId.value = null
  adding.value = true
  newContent.value = ''
  nextTick(() => focusRef(addTextarea.value))
}

function cancelAdd() {
  adding.value = false
  newContent.value = ''
}

async function submitAdd() {
  const content = newContent.value.trim()
  if (!content || saving.value) return
  saving.value = true
  try {
    const data = await apiFetch('/api/interview/questions', {
      method: 'POST',
      body: { content }
    })
    if (data.question) questions.value.push(data.question)
    cancelAdd()
  } catch (e) {
    alert(e.message || '添加失败')
  } finally {
    saving.value = false
  }
}

function startEdit(q) {
  adding.value = false
  pendingDeleteId.value = null
  editingId.value = q.id
  editContent.value = q.content
  nextTick(() => focusRef(editTextarea.value))
}

function cancelEdit() {
  editingId.value = null
  editContent.value = ''
}

async function submitEdit(q) {
  const content = editContent.value.trim()
  if (!content || saving.value) return
  saving.value = true
  try {
    await apiFetch(`/api/interview/questions/${q.id}`, {
      method: 'PUT',
      body: { content }
    })
    q.content = content
    cancelEdit()
  } catch (e) {
    alert(e.message || '保存失败')
  } finally {
    saving.value = false
  }
}

function askDelete(q) {
  editingId.value = null
  pendingDeleteId.value = q.id
}

async function confirmDelete(q) {
  if (saving.value) return
  saving.value = true
  try {
    await apiFetch(`/api/interview/questions/${q.id}`, { method: 'DELETE' })
    questions.value = questions.value.filter((item) => item.id !== q.id)
    if (activeQuestionId.value === q.id) activeQuestionId.value = null
    pendingDeleteId.value = null
  } catch (e) {
    alert(e.message || '删除失败')
  } finally {
    saving.value = false
  }
}

async function loadBootstrap() {
  loading.value = true
  error.value = ''
  try {
    const data = await apiFetch('/api/interview/bootstrap')
    questions.value = data.questions || []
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

.add-btn {
  margin-left: auto;
  flex: 0 0 auto;
}

.question-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.q-card {
  border-radius: var(--radius);
  border: 1.5px solid var(--line);
  background: var(--surface);
  transition: border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
}

.q-card.active {
  border-color: var(--green);
  background: var(--green-soft);
  box-shadow: 0 4px 14px rgba(45, 106, 79, 0.12);
}

.q-card.editing {
  border-color: var(--accent);
  padding: 12px;
}

.q-select {
  width: 100%;
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 14px 14px 10px;
  text-align: left;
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

.q-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
  padding: 0 10px 10px;
}

.q-act {
  padding: 4px 10px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--muted);
  background: transparent;
  transition: background 0.15s ease, color 0.15s ease;
}

.q-act:hover:not(:disabled) {
  background: var(--surface-alt);
  color: var(--ink);
}

.q-act-danger {
  color: var(--danger);
}

.q-act-danger:hover:not(:disabled) {
  background: var(--danger-soft);
  color: var(--danger);
}

.edit-row {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.edit-box {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.edit-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.edit-tip {
  margin-left: auto;
  font-size: 12px;
  color: var(--muted);
}

@media (max-width: 560px) {
  .q-text {
    font-size: 17px;
  }
}
</style>
