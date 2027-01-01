"""Parcours dans un navigateur au format mobile, site assemblé comme à la publication."""
import functools
import json
import os
import re
import shutil
import sys
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest
from playwright.sync_api import expect, sync_playwright

RACINE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RACINE / ".github"))
sys.path.insert(0, str(RACINE / "tests"))

from donnees_factices import ecrire, ecrire_donnees, question  # noqa: E402
from preparer_site import COQUILLE, preparer  # noqa: E402

PREFIXE = "/concours-bf-2027/"


class Site:
    """Copie des sources + données factices, servie sous le même sous-chemin que GitHub Pages."""

    def __init__(self, base: Path, donnees=ecrire_donnees):
        self.sources = base / "sources"
        self.public = base / "www" / PREFIXE.strip("/")
        for nom in [*COQUILLE, "sw.js"]:
            (self.sources / nom).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(RACINE / nom, self.sources / nom)
        donnees(self.sources)
        self.journal = []
        self.publier()
        self.tronquer_actu = False
        site = self

        class Gestion(SimpleHTTPRequestHandler):
            extensions_map = SimpleHTTPRequestHandler.extensions_map | {".js": "text/javascript", ".webmanifest": "application/manifest+json"}

            def log_message(self, *args):
                pass

            def log_request(self, code="-", size="-"):
                site.journal.append((self.path.split("?")[0].removeprefix(PREFIXE), int(code)))

            def do_GET(self):
                if site.tronquer_actu and "data/actu.json" in self.path:
                    # Connexion coupée au milieu du fichier.
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", "5000")
                    self.end_headers()
                    self.wfile.write(b'{"mis_a_jour": "2027-02-01", "questions": [')
                    self.close_connection = True
                    return
                super().do_GET()

        self.serveur = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Gestion, directory=str(base / "www")))
        threading.Thread(target=self.serveur.serve_forever, daemon=True).start()
        self.url = f"http://127.0.0.1:{self.serveur.server_port}{PREFIXE}"
        self.actif = True

    def publier(self):
        if self.public.exists():
            shutil.rmtree(self.public)
        preparer(self.sources, self.public)
        # Le serveur de test date à la seconde : forcer une date nouvelle à chaque publication.
        self.publications = getattr(self, "publications", 0) + 1
        for f in self.public.rglob("*"):
            os.utime(f, (f.stat().st_atime, f.stat().st_mtime + 10 * self.publications))

    def arreter(self):
        if self.actif:
            self.serveur.shutdown()
            self.serveur.server_close()
            self.actif = False


@pytest.fixture(scope="module")
def navigateur():
    with sync_playwright() as p:
        nav = p.chromium.launch()
        yield nav
        nav.close()


@pytest.fixture
def site(tmp_path):
    s = Site(tmp_path)
    yield s
    s.arreter()


@pytest.fixture
def contexte(navigateur):
    ctx = navigateur.new_context(viewport={"width": 360, "height": 800}, is_mobile=True, has_touch=True, locale="fr-FR")
    yield ctx
    ctx.close()


@pytest.fixture
def page(contexte):
    p = contexte.new_page()
    p.erreurs_js = []
    p.on("pageerror", lambda e: p.erreurs_js.append(str(e)))
    p.on("dialog", lambda d: d.accept())
    yield p
    assert p.erreurs_js == []


def sans_debordement(page):
    assert page.evaluate("document.documentElement.scrollWidth <= 360"), page.url


def ouvrir(page, site, concours="bepc"):
    page.goto(site.url)
    page.locator(f"[data-concours={concours}]").click()
    expect(page.get_by_role("heading", name="S'entraîner par matière")).to_be_visible()


def attendre_service(page):
    page.evaluate("navigator.serviceWorker.ready")
    page.wait_for_function("navigator.serviceWorker.controller !== null")


