"""Recette en ligne dans un AIOS jetable. Après publication, ajouter --catalogue."""
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import socket
import subprocess as sp
import sys
import tempfile
import time
import traceback
from urllib.request import build_opener, ProxyHandler, Request

PLUGIN = Path(__file__).resolve().parents[1]
RC = '4e758ef9783cf6f3b5fa013b35f5457a1aa646de'
WIN = os.name == 'nt'
ENV = dict(os.environ, PYTHONUTF8='1', GIT_TERMINAL_PROMPT='0')
ENV.pop('PORT', None)
PY = (sys.executable, '-B', '-X', 'utf8')


def run(cwd, *args, data=None, fail=False):
    p = sp.run(args, cwd=cwd, capture_output=True, timeout=150, env=ENV,
               input=data, encoding='utf8', errors='replace')
    if bool(p.returncode) != fail:
        raise RuntimeError(f'{args} ({p.returncode})\n{p.stdout[-1800:]}\n{p.stderr[-1200:]}')
    return p.stdout + p.stderr


def ports():
    with socket.socket() as a, socket.socket() as b:
        for s in (a, b):
            s.bind(('127.0.0.1', 0))
        return a.getsockname()[1], b.getsockname()[1]


@contextmanager
def interface(root, port, *, initial=False):
    url = f'http://127.0.0.1:{port}'
    opener = build_opener(ProxyHandler({}))

    def api(route='/local/clients', data=None):
        req = Request(url + route, json.dumps(data).encode() if data else None,
                      headers={'Origin': url, 'Content-Type': 'application/json'})
        with opener.open(req, timeout=15) as res:
            return json.load(res)

    log = root.parent / 'interface.log'
    with log.open('wb') as stream:
        proc = sp.Popen(['node', 'plugins/interface/server.js'], cwd=root, env=ENV,
                        start_new_session=not WIN, stdout=stream, stderr=sp.STDOUT)
        try:
            for _ in range(100):
                if proc.poll() is not None:
                    raise RuntimeError('Interface arrêtée')
                try:
                    health = api('/api/health')
                    break
                except OSError:
                    time.sleep(.2)
            else:
                raise TimeoutError('Interface')
            assert Path(health['kit']) == root / 'plugins/interface'
            if initial:
                yield api
                return
            with opener.open(url + '/plugins/clients/', timeout=10) as res:
                assert b'Clients ' + (root / 'plugins/clients/VERSION').read_bytes().strip() in res.read().replace(' · '.encode(), b' ')
            ids = {s['id'] for s in api('/local/competences')['skills']}
            assert {'creer-client', 'suivi-client'} <= ids
            yield api
        except Exception:
            print(log.read_text(encoding='utf8', errors='replace')[-1000:])
            raise
        finally:
            if proc.poll() is None:
                if WIN:
                    run(root, 'taskkill', '/pid', str(proc.pid), '/T', '/F')
                else:
                    os.killpg(proc.pid, signal.SIGTERM)
                proc.wait(timeout=15)


def fingerprint(root):
    # Les extensions de métadonnées et les index générés sont locaux au workspace.
    files = [root / 'systeme/doctrine.md', root / 'systeme/contrat.json']
    for folder in ('systeme/scripts', 'plugins/interface', 'skills'):
        for file in (root / folder).rglob('*'):
            rel = file.relative_to(root)
            # Données produites par refresh/*.mjs à chaque actualisation.
            if folder == 'plugins/interface' and file.relative_to(root / folder).as_posix() in {
                'assets/home-orb-mini.js', 'brain/_icons.js', 'brain/snapshot-expansions.js',
                'brain/snapshot.js', 'data/arms-usage.js', 'data/snapshot.js',
            }:
                continue
            if rel.parts[0] == 'skills' and (rel.parts[1] in ('creer-client', 'suivi-client') or rel.name == '_index.md'):
                continue
            if '__pycache__' not in rel.parts and file.is_file() and (folder != 'plugins/interface' or file.suffix in ('.js', '.cjs', '.mjs', '.css', '.py')):
                files.append(file)
    result = {f.relative_to(root): hashlib.sha256(f.read_bytes()).digest() for f in files}
    result['base'] = (root / 'systeme/metadonnees.md').read_bytes().split(b'## Ce workspace')[0]
    return result


