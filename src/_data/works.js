// Every work in the public cju-media/Scores repo, one page each (see
// src/pages/music/work.njk). scores/sync_scores.py writes scores.json and
// copies the files, so this never touches the network.
const markdownIt = require("markdown-it");
const records = require("../../scores/scores.json");

const SECTIONS = {
  originals: { label: "Originals", kind: "an original composition" },
  arrangements: { label: "Arrangements", kind: "an arrangement" },
  "media-scores": { label: "Media Scores", kind: "a media score" },
};

const md = markdownIt({ linkify: true });
md.renderer.rules.link_open = (tokens, i, options, env, self) => {
  tokens[i].attrSet("target", "_blank");
  tokens[i].attrSet("rel", "noopener noreferrer");
  return self.renderToken(tokens, i, options);
};

// A line such as "#String Quartet" is a tag for the filter, not text.
// "## Title" is still a heading.
const TAG_LINE = /^#(?!#)\s*(.+)$/;
const DRIVE_LINK = /\[([^\]]*)\]\(https?:\/\/drive\.google\.com\/[^)]*\)/g;

function readTags(readme) {
  return readme
    .split(/\r?\n/)
    .map((line) => line.match(TAG_LINE))
    .filter(Boolean)
    .map((match) => match[1].trim().toLowerCase());
}

function readNotes(readme, hasAudio) {
  let lines = readme.split(/\r?\n/).filter((line) => !TAG_LINE.test(line));
  if (hasAudio) {
    // The recording plays on the page, so its Google Drive link goes.
    lines = lines
      .filter((line) => !line.match(DRIVE_LINK) || line.replace(DRIVE_LINK, "").trim())
      .map((line) => line.replace(DRIVE_LINK, "$1"));
  }
  return lines.join("\n").trim();
}

// First sentence or so of the README, for search results and link previews.
function readSummary(notes) {
  const paragraph = notes
    .split(/\n\s*\n/)
    .map((text) =>
      text
        .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/[*_`]/g, "")
        .replace(/\s+/g, " ")
        .trim()
    )
    // Skip headings, durations and link-only lines such as "Watch".
    .find((text) => text && !/^(#|ca\b)/i.test(text) && text.includes(" ")
      && !/^(listen|watch)\b/i.test(text));
  if (!paragraph) return "";
  if (paragraph.length <= 150) return paragraph.replace(/([^.!?])$/, "$1.");
  return paragraph.slice(0, 150).replace(/\s+\S*$/, "").replace(/[,;:]$/, "") + "…";
}

const normalize = (text) => text.toLowerCase().replace(/[_\W]+/g, " ").trim();

// "bells - Alto Saxophone.pdf" -> "Alto Saxophone". Leaves out track numbers
// and the name of the work, whichever side of the instrument they are on.
function partLabel(name, folder) {
  const pieces = name.replace(/\.[^.]+$/, "").split(" - ").map((piece) => piece.trim());
  const useful = pieces.filter(
    (piece) => !/^\d*$/.test(piece) && !normalize(piece).includes(normalize(folder))
  );
  return useful.pop() || pieces.pop();
}

// "dark stars MIDI Mockup.wav" -> "MIDI Mockup". "Flow 1" is only Dorico's
// export name, so it is shown just when it tells several recordings apart.
function audioLabel(name, folder, count) {
  let label = partLabel(name, folder);
  if (label.toLowerCase().startsWith(folder.toLowerCase())) {
    label = label.slice(folder.length).trim();
  }
  if (count === 1 && /^flow \d+$/i.test(label)) label = "";
  return label || (count > 1 ? folder : "");
}

module.exports = records.map((record) => {
  const section = SECTIONS[record.section];
  const url = `/music/${record.section}/${record.slug}/`;
  const file = (item) => `/assets/scores/${item.file}`;
  const notes = readNotes(record.readme, record.audio.length > 0);
  const summary = readSummary(notes);

  return {
    title: record.folder,
    section: record.section,
    sectionLabel: section.label,
    sectionUrl: `/music/${record.section}/`,
    url,
    description: `${record.folder}, ${section.kind} by Cameron Johnston-Ushijima.${summary ? ` ${summary}` : ""}`,
    tags: readTags(record.readme),
    notesHtml: notes ? md.render(notes) : "",
    scoreUrl: record.score ? file(record.score) : "",
    parts: record.parts.map((item) => ({
      label: partLabel(item.name, record.folder),
      filename: item.name,
      url: file(item),
    })),
    audio: record.audio.map((item) => ({
      label: audioLabel(item.name, record.folder, record.audio.length),
      type: item.file.endsWith(".m4a") ? "audio/mp4" : "audio/mpeg",
      url: file(item),
    })),
    githubUrl: `https://github.com/cju-media/Scores/tree/main/${encodeURIComponent(
      section.label
    )}/${encodeURIComponent(record.folder)}`,
  };
});
