import { defineConfig } from 'vite'

const proxy = { '/api': 'http://localhost:8787' }
export default defineConfig({
  server: { proxy }, preview: { proxy },
  plugins: [{
    name:'pond-shell',
    apply:'build',
    generateBundle(_,bundle) {
      const files=Object.keys(bundle).filter(name=>name.startsWith('assets/')&&!name.startsWith('assets/run-'))
      this.emitFile({type:'asset',fileName:'shell.js',source:'self.shell='+JSON.stringify(files.map(name=>'/'+name))})
    }
  }]
})
