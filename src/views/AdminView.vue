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
          <select v-model="activeBatchId" class="select" style="width: auto; min-width: 180px; padding: 7px 10px" @change="onBatchChange">
            <option :value="null">全部批次</option>
            <option v-for="b in batches" :key="b.id" :value="b.id">{{ b.name }}</option>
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
        <div class="filter-bar" style="grid-template-columns: 240px 1fr">
          <select v-model="overviewListId" class="select" @change="refreshAll">
            <option :value="null">全部词表</option>
            <option v-for="wl in wordLists" :key="wl.id" :value="wl.id">
              {{ wl.name }} ({{ wl.word_count }} 词)
            </option>
          </select>
          <div class="muted small" style="align-self: center">
            统计范围按所选词表计算；各词表的漏词清单已移到「词表管理」中按词表逐条排查。
          </div>
        </div>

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
            <button type="button" class="btn btn-ghost btn-sm" style="padding: 4px 0 0; min-height: 0" @click="goLexiconForMissing">
              到「词表管理」按词表排查 →
            </button>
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
                <th v-if="!activeBatchId">所属批次</th>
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
                <td v-if="!activeBatchId">{{ s.batch_name || '-' }}</td>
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
      </section>

      <!-- TAB 2: QC & Recycle Bin -->
      <section v-if="activeTab === 'qc'" class="card section-card">
        <div class="filter-bar qc-filter-bar">
          <select v-model="qcFilters.listId" class="select" @change="loadRecordings">
            <option :value="null">全部词表</option>
            <option v-for="wl in wordLists" :key="wl.id" :value="wl.id">{{ wl.name }}</option>
          </select>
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
              <th>词表</th>
              <th>录音人</th>
              <th>状态 / 份次</th>
              <th>试听 / 原因</th>
              <th>设备与时间</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="!recordings.length">
              <td colspan="7" style="text-align: center; color: var(--muted); padding: 28px">暂无匹配记录</td>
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
                <span class="badge">{{ r.word_list_name || '默认词表' }}</span>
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
          <p class="muted small" style="margin: 0 0 10px">
            批次编号由系统自动生成，只需填写批次名称即可辨识。点击批次可切换右侧该批次的录音人。
          </p>
          <form class="inline-form" @submit.prevent="createBatch">
            <input v-model="newBatch.name" class="input" placeholder="批次名称（必填）" required />
            <input v-model="newBatch.location" class="input" placeholder="采集地点（可选）" />
            <input v-model="newBatch.dialect_label" class="input" placeholder="方言点标签（可选）" />
            <select v-model="newBatch.word_list_id" class="select">
              <option :value="null" disabled>指定词表</option>
              <option v-for="wl in wordLists" :key="wl.id" :value="wl.id">
                {{ wl.name }}（{{ wl.word_count }} 词）
              </option>
            </select>
            <input v-model.number="newBatch.milestone_interval" type="number" min="5" class="input" placeholder="致谢里程碑间隔（默认 30）" />
            <button type="submit" class="btn btn-primary btn-sm">新建批次</button>
          </form>
          <ul class="simple-list">
            <li
              v-for="b in batches"
              :key="b.id"
              class="list-item batch-row"
              :class="{ 'row-active': selectedPeopleBatchId === b.id }"
              @click="selectPeopleBatch(b.id)"
            >
              <template v-if="editingBatchId === b.id">
                <div class="inline-form" style="flex: 1" @click.stop>
                  <div class="edit-grid">
                    <input v-model="batchEdit.name" class="input" placeholder="批次名称" />
                    <input v-model="batchEdit.location" class="input" placeholder="采集地点" />
                    <input v-model="batchEdit.dialect_label" class="input" placeholder="方言点标签" />
                    <select v-model="batchEdit.word_list_id" class="select">
                      <option v-for="wl in wordLists" :key="wl.id" :value="wl.id">
                        {{ wl.name }}（{{ wl.word_count }} 词）
                      </option>
                    </select>
                    <input v-model.number="batchEdit.milestone_interval" type="number" min="5" class="input" placeholder="致谢间隔" />
                  </div>
                  <label class="checkbox-row">
                    <input v-model="batchEdit.is_active" type="checkbox" /> 启用该批次（采集端可见）
                  </label>
                  <div class="edit-actions">
                    <button type="button" class="btn btn-primary btn-sm" @click.stop="saveBatch(b.id)">保存修改</button>
                    <button type="button" class="btn btn-ghost btn-sm" @click.stop="editingBatchId = null">取消</button>
                  </div>
                </div>
              </template>
              <template v-else>
                <div>
                  <strong>{{ b.name }}</strong>
                  <span v-if="!b.is_active" class="badge badge-amber" style="margin-left: 4px">已停用</span>
                  <span v-if="selectedPeopleBatchId === b.id" class="badge badge-green" style="margin-left: 4px">当前管理</span>
                  <div class="muted small">
                    {{ b.location || '未填地点' }} · 词表：{{ b.word_list_name || '默认词表' }} · 每 {{ b.milestone_interval }} 条致谢
                  </div>
                  <div class="muted small">
                    录音人：{{ batchSpeakerCount(b.id) }} 人
                  </div>
                </div>
                <button type="button" class="btn btn-secondary btn-sm" @click.stop="startEditBatch(b)">编辑批次</button>
              </template>
            </li>
          </ul>
        </div>

        <div class="card section-card">
          <h3>
            录音人管理
            <span v-if="selectedPeopleBatch" class="badge badge-green" style="margin-left: 6px">{{ selectedPeopleBatch.name }}</span>
          </h3>
          <template v-if="!selectedPeopleBatch">
            <p class="muted small" style="margin: 0">请先在左侧创建或选择一个批次，再为该批次添加录音人。</p>
          </template>
          <template v-else>
            <p class="muted small" style="margin: 0 0 10px">
              每个批次独立管理自己的录音人，互不影响。录音人编号由系统自动生成（用于音频文件命名），只需填写姓名/称呼。
            </p>
            <form class="inline-form" @submit.prevent="createSpeaker">
              <input v-model="newSpeaker.name" class="input" placeholder="姓名 / 称呼（必填）" required />
              <div class="edit-grid">
                <select v-model="newSpeaker.gender" class="select">
                  <option value="">性别（可选）</option>
                  <option value="男">男</option>
                  <option value="女">女</option>
                </select>
                <select v-model="newSpeaker.age_group" class="select">
                  <option value="">年龄段（可选）</option>
                  <option value="65+岁">65+岁（老派）</option>
                  <option value="50-64岁">50-64岁</option>
                  <option value="35-49岁">35-49岁</option>
                  <option value="20-34岁">20-34岁（新派）</option>
                </select>
              </div>
              <input v-model="newSpeaker.accent_note" class="input" placeholder="口音/背景备注" />
              <select v-model="newSpeaker.word_list_id" class="select">
                <option :value="null">词表：跟随批次</option>
                <option v-for="wl in wordLists" :key="wl.id" :value="wl.id">
                  {{ wl.name }}（{{ wl.word_count }} 词）
                </option>
              </select>
              <button type="submit" class="btn btn-primary btn-sm">添加到「{{ selectedPeopleBatch.name }}」</button>
            </form>
            <p v-if="!batchSpeakers.length" class="muted small" style="margin: 14px 0 0">该批次暂无录音人，请在上方添加。</p>
            <ul v-else class="simple-list">
              <li v-for="s in batchSpeakers" :key="s.id" class="list-item">
                <template v-if="editingSpeakerId === s.id">
                  <div class="inline-form" style="flex: 1">
                    <div class="edit-grid">
                      <input v-model="speakerEdit.name" class="input" placeholder="姓名 / 称呼" />
                      <select v-model="speakerEdit.gender" class="select">
                        <option value="">性别（可选）</option>
                        <option value="男">男</option>
                        <option value="女">女</option>
                      </select>
                      <select v-model="speakerEdit.age_group" class="select">
                        <option value="">年龄段（可选）</option>
                        <option value="65+岁">65+岁（老派）</option>
                        <option value="50-64岁">50-64岁</option>
                        <option value="35-49岁">35-49岁</option>
                        <option value="20-34岁">20-34岁（新派）</option>
                      </select>
                      <input v-model="speakerEdit.accent_note" class="input" placeholder="口音/背景备注" />
                    </div>
                    <select v-model="speakerEdit.word_list_id" class="select">
                      <option :value="null">词表：跟随批次</option>
                      <option v-for="wl in wordLists" :key="wl.id" :value="wl.id">
                        {{ wl.name }}（{{ wl.word_count }} 词）
                      </option>
                    </select>
                    <label class="checkbox-row">
                      <input v-model="speakerEdit.is_active" type="checkbox" /> 启用该录音人（采集端可见）
                    </label>
                    <div class="edit-actions">
                      <button type="button" class="btn btn-primary btn-sm" @click="saveSpeaker(s.id)">保存修改</button>
                      <button type="button" class="btn btn-ghost btn-sm" @click="editingSpeakerId = null">取消</button>
                    </div>
                  </div>
                </template>
                <template v-else>
                  <div>
                    <strong>{{ s.name }}</strong>
                    <span class="mono muted" style="margin-left: 4px; font-size: 12px">编号 {{ s.code }}</span>
                    <span v-if="!s.is_active" class="badge badge-amber" style="margin-left: 4px">已停用</span>
                    <div class="muted small">
                      {{ s.gender || '性别未填' }} · {{ s.age_group || '未填年龄段' }} · {{ s.accent_note || '无备注' }}
                    </div>
                    <div class="muted small">
                      词表：{{ s.word_list_name ? s.word_list_name : '跟随批次' }}
                    </div>
                  </div>
                  <button type="button" class="btn btn-secondary btn-sm" @click="startEditSpeaker(s)">编辑</button>
                </template>
              </li>
            </ul>
          </template>
        </div>
      </section>

      <!-- TAB 4: Lexicon (multiple word lists) -->
      <section v-if="activeTab === 'lexicon'" class="panel-grid">
        <div class="card section-card">
          <div class="card-head-row" style="margin-bottom: 0">
            <h3 style="margin: 0">
              词表清单
              <span class="muted small" style="font-weight: 500; margin-left: 4px">共 {{ wordLists.length }} 个词表</span>
            </h3>
            <div class="collapse-actions">
              <span class="muted small">当前词表</span>
              <select
                class="select"
                style="width: auto; max-width: 240px; padding: 7px 10px"
                :value="activeLexiconListId"
                @change="onLexiconSelectChange"
              >
                <option v-for="wl in wordLists" :key="wl.id" :value="wl.id">
                  {{ wl.name }}（{{ wl.word_count }} 词）
                </option>
              </select>
              <button type="button" class="btn btn-secondary btn-sm" @click="showWordListsPanel = !showWordListsPanel">
                {{ showWordListsPanel ? '收起词表清单' : '展开词表清单' }}
              </button>
            </div>
          </div>

          <template v-if="showWordListsPanel">
            <p class="muted small" style="margin: 12px 0 10px">
              可以把一整套词表拆成多个自定义词表（例如每组 40 词），在「批次与录音人」中为批次或录音人指定词表。
              列表中的「已覆盖 / 漏词」按顶部当前批次范围统计（当前：{{ activeBatchId ? batchLabel(activeBatchId) : '全部批次' }}）。
            </p>
            <form class="row-form" @submit.prevent="createWordList">
            <input v-model="newList.code" class="input" style="max-width: 180px" placeholder="编号（可选，自动生成）" />
            <input v-model="newList.name" class="input" placeholder="词表名称（如：第一组 1-40 词）" required />
            <input v-model="newList.description" class="input" placeholder="说明（可选）" />
            <button type="submit" class="btn btn-primary btn-sm">新建词表</button>
          </form>

          <table class="data-table" style="margin-top: 12px">
            <thead>
              <tr>
                <th>编号</th>
                <th>名称</th>
                <th>说明</th>
                <th>词数</th>
                <th>已覆盖</th>
                <th>漏词</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="wl in wordLists" :key="wl.id" :class="{ 'row-active': activeLexiconListId === wl.id }">
                <template v-if="editingListId === wl.id">
                  <td><input v-model="listEdit.code" class="input" style="min-width: 90px" /></td>
                  <td><input v-model="listEdit.name" class="input" /></td>
                  <td><input v-model="listEdit.description" class="input" /></td>
                  <td>{{ wl.word_count }}</td>
                  <td>{{ wl.covered_count ?? '-' }}</td>
                  <td>{{ wl.missing_count ?? '-' }}</td>
                  <td>
                    <div class="edit-actions">
                      <button type="button" class="btn btn-primary btn-sm" @click="saveWordList(wl.id)">保存</button>
                      <button type="button" class="btn btn-ghost btn-sm" @click="editingListId = null">取消</button>
                    </div>
                  </td>
                </template>
                <template v-else>
                  <td class="mono">{{ wl.code }}</td>
                  <td><strong>{{ wl.name }}</strong></td>
                  <td class="muted">{{ wl.description || '-' }}</td>
                  <td><span class="badge">{{ wl.word_count }}</span></td>
                  <td><span class="badge badge-green">{{ wl.covered_count ?? 0 }}</span></td>
                  <td>
                    <span class="badge" :class="wl.missing_count > 0 ? 'badge-amber' : 'badge-green'">{{ wl.missing_count ?? 0 }}</span>
                  </td>
                  <td>
                    <div class="edit-actions">
                      <button type="button" class="btn btn-secondary btn-sm" @click="selectLexiconList(wl.id, true)">查看词条 / 漏词</button>
                      <button type="button" class="btn btn-secondary btn-sm" @click="startEditList(wl)">编辑</button>
                      <button type="button" class="btn btn-danger btn-sm" @click="deleteWordList(wl)">删除</button>
                    </div>
                  </td>
                </template>
              </tr>
            </tbody>
          </table>
          </template>
        </div>

        <div class="two-col">
          <div class="card section-card">
            <h3>新增词条</h3>
            <form class="inline-form" @submit.prevent="createWord">
              <label class="field-label">添加到词表</label>
              <select v-model="newWordListId" class="select">
                <option v-for="wl in wordLists" :key="wl.id" :value="wl.id">{{ wl.name }}（{{ wl.word_count }} 词）</option>
              </select>
              <div class="edit-grid">
                <input v-model="newWord.code" class="input" placeholder="编号（如 SW046）" required />
                <input v-model="newWord.headword" class="input" placeholder="词目（如：红）" required />
                <input v-model="newWord.category" class="input" placeholder="分类（如：颜色）" />
                <input v-model="newWord.hint" class="input" placeholder="采集提示（可选）" />
              </div>
              <input v-model="newWord.example_sentence" class="input" placeholder="参考例句（可选）" />
              <button type="submit" class="btn btn-primary btn-sm" :disabled="!newWordListId">
                添加到「{{ listNameById(newWordListId) || '未选择词表' }}」
              </button>
            </form>
          </div>

          <div class="card section-card">
            <h3>JSON 批量导入（可新建整套词表）</h3>
            <p class="muted small" style="margin: 0 0 8px">
              选择 JSON 文件或直接粘贴数组（每项含 code, headword, category, hint, example_sentence）。同词表内相同编号会被覆盖更新。
              建议先用「新建词表并导入」导入完整词表，再在下方勾选区间词条拆分到子词表。
            </p>
            <div class="edit-grid">
              <select v-model="importTarget" class="select">
                <option value="current">导入到当前词表：{{ activeLexiconList?.name || '（未选择）' }}</option>
                <option value="new">新建词表并导入…</option>
                <option v-for="wl in wordLists" :key="wl.id" :value="wl.id">导入到：{{ wl.name }}（{{ wl.word_count }} 词）</option>
              </select>
              <label class="btn btn-secondary btn-sm" style="cursor: pointer; margin: 0">
                {{ importFileName || '选择 JSON 文件…' }}
                <input type="file" accept=".json,application/json" style="display: none" @change="onImportFileChange" />
              </label>
            </div>
            <div v-if="importTarget === 'new'" class="edit-grid" style="margin-top: 8px">
              <input v-model="importNewList.name" class="input" placeholder="新词表名称（如：Swadesh 200 完整词表）" />
              <input v-model="importNewList.code" class="input" placeholder="新词表编号（可选，自动生成）" />
            </div>
            <textarea
              v-model="importJson"
              class="textarea mono"
              rows="6"
              style="margin-top: 8px"
              placeholder='[{"code":"SW101","headword":"天","category":"自然"}]'
            ></textarea>
            <button type="button" class="btn btn-green btn-sm" style="margin-top: 8px" @click="importWords">执行批量导入</button>
          </div>
        </div>

        <div class="card section-card">
          <div class="card-head-row" style="margin-bottom: 0">
            <h3 style="margin: 0">{{ activeLexiconList?.name || '当前词表' }} · 词条（{{ words.length }}）</h3>
            <div class="collapse-actions">
              <span class="muted small">勾选可批量编入其他词表；按住 Shift 点击可连选区间</span>
              <button type="button" class="btn btn-secondary btn-sm" @click="showWordsPanel = !showWordsPanel">
                {{ showWordsPanel ? '收起词条' : '展开词条' }}
              </button>
            </div>
          </div>

          <template v-if="showWordsPanel">
          <div class="lexicon-toolbar" style="margin-top: 12px">
            <input v-model="wordSearch" class="input" style="max-width: 220px" placeholder="搜索编号 / 词目 / 分类…" />
            <div class="range-select">
              <span class="muted small">编号区间</span>
              <input v-model="rangeStart" class="input mono" style="width: 96px" placeholder="SW001" />
              <span class="muted">至</span>
              <input v-model="rangeEnd" class="input mono" style="width: 96px" placeholder="SW040" />
              <button type="button" class="btn btn-secondary btn-sm" @click="selectCodeRange">选中区间词条</button>
            </div>
            <span v-if="rangeHint" class="muted small">{{ rangeHint }}</span>
            <button v-if="selectedWordIds.length" type="button" class="btn btn-ghost btn-sm" @click="clearWordSelection">清除选择</button>
          </div>

          <div v-if="selectedWordIds.length" class="batch-bar">
            <strong>已选 {{ selectedWordIds.length }} 条</strong>
            <span class="muted small">目标词表</span>
            <select v-model="batchTargetListId" class="select" style="max-width: 240px">
              <option v-for="wl in wordLists" :key="wl.id" :value="wl.id" :disabled="wl.id === activeLexiconListId">
                {{ wl.name }}（{{ wl.word_count }} 词）{{ wl.id === activeLexiconListId ? '（当前）' : '' }}
              </option>
            </select>
            <button
              type="button"
              class="btn btn-primary btn-sm"
              :disabled="!batchTargetListId || batchTargetListId === activeLexiconListId"
              @click="transferSelected('move')"
            >
              移入目标词表
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              :disabled="!batchTargetListId || batchTargetListId === activeLexiconListId"
              @click="transferSelected('copy')"
            >
              复制到目标词表
            </button>
            <button type="button" class="btn btn-danger btn-sm" @click="deleteSelectedWords">删除所选</button>
            <span class="muted small">「移入」用于拆分词表（原词表不再保留）；「复制」保留原词表。</span>
          </div>

          <table class="data-table">
            <thead>
              <tr>
                <th class="col-check">
                  <input
                    type="checkbox"
                    :checked="allFilteredSelected"
                    :indeterminate="someFilteredSelected"
                    aria-label="全选当前列表"
                    @change="toggleAllFiltered"
                  />
                </th>
                <th class="col-idx">#</th>
                <th>编号</th>
                <th>词目</th>
                <th>分类</th>
                <th>提示</th>
                <th style="white-space: nowrap">覆盖状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="!filteredWords.length">
                <td colspan="8" style="text-align: center; color: var(--muted); padding: 20px">
                  {{ words.length ? '没有匹配搜索条件的词条' : '该词表暂无词条，可在上方新增或 JSON 导入' }}
                </td>
              </tr>
              <template v-for="(w, idx) in filteredWords" :key="w.id">
                <tr :class="{ 'row-selected': selectedWordIds.includes(w.id) }">
                  <td class="col-check">
                    <input
                      type="checkbox"
                      :checked="selectedWordIds.includes(w.id)"
                      :aria-label="'选择 ' + w.code"
                      @click="toggleWordSelection(w, idx, $event)"
                    />
                  </td>
                  <td class="muted mono">{{ idx + 1 }}</td>
                  <td class="mono">{{ w.code }}</td>
                  <td><strong>{{ w.headword }}</strong></td>
                  <td>{{ w.category }}</td>
                  <td class="muted cell-hint" :title="w.hint || ''">{{ w.hint || '-' }}</td>
                  <td>
                    <span v-if="!w.is_active" class="badge">已停用</span>
                    <span v-else-if="missingIdSet.has(w.id)" class="badge badge-amber">漏词</span>
                    <span v-else class="badge badge-green">已覆盖</span>
                  </td>
                  <td>
                    <div class="edit-actions" style="justify-content: flex-start">
                      <button type="button" class="btn btn-secondary btn-sm" @click="startEditWord(w)">编辑</button>
                      <button type="button" class="btn btn-secondary btn-sm" @click="startAssignWord(w)">编入词表…</button>
                      <button type="button" class="btn btn-ghost btn-sm" @click="deleteWord(w)">删除</button>
                    </div>
                  </td>
                </tr>
                <tr v-if="editingWordId === w.id" class="assign-row">
                  <td colspan="8">
                    <div class="word-edit-form">
                      <div class="word-edit-grid">
                        <input v-model="wordEdit.code" class="input" placeholder="词条编号" />
                        <input v-model="wordEdit.headword" class="input" placeholder="词目" />
                        <input v-model="wordEdit.category" class="input" placeholder="分类" />
                        <input v-model="wordEdit.hint" class="input" placeholder="采集提示（可选）" />
                        <input v-model="wordEdit.example_sentence" class="input" placeholder="参考例句（可选）" />
                      </div>
                      <div class="word-edit-foot">
                        <label class="checkbox-row">
                          <input v-model="wordEdit.is_active" type="checkbox" /> 启用该词条（采集端可见）
                        </label>
                        <div class="edit-actions">
                          <button type="button" class="btn btn-primary btn-sm" @click="saveWordEdit(w)">保存修改</button>
                          <button type="button" class="btn btn-ghost btn-sm" @click="editingWordId = null">取消</button>
                        </div>
                      </div>
                    </div>
                  </td>
                </tr>
                <tr v-if="assigningWordId === w.id" class="assign-row">
                  <td colspan="8">
                    <div class="assign-bar">
                      <span>将 <span class="mono">{{ w.code }}</span> <strong>{{ w.headword }}</strong> 编入：</span>
                      <select v-model="assigningTargetId" class="select" style="max-width: 240px">
                        <option v-for="wl in otherWordLists(w.list_id)" :key="wl.id" :value="wl.id">
                          {{ wl.name }}（{{ wl.word_count }} 词）
                        </option>
                      </select>
                      <button type="button" class="btn btn-primary btn-sm" :disabled="!assigningTargetId" @click="assignSingleWord(w, 'move')">
                        移入（原词表移除）
                      </button>
                      <button type="button" class="btn btn-secondary btn-sm" :disabled="!assigningTargetId" @click="assignSingleWord(w, 'copy')">
                        复制一份
                      </button>
                      <button type="button" class="btn btn-ghost btn-sm" @click="assigningWordId = null">取消</button>
                      <span class="muted small">目标词表已有同编号词条时会自动跳过</span>
                    </div>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
          </template>
        </div>

        <div v-if="activeLexiconList" ref="missingPanelEl" class="card section-card">
          <div class="card-head-row" style="margin-bottom: 0">
            <h3 style="margin: 0">漏词清单 · {{ activeLexiconList.name }}（{{ coverage.missingCount }}）</h3>
            <div class="collapse-actions">
              <span class="badge badge-accent">范围：{{ activeBatchId ? batchLabel(activeBatchId) : '全部批次' }}</span>
              <button type="button" class="btn btn-secondary btn-sm" @click="showMissingPanel = !showMissingPanel">
                {{ showMissingPanel ? '收起漏词清单' : '展开漏词清单' }}
              </button>
            </div>
          </div>
          <template v-if="showMissingPanel">
            <div class="coverage-stats" style="margin-top: 12px">
              <span>词数 <strong>{{ coverage.totalWords }}</strong></span>
              <span>已覆盖 <strong style="color: var(--green)">{{ coverage.coveredCount }}</strong></span>
              <span>待补 <strong style="color: var(--accent)">{{ coverage.missingCount }}</strong></span>
            </div>
            <p v-if="!coverage.missingCount" class="muted" style="margin: 0">
              当前范围内该词表全部词条均已有有效词汇录音。
            </p>
            <div v-else class="missing-chips">
              <span v-for="w in coverage.missingWords" :key="w.id" class="missing-chip">
                <span class="mono">{{ w.code }}</span> {{ w.headword }}
              </span>
            </div>
          </template>
        </div>
      </section>

      <!-- TAB 5: Interview Questions & Notes -->
      <section v-if="activeTab === 'interview'" class="two-col">
        <div class="card section-card">
          <h3>采访问题（{{ questions.length }}）</h3>
          <p class="muted small" style="margin: 0 0 10px">只录入问题即可，每行一个问题；采访提示端（/interview）按顺序逐条展示。</p>
          <form class="inline-form" @submit.prevent="createQuestions">
            <textarea
              v-model="newQuestionsText"
              class="textarea"
              rows="4"
              placeholder="请输入采访问题，每行一条，例如：&#10;小时候管爷爷、奶奶怎么叫？&#10;以前村里过年有哪些老规矩？"
            ></textarea>
            <button type="submit" class="btn btn-primary btn-sm">添加问题</button>
          </form>

          <ul class="simple-list" style="margin-top: 16px">
            <li v-if="!questions.length" class="muted" style="font-size: 14px">暂无采访问题</li>
            <li v-for="(q, idx) in questions" :key="q.id" class="list-item">
              <template v-if="editingQuestionId === q.id">
                <div class="inline-form" style="flex: 1">
                  <textarea v-model="questionEditText" class="textarea" rows="2"></textarea>
                  <div class="edit-actions">
                    <button type="button" class="btn btn-primary btn-sm" @click="saveQuestion(q.id)">保存</button>
                    <button type="button" class="btn btn-ghost btn-sm" @click="editingQuestionId = null">取消</button>
                  </div>
                </div>
              </template>
              <template v-else>
                <div style="display: flex; gap: 8px; align-items: flex-start">
                  <span class="mono muted">{{ idx + 1 }}.</span>
                  <span style="white-space: pre-wrap">{{ q.content }}</span>
                </div>
                <div class="edit-actions">
                  <button type="button" class="btn btn-secondary btn-sm" @click="startEditQuestion(q)">编辑</button>
                  <button type="button" class="btn btn-danger btn-sm" @click="deleteQuestion(q.id)">删除</button>
                </div>
              </template>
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
                  {{ n.question_title || n.topic_title || '自由记录' }} · {{ n.speaker_name || '未绑定受访人' }} · {{ n.created_at }}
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
            <div>· 包含清单：<span class="mono">manifest.csv</span>（含发音人、所属词表、词目、收录类型（词汇/例句）、份次、类型、跳过原因与相对路径）</div>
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
            <label class="field-label">默认里程碑致谢间隔（条）</label>
            <input v-model.number="settings.milestone_interval" type="number" min="5" class="input" />
            <p class="muted small" style="margin: 0">
              修改并保存后会同步到所有批次，采集端完成对应条数后立即弹出致谢提示；单个批次仍可在「批次与录音人」中单独调整。
            </p>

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
import { ref, computed, nextTick, onMounted } from 'vue'
import RoleBadge from '../components/RoleBadge.vue'
import MilestoneOverlay from '../components/MilestoneOverlay.vue'
import { apiFetch } from '../lib/api.js'
import { getAdminPasscode, setAdminPasscode, clearAdminPasscode } from '../lib/deviceLock.js'

