# iHotel Africa

iHotel is a multi-hotel hospitality operations PWA. The production frontend and Worker are deployed to Cloudflare.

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
