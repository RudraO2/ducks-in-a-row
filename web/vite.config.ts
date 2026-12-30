import { defineConfig } from 'vite'

const proxy = { '/api': 'http://localhost:8787' }
export default defineConfig({ server: { proxy }, preview: { proxy } })
