import { createRouter, createWebHistory } from 'vue-router'
import { getLockedRole } from './lib/deviceLock.js'
import RoleSelectView from './views/RoleSelectView.vue'
import CollectView from './views/CollectView.vue'
import InterviewView from './views/InterviewView.vue'
import AdminView from './views/AdminView.vue'

const routes = [
  { path: '/', name: 'home', component: RoleSelectView },
  { path: '/collect', name: 'collect', component: CollectView, meta: { role: 'collect' } },
  { path: '/interview', name: 'interview', component: InterviewView, meta: { role: 'interview' } },
  { path: '/admin', name: 'admin', component: AdminView, meta: { role: 'admin' } },
  { path: '/:pathMatch(.*)*', redirect: '/' }
]

const router = createRouter({
  history: createWebHistory(),
  routes
})

// Device role lock guard: prevents cross-role switching without explicit unlock
router.beforeEach((to) => {
  const lockedRole = getLockedRole()

  if (to.path === '/' && lockedRole) {
    return `/${lockedRole}`
  }

  if (to.meta.role && lockedRole && to.meta.role !== lockedRole) {
    return `/${lockedRole}`
  }

  return true
})

export default router
