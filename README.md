# Kavach — Zero-Knowledge Password Manager PWA

**Kavach** is a local-first, zero-knowledge, serverless password manager Progressive Web App (PWA) that runs **100% in your browser**. There is no custom backend, no analytics, and no third-party CDNs.

---

## Key Features

### 🔐 Zero-Knowledge Cryptography
- **Key Derivation:** **Argon2id** (via bundled WebAssembly `hash-wasm`) with `64 MiB` memory, `3` iterations, `parallelism: 1`, `32-byte` derived key, and a cryptographically random `16-byte` salt.
- **Encryption:** Native Web Crypto API **AES-256-GCM** with a fresh random `12-byte` IV on every single save, export, and signaling message.
- **Strict In-Memory Key Handling:** The master password, derived `CryptoKey`, salt, and decrypted credentials exist **only in JS/React memory** and are wiped immediately when the vault locks.
- **IndexedDB Storage:** Encrypted vault data is stored in **IndexedDB** (never `localStorage`). On startup, Kavach requests `navigator.storage.persist()` and warns you if persistent storage isn't granted.
- **Strict CSP:** `index.html` enforces a strict Content Security Policy (`default-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'`, and `connect-src` restricted strictly to `'self'` and the configured Nostr WebSocket relay origins).

### 🛡️ Security UX
- **Auto-Lock:** Locks automatically after configurable inactivity (default **3 minutes**) or after staying hidden in the background (**30 seconds**).
- **Auto-Clearing Clipboard:** Copying any username or password automatically clears the clipboard after **25 seconds**.
- **Built-In Password Generator:** Uses `crypto.getRandomValues()` with unbiased rejection sampling, Fisher-Yates shuffling, length slider (`8–64`), character-set toggles (`A-Z`, `a-z`, `0-9`, `!@#`), ambiguous character exclusion (`0/O/l/1`), and live entropy strength meter.
- **Version History:** Every edit to a credential's username, password, or notes automatically saves the previous values into its `history[]` timeline with timestamps and copy buttons.
- **Soft-Delete Tombstones:** Deleting a credential records a `deletedAt` tombstone instead of hard-deleting, so deletions sync cleanly across devices without resurrecting.

### 🔄 Dual Sync System (No Backend Required)
1. **One-Scan QR + Ephemeral Nostr Relays + WebRTC P2P:**
   - Host device generates a one-time `roomId` (16 bytes hex) and 256-bit `sessionKey` (AES-256-GCM) with a strict **2-minute expiration**.
   - Scan a **single QR code** on your phone (or paste the pairing code fallback).
   - WebRTC Offer, Answer, and ICE candidates are **AES-256-GCM encrypted** with the QR code's `sessionKey` before traversing ephemeral Nostr WebSocket relays (`kind: 25050`, tagged with `#d: roomId`). Relays only forward in memory and cannot inspect SDPs, IPs, or tamper with DTLS fingerprints.
   - As soon as the DTLS-encrypted `RTCDataChannel` opens, the WebSocket relay connection is **immediately closed**.
   - Vaults are transferred as **encrypted blobs only** in **16 KB chunks** with sequence numbers and verified with a **SHA-256 integrity checksum**.
   - Uses `stun:stun.l.google.com:19302` for cross-network sync alongside local LAN host candidates.
   - Both devices merge locally and close the `RTCPeerConnection` + wipe `sessionKey` immediately upon confirmation.
2. **Offline File Export & Import (`.vault.json`):**
   - Export your encrypted `.vault.json` backup via standard download or 1-tap native sharing (`navigator.share` for Quick Share / LocalSend / AirDrop on supported devices).
   - Import via file picker or drag-and-drop.

### 🧬 Deterministic Lossless Merge Engine
Both WebRTC P2P Sync and `.vault.json` File Import use the exact same lossless merge algorithm:
- Unions all entries by immutable UUID (`id`).
- Compares latest activity timestamp (`Math.max(updatedAt, deletedAt ?? 0)`).
- The newer entry becomes active, and if the older entry had different `username`, `password`, or `notes`, it is preserved in `history[]` so **no edit is ever lost** — even from simultaneous offline edits on two devices.
- Deduplicates and sorts `history[]` newest-first.
- Displays a post-merge summary (`added`, `updated`, `history snapshots preserved`, `deleted`).
- If an imported or synced vault uses a **different master password**, Kavach prompts you for that password to decrypt it in memory, merge it, and re-encrypt the combined vault with your current master password.

---

## Encrypted File Format (`.vault.json`)

```json
{
  "formatVersion": 1,
  "kdf": {
    "name": "argon2id",
    "memory": 65536,
    "iterations": 3,
    "parallelism": 1,
    "salt": "<base64>"
  },
  "cipher": {
    "name": "AES-GCM",
    "iv": "<base64>"
  },
  "ciphertext": "<base64>"
}
```

---

## How to Use Kavach

### 1. First-Time Setup
1. Open Kavach in your browser (or install it as a PWA from your browser menu / "Add to Home Screen").
2. Create a strong **master password** (minimum 8 characters) and confirm it.
   - *Important:* Because Kavach is zero-knowledge with no backend, **there is no password reset**. Remember your master password and keep backups.
3. Alternatively, if you already have a `.vault.json` backup, click **Restore from .vault.json backup** on the setup screen.

