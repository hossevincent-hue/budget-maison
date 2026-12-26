import * as C from './calc.js';
import * as I from './import.js';
import * as B from './store.js';
import * as D from './documents.js';

// ---- Gabarits : toute valeur insérée est échappée ----
class Html { constructor(s) { this.s = s; } toString() { return this.s; } }
const ech = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const rendu = v => v === null || v === undefined || v === false ? '' : v instanceof Html ? v.s : Array.isArray(v) ? v.map(rendu).join('') : ech(v);
const h = (t, ...v) => new Html(t.reduce((a, s, i) => a + s + (i < v.length ? rendu(v[i]) : ''), ''));
const $ = (s, r = document) => r.querySelector(s);
const racine = $('#app'), dlg = $('#dlg');

const FAMILLES_DEPART = [
  ['logement', 'Logement', ['Loyer ou prêt', 'Énergie et eau', 'Assurance', 'Travaux et entretien']],
  ['alimentation', 'Alimentation', ['Courses', 'Marché', 'Cantine']],
  ['transports', 'Transports', ['Carburant', 'Trains et transports', 'Péages et parking', 'Entretien voiture', 'Assurance auto']],
  ['loisirs', 'Loisirs et sorties', ['Restaurants', 'Vacances', 'Sport et culture']],
  ['achats', 'Achats et cadeaux', ['Achats', 'Vêtements', 'Cadeaux']],
  ['abonnements', 'Abonnements', ['Téléphone et internet', 'Vidéo et musique', 'Presse et logiciels']],
  ['impots', 'Impôts et taxes', ['Impôts', 'Taxe foncière']],
  ['sante', 'Santé', ['Pharmacie et soins', 'Mutuelle']],
];
const RYTHMES = { 1: 'Tous les mois', 2: 'Tous les 2 mois', 3: 'Tous les 3 mois', 6: 'Tous les 6 mois', 12: 'Tous les ans', 0: 'Une seule fois' };

const J = C.aujourdhui();
const S = {
  user: null, vue: 'tableau', annee: +J.slice(0, 4), mois: +J.slice(5, 7) - 1, avecPrevu: true, ouvertes: new Set(), moisParMois: false,
  tx: [], ech: [], fam: [], cpts: [], docs: [], reg: {}, cpt: '', cptImp: C.PRINCIPAL, charge: {}, erreur: '', importe: null, prop: [], filtre: { q: '', cat: '*', mois: '' }, fdoc: { q: '', cat: '', tag: '' }, tri: { ops: { k: 'date', s: -1 }, imp: { k: 'date', s: -1 } },
};
let stopEcoute = null, amorce = false, amorceC = false;

// ---- Messages ----
let tempo;
function dire(msg, action, fn) {
  const t = $('#toast'); t.innerHTML = h`<span>${msg}</span>${action && h`<button>${action}</button>`}`; t.classList.add('vu');
  if (action) $('button', t).onclick = () => { t.classList.remove('vu'); fn(); };
  clearTimeout(tempo); tempo = setTimeout(() => t.classList.remove('vu'), action ? 10000 : 5000);
}
async function sauver(ops, ok, action, fn) {
  try { await B.ecrire(ops); if (ok) dire(ok, action, fn); return true; }
  catch (e) { console.error(e); dire(e.code === 'permission-denied' ? 'Enregistrement refusé par les règles de sécurité.' : 'Enregistrement impossible. Vérifiez la connexion internet, puis réessayez.'); return false; }
}

// ---- Accès ----
function ecranConfig(erreur) {
  racine.innerHTML = h`<div class="porte"><div class="bloc"><h1>Budget maison</h1>
  <p>Première ouverture sur cet appareil. Collez le bloc <b>firebaseConfig</b> de votre projet : il reste enregistré ici et n'apparaît pas dans le code du site.</p>
  <form data-form="config"><label class="champ">Bloc firebaseConfig<textarea name="c" required spellcheck="false"></textarea><small>Console Firebase, Paramètres du projet, Vos applications.</small></label>
  ${erreur && h`<p class="alerte" role="alert">${erreur}</p>`}<button class="fort">Enregistrer sur cet appareil</button></form></div></div>`;
}
function ecranConnexion(msg = '', mal = true) {
  racine.innerHTML = h`<div class="porte"><div class="bloc"><h1>Budget maison</h1><form data-form="connexion">
  <label class="champ">Adresse mail<input name="mail" type="email" autocomplete="username" required></label>
  <label class="champ">Mot de passe<input name="mdp" type="password" autocomplete="current-password" required></label>
  <label class="case"><input type="checkbox" name="rester"> Rester connecté sur cet appareil</label>
  ${msg && h`<p class="${mal ? 'alerte' : 'ok'}" role="alert">${msg}</p>`}
  <button class="fort">Se connecter</button></form>
  <button class="lien" data-a="oubli">Mot de passe oublié</button>
  <p class="petit doux">Projet ${B.configLocale()?.projectId}. <button class="lien petit" data-a="oublier-config">Changer de projet</button></p></div></div>`;
}
function ecranVerification() {
  racine.innerHTML = h`<div class="porte"><div class="bloc"><h1>Confirmez votre adresse</h1>
  <p>Vos données ne s'ouvrent qu'à une adresse confirmée. Envoyez le mail, cliquez sur le lien reçu, puis revenez ici.</p>
  <button class="fort" data-a="envoyer-verif">Envoyer le mail de confirmation</button><button data-a="verifier">J'ai cliqué sur le lien</button>
  <button class="lien" data-a="sortir">Se déconnecter</button></div></div>`;
}
const erreurAuth = e => ({
  'auth/invalid-credential': 'Adresse ou mot de passe incorrect.', 'auth/wrong-password': 'Adresse ou mot de passe incorrect.', 'auth/user-not-found': 'Adresse ou mot de passe incorrect.',
  'auth/too-many-requests': 'Trop d\'essais. Patientez quelques minutes, puis réessayez.', 'auth/network-request-failed': 'Connexion internet indisponible.',
  'auth/user-disabled': 'Ce compte est désactivé.', 'auth/operation-not-allowed': 'La connexion par mot de passe n\'est pas activée dans Firebase.',
}[e.code] || (/api-key|requests-from-referer/.test(e.code) ? 'La clé Firebase refuse ce site. Vérifiez le bloc firebaseConfig et les restrictions de la clé.' : `Connexion impossible (${e.code || e.message}).`));

function surUtilisateur(u) {
  S.user = u; stopEcoute?.(); stopEcoute = null;
  Object.assign(S, { tx: [], ech: [], fam: [], cpts: [], docs: [], reg: {}, cpt: '', cptImp: C.PRINCIPAL, charge: {}, erreur: '', importe: null }); amorce = amorceC = false;
  if (!u) return ecranConnexion();
  if (!u.emailVerified) return ecranVerification();
  racine.innerHTML = '<p class="attente">Chargement de vos données…</p>';
  stopEcoute = B.ecouter((nom, docs, cache) => {
    if (nom === 'transactions') S.tx = docs.sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
    if (nom === 'echeances') S.ech = docs;
    if (nom === 'familles') { S.fam = docs.sort((a, b) => a.ordre - b.ordre); if (!docs.length && !cache && !amorce) { amorce = true; amorcer(); } }
    if (nom === 'reglages') S.reg = Object.fromEntries(docs.map(d => [d.id, d]));
    if (nom === 'comptes') S.cpts = docs.sort((a, b) => a.ordre - b.ordre);
    if (nom === 'documents') S.docs = docs.sort((a, b) => a.date < b.date ? 1 : -1);
    S.charge[nom] = !cache || S.charge[nom];
    if (!B.COLLECTIONS.every(c => S.charge[c])) return;
    if (!S.cpts.length) { if (!amorceC) { amorceC = true; sauver([{ col: 'comptes', id: C.PRINCIPAL, data: { name: 'Compte courant', type: 'courant', solde: S.reg.compte?.solde || 0, date: S.reg.compte?.date || '', ordre: 0, ref: '' } }]); } return; }
    dessiner();
  }, e => {
    console.error(e);
    racine.innerHTML = h`<div class="porte"><div class="bloc"><h1>Accès refusé</h1><p>${e.code === 'permission-denied' ? 'Ce compte n\'est pas autorisé à lire ce budget. Seule l\'adresse inscrite dans les règles Firestore peut entrer.' : 'Les données n\'ont pas pu être chargées. Vérifiez la connexion internet, puis rechargez la page.'}</p><button data-a="sortir">Se déconnecter</button></div></div>`;
  });
}
const amorcer = () => sauver(FAMILLES_DEPART.map(([id, name, postes], i) => ({ col: 'familles', id, data: { name, slot: i + 1, ordre: i, postes, budget: 0 } })));

// Déconnexion après 30 minutes sans activité
let inactif; const veille = () => { clearTimeout(inactif); inactif = setTimeout(() => S.user && B.deconnecter(), 30 * 60e3); };
['pointerdown', 'keydown', 'scroll'].forEach(e => addEventListener(e, veille, { passive: true })); veille();

// ---- Aides d'affichage ----
const fam = id => S.fam.find(f => f.id === id);
const nomFam = id => id === C.REVENU ? 'Revenus' : id === C.INTERNE ? 'Virement interne' : id === '' ? 'À classer' : fam(id)?.name || 'Famille supprimée';
const couleur = id => { const s = fam(id)?.slot; return `var(--s${s >= 1 && s <= 8 ? s : 0})`; };
const puce = id => h`<span class="puce" style="background:${couleur(id)}"></span>`;
const options = (cat, item, vide = 'À classer') => {
  const v = `${cat}|${item || ''}`, vus = new Set();
  const o = (val, t) => { vus.add(val); return h`<option value="${val}" ${val === v ? new Html('selected') : ''}>${t}</option>`; };
  const corps = [vide !== null && o('|', vide), o(C.REVENU + '|', 'Revenus'), o(C.INTERNE + '|', 'Virement interne (ni dépense ni revenu)'),
    S.fam.map(f => h`<optgroup label="${f.name}">${o(f.id + '|', f.name)}${f.postes.map(p => o(`${f.id}|${p}`, `${f.name} : ${p}`))}</optgroup>`)];
  return [corps, !vus.has(v) && o(v, `${nomFam(cat)}${item ? ' : ' + item : ''}`)];
};
// ---- Tri des listes ----
const CLES = { date: t => t.date, label: t => t.label, cat: t => `${t.cat ? nomFam(t.cat) : ''} ${t.item || ''}`, compte: t => nomCpt(t), amount: t => t.amount };
const NOMS_TRI = { date: 'Date', label: 'Libellé', cat: 'Classement', compte: 'Compte', amount: 'Montant' };
const collateur = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });
const comparer = (a, b) => typeof a === 'number' ? a - b : collateur.compare(a, b);
// À égalité, la plus récente d'abord
const trierPar = (l, { k, s }) => [...l].sort((a, b) => s * comparer(CLES[k](a), CLES[k](b)) || comparer(b.date, a.date));
const thTri = (liste, k, cls = '') => { const t = S.tri[liste], on = t.k === k; return h`<th class="${cls}" aria-sort="${on ? (t.s > 0 ? 'ascending' : 'descending') : 'none'}"><button class="th" data-a="trier-col" data-l="${liste}" data-k="${k}">${NOMS_TRI[k]}</button></th>`; };
// Dans les fenêtres, on déplace les lignes sans toucher aux cases cochées
const thDom = (k, nom, cls = '') => h`<th class="${cls}" aria-sort="none"><button type="button" class="th" data-a="trier-dom" data-k="${k}">${nom}</button></th>`;
const donneesTri = t => h`data-date="${t.date}" data-label="${t.label}" data-amount="${t.amount}"`;

const signe = (v, f = C.euros) => (v > 0 ? '+' : '') + f(v);
// Comptes : S.cpt vide = tous les comptes
const plusieurs = () => S.cpts.length > 1;
const cptId = id => S.cpts.find(c => c.id === id);
const nomCpt = x => cptId(C.cptDe(x))?.name || 'Compte supprimé';
const vus = l => S.cpt ? l.filter(x => C.cptDe(x) === S.cpt) : l;
const cptsVus = () => S.cpts.filter(c => c.date && (!S.cpt || c.id === S.cpt));
const refDe = c => C.dateConnue(c, S.tx);
const actuel = c => C.soldeAu(c, S.tx, refDe(c));
const prevuAu = date => cptsVus().reduce((a, c) => a + C.soldePrevu(c, S.txc, S.ech, date), 0);
const optCpts = (sel, vide) => [vide !== undefined && h`<option value="">${vide}</option>`, S.cpts.map(c => h`<option value="${c.id}" ${c.id === sel ? new Html('selected') : ''}>${c.name}</option>`)];
const docsDe = id => S.docs.filter(d => d.op === id);
const libres = (de, a) => C.occurrencesLibres(S.ech, S.tx, de, a);
const annees = () => { const a = new Set([+J.slice(0, 4), +J.slice(0, 4) + 1, S.annee]); S.tx.forEach(t => a.add(+t.date.slice(0, 4))); return [...a].sort(); };

// Échéances passées, couvertes par un relevé, sans opération en face
const manquantes = () => S.cpts.flatMap(c => {
  const tx = S.tx.filter(t => C.cptDe(t) === c.id && t.source === 'releve'); if (!tx.length) return [];
  const d = tx.map(t => t.date).sort(), fin = d[d.length - 1];
  return libres(d[0], fin).filter(o => C.cptDe(o.e) === c.id && C.ecartJours(fin, o.date) > 5);
});
const absentes = () => { const vus = new Set(S.prop.map(p => p.o.cle)); return manquantes().filter(o => !vus.has(o.cle)); };
const aClasser = () => S.tx.filter(t => !t.cat);
function propositions() {
  const lib = libres(`${+J.slice(0, 4) - 1}-01-01`, C.iso(+J.slice(0, 4), +J.slice(5, 7), 28));
  return C.rapprocher(S.tx, lib);
}

