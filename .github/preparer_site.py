#!/usr/bin/env python3
"""Assemble le site publié. Usage : python3 .github/preparer_site.py <dossier> [racine]"""
import gzip
import hashlib
import json
import shutil
import sys
from pathlib import Path

# Seuls ces fichiers sont publiés.
COQUILLE = ["index.html", "style.css", "app.js", "logique.js", "manifest.webmanifest",
            "icones/icone-192.png", "icones/icone-512.png", "icones/icone-masquable-512.png"]
TAILLE_MAX = 2_000_000


def empreinte(octets: bytes) -> str:
    return hashlib.sha256(octets).hexdigest()[:16]


def preparer(racine: Path, dest: Path) -> None:
    if dest.exists() and any(dest.iterdir()):
        raise SystemExit(f"{dest} n'est pas vide")
    donnees = sorted(p.relative_to(racine).as_posix() for p in (racine / "data").rglob("*.json"))
    for nom in [*COQUILLE, *donnees]:
        cible = dest / nom
        cible.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(racine / nom, cible)
    modele = (racine / "sw.js").read_bytes()
    version = empreinte(b"".join((racine / nom).read_bytes() for nom in COQUILLE) + modele)
    (dest / "sw.js").write_bytes(modele.replace(b"__VERSION__", version.encode(), 1))
    versions = {nom: empreinte((dest / nom).read_bytes()) for nom in donnees}
    (dest / "versions.json").write_text(json.dumps(versions), encoding="utf-8")
    fichiers = [p.read_bytes() for p in dest.rglob("*") if p.is_file()]
    brut = sum(map(len, fichiers))
    # GitHub Pages envoie le texte compressé : c'est ce poids que paie le forfait.
    transfert = sum(len(gzip.compress(octets)) for octets in fichiers)
    print(f"Site prêt : {brut} octets, environ {transfert} transférés, version {version}.")
    if transfert >= TAILLE_MAX:
        raise SystemExit("Le premier chargement dépasse 2 Mo.")


if __name__ == "__main__":
    preparer(Path(sys.argv[2]) if len(sys.argv) > 2 else Path(__file__).resolve().parents[1], Path(sys.argv[1]))
