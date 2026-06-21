# Honnaras — Live Meta Ads Dashboard

A self-refreshing Meta Ads dashboard. **Every time you or a teammate opens the link, it pulls fresh data from Meta automatically** — nobody has to trigger a refresh or send anything.

![status](https://img.shields.io/badge/data-live-brightgreen)

## What it shows

- **Performance overview** — spend, impressions, reach, clicks, CTR, CPM, purchases, ROAS
- **Conversion funnel** — link clicks → add to cart → checkout initiated → purchases
- **Active campaigns** only (paused ones are hidden behind a "Show paused" button)
- **Date filters** — Today / Yesterday / Last 7 days / Last 30 days
- **Creative strategy** — what to create next for higher ROAS, based on what's already winning in the account
- Auto-corrects status: a campaign that *looks* active but whose ad sets are paused shows as **"Not delivering"**

## How it works

```
Browser  ──►  /api/insights  ──►  Meta Marketing API (Graph API)
(every visit)   (this server,        (your real ad data)
                 holds the token
                 securely server-side)
```

The Meta token lives **only on the server**, never in the browser — so it's safe to share the public link with the whole team.

---

## Deploy in ~5 minutes

You can host this on any Node host. Easiest free/cheap options: **Render**, **Railway**, or **Vercel**.

### Get your Meta token first (do this once)
1. Open the [Graph API Explorer](https://developers.facebook.com/tools/explorer).
2. Select your app, add the **`ads_read`** permission, and generate a token.
3. Extend it to a **long-lived token** with the [Access Token Tool](https://developers.facebook.com/tools/debug/accesstoken/) (long-lived tokens last ~60 days).
4. Copy the token — you'll paste it as an environment variable below.

> Tip: for a token that never expires, generate a **System User token** from Meta Business Settings → Users → System Users. Recommended for a team dashboard.

### Option A — Render (recommended)
1. Push this folder to a GitHub repo (instructions below).
2. Go to [render.com](https://render.com) → **New** → **Web Service** → connect the repo.
3. Settings:
   - **Build command:** `npm install`
   - **Start command:** `npm start`
4. Add **Environment Variables**:
   - `META_ACCESS_TOKEN` = your long-lived token
   - `AD_ACCOUNT_ID` = `1550627399601408`
5. Click **Create Web Service**. You get a URL like `https://honnaras-ads.onrender.com` — **that's the link you share.**

### Option B — Railway
1. [railway.app](https://railway.app) → **New Project** → **Deploy from GitHub repo**.
2. Add the same two environment variables under **Variables**.
3. Railway gives you a public URL automatically.

### Option C — Run locally to test
```bash
npm install
cp .env.example .env      # then paste your token into .env
npm start
# open http://localhost:3000
```

---

## Push this folder to GitHub

```bash
git init
git add .
git commit -m "Live Meta Ads dashboard"
git branch -M main
git remote add origin https://github.com/<your-username>/<repo-name>.git
git push -u origin main
```

---

## Keeping the token fresh

Long-lived user tokens expire ~every 60 days. When the dashboard shows a token error, regenerate the token and update the `META_ACCESS_TOKEN` env var on your host. **A System User token avoids this entirely** — set one up once and forget it.

## Security notes

- The token is read from an environment variable and used **only server-side**. It is never sent to the browser.
- `.env` is gitignored — never commit your real token.
- The public dashboard link exposes ad *metrics* (spend, ROAS, etc.) to anyone who has it. Share it only with your team. If you need access control, put it behind a host-level password (Render/Railway both support basic auth) — ask and I can add a simple login.
