"""Installation locale de Clients. Aucune connexion réseau ni écriture de fiche."""
import argparse
import contextlib
import hashlib
import json
import os
from pathlib import Path
import re
import socket
import stat
import subprocess
import sys
import tempfile
import uuid

BASE = Path(__file__).resolve().parent
WIN = sys.platform == 'win32'
if WIN:
    sys.path.insert(0, str(BASE))
    import windows_native as win
    sys.path.pop(0)
else:
    import fcntl

DEPOT = 'Synoctia/aios-plugin-clients'
PLUGIN = 'plugins/clients'
CAT = 'plugins/catalogue.json'
META = 'systeme/metadonnees.md'
PRIVE = '.git/clients'
ACTIF = PRIVE + '/activation.json'
SKILLS = ('creer-client', 'suivi-client')
INDEX = ('skills/_index.md', 'outbox/index.html')
CHAMPS = dict(client_id='Identifiant stable', revision_client='Révision de la fiche',
              contact='Interlocuteur', telephone='Téléphone', email='Courriel',
              affaire='Objet de la demande', etape='Étape commerciale', montant='Montant en euros',
              devis='Référence du devis', pdf_devis='PDF dans l’AIOS', relance='Date du rappel commercial',
              action_client='Prochaine action commerciale')


def exiger(ok, message):
    if not ok:
        raise ValueError(message)


def direct(p, dossier=False):
    st = p.lstat()
    exiger(p.resolve(strict=True) == p and not p.is_symlink() and
           (p.is_dir() if dossier else p.is_file() and st.st_nlink == 1), f'Chemin inattendu · {p}')
    if WIN:
        win.proprietaire(p)
    else:
        exiger(st.st_uid == os.getuid(), f'Propriétaire inattendu · {p}')
    return p


def lire(p):
    return json.loads(direct(p).read_bytes().decode('utf-8-sig'))


def encoder(obj):
    return (json.dumps(obj, ensure_ascii=False, indent=2)+'\n').encode()


def ecrire(p, data):
    with tempfile.NamedTemporaryFile(dir=p.parent, delete=False) as t:
        if p.exists() and not WIN:
            os.fchmod(t.fileno(), p.stat().st_mode & 0o777)
        t.write(data)
        t.flush()
        os.fsync(t.fileno())
    os.replace(t.name, p)


def hashage(data):
    return hashlib.sha256(data).hexdigest()


def paquet(src):
    direct(src, True)
    manifest = direct(src/'empreintes.json').read_bytes()
    fichiers = {'empreintes.json': manifest}
    for rel, sha in json.loads(manifest).items():
        exiger(all(re.fullmatch(r'[a-zA-Z0-9_][a-zA-Z0-9._-]*', part) for part in rel.split('/'))
               and rel not in fichiers, 'Chemin de paquet incorrect.')
        data = direct(src/rel).read_bytes()
        if rel == 'VERSION':
            data = data.replace(b'\r\n', b'\n')
        exiger(hashage(data) == sha, f'Fichier modifié · {rel}')
        fichiers[rel] = data
    exiger({'installer.py','routes.js','PLUGIN.md','web/index.html','LICENSE','VERSION'} <= fichiers.keys()
           and b'name: clients' in fichiers['PLUGIN.md'].splitlines(), 'Paquet incomplet.')
    for skill in SKILLS:
        exiger(f'skills/{skill}/SKILL.md' in fichiers and f'skills/{skill}/feedback.md' not in fichiers,
               'Contenu de skill inattendu · '+skill)
    version = fichiers['VERSION'].decode().strip()
    exiger(re.fullmatch(r'\d+\.\d+\.\d+(?:-rc\.\d+)?',version),'Version incorrecte.')
    return version, fichiers


def inventaire(folder):
    direct(folder, True)
    result = set()
    for entry in folder.iterdir():
        if entry.is_dir():
            result.update(entry.name+'/'+s for s in inventaire(entry))
        else:
            direct(entry)
            result.add(entry.name)
    return result


def metadata(raw):
    text = raw.decode('utf-8')
    before, mark, body = text.partition('## Ce workspace')
    exiger(mark, 'Section Ce workspace introuvable.')
    lines = body.splitlines(keepends=True)
    nl = '\r\n' if '\r\n' in text else '\n'
    def add(table, definitions):
        header = next(i for i,s in enumerate(lines) if s.startswith('| '+table+' |'))
        entries = []
        existing = {}
        selected = False
        for line in text.splitlines():
            if not line.startswith('|'):
                selected = False
            elif line.startswith('| '+table+' |'):
                selected = True
            elif selected:
                key = line.split('|')[1].strip().strip('`')
                existing.setdefault(key, []).append(line)
        for name, description, typ, rest in definitions:
            rows = existing.get(name, [])
            if rows:
                cells = [x.strip() for x in rows[0].split('|')]
                exiger(len(rows)==1 and cells[3]==typ and cells[4]==rest.split('|')[0].strip(),
                       'Déclaration existante incompatible · '+name)
            else:
                entries.append(f'| {name} | {description} | {typ} | {rest} |'+nl)
        lines[header+2:header+2] = entries
    add('Type',[('client','Suivi commercial de Clients','actif, archive','archive | `domaines/<domaine>/<slug>/<slug>.md`')])
    add('Champ',[(k,v,'date' if k=='relance' else 'texte','aucun') for k,v in CHAMPS.items()])
    return (before+mark+''.join(lines)).encode()


