"""Contrôles NTFS partagés entre l'installateur et le serveur Node de Clients."""
import ctypes as c
from ctypes import wintypes as w
import stat


def fonction(bibliotheque, nom, resultat, *types):
    f = getattr(bibliotheque, nom)
    f.restype, f.argtypes = resultat, types
    return f


adv = c.WinDLL("advapi32", use_last_error=True)
kernel = c.WinDLL("kernel32", use_last_error=True)
ptr = c.c_void_p
out = c.POINTER(ptr)
liberer = fonction(kernel, "LocalFree", ptr, ptr)
fermer = fonction(kernel, "CloseHandle", w.BOOL, w.HANDLE)
securite = fonction(adv, "GetNamedSecurityInfoW", w.DWORD, w.LPCWSTR, w.DWORD, w.DWORD,
                    out, out, out, out, out)
convertir = fonction(adv, "ConvertSidToStringSidW", w.BOOL, ptr, out)
ace = fonction(adv, "GetAce", w.BOOL, ptr, w.DWORD, out)


def verifier(ok):
    if not ok:
        raise c.WinError(c.get_last_error())


def sid(identifiant):
    texte = ptr()
    verifier(convertir(identifiant, c.byref(texte)))
    try:
        return c.wstring_at(texte)
    finally:
        liberer(texte)


def utilisateur():
    ouvrir = fonction(adv, "OpenProcessToken", w.BOOL, w.HANDLE, w.DWORD, out)
    info = fonction(adv, "GetTokenInformation", w.BOOL, w.HANDLE, w.DWORD, ptr, w.DWORD, c.POINTER(w.DWORD))
    jeton = ptr()
    verifier(ouvrir(-1, 8, c.byref(jeton)))  # GetCurrentProcess, TOKEN_QUERY
    try:
        tampon = c.create_string_buffer(256)
        verifier(info(jeton, 1, tampon, len(tampon), c.byref(w.DWORD())))  # TokenUser
        return sid(ptr.from_buffer(tampon))
    finally:
        fermer(jeton)


UID = utilisateur()
AUTORISES = {UID, "S-1-5-18", "S-1-5-32-544"}  # compte, SYSTEM et administrateurs
# Python crée ses répertoires temporaires avec OWNER RIGHTS (OW).
# Le propriétaire est contrôlé avant toute lecture de la DACL.
LECTEURS_PRIVES = AUTORISES | {"S-1-3-4"}


def verifier_volume(root):
    # Une lettre de lecteur peut aussi désigner un partage réseau.
    volume = fonction(kernel, "GetVolumePathNameW", w.BOOL, w.LPCWSTR, w.LPWSTR, w.DWORD)
    type_disque = fonction(kernel, "GetDriveTypeW", w.UINT, w.LPCWSTR)
    info = fonction(kernel, "GetVolumeInformationW", w.BOOL, w.LPCWSTR, w.LPWSTR, w.DWORD,
                    ptr, ptr, ptr, w.LPWSTR, w.DWORD)
    chemin = c.create_unicode_buffer(32768)
    format_fs = c.create_unicode_buffer(256)
    verifier(volume(str(root), chemin, len(chemin)))
    verifier(info(chemin.value, None, 0, None, None, None, format_fs, len(format_fs)))
    if type_disque(chemin.value) not in (2, 3) or format_fs.value != "NTFS":
        raise ValueError("Choisir un dossier local sur NTFS.")


def proprietaire(path, prive=False):
    """Refuser les ACL nulles, les autorisations inconnues et les redirections."""
    st = path.lstat()
    if st.st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise ValueError(f"Lien ou jonction inattendu pour {path}")
    owner, acl, desc = ptr(), ptr(), ptr()
    code = securite(str(path), 1, 5 if prive else 1, c.byref(owner), None,
                    c.byref(acl) if prive else None, None, c.byref(desc))
    if code:
        raise c.WinError(code)
    try:
        if not owner or sid(owner) != UID:
            raise ValueError(f"Propriétaire inattendu pour {path}")
        if not prive:
            return
        if not acl:
            raise ValueError(f"Permissions absentes pour {path}")
        # ACL.AceCount est un WORD à l'octet 4. Seules les ACE simples sont attendues.
        for i in range(w.WORD.from_address(acl.value + 4).value):
            entree = ptr()
            verifier(ace(acl, i, c.byref(entree)))
            genre = c.c_ubyte.from_address(entree.value).value
            if genre == 1:  # ACCESS_DENIED_ACE
                continue
            if genre != 0 or sid(entree.value + 8) not in LECTEURS_PRIVES:
                raise ValueError(f"Permissions trop larges pour {path}")
    finally:
        liberer(desc)


def creer_prive(path):
    # Construire le dossier avec une ACL protégée dès sa création, sans fenêtre publique.
    class Attributs(c.Structure):
        _fields_ = [("taille", w.DWORD), ("descripteur", ptr), ("heritage", w.BOOL)]
    creer = fonction(kernel, "CreateDirectoryW", w.BOOL, w.LPCWSTR, c.POINTER(Attributs))
    encoder = fonction(adv, "ConvertStringSecurityDescriptorToSecurityDescriptorW",
                       w.BOOL, w.LPCWSTR, w.DWORD, out, ptr)
    desc = ptr()
    regles = "D:P" + "".join(f"(A;OICI;FA;;;{compte})" for compte in sorted(AUTORISES))
    verifier(encoder(regles, 1, c.byref(desc), None))
    try:
        verifier(creer(str(path), c.byref(Attributs(c.sizeof(Attributs), desc, False))))
    finally:
        liberer(desc)
    proprietaire(path, True)


def verrou(root, stack):
    # Le dernier handle fermé libère le nom, même après un arrêt brutal.
    creer = fonction(kernel, "CreateMutexW", w.HANDLE, ptr, w.BOOL, w.LPCWSTR)
    st = root.stat()
    c.set_last_error(0)
    handle = creer(None, False, f"Global\\Synoctia.Clients.{st.st_dev}.{st.st_ino}")
    erreur = c.get_last_error()
    verifier(handle)
    stack.callback(fermer, handle)
    if erreur == 183:  # ERROR_ALREADY_EXISTS
        raise ValueError("Une autre opération Clients est en cours.")
