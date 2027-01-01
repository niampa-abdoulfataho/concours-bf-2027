#!/usr/bin/env python3
"""Contrôle les données avant publication. Usage : python3 outils/valider.py [racine]"""
import json
import re
import sys
from datetime import date
from pathlib import Path

MATIERES = ("cg", "fr", "math", "psy", "droit", "fin", "ped", "san", "sci")
MATIERES_TOUTES = MATIERES + ("actu",)
NIVEAUX = ("BEPC", "BAC")


def texte_rempli(valeur) -> bool:
    return isinstance(valeur, str) and bool(valeur.strip())


def liste_dans(valeur, permis) -> bool:
    """Liste non vide, sans doublon, dont chaque élément est permis."""
    return (isinstance(valeur, list) and bool(valeur) and all(v in permis for v in valeur)
            and len(valeur) == len(set(valeur)))


def date_valide(valeur) -> bool:
    if not isinstance(valeur, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", valeur):
        return False
    try:
        date.fromisoformat(valeur)
    except ValueError:
        return False
    return True


def valider_questions(questions: list[dict]) -> list[str]:
    """Liste d'erreurs, vide si toutes les questions sont valides."""
    if not isinstance(questions, list):
        return ["la liste de questions n'est pas une liste"]
    erreurs, vus = [], set()
    for rang, q in enumerate(questions, 1):
        if not isinstance(q, dict):
            erreurs.append(f"question {rang} : ce n'est pas un objet")
            continue
        ident = q.get("id")
        nom = ident if texte_rempli(ident) else f"question {rang}"
        matiere = q.get("matiere")
        if matiere not in MATIERES_TOUTES:
            erreurs.append(f"{nom} : matiere inconnue")
        if not texte_rempli(ident):
            erreurs.append(f"{nom} : id manquant")
        else:
            if ident in vus:
                erreurs.append(f"{nom} : id en double")
            vus.add(ident)
            if isinstance(matiere, str) and not ident.startswith(f"{matiere}-"):
                erreurs.append(f"{nom} : l'id doit commencer par « {matiere}- »")
        if not liste_dans(q.get("niveaux"), NIVEAUX):
            erreurs.append(f"{nom} : niveaux doit être une partie non vide de BEPC, BAC")
        for champ in ("question", "explication"):
            if not texte_rempli(q.get(champ)):
                erreurs.append(f"{nom} : {champ} vide")
        choix = q.get("choix")
        if not (isinstance(choix, list) and len(choix) == 4 and all(texte_rempli(c) for c in choix)):
            erreurs.append(f"{nom} : il faut quatre choix non vides")
        elif len({c.strip() for c in choix}) != 4:
            erreurs.append(f"{nom} : les choix doivent être distincts")
        reponse = q.get("reponse")
        if type(reponse) is not int or not 0 <= reponse <= 3:
            erreurs.append(f"{nom} : reponse doit être un entier de 0 à 3")
        source = q.get("source")
        if not isinstance(source, str):
            erreurs.append(f"{nom} : source manquante")
        elif source and not source.startswith(("https://", "http://")):
            erreurs.append(f"{nom} : source doit être une adresse web")
        elif matiere == "actu" and not source:
            erreurs.append(f"{nom} : source obligatoire pour l'actualité")
        if not date_valide(q.get("verifie_le")):
            erreurs.append(f"{nom} : verifie_le doit être une date AAAA-MM-JJ")
    return erreurs


def biais_longueur(questions: list, seuil: float = 0.4, effectif_min: int = 30) -> list[str]:
    """Refuse une banque où la bonne réponse est trop souvent le choix le plus long (devinable)."""
    if not isinstance(questions, list) or len(questions) < effectif_min:
        return []
    total = longues = 0
    for q in questions:
        try:
            tailles = [len(c.strip()) for c in q["choix"]]
            bonne = tailles.pop(q["reponse"])
            longues += bonne > max(tailles)
            total += 1
        except (KeyError, TypeError, IndexError, AttributeError, ValueError):
            continue  # question mal formée : déjà signalée par valider_questions
    if total and longues / total > seuil:
        return [f"biais de longueur : la bonne réponse est la plus longue dans {longues / total:.0%} des cas"]
    return []


def valider_fiches(fiches) -> list[str]:
    if not isinstance(fiches, list):
        return ["ce n'est pas une liste"]
    erreurs = []
    for rang, f in enumerate(fiches, 1):
        points = f.get("points") if isinstance(f, dict) else None
        if not (isinstance(f, dict) and f.get("matiere") in MATIERES_TOUTES and texte_rempli(f.get("titre"))
                and isinstance(points, list) and points and all(texte_rempli(p) for p in points)):
            erreurs.append(f"fiche {rang} : matiere, titre et points sont obligatoires")
    return erreurs


def valider_concours(concours) -> list[str]:
    if not isinstance(concours, list) or not concours:
        return ["ce n'est pas une liste non vide"]
    erreurs, vus = [], set()
    for rang, c in enumerate(concours, 1):
        if not isinstance(c, dict) or not texte_rempli(c.get("id")):
            erreurs.append(f"concours {rang} : id manquant")
            continue
        nom = c["id"]
        if nom in vus:
            erreurs.append(f"{nom} : id en double")
        vus.add(nom)
        if not texte_rempli(c.get("nom")):
            erreurs.append(f"{nom} : nom vide")
        for champ in ("categorie", "base_liste"):
            if champ in c and not isinstance(c[champ], str):
                erreurs.append(f"{nom} : {champ} doit être un texte")
        if not liste_dans(c.get("niveaux"), NIVEAUX):
            erreurs.append(f"{nom} : niveaux invalides")
        if not liste_dans(c.get("matieres"), MATIERES_TOUTES):
            erreurs.append(f"{nom} : matieres invalides")
        elif "actu" not in c["matieres"]:
            erreurs.append(f"{nom} : la matiere actu est obligatoire")
        for champ in ("nb_questions", "duree_min"):
            if type(c.get(champ)) is not int or c[champ] < 1:
                erreurs.append(f"{nom} : {champ} doit être un entier positif")
        if type(c.get("indicatif")) is not bool:
            erreurs.append(f"{nom} : indicatif doit être vrai ou faux")
    return erreurs


def valider_dossier(racine: Path) -> list[str]:
    """Contrôle tous les fichiers de data/ ; chaque erreur nomme son fichier."""
    data = Path(racine) / "data"
    erreurs, toutes = [], []

    def lire(chemin: Path):
        nom = chemin.relative_to(data.parent).as_posix()
        try:
            return json.loads(chemin.read_text(encoding="utf-8"))
        except FileNotFoundError:
            erreurs.append(f"{nom} : fichier absent")
        except (OSError, UnicodeDecodeError, ValueError, RecursionError) as exc:
            erreurs.append(f"{nom} : fichier illisible ({exc})")
        return None

    def signaler(chemin: Path, liste: list[str]) -> None:
        nom = chemin.relative_to(data.parent).as_posix()
        erreurs.extend(f"{nom} : {e}" for e in liste)

    banques = sorted((data / "questions").glob("*.json"))
    if not banques:
        erreurs.append("data/questions : aucune banque de questions")
    for chemin in banques:
        questions = lire(chemin)
        if questions is None:
            continue
        signaler(chemin, valider_questions(questions))
        signaler(chemin, biais_longueur(questions))
        if chemin.stem not in MATIERES:
            signaler(chemin, ["nom de fichier inconnu"])
        if isinstance(questions, list):
            if any(isinstance(q, dict) and q.get("matiere") != chemin.stem for q in questions):
                signaler(chemin, [f"chaque question doit avoir la matiere « {chemin.stem} »"])
            toutes.extend(questions)

    chemin = data / "actu.json"
    actu = lire(chemin)
    if actu is not None:
        if not isinstance(actu, dict) or not isinstance(actu.get("questions"), list):
            signaler(chemin, ["il faut un objet avec mis_a_jour et questions"])
        else:
            if not date_valide(actu.get("mis_a_jour")):
                signaler(chemin, ["mis_a_jour doit être une date AAAA-MM-JJ"])
            signaler(chemin, valider_questions(actu["questions"]))
            signaler(chemin, biais_longueur(actu["questions"]))
            if any(isinstance(q, dict) and q.get("matiere") != "actu" for q in actu["questions"]):
                signaler(chemin, ["chaque question doit avoir la matiere « actu »"])
            toutes.extend(actu["questions"])

    for nom, controle in (("fiches.json", valider_fiches), ("concours.json", valider_concours)):
        contenu = lire(data / nom)
        if contenu is not None:
            signaler(data / nom, controle(contenu))

    # Les identifiants doivent rester uniques d'un fichier à l'autre.
    vus = set()
    for q in toutes:
        ident = q.get("id") if isinstance(q, dict) else None
        if isinstance(ident, str):
            if ident in vus:
                erreurs.append(f"data : id en double « {ident} »")
            vus.add(ident)
    return erreurs


def main() -> int:
    racine = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1]
    erreurs = valider_dossier(racine)
    for erreur in erreurs:
        print(erreur)
    print(f"{len(erreurs)} erreur(s)." if erreurs else "Données valides.")
    return 1 if erreurs else 0


if __name__ == "__main__":
    sys.exit(main())
