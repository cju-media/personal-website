const fs = require("fs");

// Read on every use so `npm start` picks up a fresh optimize_media.py run.
const mediaVariants = () =>
  JSON.parse(fs.readFileSync(`${__dirname}/src/_data/mediaVariants.json`, "utf8"));

module.exports = function (eleventyConfig) {
  // Static passthroughs — CSS and any images/media placed in src/assets ship
  // as-is. Explicit {source: target} form, because these folders sit outside
  // `dir.input` (src/pages) — with a bare path Eleventy can't strip an input
  // prefix that isn't there, and copies them to _site/src/... instead of
  // _site/... (breaking every /css/... and /assets/... reference on every
  // page). Pin the output paths directly instead of relying on that stripping.
  eleventyConfig.addPassthroughCopy({ "src/css": "css" });
  eleventyConfig.addPassthroughCopy({ "src/assets": "assets" });
  // The resume PDF stays at resume/resume.pdf (where Canva exports are
  // dropped) but is served from our own domain. It used to load over
  // raw.githack.com, whose CDN kept serving a stale copy after updates.
  eleventyConfig.addPassthroughCopy({ "resume/resume.pdf": "assets/resume.pdf" });
  // Same arrangement for the Stream Setup PDF and the Photos gallery: the
  // files stay where exports and update-photos.yml write them.
  eleventyConfig.addPassthroughCopy({ "stream-setup/streamSetup.pdf": "assets/streamSetup.pdf" });
  eleventyConfig.addPassthroughCopy({ "personal/photos/photos.json": "assets/photos/photos.json" });
  eleventyConfig.addPassthroughCopy({ "personal/photos/images": "assets/photos/images" });
  // Photos for the Selected Events section (see src/_data/selectedEvents.js).
  eleventyConfig.addPassthroughCopy({ "av-events/images": "assets/av-events/images" });
  // Web-sized copies of photos and videos, made by optimize_media.py.
  eleventyConfig.addPassthroughCopy({ "assets/optimized": "media" });
  // Cloudflare reads _redirects and _headers from the output root.
  eleventyConfig.addPassthroughCopy({ "src/_redirects": "_redirects" });
  eleventyConfig.addPassthroughCopy({ "src/_headers": "_headers" });

  // Turns an original's address (as written in media.json, or its path on
  // this site) into what a page should load: the copies listed in
  // mediaVariants.json, or the original itself when it has none yet.
  eleventyConfig.addFilter("webMedia", (url) => {
    const entry = mediaVariants()[url];
    if (!entry || entry.original) {
      return { type: /\.(mp4|mov|webm)(\?.*)?$/i.test(url) ? "video" : "image", src: url };
    }
    if (entry.type === "video") {
      const { type, src, small, poster, width, height } = entry;
      return { type, src, small, poster, width, height };
    }
    const { type, width, height, variants } = entry;
    return {
      type, width, height,
      src: (variants.find((v) => v.width >= 1280) || variants[variants.length - 1]).src,
      srcset: variants.map((v) => `${v.src} ${v.width}w`).join(", "),
    };
  });

  return {
    dir: {
      // Routable pages live in src/pages, organized to mirror the site's
      // nav (src/pages/<nav-section>/<page>.njk) — a page's URL comes
      // straight from its path here, so the repo layout IS the sitemap.
      // Non-nav pages (contact, subscribe, ...) sit as loose files
      // directly under src/pages, not nested in a nav-section folder.
      input: "src/pages",
      // _includes and _data are shared build machinery, not routes, so
      // they stay outside src/pages — paths below are relative to `input`.
      includes: "../_includes",
      data: "../_data",
      output: "_site",
    },
  };
};
