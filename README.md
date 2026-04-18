# WalkieTalk — Deploy Guide

Due repo separati: `walkietalk-server` (Railway) e `walkietalk-app` (Vercel).

---

## 1. Deploy Server → Railway

```bash
cd walkietalk-server
git init
git add .
git commit -m "init"
```

1. Vai su https://railway.app → New Project → Deploy from GitHub
2. Collega il repo `walkietalk-server`
3. Railway rileva automaticamente Node.js
4. Vai su **Settings → Networking → Generate Domain**
5. Copia l'URL tipo: `https://walkietalk-server-production.up.railway.app`

**Variabili d'ambiente Railway** (opzionale):
- `PORT` → Railway lo setta automaticamente, non serve

Verifica che funzioni:
```
GET https://walkietalk-server-production.up.railway.app/health
```

---

## 2. Deploy Frontend → Vercel

```bash
cd walkietalk-app
git init
git add .
git commit -m "init"
```

1. Vai su https://vercel.com → New Project → Import GitHub repo `walkietalk-app`
2. Framework: **Next.js** (rilevato automaticamente)
3. **Environment Variables** → aggiungi:
   ```
   NEXT_PUBLIC_SERVER_URL = https://walkietalk-server-production.up.railway.app
   ```
4. Deploy → ottieni URL tipo `https://walkietalk-app.vercel.app`

---

## 3. Test locale

```bash
# Terminal 1 - server
cd walkietalk-server
npm install
node server.js

# Terminal 2 - frontend
cd walkietalk-app
npm install
# copia .env.local.example in .env.local (già punta a localhost:3001)
cp .env.local.example .env.local
npm run dev
```

Apri `http://localhost:3000` su **due tab** o due browser diversi → stesso canale → PTT funziona.

---

## Struttura file

```
walkietalk-server/
  server.js          # WebSocket server
  package.json
  railway.toml
  .gitignore

walkietalk-app/
  app/
    layout.js
    page.js          # UI principale
  components/
    Waveform.js      # Visualizzatore audio live
  hooks/
    useWalkieTalk.js # Tutta la logica socket + audio
  package.json
  next.config.js
  .env.local.example
  .gitignore
```

---

## Note tecniche

- **Audio codec**: `audio/webm;codecs=opus` — supportato su Chrome, Edge, Firefox. Su Safari usa fallback `audio/webm`.
- **Latenza**: ~200-400ms con Railway EU (Frankfurt). Per latenza minima passa a WebRTC in futuro.
- **Sicurezza canali**: per ora open. Per aggiungere password sui canali → aggiungi campo `password` nell'evento `join` e verifica server-side.
- **Mobile**: PTT funziona con touch events. Richiede HTTPS per `getUserMedia` (Vercel lo gestisce automaticamente).
