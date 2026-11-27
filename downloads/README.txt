The Android and Windows previews are prebuilt wrappers around this website.

Each one has the address it opens compiled into it. At the time of building that address
was https://ihotel.netlify.app/app.html. Changing where the website is deployed does not
change the files already downloaded — a compiled app is not a bookmark.

Right now the site also lives at https://ihotelafrica.ihotel.workers.dev/ , and these two
files do not know that.

So, pick one:

  A. Keep the old address alive and forward it. On the old host, one line:
         /app.html  https://ihotelafrica.ihotel.workers.dev/app.html  301
     Downloaded copies keep working and land on the new deployment.

  B. Rebuild both wrappers with the new address and re-upload them here.
     The old ones must then be replaced, and both will need reinstalling.

  C. Delete these two files and drop the download buttons from index.html.
     The browser version is the same application and never needs rebuilding.
