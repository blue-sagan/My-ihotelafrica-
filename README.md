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

## PWA installation capabilities

The Windows-specific manifest includes app shortcuts for core hotel operations, file handling for CSV/XLSX stock sheets, launch reuse, an iHotel custom protocol, Share Target, and Note Taking. Opening a stock spreadsheet launches the existing validation/preview flow; a signed-in operator must still confirm an import.

The Share Target opens a small **device-local quick-note** page. Shared text is shown for review and saved only when the user chooses to save. Notes remain in that browser's local storage; they are not synchronized to the hotel's database and must not be used for passwords, payment information or sensitive guest data.

The Windows manifest also declares a Widgets Board quick-actions card, Edge Side Panel, Window Controls Overlay, and Tabbed Display. The widget contains no private hotel data; its actions simply open the normal sign-in-protected iHotel workspace.

The v35 service worker precaches the public workspace shell and the note page, responds to Background Sync and Periodic Background Sync with **public asset refresh only**, and keeps the existing per-device opt-in Web Push behaviour. It does not cache authenticated records or queue/replay orders, reservations, stock changes, or payments. Offline access is limited to the cached shell and device-local notes; operational hotel work still needs a connection.

Browser/Windows support varies. Periodic sync and widgets are optional platform features; the browser and operating system decide whether and when background events run.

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
