/*
 * Syntax highlighting for the code and text files Max patches use, in the
 * colors of Max's own code editor.
 *
 *   MaxpatCode.langOf('thing.js')          -> 'c'
 *   MaxpatCode.highlight(text, 'c')        -> ['<span ...>...</span>', ...] one per line
 *
 * Languages: 'c' (JavaScript, TypeScript, GLSL, gen~ code), 'json', 'xml'
 * (Jitter .jxs shaders; their CDATA code is highlighted as 'c'), and 'text'
 * (coll and other data files).
 */
(function (root) {
  'use strict';

  // Colors sampled from Max 9's code editor; class names are the token kinds.
  const KEYWORDS = new Set(('function let const var new return if else for while do break continue ' +
    'switch case default try catch finally throw typeof instanceof in of delete void this class ' +
    'extends super import export from async await yield static get set true false null undefined ' +
    // GLSL
    'uniform attribute varying in out inout precision highp mediump lowp struct discard ' +
    'float int bool vec2 vec3 vec4 mat2 mat3 mat4 sampler2D sampler2DRect samplerCube ' +
    // gen~
    'History Param Data Buffer Delay').split(/\s+/));
  // Max's JavaScript API, which the editor shows in gold.
  const MAX_API = new Set(('post cpost error outlet outlets inlet inlets messnamed arrayfromargs ' +
    'jsarguments autowatch include setinletassist setoutletassist declareattribute bang msg_int ' +
    'msg_float list anything loadbang notifydeleted mgraphics sketch Task Global Dict Buffer ' +
    'MaxArray Max patcher box refresh gl_FragColor gl_Position gl_TexCoord texture2D texture2DRect ' +
    'main require maxAPI addHandler outlet').split(/\s+/));

  const C_TOKENS = /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\\n])*"?|'(?:\\[\s\S]|[^'\\\n])*'?|`(?:\\[\s\S]|[^`\\])*`?|\b(?:0x[\da-f]+|\d+\.?\d*(?:e[+-]?\d+)?|\.\d+)\b|#\s*\w+|[A-Za-z_$][\w$]*|[()[\]{}]|\s+|[^\sA-Za-z_$()[\]{}'"`\d]+|./gi;

  function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  function langOf(name) {
    const ext = (/\.(\w+)$/.exec(name || '') || [])[1];
    if (!ext) return 'text';
    const e = ext.toLowerCase();
    if (/^(js|mjs|cjs|ts|glsl|vert|frag|vs|fs|genexpr)$/.test(e)) return 'c';
    if (e === 'json') return 'json';
    if (e === 'jxs' || e === 'xml') return 'xml';
    return 'text';
  }

  // Tokens as [kind, text] pairs.
  function tokensC(text) {
    const out = [];
    const re = new RegExp(C_TOKENS.source, 'gi');
    let m;
    while ((m = re.exec(text)) && m[0]) {
      const t = m[0], c = t[0];
      let kind = '';
      if (t.startsWith('//') || t.startsWith('/*')) kind = 'cm';
      else if (c === '"' || c === "'" || c === '`') kind = 'st';
      else if (/^(\d|\.\d|0x)/i.test(t)) kind = 'nu';
      else if (c === '#') kind = 'kw'; // preprocessor
      else if (/^[A-Za-z_$]/.test(t)) {
        if (KEYWORDS.has(t)) kind = 'kw';
        else if (MAX_API.has(t)) kind = 'fn';
        else kind = 'id';
      } else if (/^[()[\]{}]$/.test(t)) kind = 'br';
      out.push([kind, t]);
    }
    return out;
  }

  function tokensJson(text) {
    const out = [];
    const re = /"(?:\\.|[^"\\\n])*"(\s*:)?|-?\b\d+\.?\d*(?:e[+-]?\d+)?\b|\b(?:true|false|null)\b|[()[\]{}]|\s+|[^\s"\d[\]{}()]+|./gi;
    let m;
    while ((m = re.exec(text)) && m[0]) {
      const t = m[0];
      if (t[0] === '"') {
        if (m[1]) { out.push(['id', t.slice(0, t.length - m[1].length)]); out.push(['', m[1]]); }
        else out.push(['st', t]);
      } else if (/^-?\d/.test(t)) out.push(['nu', t]);
      else if (/^(true|false|null)$/.test(t)) out.push(['kw', t]);
      else if (/^[[\]{}()]$/.test(t)) out.push(['br', t]);
      else out.push(['', t]);
    }
    return out;
  }

  function tokensXml(text) {
    const out = [];
    const re = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[([\s\S]*?)(?:\]\]>|$)|<\/?[\w:.-]+|\/?>|[\w:.-]+(?==)|"[^"]*"?|'[^']*'?|[^<>"'=\s]+|\s+|./g;
    let m, inTag = false; // quotes are strings only inside a tag
    while ((m = re.exec(text)) && m[0]) {
      const t = m[0];
      if (!inTag && (t[0] === '"' || t[0] === "'") ) {
        // Text content: give the quote back and take it as plain text.
        re.lastIndex = m.index + 1;
        out.push(['', t[0]]);
        continue;
      }
      if (t.startsWith('<!--')) out.push(['cm', t]);
      else if (t.startsWith('<![CDATA[')) {
        out.push(['br', '<![CDATA[']);
        out.push(...tokensC(m[1] || ''));
        if (t.endsWith(']]>')) out.push(['br', ']]>']);
      } else if (t[0] === '<' || t === '>' || t === '/>') {
        inTag = t[0] === '<';
        out.push(['br', t]);
      }
      else if (inTag && /^[\w:.-]+$/.test(t) && text[re.lastIndex] === '=') out.push(['id', t]);
      else if (t[0] === '"' || t[0] === "'") out.push(['st', t]);
      else out.push(['', t]);
    }
    return out;
  }

  // coll files: "index, values;" lines. Numbers and punctuation stand out.
  function tokensText(text) {
    const out = [];
    const re = /-?\b\d+\.?\d*\b|"(?:\\.|[^"\\\n])*"?|[,;]|\s+|[^\s,;"\d-]+|./g;
    let m;
    while ((m = re.exec(text)) && m[0]) {
      const t = m[0];
      if (/^-?\d/.test(t)) out.push(['nu', t]);
      else if (t[0] === '"') out.push(['st', t]);
      else if (t === ',' || t === ';') out.push(['br', t]);
      else out.push(['', t]);
    }
    return out;
  }

  const LIMIT = 400000; // bigger files are shown plain, to stay quick

  // One HTML string per line; a token spanning lines is split at each break.
  function highlight(text, lang) {
    const src = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
    const toks = src.length > LIMIT ? [['', src]]
      : lang === 'c' ? tokensC(src)
      : lang === 'json' ? tokensJson(src)
      : lang === 'xml' ? tokensXml(src)
      : tokensText(src);
    const lines = [''];
    toks.forEach(([kind, t]) => {
      t.split('\n').forEach((part, i) => {
        if (i) lines.push('');
        if (part) lines[lines.length - 1] += kind ? '<span class="tk-' + kind + '">' + esc(part) + '</span>' : esc(part);
      });
    });
    return lines;
  }

  root.MaxpatCode = { highlight, langOf };
})(typeof self !== 'undefined' ? self : this);
