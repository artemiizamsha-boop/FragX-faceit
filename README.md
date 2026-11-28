# FragX Faceit — Render backend starter

## What is included
- `server.js`: Express API, registration/login, JWT sessions, SQLite profile persistence, public leaderboard endpoint.
- `public/index.html`: Faceit page wired to the API for registration, login and saving the current account's profile state.
- `public/FragX.html`: the supplied FragX game page.
- `package.json`: Node dependencies and start command.

## Important current limits
This is the first server-connected foundation, not a complete competitive platform yet:
- Faceit account registration/login and the current user's saved profile state are server-backed.
- `/api/leaderboard` returns registered accounts and their ELO.
- Friend requests, shared friend lists, cross-player team/tournament synchronization and authoritative match-result validation still need dedicated API/game-server integration. The existing HTML has client-side logic for those features.
- A manually entered FragX player ID is not proof of ownership. A secure link requires a verification handshake from the actual game server.
- Do not treat client-submitted match results as cheat-proof. The game server must verify and sign results.

## Render setup
1. Upload the contents of this folder to a GitHub repository (keep `server.js`, `package.json`, and `public/` at the repository root).
2. In Render choose **New + → Web Service**, connect the repository.
3. Runtime: Node. Build command: `npm install`. Start command: `npm start`.
4. Add environment variable `JWT_SECRET` with a long random secret (32+ characters).
5. Add a **Persistent Disk** mounted at `/var/data`; set `DATA_DIR=/var/data`.
   SQLite data is otherwise lost when the service filesystem is replaced.
6. Deploy. Test `https://YOUR-SERVICE.onrender.com/api/health` and expect `{"ok":true,...}`.
7. Open the service root URL to see Faceit.

## Do not
- Commit `.env`, passwords, or tokens to GitHub.
- Reuse the game relay as the Faceit API unless its source code and protocol are verified.