const authenticated = ref(false)
const passcodeInput = ref('')
const loginError = ref('')
const loggingIn = ref(false)

const tabs = [
  { key: 'overview', label: '总览' },
  { key: 'qc', label: '录音质检与回收站' },
  { key: 'people', label: '批次与录音人' },
  { key: 'lexicon', label: '词表管理' },
  { key: 'interview', label: '采访题库' },
  { key: 'export', label: '导出与设置' }
]
const activeTab = ref('overview')
const activeBatchId = ref(null)
const overviewListId = ref(null)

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
const wordLists = ref([])
const words = ref([])
const recordings = ref([])
const questions = ref([])
const notes = ref([])

const qcFilters = ref({
  speakerId: null,
  listId: null,
  status: 'active',
  q: ''
})

const newBatch = ref({ name: '', location: '', dialect_label: '', word_list_id: null, milestone_interval: 30 })
const newSpeaker = ref({ name: '', gender: '', age_group: '', accent_note: '', word_list_id: null, batch_id: null })
const newWord = ref({ code: '', headword: '', category: '通用', hint: '', example_sentence: '' })
const importJson = ref('')
const newList = ref({ code: '', name: '', description: '' })
const newQuestionsText = ref('')
const includeNotesInExport = ref(true)
const exporting = ref(false)
const exportOverlayVisible = ref(false)
const settings = ref({ milestone_interval: 30, new_passcode: '' })

