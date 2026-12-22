/* Draws a Max patcher (the JSON inside a .maxpat / .maxhelp file) as SVG.
 *
 *   MaxpatSvg.render(patcher, options) -> { svg, width, height, count }
 *
 * options:
 *   view     'presentation' | 'patching' (default)
 *   theme    'dark' (Max 8 and later) | 'light' (Max 7); default: themeOf(patcher)
 *   image    fn(filename) -> URL of a picture the patch names, or null
 *   patcher  fn(filename) -> parsed patcher JSON of an abstraction or bpatcher
 *            file, or null. Lets bpatchers draw their contents and makes
 *            abstractions clickable.
 *
 * No dependencies and no DOM access, so it runs in a browser or in Node.
 * Patch files can come from anywhere: every string goes through esc() and
 * every number through num() before it reaches the markup.
 *
 * Boxes that open another patcher carry data-sub="<index in patcher.boxes>";
 * subpatcherOf(box, options) returns the patcher such a box opens.
 * Message boxes that open a web page, and buttons wired to one, carry
 * data-link; linkAt(patcher, index) is its URL.
 */
(function (root) {
  'use strict';

  // Max's own default themes, copied from the "styledefaults" and color
  // tables of C74/interfaces/themes/default.maxtheme in Max 9.0.5 and Max
  // 8.5.3, and max7.maxtheme. Patch files omit any value left at these.
  var MAX_THEMES = {
    "max9": {
      "bgcolor": "#202020",
      "color": "#9ebef3",
      "elementcolor": "#383838",
      "accentcolor": "#757575",
      "selectioncolor": "#ebb554",
      "textcolor": "#d9d9d9",
      "darkcolor": "#000000",
      "textcolor_inverse": "#e6e6e6",
      "lightcolor": "#ebeaee",
      "patchlinecolor": "#727272",
      "clearcolor": "rgba(255,255,255,0.0)",
      "locked_bgcolor": "#3c3c3c",
      "bubble_outlinecolor": "#d9d9d9",
      "bubble_bgcolor": "#3c3c3c",
      "stripecolor": "#2c2c2c",
      "editing_bgcolor": "#3c3c3c",
      "syntax_objectcolor": "#f4c373",
      "syntax_attributecolor": "#93beff",
      "syntax_attrargcolor": "#fcc5b8",
      "syntax_objargcolor": "#e6e6e6",
      "bgfillcolor_type": "gradient",
      "bgfillcolor_color1": "#2c2c2c",
      "bgfillcolor_color2": "#2c2c2c",
      "bgfillcolor_color": "#2c2c2c",
      "bgfillcolor_angle": 270.0,
      "bgfillcolor_proportion": 0.39,
      "live_control_bg": "#434343",
      "live_control_fg": "#d9d9d9",
      "live_control_fg_on": "#141414",
      "live_control_fg_off": "#d9d9d9",
      "live_control_fg_zombie": "#939393",
      "live_control_fill_handle": "#939393",
      "live_control_selection": "#e6a60d",
      "live_control_text_bg": "#3c3c3c",
      "live_contrast_frame": "#191919",
      "live_dial_fg": "#939393",
      "live_dial_needle": "#d9d9d9",
      "live_dial_triangle": "#d9d9d9",
      "live_focus_frame": "#727272",
      "live_lcd_bg": "#141414",
      "live_lcd_control_fg": "#eec586",
      "live_lcd_frame": "#2c2c2c",
      "live_led_bg": "#424242",
      "live_meter_bg": "#141414",
      "live_numbox_triangle": "#9ebef3",
      "live_surface_bg": "#474747",
      "live_surface_frame": "#b5b5b5",
      "live_value_arc": "#98b8ed",
      "live_value_bar": "#98b8ed",
      "live_selection": "#456898",
      "patcher_io_unconnected": "#a9a9a9",
      "patcher_io_connected_outside": "#383838",
      "patcher_io_connected_inside": "#454545",
      "comment_outline": "#535353",
      "mp_look": "max9"
    },
    "max8": {
      "bgcolor": "#333333",
      "color": "#cee5e8",
      "elementcolor": "#595959",
      "accentcolor": "#808080",
      "selectioncolor": "#eded5a",
      "textcolor": "#212121",
      "textcolor_inverse": "#f7f7f7",
      "patchlinecolor": "#b3b3b3",
      "clearcolor": "rgba(255,255,255,0.0)",
      "locked_bgcolor": "#e5e5e5",
      "editing_bgcolor": "#e5e5e5",
      "stripecolor": "#3e3e3e",
      "darkcolor": "#000000",
      "lightcolor": "#ebeaee",
      "bgfillcolor_type": "gradient",
      "bgfillcolor_color1": "#4d4d4d",
      "bgfillcolor_color2": "#333333",
      "bgfillcolor_color": "#333333",
      "live_control_bg": "#a5a5a5",
      "live_control_fg": "#000000",
      "live_control_fg_on": "#000000",
      "live_control_fg_off": "#000000",
      "live_control_fg_zombie": "#696969",
      "live_control_fill_handle": "#a5a5a5",
      "live_control_selection": "#ffb532",
      "live_control_text_bg": "#c3c3c3",
      "live_contrast_frame": "#505050",
      "live_dial_fg": "#282828",
      "live_dial_needle": "#282828",
      "live_dial_triangle": "#282828",
      "live_focus_frame": "#505050",
      "live_lcd_bg": "#282828",
      "live_lcd_control_fg": "#ffb532",
      "live_lcd_frame": "#505050",
      "live_led_bg": "#5a5a5a",
      "live_meter_bg": "#282828",
      "live_numbox_triangle": "#6dd7ff",
      "live_surface_bg": "#878787",
      "live_surface_frame": "#5a5a5a",
      "live_value_arc": "#6dd7ff",
      "live_value_bar": "#6dd7ff",
      "live_selection": "#c7edff",
      "patcher_io_unconnected": "#c0c2c4",
      "patcher_io_connected_outside": "#a6aaa9",
      "patcher_io_connected_inside": "#000000",
      "comment_outline": "rgba(128,128,128,0.5)",
      "mp_look": "max8"
    },
    "max7": {
      "bgcolor": "#4a4f4d",
      "color": "#cde5e8",
      "elementcolor": "#606266",
      "accentcolor": "#7d7f84",
      "selectioncolor": "#d0db59",
      "textcolor": "#000000",
      "textcolor_inverse": "#ebeaee",
      "patchlinecolor": "rgba(166,166,166,0.9)",
      "clearcolor": "rgba(255,255,255,0.0)",
      "locked_bgcolor": "#e0e0db",
      "editing_bgcolor": "#e0e0db",
      "stripecolor": "#545556",
      "darkcolor": "#000000",
      "lightcolor": "#ebeaee",
      "bgfillcolor_type": "gradient",
      "bgfillcolor_color1": "#606266",
      "bgfillcolor_color2": "#4a4f4d",
      "bgfillcolor_color": "#4a4f4d",
      "patcher_io_unconnected": "#c0c2c4",
      "patcher_io_connected_outside": "#a6aaa9",
      "patcher_io_connected_inside": "#000000",
      "comment_outline": "rgba(128,128,128,0.5)",
      // Not a Max key: picks the Max 7 drawing in LOOKS, which Max 8's
      // theme file only imitates.
      "mp_look": "max7"
    }
  };

  // The drawing code works in a few semantic slots; each comes from a Max
  // style key, so a patch's own named styles can override it.
  function slots(s) {
    var bubble = s.bubble_bgcolor || s.lightcolor;
    return {
      style: s,
      canvas: s.editing_bgcolor, canvasLocked: s.locked_bgcolor,
      box: s.bgcolor, edge: boxBorder(s), text: s.textcolor_inverse,
      messageEdge: boxBorder(s), messageText: s.textcolor_inverse,
      comment: s.textcolor, ink: s.textcolor,
      field: s.bgcolor, fieldText: s.textcolor_inverse,
      line: s.elementcolor, dim: s.elementcolor, label: s.accentcolor,
      element: s.elementcolor, active: s.color, selection: s.selectioncolor,
      accent: '#ceb04a', // the site's "opens a subpatcher" ring, not a Max color
      iolet: s.patcher_io_unconnected, ioletOn: s.patcher_io_connected_outside,
      bubble: bubble, bubbleEdge: s.bubble_outlinecolor || 'none',
      bubbleText: s.bubble_bgcolor ? s.textcolor : '#212121',
      cord: s.patchlinecolor, stripe: s.stripecolor,
      look: LOOKS[s.mp_look] || null
    };
  }

  // Max outlines object, message and number boxes with a 1px border. The
  // themes don't list its color, so it sits 70% of the way from the box color
  // to the style's accentcolor, which reads as the thin, lighter
  // edge Max draws.
  // Max 7, 8 and 9 have no outline: their boxes carry bands instead.
  function boxBorder(s) {
    return LOOKS[s.mp_look] ? 'none' : mix(s.bgcolor, s.accentcolor, 0.7) || 'none';
  }

  // How Max 7, 8 and 9 draw boxes, iolets and cords. None of it is in a
  // theme file; the colors were sampled from screenshots of each.
  //   band: height of the strip along a box's top and bottom where the
  //     inlets and outlets sit, in bandColor (null: the theme's accentcolor)
  //   signal, signalDark: the stripes of an audio cord; mc, mcDark: of a
  //     multichannel cord
  //   hole: inside a connected inlet or outlet; hot/cold: ring of a
  //     connected left/other inlet; outlet: ring of a connected outlet
  //     (null: the cord's own color)
  //   name: color of an object's name, its arguments keeping the text color
  //   speaker: ezdac~'s loudspeaker
  var LOOKS = {
    max7: {
      band: 3, bandColor: null, signal: '#d8fa8a', signalDark: '#363f22',
      mc: '#7bcef4', mcDark: '#1a3441',
      hole: '#3b3f3e', hot: '#e6a294', cold: '#e6a294', outlet: null,
      name: null, speaker: '#c8d5d8'
    },
    max8: {
      band: 4, bandColor: null, signal: '#dfefa5', signalDark: '#333333',
      mc: '#7bcef4', mcDark: '#1a3441',
      hole: '#333333', hot: '#e7c4ba', cold: '#e7c4ba', outlet: '#d2d29b',
      name: null, speaker: '#c8d5d8'
    },
    max9: {
      band: 4, bandColor: '#707070', signal: '#daff83', signalDark: '#363f20',
      mc: '#7bcef4', mcDark: '#1a3441', // assumed to match Max 8
      hole: '#404040', hot: '#ffb7a8', cold: '#a3e5f0', outlet: '#d6dd6c',
      name: '#f4c373', speaker: '#343434'
    }
  };

  function parseColor(c) {
    var m;
    if (typeof c !== 'string') return null;
    if ((m = /^#([0-9a-f]{6})$/i.exec(c))) {
      var n = parseInt(m[1], 16);
      return [n >> 16 & 255, n >> 8 & 255, n & 255, 1];
    }
    if ((m = /^rgba?\(([^)]+)\)$/.exec(c))) {
      var p = m[1].split(',').map(Number);
      return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
    }
    return null;
  }

  function mix(a, b, t) {
    var x = parseColor(a), y = parseColor(b);
    if (!x || !y) return null;
    var c = [0, 1, 2].map(function (i) { return Math.round(x[i] + (y[i] - x[i]) * t); });
    return 'rgba(' + c.join(',') + ',' + num(x[3] + (y[3] - x[3]) * t) + ')';
  }

  // Turns a style dictionary saved in a patch (Max's 0-1 color arrays) into
  // the same form as MAX_THEMES, layered over a base theme.
  function mergeStyle(base, saved) {
    var out = {}, k;
    for (k in base) out[k] = base[k];
    for (k in saved) {
      if (!has(saved, k)) continue;
      var v = saved[k];
      if (Array.isArray(v)) { var c = color(v, null); if (c) out[k] = c; }
      else if (typeof v === 'string' || typeof v === 'number') out[k] = v;
    }
    return out;
  }


  // Helvetica/Arial advance widths for ASCII 32-126, in 1/1000 em.
  var WIDTHS = [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
    333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
    556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584
  ];

  var IOLET_INSET = 9.5; // first/last inlet center, measured from the box edge
  var MAX_NESTING = 4;   // bpatchers drawn inside bpatchers

  // State for the render() in progress. Nested bpatcher renders save and
  // restore it.
  var C = slots(MAX_THEMES.max9);
  var opts = {};
  var defs = [];
  var uid = 0;
  var depth = 0;

  function esc(s) {
    return String(s)
      // Control characters are illegal in XML, even escaped.
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function num(v, fallback) {
    v = Number(v);
    return isFinite(v) ? Math.round(v * 100) / 100 : (fallback || 0);
  }

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function color(v, fallback) {
    if (!Array.isArray(v) || v.length < 3) return fallback;
    var c = v.slice(0, 3).map(function (x) {
      return Math.round(clamp(num(x), 0, 1) * 255);
    });
    var a = v.length > 3 ? clamp(num(v[3], 1), 0, 1) : 1;
    return 'rgba(' + c.join(',') + ',' + a + ')';
  }

  function isClear(v) { return Array.isArray(v) && v.length > 3 && num(v[3], 1) < 0.05; }

  function rect(x, y, w, h, fill, extra) {
    return '<rect x="' + num(x) + '" y="' + num(y) + '" width="' + Math.max(0, num(w)) +
      '" height="' + Math.max(0, num(h)) + '" fill="' + fill + '" ' + (extra || '') + '/>';
  }

  function circle(x, y, r, fill, extra) {
    return '<circle cx="' + num(x) + '" cy="' + num(y) + '" r="' + Math.max(0, num(r)) +
      '" fill="' + fill + '" ' + (extra || '') + '/>';
  }

  function path(d, fill, extra) {
    return '<path d="' + d + '" fill="' + fill + '" ' + (extra || '') + '/>';
  }

  function line(x1, y1, x2, y2, stroke, width) {
    return '<line x1="' + num(x1) + '" y1="' + num(y1) + '" x2="' + num(x2) + '" y2="' + num(y2) +
      '" stroke="' + stroke + '" stroke-width="' + num(width || 1) + '"/>';
  }

  function stroke(c, w) { return 'stroke="' + c + '" stroke-width="' + num(w || 1) + '"'; }

  // A box outline sits half a pixel in so the hairline stays inside the box.
  function frame(r, fill, edge, radius) {
    return rect(r[0] + 0.5, r[1] + 0.5, r[2] - 1, r[3] - 1, fill,
      (edge ? stroke(edge) : '') + (radius ? ' rx="' + num(radius) + '"' : ''));
  }

  // ---------- fills ----------

  // Max's "bgfillcolor" (messages, panels, live objects in Max 8+) is either
  // a flat color or a two-stop gradient at an angle.
  function fillOf(b, fallback) {
    var type = b.bgfillcolor_type || (num(b.gradient) ? 'gradient' : '');
    if (type === 'gradient') {
      var c1 = color(b.bgfillcolor_color1 || b.bgcolor, null);
      var c2 = color(b.bgfillcolor_color2 || b.bgcolor2, null);
      if (c1 && c2) return gradient(c1, c2, num(b.bgfillcolor_angle, 270), b.bgfillcolor_proportion);
    }
    if (type === 'color' && b.bgfillcolor_color) return color(b.bgfillcolor_color, fallback);
    if (b.bgcolor) return color(b.bgcolor, fallback);
    return fallback === undefined ? styleFill() : fallback;
  }

  // The current style's bgfillcolor: what messages, umenus and panels use
  // when the patch leaves them at the default.
  function styleFill() {
    var s = C.style;
    if (s.bgfillcolor_type === 'gradient' && s.bgfillcolor_color1 && s.bgfillcolor_color2 &&
        s.bgfillcolor_color1 !== s.bgfillcolor_color2) {
      return gradient(s.bgfillcolor_color1, s.bgfillcolor_color2, num(s.bgfillcolor_angle, 270), s.bgfillcolor_proportion);
    }
    return s.bgfillcolor_color || s.bgcolor;
  }

  function gradient(c1, c2, angle, proportion) {
    var id = 'mpg' + (++uid);
    var a = angle * Math.PI / 180;
    var dx = Math.cos(a) / 2, dy = -Math.sin(a) / 2;
    var mid = clamp(num(proportion, 0.39), 0.05, 0.95);
    defs.push('<linearGradient id="' + id + '" x1="' + num(0.5 - dx) + '" y1="' + num(0.5 - dy) +
      '" x2="' + num(0.5 + dx) + '" y2="' + num(0.5 + dy) + '"><stop offset="0" stop-color="' + c1 +
      '"/><stop offset="' + mid + '" stop-color="' + c2 + '"/><stop offset="1" stop-color="' + c2 + '"/></linearGradient>');
    return 'url(#' + id + ')';
  }

  // ---------- text ----------

  // The enclosing patcher's default font, set per renderInto().
  var defaultFont = { name: 'Arial', size: 12, face: 0 };

  function fontOf(b) {
    var name = typeof b.fontname === 'string' ? b.fontname : defaultFont.name;
    var mono = /mono|menlo|courier|consolas/i.test(name);
    var face = b.fontface == null ? defaultFont.face : num(b.fontface);
    return {
      size: clamp(num(b.fontsize, defaultFont.size) || defaultFont.size, 1, 400),
      mono: mono,
      bold: face === 1 || face === 3 || /bold/i.test(name),
      italic: face === 2 || face === 3,
      family: mono
        ? 'Menlo, Consolas, monospace'
        : "'" + name.replace(/[^\w .-]/g, '') + "', Arial, Helvetica, sans-serif"
    };
  }

  function measure(s, f) {
    var w = 0;
    for (var i = 0; i < s.length; i++) {
      w += f.mono ? 602 : (WIDTHS[s.charCodeAt(i) - 32] || 600);
    }
    return w / 1000 * f.size * (f.bold && !f.mono ? 1.07 : 1);
  }

  function wrap(text, width, f) {
    var out = [];
    text.split('\n').forEach(function (para) {
      var ln = '';
      para.split(' ').forEach(function (word, i) {
        var next = i ? ln + ' ' + word : word;
        if (ln && measure(next, f) > width) {
          out.push(ln);
          ln = word;
        } else {
          ln = next;
        }
      });
      out.push(ln);
    });
    return out;
  }

  // The file records how many lines Max wrapped the text onto, so nudge the
  // wrap width until we agree with it rather than trusting our font metrics.
  function wrapTo(text, width, f, target) {
    var best = wrap(text, width, f);
    for (var step = 1; step <= 12 && best.length !== target; step++) {
      var k = best.length > target ? 1 + step * 0.03 : 1 - step * 0.03;
      var attempt = wrap(text, width * k, f);
      if (Math.abs(attempt.length - target) < Math.abs(best.length - target)) best = attempt;
    }
    return best;
  }

  // o: fill, align (0 left, 1 center, 2 right), pad, lines, top, noWrap
  function textIn(r, value, f, o) {
    var str = String(value == null ? '' : value).replace(/\r\n?/g, '\n').replace(/\t/g, '  ');
    if (!str.trim()) return '';
    var pad = o.pad == null ? 4 : o.pad;
    var room = Math.max(1, r[2] - pad * 2);
    var lines = o.noWrap ? str.split('\n') : wrapTo(str, room, f, o.lines || 1);
    var lh = f.size * 1.16;
    // o.head colors the first word of the first line (Max 9's object names).
    function head(ln, i) {
      var m = i === 0 && o.head && /^(\s*\S+)([\s\S]*)$/.exec(ln);
      return m ? '<tspan fill="' + o.head + '">' + esc(m[1]) + '</tspan>' + esc(m[2]) : esc(ln);
    }
    // o.all keeps every line (a codebox scrolls through them), else only
    // the lines the box can show are drawn.
    var limit = o.all ? Math.min(lines.length, 5000) : Math.ceil(r[3] / lh) + 1;
    var y = o.top ? pad + f.size * 0.9 : (r[3] - lines.length * lh) / 2 + f.size * 0.94;
    y = Math.max(y, f.size * 0.8);
    var align = o.align || 0;
    var x = align === 1 ? r[2] / 2 : align === 2 ? r[2] - pad : pad;
    // A nested <svg> clips to its own box, which saves a clipPath per object.
    return '<svg x="' + num(r[0]) + '" y="' + num(r[1]) + '" width="' + Math.max(0, num(r[2])) +
      '" height="' + Math.max(0, num(r[3])) + '" overflow="hidden">' + (o.scroll ? '<g class="mp-scroll">' : '') +
      '<text xml:space="preserve" font-family="' +
      esc(f.family) + '" font-size="' + f.size + '"' + (f.bold ? ' font-weight="700"' : '') +
      (f.italic ? ' font-style="italic"' : '') + ' fill="' + o.fill + '" text-anchor="' +
      ['start', 'middle', 'end'][align] + '">' +
      lines.slice(0, limit).map(function (ln, i) {
        // Max sizes boxes to fit their text, so squeeze a substitute font in.
        var over = !o.noWrap && measure(ln, f) > room;
        return '<tspan x="' + num(x) + '" y="' + num(y + i * lh) + '"' +
          (over ? ' textLength="' + num(room) + '" lengthAdjust="spacingAndGlyphs"' : '') +
          '>' + head(ln, i) + '</tspan>';
      }).join('') + '</text>' + (o.scroll ? '</g>' : '') + '</svg>';
  }

  function small(size) { return fontOf({ fontsize: size || 10 }); }

  // ---------- helpers for objects ----------

  // Some patches store an absolute path from the author's machine.
  function baseName(name) { return typeof name === 'string' ? name.split(/[\\/]/).pop() : ''; }

  function picture(name, r) {
    var url = opts.image && baseName(name) && opts.image(baseName(name));
    return url ? '<image href="' + esc(url) + '" x="' + r[0] + '" y="' + r[1] + '" width="' + r[2] +
      '" height="' + r[3] + '" preserveAspectRatio="xMinYMin meet"/>' : '';
  }

  function placeholder(b, r, label) {
    return frame(r, fillOf(b, C.box), C.edge, 2) +
      textIn(r, label || b.maxclass, small(clamp(r[3] * 0.6, 7, 11)), { fill: C.label, align: 1, pad: 2 });
  }

  // Name a Live parameter shows: its short name, else its long name.
  function paramName(b) {
    var v = b.saved_attribute_attributes && b.saved_attribute_attributes.valueof;
    var n = v && (v.parameter_shortname || v.parameter_longname);
    return typeof n === 'string' ? n : (typeof b.varname === 'string' ? b.varname : '');
  }

  function paramItems(b) {
    var v = b.saved_attribute_attributes && b.saved_attribute_attributes.valueof;
    return v && Array.isArray(v.parameter_enum) ? v.parameter_enum : null;
  }

  function polar(cx, cy, rad, deg) {
    var a = (deg - 90) * Math.PI / 180;
    return [cx + rad * Math.cos(a), cy + rad * Math.sin(a)];
  }

  // Arc from deg0 to deg1, clockwise, 0deg at twelve o'clock.
  function arc(cx, cy, rad, deg0, deg1) {
    var p0 = polar(cx, cy, rad, deg0), p1 = polar(cx, cy, rad, deg1);
    return 'M' + num(p0[0]) + ' ' + num(p0[1]) + 'A' + num(rad) + ' ' + num(rad) + ' 0 ' +
      (deg1 - deg0 > 180 ? 1 : 0) + ' 1 ' + num(p1[0]) + ' ' + num(p1[1]);
  }

  function menuText(items) {
    if (!Array.isArray(items)) return '';
    var end = items.indexOf(',');
    return items.slice(0, end < 0 ? items.length : end).join(' ');
  }

  // Splits Max's comma-separated item lists: ["a", ",", "b c"] -> ["a", "b c"]
  function itemList(items) {
    if (!Array.isArray(items)) return [];
    var out = [], cur = [];
    items.forEach(function (it) {
      if (it === ',') { out.push(cur.join(' ')); cur = []; } else cur.push(it);
    });
    if (cur.length) out.push(cur.join(' '));
    return out;
  }

  function downArrow(x, y, fill) {
    return path('M' + num(x) + ' ' + num(y - 2) + 'h8l-4 5z', fill);
  }

  // ---------- objects ----------

  function screen(b, r) {
    return rect(r[0], r[1], r[2], r[3], '#000000', stroke(C.dim)) +
      textIn(r, b.maxclass, small(11), { fill: C.dim, align: 1, pad: 2 });
  }

  // scope~ and friends: the theme's box color with a light grid, the trace
  // in the theme's highlight color (Max 7's pale blue).
  function scope(b, r) {
    var out = rect(r[0], r[1], r[2], r[3], color(b.bgcolor, C.box));
    var grid = color(b.gridcolor, 'rgba(255,255,255,0.16)'), n = 6;
    for (var i = 1; i < n; i++) {
      out += line(r[0], r[1] + r[3] * i / n, r[0] + r[2], r[1] + r[3] * i / n, grid);
      out += line(r[0] + r[2] * i / n, r[1], r[0] + r[2] * i / n, r[1] + r[3], grid);
    }
    return out + line(r[0], r[1] + r[3] / 2, r[0] + r[2], r[1] + r[3] / 2, color(b.fgcolor, C.active), 1.2);
  }

  function code(b, r) {
    return frame(r, color(b.bgcolor, C.field), C.line) +
      textIn(r, b.code, fontOf(b), { fill: color(b.textcolor, C.fieldText), top: true, noWrap: true, all: true, scroll: true });
  }

  // The button in a codebox's corner that opens its code in the editor.
  function expandButton(r, index) {
    var s = 16, x = r[0] + r[2] - s - 3, y = r[1] + 3;
    if (r[2] < s * 2 || r[3] < s + 6) return '';
    var i = 4, a = x + i, b = y + i, c = x + s - i, d = y + s - i;
    return '<g class="mp-expand" data-file="' + index + '" tabindex="0" role="button" aria-label="Open the code in the editor">' +
      '<title>Open in the editor</title>' +
      rect(x, y, s, s, 'rgba(20,20,20,0.85)', 'rx="3" ' + stroke(C.accent, 1)) +
      path('M' + num(c - 4) + ' ' + num(b) + 'H' + num(c) + 'V' + num(b + 4) + 'M' + num(c) + ' ' + num(b) +
        'L' + num(a + 6.5) + ' ' + num(d - 6.5) + 'M' + num(a + 4) + ' ' + num(d) + 'H' + num(a) + 'V' + num(d - 4) +
        'M' + num(a) + ' ' + num(d) + 'L' + num(c - 6.5) + ' ' + num(b + 6.5), 'none',
        stroke(C.accent, 1.3) + ' stroke-linecap="round" stroke-linejoin="round"') +
      '</g>';
  }

  function numberBox(b, r) {
    var x = r[0] + 4, m = r[1] + r[3] / 2;
    var zero = b.maxclass === 'flonum' ? '0.' : '0';
    if (b.maxclass === 'number~') zero = '0.';
    return frame(r, color(b.bgcolor, C.box), C.edge, 2) +
      path('M' + num(x) + ' ' + num(m - 5) + 'l6 5l-6 5z', color(b.tricolor, C.label)) +
      textIn([r[0] + 12, r[1], r[2] - 12, r[3]], zero, fontOf(b), { fill: color(b.textcolor, C.text) });
  }

  function slider(b, r) {
    // orientation: 0 automatic, 1 horizontal, 2 vertical
    var o = num(b.orientation);
    var horizontal = o === 1 || (o !== 2 && r[2] > r[3]);
    var knob = color(b.knobcolor, C.label);
    return frame(r, color(b.bgcolor, C.box), C.edge, 2) +
      (horizontal
        ? rect(r[0] + 2, r[1] + 2, 5, r[3] - 4, knob, 'rx="1"')
        : rect(r[0] + 2, r[1] + r[3] - 7, r[2] - 4, 5, knob, 'rx="1"'));
  }

  function meter(b, r, bg) {
    var vertical = r[3] >= r[2];
    var out = rect(r[0], r[1], r[2], r[3], color(b.bgcolor, bg || C.box), stroke(C.dim));
    var n = Math.max(4, Math.floor((vertical ? r[3] : r[2]) / 4));
    for (var i = 1; i < n; i++) {
      var t = i / n;
      out += vertical
        ? line(r[0] + 1, r[1] + r[3] * t, r[0] + r[2] - 1, r[1] + r[3] * t, 'rgba(255,255,255,0.06)')
        : line(r[0] + r[2] * t, r[1] + 1, r[0] + r[2] * t, r[1] + r[3] - 1, 'rgba(255,255,255,0.06)');
    }
    return out;
  }

  function gain(b, r) {
    var vertical = r[3] >= r[2];
    var out = meter(b, r);
    // gain~ rests at 0 dB, about three quarters of the way up.
    if (vertical) out += rect(r[0] + 1, r[1] + r[3] * 0.26, r[2] - 2, 4, color(b.knobcolor, C.label), 'rx="1"');
    else out += rect(r[0] + r[2] * 0.74, r[1] + 1, 4, r[3] - 2, color(b.knobcolor, C.label), 'rx="1"');
    return out;
  }

  function port(b, r) {
    var inlet = b.maxclass === 'inlet';
    var x = r[0] + r[2] / 2, y = r[1] + r[3] / 2, s = Math.min(r[2], r[3]) * 0.22;
    return frame(r, color(b.bgcolor, C.box), C.edge, 3) +
      path('M' + num(x - s) + ' ' + num(y - s * 0.6) + 'h' + num(s * 2) + 'l' + num(-s) + ' ' +
        num(s * 1.4) + 'z', inlet ? C.accent : C.label);
  }

  function dial(b, r) {
    var s = Math.min(r[2], r[3]), cx = r[0] + r[2] / 2, cy = r[1] + r[3] / 2, rad = s * 0.38;
    var needle = polar(cx, cy, rad, -135);
    return circle(cx, cy, rad + s * 0.08, color(b.bgcolor, C.box), stroke(C.edge)) +
      path(arc(cx, cy, rad, -135, 135), 'none', stroke(color(b.outlinecolor, C.element), s * 0.08)) +
      line(cx, cy, needle[0], needle[1], color(b.needlecolor, C.text), Math.max(1, s * 0.06));
  }

  // Live objects take their colors from the theme's live_* entries. Which
  // attribute maps to which entry was read off objects saved by Max 9.
  function L(key, fallback) { return C.style[key] || fallback || C.box; }

  function liveDial(b, r) {
    var f = small(clamp(num(b.fontsize, 9.5), 7, 14));
    var name = num(b.showname, 1) ? paramName(b) : '';
    var top = name ? f.size + 3 : 0, bottom = num(b.shownumber, 1) ? f.size + 3 : 0;
    var room = r[3] - top - bottom;
    var s = Math.max(6, Math.min(r[2], room)), cx = r[0] + r[2] / 2, cy = r[1] + top + room / 2;
    var rad = s * 0.4, start = polar(cx, cy, rad, -135);
    var text = color(b.activetextcolor || b.textcolor, L('live_control_fg'));
    return (name ? textIn([r[0], r[1], r[2], top], name, f, { fill: text, align: 1, pad: 0 }) : '') +
      path(arc(cx, cy, rad, -135, 135), 'none', stroke(color(b.dialcolor, L('live_dial_fg')), Math.max(1.5, s * 0.09))) +
      line(cx, cy, start[0], start[1], color(b.activeneedlecolor, L('live_dial_needle')), Math.max(1, s * 0.07)) +
      (bottom ? textIn([r[0], r[1] + r[3] - bottom, r[2], bottom], '0', f, { fill: text, align: 1, pad: 0 }) : '');
  }

  function liveText(b, r) {
    var label = b.text || paramName(b) || 'Button';
    return frame(r, color(b.activebgcolor || b.bgcolor, L('live_control_bg')),
      color(b.bordercolor, L('live_contrast_frame')), 0) +
      textIn(r, label, fontOf({ fontsize: b.fontsize || 9.5, fontname: b.fontname || 'Arial' }),
        { fill: color(b.activetextcolor, L('live_control_fg')), align: 1, noWrap: true, pad: 2 });
  }

  function liveToggle(b, r) {
    return frame(r, color(b.activebgcolor || b.bgcolor, L('live_control_bg')),
      color(b.bordercolor, L('live_contrast_frame')), 0);
  }

  function liveNumbox(b, r) {
    var h = Math.min(r[3] * 0.5, 7), y = r[1] + r[3] / 2;
    return frame(r, color(b.activebgcolor, L('live_control_text_bg')), color(b.bordercolor, L('live_contrast_frame')), 0) +
      path('M' + num(r[0] + 3) + ' ' + num(y - h / 2) + 'l' + num(h * 0.8) + ' ' + num(h / 2) + 'l' + num(-h * 0.8) + ' ' +
        num(h / 2) + 'z', color(b.tricolor, L('live_control_fill_handle'))) +
      textIn(r, '0', fontOf({ fontsize: b.fontsize || 9.5, fontname: b.fontname || 'Arial' }),
        { fill: color(b.textcolor, L('live_control_fg')), align: 1, pad: 2 });
  }

  function liveMenu(b, r) {
    var items = paramItems(b) || [];
    return frame(r, color(b.activebgcolor, L('live_control_text_bg')), color(b.bordercolor, L('live_contrast_frame')), 0) +
      textIn([r[0], r[1], r[2] - 12, r[3]], items[0] || '', fontOf({ fontsize: b.fontsize || 9.5, fontname: b.fontname || 'Arial' }),
        { fill: color(b.textcolor, L('live_control_fg')), noWrap: true, pad: 4 }) +
      downArrow(r[0] + r[2] - 11, r[1] + r[3] / 2, color(b.tricolor, L('live_dial_triangle')));
  }

  function liveTab(b, r) {
    var items = paramItems(b) || ['one', 'two', 'three'];
    var n = Math.max(1, items.length), w = r[2] / n, out = '';
    items.forEach(function (it, i) {
      var cell = [r[0] + i * w, r[1], w, r[3]];
      out += frame(cell, i === 0 ? color(b.activebgoncolor, L('live_control_selection')) : color(b.activebgcolor, L('live_control_bg')),
        color(b.bordercolor, L('live_contrast_frame')), 0) +
        textIn(cell, it, fontOf({ fontsize: b.fontsize || 9.5, fontname: b.fontname || 'Arial' }), {
          fill: i === 0 ? color(b.activetextoncolor, L('live_control_fg_on')) : color(b.activetextcolor, L('live_control_fg')),
          align: 1, noWrap: true, pad: 2
        });
    });
    return out;
  }

  function liveMeter(b, r) {
    return meter({ bgcolor: b.slidercolor || b.bgcolor }, r, L('live_meter_bg'));
  }

  // live.gain~: its name above, a pair of meters with the 0 dB mark and a
  // triangle slider beside them, and the value below.
  function liveGain(b, r) {
    var f = small(clamp(num(b.fontsize, 9.5), 7, 14));
    var text = color(b.textcolor, L('live_control_fg', C.comment));
    var top = num(b.showname, 1) ? f.size + 4 : 0, bottom = num(b.shownumber, 1) ? f.size + 4 : 0;
    if (r[3] < r[2]) return liveMeter(b, r); // horizontal: keep it simple
    var h = Math.max(4, r[3] - top - bottom), y = r[1] + top;
    var chans = clamp(Math.round(num(b.numchannels, 2)), 1, 8);
    var bar = Math.max(2, Math.min(5, (r[2] * 0.5) / chans - 1));
    var x = r[0] + r[2] / 2 - (chans * (bar + 1)) / 2 - 3, out = '';
    if (top) out += textIn([r[0], r[1], r[2], top], paramName(b) || 'live.gain~', f, { fill: text, align: 1, pad: 0, noWrap: true });
    for (var i = 0; i < chans; i++) out += rect(x + i * (bar + 1), y, bar, h, color(b.slidercolor || b.bgcolor, L('live_meter_bg', '#000000')));
    var zero = y + h * 6 / 76, right = x + chans * (bar + 1);
    out += line(x - 1, zero, right, zero, L('live_control_selection', '#f5a32c'), 1) +
      path('M' + num(right + 1) + ' ' + num(zero) + 'l6 -4v8z', L('live_control_fill_handle', '#a0a0a0'));
    if (bottom) out += textIn([r[0], r[1] + r[3] - bottom, r[2], bottom], '0.0 dB', f, { fill: text, align: 1, pad: 0, noWrap: true });
    return out;
  }

  function kslider(b, r) {
    var range = clamp(Math.round(num(b.range, 61)), 12, 128);
    var offset = clamp(Math.round(num(b.offset, 36)), 0, 127);
    var black = { 1: 1, 3: 1, 6: 1, 8: 1, 10: 1 };
    var whites = [];
    for (var n = offset; n < offset + range; n++) if (!black[n % 12]) whites.push(n);
    var w = r[2] / Math.max(1, whites.length), out = rect(r[0], r[1], r[2], r[3], color(b.whitekeycolor, '#ffffff'), stroke('#333'));
    whites.forEach(function (n, i) {
      if (i) out += line(r[0] + i * w, r[1], r[0] + i * w, r[1] + r[3], '#555', 0.6);
    });
    var wi = 0;
    for (n = offset; n < offset + range; n++) {
      if (black[n % 12]) out += rect(r[0] + wi * w - w * 0.3, r[1], w * 0.6, r[3] * 0.6, color(b.blackkeycolor, '#1a1a1a'));
      else wi++;
    }
    return out;
  }

  function radiogroup(b, r) {
    var count = clamp(Math.round(num(b.size, 2)), 1, 64), step = num(b.itemoffset, 16) || 16, out = '';
    for (var i = 0; i < count; i++) {
      out += circle(r[0] + 7, r[1] + i * step + 8, 5, 'none', stroke(C.label, 1.2));
      if (i === 0) out += circle(r[0] + 7, r[1] + 8, 2.5, C.label);
    }
    return out;
  }

  function tab(b, r) {
    var items = Array.isArray(b.tabs) ? b.tabs : ['one', 'two', 'three'];
    var n = Math.max(1, items.length), w = r[2] / n, out = '';
    items.forEach(function (it, i) {
      var cell = [r[0] + i * w, r[1], w, r[3]];
      out += frame(cell, i === 0 ? color(b.bgoncolor, C.element) : color(b.bgcolor, C.box), C.edge, 0) +
        textIn(cell, it, fontOf(b), { fill: color(b.textcolor, C.text), align: 1, noWrap: true, pad: 2 });
    });
    return out;
  }

  function matrixctrl(b, r) {
    var cols = clamp(Math.round(num(b.columns, 8)), 1, 128), rows = clamp(Math.round(num(b.rows, 4)), 1, 128);
    var cw = r[2] / cols, ch = r[3] / rows, out = rect(r[0], r[1], r[2], r[3], color(b.bgcolor, C.box), stroke(C.edge));
    for (var y = 0; y < rows; y++) {
      for (var x = 0; x < cols; x++) {
        out += circle(r[0] + (x + 0.5) * cw, r[1] + (y + 0.5) * ch, Math.min(cw, ch) * 0.28, 'none', stroke(C.dim));
      }
    }
    return out;
  }

  function preset(b, r) {
    var out = frame(r, color(b.bgcolor, C.box), C.edge, 2), step = 9;
    for (var y = r[1] + 6; y < r[1] + r[3] - 3; y += step) {
      for (var x = r[0] + 6; x < r[0] + r[2] - 3; x += step) out += circle(x, y, 2.4, C.dim);
    }
    return out;
  }

  function swatch(b, r) {
    var id = 'mps' + (++uid);
    defs.push('<linearGradient id="' + id + '"><stop offset="0" stop-color="#f00"/><stop offset=".17" stop-color="#ff0"/>' +
      '<stop offset=".33" stop-color="#0f0"/><stop offset=".5" stop-color="#0ff"/><stop offset=".67" stop-color="#00f"/>' +
      '<stop offset=".83" stop-color="#f0f"/><stop offset="1" stop-color="#f00"/></linearGradient>');
    var fade = 'mpf' + (++uid);
    defs.push('<linearGradient id="' + fade + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/>' +
      '<stop offset="1" stop-color="#000" stop-opacity=".9"/></linearGradient>');
    return rect(r[0], r[1], r[2], r[3], 'url(#' + id + ')') + rect(r[0], r[1], r[2], r[3], 'url(#' + fade + ')', stroke(C.dim));
  }

  function playbar(b, r) {
    var m = r[1] + r[3] / 2;
    return frame(r, color(b.bgcolor, C.box), C.edge, 2) +
      path('M' + num(r[0] + 6) + ' ' + num(m - 5) + 'l8 5l-8 5z', C.label) +
      line(r[0] + 22, m, r[0] + r[2] - 8, m, C.dim, 2) + circle(r[0] + 22, m, 3, C.label);
  }

  function gswitch(b, r) {
    var two = b.maxclass === 'gswitch2';
    var out = frame(r, color(b.bgcolor, C.box), C.edge, 2);
    var x0 = r[0] + 7, x1 = r[0] + r[2] - 7;
    if (two) out += line(x0, r[1] + 7, x0, r[1] + r[3] - 7, C.label, 1.5) + line(x0, r[1] + 7, x1, r[1] + 7, C.label, 1.5);
    else out += line(x0, r[1] + r[3] - 7, x1, r[1] + 7, C.label, 1.5);
    return out;
  }

  function fn(b, r) {
    var out = rect(r[0], r[1], r[2], r[3], color(b.bgcolor, C.box), stroke(C.edge));
    return out + line(r[0] + 4, r[1] + r[3] - 4, r[0] + r[2] - 4, r[1] + r[3] - 4, color(b.linecolor, C.label), 1.2) +
      circle(r[0] + 4, r[1] + r[3] - 4, 2.5, C.label);
  }

  function ezdac(b, r) {
    var s = Math.min(r[2], r[3]), cx = r[0] + r[2] / 2, cy = r[1] + r[3] / 2;
    if (C.look) {
      // Max 7 to 9 draw ezdac~ as a loudspeaker with sound waves.
      var u = s / 20, x0 = cx - 6 * u, ink = color(b.offcolor, C.look.speaker);
      return frame(r, color(b.bgcolor, C.box), C.edge, 0) +
        path('M' + num(x0) + ' ' + num(cy - 2.5 * u) + 'h' + num(3 * u) + 'l' + num(4 * u) + ' ' + num(-4 * u) +
          'v' + num(13 * u) + 'l' + num(-4 * u) + ' ' + num(-4 * u) + 'h' + num(-3 * u) + 'z', ink) +
        path(arc(cx + 2 * u, cy, 3.5 * u, 50, 130), 'none', stroke(ink, 1.3 * u) + ' stroke-linecap="round"') +
        path(arc(cx + 2 * u, cy, 6.5 * u, 50, 130), 'none', stroke(ink, 1.3 * u) + ' stroke-linecap="round"');
    }
    return frame(r, color(b.bgcolor, C.box), C.edge, 3) +
      path(arc(cx, cy, s * 0.26, 35, 325), 'none', stroke(C.label, s * 0.07) + ' stroke-linecap="round"') +
      line(cx, cy - s * 0.32, cx, cy, C.label, s * 0.07);
  }

  function web(b, r) {
    return rect(r[0], r[1], r[2], r[3], '#ffffff', stroke(C.dim)) +
      textIn([r[0], r[1], r[2], Math.min(r[3], 24)], b.url || 'jweb', small(10), { fill: '#666', noWrap: true });
  }


  var draw = {
    newobj: function (b, r, lines) {
      if (C.look) {
        // Max 7 to 9 object boxes: square, with a band along the top and
        // bottom where the inlets and outlets sit. Max 9 colors the name.
        var band = Math.min(C.look.band, r[3] / 4), bc = C.look.bandColor || C.label;
        return frame(r, color(b.bgcolor, C.box), C.edge, 0) +
          rect(r[0], r[1], r[2], band, bc) + rect(r[0], r[1] + r[3] - band, r[2], band, bc) +
          textIn(r, b.text, fontOf(b), {
            fill: color(b.textcolor, C.text), lines: lines,
            head: b.textcolor ? null : C.look.name
          });
      }
      return frame(r, color(b.bgcolor, C.box), C.edge, 4) +
        textIn(r, b.text, fontOf(b), { fill: color(b.textcolor, C.text), lines: lines });
    },
    message: function (b, r, lines) {
      return frame(r, fillOf(b), C.messageEdge, 6) +
        textIn(r, b.text, fontOf(b), { fill: color(b.textcolor, C.messageText), lines: lines });
    },
    comment: function (b, r, lines) {
      var bubble = num(b.bubble);
      var bg = color(b.bgcolor, bubble ? C.bubble : 'none');
      var out = '';
      if (bubble) {
        out += frame(r, bg, b.bubble_outlinecolor ? color(b.bubble_outlinecolor, C.bubbleEdge) : C.bubbleEdge, 7);
        // The point of the speech bubble: bubbleside 0 top, 1 left, 2 bottom, 3 right.
        var side = num(b.bubbleside, 1), x = r[0], y = r[1];
        if (side === 1) out += path('M' + num(x) + ' ' + num(y + r[3] / 2 - 5) + 'l-7 5l7 5z', bg);
        else if (side === 0) out += path('M' + num(x + 10) + ' ' + num(y) + 'l5 -7l5 7z', bg);
        else if (side === 2) out += path('M' + num(x + 10) + ' ' + num(y + r[3]) + 'l5 7l5 -7z', bg);
        else out += path('M' + num(x + r[2]) + ' ' + num(y + r[3] / 2 - 5) + 'l7 5l-7 5z', bg);
      } else if (b.bgcolor && !isClear(b.bgcolor)) {
        out += rect(r[0], r[1], r[2], r[3], bg);
      }
      return out + textIn(r, b.text, fontOf(b), {
        fill: color(b.textcolor, bubble ? C.bubbleText : C.comment), lines: lines,
        align: num(b.textjustification) % 3, pad: bubble ? 6 : 4
      });
    },
    button: function (b, r) {
      var s = Math.min(r[2], r[3]);
      return frame(r, color(b.bgcolor, C.box), isClear(b.bgcolor) ? '' : C.edge, 2) +
        circle(r[0] + r[2] / 2, r[1] + r[3] / 2, s * 0.32, 'none',
          stroke(color(b.outlinecolor, C.label), Math.max(1, s * 0.08)));
    },
    toggle: function (b, r) {
      var base = frame(r, color(b.bgcolor, C.box), isClear(b.bgcolor) ? '' : C.edge, 2);
      var icon = picture(b.svg, r);
      if (icon) return base + icon;
      var s = Math.min(r[2], r[3]) * 0.25, x = r[0] + r[2] / 2, y = r[1] + r[3] / 2;
      return base +
        path('M' + num(x - s) + ' ' + num(y - s) + 'l' + num(s * 2) + ' ' + num(s * 2) +
          'M' + num(x + s) + ' ' + num(y - s) + 'l' + num(-s * 2) + ' ' + num(s * 2), 'none',
          stroke(color(b.uncheckedcolor, C.dim), Math.max(1, s * 0.4)) + ' stroke-linecap="round"');
    },
    umenu: function (b, r) {
      return frame(r, fillOf(b), C.edge, 3) +
        textIn([r[0], r[1], r[2] - 14, r[3]], menuText(b.items), fontOf(b),
          { fill: color(b.textcolor, C.text), noWrap: true }) +
        downArrow(r[0] + r[2] - 12, r[1] + r[3] / 2, color(b.arrow, C.label));
    },
    chooser: function (b, r) {
      var items = itemList(b.items), f = fontOf(b), lh = f.size * 1.35, out = frame(r, color(b.bgcolor, C.field), C.edge);
      items.slice(0, Math.floor(r[3] / lh)).forEach(function (it, i) {
        out += textIn([r[0], r[1] + i * lh, r[2], lh], it, f, { fill: color(b.textcolor, C.fieldText), noWrap: true });
      });
      return out;
    },
    number: numberBox, flonum: numberBox, 'number~': numberBox,
    slider: slider, rslider: slider, 'live.slider': slider, multislider: slider,
    'gain~': gain, 'live.gain~': liveGain,
    'meter~': meter, 'live.meter~': liveMeter, 'levelmeter~': meter,
    inlet: port, outlet: port,
    dial: dial, 'live.dial': liveDial,
    'live.text': liveText, 'live.button': liveToggle, 'live.toggle': liveToggle,
    'live.numbox': liveNumbox, 'live.menu': liveMenu, 'live.tab': liveTab,
    kslider: kslider, radiogroup: radiogroup, tab: tab, matrixctrl: matrixctrl, preset: preset,
    swatch: swatch, playbar: playbar, gswitch: gswitch, gswitch2: gswitch,
    'function': fn, 'ezdac~': ezdac, 'ezadc~': ezdac, jweb: web,
    'jit.pwindow': screen, 'jit.pworld': screen, 'waveform~': scope,
    'scope~': scope, 'spectroscope~': scope, 'plot~': scope, 'filtergraph~': scope,
    codebox: code, 'coll.codebox': code, 'jit.gl.pix.codebox': code, 'gen.codebox~': code, 'v8.codebox': code,
    'dict.view': code,
    'jit.fpsgui': function (b, r) {
      return frame(r, color(b.bgcolor, C.field), C.edge, 2) +
        textIn(r, 'fps 0.00', fontOf(b), { fill: color(b.textcolor, C.fieldText), noWrap: true });
    },
    lcd: function (b, r) {
      var edge = b.border == null || num(b.border) ? C.line : '';
      return frame(r, b.bgtransparent ? 'none' : color(b.bgcolor, '#ffffff'), edge);
    },
    led: function (b, r) {
      var s = Math.min(r[2], r[3]);
      return frame(r, color(b.bgcolor, C.box), isClear(b.bgcolor) ? '' : C.edge, 2) +
        circle(r[0] + r[2] / 2, r[1] + r[3] / 2, s * 0.32, color(b.offcolor, '#4a1515'), stroke('rgba(0,0,0,.4)'));
    },
    panel: function (b, r) {
      var border = num(b.border);
      return rect(r[0], r[1], r[2], r[3], fillOf(b),
        'rx="' + num(b.rounded, 8) / 2 + '"' + (border ? ' ' + stroke(color(b.bordercolor, C.edge), border) : ''));
    },
    incdec: function (b, r) {
      var x = r[0] + r[2] / 2, y = r[1] + r[3] / 2, s = Math.min(r[2] * 0.28, r[3] * 0.25);
      return frame(r, color(b.bgcolor, C.box), C.edge, 2) +
        path('M' + num(x - s) + ' ' + num(y - 3) + 'h' + num(s * 2) + 'l' + num(-s) + ' ' + num(-s * 1.3) +
          'zM' + num(x - s) + ' ' + num(y + 3) + 'h' + num(s * 2) + 'l' + num(-s) + ' ' + num(s * 1.3) + 'z', C.label);
    },
    textedit: function (b, r, lines) {
      return frame(r, color(b.bgcolor, C.field), C.line) +
        textIn(r, b.text, fontOf(b), { fill: color(b.textcolor, C.fieldText), lines: lines, top: true });
    },
    textbutton: function (b, r) {
      var align = b.textjustification == null ? 1 : num(b.textjustification) % 3;
      return frame(r, color(b.bgcolor, C.box), C.edge, 4) +
        textIn(r, b.text || 'Button', fontOf(b), { fill: color(b.textcolor, C.text), align: align });
    },
    dropfile: function (b, r) {
      return rect(r[0], r[1], r[2], r[3], 'none', stroke(C.line) + ' stroke-dasharray="5 4"');
    },
    attrui: function (b, r) {
      var split = r[2] * 0.55;
      return frame(r, color(b.bgcolor, C.box), C.edge, 2) +
        textIn([r[0], r[1], split, r[3]], b.attr, fontOf(b), { fill: C.text, noWrap: true }) +
        rect(r[0] + split, r[1] + 2, r[2] - split - 2, r[3] - 4, C.field, 'rx="2"');
    },
    fpic: function (b, r) {
      return picture(b.pic, r) || rect(r[0], r[1], r[2], r[3], 'rgba(128,128,128,.08)', stroke(C.line) + ' stroke-dasharray="3 3"') +
        textIn(r, baseName(b.pic) || 'image', small(10), { fill: C.label, align: 1, pad: 2 });
    },
    bpatcher: function (b, r) {
      var child = subpatcherOf(b);
      if (!child || depth >= MAX_NESTING) return placeholder(b, r, b.name || 'bpatcher');
      var offset = Array.isArray(b.offset) ? b.offset : [0, 0];
      // A bpatcher shows its patcher's presentation when that patcher opens in it.
      var view = child.openinpresentation && hasPresentation(child) ? 'presentation' : 'patching';
      var inner = renderInto(child, view, [num(offset[0]), num(offset[1]), r[2], r[3]], true);
      return '<svg x="' + num(r[0]) + '" y="' + num(r[1]) + '" width="' + num(r[2]) + '" height="' + num(r[3]) +
        '" viewBox="' + [num(offset[0]), num(offset[1]), num(r[2]), num(r[3])].join(' ') + '" overflow="hidden">' +
        inner + '</svg>' + (num(b.border) ? frame(r, 'none', C.edge) : '');
    }
  };

  // ---------- patcher ----------

  function copy(o, extra) {
    var out = {}, k;
    for (k in o) out[k] = o[k];
    for (k in extra) out[k] = extra[k];
    return out;
  }

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  function isPatcher(p) { return !!p && typeof p === 'object' && Array.isArray(p.boxes); }

  // Objects that load a patch file named by their first argument or by an
  // attribute, as in [rnbo~ delay.rnbopat], [rnbo~ @patchername delay],
  // [poly~ voice 8] or [p @file delay], and the kind each looks for first.
  var PATCH_HOSTS = {
    'rnbo~': ['.rnbopat', '.maxpat'], 'mc.rnbo~': ['.rnbopat', '.maxpat'],
    'poly~': ['.maxpat', '.rnbopat'], 'mc.poly~': ['.maxpat', '.rnbopat'],
    'pfft~': ['.maxpat'], 'mc.pfft~': ['.maxpat'],
    'p': ['.rnbopat', '.maxpat'], 'patcher': ['.rnbopat', '.maxpat']
  };

  // The file names a box's patcher could have, most likely first. The viewer
  // uses this to know what to fetch, and subpatcherOf to find it again.
  function patchFilesOf(b) {
    var name = '', exts = ['.maxpat', '.rnbopat'];
    if (!b) return [];
    if (b.maxclass === 'bpatcher' && typeof b.name === 'string') {
      name = baseName(b.name);
    } else if (b.maxclass === 'newobj' && typeof b.text === 'string') {
      var words = b.text.match(/"[^"]*"|\S+/g) || [];
      name = words[0] || '';
      if (Object.prototype.hasOwnProperty.call(PATCH_HOSTS, name)) {
        exts = PATCH_HOSTS[name];
        var at = words.findIndex(function (w) { return /^@(patchername|file)$/i.test(w); });
        // With a patcher saved inside, the word after [p] is only its title.
        var titled = /^p(atcher)?$/.test(name) && isPatcher(b.patcher);
        var arg = at > 0 ? words[at + 1] : titled ? '' : words[1];
        name = arg && arg.charAt(0) !== '@' ? baseName(arg.replace(/"/g, '')) : '';
      }
    }
    if (!name) return [];
    if (/\.(maxpat|maxhelp|rnbopat|genexpr)$/i.test(name)) return [name];
    return exts.map(function (e) { return name + e; });
  }

  // The patcher a box opens: an embedded subpatcher ([p], [gen~], [rnbo~],
  // an embedded bpatcher), or an abstraction / bpatcher file in the repo.
  function subpatcherOf(b, options) {
    var o = options || opts;
    if (!b) return null;
    if (isPatcher(b.patcher)) return b.patcher;
    if (typeof o.patcher !== 'function') return null;
    var names = patchFilesOf(b);
    for (var i = 0; i < names.length; i++) {
      var found = o.patcher(names[i]);
      if (isPatcher(found)) return found;
    }
    return null;
  }

  // Text files objects load: scripts, coll and text data, shaders, gen code.
  var TEXT_FILE = /\.(js|mjs|cjs|ts|txt|json|jxs|glsl|vert|frag|vs|fs|genexpr|xml|csv|tsv|py|lua|md)$/i;
  var SCRIPT_OBJECT = { js: 1, v8: 1, jsui: 1, 'node.script': 1, 'v8ui': 1 };
  var CODEBOX = { codebox: 1, 'coll.codebox': 1, 'jit.gl.pix.codebox': 1, 'gen.codebox~': 1, 'v8.codebox': 1 };

  // The text a box opens, if any: { code, title } for a codebox, whose code
  // is saved in the patch, or { name } for a script or data file in the repo
  // (options.file(name) says whether the repo has it).
  function fileOf(b, options) {
    var o = options || opts;
    if (!b) return null;
    if (CODEBOX[b.maxclass] && typeof b.code === 'string' && b.code.trim()) {
      return { code: b.code, title: b.maxclass };
    }
    if (typeof o.file !== 'function') return null;
    var names = [];
    if ((b.maxclass === 'jsui' || b.maxclass === 'v8ui') && typeof b.filename === 'string') names.push(b.filename);
    if (b.maxclass === 'newobj' && typeof b.text === 'string') {
      var t = b.text.trim().split(/\s+/);
      if (SCRIPT_OBJECT[t[0]] && t[1]) names.push(/\.\w+$/.test(t[1]) ? t[1] : t[1] + '.js');
      t.slice(1).forEach(function (tok) { if (TEXT_FILE.test(tok)) names.push(tok); });
      if ((t[0] === 'coll' || t[0] === 'text') && t[1]) names.push(t[1]); // names without an extension
    }
    for (var i = 0; i < names.length; i++) {
      var base = baseName(names[i].replace(/^["']|["'],?$/g, ''));
      if (base && o.file(base)) return { name: base };
    }
    return null;
  }

  // The web page a message box opens in Max, as in
  // [; max launchbrowser https://example.com], or null. An address filled in
  // while the patch runs ($1) isn't known here, and only web addresses count.
  function linkOf(b) {
    if (!b || b.maxclass !== 'message' || typeof b.text !== 'string') return null;
    var m = /;\s*max\s+launchbrowser\s+"?((?:\\.|[^\s,;"\\])+)/i.exec(b.text);
    if (!m) return null;
    var url = m[1].replace(/\\(.)/g, '$1');
    if (/^www\./i.test(url)) url = 'http://' + url;
    return /^https?:\/\/[^\s$]+$/i.test(url) ? url : null;
  }

  // The web page clicking box number index opens: its own, for a message, or
  // for a button, that of a message its bang reaches, directly or by way of
  // other buttons and [t b]. A message only fires from its left inlet.
  var BANGS = { button: 1, textbutton: 1, ubutton: 1 };
  function linkAt(patcher, index) {
    var boxes = patcher.boxes || [], first = boxes[index] && boxes[index].box;
    if (!first || !BANGS[first.maxclass]) return linkOf(first);
    var byId = {};
    boxes.forEach(function (e) { if (e && e.box) byId['#' + e.box.id] = e.box; });
    var queue = [first], seen = {};
    seen['#' + first.id] = true;
    while (queue.length) {
      var from = queue.shift();
      var trigger = from.maxclass === 'newobj' ? from.text.trim().split(/\s+/).slice(1) : null;
      for (var i = 0; i < (patcher.lines || []).length; i++) {
        var l = patcher.lines[i] && patcher.lines[i].patchline;
        if (!l || !l.source || !l.destination || l.source[0] !== from.id || num(l.destination[1]) || num(l.disabled)) continue;
        if (trigger && !/^b(ang)?$/.test(trigger[num(l.source[1])] || '')) continue;
        var key = '#' + l.destination[0], to = byId[key];
        if (!to || seen[key]) continue;
        seen[key] = true;
        var url = linkOf(to);
        if (url) return url;
        if (to.maxclass === 'button' ||
            (to.maxclass === 'newobj' && /^\s*(t|trigger)\s/.test(String(to.text)))) queue.push(to);
      }
    }
    return null;
  }

  function ioletX(r, index, count) {
    if (count < 2) return r[0] + Math.min(IOLET_INSET, r[2] / 2);
    var inset = Math.min(IOLET_INSET, r[2] / 4);
    return r[0] + inset + index * (r[2] - inset * 2) / (count - 1);
  }

  function rectOf(b, view) {
    var r = (view === 'presentation' && b.presentation_rect) || b.patching_rect;
    return Array.isArray(r) && r.length > 3 ? r.slice(0, 4).map(function (v) { return num(v); }) : null;
  }

  function outletType(b, i) { return String((b.outlettype || [])[i] || ''); }

  // Max draws cords as straight segments, from the middle of an outlet to the
  // middle of an inlet, through any midpoints the author dragged in.
  // Max draws a cord as a curve that leaves the outlet heading straight down
  // and drops into the inlet from straight above: a cubic Bezier with both
  // handles vertical. The handles lengthen with the distance covered, so a
  // short cord is nearly straight and a long one sags; a cord running back
  // up the patch loops out below its outlet and comes in over its inlet.
  function cordCurve(x1, y1, x2, y2, bounds) {
    var dx = Math.abs(x2 - x1), dy = y2 - y1;
    var reach = dy >= 0
      ? Math.min(Math.max(dy * 0.4, dx * 0.15, 6), 90)
      : Math.min(Math.max(-dy * 0.35, dx * 0.2, 30), 120);
    if (dy < 0) bounds(Math.min(x1, x2), y2 - reach * 0.75, Math.max(x1, x2), y1 + reach * 0.75);
    return 'C' + num(x1) + ' ' + num(y1 + reach) + ' ' + num(x2) + ' ' + num(y2 - reach) + ' ' +
      num(x2) + ' ' + num(y2);
  }

  // Straight segments through pts, each corner rounded off with radius rad.
  function roundedPath(pts, rad) {
    var d = '';
    for (var i = 1; i < pts.length; i++) {
      var p = pts[i];
      if (i === pts.length - 1) { d += 'L' + num(p[0]) + ' ' + num(p[1]); break; }
      var a = pts[i - 1], n = pts[i + 1];
      var la = Math.hypot(p[0] - a[0], p[1] - a[1]), ln = Math.hypot(n[0] - p[0], n[1] - p[1]);
      var k = Math.min(rad, la / 2, ln / 2);
      if (!(k > 0)) { d += 'L' + num(p[0]) + ' ' + num(p[1]); continue; }
      d += 'L' + num(p[0] + (a[0] - p[0]) * k / la) + ' ' + num(p[1] + (a[1] - p[1]) * k / la) +
        'Q' + num(p[0]) + ' ' + num(p[1]) + ' ' +
        num(p[0] + (n[0] - p[0]) * k / ln) + ' ' + num(p[1] + (n[1] - p[1]) * k / ln);
    }
    return d;
  }

  function cord(ln, byId, bounds) {
    var pl = ln && ln.patchline;
    if (!pl || !Array.isArray(pl.source) || !Array.isArray(pl.destination) || num(pl.hidden)) return '';
    var from = byId.get(pl.source[0]), to = byId.get(pl.destination[0]);
    if (!from || !to) return '';
    var x1 = ioletX(from.r, num(pl.source[1]), num(from.b.numoutlets)), y1 = from.r[1] + from.r[3];
    var x2 = ioletX(to.r, num(pl.destination[1]), num(to.b.numinlets)), y2 = to.r[1];
    var d = 'M' + num(x1) + ' ' + num(y1);
    if (Array.isArray(pl.midpoints) && pl.midpoints.length > 1) {
      // A cord the author routed through points is drawn as straight
      // segments; Max 7 to 9 round its corners.
      var pts = [[x1, y1]];
      for (var i = 0; i + 1 < pl.midpoints.length; i += 2) {
        var mx = num(pl.midpoints[i]), my = num(pl.midpoints[i + 1]);
        bounds(mx, my, mx, my);
        pts.push([mx, my]);
      }
      pts.push([x2, y2]);
      d += C.look ? roundedPath(pts, 6) : pts.slice(1).map(function (p) {
        return 'L' + num(p[0]) + ' ' + num(p[1]);
      }).join('');
    } else {
      d += cordCurve(x1, y1, x2, y2, bounds);
    }

    // Every cord takes the style's patchlinecolor. Audio and Jitter cords
    // are drawn thicker and striped with its stripecolor; multichannel
    // cords are a double line.
    var type = outletType(from.b, num(pl.source[1]));
    var base = color(pl.color, C.cord);
    var attrs = 'stroke-linejoin="round"';
    if (C.look && !pl.color) {
      if (type === 'signal') {
        return path(d, 'none', stroke(C.look.signalDark, 3) + ' ' + attrs) +
          path(d, 'none', stroke(C.look.signal, 2) + ' stroke-dasharray="3 3"');
      }
      if (type === 'multichannelsignal') {
        return path(d, 'none', stroke(C.look.mcDark, 3.5) + ' ' + attrs) +
          path(d, 'none', stroke(C.look.mc, 2.5) + ' stroke-dasharray="3 3"');
      }
      if (!type || type === 'bang' || type === 'int' || type === 'float' || type === 'list') {
        return path(d, 'none', stroke(base, 2) + ' ' + attrs + ' stroke-linecap="round"');
      }
    }
    if (type === 'multichannelsignal') {
      return path(d, 'none', stroke(base, 4.5) + ' ' + attrs) +
        path(d, 'none', stroke(C.stripe, 1.5) + ' ' + attrs);
    }
    var dash = type === 'signal' ? '3 3' : type === 'jit_matrix' ? '6 3' : type === 'jit_gl_texture' ? '1.5 2.5' : '';
    if (dash) {
      return path(d, 'none', stroke(base, 3) + ' ' + attrs) +
        path(d, 'none', stroke(C.stripe, 3) + ' stroke-dasharray="' + dash + '"');
    }
    return path(d, 'none', stroke(base, 1.6) + ' ' + attrs + ' stroke-linecap="round"');
  }

  function hasPresentation(patcher) {
    return isPatcher(patcher) && patcher.boxes.some(function (e) { return e && e.box && e.box.presentation; });
  }

  // Max 8 brought the dark default style. Subpatchers inherit their parent's
  // version, so callers drawing a subpatcher pass the top patch's theme.
  // Max 9's default theme is dark; Max 8's has a light canvas with dark
  // boxes; Max 7's is lighter still. Subpatchers inherit their parent's
  // version, so callers drawing a subpatcher pass the top patch's theme.
  function themeOf(patcher) {
    var v = patcher && patcher.appversion;
    var major = v ? num(v.major) : 0;
    if (major >= 9 || major <= 0) return 'max9';
    return major === 8 ? 'max8' : 'max7';
  }

  // Draws one patcher's background, boxes and cords. frame: [x, y, w, h] of
  // the area to fill with the canvas color, or null to fit the content.
  // Returns markup, and sets renderInto.last to { box, count }.
  // Named styles a patch defines (Format > Styles). Each entry has a
  // "default" dictionary and sometimes one per object class.
  function stylesOf(patcher) {
    var out = {};
    (Array.isArray(patcher.styles) ? patcher.styles : []).forEach(function (st) {
      if (st && typeof st.name === 'string') out[st.name] = st;
    });
    return out;
  }

  function styleFor(b, base, named) {
    var st = typeof b.style === 'string' && b.style && has(named, b.style) ? named[b.style] : null;
    if (!st) return null;
    var merged = mergeStyle(base, st['default'] || {});
    if (st[b.maxclass] && typeof st[b.maxclass] === 'object') merged = mergeStyle(merged, st[b.maxclass]);
    return slots(merged);
  }

  // Draws one patcher's background, boxes and cords. frameRect: [x, y, w, h]
  // of the area to fill with the canvas color, or null to fit the content.
  // Returns markup, and sets renderInto.last to { box, count, canvas }.
  function renderInto(patcher, view, frameRect, nested) {
    var presenting = view === 'presentation';
    var min = [Infinity, Infinity], max = [-Infinity, -Infinity];
    function bounds(x1, y1, x2, y2) {
      min = [Math.min(min[0], x1), Math.min(min[1], y1)];
      max = [Math.max(max[0], x2), Math.max(max[1], y2)];
    }

    var savedFont = defaultFont, savedC = C;
    defaultFont = {
      name: typeof patcher.default_fontname === 'string' ? patcher.default_fontname : savedFont.name,
      size: num(patcher.default_fontsize, savedFont.size) || savedFont.size,
      face: patcher.default_fontface == null ? savedFont.face : num(patcher.default_fontface)
    };
    var named = stylesOf(patcher);
    // A patcher can take a named style as a whole.
    var whole = typeof patcher.style === 'string' && has(named, patcher.style) ? named[patcher.style] : null;
    if (whole) C = slots(mergeStyle(C.style, whole['default'] || {}));
    var base = C;

    var items = [], byId = new Map();
    (patcher.boxes || []).forEach(function (entry, index) {
      var b = entry && entry.box;
      if (!b || (presenting && (!b.presentation || num(b.hidden)))) return;
      var r = rectOf(b, view);
      if (!r) return;
      var item = { b: b, r: r, index: index };
      items.push(item);
      byId.set(b.id, item);
      bounds(r[0], r[1], r[0] + r[2], r[1] + r[3]);
    });

    // Which inlets and outlets have a cord, so they draw as connected.
    var wired = new Set();
    (patcher.lines || []).forEach(function (l) {
      var pl = l && l.patchline;
      if (!pl || !Array.isArray(pl.source) || !Array.isArray(pl.destination)) return;
      wired.add('o' + pl.source[0] + '#' + num(pl.source[1]));
      wired.add('i' + pl.destination[0] + '#' + num(pl.destination[1]));
    });

    // Files list the frontmost object first; SVG paints the last one on top.
    items.reverse();

    // Max draws an inlet or outlet as a small tab on the box edge: light when
    // free, dark when a cord is attached.
    // Max 7 to 9 draw half-discs instead: grey when free, hollow with a
    // colored ring when connected.
    function iolet(x, y, on, outlet, b, n) {
      var lk = C.look;
      if (lk) {
        var edge = outlet ? y + 2.5 : y, rr = 3.5;
        var d = 'M' + num(x - rr) + ' ' + num(edge) + 'A' + rr + ' ' + rr + ' 0 0 ' + (outlet ? 1 : 0) +
          ' ' + num(x + rr) + ' ' + num(edge) + 'z';
        if (!on) return path(d, C.iolet);
        var ring = !outlet ? (n ? lk.cold : lk.hot)
          : lk.outlet || (/signal/.test(outletType(b, n)) ? lk.signal : C.cord);
        return path(d, lk.hole, stroke(ring, 1));
      }
      return rect(x - 3.5, y, 7, 2.5, on ? C.ioletOn : C.iolet, 'rx="1"');
    }

    depth++;
    // Top-level boxes carry their index in patcher.boxes, so a viewer can
    // match a box across the patching and presentation drawings.
    function paint(item) {
      var g = paintBox(item);
      return nested ? g : '<g data-box="' + item.index + '"' + g.slice(2);
    }

    function paintBox(item) {
      var b = item.b, r = item.r, type = String(b.maxclass);
      var lines = num((presenting && b.presentation_linecount) || (!presenting && b.linecount)) || 1;
      var out;
      C = styleFor(b, base.style, named) || base;
      // A box's own border settings: "border" 0 turns it off; "bordercolor"
      // recolors it.
      if (b.border != null && !num(b.border) && type !== 'panel') {
        C = copy(C, { edge: 'none', messageEdge: 'none' });
      } else if (Array.isArray(b.bordercolor) && type !== 'panel') {
        var bc = color(b.bordercolor, C.edge);
        C = copy(C, { edge: bc, messageEdge: bc });
      }
      try {
        out = has(draw, type) ? draw[type](b, r, lines) : placeholder(b, r, type);
      } catch (e) {
        out = placeholder(b, r, type);
      }
      var i;
      // Max shows inlets and outlets while editing, not in presentation.
      if (!presenting && type !== 'comment' && type !== 'panel' && type !== 'fpic') {
        var ins = Math.min(256, num(b.numinlets)), outs = Math.min(256, num(b.numoutlets));
        for (i = 0; i < ins; i++) out += iolet(ioletX(r, i, ins), r[1], wired.has('i' + b.id + '#' + i), false, b, i);
        for (i = 0; i < outs; i++) out += iolet(ioletX(r, i, outs), r[1] + r[3] - 2.5, wired.has('o' + b.id + '#' + i), true, b, i);
      }
      C = base;
      if (num(b.hidden) && !presenting) out = '<g opacity="0.55">' + out + '</g>';
      if (!nested && subpatcherOf(b)) {
        var title = typeof b.text === 'string' ? b.text : (b.name || type);
        out += rect(r[0] - 1, r[1] - 1, r[2] + 2, r[3] + 2, 'none', 'class="mp-sub" rx="4" ' + stroke(C.accent, 1.5));
        return '<g data-sub="' + item.index + '" tabindex="0" role="button" aria-label="Open ' +
          esc(title) + '"><title>Open ' + esc(title) + '</title>' + out + '</g>';
      }
      var file = !nested && fileOf(b);
      // A codebox scrolls in place; the button in its corner opens the editor.
      if (file && file.code != null) {
        return '<g data-codebox="' + item.index + '">' + out + expandButton(r, item.index) + '</g>';
      }
      if (file) {
        var what = file.name || file.title;
        out += rect(r[0] - 1, r[1] - 1, r[2] + 2, r[3] + 2, 'none', 'class="mp-sub" rx="4" ' + stroke(C.accent, 1.5));
        return '<g data-file="' + item.index + '" tabindex="0" role="button" aria-label="Open ' +
          esc(what) + '"><title>Open ' + esc(what) + '</title>' + out + '</g>';
      }
      var link = !nested && linkAt(patcher, item.index);
      if (link) {
        out += rect(r[0] - 1, r[1] - 1, r[2] + 2, r[3] + 2, 'none', 'class="mp-sub" rx="4" ' + stroke(C.accent, 1.5));
        return '<g data-link="' + item.index + '" tabindex="0" role="link" aria-label="Open ' +
          esc(link) + ' in a new tab"><title>Open ' + esc(link) + '</title>' + out + '</g>';
      }
      return '<g>' + out + '</g>';
    }

    var back = items.filter(function (i) { return num(i.b.background); }).map(paint).join('');
    var cords = presenting ? '' : '<g class="mp-cords">' +
      (patcher.lines || []).map(function (l) { return cord(l, byId, bounds); }).join('') + '</g>';
    var front = items.filter(function (i) { return !num(i.b.background); }).map(paint).join('');
    depth--;

    if (!items.length) { min = [0, 0]; max = [200, 100]; }
    var pad = 16;
    var area = frameRect || [num(min[0] - pad), num(min[1] - pad),
      num(max[0] - min[0] + pad * 2), num(max[1] - min[1] + pad * 2)];
    // A patch file's "bgcolor" is the locked (and presentation) background;
    // "editing_bgcolor" is the one Max shows while patching.
    var canvas = presenting
      ? color(patcher.locked_bgcolor || patcher.bgcolor, C.canvasLocked)
      : color(patcher.editing_bgcolor || patcher.bgcolor, C.canvas);
    renderInto.last = { box: area, count: items.length, canvas: canvas };
    var out = rect(area[0], area[1], area[2], area[3], canvas, 'class="mp-canvas"') + back + cords + front;
    defaultFont = savedFont;
    C = savedC;
    return out;
  }

  function render(patcher, options) {
    var saved = [C, opts, defs, depth, defaultFont];
    options = options || {};
    opts = options;
    defs = [];
    depth = 0;
    C = slots(MAX_THEMES[options.theme] || MAX_THEMES[themeOf(patcher)]);
    defaultFont = { name: 'Arial', size: 12, face: 0 };
    try {
      var view = options.view === 'presentation' ? 'presentation' : 'patching';
      var body = renderInto(isPatcher(patcher) ? patcher : { boxes: [] }, view, null, false);
      var a = renderInto.last.box;
      return {
        svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + a.join(' ') + '" width="' + a[2] +
          '" height="' + a[3] + '">' + (defs.length ? '<defs>' + defs.join('') + '</defs>' : '') + body + '</svg>',
        width: a[2], height: a[3], count: renderInto.last.count, canvas: renderInto.last.canvas
      };
    } finally {
      C = saved[0]; opts = saved[1]; defs = saved[2]; depth = saved[3]; defaultFont = saved[4];
    }
  }

  var api = {
    render: render, hasPresentation: hasPresentation, themeOf: themeOf,
    subpatcherOf: function (b, options) { return subpatcherOf(b, options || {}); },
    patchFilesOf: patchFilesOf, linkAt: linkAt,
    fileOf: function (b, options) { return fileOf(b, options || {}); },
    themes: MAX_THEMES
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MaxpatSvg = api;
})(typeof self !== 'undefined' ? self : this);
