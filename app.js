// Interface : tout texte venant des données passe par textContent.
import {
  tirer_questions, calculer_score, temps_restant, charger_progres, exporter_progres,
  progres_vide, noter_reponse, erreurs_a_revoir, marquer_vues, grouper_concours,
} from "./logique.js";

const NOMS_MATIERES = {
  cg: "Culture générale", fr: "Français", math: "Mathématiques", psy: "Psychotechnique", actu: "Actualité",
  droit: "Droit", fin: "Finances publiques", ped: "Pédagogie", san: "Santé", sci: "Sciences",
};
const LETTRES = ["A", "B", "C", "D"];
const CLE = "concours_bf_2027";
const TAILLE_SERIE = 10;

const etat = {
  concours: [], fiches: [], banques: {}, actu_date: null,
  indisponibles: [], progres: progres_vide(),
  stockage_ok: true, message_suivi: null,
  serie: null, resultat: null, installation: null, recherche: "",
};
const contenu = document.getElementById("contenu");

// ---------- Outils d'affichage ----------

function el(balise, attributs = {}, ...enfants) {
  const noeud = document.createElement(balise);
  for (const [nom, valeur] of Object.entries(attributs)) {
    if (valeur === null || valeur === undefined || valeur === false) continue;
    if (nom.startsWith("on")) noeud.addEventListener(nom.slice(2), valeur);
    else noeud.setAttribute(nom, valeur === true ? "" : valeur);
  }
  // Les chaînes deviennent des nœuds texte, jamais du HTML.
  noeud.append(...enfants.flat().filter((e) => e !== null && e !== undefined && e !== false));
  return noeud;
}
const bouton = (texte, action, attributs = {}) =>
  el("button", { type: "button", class: "bouton", onclick: action, ...attributs }, texte);
const date_fr = (iso) => /^\d{4}-\d{2}-\d{2}/.test(iso ?? "") ? iso.slice(0, 10).split("-").reverse().join("/") : "date inconnue";
const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;
const nom_matiere = (m) => NOMS_MATIERES[m] ?? m;
const aujourd_hui = () => {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, "0")).join("-");
};

// ---------- Suivi ----------

function lire_suivi() {
  try {
    const texte = localStorage.getItem(CLE);
    const { progres, erreur } = charger_progres(texte);
    etat.progres = progres;
    if (erreur) {
      localStorage.setItem(`${CLE}_illisible`, texte);
      etat.message_suivi = "Ton suivi enregistré était illisible. Un suivi vide a été ouvert. Si tu as un fichier de sauvegarde, importe-le dans Suivi.";
    }
  } catch {
    etat.stockage_ok = false;
  }
}

function sauver_suivi() {
  try {
    localStorage.setItem(CLE, exporter_progres(etat.progres));
    etat.stockage_ok = true;
  } catch {
    etat.stockage_ok = false;
  }
  afficher_bandeaux();
}

// ---------- Données ----------

const question_valide = (q) => q && typeof q.id === "string" && typeof q.question === "string"
  && Array.isArray(q.niveaux) && Array.isArray(q.choix) && q.choix.length === 4
  && Number.isInteger(q.reponse) && q.reponse >= 0 && q.reponse <= 3;

async function lire_json(chemin) {
  const reponse = await fetch(chemin, { cache: "no-cache" });
  if (!reponse.ok) throw new Error(`${chemin} : ${reponse.status}`);
  return reponse.json();
}