// Inline edit states
const editingBatchId = ref(null)
const batchEdit = ref({})
const editingSpeakerId = ref(null)
const speakerEdit = ref({})
const editingListId = ref(null)
const listEdit = ref({})
const editingQuestionId = ref(null)
const questionEditText = ref('')
const activeLexiconListId = ref(null)
const selectedPeopleBatchId = ref(null)

// 词表管理：漏词排查、勾选 / 区间选中、批量编入
const coverage = ref(emptyCoverage())
const wordSearch = ref('')
const selectedWordIds = ref([])
const lastCheckedIndex = ref(-1)
const rangeStart = ref('')
const rangeEnd = ref('')
const rangeHint = ref('')
const batchTargetListId = ref(null)
const assigningWordId = ref(null)
const assigningTargetId = ref(null)
const editingWordId = ref(null)
const wordEdit = ref({
  code: '',
  headword: '',
  category: '',
  hint: '',
  example_sentence: '',
  is_active: true
})
const showWordListsPanel = ref(false)
const showWordsPanel = ref(false)
const showMissingPanel = ref(false)
const missingPanelEl = ref(null)
const newWordListId = ref(null)
const importTarget = ref('current')
const importNewList = ref({ name: '', code: '' })
const importFileName = ref('')

const activeLexiconList = computed(
  () => wordLists.value.find((wl) => wl.id === activeLexiconListId.value) || null
)
const selectedPeopleBatch = computed(
  () => batches.value.find((b) => b.id === selectedPeopleBatchId.value) || null
)
const batchSpeakers = computed(() =>
  speakers.value.filter((s) => s.batch_id === selectedPeopleBatchId.value)
)
const filteredWords = computed(() => {
  const q = wordSearch.value.trim().toLowerCase()
  if (!q) return words.value
  return words.value.filter((w) =>
    [w.code, w.headword, w.category, w.hint].some((v) => String(v || '').toLowerCase().includes(q))
  )
})
const missingIdSet = computed(() => new Set((coverage.value.missingWords || []).map((w) => w.id)))
const allFilteredSelected = computed(
  () =>
    filteredWords.value.length > 0 &&
    filteredWords.value.every((w) => selectedWordIds.value.includes(w.id))
)
const someFilteredSelected = computed(
  () =>
    !allFilteredSelected.value &&
    filteredWords.value.some((w) => selectedWordIds.value.includes(w.id))
)