def indexer(root):
    code = """import json,runpy
m=runpy.run_path('systeme/scripts/index.py')
print(json.dumps([m['index_skills'](),m['page_outbox']()]))"""
    data = subprocess.check_output([sys.executable,'-I','-B','-X','utf8','-c',code],cwd=root,timeout=60)
    return dict(zip(INDEX,[s.encode() for s in json.loads(data)]))


def catalogue(raw):
    obj = json.loads(raw.decode('utf-8-sig'))
    rows = [c for c in obj['plugins'] if c['nom']=='clients']
    exiger(len(rows)<=1 and (not rows or rows[0]['depot']==DEPOT),'Entrée Clients inattendue ou dupliquée.')
    return obj, rows[0] if rows else None


def entree(version):
    return dict(nom='clients',titre='Clients',description='Suivre les clients, les devis et les règlements.',
                poids='50 Ko',depot=DEPOT,version=version,signes=[],requiert=['interface'])


def decrire(root):
    exiger(sys.platform in ('linux','win32') and sys.version_info>=(3,10),'Python 3.10+ sur Linux ou Windows requis.')
    if WIN:
        win.verifier_volume(root)
        exiger(win.UID!='S-1-5-18','Utilise ton compte Windows.')
    else:
        exiger(os.getuid()!=0,'Utilise ton compte habituel sans sudo.')
    for d in ('.','.git','plugins','plugins/interface','domaines','skills','outbox','systeme','systeme/scripts','systeme/interface'):
        direct(root/d,True)
    direct(root/'.git/HEAD')
    direct(root/'systeme/scripts/index.py')
    exiger(lire(root/'systeme/contrat.json')['contrat']==1,'Contrat 1 requis.')
    kit=root/'plugins/interface'
    exiger(direct(kit/'VERSION').read_text().strip() in ('1.2.1', '1.3.0'),'Interface 1.2.1 ou 1.3.0 requise.')
    exiger((kit/lire(kit/'config/workspace.json')['root']).resolve()==root,'Interface pointe vers un autre AIOS.')
    port=lire(root/'systeme/interface/os-config.json').get('port',50000)
    exiger(type(port) is int and 1024<=port<=65535,'Port hors limites.')
    exiger(int(subprocess.check_output(['node','-v'],text=True,timeout=8).lstrip('v').split('.')[0])>=18,'Node 18+ requis.')
    text=direct(root/META).read_text(encoding='utf-8')
    reading=False
    domains=[]
    for block in text.splitlines():
        if block.startswith('| Domaine |'):
            reading=True
        elif not block.startswith('|'):
            reading=False
        elif reading:
            name=block.split('|')[1].strip().strip('`')
            if re.fullmatch('[a-z0-9]+(?:-[a-z0-9]+)*',name):
                domains.append(name)
    return port,domains


def lire_skills(root, previous, active):
    """Reconnaître les liens du plugin et les guides copiés par Clients 0.1.0."""
    result = {}
    for skill in SKILLS:
        rel = 'skills/'+skill
        d = root/rel
        target = root/PLUGIN/rel
        kind = 'absent'
        notes = None
        if os.path.lexists(d):
            if d.is_symlink() or (WIN and d.lstat().st_reparse_tag):
                if WIN:
                    valid = d.lstat().st_reparse_tag == stat.IO_REPARSE_TAG_MOUNT_POINT and d.resolve(strict=True) == target
                else:
                    valid = os.readlink(d) == '../'+PLUGIN+'/'+rel
                exiger(valid, 'Lien de skill inattendu · '+skill)
                kind = 'lien'
            else:
                files = inventaire(d)
                if active:
                    exiger(files <= {'SKILL.md','feedback.md'} and
                           direct(d/'SKILL.md').read_bytes() == previous[rel+'/SKILL.md'],
                           'Skill modifiée localement · '+skill)
                else:
                    exiger(files <= {'feedback.md'}, 'Skill existante · '+skill)
                exiger({f.name for f in d.iterdir()} == files, 'Sous-dossier local · '+skill)
                kind = 'dossier'
                if 'feedback.md' in files:
                    notes = direct(d/'feedback.md').read_bytes()
        exiger(not active or kind != 'absent', 'Skill manquante · '+skill)
        if previous and os.path.lexists(target/'feedback.md'):
            exiger(notes is None, 'Deux fichiers de retours à réconcilier · '+skill)
            notes = direct(target/'feedback.md').read_bytes()
        result[skill] = kind, notes
    return result


