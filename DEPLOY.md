# 中山資工考古題系統 — Cloudflare Workers 部署指南

本專案為純 Cloudflare Serverless 架構：單一 Cloudflare Worker 同時託管前端靜態網站（`frontend/dist`）與後端 API（`worker/src/index.ts`），前後端同源（`/api/*`、`/r2/*`）無 CORS 問題，可在 Cloudflare 免費方案上運作。

---

## 事前準備

1. [GitHub 帳號](https://github.com/)（將本專案 Push 至你的 GitHub Repository）。
2. [Cloudflare 帳號](https://dash.cloudflare.com/)（需在左側選單啟用 R2，免費額度每月 10GB）。
3. [Firebase 專案](https://console.firebase.google.com/)（用於 Google 帳號登入）。
4. 本機安裝 [Node.js 22+](https://nodejs.org/) 與 [pnpm](https://pnpm.io/)（用於建立 D1/R2 與執行初次資料庫 Migration）。

---

## 步驟 1：建立 Firebase 專案並啟用 Google 登入

1. 前往 [Firebase Console](https://console.firebase.google.com/) 建立新專案。
2. 左側選單前往 **Build → Authentication → Get started**。
3. 在 **Sign-in method** 啟用 **Google** 登入，填寫專案支援電子郵件後儲存。
4. 前往 **專案設定（Project Settings）→ 一般（General）→ 您的應用程式**，新增一個 **網頁應用程式（Web App）**，記下以下 4 個值：
   - `apiKey` → `VITE_FIREBASE_API_KEY`
   - `authDomain` → `VITE_FIREBASE_AUTH_DOMAIN`
   - `projectId` → `VITE_FIREBASE_PROJECT_ID`（同時用於 `wrangler.toml` 的 `FIREBASE_PROJECT_ID`）
   - `appId` → `VITE_FIREBASE_APP_ID`

---

## 步驟 2：建立 Cloudflare D1 資料庫與 R2 儲存貯體

在本機專案根目錄執行：

```bash
pnpm install
pnpm exec wrangler login
```

### 2.1 建立 D1 資料庫並填入 `database_id`
```bash
pnpm exec wrangler d1 create cse-pastexam
```
將輸出的 `database_id` 填入根目錄 [`wrangler.toml`](./wrangler.toml) 的 `[[d1_databases]]` 區塊：
```toml
[[d1_databases]]
binding = "DB"
database_name = "cse-pastexam"
database_id = "<貼上你的 database_id>"
migrations_dir = "worker/migrations"
```

### 2.2 執行遠端 D1 Migration（建表與匯入預設迷因／課程類別）
```bash
pnpm run db:migrate:remote
```

### 2.3 建立 R2 儲存貯體
```bash
pnpm exec wrangler r2 bucket create cse-pastexam
```

### 2.4 設定 `wrangler.toml` 的公開變數
編輯根目錄 [`wrangler.toml`](./wrangler.toml) 的 `[vars]` 區塊：
```toml
[vars]
FIREBASE_PROJECT_ID = "你的-firebase-project-id"
# 若要限制僅允許特定 Email 網域登入，以逗號分隔（留空代表允許任何已驗證 Google 帳號）
ALLOWED_EMAIL_DOMAINS = ""
GEMINI_MODEL = "gemini-2.5-flash"
ACCESS_TOKEN_EXPIRE_MINUTES = "10080"
DEFAULT_ADMIN_NAME = "admin"
DEFAULT_ADMIN_EMAIL = "admin@pastexam.local"
```
完成後將 `wrangler.toml` 的變更 commit 並 push 到 GitHub。

---

## 步驟 3（推薦）：連接 GitHub → Cloudflare Workers Git 自動部署

1. 登入 [Cloudflare Dashboard](https://dash.cloudflare.com/) → 左側選單選擇 **Compute (Workers) → Workers & Pages → Create → Continue with GitHub**。
2. 授權並選擇你的 GitHub Repository，依下表填寫建置設定：

| 設定欄位 | 填入值 |
| --- | --- |
| **Project name** | `cse-pastexam`（須與 `wrangler.toml` 的 `name` 一致） |
| **Root directory** | `/` |
| **Build command** | `pnpm run build` |
| **Deploy command** | `pnpm exec wrangler deploy` |

3. 在 **Build variables and secrets**（建置時環境變數，供 Vite 打包前端）加入：
   - `VITE_API_BASE_URL` = `/api`
   - `VITE_FIREBASE_API_KEY` = `你的-apiKey`
   - `VITE_FIREBASE_AUTH_DOMAIN` = `你的-project.firebaseapp.com`
   - `VITE_FIREBASE_PROJECT_ID` = `你的-project-id`
   - `VITE_FIREBASE_APP_ID` = `你的-appId`
4. 點擊 **Save and Deploy** 完成首次部署。
5. 部署完成後，進入該 Worker 的 **Settings → Variables and Secrets**，新增以下兩個 **Runtime Secrets**（選取 **Secret** 類型加密儲存）：
   - `SECRET_KEY`：JWT 簽章與 Gemini API Key 加密金鑰（建議 32 字元以上隨機字串）
   - `DEFAULT_ADMIN_PASSWORD`：預設本地管理員密碼（首次以帳號密碼登入時自動建立）
6. **設定 Firebase Authorized Domains（重要）**：
   回到 Firebase Console → **Authentication → Settings → Authorized domains**，將你的 Worker 網址（例如 `cse-pastexam.nsysu.club` 與 `cse-pastexam.<你的子網域>.workers.dev`）加入授權網域，Google 彈窗登入即可正常運作！

> 之後每次 `git push` 到 `main` 分支，Cloudflare Workers Builds 都會自動重新建置前端並部署 Worker。

---

## 替代方式：從本機使用 Wrangler CLI 部署

若不透過 Git 自動部署，也可直接在本機部署：

1. 設定線上 Secrets：
   ```bash
   pnpm exec wrangler secret put SECRET_KEY
   pnpm exec wrangler secret put DEFAULT_ADMIN_PASSWORD
   ```
2. 編輯 `frontend/.env` 填入 `VITE_API_BASE_URL=/api` 與 `VITE_FIREBASE_*`。
3. 執行建置與部署：
   ```bash
   pnpm run deploy
   ```

---

## 管理員帳號說明

- **Google 帳號**：第一個以 Google 登入的使用者，或 Email 符合 `DEFAULT_ADMIN_EMAIL` 的使用者，會自動成為管理員。
- **本地帳號**：以 `DEFAULT_ADMIN_NAME`（預設 `admin`）與 `DEFAULT_ADMIN_PASSWORD` 登入時，若尚未建立該管理員會自動初始化。

---

## 本地開發與測試

```bash
cp frontend/.env.example frontend/.env
cp worker/.dev.vars.example .dev.vars
pnpm run db:migrate:local
pnpm run typecheck
pnpm run test
pnpm run build
pnpm run dev
```
