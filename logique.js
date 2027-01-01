// Logique pure : aucun accès au DOM, au réseau ni au stockage.

const est_objet = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const entier_positif = (v) => (Number.isInteger(v) && v > 0 ? v : 0);

function melanger(liste, alea) {
  const copie = [...liste];
  for (let i = copie.length - 1; i > 0; i--) {
    const j = Math.floor(alea() * (i + 1));
    [copie[i], copie[j]] = [copie[j], copie[i]];
  }
  return copie;
}

// Tire au plus n questions sans doublon, réparties à tour de rôle entre les matières.
// Dans chaque matière, les jamais vues passent d'abord, puis les moins travaillées.
export function tirer_questions(banque, matieres, niveau, n, alea = Math.random, vues = {}) {
  const niveaux = [niveau].flat();
  const vus = new Set();
  const rang_vue = (q) => (vues[q.id] ? 1 + vues[q.id].juste + vues[q.id].faux : 0);
  const groupes = matieres.map((matiere) => melanger(
    banque.filter((q) => {
      if (q.matiere !== matiere || vus.has(q.id)) return false;
      if (!q.niveaux.some((x) => niveaux.includes(x))) return false;
      vus.add(q.id);
      return true;
    }),
    alea,
  ).sort((a, b) => rang_vue(a) - rang_vue(b)));
  const tirage = groupes.map(() => []);
  let reste = n;
  for (let rang = 0; reste > 0 && groupes.some((g) => rang < g.length); rang++) {
    groupes.forEach((groupe, i) => {
      if (reste > 0 && rang < groupe.length) {
        tirage[i].push(groupe[rang]);
        reste--;
      }
    });
  }
  return tirage.flat();
}

// Marque les questions présentées, même restées sans réponse.
export function marquer_vues(progres, questions) {
  const vues = { ...progres.vues };
  for (const q of questions) vues[q.id] ??= { juste: 0, faux: 0, a_revoir: false };
  return { ...progres, vues };
}

// Comparaison sans accents ni majuscules.
export function normaliser(texte) {
  return String(texte ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

// Concours dont le nom, la catégorie ou la base contient tous les mots cherchés, groupés par catégorie.
export function grouper_concours(concours, recherche = "") {
  const mots = normaliser(recherche).split(/\s+/).filter(Boolean);
  const groupes = new Map();
  for (const c of concours) {
    const texte = normaliser(`${c.nom} ${c.categorie ?? ""} ${c.base_liste ?? ""}`);
    if (!mots.every((mot) => texte.includes(mot))) continue;
    const categorie = c.categorie?.trim() || "Autres concours";
    if (!groupes.has(categorie)) groupes.set(categorie, []);
    groupes.get(categorie).push(c);
  }
  return [...groupes].map(([categorie, liste]) => ({ categorie, liste }));
}

// reponses : { id de question : indice choisi }
export function calculer_score(questions, reponses) {
  const score = { juste: 0, total: questions.length, par_matiere: {} };
  for (const q of questions) {
    const ligne = (score.par_matiere[q.matiere] ??= { juste: 0, total: 0 });
    ligne.total++;
    if (reponses[q.id] === q.reponse) {
      ligne.juste++;
      score.juste++;
    }
  }
  return score;
}

// Calculé à partir de l'heure de fin : le temps court même écran verrouillé.
export function temps_restant(fin_ms, maintenant_ms) {
  const secondes = Math.ceil((fin_ms - maintenant_ms) / 1000);
  return secondes > 0 ? secondes : 0;
}

export function progres_vide() {
  return { version: 1, concours: null, vues: {}, examens: [], examen_en_cours: null };
}

function nettoyer_examen(e) {
  if (!est_objet(e) || typeof e.concours !== "string" || !Array.isArray(e.ids)) return null;
  if (!Number.isFinite(e.fin_ms) || !e.ids.every((id) => typeof id === "string")) return null;
  const reponses = Object.fromEntries(Object.entries(est_objet(e.reponses) ? e.reponses : {})
    .filter(([, choix]) => Number.isInteger(choix) && choix >= 0 && choix <= 3));
  return { concours: e.concours, ids: e.ids, reponses, position: entier_positif(e.position), fin_ms: e.fin_ms };
}

export function charger_progres(texte) {
  if (texte === null || texte === undefined || texte === "") return { progres: progres_vide(), erreur: null };
  let brut;
  try {
    brut = JSON.parse(texte);
  } catch {
    return { progres: progres_vide(), erreur: "Suivi illisible : le fichier n'est pas un JSON valide." };
  }
  if (!est_objet(brut) || brut.version !== 1 || !est_objet(brut.vues) || !Array.isArray(brut.examens)) {
    return { progres: progres_vide(), erreur: "Suivi illisible : ce n'est pas un suivi de cette application." };
  }
  const progres = progres_vide();
  if (typeof brut.concours === "string") progres.concours = brut.concours;
  progres.vues = Object.fromEntries(Object.entries(brut.vues)
    .filter(([, v]) => est_objet(v))
    .map(([id, v]) => [id, { juste: entier_positif(v.juste), faux: entier_positif(v.faux), a_revoir: v.a_revoir === true }]));
  progres.examens = brut.examens
    .filter((e) => est_objet(e) && typeof e.date === "string" && typeof e.concours === "string"
      && Number.isInteger(e.juste) && Number.isInteger(e.total) && e.total > 0)
    .map(({ date, concours, juste, total }) => ({ date, concours, juste, total }));
  progres.examen_en_cours = nettoyer_examen(brut.examen_en_cours);
  return { progres, erreur: null };
}

export function exporter_progres(progres) {
  return JSON.stringify(progres);
}

// Renvoie un nouveau suivi après une réponse à une question.
export function noter_reponse(progres, question, choix) {
  const avant = progres.vues[question.id] ?? { juste: 0, faux: 0, a_revoir: false };
  const bon = choix === question.reponse;
  const apres = { juste: avant.juste + (bon ? 1 : 0), faux: avant.faux + (bon ? 0 : 1), a_revoir: !bon };
  return { ...progres, vues: { ...progres.vues, [question.id]: apres } };
}

export function erreurs_a_revoir(progres, banque) {
  return banque.filter((q) => progres.vues[q.id]?.a_revoir);
}
