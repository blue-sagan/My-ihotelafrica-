# iHotel Africa

iHotel is a multi-hotel hospitality operations PWA. The production frontend and Worker are deployed to Cloudflare.

## Windows PC app

The recommended Windows experience is iHotel's installable Progressive Web App (PWA), served from the production Cloudflare domain:

1. Open Microsoft Edge and visit [https://ihotel.melyqratech.site/app](https://ihotel.melyqratech.site/app).
2. Select **Settings and more → Apps → Install this site as an app** (or use the install icon in Edge's address bar when shown).
3. Open `edge://apps`, choose **Details** on iHotel, and pin it to Start, the taskbar, or create a desktop shortcut.

The Windows-specific manifest sets the app identity and start screen to `/app`; the public landing page keeps its existing separate manifest.

The app runs in a separate window and loads the current hosted iHotel experience. Hotel operations require an internet connection. The production site already includes a web app manifest, app icons, and a service worker. The service worker caches public static assets only; it does not cache authenticated or Supabase responses.

The legacy `downloads/ihotel-windows-preview.exe` is an x64 WebView2 launcher, but it has no embedded Authenticode signature. It is not the Microsoft Store package and is excluded from the Cloudflare public asset bundle. Do not distribute it as the Windows installer.

## PWA capabilities

The Windows manifest exposes these installable app integrations:

- **App shortcuts** for orders, rooms, stock, and restaurant tables.
- **File handling** for CSV and XLSX stock sheets. Opening a spreadsheet takes the manager to the stock review/validation screen; a person must still approve the import in iHotel.
- **Launch handling** reuses an existing app window where supported, and the optional `web+ihotel:` protocol opens an allowlisted workspace tab.
- **Share Target** and **Note Taking** open a small device-local note page. Notes stay in that browser's local storage and are not synchronized with the hotel database.
- **Windows Widgets Board** quick actions open the dashboard, orders, or stock. The widget contains no hotel or guest records; users must sign in to see workspace data.
- **Edge Side Panel**, **Window Controls Overlay**, and **Tabbed Display** are declared for compatible Edge installations.

The v33 service worker has real install, fetch, offline-fallback, push, background-sync, periodic-sync, and widget event handlers. It caches only an explicit list of public application-shell assets. Background and periodic refresh update those public assets; they never replay orders, reservations, stock writes, payment requests, or other authenticated operations. Push notifications remain opt-in per device and require a configured push sender.

**Offline limits:** the app shell and device-local notes can open offline after they have been cached, but hotel operations still require a working connection. Guest, hotel, payment, authentication, and Supabase data are not cached for offline use. Browser support and background scheduling are controlled by Edge and the operating system; periodic work is best-effort, not a guaranteed timer.

## Microsoft Store release

The PWA is the intended Store route. Enter `https://ihotel.melyqratech.site/app` in [PWA Builder](https://www.pwabuilder.com/) so it reads the Windows-specific manifest and launches directly into the hotel workspace. Microsoft documents the flow of reserving the **iHotel Africa** product name in Partner Center, collecting the Package ID, Publisher ID, and Publisher display name, generating a Windows package, then submitting it for Store certification. The Microsoft Store developer-account enrollment and iHotel app reservation must be verified separately from any other Microsoft partner-program acceptance. See [Microsoft's PWA Store publishing guide](https://learn.microsoft.com/en-us/microsoft-edge/progressive-web-apps/how-to/microsoft-store).


## Cloudflare production deployment

The repository includes a GitHub Actions workflow at `.github/workflows/deploy-cloudflare.yml`. It runs the project test suite and then deploys the existing `ihotelafrica` Worker and its static assets with Wrangler.

### One-time setup

1. In Cloudflare, create a custom API token scoped to the MELYQRA account with **Account → Workers Scripts → Edit** permission. Do not put the token in source code or commit it.
2. In GitHub, open **Settings → Secrets and variables → Actions → New repository secret**.
3. Add these repository secrets:
   - `CLOUDFLARE_API_TOKEN`: the token created in step 1.
   - `CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account ID that owns the `ihotelafrica` Worker (not the zone ID).
4. Open the repository's **Actions** tab, select **Deploy iHotel to Cloudflare Workers**, and choose **Run workflow**.

After setup, every push to `main` runs tests before deployment. The workflow fails early with a clear message if either secret is missing.

### Deployment safety

- `wrangler.jsonc` targets the existing Worker name and keeps its existing `ASSETS` binding, worker-first execution, automatic HTML trailing-slash handling, and 404 page behavior.
- The existing custom-domain attachment is deliberately not declared in Wrangler config, so deployments do not attempt to recreate or remove it.
- `.assetsignore` excludes tests, migrations, development files, and the Worker source from the public static-asset bundle.
- The current SEO middleware source was recovered from the deployed Worker source map and checked against the deployed version before it was committed here.
- Supabase migrations and existing application functionality are not changed by the deployment workflow.

## Local checks

Run `npm test` to execute the Node test suite. Run `node --check seo-worker.js` to validate the Cloudflare Worker source syntax.
