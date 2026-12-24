<template>
  <div class="role-badge-wrap">
    <button class="lock-chip mono" type="button" @click="openModal" :title="'设备已锁定为：' + roleLabel">
      <span class="dot" :class="role"></span>
      <span>{{ deviceId }}</span>
      <span class="lock-icon">🔒</span>
    </button>

    <div v-if="showModal" class="modal-backdrop" @click.self="closeModal">
      <div class="modal-panel">
        <h3 style="margin: 0 0 6px">设备角色已锁定</h3>
        <p style="margin: 0 0 16px; color: var(--muted); font-size: 14px">
          当前设备（<span class="mono">{{ deviceId }}</span>）已绑定为 <strong>{{ roleLabel }}</strong>。为防止方言语料采集数据串扰，切换角色需输入管理口令解锁。
        </p>

        <label class="field-label">管理口令</label>
        <input
          v-model="passcode"
          type="password"
          class="input"
          placeholder="请输入管理口令"
          @keyup.enter="unlock"
        />
        <p v-if="errorMsg" style="color: var(--danger); font-size: 13px; margin: 8px 0 0">{{ errorMsg }}</p>

        <div style="display: flex; gap: 10px; justify-content: flex-end; margin-top: 18px">
          <button type="button" class="btn btn-secondary btn-sm" @click="closeModal">取消</button>
          <button type="button" class="btn btn-primary btn-sm" :disabled="loading || !passcode" @click="unlock">
            {{ loading ? '校验中...' : '解锁并切换角色' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import { getDeviceId, clearLockedRole, setAdminPasscode } from '../lib/deviceLock.js'

const props = defineProps({
  role: { type: String, required: true }
})

const router = useRouter()
const deviceId = getDeviceId()
const showModal = ref(false)
const passcode = ref('')
const errorMsg = ref('')
const loading = ref(false)

const roleLabel = computed(() => {
  if (props.role === 'collect') return '移动采集端'
  if (props.role === 'interview') return '采访提示端'
  return '管理后台'
})

function openModal() {
  passcode.value = ''
  errorMsg.value = ''
  showModal.value = true
}

function closeModal() {
  showModal.value = false
}

async function unlock() {
  errorMsg.value = ''
  loading.value = true
  try {
    const res = await fetch('/api/admin/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: passcode.value })
    })
    if (!res.ok) {
      errorMsg.value = '管理口令不正确，无法解锁'
      return
    }
    setAdminPasscode(passcode.value)
    clearLockedRole()
    showModal.value = false
    router.push('/')
  } catch {
    errorMsg.value = '当前网络不可用，无法校验口令'
  } finally {
    loading.value = false
  }
}
</script>

<style scoped>
.lock-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: 999px;
  background: var(--surface-alt);
  border: 1px solid var(--line);
  font-size: 12px;
  color: var(--muted);
}
.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--green);
}
.dot.collect {
  background: var(--accent);
}
.dot.interview {
  background: var(--amber);
}
.lock-icon {
  font-size: 11px;
}
</style>