async function charger_donnees() {
  const indisponibles = [];
  // Un fichier défaillant est signalé ; la version déjà en mémoire est gardée.
  const essayer = async (chemin, nom, traiter) => {
    try {
      traiter(await lire_json(chemin));
    } catch (erreur) {
      console.warn(erreur);
      indisponibles.push(nom);
    }
  };
  const liste = (x) => {
    if (!Array.isArray(x)) throw new Error("liste attendue");
    return x;
  };
  await Promise.all([
    essayer("data/concours.json", "liste des concours", (x) => {
      etat.concours = liste(x).filter((c) => c && Array.isArray(c.matieres) && Array.isArray(c.niveaux));
    }),
    essayer("data/fiches.json", "fiches", (x) => {
      etat.fiches = liste(x).filter((f) => f && Array.isArray(f.points));
    }),
    essayer("data/actu.json", nom_matiere("actu"), (x) => {
      etat.banques.actu = liste(x?.questions).filter(question_valide);
      etat.actu_date = x.mis_a_jour;
    }),
    ...Object.keys(NOMS_MATIERES).filter((m) => m !== "actu").map((m) =>
      essayer(`data/questions/${m}.json`, nom_matiere(m), (x) => {
        etat.banques[m] = liste(x).filter(question_valide);
      })),
  ]);
  etat.indisponibles = indisponibles.filter((nom) => {
    const matiere = Object.keys(NOMS_MATIERES).find((m) => NOMS_MATIERES[m] === nom);
    return !matiere || !etat.banques[matiere];
  });
}

const banque_entiere = () => Object.values(etat.banques).flat();
const concours_choisi = () => etat.concours.find((c) => c.id === etat.progres.concours);
const questions_de = (c, matiere) =>
  (etat.banques[matiere] ?? []).filter((q) => q.niveaux.some((n) => c.niveaux.includes(n)));

function afficher_bandeaux() {
  const textes = [];
  if (!navigator.onLine) {
    textes.push(`Hors ligne : tu travailles avec le contenu enregistré. Actualité du ${date_fr(etat.actu_date)}.`);
  }
  if (!etat.stockage_ok) {
    textes.push("Le téléphone refuse l'enregistrement : tu peux t'entraîner, mais le suivi ne sera pas gardé.");
  }
  if (etat.message_suivi) textes.push(etat.message_suivi);
  if (etat.indisponibles.length) {
    textes.push(`Contenu indisponible pour le moment : ${etat.indisponibles.join(", ")}. Reconnecte-toi puis rouvre l'application.`);
  }
  document.getElementById("bandeaux").replaceChildren(...textes.map((t) => el("p", { class: "bandeau" }, t)));
}

// ---------- Question commune au QCM et au concours blanc ----------

function liste_choix(q, { choisi, corrige, au_choix }) {
  return el("div", { class: "choix", role: "group", "aria-label": "Réponses possibles" },
    q.choix.map((texte, i) => {
      let classe = null;
      if (corrige && i === q.reponse) classe = "juste";
      else if (corrige && i === choisi) classe = "faux";
      return el("button", {
        type: "button", class: classe, "data-choix": i, disabled: corrige,
        "aria-pressed": String(choisi === i), onclick: () => au_choix?.(i),
      }, el("span", { class: "bulle", "aria-hidden": "true" }, LETTRES[i]), el("span", {}, String(texte)));
    }));
}

async function signaler_erreur(q, retour) {
  const texte = `Concours directs 2027 : je pense qu'il y a une erreur dans la question ${q.id}. « ${q.question} » Voici le problème : `;
  try {
    if (navigator.share) {
      await navigator.share({ text: texte });
      return;
    }
    await navigator.clipboard.writeText(texte);
    retour.textContent = "Message copié. Colle-le dans WhatsApp ou un SMS.";
  } catch (erreur) {
    if (erreur.name === "AbortError") return;
    retour.textContent = `Envoie ce message à la personne qui t'a donné l'application : ${texte}`;
  }
}

function explication(q, choisi) {
  const bon = choisi === q.reponse;
  const retour = el("p", { class: "discret", role: "status" });
  const titre = bon ? "Bonne réponse" : `${choisi === undefined ? "Sans réponse" : "Mauvaise réponse"}. La bonne réponse est ${LETTRES[q.reponse]}.`;
  const source = /^https?:\/\//.test(q.source ?? "")
    ? el("p", {}, el("a", { href: q.source, target: "_blank", rel: "noopener noreferrer" }, "Voir la source")) : null;
  return el("div", { class: bon ? "correction" : "correction faux" },
    el("h2", { tabindex: "-1" }, titre),
    el("p", {}, String(q.explication ?? "")),
    source,
    q.matiere === "actu" ? el("p", { class: "discret" }, `Vérifié le ${date_fr(q.verifie_le)}`) : null,
    el("button", { type: "button", class: "lien_bouton", onclick: () => signaler_erreur(q, retour) }, "Signaler une erreur"),
    retour);
}

