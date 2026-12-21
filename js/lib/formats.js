// Answer formats and text masks (ticket 035). Pure: no DOM, no storage.
//
// A typed answer may carry a `format` (a known shape such as a 24-hour time or an IPv4 address)
// or, for text answers, a `mask: { pattern }` (a fixed shape whose length gives nothing away).
// Both drive ONE masked input field (js/views/modes.js): the separators are drawn in grey until
// they are reached, digits fill the template in place, a live "Read as" line shows how the value
// is read, and Check waits until the value is complete. Grading reads the typed value through
// the same parser (`formatCanon`), so "8:15", "0815" and "08:15" are all the time 08:15.
//
// Formats (`format` is a string, or an object { kind, ...options }):
//   "time24"                            HH:MM, 00:00-23:59            "8:15", "0815", "8.15", "8h15" -> 08:15
//   { kind: "duration", hours?: true }  MM:SS, or H:MM:SS with hours   "5:37", "05:37" -> 5:37; "1:05:37"
//   "ipv4"                              four numbers 0-255             "010.1.2.3" -> 10.1.2.3
//   { kind: "gridref", digits: 4|6|8|10 }  easting + northing digits  "566 715", "566715" -> 566715
//   { kind: "bits", digits: 1-64, group?: 4|8, join?: "" | "." | " " }   "1010 0101" -> 10100101
//   { kind: "hex", digits: 1-16, group?: 2|4, join?: "" | " " | ":" }    "0x1f", "1F" -> 1F
// The canonical form (what grading compares) for bits/hex joins the groups with `join` (default
// none), so a dotted binary IPv4 is { kind: "bits", digits: 32, group: 8, join: "." }.
//
// Text masks: `pattern` uses `_` = a letter or digit, `9` = a digit, `A` = a letter; any other
// character is a literal separator ("_____", "AA, AA", "9A 9A"). It must start and end with a slot.

export const FORMAT_KINDS = ['time24', 'duration', 'ipv4', 'gridref', 'bits', 'hex'];
const MASK_MAX = 60;

const CLS_RE = {
  d: /^\d$/,
  a: /^\p{L}$/u,
  w: /^[\p{L}\d]$/u,
  x: /^[0-9a-f]$/i,
  b: /^[01]$/,
};
const fits = (cls, ch) => CLS_RE[cls].test(ch);

// ---------- format specs ----------

/*
 * A raw `format` value -> a clean spec { kind, ...options } or null (unknown kind, bad options).
 */
export function cleanFormat(raw) {
  const r = typeof raw === 'string' ? { kind: raw } : raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
  if (!r || !FORMAT_KINDS.includes(r.kind)) return null;
  switch (r.kind) {
    case 'time24':
    case 'ipv4':
      return { kind: r.kind };
    case 'duration':
      return { kind: 'duration', ...(r.hours === true ? { hours: true } : {}) };
    case 'gridref': {
      const digits = r.digits === undefined ? 6 : r.digits;
      return [4, 6, 8, 10].includes(digits) ? { kind: 'gridref', digits } : null;
    }
    case 'bits':
    case 'hex': {
      const max = r.kind === 'bits' ? 64 : 16;
      const digits = r.digits;
      if (!Number.isInteger(digits) || digits < 1 || digits > max) return null;
      const groups = r.kind === 'bits' ? [4, 8] : [2, 4];
      const group = r.group === undefined ? (r.kind === 'bits' && digits > 8 && digits % 8 === 0 ? 8 : null) : r.group;
      if (group !== null && (!groups.includes(group) || digits % group !== 0 || group === digits)) return null;
      const joins = r.kind === 'bits' ? ['', '.', ' '] : ['', ' ', ':'];
      const join = r.join === undefined ? '' : r.join;
      if (!joins.includes(join) || (join && !group)) return null;
      return { kind: r.kind, digits, ...(group ? { group } : {}), ...(join ? { join } : {}) };
    }
    default:
      return null;
  }
}

// Plain-language description (the field's format note and its screen-reader description).
export function formatHint(spec) {
  switch (spec?.kind) {
    case 'time24': return '24-hour time, HH:MM';
    case 'duration': return spec.hours ? 'Time taken, H:MM:SS' : 'Time taken, MM:SS';
    case 'ipv4': return 'IPv4 address: four numbers 0 to 255 with dots';
    case 'gridref': return `${spec.digits}-figure grid reference: easting then northing`;
    case 'bits': return `${spec.digits} bits (0 or 1)`;
    case 'hex': return `${spec.digits} hex digit${spec.digits === 1 ? '' : 's'} (0-9, A-F)`;
    default: return '';
  }
}