def faire_serie(page, matiere="cg"):
    page.locator(f"[data-matiere={matiere}]").click()
    for _ in range(10):
        page.locator("[data-choix='0']").click()
        expect(page.locator(".correction")).to_be_visible()
        sans_debordement(page)
        page.get_by_role("button", name=re.compile("Question suivante|Voir mon score")).click()
    expect(page.get_by_role("heading", name="Série terminée")).to_be_visible()


def test_qcm_erreurs_fiches_suivi(page, site, tmp_path):
    ouvrir(page, site)
    sans_debordement(page)
    faire_serie(page)
    # Le texte des données n'est jamais interprété comme du HTML.
    page.get_by_role("link", name="S'entraîner").click()
    page.locator("[data-matiere=fr]").click()
    expect(page.locator("h1.question")).to_contain_text("<b>brut</b>")
    expect(page.locator("main b")).to_have_count(0)
    page.locator("[data-choix='0']").click()
    page.evaluate("() => { navigator.share = async (d) => { window.partage = d.text } }")
    page.get_by_role("button", name="Signaler une erreur").click()
    assert "fr-0" in page.evaluate("window.partage")

    page.get_by_role("link", name="S'entraîner").click()
    page.get_by_role("button", name=re.compile(r"Revoir \d+ erreur")).click()
    expect(page.get_by_text("Mes erreurs, question 1")).to_be_visible()

    page.get_by_role("link", name="Fiches").click()
    page.get_by_text("Fiche factice").click()
    expect(page.get_by_text("Premier point")).to_be_visible()
    sans_debordement(page)

    page.get_by_role("link", name="Suivi").click()
    sans_debordement(page)
    with page.expect_download() as telechargement:
        page.get_by_role("button", name="Exporter mon suivi").click()
    fichier = tmp_path / "suivi.json"
    telechargement.value.save_as(fichier)
    assert json.loads(fichier.read_text(encoding="utf-8"))["concours"] == "bepc"
    page.evaluate("localStorage.clear()")
    page.reload()
    page.locator("[data-concours=enam]").click()
    page.get_by_role("link", name="Suivi").click()
    page.locator("#fichier_suivi").set_input_files(fichier)
    expect(page.get_by_text("Suivi importé.")).to_be_visible()
    expect(page.locator("#lien_concours")).to_contain_text("BEPC")


def test_concours_blanc_complet(page, site):
    ouvrir(page, site)
    page.get_by_role("link", name="Concours blanc").click()
    page.get_by_role("button", name="Commencer le concours blanc").click()
    # 50 demandées, 12 par matière disponibles : 50 tirées sans doublon.
    expect(page.locator(".grille button")).to_have_count(50)
    ids = page.evaluate("JSON.parse(localStorage.getItem('concours_bf_2027')).examen_en_cours.ids")
    assert len(set(ids)) == 50
    for i in range(50):
        page.locator("[data-choix='1']").click()
        if i < 49:
            page.get_by_role("button", name="Suivante").click()
    sans_debordement(page)
    page.get_by_role("button", name="Terminer le concours blanc").click()
    expect(page.get_by_role("heading", name="Concours blanc terminé")).to_be_visible()
    page.locator("details summary").first.click()
    sans_debordement(page)


def test_reprise_et_temps_ecoule(page, site):
    ouvrir(page, site, "enam")
    page.get_by_role("link", name="Concours blanc").click()
    page.clock.install()
    page.get_by_role("button", name="Commencer le concours blanc").click()
    page.locator("[data-choix='2']").click()
    page.reload()
    expect(page.locator("[data-choix='2']")).to_have_attribute("aria-pressed", "true")
    # Écran verrouillé deux minutes sur un concours d'une minute.
    page.clock.fast_forward("02:00")
    expect(page.get_by_role("heading", name="Concours blanc terminé")).to_be_visible()


def test_suivi_illisible_et_fichier_casse(page, site):
    (site.public / "data/questions/fr.json").write_text("{oups", encoding="utf-8")
    page.goto(site.url)
    page.evaluate("localStorage.setItem('concours_bf_2027', '{oups')")
    page.reload()
    expect(page.get_by_text("Ton suivi enregistré était illisible")).to_be_visible()
    expect(page.get_by_text("Contenu indisponible pour le moment : Français")).to_be_visible()
    page.locator("[data-concours=bepc]").click()
    faire_serie(page)


