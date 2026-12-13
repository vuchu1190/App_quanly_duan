import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'

// Số phiên bản lấy từ package.json, ngày build lấy lúc chạy npm run build → hiện ở góc menu
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))
const d = new Date()
const buildDate = [d.getDate(), d.getMonth() + 1, d.getFullYear()].map((n) => String(n).padStart(2, '0')).join('/')

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_DATE__: JSON.stringify(buildDate),
  },
})
