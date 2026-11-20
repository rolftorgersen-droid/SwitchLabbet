"""Bygger dist/ från src/: index.html (allt i en fil), version.json och ikonen. Kör: python3 build.py"""
import datetime, json, re, shutil, pathlib
root = pathlib.Path(__file__).parent
version = (root / 'VERSION').read_text().strip()

# Versionsnoteringar från CHANGELOG.md (översta avsnittet ska vara samma version som VERSION)
log = (root / 'CHANGELOG.md').read_text(encoding='utf-8')
m = re.search(r'^## (\S+)(?: – (\S+))?\n(.*?)(?=^## |\Z)', log, re.M | re.S)
if not m or m.group(1) != version:
    raise SystemExit(f'Översta versionen i CHANGELOG.md ({m.group(1) if m else "?"}) är inte samma som VERSION ({version}).')
notes = '\n'.join(l[2:] for l in m.group(3).splitlines() if l.startswith('- '))

def js(name):
    return re.sub(r"\nif\(typeof module[^\n]*\n?", "\n", (root / 'src' / name).read_text(encoding='utf-8'))
html = (root / 'src' / 'shell.html').read_text(encoding='utf-8')
html = html.replace('/*CSS*/', (root / 'src' / 'style.css').read_text(encoding='utf-8'))
html = html.replace('/*JS*/', js('engine.js') + js('labs.js') + js('ui.js'))
html = html.replace('{{VERSION}}', version)

out = root / 'dist'
out.mkdir(exist_ok=True)
(out / 'index.html').write_text(html, encoding='utf-8')
page = 'https://rolfit.se/program/switchlabbet/'
manifest = {'version': version, 'url': page, 'notes': notes, 'page': page, 'date': m.group(2) or datetime.date.today().isoformat()}
(out / 'version.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
shutil.copyfile(root / 'deploy' / 'switchlabbet-icon.png', out / 'switchlabbet-icon.png')
print(f'Byggde dist/ (version {version}, index.html {len(html)//1024} kB)')
