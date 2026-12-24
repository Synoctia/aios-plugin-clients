"""Recette en ligne dans un AIOS jetable. Après publication, ajouter --catalogue."""
from contextlib import contextmanager
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import stat
import socket
import subprocess as sp
import sys
import tempfile
import time
import traceback
from urllib.request import build_opener, ProxyHandler, Request

PLUGIN = Path(__file__).resolve().parents[1]
SKILLS = ('creer-client', 'suivi-client')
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
                version = (root / 'plugins/clients/VERSION').read_text().strip()
                html = res.read().decode()
                if version in ('0.1.0', '0.2.0'):
                    assert 'Clients · ' + version in html
                else:
                    assert 'id="plugin-version"' in html and api()['version'] == version
            ids = {s['id'] for s in api('/local/competences')['skills']}
            # Interface 1.2.1 peut ignorer les liens de dossiers dans son onglet Skills.
            print('Skills visibles dans Interface', sorted(ids.intersection(SKILLS)))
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


def test_pdfs(root, port, api):
    from playwright.sync_api import expect, sync_playwright
    url = f'http://127.0.0.1:{port}'
    quote = 'domaines/operations/Devis été.PDF'
    bill = 'outbox/Facture 01.pdf'
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page()
        page.set_default_timeout(8000)
        for path in (quote, bill):
            page.set_content('<p>' + path + '</p>')
            page.pdf(path=str(root / path))
        page.goto(url + '/plugins/clients/')
        expect(page.locator('.plugin-title #plugin-version')).to_have_text(
            'v' + (root / 'plugins/clients/VERSION').read_text().strip())
        name = api()['rows'][0]['name']
        page.get_by_text(name, exact=True).first.click()
        page.click('#quote summary')
        page.select_option('select[name=pdf]', quote)
        page.click('#billing > summary')
        page.click('#new-bill')
        page.fill('[data-b=total]', '120')
        page.select_option('[data-b=pdf]', bill)
        for selector, path in [('#quote-link a', quote), ('.pdf-link a', bill)]:
            link = page.locator(selector).get_attribute('href')
            response = page.request.get(url + link)
            assert response.ok and response.headers['content-type'] == 'application/pdf'
            assert response.body() == (root / path).read_bytes()
        page.click('#save')
        expect(page.locator('#detail')).not_to_be_visible()
        saved = api()['rows'][0]
        assert saved['pdf'] == quote and saved['bills'][0]['pdf'] == bill
        (root / quote).rename(root / 'domaines/operations/nouveau.pdf')
        page.reload()
        page.get_by_text(name, exact=True).first.click()
        expect(page.locator('select[name=pdf] option:checked')).to_have_text('À vérifier · ' + quote)
        expect(page.locator('[data-b=pdf]')).to_have_value(bill)
        browser.close()
    print('Devis et facture sélectionnés, ouverts et enregistrés. Lien manquant conservé.')


