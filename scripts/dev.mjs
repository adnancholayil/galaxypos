import { spawn } from 'node:child_process'

const children = []

function start(name, cmd, args) {
  const child = spawn(cmd, args, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })
  children.push(child)
  child.on('exit', (code) => {
    if (code !== 0 && code !== null) {
      console.error(`[${name}] exited with code ${code}`)
      shutdown(code)
    }
  })
}

function shutdown(exitCode = 0) {
  for (const c of children) {
    if (!c.killed) c.kill('SIGTERM')
  }
  process.exit(exitCode)
}

process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))

start('api', 'node', ['server/index.mjs'])
start('vite', 'npx', ['vite'])