### 2. Adding & Managing Credentials
- Click **Add** to create a credential. Use the built-in **Password Generator** to create a strong password and click **Use** to fill it in.
- Use the **Search bar** to filter instantly by site, username, URL, or notes.
- Click the **User** or **Copy** icons directly on a vault row for quick-copy (clipboard auto-clears in 25 seconds).
- Tap any credential to open **Credential Detail**:
  - Toggle password visibility or copy individual fields.
  - Expand **Version History** to view and copy previous usernames, passwords, and notes with their change timestamps.
  - Click **Edit** to update fields (previous values are automatically archived in Version History).
  - Click **Delete** to soft-delete the entry (tombstone preserved for sync).

### 3. Syncing Two Devices (QR P2P Sync)
1. On **Device A** (e.g., laptop): unlock your vault → click **Sync** → **QR P2P Sync** → **Show QR to Sync**.
2. On **Device B** (e.g., phone): unlock your vault → click **Sync** → **QR P2P Sync** → **Scan QR to Sync**, and point your camera at the QR code on Device A (or paste the pairing code via **Copy Pairing Code**).
3. Watch the live progress steps:
   - *Connecting to relay → Handshaking (E2EE) → Transferring encrypted vault → Merged*
4. Once both devices confirm, review the **Merge Complete** summary. Both vaults now contain the exact same lossless union of entries and history.

> **Tip:** If the two devices use different master passwords, you will be prompted to enter the other device's master password so Kavach can decrypt it in memory, merge it, and re-encrypt the result with your current master password.

### 4. Exporting & Importing Backups (100% Offline)
1. Open **Sync** → **File Export / Import**.
2. Under **Export Encrypted Backup**, tap **Share (Quick Share / AirDrop)** on supported mobile browsers or **Download .vault.json**.
3. To merge a backup into an existing vault, drag and drop the `.vault.json` file into the **Import & Merge** zone (or click **Choose Backup File**).

### 5. Settings & Security Controls
Open the **Settings** (gear) icon to:
- Adjust the **Auto-lock timer** (`1–60` minutes; default `3`).
- Configure the **Backup reminder** interval (`0` disables reminders; default `14` days).
- Customize **Signaling Relay URLs** (one `wss://` URL per line) or reset to the default public Nostr relays:
  - `wss://relay.damus.io`
  - `wss://nos.lol`
  - `wss://relay.snort.social`
  - `wss://relay.primal.net`
- **Change Master Password** (re-encrypts your entire vault with a fresh random salt and IV).

> **Note on Custom Relays & CSP:** The strict Content Security Policy in `index.html` only allows connections to the default Nostr relay origins listed above. If you add a self-hosted relay URL in Settings, also add its `wss://` origin to the `connect-src` directive in `index.html` and rebuild.

---

## Development & Build

### Prerequisites
- Node.js 18+ and npm

### Commands
```bash
# Install dependencies
npm install

# Start local development server
npm run dev

# Type-check and build production PWA bundle (outputs to dist/)
npm run build

# Preview the production PWA build locally
npm run preview
```

### Installing as an Offline PWA
Because Kavach uses Service Workers, Web Crypto API, and `getUserMedia` (for QR scanning), deploy `dist/` over **HTTPS** (or access via `localhost`). Once loaded, Kavach precaches all app assets, styles, icons, and the Argon2id WebAssembly module for full offline use.

### Deploying to GitHub Pages
A GitHub Actions workflow is included at `.github/workflows/deploy.yml`:

1. Push this repository to GitHub (with default branch `main`).
2. Go to **Settings → Pages** in your GitHub repository.
3. Under **Build and deployment → Source**, select **GitHub Actions**.
4. Push to `main` (or manually trigger the workflow from the **Actions** tab).

The workflow automatically sets `VITE_BASE_PATH` to `/<repo-name>/` for project sites (or `/` for `<username>.github.io` user sites), builds the PWA with matching manifest `start_url`, `scope`, and icon paths, and deploys it over HTTPS.

> **Custom Domain:** If you attach a custom domain on GitHub Pages, update `VITE_BASE_PATH` in `.github/workflows/deploy.yml` to `/`.

---

## Project Structure

```text
kavach/
├── index.html                   # App shell + strict Content Security Policy
├── vite.config.ts               # Vite + Tailwind v4 + vite-plugin-pwa config
├── public/
│   ├── icon.svg
│   ├── icon-192.png
│   └── icon-512.png
└── src/
    ├── main.tsx                 # App mount + Service Worker registration
    ├── App.tsx                  # Auth state, auto-lock, clipboard clear, modals
    ├── types.ts                 # Vault, Credential, Merge, Pairing & Settings types
    ├── lib/
    │   ├── crypto.ts            # Argon2id, AES-256-GCM, SHA-256, CSPRNG generator
    │   ├── db.ts                # IndexedDB wrapper + persistent storage check
    │   ├── merge.ts             # Deterministic lossless merge + version history
    │   ├── nostr.ts             # Ephemeral NIP-01 kind:25050 Nostr signaling client
    │   ├── sync.ts              # QR pairing, E2EE WebRTC P2P, 16KB chunked transfer
    │   └── backup.ts            # .vault.json export (Share/Download) & import
    └── components/
        ├── UnlockScreen.tsx
        ├── VaultView.tsx
        ├── CredentialModal.tsx
        ├── CredentialDetail.tsx
        ├── PasswordGenerator.tsx
        ├── SyncModal.tsx
        ├── QrScanner.tsx
        ├── MergeSummaryModal.tsx
        ├── DecryptPromptModal.tsx
        └── SettingsModal.tsx
```

---

## Disclaimer
Kavach stores all data locally in your browser's IndexedDB with zero-knowledge encryption. If you lose your master password and do not have a backup, your vault **cannot** be recovered. Always export periodic `.vault.json` backups and keep them in a safe location.
