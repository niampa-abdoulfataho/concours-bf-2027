"""Données factices, réservées aux tests."""
import json
from pathlib import Path

MATIERES = ["cg", "fr", "math", "psy", "droit", "fin", "ped", "san", "sci"]


def question(matiere: str, n: int) -> dict:
    return {
        "id": f"{matiere}-{n:03d}", "matiere": matiere, "niveaux": ["BEPC", "BAC"],
        "question": f"Question factice {matiere} {n} <b>brut</b>",
        "choix": ["Alpha", "Bravo", "Charlie", "Delta"], "reponse": n % 4,
        "explication": "Explication factice.",
        "source": "https://exemple.invalid/source" if matiere == "actu" else "",
        "verifie_le": "2027-01-01",
    }


def ecrire(chemin: Path, contenu) -> None:
    chemin.parent.mkdir(parents=True, exist_ok=True)
    chemin.write_text(json.dumps(contenu, ensure_ascii=False), encoding="utf-8")


def ecrire_donnees(racine: Path, par_matiere: int = 12) -> None:
    for matiere in MATIERES:
        ecrire(racine / f"data/questions/{matiere}.json",
               [question(matiere, n) for n in range(1, par_matiere + 1)])
    ecrire(racine / "data/actu.json",
           {"mis_a_jour": "2027-01-01", "questions": [question("actu", n) for n in range(1, 13)]})
    ecrire(racine / "data/fiches.json",
           [{"matiere": "cg", "titre": "Fiche factice", "points": ["Premier point", "Deuxième point"]}])
    ecrire(racine / "data/concours.json", [
        {"id": "bepc", "nom": "Concours niveau BEPC", "niveaux": ["BEPC"],
         "matieres": ["cg", "fr", "math", "psy", "actu"], "nb_questions": 50, "duree_min": 90, "indicatif": True},
        {"id": "enam", "nom": "ENAM", "niveaux": ["BAC"],
         "matieres": ["cg", "droit", "actu"], "nb_questions": 10, "duree_min": 1, "indicatif": True},
    ])
