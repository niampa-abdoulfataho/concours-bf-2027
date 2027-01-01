# concours-bf-2027

Application de révision aux concours directs 2027 (Burkina Faso). Elle s'installe sur Android et fonctionne sans connexion.

## Publication

1. Une seule fois, sur GitHub : Settings, Pages, Source = **GitHub Actions**.
2. Chaque envoi sur `main` lance `outils/valider.py`, puis publie le site si les données sont valides. Sinon l'ancienne version reste en ligne.

Seuls les fichiers du site sont publiés (liste dans `.github/preparer_site.py`). La version du cache hors ligne et `versions.json` sont calculés à la publication : il n'y a rien à incrémenter.

## Données

- `data/questions/<matiere>.json`, `data/actu.json`, `data/fiches.json`, `data/concours.json`.
- `concours.json` : `id` libre et unique ; champs facultatifs `categorie` (regroupement) et `base_liste`.

## Essayer et tester

```sh
python3 outils/valider.py                 # contrôle des données
python3 .github/preparer_site.py _site    # assemble le site (dossier vide)
python3 -m http.server -d _site 8000      # http://localhost:8000
node --test tests/*.test.js               # logique
python3 -m pytest -q tests                # validation et parcours (pytest, playwright, Chromium)
```
