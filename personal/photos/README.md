# Personal Photos

This directory contains the code for the "Photos" page on the personal website.

## Architecture: Automated Backend Scraping

Due to security restrictions (CORS) that prevent reliable browser-based access to iCloud, this gallery uses a **GitHub Actions** workflow to automate the process.

1.  **Backend (GitHub Actions):**
    -   A workflow (`.github/workflows/update-photos.yml`) runs every hour.
    -   It executes a Python script (`fetch_icloud_photos.py`) that:
        -   Connects to the iCloud Shared Album.
        -   Downloads new photos to the `images/` directory in this repository.
        -   Updates `photos.json` with the new file list.
    -   It commits and pushes these changes back to the repository.
    -   When something changed, it runs the site deploy
        (`cloudflare_deploy.yml`) so the new photos go live.

2.  **Frontend (Client-Side):**
    -   The live page is `src/pages/affects/photos.njk`, built and deployed
        with the rest of the site. (`photos.html` here is the pre-rebuild
        fragment, kept for reference.)
    -   The build copies `photos.json` and `images/` to `/assets/photos/` (see
        `eleventy.config.js`), and the page loads both from there.

> **Do not delete `images/` or `photos.json`** — the build copies them
> into the live site for the Photos page.

## Advantages

-   **Reliability:** No dependence on flaky public CORS proxies.
-   **Performance:** Images are served from cju.media itself, not proxied.
-   **Automation:** New photos appear automatically within ~1 hour.

## Files

-   `photos.html`: The pre-rebuild gallery fragment (superseded by
    `src/pages/affects/photos.njk`).
-   `fetch_icloud_photos.py`: The Python scraper.
-   `photos.json`: The manifest of photos (generated).
-   `images/`: The downloaded photos (generated).

## Manual Update

To force an update immediately without waiting for the schedule:

1.  Go to the "Actions" tab in your GitHub repository.
2.  Select "Update iCloud Photos".
3.  Click "Run workflow".