// ---------- Écrans ----------

function ecran_concours() {
  if (!etat.concours.length) {
    return [el("h1", {}, "Aucun contenu disponible"),
      el("p", {}, "Connecte-toi à Internet puis réessaie."),
      bouton("Réessayer", () => location.reload())];
  }
  const resultats = el("div", {});
  const compte = el("p", { class: "discret", role: "status" });
  const choisir = (c) => {
    etat.progres = { ...etat.progres, concours: c.id };
    etat.serie = null;
    etat.recherche = "";
    sauver_suivi();
    aller("accueil");
  };
  const lignes = (liste) => el("ul", { class: "liste" }, liste.map((c) => el("li", {},
    el("button", { type: "button", class: "ligne", "data-concours": c.id, onclick: () => choisir(c) },
      el("span", {}, String(c.nom)), el("small", {}, c.niveaux.join(" et "))))));
  const remplir = () => {
    const groupes = grouper_concours(etat.concours, etat.recherche);
    const total = groupes.reduce((t, g) => t + g.liste.length, 0);
    compte.textContent = total ? `${total} concours` : "Aucun concours ne correspond. Essaie un mot plus court.";
    // Longue liste : catégories repliées tant qu'on ne cherche pas.
    const replier = groupes.length > 1 && total > 12 && !etat.recherche.trim();
    resultats.replaceChildren(...groupes.map((g) => {
      if (groupes.length === 1) return lignes(g.liste);
      const bloc = el("details", { class: "categorie", open: !replier },
        el("summary", {}, `${g.categorie} (${g.liste.length})`));
      // Les lignes ne sont créées qu'à l'ouverture.
      const garnir = () => { if (bloc.open && bloc.childElementCount === 1) bloc.append(lignes(g.liste)); };
      bloc.addEventListener("toggle", garnir);
      garnir();
      return bloc;
    }));
  };
  const champ = el("input", {
    type: "search", id: "recherche", value: etat.recherche, autocomplete: "off",
    placeholder: "Exemple : santé, ENAM, police",
    oninput: () => { etat.recherche = champ.value; remplir(); },
  });
  remplir();
  return [
    el("h1", {}, "Quel concours prépares-tu ?"),
    el("p", { class: "discret" }, "Tu pourras changer à tout moment en touchant son nom en haut de l'écran."),
    el("label", { for: "recherche" }, "Chercher un concours"),
    champ, compte, resultats,
  ];
}

function lancer_serie(titre, questions) {
  etat.serie = { titre, questions, position: 0, reponses: {} };
  aller("quiz");
}

function serie_matiere(c, matiere) {
  lancer_serie(nom_matiere(matiere),
    tirer_questions(etat.banques[matiere] ?? [], [matiere], c.niveaux, TAILLE_SERIE, Math.random, etat.progres.vues));
}

function ecran_accueil(c) {
  const erreurs = erreurs_a_revoir(etat.progres, c.matieres.flatMap((m) => questions_de(c, m)));
  return [
    el("h1", {}, "S'entraîner par matière"),
    el("p", { class: "discret" }, `Séries de ${TAILLE_SERIE} questions avec correction. Actualité mise à jour le ${date_fr(etat.actu_date)}.`),
    el("ul", { class: "liste" }, c.matieres.map((m) => {
      const n = questions_de(c, m).length;
      return el("li", {}, el("button", {
        type: "button", class: "ligne", "data-matiere": m, disabled: n === 0, onclick: () => serie_matiere(c, m),
      }, el("span", {}, nom_matiere(m)), el("small", {}, n ? pluriel(n, "question") : "bientôt")));
    })),
    el("h2", {}, "Revoir mes erreurs"),
    erreurs.length
      ? bouton(`Revoir ${pluriel(erreurs.length, "erreur")}`, () => lancer_serie("Mes erreurs", erreurs.slice(0, TAILLE_SERIE)))
      : el("p", { class: "discret" }, "Aucune erreur à revoir pour le moment."),
    etat.installation ? el("div", { class: "actions" }, bouton("Installer sur le téléphone", async () => {
      const invite = etat.installation;
      etat.installation = null;
      await invite.prompt();
      afficher();
    }, { class: "bouton secondaire" })) : null,
  ];
}