function emptyCoverage() {
  return {
    listId: null,
    totalWords: 0,
    coveredCount: 0,
    missingCount: 0,
    skippedOnlyCount: 0,
    missingWords: []
  }
}

function batchLabel(id) {
  return batches.value.find((b) => b.id === id)?.name || ''
}

function listNameById(id) {
  return wordLists.value.find((l) => l.id === Number(id))?.name || ''
}

function otherWordLists(sourceListId) {
  return wordLists.value.filter((wl) => wl.id !== sourceListId)
}

function batchSpeakerCount(batchId) {
  return speakers.value.filter((s) => s.batch_id === batchId).length
}

function selectPeopleBatch(batchId) {
  selectedPeopleBatchId.value = batchId
  editingSpeakerId.value = null
  newSpeaker.value.batch_id = batchId
}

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

function onBatchChange() {
  if (activeBatchId.value) {
    const batch = batches.value.find((b) => b.id === activeBatchId.value)
    overviewListId.value = batch?.word_list_id || null
  } else {
    overviewListId.value = null
  }
  refreshAll()
}

async function refreshAll() {
  const qs = new URLSearchParams()
  if (activeBatchId.value) qs.set('batchId', String(activeBatchId.value))
  if (overviewListId.value) qs.set('listId', String(overviewListId.value))
  const listQs = activeBatchId.value ? `?batchId=${activeBatchId.value}` : ''
  const [ov, bRes, sRes, lRes, setRes] = await Promise.all([
    apiFetch(`/api/admin/overview?${qs.toString()}`),
    apiFetch('/api/admin/batches'),
    apiFetch('/api/admin/speakers'),
    apiFetch(`/api/admin/word-lists${listQs}`),
    apiFetch('/api/admin/settings')
  ])
  overview.value = ov
  batches.value = bRes.batches || []
  speakers.value = sRes.speakers || []
  wordLists.value = lRes.wordLists || []
  if (setRes?.milestone_interval) {
    settings.value.milestone_interval = setRes.milestone_interval
  }

  if (overviewListId.value && !wordLists.value.some((wl) => wl.id === overviewListId.value)) {
    overviewListId.value = null
  }
  if (!activeLexiconListId.value || !wordLists.value.some((wl) => wl.id === activeLexiconListId.value)) {
    activeLexiconListId.value = wordLists.value[0]?.id || null
    clearWordSelection()
    editingWordId.value = null
    assigningWordId.value = null
  }
  if (!newWordListId.value || !wordLists.value.some((wl) => wl.id === newWordListId.value)) {
    newWordListId.value = activeLexiconListId.value
  }
  if (!batchTargetListId.value || !wordLists.value.some((wl) => wl.id === batchTargetListId.value) || batchTargetListId.value === activeLexiconListId.value) {
    batchTargetListId.value = wordLists.value.find((wl) => wl.id !== activeLexiconListId.value)?.id || null
  }
  if (
    importTarget.value !== 'current' &&
    importTarget.value !== 'new' &&
    !wordLists.value.some((wl) => wl.id === importTarget.value)
  ) {
    importTarget.value = 'current'
  }
  if (!newBatch.value.word_list_id) {
    newBatch.value.word_list_id = activeLexiconListId.value
    newBatch.value.milestone_interval = settings.value.milestone_interval || 30
  }
  if (!selectedPeopleBatchId.value || !batches.value.some((b) => b.id === selectedPeopleBatchId.value)) {
    selectedPeopleBatchId.value = batches.value[0]?.id || null
    editingSpeakerId.value = null
  }
  newSpeaker.value.batch_id = selectedPeopleBatchId.value

  if (activeTab.value === 'qc') await loadRecordings()
  if (activeTab.value === 'lexicon') {
    await Promise.all([loadWords(), loadCoverage()])
  }
  if (activeTab.value === 'interview') await loadInterview()
}

