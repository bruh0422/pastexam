# 中山資工考古題系統

國立中山大學資訊工程學系考古題分享與練習平台（[`cse-pastexam.nsysu.club`](https://cse-pastexam.nsysu.club)），採用 **100% Cloudflare Serverless 架構**，將 Vue 3 前端 Static Assets 與 TypeScript 後端 API 打包於單一 Cloudflare Worker 部署，透過 Cloudflare Workers Builds 自動部署 GitHub `main` 分支且零 CORS 問題。

## 技術架構

| 層級 | 技術選型 |
| --- | --- |
| **前端** | Vue 3 + Vite + PrimeVue 4 + Tailwind CSS 4 |
| **後端 API** | Cloudflare Workers + TypeScript + Hono |
| **資料庫** | Cloudflare D1（SQLite） |
| **檔案儲存** | Cloudflare R2（PDF 考古題，HMAC 簽章 URL + HTTP Range 串流） |
| **身分驗證** | Firebase Authentication（Google 帳號登入）+ 本地管理員帳密登入 + HS256 JWT |
| **AI 模擬試題** | 使用者自帶 Gemini API Key（AES-GCM 加密儲存），由 Worker 直接呼叫 Gemini REST API |

## 主要功能

- **Google 帳號登入與管理員帳密登入**：整合 Firebase Google 登入（可選限制 Email 網域）與本地管理員登入。
- **課程與考古題管理**：依年級與分類瀏覽課程、上傳 PDF 考古題至 R2、線上預覽與下載計數。
- **考古題討論區**：每份考古題專屬留言討論區（REST 輪詢更新）。
- **AI 模擬考題生成**：依選取之歷屆 PDF 考古題透過 Gemini API 自動產出模擬試題與參考解答。
- **系統公告與管理後台**：管理員可管理課程、考古題、使用者（停權/復原）、API 速率限制設定與系統公告。

## 專案結構

```text
.
├── wrangler.toml           # Cloudflare Worker 設定（D1、R2、Static Assets、環境變數）
├── package.json            # Monorepo 根目錄指令
├── pnpm-workspace.yaml     # pnpm workspace（frontend + worker）
├── DEPLOY.md               # GitHub → Cloudflare Workers 自動部署與 CLI 部署教學
├── frontend/               # Vue 3 前端應用程式
└── worker/                 # Cloudflare Worker 後端（Hono + D1 + R2）
    ├── migrations/         # D1 SQLite schema 與預設迷因種子資料
    ├── src/                # Worker 原始碼
    └── tests/              # Vitest 單元測試
```

## 快速開始（本地開發）

```bash
# 1. 安裝所有相依套件
pnpm install

# 2. 準備環境變數
cp frontend/.env.example frontend/.env
cp worker/.dev.vars.example .dev.vars

# 3. 初始化本地 D1 資料庫
pnpm run db:migrate:local

# 4. 建置前端並啟動本地 Worker（同時提供前端與 /api）
pnpm run build
pnpm run dev
```

常用指令：
- `pnpm run typecheck`：檢查 Worker TypeScript 型別
- `pnpm run test`：執行前端與 Worker 全部單元測試
- `pnpm run build`：建置前端靜態檔至 `frontend/dist`
- `pnpm run deploy`：建置前端並部署至 Cloudflare Workers

## 部署指南

請參閱 [DEPLOY.md](./DEPLOY.md)，內含完整的 **GitHub → Cloudflare Workers Git 自動部署** 與 **CLI 部署** 步驟說明。