def test_stockage_indisponible(page, site):
    page.add_init_script("Storage.prototype.setItem = () => { throw new Error('plein') }")
    ouvrir(page, site)
    expect(page.get_by_text("le suivi ne sera pas gardé")).to_be_visible()
    faire_serie(page)


def test_hors_ligne(page, contexte, site):
    page.goto(site.url)
    attendre_service(page)
    site.arreter()
    contexte.set_offline(True)
    page.reload()
    expect(page.get_by_text("Hors ligne")).to_be_visible()
    page.locator("[data-concours=bepc]").click()
    faire_serie(page)
    page.get_by_role("link", name="S'entraîner").click()
    faire_serie(page, "actu")


def lire_cache(page, chemin):
    return page.evaluate("async c => (await (await caches.match(c)).json())", chemin)


def test_mise_a_jour_interrompue_puis_reussie(page, site):
    page.goto(site.url)
    attendre_service(page)
    site.tronquer_actu = True
    page.reload()
    expect(page.get_by_role("heading", name="Quel concours prépares-tu ?")).to_be_visible()
    assert lire_cache(page, "data/actu.json")["mis_a_jour"] == "2027-01-01"
    page.locator("[data-concours=bepc]").click()
    expect(page.get_by_text("Actualité mise à jour le 01/01/2027")).to_be_visible()

    site.tronquer_actu = False
    ecrire(site.sources / "data/actu.json", {"mis_a_jour": "2027-02-01", "questions": [question("actu", 1)]})
    ecrire(site.sources / "data/questions/cg.json", [question("cg", n) for n in range(1, 16)])
    site.publier()
    page.reload()
    expect(page.get_by_text("Actualité mise à jour le 01/02/2027")).to_be_visible()
    # La banque modifiée arrive par versions.json sans nouvelle version de l'application.
    expect(page.locator("[data-matiere=cg] small")).to_have_text("15 questions")


def test_nouvelle_version_remplace_ancien_cache(page, site):
    page.goto(site.url)
    attendre_service(page)
    noms = lambda: page.evaluate("async () => (await caches.keys()).filter(n => n.includes('coquille'))")
    avant = noms()
    assert len(avant) == 1 and "__VERSION__" not in avant[0]
    page.evaluate("caches.open('autre-site')")
    style = site.sources / "style.css"
    style.write_text(style.read_text(encoding="utf-8") + "\n:root { --marque: v2; }\n", encoding="utf-8")
    site.publier()
    page.reload()
    # wait_for_function n'attend pas les promesses : on interroge en boucle.
    for _ in range(100):
        apres = noms()
        if len(apres) == 1 and apres != avant:
            break
        page.wait_for_timeout(100)
    assert len(apres) == 1 and apres != avant
    assert "autre-site" in page.evaluate("caches.keys()")
    page.reload()
    assert page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--marque').trim()") == "v2"


def test_poids_premier_chargement(site):
    assert sum(p.stat().st_size for p in site.public.rglob("*") if p.is_file()) < 2_000_000
    assert not (site.public / "tests").exists()


def donnees_reelles(racine: Path) -> None:
    shutil.copytree(RACINE / "data", racine / "data")


def grosses_donnees(racine: Path) -> None:
    """Environ 2300 questions et 150 concours factices."""
    ecrire_donnees(racine, par_matiere=254)
    ecrire(racine / "data/concours.json", [
        {"id": f"concours-{n}", "nom": f"Concours factice numéro {n}", "categorie": f"Catégorie {n % 8}",
         "base_liste": "liste factice", "niveaux": ["BAC"], "matieres": ["cg", "fr", "math", "actu"],
         "nb_questions": 50, "duree_min": 90, "indicatif": True} for n in range(150)])


