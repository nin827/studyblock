// One answer field with a format, a text mask and/or several input modes (ticket 035).
//
// fieldHtml() renders it and mountField() wires it; quiz.js uses both for single questions and for
// multi-part parts that set `format`, `mask` or `inputModes` (questions without them keep the plain
// field, unchanged). Every mode produces the same answer string, so grading, storage and History
// don't change; only `mode` and the credit factor are recorded.
//
// - Type: one real <input> whose value is what was typed. A format or mask draws its template in
//   grey behind it (aria-hidden); the field is described by the format text and a live "Read as"
//   line. Check waits until the value is complete. Paste of "8:15" / "0815" is read through the
//   format's parser.
// - Slider: <input type="range"> with −/+ buttons and a visible value (its text equivalent).
// - Dial: an SVG compass (role="slider"): drag or tap, arrows ±1, PgUp/PgDn ±10, Home = 0, with
//   −/+ buttons and a visible bearing. Whole degrees 0-359 (0 written as 360 when `north` is 360).
// - Choice: option buttons that select (aria-pressed); Check submits.
import { caseCueHtml, esc, icon, icons } from './ui.js';
import { renderInline } from '../lib/markdown.js';
import {
  maskForFormat, maskForPattern, maskTemplate, applyMask, caretAfterSlots, slotsBefore, parseFormat,
  formatHint, formatNotYet, displayFor,
} from '../lib/formats.js';

export const MODE_LABEL = { type: 'Type', choice: 'Choice', slider: 'Slider', dial: 'Dial' };
const MODE_ICON = { type: 'keyboard', choice: 'list', slider: 'sliders-horizontal', dial: 'compass' };
const FORMAT_ICON = { time24: 'clock', duration: 'clock', ipv4: 'network', gridref: 'grid-3x3', bits: 'binary', hex: 'hash' };

// True when a question or part needs this widget instead of the plain field.
export function needsField(spec) {
  return !!spec && (spec.answerType === 'text' || spec.answerType === 'number')
    && (!!spec.format || !!spec.mask || (Array.isArray(spec.inputModes) && spec.inputModes.length >= 2));
}

export const modesOf = spec => (Array.isArray(spec?.inputModes) && spec.inputModes.length >= 2 ? spec.inputModes : ['type']);
const pctText = f => `${Math.round(f * 100)}%`;
const multOf = (spec, mode) => (typeof spec?.modeMult?.[mode] === 'number' ? spec.modeMult[mode] : 1);

function maskModel(spec) {
  if (spec.format) return maskForFormat(spec.format);
  if (spec.mask?.pattern) return maskForPattern(spec.mask.pattern);
  return null;
}

// Dial value shown as a three-figure bearing.
const b3 = v => `${String(v).padStart(3, '0')}°`;
const fmtVal = (v, unit) => `${v}${unit || ''}`;
const snap = (v, s) => {
  const k = Math.round((v - s.min) / s.step);
  const x = s.min + k * s.step;
  const dp = Math.max(0, (String(s.step).split('.')[1] || '').length, (String(s.min).split('.')[1] || '').length);
  return Math.min(s.max, Math.max(s.min, Number(x.toFixed(dp))));
};

/*
 * The field's HTML. `o`: { id (safe: [a-z0-9-]), label (HTML), labelClass, inputClass, attrs (safe
 * extra input attributes), enterkey, describedBy (extra ids), level (difficulty label text),
 * guided, partId }.
 */
