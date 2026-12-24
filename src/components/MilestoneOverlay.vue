<template>
  <transition name="fade-calm">
    <div v-if="visible" class="milestone-backdrop" role="dialog" aria-modal="true">
      <div class="milestone-rings" aria-hidden="true">
        <span class="ring r1"></span>
        <span class="ring r2"></span>
        <span class="ring r3"></span>
      </div>

      <div class="milestone-card">
        <div class="emblem" aria-hidden="true">
          <svg viewBox="0 0 48 48" width="44" height="44" fill="none">
            <circle cx="24" cy="24" r="21" stroke="currentColor" stroke-width="2" opacity="0.25" />
            <path
              d="M15 24.5C18.5 21 21 17 24 13C27 17 29.5 21 33 24.5C29.5 29 26.5 32.5 24 35C21.5 32.5 18.5 29 15 24.5Z"
              fill="currentColor"
              opacity="0.18"
            />
            <path
              d="M17 25L22 30L32 19"
              stroke="currentColor"
              stroke-width="3"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </div>

        <p class="eyebrow">{{ eyebrow }}</p>
        <h2 class="title">{{ title }}</h2>
        <p class="message">{{ message }}</p>

        <div class="actions">
          <button type="button" class="btn btn-green" style="min-width: 156px; min-height: 50px" @click="$emit('close')">
            {{ primaryText }}
          </button>
          <button type="button" class="btn btn-ghost btn-sm" @click="$emit('close')">
            一键跳过动画
          </button>
        </div>
      </div>
    </div>
  </transition>
</template>

<script setup>
defineProps({
  visible: { type: Boolean, default: false },
  eyebrow: { type: String, default: '阶段致谢' },
  title: { type: String, default: '辛苦您了' },
  message: {
    type: String,
    default: '感谢您用最地道的乡音，为子孙后代留存宝贵的地方文化记忆。'
  },
  primaryText: { type: String, default: '继续下一组' }
})

defineEmits(['close'])
</script>

<style scoped>
.milestone-backdrop {
  position: fixed;
  inset: 0;
  z-index: 950;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(250, 247, 242, 0.94);
  backdrop-filter: blur(6px);
  overflow: hidden;
}

.milestone-rings {
  position: absolute;
  inset: 0;
  pointer-events: none;
  display: flex;
  align-items: center;
  justify-content: center;
}

.ring {
  position: absolute;
  border-radius: 50%;
  border: 2px solid rgba(45, 106, 79, 0.14);
  animation: expandCalm 3.6s ease-out infinite;
}
.r1 { width: 220px; height: 220px; animation-delay: 0s; }
.r2 { width: 320px; height: 320px; animation-delay: 1.1s; }
.r3 { width: 420px; height: 420px; animation-delay: 2.2s; }

@keyframes expandCalm {
  0% { transform: scale(0.75); opacity: 0.7; }
  100% { transform: scale(1.25); opacity: 0; }
}

.milestone-card {
  position: relative;
  z-index: 2;
  max-width: 420px;
  width: 100%;
  text-align: center;
  background: var(--surface);
  border: 1.5px solid var(--line);
  border-radius: 24px;
  padding: 36px 28px 28px;
  box-shadow: 0 20px 60px rgba(30, 29, 27, 0.12);
  animation: liftIn 0.35s ease-out;
}

@keyframes liftIn {
  from { transform: translateY(14px) scale(0.97); opacity: 0; }
  to { transform: translateY(0) scale(1); opacity: 1; }
}

.emblem {
  color: var(--green);
  margin-bottom: 12px;
}

.eyebrow {
  margin: 0 0 6px;
  font-size: 13px;
  letter-spacing: 0.12em;
  font-weight: 700;
  color: var(--green);
}

.title {
  margin: 0 0 12px;
  font-size: 26px;
  line-height: 1.3;
  color: var(--ink);
}

.message {
  margin: 0 0 24px;
  font-size: 16px;
  color: var(--muted);
  line-height: 1.7;
}

.actions {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.fade-calm-enter-active,
.fade-calm-leave-active {
  transition: opacity 0.28s ease;
}
.fade-calm-enter-from,
.fade-calm-leave-to {
  opacity: 0;
}
</style>
