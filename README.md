# Krikbuzz Live (multi-page React + Node + SQLite)
Needs Node 22.13+. From this folder:

    npm run setup
    copy server\.env.example server\.env
    npm run build
    npm start

Open http://localhost:3000. Tests: `npm test` (includes 50 local clients).
Set LLM_API_KEY and LLM_MODEL in server/.env for AI; fallbacks are used otherwise.
Development: run `npm start`, then `npm run dev` inside client.

Design: each ball is stored, then broadcast; reconnects replay by sequence number; AI is asynchronous and never calculates scores.
Not built: Redis scaling, PostgreSQL, push, PWA, voice.
