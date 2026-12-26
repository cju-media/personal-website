// Web-sized copies for the Photos gallery, keyed by the `src` each photo has
// in personal/photos/photos.json. Photos added since the last
// optimize_media.py run are simply absent and use their original.
const fs = require("fs");

module.exports = () => {
  const variants = JSON.parse(fs.readFileSync(`${__dirname}/mediaVariants.json`, "utf8"));
  const prefix = "/assets/photos/";
  return Object.fromEntries(
    Object.entries(variants)
      .filter(([url, entry]) => url.startsWith(prefix) && entry.type === "image")
      .map(([url, entry]) => [
        url.slice(prefix.length),
        {
          srcset: entry.variants.map((v) => `${v.src} ${v.width}w`).join(", "),
          full: entry.variants[entry.variants.length - 1].src,
        },
      ])
  );
};
