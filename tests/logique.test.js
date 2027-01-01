import { test } from "node:test";
import assert from "node:assert/strict";
import {
  tirer_questions, calculer_score, temps_restant, charger_progres,
  exporter_progres, progres_vide, noter_reponse, erreurs_a_revoir, marquer_vues, grouper_concours,
} from "../logique.js";

const question = (matiere, i, niveaux = ["BEPC"]) => ({
  id: `${matiere}-${i}`, matiere, niveaux,
  question: `q${i}`, choix: ["a", "b", "c", "d"], reponse: 1,
});
const banque = [
  ...Array.from({ length: 12 }, (_, i) => question("cg", i)),
  question("fr", 1, ["BAC"]),
];

test("tirage sans doublon : 12 questions pour 50 demandées", () => {
  const tirage = tirer_questions([...banque, banque[0]], ["cg"], "BEPC", 50);
  assert.equal(tirage.length, 12);
  assert.equal(new Set(tirage.map((q) => q.id)).size, 12);
});

test("tirage : filtre le niveau et les matières, répartit entre matières", () => {
  assert.equal(tirer_questions(banque, ["fr"], "BEPC", 5).length, 0);
  assert.equal(tirer_questions(banque, ["fr"], ["BEPC", "BAC"], 5).length, 1);
  const mixte = tirer_questions(banque, ["cg", "fr"], ["BEPC", "BAC"], 4);
  assert.equal(mixte.length, 4);
  assert.equal(mixte.filter((q) => q.matiere === "fr").length, 1);
});

test("score par matière, question sans réponse comptée fausse", () => {
  const qs = [question("cg", 1), question("cg", 2), question("fr", 3)];
  const score = calculer_score(qs, { "cg-1": 1, "fr-3": 0 });
  assert.deepEqual(score, {
    juste: 1, total: 3,
    par_matiere: { cg: { juste: 1, total: 2 }, fr: { juste: 0, total: 1 } },
  });
});

test("temps restant : jamais négatif", () => {
  assert.equal(temps_restant(1000, 5000), 0);
  assert.equal(temps_restant(61000, 1000), 60);
  assert.equal(temps_restant(NaN, 1000), 0);
});

test("texte corrompu : progrès vide avec erreur", () => {
  for (const texte of ["{oups", "42", "null", "[]", '{"version":9}']) {
    const { progres, erreur } = charger_progres(texte);
    assert.deepEqual(progres, progres_vide());
    assert.ok(erreur, texte);
  }
  assert.equal(charger_progres(null).erreur, null);
});

test("export puis import à l'identique", () => {
  let progres = progres_vide();
  progres.concours = "bepc";
  progres = noter_reponse(progres, question("cg", 1), 0);
  progres = noter_reponse(progres, question("cg", 2), 1);
  progres.examens.push({ date: "2027-01-01", concours: "bepc", juste: 3, total: 5 });
  progres.examen_en_cours = { concours: "bepc", ids: ["cg-1"], reponses: { "cg-1": 2 }, position: 0, fin_ms: 123 };
  const retour = charger_progres(exporter_progres(progres));
  assert.equal(retour.erreur, null);
  assert.deepEqual(retour.progres, progres);
});

test("une erreur reste à revoir jusqu'à la bonne réponse", () => {
  const q = question("cg", 1);
  let progres = noter_reponse(progres_vide(), q, 0);
  assert.deepEqual(erreurs_a_revoir(progres, [q]), [q]);
  progres = noter_reponse(progres, q, 1);
  assert.deepEqual(erreurs_a_revoir(progres, [q]), []);
});

test("import : les champs invalides sont écartés", () => {
  const { progres } = charger_progres(JSON.stringify({
    version: 1, concours: 5, vues: { x: "oui", y: { juste: -1, faux: 2, a_revoir: true } },
    examens: [null, { date: 1 }], examen_en_cours: { ids: "non" },
  }));
  assert.equal(progres.concours, null);
  assert.deepEqual(progres.vues, { y: { juste: 0, faux: 2, a_revoir: true } });
  assert.deepEqual(progres.examens, []);
  assert.equal(progres.examen_en_cours, null);
});

test("les questions pas encore vues passent d'abord", () => {
  const dix = banque.slice(0, 10);
  let progres = marquer_vues(progres_vide(), dix.slice(0, 6));
  const tirage = tirer_questions(dix, ["cg"], "BEPC", 4, Math.random, progres.vues);
  assert.deepEqual(tirage.map((q) => q.id).sort(), dix.slice(6).map((q) => q.id).sort());
  // Tout vu : les moins travaillées d'abord.
  progres = noter_reponse(marquer_vues(progres, dix), dix[0], 1);
  assert.ok(!tirer_questions(dix, ["cg"], "BEPC", 9, Math.random, progres.vues).includes(dix[0]));
});

test("recherche de concours sans accents, groupée par catégorie", () => {
  const concours = [
    { id: "a", nom: "Santé publique", categorie: "Santé" },
    { id: "b", nom: "Élèves commissaires", categorie: "Sécurité" },
    { id: "c", nom: "Greffiers" },
  ];
  assert.deepEqual(grouper_concours(concours).map((g) => g.categorie), ["Santé", "Sécurité", "Autres concours"]);
  assert.deepEqual(grouper_concours(concours, "ELEVES secur")[0].liste, [concours[1]]);
  assert.deepEqual(grouper_concours(concours, "zzz"), []);
});
