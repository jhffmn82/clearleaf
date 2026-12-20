"""Compare application code directly with a supplied ThreadAtlas source notebook, offline."""
import argparse
import hashlib
import json
from pathlib import Path
import ast

root = Path(__file__).resolve().parents[1] / 'backend' / 'threadatlas'
manifest = json.loads((root / 'upstream.json').read_text(encoding='utf8'))
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('notebook', type=Path, help='Path to threadatlas-document-ingestor.ipynb')
args = parser.parse_args()
raw = args.notebook.read_bytes()
cells = json.loads(raw)['cells']
source = (root / 'ingestor.py').read_text(encoding='utf8')
upstream = '\n\n\n'.join(''.join(cells[i]['source'])[a:b] for i, a, b in manifest['spans'])
if source[source.index('# Block 1:'):].rstrip('\n') != upstream:
    raise SystemExit('A selected source block differs')
original = {f.name: ast.get_source_segment(txt, f) for i in {s[0] for s in manifest['spans']}
            for txt in [''.join(cells[i]['source'])] for f in ast.parse(txt).body
            if isinstance(f, (ast.FunctionDef, ast.ClassDef))}
lines = source.splitlines()
actual = {f.name: '\n'.join(lines[f.lineno-1:f.end_lineno]) for f in ast.parse(source).body
          if isinstance(f, (ast.FunctionDef, ast.ClassDef))}
for name, body in actual.items():
    if body.rstrip() != original[name].rstrip():
        raise SystemExit(f'Function {name} differs')
required = {'ingest', 'derive_unit', 'unit_entities', 'unit_facts', 'unit_cells', 'locate', 'reconcile',
            'judge', 'fold_document', 'adjudicate', 'verify', 'corrections_of', 'write_package'}
if not required <= actual.keys():
    raise SystemExit('Required function missing')
blob = hashlib.sha1(f'blob {len(raw)}\0'.encode() + raw).hexdigest()
if blob != manifest['blob']:
    raise SystemExit('Notebook differs from the pinned Git blob')
print(json.dumps(dict(sourceNotebookBlob=blob, pinnedBlob=manifest['blob'], exactNotebook=blob == manifest['blob'],
                      allSelectedSpansIdentical=True, definitionsVerified=len(actual),
                      spans=len(manifest['spans']), functions=sorted(actual)), indent=2))
