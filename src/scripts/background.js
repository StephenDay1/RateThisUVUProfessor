// Chrome's service worker is a single file, so it loads the background scripts from here.
// Firefox loads the same list from background.scripts in the manifest.
importScripts(
    "/universities/universities.js",
    "/scripts/university_access.js",
    "/scripts/scrape.js"
);