// ---- Structure ----
const VUES = { tableau: ['Tableau de bord', 'Tableau'], operations: ['Opérations', 'Opérations'], abonnements: ['Abonnements', 'Abos'], previsions: ['Prévisions', 'Prévisions'], releves: ['Relevés', 'Relevés'], documents: ['Documents', 'Docs'], reglages: ['Réglages', 'Réglages'] };
function dessiner() {
  if (!S.user || !S.charge.familles) return;
  const p = propositions(); S.prop = [...p.surs, ...p.proposes];
  // Une opération qui ressemble à une échéance la remplace dans les calculs, même avant confirmation
  const liens = new Map(S.prop.map(p => [p.t.id, p.o.cle])); S.txc = S.tx.map(t => liens.has(t.id) ? { ...t, link: liens.get(t.id) } : t);
  const n = { operations: aClasser().length, releves: S.prop.length + absentes().length };
  const petit = innerWidth <= 800, y = scrollY;
  const corps = { tableau: vueTableau, operations: vueOperations, abonnements: () => vueEcheances('abonnement'), previsions: () => vueEcheances('prevision'), releves: vueReleves, documents: vueDocuments, reglages: vueReglages }[S.vue]();
  racine.innerHTML = h`<div class="cadre"><nav aria-label="Navigation"><div class="marque">Budget maison</div>
  ${Object.entries(VUES).map(([k, v]) => h`<button class="n-${k}" data-a="vue" data-v="${k}" ${S.vue === k ? new Html('aria-current="page"') : ''}><span>${v[petit ? 1 : 0]}</span>${n[k] > 0 && !petit && h`<span class="compteur" title="À traiter">${n[k]}</span>`}</button>`)}
  <button class="pousse" data-a="sortir">Se déconnecter</button></nav><main>${petit && S.vue !== 'reglages' && h`<button class="reglages-mobile" data-a="vue" data-v="reglages">Réglages</button>`}${corps}</main></div>`;
  if (S.vue === 'tableau') graphiques();
  scrollTo(0, y);
}

// ---- Tableau de bord ----
let cumulA, cumulP; // année affichée, année précédente
const valeur = (m, cat, item) => {
  if (!m) return 0; let v = 0;
  for (const src of S.avecPrevu ? [m.reel, m.prevu] : [m.reel]) v += item === undefined ? C.somme(src[cat]) : src[cat]?.[item] || 0;
  return v;
};
const totalMois = m => { const ids = new Set([...Object.keys(m.reel), ...Object.keys(m.prevu)]); return [...ids].reduce((a, c) => a + valeur(m, c), 0); };
const revenuMois = m => m.revReel + (S.avecPrevu ? m.revPrevu : 0);
const recuMois = m => m.recuReel + (S.avecPrevu ? m.recuPrevu : 0);
const emisMois = m => m.emisReel + (S.avecPrevu ? m.emisPrevu : 0);

function vueTableau() {
  cumulA = C.cumuls(S.annee, S.txc, S.ech, S.cpt); cumulP = C.cumuls(S.annee - 1, S.txc, S.ech, S.cpt);
  const vide = !S.tx.length && !S.ech.length;
  const prov = C.provision(vus(S.ech).length ? libres(J, C.iso(+J.slice(0, 4) + 1, +J.slice(5, 7) - 1, 28)).filter(o => o.e.cat !== C.INTERNE && (!S.cpt || C.cptDe(o.e) === S.cpt)) : []);
  let phrase; const cv = cptsVus();
  if (!cv.length) phrase = h`<p class="phrase">Indiquez le solde de votre compte pour suivre la trésorerie.</p><div><button class="fort" data-a="solde">Indiquer le solde</button></div>`;
  else {
    const refs = [...new Set(cv.map(refDe))], act = cv.reduce((a, c) => a + actuel(c), 0);
    const [y, m] = [+J.slice(0, 4), +J.slice(5, 7) - 1], fin = C.iso(y, m, C.finMois(y, m));
    const y2 = m === 11 ? y + 1 : y, m2 = (m + 1) % 12, fin2 = C.iso(y2, m2, C.finMois(y2, m2));
    const cour = C.courantes(vus(S.tx), new Set(S.prop.map(p => p.t.id))), f1 = prevuAu(fin), f2 = prevuAu(fin2);
    phrase = h`<p class="phrase"><span class="num">${C.euros(act)}</span> ${cv.length > 1 ? `sur vos ${cv.length} comptes` : cv.length === 1 && plusieurs() ? `sur ${cv[0].name}` : 'sur le compte'}${refs.length === 1 && ` au ${C.dateLongue(refs[0])}`}.</p>
    ${plusieurs() && !S.cpt && h`<div class="frise">${S.cpts.map(c => h`<section><header><span>${c.name}</span><span class="num ${c.date && actuel(c) < 0 ? 'alerte' : ''}">${c.date ? C.euros(actuel(c)) : 'Solde à indiquer'}</span></header><button class="lien petit" data-a="${c.date ? 'choisir-cpt' : 'editer-cpt'}" data-id="${c.id}"><span class="doux">${c.date ? `Au ${C.dateFr(refDe(c))}` : 'Indiquer le solde'}</span></button></section>`)}</div>`}
    <p>Avec les échéances prévues, il resterait <b class="num ${f1 < 0 ? 'alerte' : ''}">${C.euros(f1)}</b> fin ${C.MOIS[m]} et <b class="num ${f2 < 0 ? 'alerte' : ''}">${C.euros(f2)}</b> fin ${C.MOIS[m2]}.
    ${cour > 0 && h`Vos dépenses courantes, environ <b class="num">${C.eurosRond(cour)}</b> par mois en moyenne, sont à retirer de ces prévisions.`}
    ${prov.total > 0 && h`<br>Pour absorber les ${C.eurosRond(prov.total)} de dépenses non mensuelles des 12 prochains mois, mettez de côté environ <b class="num">${C.eurosRond(prov.parMois)}</b> par mois.`}</p>`;
  }
  const nb = S.prop.length + absentes().length, nc = aClasser().length;
  return h`<div class="tete"><h1>Tableau de bord</h1><div class="outils">
    <label class="case"><input type="checkbox" data-c="prevu" ${S.avecPrevu ? new Html('checked') : ''}> Inclure le prévu</label>
    ${plusieurs() && h`<select data-c="cpt" aria-label="Compte">${optCpts(S.cpt, 'Tous les comptes')}</select>`}
    <select data-c="annee" aria-label="Année">${annees().map(a => h`<option ${a === S.annee ? new Html('selected') : ''}>${a}</option>`)}</select>
    <button data-a="nouvelle-op">Ajouter une opération</button></div></div>
  <section class="entree">${phrase}</section>
  ${vide && h`<div class="avis"><p>Pour remplir ce tableau : importez un relevé bancaire et saisissez vos abonnements.</p><div class="outils"><button class="fort" data-a="vue" data-v="releves">Importer un relevé</button><button data-a="vue" data-v="abonnements">Saisir un abonnement</button></div></div>`}
  ${(nb > 0 || nc > 0) && h`<div class="avis"><p>${[nc > 0 && `${nc} opération${nc > 1 ? 's' : ''} à classer`, nb > 0 && `${nb} rapprochement${nb > 1 ? 's' : ''} à vérifier`].filter(Boolean).join(' et ')}.</p><div class="outils">${nc > 0 && h`<button data-a="classer">Classer</button>`}${nb > 0 && h`<button data-a="vue" data-v="releves">Rapprocher</button>`}</div></div>`}
  <section class="bloc"><div class="tete"><h2>Dépenses mois par mois en ${S.annee}</h2><p class="petit doux">Choisissez un mois pour le détailler dessous.</p></div>
    <div class="graphe" id="g-dep"></div><ul class="legende" id="l-dep"></ul>
    ${cv.length > 0 && h`<h3>Solde ${cv.length > 1 ? 'des comptes' : 'du compte'} en fin de mois</h3><div class="graphe" id="g-tre"></div>`}
    <div><button class="lien" data-a="mois-par-mois" aria-expanded="${S.moisParMois}">${S.moisParMois ? 'Masquer' : 'Afficher'} les chiffres des 12 mois</button></div>
    ${S.moisParMois && tableAnnee()}</section>
  <section class="bloc" id="detail">${tableMois()}</section>`;
}

function lignesFamilles(...mois) {
  const ids = new Set(); mois.flat().forEach(m => m && [m.reel, m.prevu].forEach(s => Object.keys(s).forEach(k => ids.add(k))));
  return [...S.fam.map(f => f.id).filter(i => ids.has(i) || fam(i).budget), ...[...ids].filter(i => !fam(i))];
}
function variation(a, b, inverse) {
  const v = a - b; if (!v) return h`<span class="doux">=</span>`;
  const pct = b > 0 ? ` (${v > 0 ? '+' : ''}${Math.round(v / b * 100)} %)` : '';
  return h`<span class="${(v > 0) !== !!inverse ? 'alerte' : 'ok'}">${signe(v)}${pct}</span>`;
}
function tableMois() {
  const m = S.mois, cur = cumulA[m], prec = m ? cumulA[m - 1] : cumulP[11], nomP = C.MOIS[(m + 11) % 12];
  const jA = cumulA.slice(0, m + 1), jP = cumulP.slice(0, m + 1), cumul = (l, c, i) => l.reduce((a, x) => a + valeur(x, c, i), 0);
  const bud = S.fam.some(f => f.budget);
  const lignes = lignesFamilles(jA, jP, prec);
  const cel = (c, i) => h`<td class="d">${C.euros(valeur(prec, c, i))}</td><td class="d"><b>${C.euros(valeur(cur, c, i))}</b></td><td class="d">${variation(valeur(cur, c, i), valeur(prec, c, i))}</td>`;
  const cel2 = (c, i) => h`<td class="d">${C.euros(cumul(jA, c, i))}</td><td class="d">${C.euros(cumul(jP, c, i))}</td>`;
  const T = f => [f(prec), f(cur), jA.reduce((a, x) => a + f(x), 0), jP.reduce((a, x) => a + f(x), 0)];
  const [tp, tc, ta, tq] = T(totalMois), [rp, rc, ra, rq] = T(revenuMois), VR = T(recuMois), VE = T(emisMois), virements = [...VR, ...VE].some(Boolean);
  const bilan = T(x => revenuMois(x) + recuMois(x) - emisMois(x) - totalMois(x)), [bp, bc, ba, bq] = bilan;
  const bt = S.fam.reduce((a, f) => a + f.budget, 0);
  return h`<div class="tete"><h2>${C.MOIS[m][0].toUpperCase() + C.MOIS[m].slice(1)} ${S.annee}</h2><div class="outils"><button data-a="mois" data-d="-1" aria-label="Mois précédent">Précédent</button><button data-a="mois" data-d="1" aria-label="Mois suivant">Suivant</button></div></div>
  ${lignes.length || rc || rp || virements ? h`<div class="defile"><table class="t"><thead><tr><th>Famille</th><th class="d">${nomP}</th><th class="d">${C.MOIS[m]}</th><th class="d">Variation</th>${bud && h`<th class="d">Reste sur budget</th>`}<th class="d">Cumul ${S.annee}</th><th class="d">Même période ${S.annee - 1}</th></tr></thead><tbody>
  ${lignes.map(c => {
    const o = S.ouvertes.has(c), postes = new Set(); [...jA, ...jP, prec].forEach(x => [x.reel, x.prevu].forEach(s => Object.keys(s[c] || {}).forEach(k => postes.add(k))));
    const b = fam(c)?.budget;
    return [h`<tr><td><button class="deplier" data-a="deplier" data-id="${c}" aria-expanded="${o}">${puce(c)}${nomFam(c)}</button></td>${cel(c)}${bud && h`<td class="d">${b ? h`<span class="${b < valeur(cur, c) ? 'alerte' : ''}">${C.euros(b - valeur(cur, c))}</span>` : ''}</td>`}${cel2(c)}</tr>`,
      o && [...postes].sort().map(p => h`<tr class="poste"><td>${p || 'Sans poste précis'}</td>${cel(c, p)}${bud && h`<td></td>`}${cel2(c, p)}</tr>`)];
  })}
  <tr class="tot"><td>Total des dépenses</td><td class="d">${C.euros(tp)}</td><td class="d">${C.euros(tc)}</td><td class="d">${variation(tc, tp)}</td>${bud && h`<td class="d">${C.euros(bt - tc)}</td>`}<td class="d">${C.euros(ta)}</td><td class="d">${C.euros(tq)}</td></tr>
  ${[['Revenus', [rp, rc, ra, rq], 1, !virements || !!(rp || rc || ra || rq)], ['Virements internes reçus', VR, 1, VR.some(Boolean)], ['Virements internes émis', VE, -1, VE.some(Boolean)]].filter(l => l[3]).map(([nom, [p, c, a, q], s]) => h`<tr><td>${nom}</td><td class="d">${signe(s * p)}</td><td class="d">${signe(s * c)}</td><td class="d">${s > 0 ? variation(c, p, true) : c === p ? '=' : signe(p - c)}</td>${bud && h`<td></td>`}<td class="d">${signe(s * a)}</td><td class="d">${signe(s * q)}</td></tr>`)}
  <tr><td><b>${virements ? 'Entrées moins sorties' : 'Revenus moins dépenses'}</b></td>${[bp, bc].map(v => h`<td class="d"><b class="${v < 0 ? 'alerte' : ''}">${signe(v)}</b></td>`)}<td></td>${bud && h`<td></td>`}<td class="d">${signe(ba)}</td><td class="d">${signe(bq)}</td></tr>
  </tbody></table></div><p class="petit doux">${S.avecPrevu ? 'Montants constatés, plus les échéances prévues qui ne sont pas encore rapprochées d\'une opération.' : 'Montants constatés uniquement.'}</p>` : h`<p class="doux">Aucune dépense constatée ni prévue sur ce mois.</p>`}`;
}
function tableAnnee() {
  const l = lignesFamilles(cumulA);
  return h`<div class="defile"><table class="t petit"><thead><tr><th>Famille</th>${C.MOIS_COURT.map(m => h`<th class="d">${m}</th>`)}<th class="d">Total</th></tr></thead><tbody>
  ${l.map(c => h`<tr><td>${nomFam(c)}</td>${cumulA.map(m => h`<td class="d">${C.eurosRond(valeur(m, c))}</td>`)}<td class="d"><b>${C.eurosRond(cumulA.reduce((a, m) => a + valeur(m, c), 0))}</b></td></tr>`)}
  <tr class="tot"><td>Total</td>${cumulA.map(m => h`<td class="d">${C.eurosRond(totalMois(m))}</td>`)}<td class="d">${C.eurosRond(cumulA.reduce((a, m) => a + totalMois(m), 0))}</td></tr>
  ${[['Revenus', revenuMois, 1], ['Virements reçus', recuMois, 1], ['Virements émis', emisMois, -1]].filter(l => cumulA.some(m => l[1](m))).map(([nom, f, s]) => h`<tr><td>${nom}</td>${cumulA.map(m => h`<td class="d">${signe(s * f(m), C.eurosRond)}</td>`)}<td class="d"><b>${signe(s * cumulA.reduce((a, m) => a + f(m), 0), C.eurosRond)}</b></td></tr>`)}</tbody></table></div>`;
}

