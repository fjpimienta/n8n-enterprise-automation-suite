#!/usr/bin/env python3
"""Build and check the complete JSON that replaces "v4/Public Booking Engine (B2C)" in n8n.

    build_import.py build REPO.json BEFORE.json NEW.json   production export + repository changes -> file to import
    build_import.py check NEW.json AFTER.json              export downloaded after publishing == file imported

The repository copy is sanitized. Credentials, webhook ids, settings and the bank details of the e-mail always come from
the production export. No value of a node is ever printed: only node names and field names.
"""
import json
import os
import re
import sys

EMAIL_NODE = 'Send Email'
SUMMARY = re.compile(r'\n  <!-- booking-summary -->.*?<!-- /booking-summary -->', re.S)
EMAIL_ONLY_IN_PRODUCTION = ('html', 'fromEmail')
CHECKED = ('type', 'parameters', 'credentials', 'typeVersion', 'alwaysOutputData', 'onError', 'disabled')


def load(path):
    with open(os.path.expanduser(path), encoding='utf-8') as f:
        return json.load(f)


def by_name(workflow):
    nodes = {n['name']: n for n in workflow['nodes']}
    if len(nodes) != len(workflow['nodes']):
        sys.exit('ALTO: hay nodos repetidos. Vacía el lienzo antes de importar.')
    return nodes


def with_summary(html, summary):
    """Insert the booking summary after the first paragraph, replacing a previous one."""
    html = SUMMARY.sub('', html)
    if '</p>' not in html:
        sys.exit('ALTO: el correo de producción no tiene el formato esperado.')
    head, tail = html.split('</p>', 1)
    return head + '</p>' + summary + tail


def build(repo_path, before_path, new_path):
    repo, workflow = load(repo_path), load(before_path)
    source, target = by_name(repo), by_name(workflow)
    if source.keys() != target.keys():
        sys.exit(f'ALTO: los nodos no son los mismos: {sorted(source.keys() ^ target.keys())}')
    if repo['connections'] != workflow['connections']:
        sys.exit('ALTO: las conexiones de producción no son las del repositorio.')
    changed = []
    for name, node in target.items():
        params = json.loads(json.dumps(source[name]['parameters']))
        if name == EMAIL_NODE:
            summary = SUMMARY.search(params['html'])
            if not summary:
                sys.exit('ALTO: el repositorio no trae el resumen del correo.')
            for key in EMAIL_ONLY_IN_PRODUCTION:
                params[key] = node['parameters'][key]
            params['html'] = with_summary(params['html'], summary.group(0))
        if node['parameters'] != params:
            node['parameters'] = params
            changed.append(name)
    fd = os.open(os.path.expanduser(new_path), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        json.dump(workflow, f, ensure_ascii=False, indent=2)
    print(f'Listo: {len(target)} nodos. Cambian: {", ".join(sorted(changed)) or "ninguno"}')


def check(new_path, after_path):
    new, after = load(new_path), load(after_path)
    a, b = by_name(new), by_name(after)
    wrong = [f'nodo de más o de menos: {name}' for name in sorted(a.keys() ^ b.keys())]
    wrong += [f'{name}: cambia {key}' for name in sorted(a.keys() & b.keys()) for key in CHECKED
              if (a[name].get(key) or None) != (b[name].get(key) or None)]
    if new['connections'] != after['connections']:
        wrong.append('cambian las conexiones')
    if (new.get('settings') or {}).get('errorWorkflow') != (after.get('settings') or {}).get('errorWorkflow'):
        wrong.append('cambia el flujo de errores')
    print('\n'.join(wrong) or 'TODO BIEN')
    return 1 if wrong else 0


if __name__ == '__main__':
    if len(sys.argv) == 5 and sys.argv[1] == 'build':
        build(*sys.argv[2:])
    elif len(sys.argv) == 4 and sys.argv[1] == 'check':
        sys.exit(check(*sys.argv[2:]))
    else:
        sys.exit(__doc__)