function ecran_quiz() {
  const s = etat.serie;
  if (!s) return null;
  if (s.position >= s.questions.length) {
    const score = calculer_score(s.questions, s.reponses);
    return [
      el("h1", {}, "Série terminée"),
      el("p", { class: "note" }, `${score.juste} / ${score.total}`),
      el("p", {}, "Les questions manquées sont rangées dans « Revoir mes erreurs »."),
      el("div", { class: "actions" }, bouton("Choisir une autre série", () => aller("accueil"))),
    ];
  }
  const q = s.questions[s.position];
  const choisi = s.reponses[q.id];
  const corrige = choisi !== undefined;
  return [
    el("p", { class: "discret" }, `${s.titre}, question ${s.position + 1} sur ${s.questions.length}`),
    el("h1", { class: "question" }, q.question),
    liste_choix(q, {
      choisi, corrige,
      au_choix: (i) => {
        s.reponses[q.id] = i;
        etat.progres = noter_reponse(etat.progres, q, i);
        sauver_suivi();
        afficher();
        contenu.querySelector(".correction h2")?.focus({ preventScroll: true });
        contenu.querySelector(".correction")?.scrollIntoView({ block: "nearest" });
      },
    }),
    corrige ? explication(q, choisi) : null,
    corrige ? el("div", { class: "actions" }, bouton(
      s.position + 1 < s.questions.length ? "Question suivante" : "Voir mon score",
      () => { s.position++; afficher(true); })) : null,
  ];
}

// ---------- Concours blanc ----------

function demarrer_examen(c, duree_min) {
  const questions = tirer_questions(banque_entiere(), c.matieres, c.niveaux, c.nb_questions, Math.random, etat.progres.vues);
  etat.progres = {
    ...etat.progres,
    examen_en_cours: { concours: c.id, ids: questions.map((q) => q.id), reponses: {}, position: 0, fin_ms: Date.now() + duree_min * 60000 },
  };
  etat.resultat = null;
  sauver_suivi();
  afficher(true);
}

function questions_examen() {
  const par_id = new Map(banque_entiere().map((q) => [q.id, q]));
  return etat.progres.examen_en_cours.ids.map((id) => par_id.get(id)).filter(Boolean);
}

function terminer_examen() {
  const examen = etat.progres.examen_en_cours;
  const questions = questions_examen();
  etat.progres = { ...etat.progres, examen_en_cours: null };
  if (questions.length) {
    const score = calculer_score(questions, examen.reponses);
    etat.progres = marquer_vues(etat.progres, questions);
    for (const q of questions) {
      if (examen.reponses[q.id] !== undefined) etat.progres = noter_reponse(etat.progres, q, examen.reponses[q.id]);
    }
    etat.progres.examens = [...etat.progres.examens,
      { date: aujourd_hui(), concours: examen.concours, juste: score.juste, total: score.total }].slice(-50);
    etat.resultat = { questions, reponses: examen.reponses, score };
  }
  sauver_suivi();
  aller(questions.length ? "resultat" : "examen");
}

const format_temps = (s) => {
  const h = Math.floor(s / 3600);
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  return `${h ? `${h} h ` : ""}${m}:${String(s % 60).padStart(2, "0")}`;
};

// Appelé chaque seconde et au réveil de l'écran.
function surveiller_temps() {
  const examen = etat.progres.examen_en_cours;
  if (!examen || !Object.values(etat.banques).some((b) => b.length)) return;
  const reste = temps_restant(examen.fin_ms, Date.now());
  const affichage = document.getElementById("temps");
  if (affichage) affichage.textContent = format_temps(reste);
  if (reste === 0) terminer_examen();
}