// "Not a … yet" for an incomplete or unreadable value.
export function formatNotYet(spec) {
  switch (spec?.kind) {
    case 'time24': return 'Not a time yet';
    case 'duration': return 'Not a time yet';
    case 'ipv4': return 'Needs 4 numbers from 0 to 255';
    case 'gridref': return `Needs ${spec.digits} digits`;
    case 'bits': return `Needs ${spec.digits} bits`;
    case 'hex': return `Needs ${spec.digits} hex digit${spec.digits === 1 ? '' : 's'}`;
    default: return 'Not complete yet';
  }
}

const pad2 = n => String(n).padStart(2, '0');
const digitsOnly = s => String(s ?? '').replace(/\s+/g, '');

/*
 * Reads a typed value in a format -> { canon, read } or null. `canon` is the string grading
 * compares; `read` is the human "Read as" text.
 */
export function parseFormat(spec, text) {
  const s = String(text ?? '').trim().replace(/−/g, '-');
  if (!spec || !s) return null;
  switch (spec.kind) {
    case 'time24': {
      let m = /^(\d{1,2})\s*[:.hH]\s*(\d{2})$/.exec(s) || /^(\d{1,2})(\d{2})$/.exec(s);
      if (!m) return null;
      const h = +m[1], mi = +m[2];
      if (h > 23 || mi > 59) return null;
      const canon = `${pad2(h)}:${pad2(mi)}`;
      return { canon, read: canon };
    }
    case 'duration': {
      const t = s.toLowerCase().replace(/\s+/g, '');
      let h = 0, mi, se;
      let m;
      if (spec.hours) {
        m = /^(\d{1,2}):(\d{1,2}):(\d{2})$/.exec(t) || /^(\d{1,2})h(\d{1,2})m(?:in)?(\d{1,2})s?$/.exec(t);
        if (!m) return null;
        [h, mi, se] = [+m[1], +m[2], +m[3]];
        if (mi > 59) return null;
      } else {
        m = /^(\d{1,3}):(\d{2})$/.exec(t) || /^(\d{1,3})m(?:in)?(\d{1,2})s?$/.exec(t);
        if (!m) return null;
        [mi, se] = [+m[1], +m[2]];
      }
      if (se > 59) return null;
      const canon = spec.hours ? `${h}:${pad2(mi)}:${pad2(se)}` : `${mi}:${pad2(se)}`;
      const read = spec.hours ? `${h} h ${pad2(mi)} min ${pad2(se)} s` : `${mi} min ${pad2(se)} s`;
      return { canon, read };
    }
    case 'ipv4': {
      const parts = s.replace(/\s+/g, '').split('.');
      if (parts.length !== 4 || !parts.every(p => /^\d{1,3}$/.test(p))) return null;
      const n = parts.map(Number);
      if (n.some(x => x > 255)) return null;
      const canon = n.join('.');
      return { canon, read: canon };
    }
    case 'gridref': {
      const d = digitsOnly(s);
      if (!new RegExp(`^\\d{${spec.digits}}$`).test(d)) return null;
      const half = spec.digits / 2;
      return { canon: d, read: `${d.slice(0, half)} ${d.slice(half)} (easting ${d.slice(0, half)}, northing ${d.slice(half)})` };
    }
    case 'bits':
    case 'hex': {
      let d = s.replace(/[\s_.:]+/g, '');
      d = d.replace(spec.kind === 'bits' ? /^0b/i : /^0x/i, '');
      const re = spec.kind === 'bits' ? /^[01]+$/ : /^[0-9a-f]+$/i;
      if (!re.test(d) || d.length !== spec.digits) return null;
      if (spec.kind === 'hex') d = d.toUpperCase();
      const grouped = spec.group ? d.match(new RegExp(`.{${spec.group}}`, 'g')) : [d];
      const canon = grouped.join(spec.join || '');
      const shown = grouped.join(spec.join || ' ');
      return { canon, read: spec.kind === 'bits' ? `${shown} (${spec.digits} of ${spec.digits} bits)` : shown };
    }
    default:
      return null;
  }
}