def test(tmp, catalogue):
    root, old = tmp / 'aios', tmp / 'rc'
    run(tmp, 'git', 'clone', '-q', 'https://github.com/thomrichard/aios-V2.git', root)
    if WIN:
        bash = Path(shutil.which('git')).parent.parent / 'bin/bash.exe'
        run(root, bash, 'systeme/scripts/liens.sh')
    cfg = root / 'systeme/interface/os-config.json'
    port, brain = ports()
    config = dict(json.loads(cfg.read_bytes()), port=port, brainPort=brain)
    cfg.write_text(json.dumps(config), encoding='utf8')
    plugins = (*PY, 'systeme/scripts/plugins.py')
    run(root, *plugins, 'telecharger', 'interface')
    run(root, *PY, 'systeme/scripts/verifier.py')
    print('AIOS et Interface OK', run(root, 'git', 'rev-parse', '--short', 'HEAD').strip())

    # Interface crée six fichiers locaux au premier démarrage, avant Clients.
    with interface(root, port, initial=True) as api:
        assert 'suivi-client' not in {s['id'] for s in api('/local/competences')['skills']}
    base = fingerprint(root)

    def install(action, *args, source=PLUGIN, fail=False):
        result = run(root, *PY, '-I', source / 'installer.py', action, '--root', root, *args, fail=fail)
        if not fail:
            print(result.strip())
        actual = fingerprint(root)
        assert actual == base, [str(k) for k in set(actual) | set(base) if actual.get(k) != base.get(k)]
        return result

    def snapshot(out):
        return re.search(r'Sauvegarde .*?([0-9a-f]{32})', out)[1]

    def skill(script, payload, *args):
        return json.loads(run(root, 'node', 'plugins/clients/skills/' + script + '.js',
                              *args, data=json.dumps(payload)))

    def check(version):
        assert version in install('verifier')
        assert 'clients' in run(root, *plugins, 'liste')
        run(root, *PY, 'systeme/scripts/index.py', '--check')
        run(root, *PY, 'systeme/scripts/verifier.py')

    create = 'creer-client/scripts/client'
    follow = 'suivi-client/scripts/suivi'
    opts = ('--domaine', 'operations')
    install('diagnostic', *opts)
    install('installer', '--domaine', 'inexistant', fail=True)
    if catalogue:
        file = root / 'plugins/catalogue.json'
        cat = json.loads(file.read_bytes())
        assert not any(c['nom'] == 'clients' for c in cat['plugins'])
        cat['plugins'].append(json.loads((PLUGIN / 'README.md').read_text(encoding='utf8').split('```json')[1].split('```')[0]))
        file.write_text(json.dumps(cat), encoding='utf8')
        print(run(root, *plugins, 'telecharger', 'clients').strip())
        install('installer', *opts, source=root / 'plugins/clients')
        check('0.1.0 ')
    else:
        run(tmp, 'git', 'clone', '-q', 'https://github.com/Synoctia/aios-plugin-clients.git', old)
        run(old, 'git', 'checkout', '-q', RC)
        install('installer', *opts, source=old)
        check('0.1.0-rc.3')
    with interface(root, port) as api:
        assert api()['rows'] == []
        assert 'Interface' in install('retirer', fail=True)
        client = dict(nom='Épicerie du test', affaire='Conseil', etape='Devis envoyé', montant='1234,56')
        key = skill(create, client, 'apercu')['empreinte']
        assert not api()['rows']
        skill(create, client, 'creer', key)
        before = api()['rows']
        assert before[0]['amount'] == 123456 and before[0]['name'] == client['nom']
        assert skill(create, client, 'apercu')['doublon']
        print('Interface, skills, création et doublon OK')
    if not catalogue:
        ref = snapshot(install('maj'))
        check('0.1.0 ')
    with interface(root, port) as api:
        assert api()['rows'] == before
        update = dict(id=before[0]['id'], etape='Devis accepté', note='Accord reçu')
        key = skill(follow, update, 'apercu')['empreinte']
        skill(follow, update, 'appliquer', key)
        after = api()
        assert after['rows'][0]['stage'] == update['etape']
        restore = '/local/clients/restaurer'
        payload = dict(base=after['base'], backup=dict(format='clients-v2', rows=before))
        assert api(restore, payload)['count'] == 1 and api()['rows'] == after['rows']
        assert api(restore, dict(payload, confirm=True))['ok']
        assert api()['rows'] == before
        assert api(restore, dict(base=api()['base'], previous=True, confirm=True))['ok']
        assert api()['rows'] == after['rows']
        print('Suivi, restauration JSON et annulation OK')
    if not catalogue:
        install('restaurer', '--sauvegarde', ref)
        check('0.1.0-rc.3')
        with interface(root, port) as api:
            assert api()['rows'] == after['rows']
        install('maj')
    ref = snapshot(install('retirer'))
    assert not (root / 'plugins/clients').exists()
    assert not (root / 'skills/suivi-client/SKILL.md').exists()
    run(root, *PY, 'systeme/scripts/verifier.py')
    install('restaurer', '--sauvegarde', ref)
    check('0.1.0 ')
    with interface(root, port) as api:
        assert api()['rows'] == after['rows']
    assert fingerprint(root) == base
    print('Socle et code Interface inchangés')
    print('Retrait, réactivation et conservation des fiches OK')


if __name__ == '__main__':
    try:
        if not __debug__:
            raise RuntimeError('Lancer sans optimisation Python')
        print(run(PLUGIN, 'node', 'tests/clients-registre.test.js')[-300:])
        with tempfile.TemporaryDirectory(prefix='crm-') as name:
            test(Path(name).resolve(), '--catalogue' in sys.argv)
        print('Recette OK')
    except Exception:
        traceback.print_exc(file=sys.stdout)
        sys.exit(1)
