#!/usr/bin/env python3
"""Build dist/raven.html: the whole app in ONE file (easy to upload from a phone).
Modules are embedded as strings, turned into blob URLs and wired up with an import map at startup."""
import json, re, base64, pathlib
R = pathlib.Path(__file__).resolve().parent.parent
mods = {}
for p in sorted((R / 'js').glob('*.js')):
    src = p.read_text()
    src = re.sub(r"from '\./([\w-]+)\.js'", r"from 'raven/\1'", src)
    mods['raven/' + p.stem] = src
mods['three'] = (R / 'vendor/three/three.module.js').read_text()
for n in ['OrbitControls', 'TransformControls']:
    mods[f'three/addons/controls/{n}.js'] = (R / f'vendor/three/addons/controls/{n}.js').read_text()
css = (R / 'style.css').read_text()
jszip = (R / 'vendor/jszip.min.js').read_text().replace('</script', '<\\/script')
icon = 'data:image/png;base64,' + base64.b64encode((R / 'icons/icon-192.png').read_bytes()).decode()
icon512 = 'data:image/png;base64,' + base64.b64encode((R / 'icons/icon-512.png').read_bytes()).decode()
man = json.loads((R / 'manifest.webmanifest').read_text())
man['icons'] = [{'src': icon, 'sizes': '192x192', 'type': 'image/png'}, {'src': icon512, 'sizes': '512x512', 'type': 'image/png'}]
man['start_url'] = '.'
man_url = 'data:application/manifest+json;base64,' + base64.b64encode(json.dumps(man).encode()).decode()
blob = json.dumps(mods).replace('</', '<\\/')
html = f"""<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#121418">
<title>RAVEN Studio</title>
<link rel="manifest" href="{man_url}">
<link rel="icon" href="{icon}"><link rel="apple-touch-icon" href="{icon}">
<style>{css}</style>
<script>{jszip}</script>
</head><body>
<div id="app"><div class="pad muted">Loading RAVEN…</div></div>
<script>
window.RAVEN_SINGLE = true;
window.addEventListener('error', e => {{ const a = document.getElementById('app'); if (a && /Loading RAVEN/.test(a.textContent)) a.innerHTML = '<div class="pad">RAVEN could not start: ' + (e.message || e) + '</div>'; }});
(function () {{
  const SRC = {blob};
  const map = {{}};
  for (const k in SRC) map[k] = URL.createObjectURL(new Blob([SRC[k]], {{ type: 'text/javascript' }}));
  const im = document.createElement('script'); im.type = 'importmap'; im.textContent = JSON.stringify({{ imports: map }});
  document.head.appendChild(im);
  const s = document.createElement('script'); s.type = 'module'; s.src = map['raven/app'];
  document.body.appendChild(s);
}})();
</script>
</body></html>"""
(R / 'dist').mkdir(exist_ok=True)
(R / 'dist/index.html').write_text(html)
print('dist/index.html', len(html) // 1024, 'KB')