function ecran_examen(c) {
  const examen = etat.progres.examen_en_cours;
  if (!examen) {
    const possibles = c.matieres.flatMap((m) => questions_de(c, m));
    const disponibles = Math.min(possibles.length, c.nb_questions);
    const neuves = possibles.filter((q) => !etat.progres.vues[q.id]).length;
    const duree = el("input", { type: "number", id: "duree", min: 1, max: 300, value: c.duree_min, inputmode: "numeric" });
    return [
      el("h1", {}, "Concours blanc"),
      el("p", {}, `${c.nom} : ${pluriel(disponibles, "question")}, sans correction avant la fin. Le temps continue de courir si l'écran se verrouille.`),
      el("p", { class: "discret" }, neuves
        ? `Tu peux le refaire autant de fois que tu veux. ${pluriel(neuves, "question")} pas encore ${neuves > 1 ? "vues" : "vue"} : elles passent en premier.`
        : "Tu as vu toutes les questions : les moins travaillées passent en premier."),
      c.base_liste ? el("p", { class: "discret" }, `Base de la liste : ${c.base_liste}`) : null,
      c.indicatif ? el("p", { class: "discret" }, "Durée et barème indicatifs, en attente d'un communiqué officiel. Barème utilisé : 1 point par bonne réponse, note ramenée sur 20.") : null,
      el("label", { for: "duree" }, "Durée en minutes"),
      duree,
      el("div", { class: "actions" }, bouton("Commencer le concours blanc", () => {
        const minutes = Math.round(Number(duree.value));
        demarrer_examen(c, minutes >= 1 && minutes <= 300 ? minutes : c.duree_min);
      }, { disabled: disponibles === 0 })),
    ];
  }
  const questions = questions_examen();
  if (!questions.length) {
    return [el("h1", {}, "Concours blanc interrompu"),
      el("p", {}, "Ses questions ne sont plus disponibles."),
      bouton("Abandonner ce concours blanc", terminer_examen)];
  }
  const position = Math.min(examen.position, questions.length - 1);
  const q = questions[position];
  const aller_a = (i) => { examen.position = i; sauver_suivi(); afficher(true); };
  const repondues = questions.filter((x) => examen.reponses[x.id] !== undefined).length;
  return [
    el("div", { class: "chrono" },
      el("span", {}, `${repondues} sur ${questions.length} répondues`),
      el("strong", { id: "temps", role: "timer" }, format_temps(temps_restant(examen.fin_ms, Date.now())))),
    el("p", { class: "discret" }, `${nom_matiere(q.matiere)}, question ${position + 1} sur ${questions.length}`),
    el("h1", { class: "question" }, q.question),
    liste_choix(q, {
      choisi: examen.reponses[q.id],
      au_choix: (i) => {
        examen.reponses[q.id] = i;
        sauver_suivi();
        afficher();
        contenu.querySelector(`[data-choix="${i}"]`)?.focus({ preventScroll: true });
      },
    }),
    el("div", { class: "actions" },
      bouton("Précédente", () => aller_a(position - 1), { class: "bouton secondaire", disabled: position === 0 }),
      bouton("Suivante", () => aller_a(position + 1), { disabled: position === questions.length - 1 })),
    el("h2", {}, "Feuille de réponses"),
    el("div", { class: "grille" }, questions.map((x, i) => el("button", {
      type: "button", class: examen.reponses[x.id] !== undefined ? "remplie" : null,
      "aria-current": String(i === position), onclick: () => aller_a(i),
      "aria-label": `Question ${i + 1}, ${examen.reponses[x.id] !== undefined ? "répondue" : "sans réponse"}`,
    }, String(i + 1)))),
    el("div", { class: "actions" }, bouton("Terminer le concours blanc", () => {
      const vides = questions.length - repondues;
      if (confirm(vides ? `${pluriel(vides, "question")} sans réponse. Terminer quand même ?` : "Terminer et voir la correction ?")) terminer_examen();
    }, { class: "bouton secondaire" })),
  ];
}