def preparer_lien(path, target):
    if WIN:
        # Jonction NTFS, sans élévation ni mode développeur.
        subprocess.run(['node','-e',"require('node:fs').symlinkSync(process.argv[1],process.argv[2],'junction')",
                        str(target),str(path)], check=True, timeout=15)
    else:
        path.symlink_to('../'+PLUGIN+'/skills/'+target.name, target_is_directory=True)


def installer(root,args,stack):
    port,domains=decrire(root)
    src_version,src=paquet(BASE)
    state=root/PRIVE
    if os.path.lexists(state):
        direct(state,True)
    if WIN:
        win.verrou(root,stack)
    else:
        fd=stack.enter_context((root/'.git/HEAD').open('rb'))
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
    active=lire(root/ACTIF) if os.path.lexists(root/ACTIF) else None
    catalog=direct(root/CAT).read_bytes()
    cat,current=catalogue(catalog)
    plugin=root/PLUGIN
    exists=os.path.lexists(plugin)
    previous=None
    if exists:
        ver,files=paquet(plugin)
        extra=inventaire(plugin)-set(files)
        extra -= {f'skills/{name}/feedback.md' for name in SKILLS}
        exiger(not extra or (not active and extra <= {'.gitignore','.gitattributes'}),'Le dossier Clients contient des fichiers non gérés.')
        if active:
            exiger(active['version']==ver and active['signature']==hashage(files['empreintes.json']),
                   'Version installée incohérente. Conserve une sauvegarde et vérifie les sources.')
        else:
            exiger(files==src,'Une autre version existe déjà sans activation.')
        previous=files
    exiger(not active or exists,'Le dossier du plugin manque.')
    if active:
        exiger(current and current['version']==active['version'],'Le catalogue ne correspond plus à la version installée.')
    skills=lire_skills(root, previous, active)
    legacy=active and any(kind!='lien' for kind,_ in skills.values())
    domain=args.domaine or (active or {}).get('domain')
    pref=state/'domaine.json'
    if os.path.lexists(pref):
        saved=lire(pref)['domain']
        exiger(not domain or domain==saved,'Les fiches existantes utilisent le domaine '+saved)
        domain=saved
    domain=domain or ('clients' if 'clients' in domains else None)
    if args.action=='diagnostic':
        print('Domaines disponibles · '+', '.join(domains))
        print('Version active · '+(active['version'] if active else 'aucune')+' · port '+str(port))
        if legacy:
            print('Anciennes copies des skills. Lance maj pour créer les liens.')
        if not domain:
            print('Choisis un domaine existant avec --domaine.')
            return
    exiger(domain in domains,'Choisis --domaine parmi '+', '.join(domains))
    exiger(not active or active['domain']==domain,'Changement de domaine interdit.')
    if os.path.lexists(root/'domaines'/domain):
        direct(root/'domaines'/domain,True)
    raw=direct(root/META).read_bytes()
    rendered=metadata(raw)
    if args.action=='diagnostic':
        print('Domaine · '+domain)
        return
    if args.action=='verifier':
        exiger(active and current and current['version']==ver and rendered==raw,'Installation incomplète.')
        exiger(not legacy or ver=='0.1.0', 'Guides copiés détectés. Lance maj pour créer les liens.')
        print('Clients '+ver+' · '+domain+' · installation vérifiée')
        return
    with socket.socket() as sock:
        exiger(sock.connect_ex(('127.0.0.1',port))!=0,'Arrête Interface avant toute modification.')
    exiger(not (state/'ecriture-en-cours.json').exists(),'Une écriture de fiche est en attente.')
    if not state.exists():
        win.creer_prive(state) if WIN else state.mkdir(mode=0o700)
    backups=state/'versions'
    if not os.path.lexists(backups):
        backups.mkdir(mode=0o700)
    direct(backups,True)
    if args.action=='restaurer':
        ref=args.sauvegarde or ''
        exiger(re.fullmatch('[0-9a-f]{32}',ref),'Précise --sauvegarde avec le nom exact.')
        folder=direct(backups/ref,True)
        record=lire(folder/'etat.json')
        exiger(record['domain']==domain,'Domaine incompatible.')
        if record['active']:
            src_version,src=paquet(folder/'code')
            exiger(hashage(src['empreintes.json'])==record['active']['signature'],'Sauvegarde modifiée.')
        else:
            exiger(active,'Clients est déjà retiré.')
            src=None
    elif args.action=='retirer':
        exiger(active,'Aucune installation active.')
        src=None
    else:
        exiger(bool(active)==(args.action=='maj'),'Utilise maj si Clients est actif, installer sinon.')
    original=active['original'] if active else current
    new_entry=entree(src_version) if src else original
    cat['plugins']=[x for x in cat['plugins'] if x['nom']!='clients']
    if new_entry:
        cat['plugins'].append(new_entry)
    before={CAT:catalog,META:raw}
    for rel in (ACTIF,PRIVE+'/domaine.json',*INDEX):
        before[rel]=direct(root/rel).read_bytes() if os.path.lexists(root/rel) else None
    ref=uuid.uuid4().hex
    archive=backups/ref
    archive.mkdir(mode=0o700)
    (archive/'etat.json').write_bytes(encoder(dict(active=active,domain=domain)))
    (archive/'catalogue.json').write_bytes(catalog)
    (archive/'metadonnees.md').write_bytes(raw)
    print('Sauvegarde · '+ref,flush=True)
    with tempfile.TemporaryDirectory(dir=state) as tmp:
        stage=Path(tmp)/'code'
        if src:
            for rel,data in src.items():
                target=stage/rel
                target.parent.mkdir(parents=True,exist_ok=True)
                target.write_bytes(data)
            paquet(stage)
        # Le vérificateur de la 0.1.0 exige des dossiers contenant les guides.
        copies = src is not None and src_version == '0.1.0'
        for skill,(_,notes) in skills.items():
            entry=Path(tmp)/skill
            if copies:
                entry.mkdir(mode=0o700)
                (entry/'SKILL.md').write_bytes(src['skills/'+skill+'/SKILL.md'])
                if notes is not None:
                    (entry/'feedback.md').write_bytes(notes)
            elif src:
                if notes is not None:
                    (stage/'skills'/skill/'feedback.md').write_bytes(notes)
                preparer_lien(entry,plugin/'skills'/skill)
            elif notes is not None:
                entry.mkdir(mode=0o700)
                (entry/'feedback.md').write_bytes(notes)
        exiger(lire_skills(root,previous,active)==skills, 'Skills modifiées pendant la préparation.')
        for rel,data in before.items():
            f=root/rel
            exiger((direct(f).read_bytes() if os.path.lexists(f) else None)==data,'Modification concurrente · '+rel)
        moved=installed=False
        operations=[]
        def move(a,b):
            exiger(not os.path.lexists(b), 'Emplacement occupé · '+str(b))
            a.rename(b)
            operations.append((b,a))
        try:
            for skill,(kind,_) in skills.items():
                if kind!='absent':
                    move(root/'skills'/skill,Path(tmp)/('avant-'+skill))
            if exists:
                plugin.rename(archive/'code')
                moved=True
            if src:
                stage.rename(plugin)
                installed=True
                ecrire(root/META,rendered)
                ecrire(pref,encoder(dict(domain=domain)))
                ecrire(root/ACTIF,encoder(dict(domain=domain,version=src_version,signature=hashage(src['empreintes.json']),original=original)))
            else:
                (root/ACTIF).unlink()
            for skill,(_,notes) in skills.items():
                if src or notes is not None:
                    move(Path(tmp)/skill,root/'skills'/skill)
            if src:
                installed_skills=lire_skills(root,src,True)
                expected='dossier' if copies else 'lien'
                exiger(all(kind==expected for kind,_ in installed_skills.values()), 'Installation des skills incomplète.')
            ecrire(root/CAT,encoder(cat))
            for rel,data in indexer(root).items():
                ecrire(root/rel,data)
        except BaseException:
            for a,b in reversed(operations):
                a.rename(b)
            if installed:
                plugin.rename(stage)
            if moved:
                (archive/'code').rename(plugin)
            for rel,data in before.items():
                p=root/rel
                if data is not None:
                    p.parent.mkdir(exist_ok=True)
                    ecrire(p,data)
                elif p.exists():
                    p.unlink()
            raise
    print('Clients '+src_version+' activé' if src else 'Clients retiré. Fiches et déclarations conservées.')


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action',choices=['diagnostic','installer','maj','restaurer','retirer','verifier'])
    parser.add_argument('--root',type=Path,required=True)
    parser.add_argument('--domaine')
    parser.add_argument('--sauvegarde')
    args=parser.parse_args()
    with contextlib.ExitStack() as stack:
        installer(args.root.resolve(strict=True),args,stack)


if __name__=='__main__':
    try:
        main()
    except (OSError,ValueError,KeyError,StopIteration,subprocess.SubprocessError) as err:
        sys.exit('Clients · '+str(err))
