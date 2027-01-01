"""Tests du contrôle des données (données factices)."""
import json
import subprocess
import sys
from pathlib import Path

RACINE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RACINE / "outils"))
sys.path.insert(0, str(RACINE / "tests"))

from donnees_factices import ecrire_donnees, question  # noqa: E402
from valider import valider_dossier, valider_questions  # noqa: E402


def test_question_valide():
    assert valider_questions([question("cg", 1)]) == []


def test_choix_en_double():
    q = question("cg", 1) | {"choix": ["a", "a", "b", "c"]}
    assert any("distincts" in e for e in valider_questions([q]))


def test_reponse_hors_bornes():
    for reponse in (4, -1, "1", True):
        q = question("cg", 1) | {"reponse": reponse}
        assert any("reponse" in e for e in valider_questions([q])), reponse


def test_id_en_double():
    assert any("double" in e for e in valider_questions([question("cg", 1), question("cg", 1)]))


def test_actu_sans_source():
    q = question("actu", 1) | {"source": ""}
    assert any("source" in e for e in valider_questions([q]))


def test_types_inattendus_sans_plantage():
    assert valider_questions(["texte"])
    assert valider_questions({"a": 1})
    assert valider_questions([question("cg", 1) | {"niveaux": [["x"]], "id": 5, "matiere": []}])


def test_dossier_valide(tmp_path):
    ecrire_donnees(tmp_path)
    assert valider_dossier(tmp_path) == []


def test_json_illisible_signale_sans_plantage(tmp_path):
    ecrire_donnees(tmp_path)
    (tmp_path / "data/questions/cg.json").write_text("{oups", encoding="utf-8")
    resultat = subprocess.run(
        [sys.executable, str(RACINE / "outils/valider.py"), str(tmp_path)],
        capture_output=True, text=True,
    )
    assert resultat.returncode == 1
    assert "illisible" in resultat.stdout
    assert "Traceback" not in resultat.stderr


def test_id_en_double_entre_fichiers(tmp_path):
    ecrire_donnees(tmp_path)
    actu = tmp_path / "data/actu.json"
    contenu = json.loads(actu.read_text(encoding="utf-8"))
    contenu["questions"].append(contenu["questions"][0])
    actu.write_text(json.dumps(contenu), encoding="utf-8")
    assert any("double" in e for e in valider_dossier(tmp_path))


def test_fichier_manquant_et_mauvaise_matiere(tmp_path):
    ecrire_donnees(tmp_path)
    (tmp_path / "data/concours.json").unlink()
    (tmp_path / "data/questions/fr.json").write_text(json.dumps([question("cg", 99)]), encoding="utf-8")
    erreurs = valider_dossier(tmp_path)
    assert any("concours.json" in e and "absent" in e for e in erreurs)
    assert any("fr.json" in e and "matiere" in e for e in erreurs)


def test_concours_libres(tmp_path):
    ecrire_donnees(tmp_path)
    chemin = tmp_path / "data/concours.json"
    base = json.loads(chemin.read_text(encoding="utf-8"))[0]
    libre = base | {"id": "gsp-2027", "categorie": "Sécurité", "base_liste": "liste indicative"}
    chemin.write_text(json.dumps([base, libre]), encoding="utf-8")
    assert valider_dossier(tmp_path) == []
    chemin.write_text(json.dumps([libre, libre | {"categorie": 3}]), encoding="utf-8")
    erreurs = valider_dossier(tmp_path)
    assert any("double" in e for e in erreurs) and any("categorie" in e for e in erreurs)


def test_biais_de_longueur():
    from valider import biais_longueur
    biaisee = [{"choix": ["réponse nettement plus longue", "a", "b", "c"], "reponse": 0}] * 30
    saine = [{"choix": ["a", "réponse nettement plus longue", "b", "c"], "reponse": 0}] * 30
    assert biais_longueur(biaisee)
    assert biais_longueur(saine) == []
    assert biais_longueur(biaisee[:10]) == []