// The canonical string for a typed value, or null when it can't be read.
export function formatCanon(spec, text) {
  return parseFormat(spec, text)?.canon ?? null;
}

// ---------- masks ----------

/*
 * The mask model behind a format or text mask:
 * { segs: [{ cls, min, max, pad }], seps: [{ text, chars }], glyphs: [char per seg], upper, inputmode }
 * `cls` d digit | a letter | w letter or digit | x hex digit | b bit. `pad`: a separator typed early
 * pads the segment with leading zeros to `max` (times). `seps[i]` sits between segs i and i+1; any of
 * its `chars` typed counts as that separator.
 */
export function maskForFormat(spec) {
  const seg = (cls, min, max, pad = false) => ({ cls, min, max, pad });
  const sep = (text, alts = '') => ({ text, chars: text + alts });
  switch (spec?.kind) {
    case 'time24':
      return { segs: [seg('d', 2, 2, true), seg('d', 2, 2)], seps: [sep(':', '.hH ')], glyph: '0', inputmode: 'numeric' };
    case 'duration':
      return spec.hours
        ? { segs: [seg('d', 1, 2), seg('d', 2, 2, true), seg('d', 2, 2)], seps: [sep(':', '.hH '), sep(':', '.mM ')], glyph: '0', inputmode: 'numeric' }
        : { segs: [seg('d', 2, 2, true), seg('d', 2, 2)], seps: [sep(':', '.mM ')], glyph: '0', inputmode: 'numeric' };
    case 'ipv4':
      // A typed "." after 1-2 digits closes the octet and moves on.
      return { segs: [0, 1, 2, 3].map(() => seg('d', 1, 3)), seps: [0, 1, 2].map(() => sep('.', ', ')), glyph: '_', inputmode: 'decimal' };
    case 'gridref': {
      const h = spec.digits / 2;
      return { segs: [seg('d', h, h), seg('d', h, h)], seps: [sep(' ', '/,.-')], glyph: '_', inputmode: 'numeric' };
    }
    case 'bits':
    case 'hex': {
      const g = spec.group || spec.digits;
      const n = spec.digits / g;
      const cls = spec.kind === 'bits' ? 'b' : 'x';
      const joinShown = spec.join || ' ';
      return {
        segs: Array.from({ length: n }, () => seg(cls, g, g)),
        seps: Array.from({ length: n - 1 }, () => sep(joinShown, ' ._:')),
        glyph: '_', inputmode: spec.kind === 'bits' ? 'numeric' : 'text', upper: spec.kind === 'hex',
      };
    }
    default:
      return null;
  }
}

const SLOT = { _: 'w', 9: 'd', A: 'a' };

// A raw `mask` value -> { pattern } or null. Patterns: 1-60 chars, start and end with a slot.
export function cleanTextMask(raw) {
  const pattern = typeof raw === 'string' ? raw : raw && typeof raw === 'object' && typeof raw.pattern === 'string' ? raw.pattern : null;
  if (!pattern || pattern.length > MASK_MAX || /[\r\n\t]/.test(pattern)) return null;
  const chars = Array.from(pattern);
  if (!SLOT[chars[0]] || !SLOT[chars[chars.length - 1]]) return null;
  return { pattern };
}

export function maskForPattern(pattern) {
  const segs = [];
  const seps = [];
  let lit = '';
  for (const ch of Array.from(String(pattern))) {
    const cls = SLOT[ch];
    if (!cls) { lit += ch; continue; }
    const last = segs[segs.length - 1];
    if (last && !lit && last.cls === cls) { last.min++; last.max++; continue; }
    if (segs.length) seps.push({ text: lit, chars: lit });
    lit = '';
    segs.push({ cls, min: 1, max: 1, pad: false });
  }
  // Adjacent slots of different kinds ("9A") are separate segments joined by "".
  return { segs, seps, glyph: '_', inputmode: segs.every(s => s.cls === 'd') ? 'numeric' : 'text', textMask: true };
}

// The template shown in an empty field ("00:00", "___.___.___.___").
export function maskTemplate(model) {
  return model.segs.map((s, i) => (i ? model.seps[i - 1].text : '') + model.glyph.repeat(s.max)).join('');
}