function echelle(max) {
  if (max <= 0) return { pas: 25000, haut: 100000 };
  const b = max / 4, p = 10 ** Math.floor(Math.log10(b)), pas = [1, 2, 2.5, 5, 10].map(k => k * p).find(x => x >= b);
  return { pas, haut: Math.ceil(max / pas) * pas };
}
const court = c => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1, notation: Math.abs(c) >= 1e6 ? 'compact' : 'standard' }).format(c / 100) + ' €';

function graphiques() {
  const el = $('#g-dep'); if (!el) return;
  const W = Math.max(280, el.clientWidth), H = 320, G = 58, haut = 22, bas = 26, bw = (W - G) / 12, lb = Math.min(42, bw * .64);
  // Les familles au-delà des 8 couleurs, et « à classer », partagent le gris.
  const ids = lignesFamilles(cumulA), max = Math.max(...cumulA.map(m => ids.reduce((a, c) => a + Math.max(0, C.somme(m.reel[c])) + (S.avecPrevu ? Math.max(0, C.somme(m.prevu[c])) : 0), 0)));
  const { pas, haut: top } = echelle(max), y = v => haut + (H - haut - bas) * (1 - v / top);
  let s = '<defs>' + ids.map((c, i) => `<pattern id="hp${i}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="var(--surface)"/><rect width="3" height="6" style="fill:${couleur(c)}"/></pattern>`).join('') + '</defs>';
  for (let v = 0; v <= top + 1; v += pas) s += `<line class="${v ? 'axe' : 'zero'}" x1="${G}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${G - 8}" y="${y(v) + 4}" text-anchor="end">${court(v)}</text>`;
  cumulA.forEach((m, i) => {
    const x = G + i * bw + (bw - lb) / 2; let v = 0, seg = '';
    const morceaux = [...ids.map((c, k) => [C.somme(m.reel[c]), couleur(c)]), ...(S.avecPrevu ? ids.map((c, k) => [C.somme(m.prevu[c]), `url(#hp${k})`]) : [])].filter(a => a[0] > 0);
    morceaux.forEach(([val, f], k) => {
      const y1 = y(v), y2 = y(v + val); v += val; let ht = y1 - y2; if (ht > 4) ht -= 2; if (ht < .5) return;
      const r = k === morceaux.length - 1 ? Math.min(4, ht) : 0, b = y1, t = b - ht;
      seg += `<path style="fill:${f}" d="M${x},${b}V${t + r}Q${x},${t} ${x + r},${t}H${x + lb - r}Q${x + lb},${t} ${x + lb},${t + r}V${b}Z"/>`;
    });
    const sel = i === S.mois;
    s += `<g class="col ${sel ? 'sel' : ''}" data-m="${i}" tabindex="0" role="button" aria-pressed="${sel}" aria-label="${C.MOIS[i]} : ${C.euros(totalMois(m))} de dépenses"><rect class="fondcol" x="${G + i * bw}" y="0" width="${bw}" height="${H}" rx="6"/>${seg}<text x="${G + (i + .5) * bw}" y="${H - 8}" text-anchor="middle">${bw < 34 ? C.MOIS[i][0].toUpperCase() : C.MOIS_COURT[i]}</text>${sel && v ? `<text x="${Math.min(W - 26, G + (i + .5) * bw)}" y="${y(v) - 7}" text-anchor="middle">${C.eurosRond(v)}</text>` : ''}</g>`;
  });
  el.innerHTML = `<svg height="${H}" viewBox="0 0 ${W} ${H}" role="group" aria-label="Dépenses empilées par famille, de janvier à décembre">${s}</svg><div class="bulle"></div>`;
  $('#l-dep').innerHTML = h`${ids.map(c => h`<li>${puce(c)}${nomFam(c)}</li>`)}${S.avecPrevu && h`<li><span class="puce hach"></span>Hachuré : prévu, pas encore constaté</li>`}`;
  bulle(el, G, bw, i => {
    const m = cumulA[i], l = ids.filter(c => valeur(m, c)).reverse();
    return h`<b>${C.MOIS[i]} ${S.annee}</b><table>${l.map(c => h`<tr><td>${puce(c)} ${nomFam(c)}</td><td class="num">${C.euros(valeur(m, c))}</td></tr>`)}<tr><td><b>Total</b></td><td class="num"><b>${C.euros(totalMois(m))}</b></td></tr></table>${S.avecPrevu && C.somme(Object.fromEntries(Object.entries(m.prevu).map(([k, v]) => [k, C.somme(v)]))) > 0 && h`<span class="doux">dont prévu : ${C.euros(Object.values(m.prevu).reduce((a, v) => a + C.somme(v), 0))}</span>`}`;
  });
  tresorerie(W, G, bw);
}

function tresorerie(W, G, bw) {
  const el = $('#g-tre'); if (!el) return;
  const H = 170, cv = cptsVus(), ref = cv.map(refDe).sort()[0], prem = cv.map(c => S.tx.reduce((a, t) => C.cptDe(t) === c.id && t.date < a ? t.date : a, c.date)).sort().pop().slice(0, 7);
  const pts = C.MOIS.map((_, i) => {
    const cle = C.moisDe(S.annee, i), fin = C.iso(S.annee, i, C.finMois(S.annee, i));
    return cle < prem ? null : fin <= ref ? { v: cv.reduce((a, c) => a + C.soldeAu(c, S.tx, fin), 0), p: false } : { v: prevuAu(fin), p: true };
  });
  const vs = pts.filter(Boolean).map(p => p.v); if (!vs.length) { el.innerHTML = '<p class="doux petit">Pas de solde connu pour cette année.</p>'; return; }
  const hi = Math.max(0, ...vs), lo = Math.min(0, ...vs), { pas } = echelle((hi - lo) * 1.05 || 100000), T = Math.ceil(hi / pas) * pas || pas, L = Math.floor(lo / pas) * pas;
  const y = v => 10 + (H - 36) * (1 - (v - L) / (T - L)), x = i => G + (i + .5) * bw;
  let s = ''; for (let v = L; v <= T + 1; v += pas) s += `<line class="${Math.abs(v) < 1 ? 'zero' : 'axe'}" x1="${G}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${G - 8}" y="${y(v) + 4}" text-anchor="end">${court(v)}</text>`;
  for (let i = 1; i < 12; i++) if (pts[i] && pts[i - 1]) s += `<line x1="${x(i - 1)}" y1="${y(pts[i - 1].v)}" x2="${x(i)}" y2="${y(pts[i].v)}" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" ${pts[i].p ? 'stroke-dasharray="2 6"' : ''}/>`;
  pts.forEach((p, i) => { if (p) s += `<circle cx="${x(i)}" cy="${y(p.v)}" r="4.5" fill="${p.p ? 'var(--surface)' : 'var(--accent)'}" stroke="var(--accent)" stroke-width="2"/>`; s += `<text class="${i === S.mois ? 'fortx' : ''}" x="${x(i)}" y="${H - 6}" text-anchor="middle">${bw < 34 ? C.MOIS[i][0].toUpperCase() : C.MOIS_COURT[i]}</text>`; });
  el.innerHTML = `<svg height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Solde en fin de mois : ${pts.map((p, i) => p && `${C.MOIS[i]} ${C.eurosRond(p.v)}`).filter(Boolean).join(', ')}">${s}</svg><p class="petit doux">Trait plein : constaté. Pointillé : prévu avec vos seules échéances, hors dépenses courantes.${cv.length > 1 ? ' La courbe commence quand le solde de tous les comptes est connu.' : ''}</p><div class="bulle"></div>`;
  bulle(el, G, bw, i => pts[i] && h`<b>Fin ${C.MOIS[i]} ${S.annee}</b><span class="num">${C.euros(pts[i].v)}</span> ${pts[i].p ? 'prévu' : 'constaté'}`);
}
function bulle(el, G, bw, contenu) {
  const b = $('.bulle', el), montrer = i => {
    const c = i >= 0 && i < 12 && contenu(i); if (!c) return void (b.style.display = 'none');
    b.innerHTML = c; b.style.display = 'block'; const cx = G + (i + .5) * bw, w = b.offsetWidth;
    b.style.left = `${Math.max(0, cx + bw / 2 + w > el.clientWidth ? cx - bw / 2 - w : cx + bw / 2)}px`; b.style.top = '0';
  };
  el.onpointermove = e => montrer(Math.floor((e.clientX - el.getBoundingClientRect().left - G) / bw));
  el.onpointerleave = () => { b.style.display = 'none'; };
  el.onfocusin = e => { const g = e.target.closest('[data-m]'); if (g && g.matches(':focus-visible')) montrer(+g.dataset.m); };
  el.onfocusout = () => { b.style.display = 'none'; };
}

// ---- Opérations ----
function vueOperations() {
  const mois = [...new Set(S.tx.map(t => t.date.slice(0, 7)))];
  return h`<div class="tete"><h1>Opérations</h1><div class="outils">${S.tx.length > 1 && h`<button data-a="doublons">Chercher les doublons</button>`}${S.tx.length > 0 && h`<button data-a="export-csv">Exporter</button>`}<button class="fort" data-a="nouvelle-op">Ajouter une opération</button></div></div>
  <div class="grille"><label class="champ">Rechercher<input type="search" data-i="q" value="${S.filtre.q}" placeholder="Libellé ou montant"></label>
  <label class="champ">Mois<select data-c="fmois"><option value="">Tous les mois</option>${mois.map(m => h`<option value="${m}" ${m === S.filtre.mois ? new Html('selected') : ''}>${C.MOIS[+m.slice(5) - 1]} ${m.slice(0, 4)}</option>`)}</select></label>
  ${plusieurs() && h`<label class="champ">Compte<select data-c="fcpt">${optCpts(S.cpt, 'Tous les comptes')}</select></label>`}
  <label class="champ">Famille<select data-c="fcat">${[['*', 'Toutes'], ['', 'À classer'], ...S.fam.map(f => [f.id, f.name]), [C.REVENU, 'Revenus'], [C.INTERNE, 'Virements internes']].map(([v, t]) => h`<option value="${v}" ${v === S.filtre.cat ? new Html('selected') : ''}>${t}</option>`)}</select></label></div>
  <section class="bloc" id="liste">${listeOperations()}</section>`;
}
function operationsVues() {
  const { q, cat, mois } = S.filtre, Q = C.sansAccent(q), mq = C.lireMontant(q);
  return trierPar(vus(S.tx).filter(t => (cat === '*' || t.cat === cat) && (!mois || t.date.startsWith(mois)) && (!q || C.sansAccent(`${t.label} ${t.note}`).includes(Q) || (mq !== null && Math.abs(t.amount) === Math.abs(mq)))), S.tri.ops);
}
function listeOperations() {
  const l = operationsVues();
  if (!S.tx.length) return h`<p>Aucune opération pour l'instant. Importez un relevé, ou ajoutez une opération à la main.</p><div><button class="fort" data-a="vue" data-v="releves">Importer un relevé</button></div>`;
  if (!l.length) return h`<p>Aucune opération ne correspond à ces filtres.</p>`;
  return h`<p class="doux petit">${l.length} opération${l.length > 1 ? 's' : ''}, total ${C.euros(l.reduce((a, t) => a + t.amount, 0))}${l.length > 300 && '. Les 300 premières sont affichées ; l\'export les contient toutes'}</p>
  <div class="defile"><table class="t"><thead><tr>${thTri('ops', 'date')}${thTri('ops', 'label')}${thTri('ops', 'cat')}${thTri('ops', 'amount', 'd')}<th></th></tr></thead><tbody>${l.slice(0, 300).map(t => h`<tr><td class="num">${C.dateFr(t.date)}</td><td class="lib">${t.label}${plusieurs() && h`<br><span class="petit doux">${nomCpt(t)}</span>`}${docsDe(t.id).map(d => h`<br><button class="lien petit" data-a="voir-doc" data-id="${d.id}">${d.name}</button>`)}${t.link && h`<br><span class="petit ok">Rapprochée : ${S.ech.find(e => e.id === t.link.split('|')[0])?.name || 'échéance supprimée'}</span>`}${t.note && h`<br><span class="petit doux">${t.note}</span>`}</td><td><select data-c="classer" data-id="${t.id}" class="${t.cat ? '' : 'vide'}" aria-label="Classement de ${t.label}">${options(t.cat, t.item)}</select></td><td class="d ${t.amount > 0 ? 'ok' : ''}">${signe(t.amount)}</td><td class="actions"><button data-a="editer-op" data-id="${t.id}">Modifier</button></td></tr>`)}</tbody></table></div>`;
}

