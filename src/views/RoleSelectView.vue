<template>
  <main class="role-page">
    <div class="role-shell">
      <div class="brand">
        <span class="badge badge-accent">本地局域网方言语料采集</span>
        <h1>方言 Swadesh 200 词方言语料采集系统</h1>
        <p class="subtitle">
          首次访问请绑定本设备角色。绑定后将持久锁定，防止不同手机/平板在采集现场发生串扰。
          当前设备标识：<strong class="mono">{{ deviceId }}</strong>
        </p>
      </div>

      <div class="role-grid">
        <button class="role-card card" type="button" @click="bindRole('collect')">
          <div class="role-icon collect">🎙</div>
          <h2>移动采集端</h2>
          <p>手机/平板专用。极简大按钮，可分别收录词汇与例句、重录、跳过、下一条，并支持提前结束与断点续采。</p>
          <span class="role-cta">绑定为采集端 →</span>
        </button>

        <button class="role-card card" type="button" @click="bindRole('interview')">
          <div class="role-icon interview">📋</div>
          <h2>采访提示端</h2>
          <p>独立提词界面。展示预设话题、问题与追问提示，完全不接麦克风、不参与录音状态机。</p>
          <span class="role-cta">绑定为提示端 →</span>
        </button>

        <button class="role-card card" type="button" @click="bindRole('admin')">
          <div class="role-icon admin">🖥</div>
          <h2>PC 管理后台</h2>
          <p>电脑服务端操作。管理词表、批次与发音人、查看漏词、质检试听、回收站与一键流式导出。</p>
          <span class="role-cta">绑定为管理后台 →</span>
        </button>
      </div>

      <p class="hint-note">
        提示：切换角色时，点击页面右上角设备锁图标并输入管理口令即可解锁。默认初始口令为 <span class="mono">2026</span>。
      </p>
    </div>
  </main>
</template>

<script setup>
import { useRouter } from 'vue-router'
import { getDeviceId, setLockedRole } from '../lib/deviceLock.js'

const router = useRouter()
const deviceId = getDeviceId()

function bindRole(role) {
  setLockedRole(role)
  router.replace(`/${role}`)
}
</script>

<style scoped>
.role-page {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 28px 18px;
}

.role-shell {
  width: 100%;
  max-width: 960px;
}

.brand {
  text-align: center;
  margin-bottom: 30px;
}

.brand h1 {
  margin: 12px 0 10px;
  font-size: clamp(26px, 4vw, 36px);
  letter-spacing: -0.02em;
}

.subtitle {
  margin: 0 auto;
  max-width: 600px;
  color: var(--muted);
  font-size: 15px;
}

.role-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
  gap: 18px;
}

.role-card {
  padding: 26px 22px;
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 10px;
  transition: transform 0.14s ease, border-color 0.14s ease;
}

.role-card:hover {
  transform: translateY(-3px);
  border-color: var(--ink);
}

.role-icon {
  width: 48px;
  height: 48px;
  border-radius: 14px;
  display: grid;
  place-items: center;
  font-size: 24px;
}
.role-icon.collect { background: #f9e4df; }
.role-icon.interview { background: var(--amber-soft); }
.role-icon.admin { background: var(--green-soft); }

.role-card h2 {
  margin: 4px 0 0;
  font-size: 20px;
}

.role-card p {
  margin: 0;
  color: var(--muted);
  font-size: 14px;
  flex: 1;
}

.role-cta {
  margin-top: 8px;
  font-weight: 700;
  font-size: 14px;
  color: var(--accent-dark);
}

.hint-note {
  margin-top: 22px;
  text-align: center;
  font-size: 13px;
  color: var(--muted);
}
</style>
