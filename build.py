"""Bygger dist/index.html från src/. Kör: python3 build.py"""
import re, pathlib
root = pathlib.Path(__file__).parent
version = (root / 'VERSION').read_text().strip()
def js(name):
    return re.sub(r"\nif\(typeof module[^\n]*\n?", "\n", (root / 'src' / name).read_text(encoding='utf-8'))
html = (root / 'src' / 'shell.html').read_text(encoding='utf-8')
html = html.replace('/*CSS*/', (root / 'src' / 'style.css').read_text(encoding='utf-8'))
html = html.replace('/*JS*/', js('engine.js') + js('labs.js') + js('ui.js'))
html = html.replace('{{VERSION}}', version)
out = root / 'dist' / 'index.html'
out.parent.mkdir(exist_ok=True)
out.write_text(html, encoding='utf-8')
print(f'Byggde {out} (version {version}, {len(html)//1024} kB)')