/*
 * Applies a mask to a raw typed value.
 * -> { value, rest, complete, slots } where `value` is what the field shows, `rest` the grey
 * template after it, `complete` every segment filled (at least its minimum), `slots` the number
 * of slot characters kept. `deleting`: the user just deleted, so a separator isn't auto-added at
 * the end (Backspace past "08:" leaves "08").
 */
export function applyMask(model, raw, { deleting = false } = {}) {
  const segs = [''];
  let i = 0;
  let pending = false; // segment i is full; the next slot char starts segment i + 1
  let slots = 0;
  const n = model.segs.length;
  for (let ch of Array.from(String(raw ?? ''))) {
    const seg = model.segs[i];
    if (model.upper) ch = ch.toUpperCase();
    if (pending && i < n - 1 && fits(model.segs[i + 1].cls, ch)) {
      i++; segs.push(''); pending = false;
      segs[i] += ch; slots++;
      if (segs[i].length >= model.segs[i].max && i < n - 1) pending = true;
      continue;
    }
    if (!pending && fits(seg.cls, ch) && segs[i].length < seg.max) {
      segs[i] += ch; slots++;
      if (segs[i].length >= seg.max && i < n - 1) pending = true;
      continue;
    }
    // A separator closes the segment early (padding it when the format pads) and moves on.
    if (i < n - 1 && model.seps[i].chars && model.seps[i].chars.includes(ch)) {
      if (pending) { i++; segs.push(''); pending = false; continue; }
      if (!segs[i].length) continue;
      if (segs[i].length < seg.min) {
        if (!seg.pad) continue;
        slots += seg.max - segs[i].length;
        segs[i] = segs[i].padStart(seg.max, '0');
      }
      i++; segs.push('');
    }
  }
  let value = segs.map((s, k) => (k ? model.seps[k - 1].text : '') + s).join('');
  let at = i;
  let len = segs[i].length;
  if (pending && !deleting) { value += model.seps[i].text; at = i + 1; len = 0; }
  // Grey rest: the open segment's unused slots, then every later separator and segment.
  let rest = '';
  if (!(pending && deleting)) rest += model.glyph.repeat(Math.max(0, model.segs[at].max - len));
  for (let k = at + 1; k < n; k++) rest += model.seps[k - 1].text + model.glyph.repeat(model.segs[k].max);
  const complete = segs.length === n && segs.every((s, k) => s.length >= model.segs[k].min && s.length <= model.segs[k].max);
  return { value, rest, complete, slots };
}

// Where the caret goes after re-masking: just after the `count`-th slot character of `value`.
export function caretAfterSlots(model, value, count) {
  if (count <= 0) return 0;
  const sepChars = new Set(model.seps.flatMap(s => Array.from(s.text)));
  let seen = 0;
  const chars = Array.from(value);
  for (let k = 0; k < chars.length; k++) {
    if (!sepChars.has(chars[k])) seen++;
    if (seen >= count) {
      let p = k + 1;
      // Skip an auto-added separator so typing continues in the next segment.
      while (p < chars.length && sepChars.has(chars[p])) p++;
      return chars.slice(0, p).join('').length;
    }
  }
  return value.length;
}

// Slot characters in the first `pos` UTF-16 units of `raw` (for keeping the caret in place).
export function slotsBefore(model, raw, pos) {
  const head = String(raw ?? '').slice(0, pos);
  const any = ch => model.segs.some(s => fits(s.cls, model.upper ? ch.toUpperCase() : ch));
  return Array.from(head).filter(any).length;
}

// The masked display of a canonical answer (Show solution, and pasting a readable value).
export function displayFor(model, spec, canon) {
  if (spec?.kind === 'bits' || spec?.kind === 'hex') return applyMask(model, String(canon).replace(/[.:\s]/g, '')).value;
  if (spec?.kind === 'gridref') return applyMask(model, String(canon)).value;
  if (spec?.kind === 'duration') {
    // Pad the leading segment so the value lines up with the template ("5:37" -> "05:37").
    const parts = String(canon).split(':');
    if (!spec.hours) parts[0] = pad2(parts[0]);
    return parts.join(':');
  }
  return applyMask(model, String(canon)).value;
}

// Text masks: complete when every slot is filled.
export function textMaskComplete(model, value) {
  const m = applyMask(model, value);
  return m.complete && m.value === String(value ?? '');
}
