<template>
  <div class="admin-page">
    <!-- Admin Passcode Gate -->
    <main v-if="!authenticated" class="login-wrap">
      <div class="card login-card">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px">
          <span class="badge badge-green">PC 管理后台</span>
          <RoleBadge role="admin" />
        </div>
        <h1 style="margin: 0 0 8px; font-size: 24px">输入管理口令</h1>
        <p style="margin: 0 0 18px; color: var(--muted); font-size: 14px">
          管理后台包含词表维护、质检软删（回收站）与一键导出功能。默认初始口令：<span class="mono">2026</span>
        </p>

        <input
          v-model="passcodeInput"
          type="password"
          class="input"
          placeholder="请输入管理口令"
          @keyup.enter="login"
        />
        <p v-if="loginError" style="color: var(--danger); font-size: 13px; margin: 8px 0 0">{{ loginError }}</p>

        <button type="button" class="btn btn-primary" style="width: 100%; margin-top: 16px" :disabled="loggingIn" @click="login">
          {{ loggingIn ? '校验中...' : '进入管理后台' }}
        </button>
      </div>
    </main>

    <!-- Authenticated Console -->
    <template v-else>
      <header class="admin-header">
        <div>
          <h1 style="margin: 0; font-size: 22px">方言 Swadesh 200 词 · 方言语料采集管理与质检后台</h1>
          <p class="muted" style="margin: 2px 0 0; font-size: 13px">本地局域网节点 · 音频与数据库均落盘在本地 data/ 目录</p>
        </div>
        <div style="display: flex; align-items: center; gap: 10px">
          <select v-model="activeBatchId" class="select" style="width: auto; min-width: 180px; padding: 7px 10px" @change="refreshAll">
            <option :value="null">全部批次</option>
            <option v-for="b in batches" :key="b.id" :value="b.id">{{ b.name }} ({{ b.code }})</option>
          </select>
          <RoleBadge role="admin" />
          <button type="button" class="btn btn-secondary btn-sm" @click="logout">退出</button>
        </div>
      </header>

      <nav class="tab-bar">
        <button
          v-for="t in tabs"
          :key="t.key"
          type="button"
          class="tab-btn"
          :class="{ active: activeTab === t.key }"
          @click="switchTab(t.key)"
        >
          {{ t.label }}
          <span v-if="t.key === 'qc' && overview.trashedTakes > 0" class="badge badge-danger" style="margin-left: 4px">
            {{ overview.trashedTakes }}
          </span>
        </button>
      </nav>

      <!-- TAB 1: Overview & Missing Words -->
      <section v-if="activeTab === 'overview'" class="panel-grid">
        <div class="kpi-row">
          <div class="card kpi-card">
            <div class="kpi-label">词表总数</div>
            <div class="kpi-value">{{ overview.totalWords }}</div>
          </div>
          <div class="card kpi-card">
            <div class="kpi-label">已覆盖词数</div>
            <div class="kpi-value" style="color: var(--green)">
              {{ overview.coveredWords }} <small>({{ overview.coveragePercent }}%)</small>
            </div>
          </div>
          <div class="card kpi-card">
            <div class="kpi-label">已覆盖例句</div>
            <div class="kpi-value" style="color: var(--green)">
              {{ overview.coveredSentences }} <small>({{ overview.sentenceCoveragePercent }}% / {{ overview.totalSentences }})</small>
            </div>
          </div>
          <div class="card kpi-card">
            <div class="kpi-label">待补漏词</div>
            <div class="kpi-value" style="color: var(--accent)">{{ overview.missingWordsCount }}</div>
          </div>
          <div class="card kpi-card">
            <div class="kpi-label">有效音轨 / 回收站</div>
            <div class="kpi-value">
              {{ overview.recordedTakes }} <small class="muted">/ {{ overview.trashedTakes }}</small>
            </div>
          </div>
        </div>

        <div class="card section-card">
          <h3>各录音人进度</h3>
          <table class="data-table">
            <thead>
              <tr>
                <th>编号</th>
                <th>姓名</th>
                <th>年龄段</th>
                <th>口音备注</th>
                <th>已录词汇</th>
                <th>已录例句</th>
                <th>总音轨</th>
                <th>跳过词数</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="s in overview.speakers" :key="s.id">
                <td class="mono">{{ s.code }}</td>
                <td><strong>{{ s.name }}</strong></td>
                <td>{{ s.age_group || '-' }}</td>
                <td class="muted">{{ s.accent_note || '-' }}</td>
                <td><span class="badge badge-green">{{ s.recorded_words }} / {{ overview.totalWords }}</span></td>
                <td><span class="badge badge-green">{{ s.recorded_sentences || 0 }} / {{ overview.totalSentences }}</span></td>
                <td>{{ s.total_takes || 0 }}</td>
                <td>{{ s.skipped_words || 0 }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="card section-card">
          <h3>全局漏词清单（{{ overview.missingWords?.length || 0 }}）</h3>
          <p v-if="!overview.missingWords?.length" class="muted">太棒了，当前范围内全部词条均已有有效录音！</p>
          <div v-else class="missing-chips">
            <span v-for="w in overview.missingWords" :key="w.id" class="missing-chip">
              <span class="mono">{{ w.code }}</span> {{ w.headword }}
            </span>
          </div>
        </div>
      </section>

      <!-- TAB 2: QC & Recycle Bin -->
      <section v-if="activeTab === 'qc'" class="card section-card">
        <div class="filter-bar">
          <select v-model="qcFilters.speakerId" class="select" @change="loadRecordings">
            <option :value="null">全部录音人</option>
            <option v-for="s in speakers" :key="s.id" :value="s.id">{{ s.name }} ({{ s.code }})</option>
          </select>
          <select v-model="qcFilters.status" class="select" @change="loadRecordings">
            <option value="active">有效记录（排除回收站）</option>
            <option value="recorded">仅已录音</option>
            <option value="skipped">仅已跳过</option>
            <option value="trashed">回收站（已软删）</option>
            <option value="all">全部记录</option>
          </select>
          <input
            v-model="qcFilters.q"
            class="input"
            placeholder="搜索词目 / 姓名 / 原因..."
            @keyup.enter="loadRecordings"
          />
          <button type="button" class="btn btn-secondary btn-sm" @click="loadRecordings">筛选</button>
        </div>

        <table class="data-table">
          <thead>
            <tr>
              <th>词目</th>
              <th>录音人</th>
              <th>状态 / 份次</th>
              <th>试听 / 原因</th>
              <th>设备与时间</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="!recordings.length">
              <td colspan="6" style="text-align: center; color: var(--muted); padding: 28px">暂无匹配记录</td>
            </tr>
            <tr v-for="r in recordings" :key="r.id" :class="{ trashed: r.soft_deleted }">
              <td>
                <div class="mono muted" style="font-size: 12px">{{ r.word_code }}</div>
                <strong>{{ r.word_headword }}</strong>
                <span class="badge" :class="r.item_type === 'sentence' ? 'badge-amber' : ''" style="margin-left: 4px">
                  {{ r.item_type === 'sentence' ? '例句' : '词汇' }}
                </span>
              </td>
              <td>
                <div>{{ r.speaker_name }}</div>
                <div class="mono muted" style="font-size: 12px">{{ r.speaker_code }}</div>
              </td>
              <td>
                <span v-if="r.soft_deleted" class="badge badge-danger">回收站</span>
                <span v-else-if="r.status === 'recorded'" class="badge badge-green">
                  已录 v{{ r.take_no }} · {{ takeTypeText(r.take_type) }}
                </span>
                <span v-else class="badge badge-amber">已跳过</span>
              </td>
              <td style="min-width: 240px">
                <audio
                  v-if="r.status === 'recorded' && r.audio_rel_path"
                  :src="'/media/' + encodeURI(r.audio_rel_path)"
                  controls
                  preload="none"
                  style="width: 100%; height: 34px"
                ></audio>
                <div v-else-if="r.status === 'skipped'" style="font-size: 13px">
                  <strong>{{ r.skip_reason }}</strong>
                  <span v-if="r.note" class="muted"> · {{ r.note }}</span>
                </div>
                <div v-if="r.soft_deleted && r.deleted_reason" class="muted" style="font-size: 12px; margin-top: 3px">
                  删因：{{ r.deleted_reason }}
                </div>
              </td>
              <td style="font-size: 12px">
                <div class="mono muted">{{ r.device_id || '-' }}</div>
                <div class="muted">{{ r.recorded_at }}</div>
              </td>
              <td>
                <div style="display: flex; gap: 6px; flex-wrap: wrap">
                  <button
                    v-if="!r.soft_deleted"
                    type="button"
                    class="btn btn-danger btn-sm"
                    @click="trashRecording(r)"
                  >
                    移入回收站
                  </button>
                  <template v-else>
                    <button type="button" class="btn btn-green btn-sm" @click="restoreRecording(r)">恢复</button>
                    <button type="button" class="btn btn-danger btn-sm" @click="purgeRecording(r)">彻底清理</button>
                  </template>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      <!-- TAB 3: Batches & Speakers -->
      <section v-if="activeTab === 'people'" class="two-col">
        <div class="card section-card">
          <h3>采集批次管理</h3>
          <form class="inline-form" @submit.prevent="createBatch">
            <input v-model="newBatch.code" class="input" placeholder="批次编号 (如 B2026_02)" required />
            <input v-model="newBatch.name" class="input" placeholder="批次名称" required />
            <input v-model="newBatch.location" class="input" placeholder="采集地点（可选）" />
            <input v-model="newBatch.dialect_label" class="input" placeholder="方言点标签（可选）" />
            <input v-model.number="newBatch.milestone_interval" type="number" min="5" class="input" placeholder="致谢里程碑间隔词数（默认30）" />
            <button type="submit" class="btn btn-primary btn-sm">新建批次</button>
          </form>
          <ul class="simple-list">
            <li v-for="b in batches" :key="b.id">
              <div>
                <strong>{{ b.name }}</strong> <span class="mono muted">{{ b.code }}</span>
                <div class="muted" style="font-size: 13px">
                  {{ b.location || '未填地点' }} · 每 {{ b.milestone_interval }} 词触发致谢
                </div>
              </div>
            </li>
          </ul>
        </div>

        <div class="card section-card">
          <h3>录音人 / 发音人管理</h3>
          <form class="inline-form" @submit.prevent="createSpeaker">
            <input v-model="newSpeaker.code" class="input" placeholder="编号 (如 SPK04)" required />
            <input v-model="newSpeaker.name" class="input" placeholder="称呼/姓名" required />
            <select v-model="newSpeaker.age_group" class="select">
              <option value="">年龄段（可选）</option>
              <option value="65+岁">65+岁（老派）</option>
              <option value="50-64岁">50-64岁</option>
              <option value="35-49岁">35-49岁</option>
              <option value="20-34岁">20-34岁（新派）</option>
            </select>
            <input v-model="newSpeaker.accent_note" class="input" placeholder="口音/背景备注" />
            <select v-model="newSpeaker.batch_id" class="select">
              <option :value="null">不限批次</option>
              <option v-for="b in batches" :key="b.id" :value="b.id">{{ b.name }}</option>
            </select>
            <button type="submit" class="btn btn-primary btn-sm">添加录音人</button>
          </form>
          <ul class="simple-list">
            <li v-for="s in speakers" :key="s.id">
              <div>
                <strong>{{ s.name }}</strong> <span class="mono muted">{{ s.code }}</span>
                <div class="muted" style="font-size: 13px">
                  {{ s.age_group || '未填年龄段' }} · {{ s.accent_note || '无备注' }}
                </div>
              </div>
            </li>
          </ul>
        </div>
      </section>

      <!-- TAB 4: Lexicon -->
      <section v-if="activeTab === 'lexicon'" class="two-col">
        <div class="card section-card">
          <h3>新增单条词目</h3>
          <form class="inline-form" @submit.prevent="createWord">
            <input v-model="newWord.code" class="input" placeholder="词目编号 (如 SW046)" required />
            <input v-model="newWord.headword" class="input" placeholder="词目（如：红）" required />
            <input v-model="newWord.category" class="input" placeholder="分类（如：颜色）" />
            <input v-model="newWord.hint" class="input" placeholder="采集提示（可选）" />
            <input v-model="newWord.example_sentence" class="input" placeholder="参考例句（可选）" />
            <button type="submit" class="btn btn-primary btn-sm">添加词条</button>
          </form>

          <h3 style="margin-top: 24px">批量导入 JSON 词表</h3>
          <p class="muted" style="font-size: 13px; margin: 0 0 8px">
            粘贴 JSON 数组（每项含 code, headword, category, hint, example_sentence），可一键导入完整 Swadesh 200 词。
          </p>
          <textarea v-model="importJson" class="textarea mono" rows="6" placeholder='[{"code":"SW101","headword":"天","category":"自然"}]'></textarea>
          <button type="button" class="btn btn-green btn-sm" style="margin-top: 8px" @click="importWords">执行批量导入</button>
        </div>

        <div class="card section-card" style="max-height: 640px; overflow-y: auto">
          <h3>当前词表（{{ words.length }}）</h3>
          <table class="data-table">
            <thead>
              <tr>
                <th>编号</th>
                <th>词目</th>
                <th>分类</th>
                <th>提示</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="w in words" :key="w.id">
                <td class="mono">{{ w.code }}</td>
                <td><strong>{{ w.headword }}</strong></td>
                <td>{{ w.category }}</td>
                <td class="muted">{{ w.hint || '-' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- TAB 5: Interview Topics & Notes -->
      <section v-if="activeTab === 'interview'" class="two-col">
        <div class="card section-card">
          <h3>维护采访题库</h3>
          <form class="inline-form" @submit.prevent="createTopic">
            <input v-model="newTopic.code" class="input" placeholder="话题编号 (如 T05)" required />
            <input v-model="newTopic.title" class="input" placeholder="话题标题" required />
            <input v-model="newTopic.stage_label" class="input" placeholder="阶段标签（如：热身/生活/文化）" />
            <textarea v-model="newTopic.promptsText" class="textarea" rows="3" placeholder="核心问题（每行一条）"></textarea>
            <textarea v-model="newTopic.followUpsText" class="textarea" rows="2" placeholder="追问提示（每行一条）"></textarea>
            <input v-model="newTopic.tips" class="input" placeholder="采集提示（可选）" />
            <button type="submit" class="btn btn-primary btn-sm">新增话题</button>
          </form>

          <ul class="simple-list" style="margin-top: 16px">
            <li v-for="t in topics" :key="t.id">
              <div>
                <strong>{{ t.title }}</strong> <span class="badge">{{ t.stage_label }}</span>
                <div class="muted" style="font-size: 13px">{{ t.prompts?.length || 0 }} 个提问 · {{ t.follow_ups?.length || 0 }} 个追问</div>
              </div>
              <button type="button" class="btn btn-danger btn-sm" @click="deleteTopic(t.id)">删除</button>
            </li>
          </ul>
        </div>

        <div class="card section-card">
          <h3>已收集采访笔记（{{ notes.length }}）</h3>
          <p v-if="!notes.length" class="muted">暂无采访笔记，可在采访提示端（/interview）记录。</p>
          <ul v-else class="simple-list">
            <li v-for="n in notes" :key="n.id" style="align-items: flex-start">
              <div>
                <div style="font-size: 13px" class="muted">
                  {{ n.topic_title || '自由记录' }} · {{ n.speaker_name || '未绑定受访人' }} · {{ n.created_at }}
                </div>
                <p style="margin: 4px 0 0; white-space: pre-wrap">{{ n.content }}</p>
              </div>
              <button type="button" class="btn btn-ghost btn-sm" @click="deleteNote(n.id)">移除</button>
            </li>
          </ul>
        </div>
      </section>

      <!-- TAB 6: Streaming Export & Settings -->
      <section v-if="activeTab === 'export'" class="two-col">
        <div class="card section-card">
          <h3>一键流式导出压缩包</h3>
          <p class="muted" style="font-size: 14px">
            服务端将通过流式 ZIP 直接输出，不会撑爆浏览器内存。导出时自动排除所有回收站（软删除）条目。
          </p>

          <div class="export-summary">
            <div>· 导出范围：<strong>{{ activeBatchId ? batches.find(b => b.id === activeBatchId)?.name : '全部批次' }}</strong></div>
            <div>· 有效音轨数：<strong>{{ overview.recordedTakes }}</strong> 条（跳过记录 <strong>{{ overview.skippedTakes }}</strong> 条）</div>
            <div>· 自动排除回收站：<strong>{{ overview.trashedTakes }}</strong> 条</div>
            <div>· 包含清单：<span class="mono">manifest.csv</span>（含发音人、词目、收录类型（词汇/例句）、份次、类型、跳过原因与相对路径）</div>
            <div>· 音频格式：<strong>原生 WAV</strong>（PCM 16bit 单声道）</div>
          </div>

          <label style="display: flex; align-items: center; gap: 8px; margin: 16px 0; cursor: pointer">
            <input v-model="includeNotesInExport" type="checkbox" style="width: 18px; height: 18px" />
            <span>同时导出采访笔记摘要（<span class="mono">interview_notes.md</span>，当前 {{ overview.noteCount }} 条）</span>
          </label>

          <button type="button" class="btn btn-green" style="width: 100%; min-height: 52px" :disabled="exporting" @click="triggerExport">
            {{ exporting ? '正在流式打包下载...' : '📦 一键导出 ZIP 资料包' }}
          </button>
        </div>

        <div class="card section-card">
          <h3>系统设置</h3>
          <form class="inline-form" @submit.prevent="saveSettings">
            <label class="field-label">默认里程碑致谢间隔（词）</label>
            <input v-model.number="settings.milestone_interval" type="number" min="5" class="input" />

            <label class="field-label" style="margin-top: 8px">更新管理口令（留空不修改，至少 4 位）</label>
            <input v-model="settings.new_passcode" type="password" class="input" placeholder="新管理口令" />

            <button type="submit" class="btn btn-primary btn-sm" style="margin-top: 8px">保存设置</button>
          </form>
        </div>
      </section>
    </template>

    <MilestoneOverlay
      :visible="exportOverlayVisible"
      eyebrow="导出完成"
      title="资料包已安全打包"
      message="感谢您耐心组织本次方言语料采集！这些珍贵的地方声音与记录已经整理归档，随时可用于研究与文化留存。"
      primary-text="返回后台"
      @close="exportOverlayVisible = false"
    />
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import RoleBadge from '../components/RoleBadge.vue'
import MilestoneOverlay from '../components/MilestoneOverlay.vue'
import { apiFetch } from '../lib/api.js'
import { getAdminPasscode, setAdminPasscode, clearAdminPasscode } from '../lib/deviceLock.js'

const authenticated = ref(false)
const passcodeInput = ref('')
const loginError = ref('')
const loggingIn = ref(false)

const tabs = [
  { key: 'overview', label: '总览与漏词' },
  { key: 'qc', label: '录音质检与回收站' },
  { key: 'people', label: '批次与录音人' },
  { key: 'lexicon', label: '词表管理' },
  { key: 'interview', label: '采访题库' },
  { key: 'export', label: '导出与设置' }
]
const activeTab = ref('overview')
const activeBatchId = ref(null)

const overview = ref({
  totalWords: 0,
  coveredWords: 0,
  totalSentences: 0,
  coveredSentences: 0,
  sentenceCoveragePercent: 0,
  missingWordsCount: 0,
  recordedTakes: 0,
  skippedTakes: 0,
  trashedTakes: 0,
  noteCount: 0,
  coveragePercent: 0,
  missingWords: [],
  speakers: []
})
const batches = ref([])
const speakers = ref([])
const words = ref([])
const recordings = ref([])
const topics = ref([])
const notes = ref([])

const qcFilters = ref({
  speakerId: null,
  status: 'active',
  q: ''
})

const newBatch = ref({ code: '', name: '', location: '', dialect_label: '', milestone_interval: 30 })
const newSpeaker = ref({ code: '', name: '', age_group: '', accent_note: '', batch_id: null })
const newWord = ref({ code: '', headword: '', category: '通用', hint: '', example_sentence: '' })
const importJson = ref('')
const newTopic = ref({ code: '', title: '', stage_label: '文化', promptsText: '', followUpsText: '', tips: '' })
const includeNotesInExport = ref(true)
const exporting = ref(false)
const exportOverlayVisible = ref(false)
const settings = ref({ milestone_interval: 30, new_passcode: '' })

function takeTypeText(t) {
  if (t === 'rerecord') return '重录'
  if (t === 'variant') return '变体'
  return '首录'
}

async function verifyAndEnter(code) {
  const res = await fetch('/api/admin/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ passcode: code })
  })
  if (!res.ok) throw new Error('管理口令不正确')
  setAdminPasscode(code)
  authenticated.value = true
  await refreshAll()
}

async function login() {
  loginError.value = ''
  loggingIn.value = true
  try {
    await verifyAndEnter(passcodeInput.value)
  } catch (e) {
    loginError.value = e.message || '口令错误'
  } finally {
    loggingIn.value = false
  }
}

function logout() {
  clearAdminPasscode()
  authenticated.value = false
  passcodeInput.value = ''
}

async function refreshAll() {
  const bParam = activeBatchId.value ? `?batchId=${activeBatchId.value}` : ''
  const [ov, bRes, sRes] = await Promise.all([
    apiFetch(`/api/admin/overview${bParam}`),
    apiFetch('/api/admin/batches'),
    apiFetch('/api/admin/speakers')
  ])
  overview.value = ov
  batches.value = bRes.batches || []
  speakers.value = sRes.speakers || []

  if (activeTab.value === 'qc') await loadRecordings()
  if (activeTab.value === 'lexicon') await loadWords()
  if (activeTab.value === 'interview') await loadInterview()
  if (activeTab.value === 'export') await loadSettings()
}

async function switchTab(key) {
  activeTab.value = key
  if (key === 'qc') await loadRecordings()
  if (key === 'lexicon') await loadWords()
  if (key === 'interview') await loadInterview()
  if (key === 'export') await loadSettings()
}

async function loadRecordings() {
  const qs = new URLSearchParams()
  if (activeBatchId.value) qs.set('batchId', String(activeBatchId.value))
  if (qcFilters.value.speakerId) qs.set('speakerId', String(qcFilters.value.speakerId))
  if (qcFilters.value.status) qs.set('status', qcFilters.value.status)
  if (qcFilters.value.q) qs.set('q', qcFilters.value.q)
  const data = await apiFetch(`/api/admin/recordings?${qs.toString()}`)
  recordings.value = data.recordings || []
}

async function trashRecording(r) {
  const reason = prompt('移入回收站原因（可选）：', '环境噪声过大 / 发音中断')
  if (reason === null) return
  await apiFetch(`/api/admin/recordings/${r.id}/trash`, {
    method: 'POST',
    body: { reason }
  })
  await refreshAll()
}

async function restoreRecording(r) {
  await apiFetch(`/api/admin/recordings/${r.id}/restore`, { method: 'POST' })
  await refreshAll()
}

async function purgeRecording(r) {
  if (!confirm('确认彻底清理该条音频与记录？清理后无法恢复。')) return
  await apiFetch(`/api/admin/recordings/${r.id}`, { method: 'DELETE' })
  await refreshAll()
}

async function createBatch() {
  try {
    await apiFetch('/api/admin/batches', { method: 'POST', body: newBatch.value })
    newBatch.value = { code: '', name: '', location: '', dialect_label: '', milestone_interval: 30 }
    await refreshAll()
  } catch (e) {
    alert(e.message)
  }
}

async function createSpeaker() {
  try {
    await apiFetch('/api/admin/speakers', { method: 'POST', body: newSpeaker.value })
    newSpeaker.value = { code: '', name: '', age_group: '', accent_note: '', batch_id: null }
    await refreshAll()
  } catch (e) {
    alert(e.message)
  }
}

async function loadWords() {
  const data = await apiFetch('/api/admin/words')
  words.value = data.words || []
}

async function createWord() {
  try {
    await apiFetch('/api/admin/words', { method: 'POST', body: newWord.value })
    newWord.value = { code: '', headword: '', category: '通用', hint: '', example_sentence: '' }
    await loadWords()
    await refreshAll()
  } catch (e) {
    alert(e.message)
  }
}

async function importWords() {
  try {
    const parsed = JSON.parse(importJson.value)
    const res = await apiFetch('/api/admin/words/import', {
      method: 'POST',
      body: { words: parsed }
    })
    importJson.value = ''
    alert(`已导入 ${res.imported} 条词目`)
    await loadWords()
    await refreshAll()
  } catch (e) {
    alert('导入失败：' + e.message)
  }
}

async function loadInterview() {
  const bParam = activeBatchId.value ? `?batchId=${activeBatchId.value}` : ''
  const [tRes, nRes] = await Promise.all([
    apiFetch('/api/admin/topics'),
    apiFetch(`/api/admin/notes${bParam}`)
  ])
  topics.value = tRes.topics || []
  notes.value = nRes.notes || []
}

async function createTopic() {
  try {
    await apiFetch('/api/admin/topics', {
      method: 'POST',
      body: {
        code: newTopic.value.code,
        title: newTopic.value.title,
        stage_label: newTopic.value.stage_label,
        prompts: newTopic.value.promptsText.split('\n').map((s) => s.trim()).filter(Boolean),
        follow_ups: newTopic.value.followUpsText.split('\n').map((s) => s.trim()).filter(Boolean),
        tips: newTopic.value.tips
      }
    })
    newTopic.value = { code: '', title: '', stage_label: '文化', promptsText: '', followUpsText: '', tips: '' }
    await loadInterview()
  } catch (e) {
    alert(e.message)
  }
}

async function deleteTopic(id) {
  if (!confirm('确认删除该话题？')) return
  await apiFetch(`/api/admin/topics/${id}`, { method: 'DELETE' })
  await loadInterview()
}

async function deleteNote(id) {
  await apiFetch(`/api/admin/notes/${id}`, { method: 'DELETE' })
  await loadInterview()
}

async function loadSettings() {
  const data = await apiFetch('/api/admin/settings')
  settings.value.milestone_interval = data.milestone_interval || 30
  settings.value.new_passcode = ''
}

async function saveSettings() {
  await apiFetch('/api/admin/settings', { method: 'PUT', body: settings.value })
  if (settings.value.new_passcode && settings.value.new_passcode.trim().length >= 4) {
    setAdminPasscode(settings.value.new_passcode.trim())
  }
  settings.value.new_passcode = ''
  alert('设置已保存')
}

async function triggerExport() {
  exporting.value = true
  try {
    const qs = new URLSearchParams()
    if (activeBatchId.value) qs.set('batchId', String(activeBatchId.value))
    qs.set('includeNotes', includeNotesInExport.value ? '1' : '0')
    qs.set('passcode', getAdminPasscode())

    const res = await fetch(`/api/export/bundle?${qs.toString()}`)
    if (!res.ok) throw new Error('导出失败')
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const cd = res.headers.get('content-disposition') || ''
    const match = cd.match(/filename\*=UTF-8''([^;]+)/)
    a.href = url
    a.download = match ? decodeURIComponent(match[1]) : 'swadesh_export.zip'
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
    exportOverlayVisible.value = true
  } catch (e) {
    alert(e.message || '导出失败')
  } finally {
    exporting.value = false
  }
}

onMounted(async () => {
  const saved = getAdminPasscode()
  if (saved) {
    try {
      await verifyAndEnter(saved)
    } catch {
      clearAdminPasscode()
    }
  }
})
</script>

<style scoped>
.admin-page {
  min-height: 100vh;
  max-width: 1220px;
  margin: 0 auto;
  padding: 20px 20px 48px;
}

.login-wrap {
  min-height: 82vh;
  display: flex;
  align-items: center;
  justify-content: center;
}

.login-card {
  width: 100%;
  max-width: 420px;
  padding: 28px;
}

.admin-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  margin-bottom: 18px;
}

.muted {
  color: var(--muted);
}

.tab-bar {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  border-bottom: 1.5px solid var(--line);
  padding-bottom: 10px;
  margin-bottom: 18px;
}

.tab-btn {
  padding: 9px 15px;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 600;
  color: var(--muted);
}
.tab-btn.active {
  background: var(--ink);
  color: #fff;
}

.panel-grid {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.kpi-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 14px;
}

.kpi-card {
  padding: 18px 20px;
}

.kpi-label {
  font-size: 13px;
  color: var(--muted);
  margin-bottom: 6px;
}

.kpi-value {
  font-size: 30px;
  font-weight: 800;
}
.kpi-value small {
  font-size: 15px;
  font-weight: 600;
}

.section-card {
  padding: 20px;
}
.section-card h3 {
  margin: 0 0 14px;
  font-size: 17px;
}

.two-col {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
  gap: 18px;
}

.filter-bar {
  display: grid;
  grid-template-columns: 200px 210px 1fr auto;
  gap: 10px;
  margin-bottom: 16px;
}

.data-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
}
.data-table th,
.data-table td {
  text-align: left;
  padding: 10px 8px;
  border-bottom: 1px solid var(--line);
  vertical-align: middle;
}
.data-table th {
  font-size: 12px;
  color: var(--muted);
  font-weight: 700;
}
.data-table tr.trashed {
  opacity: 0.72;
  background: #fdf6f5;
}

.missing-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.missing-chip {
  padding: 5px 10px;
  border-radius: 8px;
  background: var(--surface-alt);
  border: 1px solid var(--line);
  font-size: 13px;
}

.inline-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.simple-list {
  list-style: none;
  padding: 0;
  margin: 14px 0 0;
}
.simple-list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 0;
  border-bottom: 1px solid var(--line);
}

.export-summary {
  background: var(--surface-alt);
  border-radius: var(--radius-sm);
  padding: 14px 16px;
  font-size: 14px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

@media (max-width: 720px) {
  .filter-bar {
    grid-template-columns: 1fr;
  }
}
</style>