// ---- Abonnements et prévisions ----
function vueEcheances(type) {
  const abo = type === 'abonnement', l = S.ech.filter(e => e.type === type);
  const fin = C.iso(+J.slice(0, 4) + 1, +J.slice(5, 7) - 1, Math.min(+J.slice(8), 28));
  const a12 = l.flatMap(e => C.occurrences(e, J, fin)), dep = -a12.filter(o => o.amount < 0 && o.e.cat !== C.INTERNE).reduce((a, o) => a + o.amount, 0);
  const proch = e => C.occurrences(e, J, '2099-12-31')[0];
  const tri = l.map(e => ({ e, p: proch(e) })).sort((a, b) => (a.p?.date || '9999') < (b.p?.date || '9999') ? -1 : 1);
  const prov = C.provision(libres(J, fin).filter(o => o.e.type === type));
  const parMois = {}; if (!abo) for (const o of a12) (parMois[o.date.slice(0, 7)] ??= []).push(o);
  return h`<div class="tete"><h1>${abo ? 'Abonnements et charges fixes' : 'Prévisions'}</h1><button class="fort" data-a="nouvelle-ech" data-t="${type}">${abo ? 'Ajouter un abonnement' : 'Ajouter une prévision'}</button></div>
  ${!l.length ? h`<section class="bloc"><p>${abo ? 'Saisissez ce qui revient régulièrement : loyer, énergie, téléphone, streaming, mais aussi le salaire. Chaque échéance se place toute seule dans les bons mois.' : 'Saisissez les dépenses que vous voyez venir : taxe foncière, anniversaires, Noël, vacances, contrôle technique. Elles apparaissent hachurées dans le tableau de bord.'}</p></section>` : h`
  <p class="phrase"><span class="num">${C.eurosRond(dep)}</span> ${abo ? h`sur les 12 prochains mois, soit <span class="num">${C.eurosRond(dep / 12)}</span> par mois.` : h`à prévoir sur les 12 prochains mois.`}</p>
  ${!abo && prov.parMois > 0 && h`<p>Pour que chaque dépense soit couverte à sa date, mettez de côté environ <b class="num">${C.eurosRond(prov.parMois)}</b> par mois dès maintenant.</p>`}
  ${!abo && Object.keys(parMois).length > 0 && h`<section class="bloc"><h2>Calendrier des 12 prochains mois</h2><div class="frise">${Object.keys(parMois).sort().map(k => h`<section><header><span>${C.MOIS[+k.slice(5) - 1]} ${k.slice(0, 4)}</span><span class="num">${C.eurosRond(-parMois[k].reduce((a, o) => a + o.amount, 0))}</span></header>${parMois[k].map(o => h`<button class="lien" data-a="editer-ech" data-id="${o.e.id}"><span>${o.e.name}</span><span class="num">${C.euros(-o.amount)}</span></button>`)}</section>`)}</div></section>`}
  <section class="bloc"><div class="defile"><table class="t"><thead><tr><th>Nom</th><th>Classement</th><th>Rythme</th><th>Prochaine date</th><th class="d">Montant</th><th></th></tr></thead><tbody>
  ${tri.map(({ e, p }) => h`<tr><td><b>${e.name}</b>${plusieurs() && h`<br><span class="petit doux">${nomCpt(e)}${e.vers && ` vers ${cptId(e.vers)?.name || 'compte supprimé'}`}</span>`}</td><td>${e.cat !== C.INTERNE && puce(e.cat)} ${nomFam(e.cat)}${e.item && ` : ${e.item}`}</td><td>${RYTHMES[e.every]}</td><td class="num">${p ? C.dateFr(p.date) : h`<span class="doux">Terminé</span>`}</td><td class="d ${e.sens > 0 ? 'ok' : ''}">${signe(C.montantEcheance(e, p?.date || J))}</td><td class="actions"><button data-a="editer-ech" data-id="${e.id}">Modifier</button></td></tr>`)}</tbody></table></div></section>`}`;
}