export function fieldHtml(spec, o) {
  const id = o.id;
  const modes = modesOf(spec);
  const model = maskModel(spec);
  const num = spec.answerType === 'number';
  const hint = spec.format ? formatHint(spec.format) : spec.mask ? `${Array.from(spec.mask.pattern).filter(c => /[_9A]/.test(c)).length} characters, shaped ${spec.mask.pattern}` : '';
  const describe = [model ? `${id}-readas` : '', o.describedBy || ''].filter(Boolean).join(' ');
  const inputmode = model ? model.inputmode : num ? 'decimal' : '';
  const tmpl = model ? maskTemplate(model) : '';
  const long = tmpl.length > 24 ? ' is-xlong' : tmpl.length > 15 ? ' is-long' : '';
  const switchHtml = modes.length > 1
    ? `<div class="answer-mode field-modes" role="group" aria-label="Answer by">${modes.map((m, i) =>
      `<button type="button" class="answer-mode-btn" data-field-mode="${m}" aria-pressed="${i === 0 ? 'true' : 'false'}">${icon(MODE_ICON[m])}<span>${MODE_LABEL[m]}</span></button>`).join('')}</div>`
    : '';
  // Guided runs are never scored, so they show no credit note.
  const notes = o.guided ? '' : modes.filter(m => m !== 'type' && multOf(spec, m) < 1).map(m =>
    `<p class="answer-mode-note" data-mode-note="${m}" hidden>${icon('info')}<span>${MODE_LABEL[m]}: up to ${pctText(multOf(spec, m))} credit${o.level ? ` at ${esc(o.level)}` : ''}</span></p>`).join('');
  const typeInput = `<input id="${id}" class="${o.inputClass || 'answer-input'}${model ? ` mask-input${long}` : ''}" type="text" ${inputmode ? `inputmode="${inputmode}"` : ''}
      enterkeyhint="${o.enterkey || 'go'}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
      placeholder="${model ? '' : num ? 'Type a number' : 'Type your answer'}"${describe ? ` aria-describedby="${describe}"` : ''} ${o.attrs || ''}>`;
  const typePane = `<div class="field-pane" data-pane="type">
      ${o.label ? `<label class="${o.labelClass || 'field-label'}" for="${id}">${o.label}</label>` : ''}
      ${model ? `<div class="mask-wrap${long}"><span class="mask-ghost" aria-hidden="true"><span class="mask-typed"></span><span class="mask-rest">${esc(tmpl)}</span></span>${typeInput}</div>` : typeInput}
      ${model ? `<p class="date-readas field-readas" id="${id}-readas" aria-live="polite" data-hint="${esc(hint)}">${spec.format ? icon(FORMAT_ICON[spec.format.kind] || 'info') : icon('text-cursor-input')}<span class="muted">${esc(hint)}</span></p>` : ''}
    </div>`;
  const panes = modes.filter(m => m !== 'type').map(m => {
    if (m === 'slider') {
      const s = spec.slider;
      return `<div class="field-pane slider-pane" data-pane="slider" hidden>
          ${o.label ? `<label class="${o.labelClass || 'field-label'}" for="${id}-slider">${o.label}</label>` : ''}
          <div class="slider-row">
            <button type="button" class="btn slider-step" data-step="-1" aria-label="Decrease">${icon('minus')}</button>
            <input type="range" class="mode-slider" id="${id}-slider" min="${s.min}" max="${s.max}" step="${s.step}" value="${snap((s.min + s.max) / 2, s)}">
            <button type="button" class="btn slider-step" data-step="1" aria-label="Increase">${icon('plus')}</button>
          </div>
          <p class="slider-value"><span class="muted">Value:</span> <output class="mode-out" for="${id}-slider" id="${id}-slider-out">–</output></p>
        </div>`;
    }
    if (m === 'dial') {
      const ticks = Array.from({ length: 36 }, (_, k) => {
        const a = (k * 10 * Math.PI) / 180;
        const r1 = k % 9 === 0 ? 78 : 84;
        return `<line x1="${(100 + r1 * Math.sin(a)).toFixed(1)}" y1="${(100 - r1 * Math.cos(a)).toFixed(1)}" x2="${(100 + 90 * Math.sin(a)).toFixed(1)}" y2="${(100 - 90 * Math.cos(a)).toFixed(1)}"/>`;
      }).join('');
      return `<div class="field-pane dial-pane" data-pane="dial" hidden>
          ${o.label ? `<p class="${o.labelClass || 'field-label'}" id="${id}-dial-label">${o.label}</p>` : ''}
          <div class="dial-row">
            <svg class="mode-dial" id="${id}-dial" viewBox="0 0 200 200" role="slider" tabindex="0" aria-valuemin="0" aria-valuemax="359" aria-valuenow="0" aria-valuetext="000°, not set"
              aria-label="Bearing dial: arrow keys ±1°, Page Up/Down ±10°"${o.label ? ` aria-describedby="${id}-dial-label"` : ''} focusable="true">
              <circle class="dial-face" cx="100" cy="100" r="92"/>
              <g class="dial-ticks">${ticks}</g>
              <text class="dial-cardinal" x="100" y="36">N</text><text class="dial-cardinal" x="166" y="105">E</text>
              <text class="dial-cardinal" x="100" y="174">S</text><text class="dial-cardinal" x="34" y="105">W</text>
              <g class="dial-needle"><line x1="100" y1="100" x2="100" y2="22"/><circle cx="100" cy="22" r="6"/></g>
              <circle class="dial-hub" cx="100" cy="100" r="5"/>
            </svg>
            <div class="dial-side">
              <p class="slider-value"><span class="muted">Bearing:</span> <output class="mode-out" id="${id}-dial-out">not set</output></p>
              <div class="dial-btns">
                <button type="button" class="btn slider-step" data-dial-step="-10" aria-label="Turn 10° anticlockwise">−10</button>
                <button type="button" class="btn slider-step" data-dial-step="-1" aria-label="Turn 1° anticlockwise">${icon('minus')}</button>
                <button type="button" class="btn slider-step" data-dial-step="1" aria-label="Turn 1° clockwise">${icon('plus')}</button>
                <button type="button" class="btn slider-step" data-dial-step="10" aria-label="Turn 10° clockwise">+10</button>
              </div>
            </div>
          </div>
        </div>`;
    }
    // choice
    const cs = spec.choice?.choices || [];
    return `<div class="field-pane" data-pane="choice" hidden>
        ${o.label ? `<p class="${o.labelClass || 'field-label'}" id="${id}-choice-label">${o.label}</p>` : ''}
        <div class="choices mode-choices" role="group"${o.label ? ` aria-labelledby="${id}-choice-label"` : ' aria-label="Options"'}>${cs.map((c, i) =>
          `<button type="button" class="btn choice mode-choice" data-mi="${i}" aria-pressed="false"><span class="choice-key" aria-hidden="true">${i + 1}</span><span class="choice-text">${renderInline(c)}${caseCueHtml(c, cs)}</span><span class="choice-mark"></span></button>`).join('')}</div>
      </div>`;
  }).join('');
  return `<div class="answer-field" data-field="${id}">${switchHtml}${notes}${typePane}${panes}</div>`;
}

