// Utilities
import { defineStore } from 'pinia'

export const useAppStore = defineStore('app', {
  state: () => ({
    notice: {
      show: false,
      text: '',
      color: 'info',
      timeout: 3000,
    },
    // 每次 notify 递增：连续发送相同文案时也能作为新的通知重新计时
    noticeKey: 0,
  }),
  actions: {
    notify (text: string, color = 'info') {
      this.notice.show = true
      this.notice.text = text
      this.notice.color = color
      this.noticeKey += 1
    },
    clearNotice () {
      this.notice.show = false
    },
  },
})
