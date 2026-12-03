// Tiny DOM helpers and form controls.
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') el[k] = v;
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
export const $ = (s, r = document) => r.querySelector(s);

const r2 = v => Math.round(v * 100) / 100;

export function num(label, val, on, o = {}) {
  const i = h('input', { type: 'number', step: o.step ?? 0.1, min: o.min, max: o.max, value: r2(val ?? 0), disabled: o.disabled, inputmode: 'decimal' });
  i.addEventListener('change', () => { const v = parseFloat(i.value); if (!isNaN(v)) on(v); });
  return h('label', { class: 'fld' + (o.wide ? ' wide' : '') }, h('span', {}, label), i);
}
export function slider(label, val, on, o = {}) {
  const out = h('em', {}, o.fmt ? o.fmt(val) : r2(val));
  const i = h('input', { type: 'range', min: o.min ?? 0, max: o.max ?? 1, step: o.step ?? 0.01, value: val ?? 0, disabled: o.disabled });
  i.addEventListener('input', () => { const v = parseFloat(i.value); out.textContent = o.fmt ? o.fmt(v) : r2(v); on(v, false); });
  i.addEventListener('change', () => on(parseFloat(i.value), true));
  return h('label', { class: 'fld wide slider' }, h('span', {}, label, out), i);
}
export function sel(label, val, options, on, o = {}) {
  const opts = Array.isArray(options) ? options : Object.entries(options).map(([k, v]) => [k, typeof v === 'string' ? v : v.name]);
  const s = h('select', { disabled: o.disabled }, opts.map(([v, t]) => h('option', { value: v, selected: String(v) === String(val ?? '') }, t)));
  s.addEventListener('change', () => on(s.value));
  return h('label', { class: 'fld' + (o.wide ? ' wide' : '') }, label ? h('span', {}, label) : null, s);
}
export function txt(label, val, on, o = {}) {
  const i = o.area ? h('textarea', { rows: o.rows || 3, placeholder: o.ph || '', disabled: o.disabled }) : h('input', { type: 'text', placeholder: o.ph || '', disabled: o.disabled });
  i.value = val ?? '';
  i.addEventListener('change', () => on(i.value));
  return h('label', { class: 'fld' + (o.wide !== false ? ' wide' : '') }, label ? h('span', {}, label) : null, i);
}
export function chk(label, val, on, o = {}) {
  const i = h('input', { type: 'checkbox', checked: !!val, disabled: o.disabled });
  i.addEventListener('change', () => on(i.checked));
  return h('label', { class: 'chk' }, i, h('span', {}, label));
}
export function color(label, val, on, o = {}) {
  const i = h('input', { type: 'color', value: val || '#888888', disabled: o.disabled });
  i.addEventListener('change', () => on(i.value));
  return h('label', { class: 'fld' }, h('span', {}, label), i);
}
export function btn(label, on, cls = '', o = {}) { return h('button', { class: 'btn ' + cls, onclick: on, disabled: o.disabled, title: o.title }, label); }
export function row(...k) { return h('div', { class: 'row' }, ...k); }
export function section(title, ...k) { return h('section', { class: 'sec' }, title ? h('h3', {}, title) : null, ...k); }

export function toast(msg, kind = '') {
  const t = h('div', { class: 'toast ' + kind }, msg);
  document.body.append(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 400); }, kind === 'err' ? 6000 : 2600);
}

export function modal(title, body, actions = []) {
  return new Promise(res => {
    const close = v => { bg.remove(); res(v); };
    const bg = h('div', { class: 'modal-bg', onclick: e => { if (e.target === bg) close(null); } },
      h('div', { class: 'modal' }, h('h2', {}, title), body,
        h('div', { class: 'row end' }, ...actions.map(([l, v, c]) => btn(l, () => close(typeof v === 'function' ? v() : v), c)), btn('Close', () => close(null), 'ghost'))));
    document.body.append(bg);
  });
}

export function pickFiles(accept = 'image/*', multiple = true) {
  return new Promise(res => {
    // Android Chrome can drop the change event of a file input that is not in the page, so attach it.
    const i = h('input', { type: 'file', accept, style: 'position:fixed;left:-9999px;opacity:0' });
    if (multiple) i.multiple = true;
    document.body.append(i);
    let done = false;
    const finish = files => { if (done) return; done = true; i.remove(); res(files); };
    i.addEventListener('change', () => finish([...(i.files || [])]));
    i.addEventListener('cancel', () => finish([]));
    i.click();
  });
}
