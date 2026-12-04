import { defineConfig, devices } from '@playwright/test'
export default defineConfig({
  testDir:'tests/e2e',reporter:'list',fullyParallel:true,workers:2,use:{baseURL:'http://127.0.0.1:5173',trace:'retain-on-failure',launchOptions:process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}},
  projects:[{name:'desktop',use:{...devices['Desktop Chrome']}},{name:'mobile',use:{...devices['Pixel 7']}}],
  webServer:{command:'npm run build -w @paperclip/web && npm run preview -w @paperclip/web -- --host 127.0.0.1 --port 5173 --strictPort',url:'http://127.0.0.1:5173',reuseExistingServer:false,timeout:60_000}
})