/*
 * Wires a rendered field. `box` = the element holding fieldHtml's output. `o`: { id, mode (initial,
 * must be listed), onChange(), onMode(mode), onSubmit() }.
 * Returns { mode, value(), ready(), setMode(m, {focus}), fill(answer), focus(), lock(),
 * mark(state, answer), markWrong(), canUse(), typedInput(), selectIndex(i), destroy() }.
 */
export function mountField(box, spec, o) {
  const id = o.id;
  const modes = modesOf(spec);
  const model = maskModel(spec);
  const input = box.querySelector(`#${CSS.escape(id)}`);
  const ghost = box.querySelector('.mask-ghost');
  const readas = box.querySelector(`#${CSS.escape(`${id}-readas`)}`);
  const slider = box.querySelector('.mode-slider');
  const sliderOut = box.querySelector(`#${CSS.escape(`${id}-slider-out`)}`);
  const dial = box.querySelector('.mode-dial');
  const dialOut = box.querySelector(`#${CSS.escape(`${id}-dial-out`)}`);
  const touched = { slider: false, dial: false };
  let dialVal = 0;
  let locked = false;
  let mode = modes.includes(o.mode) ? o.mode : modes[0];
  const ctl = { get mode() { return mode; } };
  // A change clears a wrong mark on the field (ruled-out choice options keep theirs).
  const changed = () => { box.querySelectorAll('.answer-input.is-wrong, .field-pane.is-wrong').forEach(el => el.classList.remove('is-wrong', 'is-close')); o.onChange?.(); };

  // ---- type (masked) ----
  function paintGhost(rest) {
    if (!ghost) return;
    ghost.querySelector('.mask-typed').textContent = input.value;
    ghost.querySelector('.mask-rest').textContent = rest;
    // Follow the input's own horizontal scroll, so the template stays under the typed text.
    const t = input.scrollLeft ? `translateX(${-input.scrollLeft}px)` : '';
    for (const el of ghost.children) el.style.transform = t;
  }
  function remask(deleting) {
    if (!model) return;
    const raw = input.value;
    const caret = input.selectionStart ?? raw.length;
    const atEnd = caret >= raw.length;
    const count = slotsBefore(model, raw, caret);
    const r = applyMask(model, raw, { deleting });
    if (r.value !== raw) {
      input.value = r.value;
      const pos = atEnd ? r.value.length : caretAfterSlots(model, r.value, count);
      try { input.setSelectionRange(pos, pos); } catch { /* not focusable yet */ }
    }
    paintGhost(r.rest);
  }
  function parsed() {
    if (!model) return null;
    if (spec.format) return parseFormat(spec.format, input.value);
    const r = applyMask(model, input.value);
    return r.complete && r.value === input.value ? { canon: input.value, read: input.value } : null;
  }
  function syncReadAs() {
    if (!readas) return;
    const v = input.value.trim();
    const p = parsed();
    const hint = readas.dataset.hint || '';
    if (!v) readas.innerHTML = `${icon(spec.format ? FORMAT_ICON[spec.format.kind] || 'info' : 'text-cursor-input')}<span class="muted">${esc(hint)}</span>`;
    else if (p) readas.innerHTML = `${icon('circle-check')}<span>Read as: <strong>${esc(p.read)}</strong></span>`;
    else readas.innerHTML = `${icon('circle-alert')}<span>${esc(spec.format ? formatNotYet(spec.format) : 'Not complete yet')}</span>`;
    readas.classList.toggle('is-invalid', !!v && !p);
    icons();
  }
  if (input && model) {
    let deleting = false;
    input.addEventListener('beforeinput', e => { deleting = /^delete/.test(e.inputType || ''); });
    input.addEventListener('keydown', e => {
      // Backspace just after a separator inside the value removes the character before it.
      if (e.key !== 'Backspace' || e.ctrlKey || e.metaKey || e.altKey) return;
      const p = input.selectionStart, q = input.selectionEnd;
      if (p !== q || !p || p >= input.value.length) return;
      const ch = input.value[p - 1];
      if (model.seps.some(s => s.text.includes(ch)) && ch.trim()) {
        e.preventDefault();
        const count = slotsBefore(model, input.value, p - 1) - 1;
        input.value = input.value.slice(0, p - 2) + input.value.slice(p - 1);
        const r = applyMask(model, input.value, { deleting: true });
        input.value = r.value;
        const pos = caretAfterSlots(model, r.value, count);
        input.setSelectionRange(pos, pos);
        paintGhost(r.rest);
        syncReadAs();
        changed();
      }
    });
    input.addEventListener('paste', e => {
      const text = e.clipboardData?.getData('text') ?? '';
      if (!spec.format) return;
      const p = parseFormat(spec.format, text);
      if (!p) return;
      e.preventDefault();
      input.value = displayFor(model, spec.format, p.canon);
      remask(false);
      syncReadAs();
      changed();
    });
    input.addEventListener('input', () => { remask(deleting); deleting = false; syncReadAs(); changed(); });
    input.addEventListener('scroll', () => paintGhost(ghost?.querySelector('.mask-rest')?.textContent ?? ''));
    input.addEventListener('keyup', () => paintGhost(ghost?.querySelector('.mask-rest')?.textContent ?? ''));
    remask(false);
  } else if (input) {
    input.addEventListener('input', () => changed());
  }

  // ---- slider ----
  function syncSlider() {
    if (!slider) return;
    const v = Number(slider.value);
    const s = spec.slider;
    const text = touched.slider ? fmtVal(v, s.unit) : `${fmtVal(v, s.unit)} (move the slider)`;
    sliderOut.textContent = text;
    slider.setAttribute('aria-valuetext', fmtVal(v, s.unit));
  }
  if (slider) {
    slider.addEventListener('input', () => { touched.slider = true; syncSlider(); changed(); });
    box.querySelectorAll('[data-step]').forEach(b => b.addEventListener('click', () => {
      if (locked) return;
      const s = spec.slider;
      slider.value = String(snap(Number(slider.value) + Number(b.dataset.step) * s.step, s));
      touched.slider = true;
      syncSlider();
      changed();
    }));
    syncSlider();
  }

  // ---- dial ----
  const dialEmit = () => (dialVal === 0 && spec.dial?.north === 360 ? 360 : dialVal);
  function setDial(v, touch = true) {
    dialVal = ((Math.round(v) % 360) + 360) % 360;
    if (touch) touched.dial = true;
    const needle = dial?.querySelector('.dial-needle');
    if (needle) needle.setAttribute('transform', `rotate(${dialVal} 100 100)`);
    const shown = b3(dialEmit());
    if (dial) {
      dial.setAttribute('aria-valuenow', String(dialVal));
      dial.setAttribute('aria-valuetext', touched.dial ? shown : `${shown}, not set`);
    }
    if (dialOut) dialOut.textContent = touched.dial ? shown : 'not set';
  }
  if (dial) {
    const angleAt = e => {
      const r = dial.getBoundingClientRect();
      const x = e.clientX - (r.left + r.width / 2);
      const y = e.clientY - (r.top + r.height / 2);
      return (Math.atan2(x, -y) * 180) / Math.PI;
    };
    let dragging = false;
    dial.addEventListener('pointerdown', e => {
      if (locked) return;
      dragging = true;
      try { dial.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      dial.focus({ preventScroll: true });
      setDial(angleAt(e));
      changed();
      e.preventDefault();
    });
    dial.addEventListener('pointermove', e => { if (dragging && !locked) { setDial(angleAt(e)); changed(); } });
    const stop = () => { dragging = false; };
    dial.addEventListener('pointerup', stop);
    dial.addEventListener('pointercancel', stop);
    dial.addEventListener('keydown', e => {
      if (locked) return;
      const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
      if (step !== undefined) { e.preventDefault(); setDial(dialVal + step); changed(); }
      else if (e.key === 'Home') { e.preventDefault(); setDial(0); changed(); }
      else if (e.key === 'End') { e.preventDefault(); setDial(359); changed(); }
    });
    box.querySelectorAll('[data-dial-step]').forEach(b => b.addEventListener('click', () => {
      if (locked) return;
      setDial(dialVal + Number(b.dataset.dialStep));
      changed();
    }));
    setDial(0, false);
  }

  // ---- choice ----
  const choiceBtns = () => [...box.querySelectorAll('.mode-choice')];
  function selectBtn(b) {
    if (locked || !b || b.disabled) return;
    choiceBtns().forEach(x => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
    changed();
  }
  choiceBtns().forEach(b => b.addEventListener('click', () => selectBtn(b)));
  const picked = () => choiceBtns().find(b => b.getAttribute('aria-pressed') === 'true' && !b.disabled) || null;

  // ---- mode switch ----
  function setMode(m, { focus = false } = {}) {
    if (!modes.includes(m)) return;
    mode = m;
    box.querySelectorAll('[data-field-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.fieldMode === m ? 'true' : 'false'));
    box.querySelectorAll('[data-pane]').forEach(p => { p.hidden = p.dataset.pane !== m; });
    box.querySelectorAll('[data-mode-note]').forEach(n => { n.hidden = n.dataset.modeNote !== m; });
    if (focus) ctl.focus();
    o.onChange?.();
  }
  box.querySelectorAll('[data-field-mode]').forEach(b => b.addEventListener('click', () => {
    if (locked) return;
    setMode(b.dataset.fieldMode);
    o.onMode?.(mode);
  }));
  if (model) syncReadAs();
  setMode(mode);

  Object.assign(ctl, {
    setMode,
    value() {
      if (mode === 'slider') return slider ? String(Number(slider.value)) : '';
      if (mode === 'dial') return String(dialEmit());
      if (mode === 'choice') { const b = picked(); return b ? String(spec.choice.choices[+b.dataset.mi]) : ''; }
      return input?.value ?? '';
    },
    ready() {
      if (mode === 'slider') return touched.slider;
      if (mode === 'dial') return touched.dial;
      if (mode === 'choice') return !!picked();
      if (model) return !!parsed();
      return String(input?.value ?? '').trim() !== '';
    },
    // The calculator's Use fills only a plain typed field (no format or mask).
    canUse: () => mode === 'type' && !model && !locked,
    useNote: () => (mode === 'slider' ? 'Use fills typed answers. For this question, set the slider.'
      : mode === 'dial' ? 'Use fills typed answers. For this question, turn the dial.'
      : mode === 'choice' ? 'Use fills typed answers. For this question, pick an option.'
      : model ? 'Use fills plain typed answers. For this question, type the value in its format.' : ''),
    typedInput: () => input,
    focus() {
      if (mode === 'slider') slider?.focus();
      else if (mode === 'dial') dial?.focus();
      else if (mode === 'choice') (picked() || choiceBtns().find(b => !b.disabled))?.focus();
      else input?.focus();
    },
    selectIndex(i) {
      if (mode !== 'choice') return false;
      const b = choiceBtns()[i];
      if (!b || b.disabled) return false;
      selectBtn(b);
      b.focus({ preventScroll: true });
      return true;
    },
    // Show solution: the answer in the current mode (typed in its format, slider/dial set, option picked).
    fill(answer) {
      const a = String(answer ?? '');
      if (mode === 'slider' && slider) { slider.value = a; touched.slider = true; syncSlider(); }
      else if (mode === 'dial' && dial) setDial(Number(a) % 360);
      else if (mode === 'choice') { const b = choiceBtns().find(x => spec.choice.choices[+x.dataset.mi] === a); if (b) { b.disabled = false; choiceBtns().forEach(x => x.setAttribute('aria-pressed', x === b ? 'true' : 'false')); } }
      else if (input) {
        input.value = model && spec.format ? displayFor(model, spec.format, a) : a;
        if (model) { remask(false); syncReadAs(); }
      }
    },
    lock() {
      locked = true;
      box.querySelectorAll('input, button').forEach(el => { el.disabled = true; });
      if (dial) { dial.setAttribute('aria-disabled', 'true'); dial.classList.add('is-locked'); }
    },
    // After Check: icon + state on the control in use. `state` correct | close | wrong.
    mark(state, answer) {
      const cls = state === 'correct' ? 'is-correct' : state === 'close' ? 'is-close' : 'is-wrong';
      if (mode === 'choice') {
        box.querySelector('.mode-choices')?.classList.add('is-answered');
        choiceBtns().forEach(b => {
          const c = spec.choice.choices[+b.dataset.mi];
          const m = b.querySelector('.choice-mark');
          if (String(c) === String(answer)) {
            b.classList.add('is-correct');
            if (m) m.innerHTML = `${icon('circle-check')}<span class="sr-only">Correct answer</span>`;
          } else if (b.getAttribute('aria-pressed') === 'true') {
            b.classList.add('is-wrong');
            if (m) m.innerHTML = `${icon('circle-x')}<span class="sr-only">Your answer, incorrect</span>`;
          }
        });
        icons();
      } else if (mode === 'slider') box.querySelector('.slider-pane')?.classList.add(cls);
      else if (mode === 'dial') box.querySelector('.dial-pane')?.classList.add(cls);
      else input?.classList.add(cls);
    },
    // Guided: a wrong try. Choice: that option is ruled out and the selection clears.
    markWrong(close = false) {
      if (mode === 'choice') {
        const b = picked();
        if (b) {
          b.classList.add('is-wrong');
          const m = b.querySelector('.choice-mark');
          if (m) m.innerHTML = `${icon('circle-x')}<span class="sr-only">Not correct</span>`;
          b.setAttribute('aria-pressed', 'false');
          b.disabled = true;
          icons();
        }
      } else if (mode === 'slider') box.querySelector('.slider-pane')?.classList.add('is-wrong');
      else if (mode === 'dial') box.querySelector('.dial-pane')?.classList.add('is-wrong');
      else { input?.classList.add('is-wrong'); input?.classList.toggle('is-close', !!close); }
    },
    revealed() {
      const pane = box.querySelector(`[data-pane="${mode}"]`);
      pane?.classList.remove('is-wrong');
      pane?.classList.add('is-revealed');
      input?.classList.remove('is-wrong');
    },
  });
  return ctl;
}