// ---- Relevés ----
function vueReleves() {
  return h`<div class="tete"><h1>Relevés et rapprochement</h1>${plusieurs() && h`<label class="case">Compte <select style="width:auto" data-c="cpt-imp">${optCpts(S.cptImp)}</select></label>`}</div>${S.importe ? apercu() : h`
  <label class="depot" id="depot"><input type="file" data-c="fichier" accept=".csv,.txt,.ofx,.qfx,.qif,.pdf"><h2>Déposez un relevé ici, ou cliquez pour le choisir</h2><p class="doux">OFX, CSV, QIF ou PDF. OFX est le plus fiable quand votre banque le propose. Le fichier est lu sur votre appareil ; seules les opérations que vous validez sont enregistrées.</p></label>`}
  ${!S.importe && blocRapprochement()}`;
}
function preparer(r, nom) {
  const existe = new Map(S.tx.map(t => [t.id, t])), mains = S.tx.filter(t => t.source === 'manuel' && C.cptDe(t) === S.cptImp), pris = new Set();
  const lues = I.identifier(r.ops, S.cptImp), presentes = C.dejaPresentes(lues, S.tx.filter(t => C.cptDe(t) === S.cptImp));
  // Le même relevé est-il déjà rangé dans un autre compte ?
  const ailleurs = S.cpts.filter(c => c.id !== S.cptImp).map(c => { const k = new Set(S.tx.filter(t => C.cptDe(t) === c.id && t.source === 'releve').map(t => `${t.date}_${t.amount}`)); return { c, n: lues.filter(o => k.has(`${o.date}_${o.amount}`)).length }; }).sort((a, b) => b.n - a.n)[0];
  const fichier = C.repeteesDansFichier(lues);
  const ops = lues.map(o => {
    // Doublon repéré : dbl = { type, ref, retirer }. Le choix de l'utilisateur est dans o.choix ('retire' ou 'garde').
    const p = presentes.get(o.id), f = fichier.get(o.id), e = existe.get(o.id);
    const dbl = e ? { type: 'deja', ref: e, retirer: true } : p?.sur ? { type: 'date', ref: p.t, retirer: true } : f ? { type: 'fichier', ...f } : p ? { type: 'doute', ref: p.t, retirer: false } : null;
    o = { ...o, dbl, garder: o.choix !== 'retire' };
    if (dbl && dbl.type !== 'doute') return { ...o, etat: 'neuf', ...(dbl.ref.cat ? { cat: dbl.ref.cat, item: dbl.ref.item || '' } : C.devinerClassement(o.label, o.amount, S.tx.filter(t => C.cptDe(t) === S.cptImp), S.fam, cptId(S.cptImp)?.type)) };
    const m = mains.find(t => !pris.has(t.id) && t.amount === o.amount && Math.abs(C.ecartJours(t.date, o.date)) <= 5);
    if (m) { pris.add(m.id); return { ...o, etat: 'main', manuel: m, cat: m.cat, item: m.item }; }
    // Même montant en sens inverse sur un autre compte à vous : virement interne
    const jum = S.tx.find(t => !pris.has(t.id) && C.cptDe(t) !== S.cptImp && t.amount === -o.amount && Math.abs(C.ecartJours(t.date, o.date)) <= 4 && (t.cat === C.INTERNE || /\bVIR/.test(C.sansAccent(`${t.label} ${o.label}`))));
    if (jum) { pris.add(jum.id); return { ...o, etat: 'neuf', cat: C.INTERNE, item: '', jumeau: jum }; }
    return { ...o, etat: 'neuf', ...C.devinerClassement(o.label, o.amount, S.tx.filter(t => C.cptDe(t) === S.cptImp), S.fam, cptId(S.cptImp)?.type) };
  }).sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  S.importe = { ...r, nom, ops, ailleurs: ailleurs && ailleurs.n >= 3 && ailleurs.n >= lues.length * 0.5 ? ailleurs : null };
}
// ---- Tri des doublons à la lecture du fichier ----
const aTrier = () => (S.importe?.ops || []).filter(o => o.dbl && !o.choix);
const MOTIFS = { fichier: 'Présente deux fois dans ce fichier', deja: 'Déjà importée', date: 'Déjà importée à une autre date', doute: 'Ressemble à une opération déjà importée' };
const libTri = (n, k) => k === n ? `Conserver les ${n} lignes` : k ? `Conserver ${k} ligne${k > 1 ? 's' : ''}, supprimer ${n - k}` : `Supprimer ${n > 1 ? `les ${n} doublons` : 'le doublon'}`;
function demanderTri(revoir) {
  const l = revoir ? S.importe.ops.filter(o => o.dbl) : aTrier(); if (!l.length) return;
  const garde = o => o.choix ? o.choix === 'garde' : !o.dbl.retirer, k = l.filter(garde).length;
  ouvrir(h`<form data-form="tri"><h2>${l.length} ligne${l.length > 1 ? 's' : ''} en double dans ce relevé</h2><p>Voulez-vous les conserver ? Les lignes non cochées sont supprimées de la lecture et ne seront pas importées.</p>
  <div class="outils"><button type="button" data-a="tri-tout" data-v="">Tout supprimer</button><button type="button" data-a="tri-tout" data-v="1">Tout conserver</button></div>
  <div class="defile"><table class="t"><thead><tr><th>Conserver</th><th aria-sort="none"><button type="button" class="th" data-a="trier-dom" data-k="date">Date</button> <button type="button" class="th" data-a="trier-dom" data-k="label">Libellé</button></th>${thDom('amount', 'Montant', 'd')}</tr></thead><tbody>${l.map(o => h`<tr ${donneesTri(o)}><td><input type="checkbox" name="${o.id}" data-c="tri" aria-label="Conserver ${o.label}" ${garde(o) ? new Html('checked') : ''}></td><td class="lib">${C.dateFr(o.date)}, ${o.label}<br><span class="petit alerte">${MOTIFS[o.dbl.type]} : </span><span class="petit doux">${C.dateFr(o.dbl.ref.date)}, ${o.dbl.ref.label}</span></td><td class="d">${signe(o.amount)}</td></tr>`)}</tbody></table></div>
  <div class="pied"><button type="button" class="gauche" data-a="annuler-import">Annuler l'import</button><button class="fort" id="ok-tri">${libTri(l.length, k)}</button></div></form>`);
}
function apercu() {
  const r = S.importe, g = r.ops.filter(o => o.garder), retires = r.ops.filter(o => o.choix === 'retire').length, reste = aTrier().length;
  const chx = (k, t) => h`<label class="champ">${t}<select data-c="colonne" data-k="${k}"><option value="-1">Aucune</option>${Array.from({ length: Math.max(...r.lignes.slice(0, 50).map(l => l.length)) }, (_, i) => h`<option value="${i}" ${r.colonnes[k] === i ? new Html('selected') : ''}>${r.colonnes.titre >= 0 && r.lignes[r.colonnes.titre][i] || `Colonne ${i + 1}`}</option>`)}</select></label>`;
  const dates = r.ops.map(o => o.date).sort();
  return h`<section class="bloc"><div class="tete"><h2>${r.nom}</h2><button data-a="annuler-import">Annuler</button></div>
  ${r.lignes && h`<div class="grille">${chx('date', 'Date')}${chx('libelle', 'Libellé')}${chx('montant', 'Montant (une colonne)')}${chx('debit', 'Débit')}${chx('credit', 'Crédit')}</div>`}
  ${!r.ops.length ? h`<p class="alerte">${r.scan ? 'Ce PDF est une image scannée : aucun texte à lire. Téléchargez le relevé en OFX ou CSV depuis le site de votre banque.' : r.lignes ? 'Aucune opération reconnue. Vérifiez les colonnes choisies au-dessus.' : 'Aucune opération reconnue dans ce fichier. Essayez le format OFX ou CSV de votre banque.'}</p>` : h`
  <p>${r.ops.length} opérations du ${C.dateFr(dates[0])} au ${C.dateFr(dates[dates.length - 1])}. Débits : <b class="num">${C.euros(r.ops.filter(o => o.amount < 0).reduce((a, o) => a + o.amount, 0))}</b>, crédits : <b class="num">${C.euros(r.ops.filter(o => o.amount > 0).reduce((a, o) => a + o.amount, 0))}</b>.</p>
  ${reste > 0 ? h`<div class="avis mal"><p>${reste} ligne${reste > 1 ? 's' : ''} en double : choisissez de les conserver ou de les supprimer.</p><button data-a="trier">Choisir</button></div>` : r.ops.some(o => o.dbl) && h`<div class="avis"><p>${retires ? `${retires} doublon${retires > 1 ? 's' : ''} supprimé${retires > 1 ? 's' : ''} de la lecture.` : 'Toutes les lignes en double sont conservées.'}</p><button data-a="trier">Revoir mes choix</button></div>`}
  ${r.ailleurs && h`<p class="avis mal">${r.ailleurs.n} de ces opérations existent déjà dans « ${r.ailleurs.c.name} ». Vérifiez le compte choisi en haut de la page avant d'importer.</p>`}
  ${r.format === 'PDF' && h`<p class="avis">Un PDF n'a pas de structure fixe : comparez ces deux totaux à ceux du relevé avant d'importer. Cliquez sur un montant pour inverser débit et crédit.</p>`}
  ${r.comptes > 1 && h`<p class="avis mal">Ce fichier contient ${r.comptes} comptes différents : téléchargez un fichier par compte.</p>`}
  ${r.acct && cptId(S.cptImp)?.ref && cptId(S.cptImp).ref !== r.acct && h`<p class="avis mal">Ce fichier vient d'un compte finissant par ${r.acct}, alors que ${cptId(S.cptImp).name} finit par ${cptId(S.cptImp).ref}. Vérifiez le compte choisi en haut de la page.</p>`}
  <div class="defile"><table class="t"><thead><tr><th>Importer</th>${thTri('imp', 'date')}${thTri('imp', 'label')}${thTri('imp', 'cat')}${thTri('imp', 'amount', 'd')}</tr></thead><tbody>${trierPar(r.ops.map((o, i) => ({ ...o, i })), S.tri.imp).map(({ i, ...o }) => o.choix !== 'retire' && h`<tr><td><input type="checkbox" data-c="garder" data-n="${i}" aria-label="Importer ${o.label}" ${o.garder ? new Html('checked') : ''}></td><td class="num">${C.dateFr(o.date)}</td><td class="lib">${o.label}${o.dbl && h`<br><span class="petit alerte">${MOTIFS[o.dbl.type]}${o.choix === 'garde' && ', conservée'}</span>`}${o.jumeau && h`<br><span class="petit ok">Virement avec ${nomCpt(o.jumeau)}</span>`}${o.etat === 'main' && h`<br><span class="petit ok">Remplace votre saisie « ${o.manuel.label} »</span>`}</td><td>${h`<select data-c="cat-import" data-n="${i}" class="${o.cat ? '' : 'vide'}" aria-label="Classement">${options(o.cat, o.item)}</select>`}</td><td class="d">${r.format === 'PDF' ? h`<button class="lien num" data-a="inverser" data-n="${i}" title="Inverser débit et crédit">${signe(o.amount)}</button>` : signe(o.amount)}</td></tr>`)}</tbody></table></div>
  <div class="pied"><button class="fort" data-a="importer" ${g.length ? '' : new Html('disabled')}>Importer ${g.length} opération${g.length > 1 ? 's' : ''}</button></div>`}</section>`;
}
function blocRapprochement() {
  const reste = absentes(), lies = S.tx.filter(t => t.link).length;
  const cc = cptId(S.cptImp) || S.cpts[0], ref = cc.date && refDe(cc);
  return h`<section class="bloc"><h2>Contrôle du solde${plusieurs() && ` : ${cc.name}`}</h2>${cc.date ? h`<p>D'après vos opérations, le compte est à <b class="num">${C.euros(actuel(cc))}</b> au ${C.dateLongue(ref)}. Comparez avec votre banque.</p>
  <form class="grille" data-form="controle"><label class="champ">Solde affiché par la banque<input name="solde" inputmode="decimal" required placeholder="1 234,56"></label><label class="champ">À la date du<input type="date" name="date" value="${ref}" required></label><div class="champ" style="display:grid;align-content:end"><button>Comparer</button></div></form><div id="r-controle" role="status"></div>` : h`<p>Indiquez une fois le solde du compte à une date donnée ; il sera ensuite suivi automatiquement.</p><div><button class="fort" data-a="solde">Indiquer le solde</button></div>`}</section>
  <section class="bloc"><div class="tete"><h2>Rapprochements à confirmer</h2>${S.prop.length > 1 && h`<button data-a="tout-lier">Tout confirmer</button>`}</div>
  ${S.prop.length ? h`<div class="defile"><table class="t"><thead><tr><th>Opération du relevé</th><th class="d">Montant</th><th>Échéance prévue</th><th class="d">Prévu</th><th></th></tr></thead><tbody>${S.prop.map((p, i) => h`<tr><td class="lib">${p.t.label}<br><span class="petit doux">${C.dateFr(p.t.date)}</span></td><td class="d">${C.euros(p.t.amount)}</td><td>${p.o.e.name}<br><span class="petit doux">${C.dateFr(p.o.date)}</span></td><td class="d">${C.euros(p.o.amount)}${p.t.amount !== p.o.amount && h`<br><span class="petit alerte">écart ${signe(p.t.amount - p.o.amount)}</span>`}</td><td class="actions"><button data-a="lier" data-n="${i}">Confirmer</button></td></tr>`)}</tbody></table></div>` : h`<p class="doux">Rien à confirmer. ${lies} opération${lies > 1 ? 's' : ''} rapprochée${lies > 1 ? 's' : ''} à ce jour.</p>`}</section>
  ${reste.length > 0 && h`<section class="bloc"><h2>Échéances absentes des relevés</h2><p class="doux">Prévues sur une période déjà importée, mais sans opération correspondante. Tant qu'elles restent ici, elles comptent comme prévues.</p><div class="defile"><table class="t"><thead><tr><th>Échéance</th><th>Date</th><th class="d">Prévu</th><th></th></tr></thead><tbody>${reste.map(o => h`<tr><td>${o.e.name}</td><td class="num">${C.dateFr(o.date)}</td><td class="d">${C.euros(o.amount)}</td><td class="actions"><button data-a="associer" data-cle="${o.cle}" data-date="${o.date}">Trouver l'opération</button> <button data-a="ecarter" data-cle="${o.cle}">Écarter ce mois</button></td></tr>`)}</tbody></table></div></section>`}`;
}
async function importer() {
  if (aTrier().length) return demanderTri();
  const r = S.importe, pris = new Set([...S.tx.map(t => t.id), ...r.ops.filter(o => o.garder && o.dbl?.type !== 'deja').map(o => o.id)]);
  // Une ligne « déjà importée » que l'on conserve reçoit un nouvel identifiant, pour ne pas écraser l'existante
  const g = r.ops.filter(o => o.garder).map(o => { if (o.dbl?.type !== 'deja') return o; const base = o.id.replace(/_\d+$/, ''); let n = 0; while (pris.has(`${base}_${n}`)) n++; pris.add(`${base}_${n}`); return { ...o, id: `${base}_${n}` }; });
  const neuves = g.map(o => ({ id: o.id, date: o.date, label: o.label, amount: o.amount, cat: o.cat, item: o.item, source: 'releve', link: o.manuel?.link || '', note: o.manuel?.note || '', compte: S.cptImp }));
  // Rapprochement automatique des correspondances sûres
  const autres = S.tx.filter(t => !g.some(o => o.manuel?.id === t.id));
  const dates = neuves.map(t => t.date).sort(), dec = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
  const lib = C.occurrencesLibres(S.ech, [...autres, ...neuves], dec(dates[0], -31), dec(dates[dates.length - 1], 31));
  const { surs } = C.rapprocher(neuves, lib);
  for (const { t, o } of surs) { t.link = o.cle; if (!t.cat || t.cat === C.REVENU) { t.cat = o.e.cat; t.item = o.e.item; } }
  const ops = [...neuves.map(t => ({ col: 'transactions', id: t.id, data: t })), ...g.filter(o => o.manuel).flatMap(o => [{ col: 'transactions', id: o.manuel.id, data: null }, ...docsDe(o.manuel.id).map(d => ({ col: 'documents', id: d.id, data: { ...d, op: o.id } }))]),
    ...g.filter(o => o.jumeau && o.cat === C.INTERNE && o.jumeau.cat !== C.INTERNE).map(o => txMaj(o.jumeau, { cat: C.INTERNE, item: '' }))];
  const cc = cptId(S.cptImp);
  const neufC = { ...cc, ref: cc.ref || r.acct || '', ...(r.solde && !cc.date ? { solde: r.solde.montant, date: r.solde.date } : {}) };
  if (JSON.stringify(neufC) !== JSON.stringify(cc)) ops.push({ col: 'comptes', id: cc.id, data: neufC });
  const attendu = r.solde && cc.date ? r.solde : null;
  const listes = { transactions: S.tx, documents: S.docs, comptes: S.cpts }, avant = ops.map(o => ({ col: o.col, id: o.id, data: listes[o.col].find(x => x.id === o.id) || null }));
  if (!await sauver(ops, `${neuves.length} opération${neuves.length > 1 ? 's' : ''} importée${neuves.length > 1 ? 's' : ''}, ${surs.length} rapprochée${surs.length > 1 ? 's' : ''} automatiquement.`, 'Annuler l\'import', () => sauver(avant, 'Import annulé.'))) return;
  S.importe = null; S.annee = +dates[dates.length - 1].slice(0, 4); S.mois = +dates[dates.length - 1].slice(5, 7) - 1; dessiner();
  if (attendu) controler(attendu.montant, attendu.date);
}
function controler(m, d) {
  const el = $('#r-controle'); if (!el) return;
  const c = C.soldeAu(cptId(S.cptImp), S.tx, d), e = m - c;
  el.innerHTML = e ? h`<div class="avis mal"><p>Écart de <b class="num">${signe(e)}</b> au ${C.dateFr(d)} : la banque indique ${C.euros(m)}, vos opérations donnent ${C.euros(c)}. Cherchez une opération manquante ou en double de ce montant.</p><button data-a="recaler" data-m="${m}" data-d="${d}">Repartir du solde de la banque</button></div>` : h`<div class="avis"><p class="ok"><b>Les soldes concordent au ${C.dateFr(d)}.</b></p></div>`;
}

// ---- Réglages ----
function vueReglages() {
  return h`<h1>Réglages</h1>
  <section class="bloc"><div class="tete"><h2>Comptes</h2><button data-a="editer-cpt">Ajouter un compte</button></div><div class="defile"><table class="t"><thead><tr><th>Compte</th><th>Type</th><th class="d">Solde de départ</th><th class="d">Solde actuel</th><th></th></tr></thead><tbody>${S.cpts.map(c => h`<tr><td><b>${c.name}</b>${c.ref && h`<br><span class="petit doux">Finit par ${c.ref}</span>`}</td><td>${TYPES[c.type]}</td><td class="d">${c.date ? h`${C.euros(c.solde)}<br><span class="petit doux">au ${C.dateFr(c.date)}</span>` : 'À indiquer'}</td><td class="d">${c.date && C.euros(actuel(c))}</td><td class="actions"><button data-a="editer-cpt" data-id="${c.id}">Modifier</button></td></tr>`)}</tbody></table></div></section>
  ${blocAlertes()}
  <section class="bloc"><div class="tete"><h2>Familles de dépenses</h2><button data-a="editer-fam">Ajouter une famille</button></div><div class="defile"><table class="t"><thead><tr><th>Famille</th><th>Postes</th><th class="d">Budget mensuel</th><th></th></tr></thead><tbody>${S.fam.map(f => h`<tr><td>${puce(f.id)} <b>${f.name}</b></td><td class="lib doux">${f.postes.join(', ')}</td><td class="d">${f.budget ? C.euros(f.budget) : 'Aucun'}</td><td class="actions"><button data-a="editer-fam" data-id="${f.id}">Modifier</button></td></tr>`)}</tbody></table></div></section>
  <section class="bloc"><h2>Sauvegarde</h2><p>Gardez une copie de vos données. Le fichier contient vos opérations bancaires : rangez-le en lieu sûr. Les photos et PDF de la bibliothèque n'y sont pas inclus.</p><div class="outils"><button data-a="export-json">Télécharger la sauvegarde</button><button data-a="export-csv">Exporter les opérations en CSV</button><label class="bouton" tabindex="0">Restaurer une sauvegarde<input type="file" accept=".json" data-c="restaurer" hidden></label></div></section>
  <section class="bloc"><h2>Autres appareils</h2><p>Ce lien installe l'application sur votre téléphone sans recopier la configuration Firebase. Gardez-le pour vous.</p><div class="outils"><button data-a="copier-lien">Copier le lien d'installation</button><button data-a="oublier-config">Retirer la configuration de cet appareil</button><button data-a="sortir">Se déconnecter</button></div><p class="petit doux">Déconnexion automatique après 30 minutes sans activité.</p></section>`;
}

// ---- Fenêtres de saisie ----
const ouvrir = html => { dlg.innerHTML = html; if (!dlg.open) dlg.showModal(); };
const pied = (suppr, txt = 'Enregistrer') => h`<p class="alerte" id="err" role="alert"></p><div class="pied">${suppr && h`<button type="button" class="danger gauche" data-a="${suppr}">Supprimer</button>`}<button type="button" data-a="fermer">Annuler</button><button class="fort">${txt}</button></div>`;
const erreur = m => { $('#err', dlg).textContent = m; };
const val = c => c ? (c / 100).toFixed(2).replace('.', ',') : '';
let edite = null;

function formOperation(t) {
  edite = t; const rel = t?.source === 'releve';
  ouvrir(h`<form data-form="operation" class="grille"><h2 class="large">${t ? 'Modifier l\'opération' : 'Ajouter une opération'}</h2>
  ${rel ? h`<p class="large">${C.dateFr(t.date)}, <b class="num">${C.euros(t.amount)}</b>. La date et le montant viennent du relevé.</p>` : h`<label class="champ">Sens<select name="sens"><option value="-1">Dépense</option><option value="1" ${t?.amount > 0 ? new Html('selected') : ''}>Rentrée d'argent</option></select></label><label class="champ">Montant (€)<input name="montant" inputmode="decimal" required value="${val(Math.abs(t?.amount || 0))}"></label><label class="champ">Date<input type="date" name="date" required value="${t?.date || J}"></label>`}
  <label class="champ large">Libellé<input name="label" maxlength="200" required value="${t?.label}"></label>
  ${plusieurs() && !rel && h`<label class="champ large">Compte<select name="compte">${optCpts(t ? C.cptDe(t) : S.cpt || C.PRINCIPAL)}</select></label>`}
  <label class="champ large">Classement<select name="cat">${options(t?.cat || '', t?.item)}</select></label>
  <label class="champ large">Note<input name="note" maxlength="500" value="${t?.note}"></label>
  ${t?.link && h`<label class="case large"><input type="checkbox" name="delier"> Annuler le rapprochement avec « ${S.ech.find(e => e.id === t.link.split('|')[0])?.name || 'échéance supprimée'} »</label>`}
  ${t && h`<div class="large"><b>Documents joints</b>${docsDe(t.id).map(d => h`<br><button type="button" class="lien" data-a="voir-doc" data-id="${d.id}">${d.name}</button>`)}<div class="outils" style="margin-top:.5rem">${boutonsAjout(t.id)}</div></div>`}
  <div class="large">${pied(t && 'suppr-op')}</div></form>`);
}
function formEcheance(e, type) {
  edite = e || { type }; type = edite.type; const abo = type === 'abonnement';
  const rec = abo ? [1, 2, 3, 6, 12] : [0, 12, 6, 3, 2, 1];
  const ch = (e?.changes || []).slice().sort((a, b) => a.from < b.from ? -1 : 1), der = ch.length ? ch[ch.length - 1].amount : e?.amount;
  const prochain = C.iso(+J.slice(0, 4) + (J.slice(5, 7) === '12' ? 1 : 0), +J.slice(5, 7) % 12, 1);
  ouvrir(h`<form data-form="echeance" class="grille"><h2 class="large">${e ? 'Modifier' : 'Ajouter'} ${abo ? 'un abonnement' : 'une prévision'}</h2>
  <label class="champ large">Nom<input name="name" maxlength="80" required value="${e?.name}" placeholder="${abo ? 'Électricité' : 'Taxe foncière'}"></label>
  <label class="champ">Sens<select name="sens"><option value="-1">Dépense</option><option value="1" ${e?.sens > 0 ? new Html('selected') : ''}>Rentrée d'argent</option></select></label>
  <label class="champ">Montant (€)<input name="montant" inputmode="decimal" required value="${val(der)}"></label>
  ${e?.every > 0 && h`<label class="champ">Si le montant change<select name="portee"><option value="date">Appliquer à partir du</option><option value="tout">Corriger depuis le début</option></select></label><label class="champ">Nouveau montant dès le<input type="date" name="des" value="${prochain}"></label>`}
  <label class="champ">Rythme<select name="every">${rec.map(r => h`<option value="${r}" ${r === (e?.every ?? rec[0]) ? new Html('selected') : ''}>${RYTHMES[r]}</option>`)}</select></label>
  <label class="champ">${abo ? 'Première échéance' : 'Date prévue'}<input type="date" name="start" required value="${e?.start || J}"></label>
  <label class="champ">Dernière échéance<input type="date" name="end" value="${e?.end}"><small>Vide si pas de fin prévue.</small></label>
  ${plusieurs() && h`<label class="champ">Compte<select name="compte">${optCpts(e ? C.cptDe(e) : S.cpt || C.PRINCIPAL)}</select></label><label class="champ">Virement vers<select name="vers">${optCpts(e?.vers, 'Aucun, c\'est une dépense')}</select><small>Pour alimenter un de vos autres comptes.</small></label>`}
  <label class="champ large">Classement<select name="cat">${options(e?.cat ?? (abo ? 'abonnements' : ''), e?.item, 'Choisir une famille')}</select></label>
  <label class="champ large">Mot présent sur le relevé<input name="motcle" maxlength="60" value="${e?.motcle}"><small>Facultatif. Par exemple « EDF » : aide à retrouver l'opération automatiquement.</small></label>
  <div class="large">${pied(e && 'suppr-ech')}</div></form>`);
}
function formFamille(f) {
  edite = f || null;
  ouvrir(h`<form data-form="famille" class="grille"><h2 class="large">${f ? 'Modifier la famille' : 'Ajouter une famille'}</h2>
  <label class="champ">Nom<input name="name" maxlength="60" required value="${f?.name}"></label>
  <label class="champ">Budget mensuel (€)<input name="budget" inputmode="decimal" value="${val(f?.budget)}"><small>Facultatif.</small></label>
  <label class="champ large">Postes, un par ligne<textarea name="postes">${f?.postes.join('\n')}</textarea></label>
  ${!f && S.fam.filter(x => x.slot).length >= 8 && h`<p class="large petit doux">Les 8 couleurs distinctes du graphique sont prises : cette famille y apparaîtra en gris.</p>`}
  <div class="large">${pied(f && 'suppr-fam')}</div></form>`);
}
const TYPES = { courant: 'Compte courant', joint: 'Compte joint', epargne: 'Épargne' };
function formCompte(c) {
  edite = c || null;
  ouvrir(h`<form data-form="compte" class="grille"><h2 class="large">${c ? 'Modifier le compte' : 'Ajouter un compte'}</h2>
  <label class="champ">Nom<input name="name" maxlength="60" required value="${c?.name}" placeholder="Livret A"></label>
  <label class="champ">Type<select name="type">${Object.entries(TYPES).map(([k, v]) => h`<option value="${k}" ${k === c?.type ? new Html('selected') : ''}>${v}</option>`)}</select></label>
  <p class="large">Relevez sur votre banque le solde en fin de journée, à une date de votre choix. Les opérations suivantes le font évoluer.</p>
  <label class="champ">Solde (€)<input name="solde" inputmode="decimal" required value="${c?.date ? (c.solde / 100).toFixed(2).replace('.', ',') : ''}" placeholder="1 234,56"></label><label class="champ">Date<input type="date" name="date" max="${J}" required value="${c?.date || J}"></label>
  ${c?.ref && h`<label class="case large"><input type="checkbox" name="oublier"> Oublier le numéro finissant par ${c.ref}, reconnu à l'import</label>`}
  <div class="large">${pied(c && 'suppr-cpt')}</div></form>`);
}
function blocAlertes() {
  const a = S.reg.alertes || { actif: true, jours: 7, seuil: 10000, plancher: 0 };
  return h`<section class="bloc"><h2>Alertes par mail</h2><p>Un mail part le matin quand une échéance importante approche, quand un compte risque de passer sous le solde minimum dans les 30 jours, ou quand une garantie arrive à son terme.</p>
  <form class="grille" data-form="alertes"><label class="champ">Prévenir combien de jours avant<select name="jours">${[3, 7, 14, 30].map(n => h`<option value="${n}" ${n === a.jours ? new Html('selected') : ''}>${n} jours</option>`)}</select></label>
  <label class="champ">Échéances à partir de (€)<input name="seuil" inputmode="decimal" required value="${(a.seuil / 100).toString().replace('.', ',')}"></label>
  <label class="champ">Solde minimum (€)<input name="plancher" inputmode="decimal" required value="${(a.plancher / 100).toString().replace('.', ',')}"></label>
  <label class="case large"><input type="checkbox" name="actif" ${a.actif ? new Html('checked') : ''}> Recevoir les alertes</label><div class="large"><button>Enregistrer les alertes</button></div></form></section>`;
}

// ---- Bibliothèque de documents ----
const CATDOC = { facture: 'Factures', garantie: 'Garanties', contrat: 'Contrats', impots: 'Impôts', autre: 'Autres' };
let brouillon = null, pagesVues = [];
const tagsDe = d => d.tags || [];
const lireTags = txt => { const vus = new Set(); return String(txt || '').split(/[,;\n]/).map(t => t.replace(/^[\s#]+/, '').replace(/\s+/g, ' ').trim().slice(0, 30)).filter(t => { const k = C.sansAccent(t); return t && !vus.has(k) && vus.add(k); }).slice(0, 15); };
const tousTags = () => { const n = new Map(); S.docs.forEach(d => tagsDe(d).forEach(t => n.set(t, (n.get(t) || 0) + 1))); return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr')).map(x => x[0]); };
// Nom de fichier utile, sauf ceux que donnent les appareils photo
const nomFichier = f => { const n = f.name.replace(/\.[^.]+$/, '').replace(/[_\s]+/g, ' ').trim(); return /^(img|image|photo|dsc|pxl|scan|screenshot|capture|document)?[\s\d().-]*$/i.test(n) ? '' : n.slice(0, 80); };
const texteDoc = d => { const t = d.op && S.tx.find(x => x.id === d.op); return C.sansAccent([d.name, d.note, ...tagsDe(d), CATDOC[d.cat], C.dateFr(d.date), t ? t.label : ''].join(' ')); };
const boutonsAjout = (op = '', page = false) => h`<label class="bouton" tabindex="0">Prendre une photo<input type="file" accept="image/*" capture="environment" hidden data-c="${page ? 'ajout-page' : 'ajout-doc'}" data-op="${op}"></label><label class="bouton" tabindex="0">Choisir un fichier<input type="file" accept="image/*,application/pdf" multiple hidden data-c="${page ? 'ajout-page' : 'ajout-doc'}" data-op="${op}"></label>`;
function vueDocuments() {
  return h`<div class="tete"><h1>Documents</h1><div class="outils">${boutonsAjout()}</div></div>
  ${S.docs.length > 0 && h`<div class="grille"><label class="champ">Rechercher<input type="search" data-i="qdoc" value="${S.fdoc.q}" placeholder="Nom, tag, note, magasin, date"></label><label class="champ">Type<select data-c="fdoc"><option value="">Tous</option>${Object.entries(CATDOC).map(([k, v]) => h`<option value="${k}" ${k === S.fdoc.cat ? new Html('selected') : ''}>${v}</option>`)}</select></label></div>`}
  <section id="biblio" class="bibliotheque">${listeDocuments()}</section>`;
}
function listeDocuments() {
  if (!S.docs.length) return h`<div class="bloc"><p>Photographiez une facture, un ticket ou une garantie, ou ajoutez un PDF. Vous pourrez le relier à une opération et être prévenu avant la fin d'une garantie.</p></div>`;
  const tags = tousTags(); if (!tags.includes(S.fdoc.tag)) S.fdoc.tag = '';
  const mots = C.sansAccent(S.fdoc.q).split(/\s+/).filter(Boolean).map(m => m.replace(/^#/, ''));
  const l = S.docs.filter(d => (!S.fdoc.cat || d.cat === S.fdoc.cat) && (!S.fdoc.tag || tagsDe(d).includes(S.fdoc.tag)) && mots.every(m => texteDoc(d).includes(m)));
  const barre = tags.length > 0 && h`<div class="tags" role="group" aria-label="Filtrer par tag">${tags.slice(0, 40).map(t => h`<button data-a="filtre-tag" data-t="${t}" aria-pressed="${t === S.fdoc.tag}">${t}</button>`)}</div>`;
  if (!l.length) return h`${barre}<div class="bloc"><p>Aucun document ne correspond.</p></div>`;
  return h`${barre}<div class="biblio">${l.map(d => h`<button data-a="voir-doc" data-id="${d.id}"><span class="vig">${d.vignette ? h`<img src="${d.vignette}" alt="">` : 'PDF'}</span><b>${d.name}</b><span class="petit doux">${C.dateFr(d.date)}${d.pages.length > 1 && `, ${d.pages.length} pages`}</span>${tagsDe(d).length > 0 && h`<span class="petit accent">${tagsDe(d).join(', ')}</span>`}${d.garantie && h`<span class="petit ${d.garantie < J ? 'alerte' : 'ok'}">${d.garantie < J ? 'Garantie finie le' : 'Garanti jusqu\'au'} ${C.dateFr(d.garantie)}</span>`}</button>`)}</div>`;
}
async function ajouterFichiers(files, op) {
  if (!files.length) return;
  if (op !== undefined) { const t = S.tx.find(x => x.id === op); brouillon = { id: B.nouvelId(), nouveau: true, name: t ? t.label.slice(0, 80) : nomFichier(files[0]), tags: [], cat: 'facture', date: t?.date || J, garantie: '', op, note: '', pages: [], vignette: '', neuves: [] }; }
  dire('Préparation du document…');
  for (const f of files) {
    if (brouillon.pages.length + brouillon.neuves.length >= 20) { dire('20 pages au maximum par document.'); break; }
    try { brouillon.neuves.push(await D.preparerPage(f)); } catch (e) { console.error(e); dire(e.lisible || `« ${f.name} » n'a pas pu être lu. Essayez une photo JPEG ou un PDF.`); }
  }
  if (brouillon.neuves.length || brouillon.pages.length) { $('#toast').classList.remove('vu'); formDocument(); }
}
function garderSaisie() { const f = $('[data-form=document]', dlg); if (f) Object.assign(brouillon, Object.fromEntries(new FormData(f))); }
function formDocument() {
  const b = brouillon, ops = S.tx.filter(t => t.id === b.op || t.amount < 0).slice(0, 200); const opb = S.tx.find(t => t.id === b.op); if (opb && !ops.includes(opb)) ops.unshift(opb);
  ouvrir(h`<form data-form="document" class="grille"><h2 class="large">${b.nouveau ? 'Ajouter un document' : 'Modifier le document'}</h2>
  <div class="large pages">${b.pages.length > 0 && h`<span class="petit doux">${b.pages.length} page${b.pages.length > 1 ? 's' : ''} déjà enregistrée${b.pages.length > 1 ? 's' : ''}</span>`}${b.neuves.map((p, i) => h`<figure>${p.vignette ? h`<img src="${p.vignette}" alt="Page ${i + 1}">` : 'PDF'}<button type="button" class="lien petit" data-a="retirer-page" data-n="${i}">Retirer</button></figure>`)}</div>
  <div class="large outils">${boutonsAjout('', true)}</div>
  <label class="champ large">Nom<input name="name" maxlength="80" required value="${b.name}" placeholder="Lave-linge, facture Darty"></label>
  <label class="champ large">Tags<input name="tags" maxlength="300" value="${Array.isArray(b.tags) ? b.tags.join(', ') : b.tags}" placeholder="cuisine, électroménager, Darty"><small>Séparez-les par des virgules.</small></label>
  ${tousTags().length > 0 && h`<div class="large tags" role="group" aria-label="Tags déjà utilisés">${tousTags().slice(0, 15).map(t => h`<button type="button" data-a="ajouter-tag" data-t="${t}">${t}</button>`)}</div>`}
  <label class="champ">Type<select name="cat">${Object.entries(CATDOC).map(([k, v]) => h`<option value="${k}" ${k === b.cat ? new Html('selected') : ''}>${v}</option>`)}</select></label>
  <label class="champ">Date<input type="date" name="date" required value="${b.date}"></label>
  <label class="champ">Fin de garantie<input type="date" name="garantie" value="${b.garantie}"><small>Facultatif. Un mail vous prévient 30 jours avant.</small></label>
  <label class="champ">Opération liée<select name="op"><option value="">Aucune</option>${ops.map(t => h`<option value="${t.id}" ${t.id === b.op ? new Html('selected') : ''}>${C.dateFr(t.date)} ${C.euros(t.amount)} ${t.label.slice(0, 40)}</option>`)}</select></label>
  <label class="champ large">Note<input name="note" maxlength="500" value="${b.note}"></label><div class="large">${pied(null)}</div></form>`);
}
async function enregistrerDocument(d) {
  const b = brouillon, bt = $('button.fort', dlg); if (!b.pages.length && !b.neuves.length) return erreur('Ajoutez au moins une page.');
  bt.disabled = true; bt.textContent = 'Envoi en cours…'; const pages = [...b.pages];
  try { for (const p of b.neuves) pages.push({ mime: p.mime, taille: p.octets.length, parts: await B.envoyerFichier(b.id, pages.length, p.octets) }); }
  catch (e) { console.error(e); bt.disabled = false; bt.textContent = 'Enregistrer'; return erreur('Envoi impossible. Vérifiez la connexion internet, puis réessayez.'); }
  const data = { name: d.name.trim(), cat: d.cat, date: d.date, garantie: d.garantie, op: d.op, note: d.note.trim(), tags: lireTags(d.tags), pages, vignette: b.vignette || b.neuves[0]?.vignette || '' };
  if (await sauver([{ col: 'documents', id: b.id, data }], 'Document enregistré.')) dlg.close(); else { bt.disabled = false; bt.textContent = 'Enregistrer'; }
}
async function voirDocument(id) {
  const d = S.docs.find(x => x.id === id); if (!d) return; const t = S.tx.find(x => x.id === d.op);
  ouvrir(h`<div style="display:grid;gap:1rem"><h2>${d.name}</h2><p class="doux">${CATDOC[d.cat]}, ${C.dateFr(d.date)}${d.garantie && `. Garantie jusqu'au ${C.dateFr(d.garantie)}`}${t && `. Lié à ${t.label}, ${C.euros(t.amount)}`}</p>${tagsDe(d).length > 0 && h`<div class="tags">${tagsDe(d).map(x => h`<button data-a="chercher-tag" data-t="${x}">${x}</button>`)}</div>`}${d.note && h`<p>${d.note}</p>`}<div id="pages-doc" class="visionneuse"><p>Ouverture…</p></div><div class="pied"><button class="danger gauche" data-a="suppr-doc" data-id="${id}">Supprimer</button><button data-a="editer-doc" data-id="${id}">Renommer ou ajouter des tags</button><button class="fort" data-a="fermer">Fermer</button></div></div>`);
  const z = $('#pages-doc');
  try {
    const l = await Promise.all(d.pages.map(async (p, i) => ({ mime: p.mime, octets: await B.recevoirFichier(id, i, p.parts), nom: `${d.name}${d.pages.length > 1 ? ` ${i + 1}` : ''}` })));
    if (!z.isConnected) return; pagesVues = l; z.replaceChildren();
    for (const [i, p] of l.entries()) { await D.afficher(p, z); z.insertAdjacentHTML('beforeend', h`<button data-a="telecharger-doc" data-n="${i}">Télécharger${l.length > 1 ? ` la page ${i + 1}` : ''}</button>`); }
  } catch (e) { console.error(e); if (z.isConnected) z.innerHTML = '<p class="alerte">Le fichier n\'a pas pu être chargé. Vérifiez la connexion internet, puis réessayez.</p>'; }
}
function confirmerSuppressionDoc(id) { const d = S.docs.find(x => x.id === id); ouvrir(h`<div style="display:grid;gap:1rem"><h2>Supprimer « ${d.name} » ?</h2><p>Le document et ses ${d.pages.length} page${d.pages.length > 1 ? 's' : ''} seront effacés définitivement.</p><div class="pied"><button data-a="fermer">Annuler</button><button class="danger" data-a="suppr-doc-oui" data-id="${id}">Supprimer</button></div></div>`); }
// ---- Export CSV ----
function formExport() {
  const n = S.vue === 'operations' ? operationsVues().length : S.tx.length, filtre = S.vue === 'operations' && n < S.tx.length, t = S.tri.ops;
  ouvrir(h`<form data-form="export" class="grille"><h2 class="large">Exporter les opérations</h2>
  ${filtre && h`<label class="champ large">Opérations<select name="quoi"><option value="vues">Celles affichées avec vos filtres (${n})</option><option value="tout">Toutes (${S.tx.length})</option></select></label>`}
  <label class="champ">Trier par<select name="k">${Object.entries(NOMS_TRI).filter(([k]) => k !== 'compte' || plusieurs()).map(([k, v]) => h`<option value="${k}" ${k === t.k ? new Html('selected') : ''}>${v}</option>`)}</select></label>
  <label class="champ">Ordre<select name="s"><option value="1">Croissant (A à Z)</option><option value="-1" ${t.s < 0 ? new Html('selected') : ''}>Décroissant (Z à A)</option></select></label>
  <p class="large petit doux">Fichier CSV, à ouvrir dans Excel ou Google Sheets. Croissant : dates les plus anciennes ou plus grosses dépenses d'abord. Décroissant : dates les plus récentes ou plus grosses rentrées d'abord.</p>
  <div class="large">${pied(null, 'Télécharger')}</div></form>`);
}
function exporter(d) {
  const q = s => { s = String(s ?? ''); if (/^[=+\-@\t]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
  const l = trierPar(d.quoi === 'vues' ? operationsVues() : S.tx, { k: d.k, s: +d.s });
  telecharger(`operations-${J}.csv`, '\ufeff' + ['Date;Libellé;Montant;Famille;Poste;Compte;Note', ...l.map(t => [C.dateFr(t.date), q(t.label), (t.amount / 100).toFixed(2).replace('.', ','), q(nomFam(t.cat)), q(t.item), q(nomCpt(t)), q(t.note)].join(';'))].join('\r\n'), 'text/csv');
  dlg.close(); dire(`${l.length} opération${l.length > 1 ? 's' : ''} exportée${l.length > 1 ? 's' : ''}.`);
}

// ---- Nettoyage des doublons ----
let paires = [];
const poids = t => (docsDe(t.id).length ? 8 : 0) + (t.link ? 4 : 0) + (t.source === 'releve' ? 2 : 0) + (t.cat ? 1 : 0);
function fenetreDoublons() {
  // La ligne la plus complète est gardée, l'autre est proposée à la suppression
  paires = C.chercherDoublons(S.tx).map(([a, b]) => poids(b) > poids(a) ? { garde: b, suppr: a } : { garde: a, suppr: b });
  const lig = t => h`${C.dateFr(t.date)}, ${t.label}<br><span class="petit doux">${nomCpt(t)}, ${t.source === 'manuel' ? 'saisie à la main' : 'relevé'}${t.link && ', rapprochée'}</span>`;
  ouvrir(paires.length ? h`<form data-form="doublons"><h2>${paires.length} doublon${paires.length > 1 ? 's' : ''} possible${paires.length > 1 ? 's' : ''}</h2><p>Même montant, dates proches et libellés semblables. Cochez seulement les vrais doublons : deux achats identiques à quelques jours d'écart peuvent être normaux.</p>
  <label class="case"><input type="checkbox" data-c="tout-doublons"> Tout cocher</label>
  <div class="defile"><table class="t"><thead><tr><th>Supprimer</th><th aria-sort="none"><button type="button" class="th" data-a="trier-dom" data-k="date">Date</button> <button type="button" class="th" data-a="trier-dom" data-k="label">Libellé</button></th>${thDom('amount', 'Montant', 'd')}</tr></thead><tbody>${paires.map((p, i) => h`<tr ${donneesTri(p.suppr)}><td><input type="checkbox" name="d${i}" aria-label="Supprimer le doublon ${p.suppr.label}"></td><td class="lib"><b>Supprimée</b> : ${lig(p.suppr)}<br><b>Gardée</b> : ${lig(p.garde)}</td><td class="d">${C.euros(p.garde.amount)}</td></tr>`)}</tbody></table></div>${pied(null, 'Supprimer les lignes cochées')}</form>` : h`<div style="display:grid;gap:1rem"><h2>Aucun doublon trouvé</h2><p>Aucune paire d'opérations avec le même montant, des dates proches et des libellés semblables.</p><div class="pied"><button class="fort" data-a="fermer">Fermer</button></div></div>`);
}
function formAssocier(cle, date) {
  const e = S.ech.find(x => x.id === cle.split('|')[0]); if (!e) return;
  const m = C.montantEcheance(e, date), l = S.tx.filter(t => !t.link && C.cptDe(t) === C.cptDe(e) && Math.sign(t.amount) === Math.sign(m) && Math.abs(C.ecartJours(t.date, date)) <= 45).sort((a, b) => Math.abs(a.amount - m) - Math.abs(b.amount - m)).slice(0, 12);
  ouvrir(h`<div style="display:grid;gap:1rem"><h2>${e.name}, ${C.euros(m)} prévus le ${C.dateFr(date)}</h2>${l.length ? h`<table class="t"><tbody>${l.map(t => h`<tr><td class="lib">${t.label}<br><span class="petit doux">${C.dateFr(t.date)}</span></td><td class="d">${C.euros(t.amount)}</td><td class="actions"><button data-a="lier-a" data-id="${t.id}" data-cle="${cle}">Choisir</button></td></tr>`)}</tbody></table>` : h`<p>Aucune opération libre à moins de 45 jours de cette date.</p>`}<div class="pied"><button data-a="fermer">Fermer</button></div></div>`);
}
const txMaj = (t, p) => ({ col: 'transactions', id: t.id, data: { ...t, ...p } });
const lierOp = (t, o) => txMaj(t, { link: o.cle, ...(!t.cat || t.cat === C.REVENU ? { cat: o.e.cat, item: o.e.item } : {}) });

// ---- Formulaires ----
const formulaires = {
  config(d) { const c = B.lireConfig(d.c); if (!c) return ecranConfig('Bloc non reconnu. Il doit contenir au moins apiKey, authDomain, projectId et appId.'); B.enregistrerConfig(c); location.reload(); },
  async connexion(d, f) {
    const b = $('button.fort', f); b.disabled = true; b.textContent = 'Connexion…';
    try { await B.connecter(d.mail.trim(), d.mdp, !!d.rester); } catch (e) { ecranConnexion(erreurAuth(e)); $('[name=mail]').value = d.mail; $('[name=mdp]').focus(); }
  },
  async operation(d) {
    const t = edite, [cat, item] = d.cat.split('|'); let date = t?.date, amount = t?.amount;
    if (t?.source !== 'releve') { const m = C.lireMontant(d.montant); if (!m) return erreur('Montant illisible. Exemple : 45,90'); amount = Math.abs(m) * +d.sens; date = d.date; }
    const data = { date, amount, label: d.label.trim(), cat, item, note: d.note.trim(), source: t?.source || 'manuel', link: d.delier ? '' : t?.link || '', compte: d.compte || (t ? C.cptDe(t) : S.cpt || C.PRINCIPAL) };
    if (await sauver([{ col: 'transactions', id: t?.id || B.nouvelId(), data }], t ? 'Opération enregistrée.' : 'Opération ajoutée.')) dlg.close();
  },
  async echeance(d) {
    const e = edite, m = Math.abs(C.lireMontant(d.montant) || 0), compte = d.compte || (e.id ? C.cptDe(e) : S.cpt || C.PRINCIPAL), vers = d.vers || '', [cat, item] = vers ? [C.INTERNE, ''] : d.cat.split('|');
    if (vers === compte) return erreur('Choisissez deux comptes différents pour un virement.');
    if (vers && +d.sens > 0) return erreur('Pour un virement, choisissez « Dépense » et le compte de départ.');
    if (!m) return erreur('Montant illisible. Exemple : 45,90'); if (!cat) return erreur('Choisissez une famille.');
    if (d.end && d.end < d.start) return erreur('La dernière échéance précède la première.');
    let amount = m, changes = [];
    if (e.id && +d.every && d.portee === 'date') {
      const tri = [...e.changes].sort((a, b) => a.from < b.from ? -1 : 1), der = tri.length ? tri[tri.length - 1].amount : e.amount;
      amount = e.amount; changes = tri;
      if (m !== der) { if (!d.des) return erreur('Indiquez la date du nouveau montant.'); changes = [...tri.filter(c => c.from < d.des), { from: d.des, amount: m }]; }
    }
    const data = { type: e.type, name: d.name.trim(), amount, sens: +d.sens, cat, item, every: +d.every, start: d.start, end: d.end, motcle: d.motcle.trim(), changes, skips: e.skips || [], compte, vers };
    if (await sauver([{ col: 'echeances', id: e.id || B.nouvelId(), data }], `« ${data.name} » enregistré.`)) dlg.close();
  },
  async famille(d) {
    const f = edite, b = d.budget ? C.lireMontant(d.budget) : 0; if (b === null || b < 0) return erreur('Budget illisible. Exemple : 400');
    const pris = new Set(S.fam.map(x => x.slot)), slot = f ? f.slot : [1, 2, 3, 4, 5, 6, 7, 8].find(s => !pris.has(s)) || 0;
    const postes = [...new Set(d.postes.split('\n').map(p => p.replace(/\|/g, ' ').trim().slice(0, 60)).filter(Boolean))].slice(0, 60);
    if (await sauver([{ col: 'familles', id: f?.id || B.nouvelId(), data: { name: d.name.trim(), slot, ordre: f?.ordre ?? S.fam.reduce((a, x) => Math.max(a, x.ordre + 1), 0), postes, budget: b } }], 'Famille enregistrée.')) dlg.close();
  },
  async compte(d) {
    const c = edite, s = C.lireMontant(d.solde); if (s === null) return erreur('Solde illisible. Exemple : 1 234,56');
    const data = { name: d.name.trim(), type: d.type, solde: s, date: d.date, ordre: c?.ordre ?? S.cpts.reduce((a, x) => Math.max(a, x.ordre + 1), 0), ref: d.oublier ? '' : c?.ref || '' };
    // Compte joint : les entrées déjà classées en revenus deviennent des virements internes si l'utilisateur le veut
    const rev = c && d.type === 'joint' ? [['transactions', S.tx], ['echeances', S.ech]].flatMap(([col, l]) => l.filter(x => C.cptDe(x) === c.id && x.cat === C.REVENU).map(x => ({ col, id: x.id, data: { ...x, cat: C.INTERNE, item: '' } }))) : [];
    if (await sauver([{ col: 'comptes', id: c?.id || B.nouvelId(), data }], `« ${data.name} » enregistré.${rev.length ? ` ${rev.length} entrée${rev.length > 1 ? 's' : ''} classée${rev.length > 1 ? 's' : ''} en revenus.` : ''}`, rev.length ? 'Passer en virements' : '', () => sauver(rev, 'Entrées classées en virements internes.'))) dlg.close();
  },
  alertes(d) {
    const seuil = C.lireMontant(d.seuil), plancher = C.lireMontant(d.plancher); if (seuil === null || plancher === null) return dire('Montant illisible. Exemple : 100');
    return sauver([{ col: 'reglages', id: 'alertes', data: { actif: !!d.actif, jours: +d.jours, seuil: Math.abs(seuil), plancher } }], 'Alertes enregistrées.');
  },
  document: d => enregistrerDocument(d),
  export: d => exporter(d),
  tri(d, f) { for (const x of f.querySelectorAll('[data-c=tri]')) { const o = S.importe.ops.find(y => y.id === x.name); o.choix = x.checked ? 'garde' : 'retire'; o.garder = x.checked; } dlg.close(); dessiner(); },
  async doublons(d) {
    const l = paires.filter((_, i) => d[`d${i}`]); if (!l.length) return erreur('Cochez au moins une ligne.');
    const ops = [], avant = [];
    for (const { garde, suppr } of l) {
      const maj = { ...garde, link: garde.link || (C.cptDe(garde) === C.cptDe(suppr) ? suppr.link : ''), note: garde.note || suppr.note, ...(garde.cat ? {} : { cat: suppr.cat, item: suppr.item }) };
      ops.push({ col: 'transactions', id: suppr.id, data: null }, { col: 'transactions', id: garde.id, data: maj }, ...docsDe(suppr.id).map(x => ({ col: 'documents', id: x.id, data: { ...x, op: garde.id } })));
      avant.push({ col: 'transactions', id: suppr.id, data: suppr }, { col: 'transactions', id: garde.id, data: garde }, ...docsDe(suppr.id).map(x => ({ col: 'documents', id: x.id, data: x })));
    }
    if (await sauver(ops, `${l.length} doublon${l.length > 1 ? 's' : ''} supprimé${l.length > 1 ? 's' : ''}.`, 'Annuler', () => sauver(avant, 'Lignes rétablies.'))) dlg.close();
  },
  controle(d) { const s = C.lireMontant(d.solde); if (s === null) return dire('Solde illisible. Exemple : 1 234,56'); controler(s, d.date); },
};

// ---- Actions ----
const telecharger = (nom, contenu, type) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([contenu], { type })); a.download = nom; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
const actions = {
  vue: d => { S.vue = d.v; dessiner(); scrollTo(0, 0); },
  fermer: () => dlg.close(),
  sortir: () => B.deconnecter(),
  async oubli() { const m = $('[name=mail]').value.trim(); if (!m) return ecranConnexion('Saisissez d\'abord votre adresse mail.'); try { await B.motDePasseOublie(m); ecranConnexion('Si un compte existe à cette adresse, un mail vient de partir.', false); } catch (e) { ecranConnexion(erreurAuth(e)); } },
  async 'oublier-config'() { try { await B.deconnecter(); } finally { B.oublierConfig(); location.reload(); } },
  async 'envoyer-verif'() { try { await B.envoyerVerification(); dire('Mail envoyé. Pensez à regarder les indésirables.'); } catch (e) { dire(erreurAuth(e)); } },
  async verifier() { try { const u = await B.actualiserUtilisateur(); u.emailVerified ? surUtilisateur(u) : dire('Adresse pas encore confirmée. Cliquez sur le lien du mail, puis réessayez.'); } catch (e) { dire(erreurAuth(e)); } },
  doublons: () => fenetreDoublons(),
  'trier-col': d => {
    const t = S.tri[d.l]; S.tri[d.l] = t.k === d.k ? { k: d.k, s: -t.s } : { k: d.k, s: d.k === 'date' ? -1 : 1 };
    if (d.l === 'ops') $('#liste').innerHTML = listeOperations(); else dessiner();
    $(`[data-a=trier-col][data-l=${d.l}][data-k=${d.k}]`)?.focus();
  },
  'trier-dom': (d, b) => {
    const s = b.dataset.s === '1' ? -1 : 1, tb = $('tbody', b.closest('table')), v = r => d.k === 'amount' ? +r.dataset.amount : r.dataset[d.k];
    b.closest('tr').querySelectorAll('.th').forEach(x => { delete x.dataset.s; }); b.dataset.s = s;
    b.closest('tr').querySelectorAll('th[aria-sort]').forEach(x => x.setAttribute('aria-sort', 'none')); b.closest('th').setAttribute('aria-sort', s > 0 ? 'ascending' : 'descending');
    tb.append(...[...tb.rows].sort((x, y) => s * comparer(v(x), v(y))));
  },
  'nouvelle-op': () => formOperation(null),
  'editer-op': d => formOperation(S.tx.find(t => t.id === d.id)),
  'suppr-op': async () => { const t = edite; dlg.close(); await sauver([{ col: 'transactions', id: t.id, data: null }], 'Opération supprimée.', 'Annuler', () => sauver([{ col: 'transactions', id: t.id, data: t }], 'Opération rétablie.')); },
  'nouvelle-ech': d => formEcheance(null, d.t),
  'editer-ech': d => formEcheance(S.ech.find(e => e.id === d.id)),
  'suppr-ech': async () => { const e = edite; dlg.close(); await sauver([{ col: 'echeances', id: e.id, data: null }], `« ${e.name} » supprimé.`, 'Annuler', () => sauver([{ col: 'echeances', id: e.id, data: e }], 'Rétabli.')); },
  'editer-fam': d => formFamille(S.fam.find(f => f.id === d.id)),
  'suppr-fam': async () => {
    const f = edite, n = S.tx.filter(t => t.cat === f.id).length + S.ech.filter(e => e.cat === f.id).length;
    if (n) return erreur(`${n} opérations ou échéances utilisent cette famille. Reclassez-les d'abord.`);
    dlg.close(); await sauver([{ col: 'familles', id: f.id, data: null }], 'Famille supprimée.', 'Annuler', () => sauver([{ col: 'familles', id: f.id, data: f }]));
  },
  solde: () => formCompte(cptId(S.vue === 'releves' ? S.cptImp : S.cpt) || S.cpts[0]),
  'editer-cpt': d => formCompte(cptId(d.id)),
  'choisir-cpt': d => { S.cpt = d.id; dessiner(); },
  'suppr-cpt': async () => {
    const c = edite, n = [...S.tx, ...S.ech].filter(x => C.cptDe(x) === c.id || x.vers === c.id).length;
    if (S.cpts.length < 2) return erreur('Gardez au moins un compte.'); if (n) return erreur(`${n} opérations ou échéances utilisent ce compte. Supprimez-les ou déplacez-les d'abord.`);
    dlg.close(); if (S.cpt === c.id) S.cpt = ''; if (S.cptImp === c.id) S.cptImp = S.cpts.find(x => x.id !== c.id).id; await sauver([{ col: 'comptes', id: c.id, data: null }], 'Compte supprimé.');
  },
  'voir-doc': d => voirDocument(d.id),
  'editer-doc': d => { const x = S.docs.find(y => y.id === d.id); brouillon = { ...x, neuves: [] }; formDocument(); },
  'filtre-tag': d => { S.fdoc.tag = S.fdoc.tag === d.t ? '' : d.t; $('#biblio').innerHTML = listeDocuments(); },
  'chercher-tag': d => { dlg.close(); S.fdoc = { q: '', cat: '', tag: d.t }; S.vue = 'documents'; dessiner(); scrollTo(0, 0); },
  'ajouter-tag': d => { const i = $('[name=tags]', dlg); i.value = lireTags(`${i.value}, ${d.t}`).join(', '); },
  'suppr-doc': d => confirmerSuppressionDoc(d.id),
  'suppr-doc-oui': async d => { const x = S.docs.find(y => y.id === d.id); dlg.close(); await sauver([{ col: 'documents', id: x.id, data: null }, ...B.morceaux(x)], 'Document supprimé.'); },
  'telecharger-doc': d => { const p = pagesVues[+d.n]; D.telechargerOctets(p.octets, p.mime, p.nom); },
  'retirer-page': d => { brouillon.neuves.splice(+d.n, 1); garderSaisie(); formDocument(); },
  recaler: d => sauver([{ col: 'comptes', id: S.cptImp, data: { ...cptId(S.cptImp), solde: +d.m, date: d.d } }], 'Solde recalé sur celui de la banque.'),
  mois: d => { let m = S.mois + +d.d; if (m < 0) { m = 11; S.annee--; } if (m > 11) { m = 0; S.annee++; } S.mois = m; dessiner(); },
  deplier: d => { S.ouvertes.has(d.id) ? S.ouvertes.delete(d.id) : S.ouvertes.add(d.id); $('#detail').innerHTML = tableMois(); },
  'mois-par-mois': () => { S.moisParMois = !S.moisParMois; dessiner(); },
  classer: () => { S.filtre = { q: '', cat: '', mois: '' }; S.vue = 'operations'; dessiner(); scrollTo(0, 0); },
  'annuler-import': () => { S.importe = null; if (dlg.open) dlg.close(); dessiner(); },
  trier: () => demanderTri(!aTrier().length),
  'tri-tout': d => { dlg.querySelectorAll('[data-c=tri]').forEach(x => { x.checked = !!d.v; }); changements.tri(); },
  inverser: d => { const r = S.importe, n = +d.n; const o = r.ops[n]; preparer({ ...r, ops: r.ops.map((x, i) => ({ date: x.date, label: x.label, choix: i === n ? undefined : x.choix, amount: i === n ? -o.amount : x.amount })) }, r.nom); dessiner(); demanderTri(); },
  importer: (d, b) => { b.disabled = true; b.textContent = 'Import en cours…'; importer().finally(() => { if (S.importe) dessiner(); }); },
  lier: d => { const p = S.prop[+d.n]; return sauver([lierOp(p.t, p.o)], 'Rapprochement confirmé.'); },
  'tout-lier': () => sauver(S.prop.map(p => lierOp(p.t, p.o)), `${S.prop.length} rapprochements confirmés.`),
  associer: d => formAssocier(d.cle, d.date),
  'lier-a': async d => { const t = S.tx.find(x => x.id === d.id), e = S.ech.find(x => x.id === d.cle.split('|')[0]); if (await sauver([lierOp(t, { cle: d.cle, e })], 'Rapprochement confirmé.')) dlg.close(); },
  ecarter: d => { const [id, m] = d.cle.split('|'), e = S.ech.find(x => x.id === id); return sauver([{ col: 'echeances', id, data: { ...e, skips: [...(e.skips || []), m] } }], `« ${e.name} » écarté pour ce mois.`, 'Annuler', () => sauver([{ col: 'echeances', id, data: e }])); },
  async 'copier-lien'() { try { await navigator.clipboard.writeText(B.lienConfig()); dire('Lien copié. Ouvrez-le sur l\'autre appareil.'); } catch { dire('Copie refusée par le navigateur.'); } },
  'export-json': () => telecharger(`budget-sauvegarde-${J}.json`, JSON.stringify({ version: 1, transactions: S.tx, echeances: S.ech, familles: S.fam, reglages: Object.values(S.reg), comptes: S.cpts }), 'application/json'),
  'export-csv': () => formExport(),
};
document.addEventListener('click', e => {
  const m = e.target.closest('.col[data-m]'); if (m) { S.mois = +m.dataset.m; return dessiner(); }
  const b = e.target.closest('[data-a]'); if (b) actions[b.dataset.a]?.(b.dataset, b);
});
document.addEventListener('keydown', e => { const m = e.target.closest?.('.col[data-m]'); if (m && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); S.mois = +m.dataset.m; dessiner(); $(`.col[data-m="${S.mois}"]`).focus(); } });
document.addEventListener('submit', e => { const f = e.target.closest('[data-form]'); if (f) { e.preventDefault(); formulaires[f.dataset.form](Object.fromEntries(new FormData(f)), f); } });
document.addEventListener('input', e => { if (e.target.dataset.i === 'qdoc') { S.fdoc.q = e.target.value; $('#biblio').innerHTML = listeDocuments(); }
  if (e.target.dataset.i === 'q') { S.filtre.q = e.target.value; $('#liste').innerHTML = listeOperations(); } });

async function ouvrirFichier(file) {
  if (!file) return;
  $('#toast').classList.remove('vu');
  try { const r = await I.lireFichier(file), c = r.acct && S.cpts.find(x => x.ref === r.acct); if (c) S.cptImp = c.id; preparer(r, file.name); } catch (e) { console.error(e); return dire(e.message?.startsWith('Ce fichier') ? e.message : e.name === 'PasswordException' ? 'Ce PDF est protégé par un mot de passe.' : 'Fichier illisible. Essayez un autre format proposé par votre banque.'); }
  dessiner(); demanderTri();
}
const changements = {
  prevu: el => { S.avecPrevu = el.checked; dessiner(); },
  annee: el => { S.annee = +el.value; dessiner(); },
  fmois: el => { S.filtre.mois = el.value; $('#liste').innerHTML = listeOperations(); },
  'tout-doublons': el => dlg.querySelectorAll('input[name^=d]').forEach(x => { x.checked = el.checked; }),
  fcat: el => { S.filtre.cat = el.value; $('#liste').innerHTML = listeOperations(); },
  async classer(el) {
    const t = S.tx.find(x => x.id === el.dataset.id), [cat, item] = el.value.split('|'), cle = C.cleLibelle(t.label);
    const pareil = cat && cle ? S.tx.filter(x => x.id !== t.id && !x.cat && Math.sign(x.amount) === Math.sign(t.amount) && C.cleLibelle(x.label) === cle) : [];
    await sauver([txMaj(t, { cat, item })], pareil.length ? `Classé. ${pareil.length} autre${pareil.length > 1 ? 's' : ''} « ${cle} » à classer.` : 'Classé.', pareil.length ? 'Classer pareil' : '', () => sauver(pareil.map(x => txMaj(x, { cat, item })), 'Opérations classées.'));
  },
  cpt: el => { S.cpt = el.value; dessiner(); },
  fcpt: el => { S.cpt = el.value; $('#liste').innerHTML = listeOperations(); },
  'cpt-imp': el => { S.cptImp = el.value; if (S.importe) preparer({ ...S.importe, ops: S.importe.ops.map(({ date, label, amount, fit }) => ({ date, label, amount, fit })) }, S.importe.nom); dessiner(); demanderTri(); },
  fdoc: el => { S.fdoc.cat = el.value; $('#biblio').innerHTML = listeDocuments(); },
  'ajout-doc': el => ajouterFichiers([...el.files], el.dataset.op || ''),
  'ajout-page': el => { garderSaisie(); return ajouterFichiers([...el.files]); },
  tri: () => { const l = [...dlg.querySelectorAll('[data-c=tri]')]; $('#ok-tri', dlg).textContent = libTri(l.length, l.filter(x => x.checked).length); },
  fichier: el => ouvrirFichier(el.files[0]),
  colonne: el => {
    const r = S.importe, k = el.dataset.k, v = +el.value, c = { ...r.colonnes, [k]: v };
    if (v >= 0 && k === 'montant') c.debit = c.credit = -1; if (v >= 0 && (k === 'debit' || k === 'credit')) c.montant = -1;
    preparer({ ...r, colonnes: c, ...I.appliquerColonnes(r.lignes, c) }, r.nom); dessiner(); demanderTri();
  },
  garder: el => { S.importe.ops[+el.dataset.n].garder = el.checked; dessiner(); },
  'cat-import': el => {
    const o = S.importe.ops[+el.dataset.n], [cat, item] = el.value.split('|'), cle = C.cleLibelle(o.label); Object.assign(o, { cat, item });
    if (cle) S.importe.ops.forEach(x => { if (!x.cat && x.etat === 'neuf' && Math.sign(x.amount) === Math.sign(o.amount) && C.cleLibelle(x.label) === cle) Object.assign(x, { cat, item }); });
    dessiner();
  },
  async restaurer(el) {
    let d; try { d = JSON.parse(await el.files[0].text()); if (d.version !== 1 || !['transactions', 'echeances', 'familles', 'reglages'].every(c => Array.isArray(d[c]))) throw 0; } catch { return dire('Ce fichier n\'est pas une sauvegarde de l\'application.'); }
    const ops = ['transactions', 'echeances', 'familles', 'reglages', 'comptes'].flatMap(col => (d[col] || []).map(x => ({ col, id: x.id, data: x })));
    ouvrir(h`<div style="display:grid;gap:1rem"><h2>Restaurer cette sauvegarde ?</h2><p>${d.transactions.length} opérations et ${d.echeances.length} échéances seront ajoutées. Celles qui existent déjà reprendront leur version sauvegardée ; rien ne sera supprimé.</p><div class="pied"><button data-a="fermer">Annuler</button><button class="fort" id="go">Restaurer</button></div></div>`);
    $('#go').onclick = async () => { dlg.close(); await sauver(ops, 'Sauvegarde restaurée.'); };
  },
};
document.addEventListener('change', e => { const c = e.target.dataset?.c; if (c) changements[c]?.(e.target); });
document.addEventListener('dragover', e => { e.preventDefault(); $('#depot')?.classList.toggle('dessus', !!e.target.closest?.('#depot')); });
document.addEventListener('drop', e => { e.preventDefault(); if (e.target.closest?.('#depot')) ouvrirFichier(e.dataTransfer.files[0]); });
let largeur = innerWidth; addEventListener('resize', () => { if (innerWidth !== largeur) { const bascule = (innerWidth <= 800) !== (largeur <= 800); largeur = innerWidth; if (bascule && $('nav')) dessiner(); else if (S.vue === 'tableau' && $('#g-dep')) graphiques(); } });

// ---- Démarrage ----
const lien = B.configDuLien(), locale = B.configLocale();
if (lien && !locale) B.enregistrerConfig(lien);
if (B.configLocale()) { ecranConnexion(); racine.innerHTML = '<p class="attente">Chargement…</p>'; B.demarrer(B.configLocale(), surUtilisateur); }
else ecranConfig();
