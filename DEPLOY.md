# Heavens Age — play from a phone (deploy notes)

## 1. One production command (one port, client + server)

```bash
npm ci
npm start
```

`npm start` builds the client and the content, then starts the Node server. The same server serves the game page, the API, the WebSocket and the database access on **one port** (default `3000`, or `PORT` if set).

Environment variables:

| Variable | What it does | Default |
| --- | --- | --- |
| `PORT` | Public port for the whole game (client + server) | `3000` in production |
| `DATABASE_PATH` | Full path of the SQLite database file. Put it on the persistent disk so it survives a restart. | `data/heavens-age.db` |
| `HEAVENS_AGE_DATA_DIR` | Folder for `gm-accounts.txt` (and the default database when `DATABASE_PATH` is not set). Set it to the disk folder. | folder of the database, or `data/` |
| `BADWORDS_FILE` | Chat filter word list | `config/badwords.txt` |

On startup the log prints the database file and the word list path, for example:

```
[heavens-age] database file: /var/data/heavens-age.db · data folder: /var/data
[heavens-age] chat filter word list: /app/config/badwords.txt
```

**Checked:** with `DATABASE_PATH=/tmp/ha-persist/heavens-age.db PORT=3111`, a player registered, the server was stopped and started again with the same variables, and the same player logged in with the saved hero. The database and `gm-accounts.txt` were in `/tmp/ha-persist`.

### GM password on the host

On the very first start with an empty database, the server makes two GM accounts with random passwords. The passwords are printed **once** in the server log and written with owner-only permissions to `gm-accounts.txt` next to the database (`HEAVENS_AGE_DATA_DIR`):

```
[heavens-age] GM accounts created. These passwords are shown ONCE:
  username: gm_xxxxx  password: <long random>
  Saved with owner-only permissions to: /var/data/gm-accounts.txt
```

Copy the passwords from the host's log or from `/var/data/gm-accounts.txt`, then delete the file. No password is in the code or in git.

## 2. Public HTTPS address — what is blocked

The game needs a host that runs a long-lived **Node process** and keeps a **disk** between restarts.

- **Freebuff Sites** only runs Cloudflare Workers (no Node server, no persistent disk, no background timers). It cannot run this server. Do not use it for Heavens Age.
- A local tunnel on this machine is not a real deployment and stops when the machine stops.
- Hosts that can run Node with a disk (Render, Fly.io) need **Paul's account** (sign-in, and for a persistent disk a paid instance or a card on file). No account, token, card or deploy tool is available in this workspace, so the deploy was **not** done.

### Steps for Render (recommended)

1. Make a free Render account at <https://render.com> (sign in with email or GitHub).
2. The code is in the GitHub repository <https://github.com/zefire1988-ui/Heavens-Age> (branch `main`). In Render, give access to that repository (Render asks for GitHub sign-in the first time). The `render.yaml` in the repo root is a Blueprint for the service.
3. In Render: **New → Blueprint**, pick `zefire1988-ui/Heavens-Age`. Render reads `render.yaml`:
   - one Node web service `heavens-age` on port `10000` (Render sets `PORT`; the server listens on it),
   - build `npm ci --include=dev --no-audit --no-fund && npm run build`,
   - start `npm start` (builds the client, then runs the Node server on one port),
   - persistent disk `heavens-data` at `/var/data`,
   - `DATABASE_PATH=/var/data/heavens-age.db`, `HEAVENS_AGE_DATA_DIR=/var/data`.
4. **Card / plan:** Render attached disks need a paid instance type (Blueprint uses `starter`, about 7 USD/month). The free instance type has no disk: the game works, but accounts and saves are lost on every restart or deploy. Pick one:
   - paid Starter instance + disk (saves survive), or
   - free instance with no disk (only for a quick look).
5. Create the service. Render gives a public HTTPS address such as `https://heavens-age-xxxx.onrender.com`. That is the link for Paul's phone.
6. Open the service log in Render: the first start prints the GM passwords and says where `gm-accounts.txt` is. Save the passwords, then delete the file (Render shell: `rm /var/data/gm-accounts.txt`).
7. Open the HTTPS address on the phone, register a hero, and play. No computer is needed.

### Alternative: Fly.io

1. Make a Fly.io account (card needed for verification) and install `flyctl` on any machine.
2. `fly launch --dockerfile Dockerfile` (the included `Dockerfile` serves client + server on port 3000).
3. `fly volumes create heavens_data --size 1`, then in `fly.toml` mount it at `/var/data` and keep `DATABASE_PATH=/var/data/heavens-age.db`, `HEAVENS_AGE_DATA_DIR=/var/data`.
4. `fly deploy`. The HTTPS address is `https://<app-name>.fly.dev`. GM passwords are in `fly logs` and in `/var/data/gm-accounts.txt`.

### Do not commit secrets

Never put tokens, GM passwords or the database in git. `.gitignore` keeps `/data/`, `*.db`, `gm-accounts.txt`, `.env` files, `node_modules/`, `dist/` and build output out of the repo. Set any secret only in the host's dashboard (Environment / Secrets).

## 3. Notes for the phone

- The game is a single WebGL canvas with touch controls: left stick moves, drag to orbit, buttons for attack, interact (E) and potion.
- Party Finder: **☰ MENU → Party Finder**, pick a dungeon and role, then **Queue alone** or **Queue with group**. Long-press another player in the open world to **Invite to party**.
- Chat filter word list: edit `config/badwords.txt` (one word per line, lowercase) and restart, or point `BADWORDS_FILE` at another file on the disk. No rebuild is needed; the server also reloads the file when it changes.