const sur_20 = (juste, total) => (total ? Math.round((juste * 200) / total) / 10 : 0).toLocaleString("fr-FR");

function ecran_resultat() {
  const r = etat.resultat;
  if (!r) return null;
  return [
    el("h1", {}, "Concours blanc terminé"),
    el("p", { class: "note" }, `${sur_20(r.score.juste, r.score.total)} / 20`),
    el("p", {}, `${r.score.juste} bonnes réponses sur ${r.score.total}.`),
    el("table", {},
      el("thead", {}, el("tr", {}, el("th", {}, "Matière"), el("th", {}, "Score"))),
      el("tbody", {}, Object.entries(r.score.par_matiere).map(([m, s]) =>
        el("tr", {}, el("td", {}, nom_matiere(m)), el("td", {}, `${s.juste} / ${s.total}`))))),
    el("div", { class: "actions" }, bouton("Nouveau concours blanc", () => { etat.resultat = null; aller("examen"); })),
    el("h2", {}, "Correction"),
    r.questions.map((q, i) => {
      const choisi = r.reponses[q.id];
      return el("details", {},
        el("summary", {}, `${i + 1}. ${choisi === q.reponse ? "Juste" : "Faux"} : ${q.question}`),
        liste_choix(q, { choisi, corrige: true }),
        explication(q, choisi));
    }),
  ];
}

// ---------- Fiches et suivi ----------

function ecran_fiches(c) {
  const blocs = c.matieres.map((m) => {
    const fiches = etat.fiches.filter((f) => f.matiere === m);
    return fiches.length ? el("section", {}, el("h2", {}, nom_matiere(m)), fiches.map((f) =>
      el("details", {}, el("summary", {}, String(f.titre)), el("ul", {}, f.points.map((p) => el("li", {}, String(p))))))) : null;
  }).filter(Boolean);
  return [el("h1", {}, "Fiches de cours"),
    blocs.length ? blocs : el("p", {}, "Aucune fiche pour ce concours pour le moment.")];
}

