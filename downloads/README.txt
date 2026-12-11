iHotel device distribution
==========================

Production origin:
https://ihotel.melyqratech.site/

Windows PC (recommended)
------------------------
Install iHotel as a Progressive Web App (PWA) through Microsoft Edge:

1. Open Microsoft Edge and visit https://ihotel.melyqratech.site/app.
2. In Edge, select Settings and more (...) > Apps > Install this site as an app.
   Edge may also show an install icon in the address bar when it recognises the PWA.
3. Open edge://apps, select Details on iHotel, then pin it to Start, the taskbar,
   or create a desktop shortcut.

The app page uses /manifest.windows.webmanifest with id and start_url set to /app.
The public landing page retains the original site manifest.

The app opens in its own window and uses the live Cloudflare-hosted iHotel site.
Hotel operations require an internet connection. The website manifest and service
worker are already part of the production app.

Microsoft Store release
-----------------------
A Store listing is a separate publishing step. The Windows Developer Program /
Partner Center account has reserved the **iHotel Africa** product name and provide its
Package ID, Publisher ID, and Publisher display name. Those values are then used
to package https://ihotel.melyqratech.site/app with PWA Builder and submit the
generated Windows package for Store certification.

Do not substitute the Microsoft partnership approval for the Store app reservation:
the developer account, app reservation, identity values, package validation, and
Store certification must each be checked.

Legacy Windows preview
----------------------
downloads/ihotel-windows-preview.exe is an x64 WebView2 launcher that contains the
current iHotel production URL. It has no embedded Authenticode signature. It is
therefore not the Microsoft Store app and is intentionally excluded from the
Cloudflare public asset bundle. Do not distribute it as the Windows installer.
The source file is retained in the repository for audit history only.

Android preview
---------------
downloads/ihotel-preview.apk remains the Android preview package. It opens the
current iHotel website and requires an internet connection. Check the Android
release and signing notes before replacing or upgrading this package.
