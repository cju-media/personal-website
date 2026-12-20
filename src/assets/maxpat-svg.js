/* Draws a Max patcher (the JSON inside a .maxpat / .maxhelp file) as SVG.
 *
 *   MaxpatSvg.render(patcher, { view: 'presentation' | 'patching', image: fn })
 *     -> { svg, width, height, count }
 *
 * image(filename) may return a URL for a picture the patch refers to; without
 * one, a labelled outline is drawn instead.
 *
 * No dependencies and no DOM access, so it runs in a browser or in Node.
 * Patch files can come from anywhere: every string goes through esc() and
 * every number through num() before it reaches the markup.
 *
 * Boxes holding a subpatcher carry data-sub="<index in patcher.boxes>".
 */
(function (root) {
  'use strict';

  // Approximates Max's light theme. Files omit any color left at its default.
  var C = {
    canvas: '#e6e6e6', box: '#333333', text: '#ffffff', ink: '#111111',
    message: '#dadada', line: '#8a8a8a', dim: '#5c5c5c', label: '#a8a8a8',
    accent: '#ceb04a', cord: '#777777', signal: '#b5a21c', matrix: '#3f9a4c',
    texture: '#3a78b5'
  };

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

  function color(v, fallback) {
    if (!Array.isArray(v) || v.length < 3) return fallback;
    var c = v.slice(0, 3).map(function (x) {
      return Math.round(Math.min(1, Math.max(0, num(x))) * 255);
    });
    var a = v.length > 3 ? Math.min(1, Math.max(0, num(v[3], 1))) : 1;
    return 'rgba(' + c.join(',') + ',' + a + ')';
  }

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

  // ---------- text ----------

  function fontOf(b) {
    var name = typeof b.fontname === 'string' ? b.fontname : 'Arial';
    var mono = /mono|menlo|courier|consolas/i.test(name);
    var face = num(b.fontface);
    return {
      size: Math.min(400, Math.max(1, num(b.fontsize, 12) || 12)),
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
      var line = '';
      para.split(' ').forEach(function (word, i) {
        var next = i ? line + ' ' + word : word;
        if (line && measure(next, f) > width) {
          out.push(line);
          line = word;
        } else {
          line = next;
        }
      });
      out.push(line);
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
    var pad = o.pad == null ? 5 : o.pad;
    var room = Math.max(1, r[2] - pad * 2);
    var lines = o.noWrap ? str.split('\n') : wrapTo(str, room, f, o.lines || 1);
    var lh = f.size * 1.16;
    var limit = Math.ceil(r[3] / lh) + 1;
    var y = o.top ? pad + f.size * 0.9 : (r[3] - lines.length * lh) / 2 + f.size * 0.94;
    y = Math.max(y, f.size * 0.8);
    var align = o.align || 0;
    var x = align === 1 ? r[2] / 2 : align === 2 ? r[2] - pad : pad;
    // A nested <svg> clips to its own box, which saves a clipPath per object.
    return '<svg x="' + num(r[0]) + '" y="' + num(r[1]) + '" width="' + Math.max(0, num(r[2])) +
      '" height="' + Math.max(0, num(r[3])) + '" overflow="hidden"><text xml:space="preserve" font-family="' +
      esc(f.family) + '" font-size="' + f.size + '"' + (f.bold ? ' font-weight="700"' : '') +
      (f.italic ? ' font-style="italic"' : '') + ' fill="' + o.fill + '" text-anchor="' +
      ['start', 'middle', 'end'][align] + '">' +
      lines.slice(0, limit).map(function (line, i) {
        // Max sizes boxes to fit their text, so squeeze a substitute font in.
        var over = !o.noWrap && measure(line, f) > room;
        return '<tspan x="' + num(x) + '" y="' + num(y + i * lh) + '"' +
          (over ? ' textLength="' + num(room) + '" lengthAdjust="spacingAndGlyphs"' : '') +
          '>' + esc(line) + '</tspan>';
      }).join('') + '</text></svg>';
  }

  // ---------- objects ----------

  var findImage = null; // options.image, for the duration of one render()

  // Some patches store an absolute path from the author's machine.
  function baseName(name) { return typeof name === 'string' ? name.split(/[\\/]/).pop() : ''; }

  function picture(name, r) {
    var url = findImage && baseName(name) && findImage(baseName(name));
    return url ? '<image href="' + esc(url) + '" x="' + r[0] + '" y="' + r[1] + '" width="' + r[2] +
      '" height="' + r[3] + '" preserveAspectRatio="xMinYMin meet"/>' : '';
  }

  function placeholder(b, r, label) {
    var f = fontOf({ fontsize: Math.max(7, Math.min(11, r[3] * 0.6)) });
    return rect(r[0], r[1], r[2], r[3], color(b.bgcolor, C.box), 'stroke="' + C.dim + '"') +
      textIn(r, label || b.maxclass, f, { fill: C.label, align: 1, pad: 2 });
  }

  function screen(b, r) {
    return rect(r[0], r[1], r[2], r[3], '#000000', 'stroke="' + C.dim + '"') +
      textIn(r, b.maxclass, fontOf({ fontsize: 11 }), { fill: C.dim, align: 1, pad: 2 });
  }

  function code(b, r) {
    return rect(r[0], r[1], r[2], r[3], color(b.bgcolor, '#f4f4f4'), 'stroke="' + C.line + '"') +
      textIn(r, b.code, fontOf(b), { fill: color(b.textcolor, C.ink), top: true, noWrap: true });
  }

  function numberBox(b, r) {
    var x = r[0] + 5, m = r[1] + r[3] / 2;
    return rect(r[0], r[1], r[2], r[3], color(b.bgcolor, C.box), 'rx="2"') +
      path('M' + num(x) + ' ' + num(m - 5) + 'l6 5l-6 5z', color(b.tricolor, C.label)) +
      textIn([r[0] + 12, r[1], r[2] - 12, r[3]], b.maxclass === 'flonum' ? '0.' : '0', fontOf(b),
        { fill: color(b.textcolor, C.text) });
  }

  function slider(b, r) {
    // orientation: 0 automatic, 1 horizontal, 2 vertical
    var o = num(b.orientation);
    var horizontal = o === 1 || (o !== 2 && r[2] > r[3]);
    return rect(r[0], r[1], r[2], r[3], color(b.bgcolor, C.box), 'stroke="' + C.dim + '" rx="2"') +
      (horizontal
        ? rect(r[0] + 2, r[1] + 1, 5, r[3] - 2, color(b.knobcolor, C.label), 'rx="1"')
        : rect(r[0] + 1, r[1] + r[3] - 7, r[2] - 2, 5, color(b.knobcolor, C.label), 'rx="1"'));
  }

  function port(b, r) {
    var d = b.maxclass === 'inlet' ? 1 : -1;
    var x = r[0] + r[2] / 2, y = r[1] + r[3] / 2, s = Math.min(r[2], r[3]) * 0.22;
    return rect(r[0], r[1], r[2], r[3], color(b.bgcolor, C.box), 'rx="3"') +
      path('M' + num(x - s) + ' ' + num(y - s * 0.6) + 'h' + num(s * 2) + 'l' + num(-s) + ' ' +
        num(s * 1.4) + 'z', d === 1 ? C.accent : C.label);
  }

  function menuText(items) {
    if (!Array.isArray(items)) return '';
    var end = items.indexOf(',');
    return items.slice(0, end < 0 ? items.length : end).join(' ');
  }

  var draw = {
    newobj: function (b, r, lines) {
      return rect(r[0], r[1], r[2], r[3], color(b.bgcolor, C.box), 'rx="3"') +
        textIn(r, b.text, fontOf(b), { fill: color(b.textcolor, C.text), lines: lines });
    },
    message: function (b, r, lines) {
      var bg = num(b.gradient) || b.bgfillcolor_type ? b.bgfillcolor_color || b.bgcolor : b.bgcolor;
      return rect(r[0], r[1], r[2], r[3], color(bg, C.message), 'rx="5" stroke="' + C.line + '"') +
        textIn(r, b.text, fontOf(b), { fill: color(b.textcolor, C.ink), lines: lines });
    },
    comment: function (b, r, lines) {
      var bg = color(b.bgcolor, b.bubble ? '#f7f7f7' : 'none');
      return rect(r[0], r[1], r[2], r[3], bg, b.bubble ? 'rx="6" stroke="' + C.line + '"' : '') +
        textIn(r, b.text, fontOf(b),
          { fill: color(b.textcolor, C.ink), lines: lines, align: num(b.textjustification) % 3 });
    },
    button: function (b, r) {
      var s = Math.min(r[2], r[3]);
      return rect(r[0], r[1], r[2], r[3], color(b.bgcolor, C.box), 'rx="2"') +
        circle(r[0] + r[2] / 2, r[1] + r[3] / 2, s * 0.36, 'none',
          'stroke="' + color(b.outlinecolor, C.label) + '" stroke-width="' + num(Math.max(1, s * 0.07)) + '"');
    },
    toggle: function (b, r) {
      var icon = picture(b.svg, r);
      if (icon) return rect(r[0], r[1], r[2], r[3], color(b.bgcolor, C.box), 'rx="2"') + icon;
      var s = Math.min(r[2], r[3]) * 0.27, x = r[0] + r[2] / 2, y = r[1] + r[3] / 2;
      return rect(r[0], r[1], r[2], r[3], color(b.bgcolor, C.box), 'rx="2"') +
        path('M' + num(x - s) + ' ' + num(y - s) + 'l' + num(s * 2) + ' ' + num(s * 2) +
          'M' + num(x + s) + ' ' + num(y - s) + 'l' + num(-s * 2) + ' ' + num(s * 2), 'none',
          'stroke="' + color(b.uncheckedcolor, C.dim) + '" stroke-width="' + num(Math.max(1, s * 0.4)) + '"');
    },
    umenu: function (b, r) {
      var x = r[0] + r[2] - 12, y = r[1] + r[3] / 2;
      return rect(r[0], r[1], r[2], r[3], color(b.bgcolor, C.box), 'rx="2"') +
        textIn([r[0], r[1], r[2] - 14, r[3]], menuText(b.items), fontOf(b),
          { fill: color(b.textcolor, C.text), noWrap: true }) +
        path('M' + num(x) + ' ' + num(y - 2) + 'h8l-4 5z', C.label);
    },
    number: numberBox, flonum: numberBox,
    slider: slider, 'gain~': slider,
    inlet: port, outlet: port,
    'jit.pwindow': screen, 'jit.pworld': screen,
    codebox: code, 'coll.codebox': code, 'jit.gl.pix.codebox': code,
    lcd: function (b, r) {
      var edge = b.border == null || num(b.border) ? 'stroke="' + C.line + '"' : '';
      return rect(r[0], r[1], r[2], r[3], b.bgtransparent ? 'none' : '#ffffff', edge);
    },
    led: function (b, r) {
      return circle(r[0] + r[2] / 2, r[1] + r[3] / 2, Math.min(r[2], r[3]) * 0.4,
        color(b.offcolor, '#4a1212'), b.offcolor ? '' : 'stroke="' + C.dim + '"');
    },
    panel: function (b, r) {
      return rect(r[0], r[1], r[2], r[3], color(b.bgfillcolor_color || b.bgcolor, '#c8c8c8'),
        'rx="' + num(b.rounded) / 2 + '" stroke="' + color(b.bordercolor, 'none') +
        '" stroke-width="' + num(b.border) + '"');
    },
    incdec: function (b, r) {
      var x = r[0] + r[2] / 2, y = r[1] + r[3] / 2, s = Math.min(r[2] * 0.28, r[3] * 0.25);
      return rect(r[0], r[1], r[2], r[3], color(b.bgcolor, C.box), 'rx="2"') +
        path('M' + num(x - s) + ' ' + num(y - 3) + 'h' + num(s * 2) + 'l' + num(-s) + ' ' + num(-s * 1.3) +
          'zM' + num(x - s) + ' ' + num(y + 3) + 'h' + num(s * 2) + 'l' + num(-s) + ' ' + num(s * 1.3) + 'z', C.label);
    },
    textedit: function (b, r, lines) {
      return rect(r[0], r[1], r[2], r[3], color(b.bgcolor, '#f4f4f4'), 'stroke="' + C.line + '"') +
        textIn(r, b.text, fontOf(b), { fill: color(b.textcolor, C.ink), lines: lines, top: true });
    },
    textbutton: function (b, r) {
      var align = b.textjustification == null ? 1 : num(b.textjustification) % 3;
      var clear = Array.isArray(b.bgcolor) && num(b.bgcolor[3], 1) < 0.5;
      return rect(r[0], r[1], r[2], r[3], color(b.bgcolor, C.box), 'rx="3"') +
        textIn(r, b.text || 'Button', fontOf(b), { fill: color(b.textcolor, clear ? C.ink : C.text), align: align });
    },
    dropfile: function (b, r) {
      return rect(r[0], r[1], r[2], r[3], 'none', 'stroke="' + C.line + '" stroke-dasharray="5 4"');
    },
    attrui: function (b, r) {
      return rect(r[0], r[1], r[2], r[3], color(b.bgcolor, C.box), 'rx="2"') +
        textIn(r, b.attr, fontOf(b), { fill: C.text, noWrap: true });
    },
    fpic: function (b, r) {
      return picture(b.pic, r) || rect(r[0], r[1], r[2], r[3], 'rgba(0,0,0,.06)', 'stroke="' + C.line + '" stroke-dasharray="3 3"') +
        textIn(r, baseName(b.pic) || 'image', fontOf({ fontsize: 10 }), { fill: C.dim, align: 1, pad: 2 });
    },
    bpatcher: function (b, r) { return placeholder(b, r, b.name || 'bpatcher'); }
  };

  // ---------- patcher ----------

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  function ioletX(r, index, count) {
    if (count < 2) return r[0] + Math.min(IOLET_INSET, r[2] / 2);
    var inset = Math.min(IOLET_INSET, r[2] / 4);
    return r[0] + inset + index * (r[2] - inset * 2) / (count - 1);
  }

  function rectOf(b, view) {
    var r = (view === 'presentation' && b.presentation_rect) || b.patching_rect;
    return Array.isArray(r) && r.length > 3 ? r.slice(0, 4).map(function (v) { return num(v); }) : null;
  }

  function cord(line, byId, bounds) {
    var pl = line && line.patchline;
    if (!pl || !Array.isArray(pl.source) || !Array.isArray(pl.destination)) return '';
    var from = byId.get(pl.source[0]), to = byId.get(pl.destination[0]);
    if (!from || !to) return '';
    var x1 = ioletX(from.r, num(pl.source[1]), num(from.b.numoutlets)), y1 = from.r[1] + from.r[3];
    var x2 = ioletX(to.r, num(pl.destination[1]), num(to.b.numinlets)), y2 = to.r[1];
    var d = 'M' + num(x1) + ' ' + num(y1);
    if (Array.isArray(pl.midpoints) && pl.midpoints.length > 1) {
      for (var i = 0; i + 1 < pl.midpoints.length; i += 2) {
        var mx = num(pl.midpoints[i]), my = num(pl.midpoints[i + 1]);
        bounds(mx, my, mx, my);
        d += 'L' + mx + ' ' + my;
      }
      d += 'L' + num(x2) + ' ' + num(y2);
    } else {
      var sag = Math.min(40, Math.max(6, Math.abs(y2 - y1) * 0.35, y2 < y1 ? 30 : 0));
      d += 'C' + num(x1) + ' ' + num(y1 + sag) + ' ' + num(x2) + ' ' + num(y2 - sag) + ' ' + num(x2) + ' ' + num(y2);
    }
    var type = String((from.b.outlettype || [])[num(pl.source[1])] || '');
    var audio = /signal$/.test(type);
    var stroke = audio ? C.signal : type === 'jit_matrix' ? C.matrix : type === 'jit_gl_texture' ? C.texture : C.cord;
    return path(d, 'none', 'stroke="' + color(pl.color, stroke) + '" stroke-width="' +
      (audio || stroke !== C.cord ? 2.2 : 1.4) + '"' + (audio ? ' stroke-dasharray="6 2"' : ''));
  }

  function hasPresentation(patcher) {
    return (patcher.boxes || []).some(function (e) { return e && e.box && e.box.presentation; });
  }

  function render(patcher, options) {
    var view = options && options.view === 'presentation' ? 'presentation' : 'patching';
    var presenting = view === 'presentation';
    findImage = options && typeof options.image === 'function' ? options.image : null;
    var min = [Infinity, Infinity], max = [-Infinity, -Infinity];
    function bounds(x1, y1, x2, y2) {
      min = [Math.min(min[0], x1), Math.min(min[1], y1)];
      max = [Math.max(max[0], x2), Math.max(max[1], y2)];
    }

    var items = [], byId = new Map();
    (patcher.boxes || []).forEach(function (entry, index) {
      var b = entry && entry.box;
      if (!b || (presenting && (!b.presentation || b.hidden))) return;
      var r = rectOf(b, view);
      if (!r) return;
      var item = { b: b, r: r, index: index };
      items.push(item);
      byId.set(b.id, item);
      bounds(r[0], r[1], r[0] + r[2], r[1] + r[3]);
    });

    // Files list the frontmost object first; SVG paints the last one on top.
    items.reverse();

    function paint(item) {
      var b = item.b, r = item.r, type = String(b.maxclass);
      var lines = num((presenting && b.presentation_linecount) || (!presenting && b.linecount)) || 1;
      var out = has(draw, type) ? draw[type](b, r, lines) : placeholder(b, r);
      var i;
      if (!presenting && type !== 'comment' && type !== 'panel') {
        var ins = Math.min(256, num(b.numinlets)), outs = Math.min(256, num(b.numoutlets));
        for (i = 0; i < ins; i++) out += rect(ioletX(r, i, ins) - 3, r[1] - 1, 6, 2, C.dim);
        for (i = 0; i < outs; i++) out += rect(ioletX(r, i, outs) - 3, r[1] + r[3] - 1, 6, 2, C.dim);
      }
      var title = typeof b.text === 'string' ? b.text : type;
      if (b.patcher && Array.isArray(b.patcher.boxes)) {
        out += rect(r[0], r[1], r[2], r[3], 'none', 'rx="3" stroke="' + C.accent + '" stroke-width="1.5"');
        return '<g data-sub="' + item.index + '" tabindex="0" role="button" aria-label="Open ' +
          esc(title) + '"><title>Open ' + esc(title) + '</title>' + out + '</g>';
      }
      return '<g>' + out + '</g>';
    }

    var back = items.filter(function (i) { return i.b.background; }).map(paint).join('');
    var cords = presenting ? '' : (patcher.lines || []).map(function (l) { return cord(l, byId, bounds); }).join('');
    var front = items.filter(function (i) { return !i.b.background; }).map(paint).join('');

    if (!items.length) { min = [0, 0]; max = [200, 100]; }
    var pad = 16;
    var x = num(min[0] - pad), y = num(min[1] - pad);
    var w = num(max[0] - min[0] + pad * 2), h = num(max[1] - min[1] + pad * 2);
    var bg = presenting ? patcher.bgcolor : patcher.editing_bgcolor || patcher.bgcolor;

    return {
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + [x, y, w, h].join(' ') + '" width="' + w +
        '" height="' + h + '">' + rect(x, y, w, h, color(bg, C.canvas)) + back + cords + front + '</svg>',
      width: w, height: h, count: items.length
    };
  }

  var api = { render: render, hasPresentation: hasPresentation };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MaxpatSvg = api;
})(typeof self !== 'undefined' ? self : this);