async function switchTab(key) {
  activeTab.value = key
  if (key === 'qc') await loadRecordings()
  if (key === 'lexicon') {
    await Promise.all([loadWords(), loadCoverage()])
  }
  if (key === 'interview') await loadInterview()
}

async function goLexiconForMissing() {
  const batch = batches.value.find((b) => b.id === activeBatchId.value)
  const targetId =
    overviewListId.value ||
    activeLexiconListId.value ||
    batch?.word_list_id ||
    wordLists.value[0]?.id ||
    null
  if (targetId && wordLists.value.some((wl) => wl.id === targetId)) {
    activeLexiconListId.value = targetId
    newWordListId.value = targetId
  }
  clearWordSelection()
  editingWordId.value = null
  await switchTab('lexicon')
  showMissingPanel.value = true
  await nextTick()
  missingPanelEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

async function loadRecordings() {
  const qs = new URLSearchParams()
  if (activeBatchId.value) qs.set('batchId', String(activeBatchId.value))
  if (qcFilters.value.speakerId) qs.set('speakerId', String(qcFilters.value.speakerId))
  if (qcFilters.value.listId) qs.set('listId', String(qcFilters.value.listId))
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

// ---------- Batches ----------
async function createBatch() {
  try {
    const res = await apiFetch('/api/admin/batches', { method: 'POST', body: newBatch.value })
    newBatch.value = {
      name: '',
      location: '',
      dialect_label: '',
      word_list_id: activeLexiconListId.value,
      milestone_interval: settings.value.milestone_interval || 30
    }
    if (res.batch?.id) selectedPeopleBatchId.value = res.batch.id
    await refreshAll()
  } catch (e) {
    alert(e.message)
  }
}

function startEditBatch(b) {
  editingBatchId.value = b.id
  batchEdit.value = {
    name: b.name,
    location: b.location || '',
    dialect_label: b.dialect_label || '',
    word_list_id: b.word_list_id || wordLists.value[0]?.id || null,
    milestone_interval: b.milestone_interval,
    is_active: !!b.is_active
  }
}

async function saveBatch(id) {
  try {
    await apiFetch(`/api/admin/batches/${id}`, { method: 'PUT', body: batchEdit.value })
    editingBatchId.value = null
    await refreshAll()
  } catch (e) {
    alert(e.message)
  }
}

// ---------- Speakers (per batch) ----------
async function createSpeaker() {
  if (!selectedPeopleBatchId.value) return alert('请先选择批次')
  try {
    await apiFetch('/api/admin/speakers', {
      method: 'POST',
      body: { ...newSpeaker.value, batch_id: selectedPeopleBatchId.value }
    })
    newSpeaker.value = { name: '', gender: '', age_group: '', accent_note: '', word_list_id: null, batch_id: selectedPeopleBatchId.value }
    await refreshAll()
  } catch (e) {
    alert(e.message)
  }
}

function startEditSpeaker(s) {
  editingSpeakerId.value = s.id
  speakerEdit.value = {
    name: s.name,
    gender: s.gender || '',
    age_group: s.age_group || '',
    accent_note: s.accent_note || '',
    word_list_id: s.word_list_id || null,
    is_active: !!s.is_active
  }
}

async function saveSpeaker(id) {
  try {
    await apiFetch(`/api/admin/speakers/${id}`, { method: 'PUT', body: speakerEdit.value })
    editingSpeakerId.value = null
    await refreshAll()
  } catch (e) {
    alert(e.message)
  }
}

// ---------- Word lists ----------
async function createWordList() {
  try {
    const res = await apiFetch('/api/admin/word-lists', { method: 'POST', body: newList.value })
    newList.value = { code: '', name: '', description: '' }
    if (res.wordList?.id) {
      activeLexiconListId.value = res.wordList.id
      newWordListId.value = res.wordList.id
      coverage.value = emptyCoverage()
      clearWordSelection()
    }
    await refreshAll()
  } catch (e) {
    alert(e.message)
  }
}

function startEditList(wl) {
  editingListId.value = wl.id
  listEdit.value = { code: wl.code, name: wl.name, description: wl.description || '' }
}

async function saveWordList(id) {
  try {
    await apiFetch(`/api/admin/word-lists/${id}`, { method: 'PUT', body: listEdit.value })
    editingListId.value = null
    await refreshAll()
  } catch (e) {
    alert(e.message)
  }
}

async function deleteWordList(wl) {
  if (!confirm(`确认删除词表「${wl.name}」及其下 ${wl.word_count} 个词条？`)) return
  try {
    await apiFetch(`/api/admin/word-lists/${wl.id}`, { method: 'DELETE' })
    if (activeLexiconListId.value === wl.id) activeLexiconListId.value = null
    await refreshAll()
  } catch (e) {
    alert(e.message)
  }
}

async function selectLexiconList(id, expandWords = false) {
  activeLexiconListId.value = id
  newWordListId.value = id
  assigningWordId.value = null
  editingWordId.value = null
  if (expandWords) showWordsPanel.value = true
  wordSearch.value = ''
  rangeStart.value = ''
  rangeEnd.value = ''
  clearWordSelection()
  coverage.value = emptyCoverage()
  if (batchTargetListId.value === id) {
    batchTargetListId.value = wordLists.value.find((wl) => wl.id !== id)?.id || null
  }
  await Promise.all([loadWords(), loadCoverage()])
}

function onLexiconSelectChange(event) {
  const id = Number(event.target.value)
  if (id) selectLexiconList(id, true)
}

// ---------- Words ----------
async function loadWords() {
  const listId = activeLexiconListId.value
  if (!listId) {
    words.value = []
    return
  }
  const data = await apiFetch(`/api/admin/words?listId=${listId}`)
  if (listId !== activeLexiconListId.value) return
  words.value = data.words || []
  const validIds = new Set(words.value.map((w) => w.id))
  selectedWordIds.value = selectedWordIds.value.filter((id) => validIds.has(id))
  if (editingWordId.value && !validIds.has(editingWordId.value)) editingWordId.value = null
  if (assigningWordId.value && !validIds.has(assigningWordId.value)) assigningWordId.value = null
}

async function loadCoverage() {
  const listId = activeLexiconListId.value
  if (!listId) {
    coverage.value = emptyCoverage()
    return
  }
  const qs = new URLSearchParams()
  if (activeBatchId.value) qs.set('batchId', String(activeBatchId.value))
  try {
    const data = await apiFetch(`/api/admin/word-lists/${listId}/coverage?${qs.toString()}`)
    if (data.listId === activeLexiconListId.value) coverage.value = data
  } catch {
    coverage.value = emptyCoverage()
  }
}

async function createWord() {
  const listId = Number(newWordListId.value || activeLexiconListId.value)
  if (!listId) return alert('请选择要添加到的词表')
  try {
    await apiFetch('/api/admin/words', {
      method: 'POST',
      body: { ...newWord.value, list_id: listId }
    })
    newWord.value = { code: '', headword: '', category: '通用', hint: '', example_sentence: '' }
    if (listId !== activeLexiconListId.value) {
      activeLexiconListId.value = listId
      clearWordSelection()
      coverage.value = emptyCoverage()
    }
    showWordsPanel.value = true
    await refreshAll()
  } catch (e) {
    alert(e.message)
  }
}

function startEditWord(w) {
  assigningWordId.value = null
  editingWordId.value = w.id
  wordEdit.value = {
    code: w.code || '',
    headword: w.headword || '',
    category: w.category || '',
    hint: w.hint || '',
    example_sentence: w.example_sentence || '',
    is_active: !!w.is_active
  }
}

async function saveWordEdit(w) {
  const code = wordEdit.value.code.trim()
  const headword = wordEdit.value.headword.trim()
  if (!code || !headword) return alert('词条编号和词目必填')
  try {
    await apiFetch(`/api/admin/words/${w.id}`, {
      method: 'PUT',
      body: { ...wordEdit.value, code, headword }
    })
    editingWordId.value = null
    await refreshAll()
  } catch (e) {
    alert('保存失败：' + e.message)
  }
}

async function deleteWord(w) {
  if (!confirm(`确认删除词条「${w.headword}」？`)) return
  try {
    await apiFetch(`/api/admin/words/${w.id}`, { method: 'DELETE' })
    if (assigningWordId.value === w.id) assigningWordId.value = null
    if (editingWordId.value === w.id) editingWordId.value = null
    await refreshAll()
  } catch (e) {
    alert(e.message)
  }
}

// ---------- 勾选 / 区间选中 / 批量编入 ----------
function clearWordSelection() {
  selectedWordIds.value = []
  lastCheckedIndex.value = -1
  rangeHint.value = ''
}

function toggleWordSelection(w, idx, event) {
  rangeHint.value = ''
  const checked = !!event.target.checked
  const current = [...selectedWordIds.value]
  if (event.shiftKey && lastCheckedIndex.value >= 0) {
    const start = Math.min(lastCheckedIndex.value, idx)
    const end = Math.max(lastCheckedIndex.value, idx)
    const rangeIds = filteredWords.value.slice(start, end + 1).map((x) => x.id)
    if (checked) selectedWordIds.value = [...new Set([...current, ...rangeIds])]
    else selectedWordIds.value = current.filter((id) => !rangeIds.includes(id))
  } else if (checked) {
    selectedWordIds.value = [...new Set([...current, w.id])]
  } else {
    selectedWordIds.value = current.filter((id) => id !== w.id)
  }
  lastCheckedIndex.value = idx
}

function toggleAllFiltered(event) {
  const checked = !!event.target.checked
  const visibleIds = filteredWords.value.map((w) => w.id)
  if (checked) selectedWordIds.value = [...new Set([...selectedWordIds.value, ...visibleIds])]
  else selectedWordIds.value = selectedWordIds.value.filter((id) => !visibleIds.includes(id))
  lastCheckedIndex.value = -1
}

function parseCodeKey(input) {
  const text = String(input || '').trim().toUpperCase()
  if (!text) return null
  const m = /^(.*?)(\d+)$/.exec(text)
  if (!m) return { prefix: text, num: null }
  return { prefix: m[1], num: Number(m[2]) }
}

function selectCodeRange() {
  const startKey = parseCodeKey(rangeStart.value)
  const endKey = parseCodeKey(rangeEnd.value)
  if (!startKey || !endKey) return alert('请填写起始和结束编号，例如 SW001 到 SW040')
  const visible = filteredWords.value
  let matched = []
  if (startKey.num != null && endKey.num != null) {
    const low = Math.min(startKey.num, endKey.num)
    const high = Math.max(startKey.num, endKey.num)
    const prefixes = [...new Set([startKey.prefix, endKey.prefix].filter(Boolean))]
    matched = visible.filter((w) => {
      const key = parseCodeKey(w.code)
      if (!key || key.num == null) return false
      if (key.num < low || key.num > high) return false
      if (!prefixes.length) return true
      return prefixes.some((p) => key.prefix === p || key.prefix.startsWith(p) || p.startsWith(key.prefix))
    })
  } else {
    // 没有数字编号时，退化为按首尾词条在当前列表中的位置区间选择
    const startIdx = visible.findIndex((w) => String(w.code).toUpperCase() === startKey.prefix)
    const endIdx = visible.findIndex((w) => String(w.code).toUpperCase() === endKey.prefix)
    if (startIdx >= 0 && endIdx >= 0) {
      matched = visible.slice(Math.min(startIdx, endIdx), Math.max(startIdx, endIdx) + 1)
    }
  }
  if (!matched.length) {
    rangeHint.value = ''
    return alert('当前列表内没有匹配该编号区间的词条')
  }
  selectedWordIds.value = [...new Set([...selectedWordIds.value, ...matched.map((w) => w.id)])]
  rangeHint.value = `已选中区间内 ${matched.length} 条（累计已选 ${selectedWordIds.value.length} 条）`
}

async function runTransfer(ids, targetId, mode, { confirmFirst = true } = {}) {
  const target = wordLists.value.find((wl) => wl.id === Number(targetId))
  if (!target) {
    alert('请先选择目标词表')
    return false
  }
  if (mode === 'move' && Number(targetId) === activeLexiconListId.value) {
    alert('目标词表不能是当前词表')
    return false
  }
  const verb = mode === 'copy' ? '复制' : '移入'
  if (confirmFirst) {
    const extra =
      mode === 'copy'
        ? '复制会在目标词表生成新词条，原词表保持不变。'
        : '移入后这些词条将从当前词表移除，已有录音记录会跟随词条归入新词表。'
    if (!confirm(`确认将 ${ids.length} 条词条${verb}词表「${target.name}」？\n${extra}`)) return false
  }
  try {
    const res = await apiFetch('/api/admin/words/transfer', {
      method: 'POST',
      body: { ids, targetListId: Number(targetId), mode }
    })
    const done = mode === 'copy' ? res.copied : res.moved
    let msg = `已${verb} ${done} 条词条到「${target.name}」`
    if (res.skipped?.length) {
      const preview = res.skipped
        .slice(0, 5)
        .map((s) => `${s.code}：${s.reason}`)
        .join('；')
      msg += `\n跳过 ${res.skipped.length} 条（${preview}${res.skipped.length > 5 ? ' 等' : ''}）`
    }
    alert(msg)
    return true
  } catch (e) {
    alert(verb + '失败：' + e.message)
    return false
  }
}

async function transferSelected(mode) {
  if (!selectedWordIds.value.length) return alert('请先勾选词条')
  if (!batchTargetListId.value) return alert('请先选择目标词表')
  const ok = await runTransfer([...selectedWordIds.value], batchTargetListId.value, mode)
  if (!ok) return
  assigningWordId.value = null
  clearWordSelection()
  await refreshAll()
}

function startAssignWord(w) {
  if (assigningWordId.value === w.id) {
    assigningWordId.value = null
    return
  }
  editingWordId.value = null
  assigningWordId.value = w.id
  assigningTargetId.value = otherWordLists(w.list_id)[0]?.id || null
}

async function assignSingleWord(w, mode) {
  const targetId = Number(assigningTargetId.value)
  if (!targetId) return alert('请先选择要编入的目标词表')
  const ok = await runTransfer([w.id], targetId, mode, { confirmFirst: false })
  if (!ok) return
  assigningWordId.value = null
  selectedWordIds.value = selectedWordIds.value.filter((id) => id !== w.id)
  await refreshAll()
}

async function deleteSelectedWords() {
  const ids = [...selectedWordIds.value]
  if (!ids.length) return
  if (!confirm(`确认删除已选的 ${ids.length} 条词条？\n已有录音或跳过记录的词条会被跳过并保留。`)) return
  try {
    const res = await apiFetch('/api/admin/words/batch-delete', { method: 'POST', body: { ids } })
    let msg = `已删除 ${res.deleted} 条词条`
    if (res.skipped?.length) {
      const preview = res.skipped
        .slice(0, 5)
        .map((s) => `${s.code}（${s.reason}）`)
        .join('；')
      msg += `\n跳过 ${res.skipped.length} 条：${preview}${res.skipped.length > 5 ? ' 等' : ''}`
    }
    alert(msg)
    assigningWordId.value = null
    clearWordSelection()
    await refreshAll()
  } catch (e) {
    alert('删除失败：' + e.message)
  }
}

// ---------- JSON 导入 ----------
async function onImportFileChange(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  try {
    importJson.value = await file.text()
    importFileName.value = file.name
  } catch {
    alert('读取文件失败，请确认是 UTF-8 编码的 JSON 文件')
  }
}

async function importWords() {
  const raw = importJson.value.replace(/^\uFEFF/, '').trim()
  if (!raw) return alert('请粘贴 JSON 或选择 JSON 文件')
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch (e) {
    return alert('JSON 解析失败：' + e.message)
  }
  if (parsed && !Array.isArray(parsed) && Array.isArray(parsed.words)) parsed = parsed.words
  if (!Array.isArray(parsed)) return alert('JSON 顶层应为数组，例如 [{"code":"SW001","headword":"我"}]')
  if (!parsed.length) return alert('JSON 数组为空')

  try {
    let listId = null
    let createdName = ''
    if (importTarget.value === 'new') {
      const name = importNewList.value.name.trim()
      if (!name) return alert('请填写新建词表的名称')
      const res = await apiFetch('/api/admin/word-lists', {
        method: 'POST',
        body: {
          name,
          code: importNewList.value.code.trim(),
          description: `由 JSON 导入创建（${parsed.length} 条）`
        }
      })
      listId = res.wordList.id
      createdName = res.wordList.name
      importNewList.value = { name: '', code: '' }
      importTarget.value = 'current'
    } else if (importTarget.value === 'current') {
      listId = activeLexiconListId.value
    } else {
      listId = Number(importTarget.value)
    }
    if (!listId) return alert('请选择要导入到的词表')

    const res = await apiFetch('/api/admin/words/import', {
      method: 'POST',
      body: { listId, words: parsed }
    })
    importJson.value = ''
    importFileName.value = ''
    activeLexiconListId.value = listId
    newWordListId.value = listId
    assigningWordId.value = null
    clearWordSelection()
    coverage.value = emptyCoverage()
    showWordsPanel.value = true
    await refreshAll()
    const targetName = createdName || listNameById(listId) || '目标词表'
    alert(`已导入 ${res.imported} 条词目到「${targetName}」`)
  } catch (e) {
    alert('导入失败：' + e.message)
  }
}

// ---------- Interview questions ----------
async function loadInterview() {
  const bParam = activeBatchId.value ? `?batchId=${activeBatchId.value}` : ''
  const [qRes, nRes] = await Promise.all([
    apiFetch('/api/admin/questions'),
    apiFetch(`/api/admin/notes${bParam}`)
  ])
  questions.value = qRes.questions || []
  notes.value = nRes.notes || []
}

async function createQuestions() {
  const lines = newQuestionsText.value
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
  if (!lines.length) return
  try {
    await apiFetch('/api/admin/questions', { method: 'POST', body: { questions: lines } })
    newQuestionsText.value = ''
    await loadInterview()
  } catch (e) {
    alert(e.message)
  }
}

function startEditQuestion(q) {
  editingQuestionId.value = q.id
  questionEditText.value = q.content
}

async function saveQuestion(id) {
  if (!questionEditText.value.trim()) return alert('问题内容不能为空')
  await apiFetch(`/api/admin/questions/${id}`, {
    method: 'PUT',
    body: { content: questionEditText.value.trim() }
  })
  editingQuestionId.value = null
  await loadInterview()
}

async function deleteQuestion(id) {
  if (!confirm('确认删除该问题？')) return
  await apiFetch(`/api/admin/questions/${id}`, { method: 'DELETE' })
  await loadInterview()
}

async function deleteNote(id) {
  await apiFetch(`/api/admin/notes/${id}`, { method: 'DELETE' })
  await loadInterview()
}

// ---------- Settings & Export ----------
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
  await refreshAll()
  alert('设置已保存，已同步到所有批次')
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
.small {
  font-size: 13px;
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
.qc-filter-bar {
  grid-template-columns: 170px 190px 200px 1fr auto;
}

.row-form {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  align-items: center;
}
.row-form .input {
  flex: 1;
  min-width: 160px;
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
.data-table tr.row-active {
  background: var(--surface-alt);
}

.card-head-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.card-head-row h3 {
  margin: 0;
}

.coverage-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
  align-items: center;
  font-size: 13px;
  color: var(--muted);
  margin-bottom: 12px;
}
.coverage-stats strong {
  color: var(--ink);
  font-size: 15px;
}

.collapse-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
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
  white-space: nowrap;
}

.lexicon-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 10px;
  align-items: center;
  margin-bottom: 10px;
}
.range-select {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.batch-bar {
  position: sticky;
  top: 8px;
  z-index: 5;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  padding: 9px 12px;
  margin-bottom: 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--line);
  background: var(--surface-alt);
  box-shadow: 0 2px 10px rgba(30, 29, 27, 0.08);
}

.data-table th.col-check,
.data-table td.col-check {
  width: 34px;
  padding-right: 0;
}
.data-table th.col-idx,
.data-table td.col-idx {
  width: 40px;
  padding-left: 4px;
  color: var(--muted);
}
.data-table input[type="checkbox"] {
  width: 16px;
  height: 16px;
  cursor: pointer;
}
.data-table tr.row-selected {
  background: var(--green-soft);
}
.cell-hint {
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.data-table tr.assign-row td {
  background: var(--surface-alt);
  padding: 8px 10px;
}
.assign-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  font-size: 13px;
}
.word-edit-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.word-edit-grid {
  display: grid;
  grid-template-columns: 1.1fr 1fr 0.8fr 1.4fr 1.6fr;
  gap: 8px;
}
.word-edit-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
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
.simple-list li.list-item {
  align-items: flex-start;
}
.simple-list li.batch-row {
  cursor: pointer;
  border-radius: 8px;
  padding: 10px 8px;
}
.simple-list li.batch-row:hover {
  background: var(--surface-alt);
}
.simple-list li.batch-row.row-active {
  background: var(--surface-alt);
}

.edit-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.checkbox-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  cursor: pointer;
}

.edit-actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  flex-shrink: 0;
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
  .filter-bar,
  .qc-filter-bar {
    grid-template-columns: 1fr;
  }
  .edit-grid,
  .word-edit-grid {
    grid-template-columns: 1fr;
  }
}
</style>
