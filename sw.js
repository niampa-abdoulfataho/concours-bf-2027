// Hors ligne. La version est remplacée à la publication par l'empreinte des fichiers de l'application.
const VERSION = "__VERSION__";
const PREFIXE = "concours-bf-2027-"; // le domaine github.io peut héberger d'autres sites
const COQUILLE = `${PREFIXE}coquille-${VERSION}`;
const DONNEES = `${PREFIXE}donnees`;
const FICHIERS_COQUILLE = [
  "./", "index.html", "style.css", "app.js", "logique.js", "manifest.webmanifest",
  "icones/icone-192.png", "icones/icone-512.png", "icones/icone-masquable-512.png",
];
const ACTU = "data/actu.json";
const FICHIERS_DONNEES = [
  ACTU, "data/concours.json", "data/fiches.json",
  ...["cg", "fr", "math", "psy", "droit", "fin", "ped", "san", "sci"].map((m) => `data/questions/${m}.json`),
];
const DELAI_ACTU_MS = 4000;

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(COQUILLE);
    await cache.addAll(FICHIERS_COQUILLE.map((f) => new Request(f, { cache: "no-cache" })));
    await synchroniser();
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const anciens = (await caches.keys())
      .filter((nom) => nom.startsWith(PREFIXE) && nom !== COQUILLE && nom !== DONNEES);
    await Promise.all(anciens.map((nom) => caches.delete(nom)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", (e) => {
  if (e.data?.type === "synchroniser") e.waitUntil(synchroniser());
});

async function empreinte_de(octets) {
  const somme = await crypto.subtle.digest("SHA-256", octets);
  return [...new Uint8Array(somme)].map((o) => o.toString(16).padStart(2, "0")).join("").slice(0, 16);
}

// N'enregistre qu'un fichier complet et bien formé : sinon l'ancien reste.
async function enregistrer(cache, fichier, reponse, attendue) {
  if (!reponse.ok) return false;
  const octets = await reponse.arrayBuffer();
  try {
    const contenu = JSON.parse(new TextDecoder().decode(octets));
    if (!Array.isArray(fichier === ACTU ? contenu?.questions : contenu)) return false;
  } catch {
    return false;
  }
  if (attendue && (await empreinte_de(octets)) !== attendue) return false;
  await cache.put(fichier, new Response(octets, { headers: { "Content-Type": "application/json; charset=utf-8" } }));
  return true;
}

// Télécharge seulement les fichiers absents ou modifiés, d'après versions.json.
async function synchroniser() {
  const cache = await caches.open(DONNEES);
  let versions = null;
  try {
    const reponse = await fetch("versions.json", { cache: "no-store" });
    if (reponse.ok) versions = await reponse.json();
  } catch { /* hors ligne : on complète seulement ce qui manque */ }
  let connues = {};
  try {
    connues = (await (await cache.match("versions.json"))?.json()) ?? {};
  } catch { /* trace illisible : tout sera revérifié */ }

  let change = false;
  for (const fichier of FICHIERS_DONNEES) {
    const present = await cache.match(fichier);
    const attendue = fichier === ACTU ? null : versions?.[fichier];
    if (present && (!attendue || attendue === connues[fichier])) continue;
    try {
      const reponse = await fetch(fichier, { cache: "no-cache" });
      if (await enregistrer(cache, fichier, reponse, attendue)) {
        if (attendue) connues[fichier] = attendue;
        change = true;
      }
    } catch { /* réseau coupé : nouvel essai au prochain lancement */ }
  }
  if (!change) return;
  await cache.put("versions.json", new Response(JSON.stringify(connues)));
  for (const client of await self.clients.matchAll()) client.postMessage({ type: "donnees_mises_a_jour" });
}

// Actualité : réseau d'abord, cache si le réseau échoue ou traîne.
function repondre_actu(e) {
  const reseau = (async () => {
    const cache = await caches.open(DONNEES);
    const reponse = await fetch(e.request, { cache: "no-cache" });
    if (!(await enregistrer(cache, ACTU, reponse.clone()))) throw new Error("actualité refusée");
    return reponse;
  })();
  e.waitUntil(reseau.catch(() => {}));
  e.respondWith((async () => {
    const ancien = await (await caches.open(DONNEES)).match(ACTU);
    if (!ancien) return reseau.catch(() => fetch(e.request));
    const delai = new Promise((resoudre) => setTimeout(() => resoudre(ancien), DELAI_ACTU_MS));
    return Promise.race([reseau.catch(() => ancien), delai]);
  })());
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  const portee = new URL(self.registration.scope);
  if (e.request.method !== "GET" || url.origin !== portee.origin || !url.pathname.startsWith(portee.pathname)) return;
  const chemin = url.pathname.slice(portee.pathname.length);

  if (chemin === ACTU) {
    repondre_actu(e);
  } else if (FICHIERS_DONNEES.includes(chemin)) {
    e.respondWith((async () => {
      const cache = await caches.open(DONNEES);
      const connu = await cache.match(chemin);
      if (connu) return connu;
      const reponse = await fetch(e.request);
      await enregistrer(cache, chemin, reponse.clone());
      return reponse;
    })());
  } else {
    e.respondWith((async () => {
      const cache = await caches.open(COQUILLE);
      const cle = e.request.mode === "navigate" && (chemin === "" || chemin === "index.html") ? "index.html" : e.request;
      return (await cache.match(cle, { ignoreSearch: true })) ?? fetch(e.request);
    })());
  }
});