def finir_examen(page):
    page.get_by_role("button", name="Commencer le concours blanc").click()
    page.get_by_role("button", name="Terminer le concours blanc").click()
    expect(page.get_by_role("heading", name="Concours blanc terminé")).to_be_visible()


def ids_en_cours(page):
    return page.evaluate("JSON.parse(localStorage.getItem('concours_bf_2027')).examen_en_cours.ids")


def test_donnees_reelles(page, contexte, tmp_path):
    site = Site(tmp_path, donnees_reelles)
    try:
        page.goto(site.url)
        attendre_service(page)
        page.wait_for_timeout(1000)
        # Premier chargement : chaque fichier n'est envoyé en entier qu'une fois.
        envois = [chemin for chemin, code in site.journal if code == 200 and chemin.startswith("data/")]
        assert sorted(envois) == sorted(set(envois)), envois
        concours = json.loads((RACINE / "data/concours.json").read_text(encoding="utf-8"))
        assert not page.get_by_text("Contenu indisponible").is_visible()
        for c in concours:
            page.goto(site.url + "#concours")
            page.locator("#recherche").fill(c["nom"])
            page.locator(f'[data-concours="{c["id"]}"]').click()
            sans_debordement(page)
            page.get_by_role("link", name="Concours blanc").click()
            if page.get_by_role("button", name="Nouveau concours blanc").count():
                page.get_by_role("button", name="Nouveau concours blanc").click()
            finir_examen(page)
            sans_debordement(page)
        page.get_by_role("link", name="Fiches").click()
        sans_debordement(page)
        page.get_by_role("link", name="S'entraîner").click()
        for m in concours[-1]["matieres"]:
            page.get_by_role("link", name="S'entraîner").click()
            page.locator(f"[data-matiere={m}]").click()
            expect(page.locator("h1.question")).to_be_visible()
            sans_debordement(page)
        site.arreter()
        contexte.set_offline(True)
        page.reload()
        expect(page.get_by_text("Hors ligne")).to_be_visible()
    finally:
        site.arreter()


def test_grand_volume_et_concours_relances(page, contexte, tmp_path):
    site = Site(tmp_path, grosses_donnees)
    try:
        # Processeur ralenti quatre fois, pour approcher un téléphone d'entrée de gamme.
        contexte.new_cdp_session(page).send("Emulation.setCPUThrottlingRate", {"rate": 4})
        durees = {}

        def mesurer(nom, action, attendu):
            debut = time.monotonic()
            action()
            expect(attendu).to_be_visible()
            durees[nom] = round(time.monotonic() - debut, 2)

        titre = page.get_by_role("heading", name="Quel concours prépares-tu ?")
        mesurer("ouverture", lambda: page.goto(site.url), titre)
        expect(page.locator("details.categorie")).to_have_count(8)
        expect(page.locator("[data-concours]")).to_have_count(0)
        sans_debordement(page)
        mesurer("recherche", lambda: page.locator("#recherche").fill("numero 149"),
                page.locator('[data-concours="concours-149"]'))
        page.locator('[data-concours="concours-149"]').click()
        page.get_by_role("link", name="Concours blanc").click()
        bouton = page.get_by_role("button", name="Commencer le concours blanc")
        mesurer("tirage", bouton.click, page.locator(".grille button").nth(49))
        premier = ids_en_cours(page)
        mesurer("choix", lambda: page.locator("[data-choix='0']").click(),
                page.locator("[data-choix='0'][aria-pressed=true]"))
        mesurer("correction", lambda: page.get_by_role("button", name="Terminer le concours blanc").click(),
                page.get_by_role("heading", name="Concours blanc terminé"))
        page.get_by_role("button", name="Nouveau concours blanc").click()
        bouton.click()
        # L'actualité factice n'a que 12 questions : elle revient forcément.
        hors_actu = lambda ids: {i for i in ids if not i.startswith("actu-")}
        assert not hors_actu(premier) & hors_actu(ids_en_cours(page))
        print("Durées (s), processeur x4 :", durees)
        assert max(durees.values()) < 4, durees
    finally:
        site.arreter()