def test(tmp, catalogue, previous, browser):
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
    if catalogue or previous != '0.1.0':
        run(root, *plugins, 'telecharger', 'interface')
    else:
        # Le plugin 0.1.0 exige la version d’Interface de sa publication.
        run(root, *PY, '-c', "import runpy; p=runpy.run_path('systeme/scripts/plugins.py'); "
            "p['poser'](p['catalogue']()['interface'], '1.2.1')")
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
        path = 'skills/' + script + '.js'
        if legacy:
            path = 'plugins/clients/' + path
        return json.loads(run(root, 'node', path,
                              *args, data=json.dumps(payload)))

    def check(version):
        assert version in install('verifier', source=old if legacy else PLUGIN)
        for name in SKILLS:
            entry = root / 'skills' / name
            target = root / 'plugins/clients/skills' / name
            if legacy:
                assert entry.resolve() == entry
            else:
                if WIN:
                    assert entry.lstat().st_reparse_tag == stat.IO_REPARSE_TAG_MOUNT_POINT
                else:
                    assert entry.is_symlink() and os.readlink(entry) == '../plugins/clients/skills/' + name
                assert entry.resolve(strict=True) == target
                for route in ['skills', '.agents/skills', '.claude/skills']:
                    assert (root / route / name / 'SKILL.md').samefile(target / 'SKILL.md')
                assert name + '/SKILL.md' in (root / 'skills/_index.md').read_text(encoding='utf8')
        assert 'clients' in run(root, *plugins, 'liste')
        run(root, *PY, 'systeme/scripts/index.py', '--check')
        run(root, *PY, 'systeme/scripts/verifier.py')

    create = 'creer-client/scripts/client'
    follow = 'suivi-client/scripts/suivi'
    opts = ('--domaine', 'operations')
    install('diagnostic', *opts)
    install('installer', '--domaine', 'inexistant', fail=True)
    legacy = not catalogue and previous == '0.1.0'
    if catalogue:
        file = root / 'plugins/catalogue.json'
        cat = json.loads(file.read_bytes())
        assert not any(c['nom'] == 'clients' for c in cat['plugins'])
        cat['plugins'].append(json.loads((PLUGIN / 'README.md').read_text(encoding='utf8').split('```json')[1].split('```')[0]))
        file.write_text(json.dumps(cat), encoding='utf8')
        print(run(root, *plugins, 'telecharger', 'clients').strip())
        install('installer', *opts, source=root / 'plugins/clients')
        check((PLUGIN / 'VERSION').read_text().strip() + ' ')
    else:
        run(tmp, 'git', 'clone', '-q', 'https://github.com/Synoctia/aios-plugin-clients.git', old)
        run(old, 'git', 'checkout', '-q', 'v' + previous)
        install('installer', *opts, source=old)
        check(previous + ' ')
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
    feedback = root / 'skills/suivi-client/feedback.md'
    feedback.write_bytes(b'Retour local')
    if not catalogue:
        guide = root / 'skills/suivi-client/SKILL.md'
        initial = guide.read_bytes()
        guide.write_bytes(initial + b'local')
        reason = 'modifiée localement' if legacy else 'Fichier modifié'
        assert reason in install('maj', fail=True)
        assert guide.read_bytes() == initial + b'local'
        guide.write_bytes(initial)
        # Provoquer une erreur après remplacement sans toucher aux scripts du socle.
        test_rollback = '''
import runpy,sys
def fail(root):
    raise ValueError('Indexation interrompue pour le test')
tool=runpy.run_path(sys.argv[1])
tool['installer'].__globals__['indexer']=fail
sys.argv=sys.argv[1:]
tool['main']()
'''
        failure = run(root, *PY, '-I', '-c', test_rollback, PLUGIN/'installer.py', 'maj', '--root',root,fail=True)
        assert 'Indexation interrompue pour le test' in failure, failure
        check(previous + ' ')
        assert guide.read_bytes() == initial and feedback.read_bytes() == b'Retour local'
        print('Ancien guide modifié protégé et retour arrière sur erreur OK')
        ref = snapshot(install('maj'))
        legacy = False
        check((PLUGIN / 'VERSION').read_text().strip() + ' ')
    assert feedback.read_bytes() == b'Retour local'
    link = root/'skills/suivi-client'
    other = root/'skills/creer-client'
    saved = root/'skills/avant-test'
    link.rename(saved)
    other.rename(link)
    saved.rename(other)
    try:
        assert 'Lien de skill inattendu' in install('maj', fail=True)
    finally:
        other.rename(saved)
        link.rename(other)
        saved.rename(link)
    print('Liens intervertis refusés OK')
    with interface(root, port) as api:
        assert skill(create, client, 'apercu')['doublon']
        assert api()['rows'] == before
        with tempfile.TemporaryDirectory(dir=root / 'domaines') as folder:
            doc = Path(folder) / 'Devis été.PDF'
            doc.write_bytes(b'%PDF-1.4')
            (Path(folder) / 'memo.pdf.txt').touch()
            (Path(folder) / '.interne.pdf').touch()
            if not WIN:
                (Path(folder) / 'lien.pdf').symlink_to(doc)
            paths = api('/local/clients/pdfs')['paths']
            assert [v for v in paths if Path(folder).name in v] == [doc.relative_to(root).as_posix()]
        assert doc.relative_to(root).as_posix() not in api('/local/clients/pdfs')['paths']
        print('Sélection des PDF disponibles OK')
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
        legacy = previous == '0.1.0'
        check(previous + ' ')
        assert feedback.read_bytes() == b'Retour local'
        assert previous + ' ' in install('verifier')
        with interface(root, port) as api:
            assert api()['rows'] == after['rows']
        install('maj')
        legacy = False
        check((PLUGIN / 'VERSION').read_text().strip() + ' ')
    ref = snapshot(install('retirer'))
    assert not (root / 'plugins/clients').exists()
    assert not os.path.lexists(root / 'skills/creer-client')
    assert list(feedback.parent.iterdir()) == [feedback]
    assert feedback.read_bytes() == b'Retour local'
    run(root, *PY, 'systeme/scripts/verifier.py')
    install('restaurer', '--sauvegarde', ref)
    check((PLUGIN / 'VERSION').read_text().strip() + ' ')
    with interface(root, port) as api:
        assert api()['rows'] == after['rows']
        if browser:
            test_pdfs(root, port, api)
    assert feedback.read_bytes() == b'Retour local'
    assert fingerprint(root) == base
    print('Socle et code Interface inchangés')
    print('Retrait, réactivation et conservation des fiches OK')


if __name__ == '__main__':
    try:
        if not __debug__:
            raise RuntimeError('Lancer sans optimisation Python')
        parser = argparse.ArgumentParser(description=__doc__)
        mode = parser.add_mutually_exclusive_group()
        mode.add_argument('--catalogue', action='store_true', help='Installation du tag publié via le catalogue')
        mode.add_argument('--depuis', choices=['0.1.0', '0.2.0'], default='0.2.0', help='Version à mettre à jour puis à restaurer')
        parser.add_argument('--navigateur', action='store_true', help='Vérifier les PDF avec Playwright et Chromium')
        args = parser.parse_args()
        print(run(PLUGIN, 'node', 'tests/clients-registre.test.js')[-300:])
        with tempfile.TemporaryDirectory(prefix='crm-') as name:
            test(Path(name).resolve(), args.catalogue, args.depuis, args.navigateur)
        print('Recette OK')
    except Exception:
        traceback.print_exc(file=sys.stdout)
        sys.exit(1)