function exporter_fichier() {
  const url = URL.createObjectURL(new Blob([exporter_progres(etat.progres)], { type: "application/json" }));
  el("a", { href: url, download: `suivi-concours-${aujourd_hui()}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function importer_fichier(fichier, retour) {
  try {
    if (fichier.size > 2_000_000) throw new Error("Fichier trop gros pour être un suivi.");
    const texte = await fichier.text();
    const { progres, erreur } = charger_progres(texte);
    if (erreur || !texte) throw new Error(erreur ?? "Le fichier est vide.");
    if (!confirm("Remplacer le suivi de ce téléphone par celui du fichier ?")) return;
    etat.progres = progres;
    etat.message_suivi = null;
    etat.serie = null;
    sauver_suivi();
    afficher();
    document.getElementById("retour_import").textContent = "Suivi importé.";
  } catch (erreur) {
    retour.textContent = `Import impossible. ${erreur.message}`;
  }
}

function ecran_suivi() {
  const vues = etat.progres.vues;
  const lignes = Object.keys(NOMS_MATIERES).map((m) => {
    const faites = (etat.banques[m] ?? []).map((q) => vues[q.id]).filter(Boolean);
    const juste = faites.reduce((t, v) => t + v.juste, 0);
    const essais = faites.reduce((t, v) => t + v.juste + v.faux, 0);
    return essais ? el("tr", {}, el("td", {}, nom_matiere(m)), el("td", {}, String(faites.length)),
      el("td", {}, `${Math.round((juste * 100) / essais)} %`)) : null;
  }).filter(Boolean);
  const retour = el("p", { id: "retour_import", role: "status" });
  const champ = el("input", {
    type: "file", id: "fichier_suivi", accept: ".json,application/json", hidden: true,
    onchange: () => champ.files[0] && importer_fichier(champ.files[0], retour),
  });
  const examens = [...etat.progres.examens].reverse().slice(0, 10);
  return [
    el("h1", {}, "Mon suivi"),
    lignes.length ? el("table", {},
      el("thead", {}, el("tr", {}, el("th", {}, "Matière"), el("th", {}, "Vues"), el("th", {}, "Réussite"))),
      el("tbody", {}, lignes)) : el("p", {}, "Fais une première série : tes résultats apparaîtront ici."),
    el("h2", {}, "Concours blancs"),
    examens.length ? el("ul", { class: "liste" }, examens.map((e) => el("li", { class: "ligne" },
      el("span", {}, etat.concours.find((c) => c.id === e.concours)?.nom ?? e.concours, el("br"),
        el("small", {}, date_fr(e.date))),
      el("strong", {}, `${sur_20(e.juste, e.total)} / 20`)))) : el("p", { class: "discret" }, "Aucun concours blanc terminé."),
    el("h2", {}, "Sauvegarde"),
    el("p", {}, "Le suivi reste sur ce téléphone. Effacer les données de Chrome le supprime : exporte-le de temps en temps."),
    el("div", { class: "actions" },
      bouton("Exporter mon suivi", exporter_fichier),
      bouton("Importer un suivi", () => champ.click(), { class: "bouton secondaire" })),
    champ, retour,
  ];
}

// ---------- Navigation ----------

const ONGLETS = { accueil: "accueil", quiz: "accueil", examen: "examen", resultat: "examen", fiches: "fiches", suivi: "suivi" };

function afficher(nouvel_ecran = false) {
  let route = location.hash.slice(1) || "accueil";
  const c = concours_choisi();
  if (!c) route = "concours";
  const ecrans = {
    concours: ecran_concours, accueil: () => ecran_accueil(c), quiz: ecran_quiz,
    examen: () => ecran_examen(c), resultat: ecran_resultat, fiches: () => ecran_fiches(c), suivi: ecran_suivi,
  };
  const noeuds = ecrans[route]?.() ?? ecran_accueil(c);
  contenu.replaceChildren(...noeuds.flat().filter(Boolean));

  const lien = document.getElementById("lien_concours");
  lien.hidden = !c;
  lien.textContent = c ? `${c.nom} (changer)` : "";
  for (const a of document.querySelectorAll("[data-onglet]")) {
    if (a.dataset.onglet === ONGLETS[route]) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  afficher_bandeaux();
  if (nouvel_ecran) {
    scrollTo(0, 0);
    contenu.focus({ preventScroll: true });
  }
}

function aller(route) {
  if (location.hash === `#${route}`) afficher(true);
  else location.hash = route;
}

// ---------- Hors ligne ----------

const demander_synchro = () => {
  if (navigator.onLine) navigator.serviceWorker?.ready.then((r) => r.active?.postMessage({ type: "synchroniser" }));
};

// Ne pas redessiner pendant qu'on répond.
async function rafraichir() {
  await charger_donnees();
  const saisie = document.activeElement?.tagName === "INPUT";
  if (!saisie && !["#quiz", "#examen", "#resultat"].includes(location.hash)) afficher();
  else afficher_bandeaux();
}

async function demarrer() {
  lire_suivi();
  await charger_donnees();
  addEventListener("hashchange", () => afficher(true));
  addEventListener("online", () => { rafraichir(); demander_synchro(); });
  addEventListener("offline", afficher_bandeaux);
  document.addEventListener("visibilitychange", surveiller_temps);
  setInterval(surveiller_temps, 500);
  afficher();
  surveiller_temps();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("message", (e) => {
      if (e.data?.type === "donnees_mises_a_jour") rafraichir();
    });
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" })
      .catch((erreur) => console.warn("Mode hors ligne indisponible", erreur));
  }
  demander_synchro();
}

addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  etat.installation = e;
  if (location.hash === "" || location.hash === "#accueil") afficher();
});

demarrer().catch((erreur) => {
  console.error(erreur);
  contenu.replaceChildren(el("h1", {}, "L'application n'a pas pu démarrer"),
    el("p", {}, "Vérifie ta connexion puis réessaie."), bouton("Réessayer", () => location.reload()));
});
