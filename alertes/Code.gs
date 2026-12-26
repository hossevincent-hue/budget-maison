// Alertes par mail de Budget maison. Script Google (script.google.com), exécuté chaque matin avec votre compte Google.
// Il lit Firestore avec vos droits de propriétaire du projet : aucune clé ni mot de passe ici.
// Première partie : alertes. Seconde partie : copie de js/calc.js, pour calculer comme l'application.
const PROJET = 'PROJET_FIREBASE'; // à remplacer dans le script Google, pas dans le dépôt public

function installer() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('verifier').timeBased().everyDays(1).atHour(7).create();
  const d = lireTout();
  MailApp.sendEmail({ to: Session.getEffectiveUser().getEmail(), subject: 'Budget maison : alertes activées', name: 'Budget maison',
    body: `Les alertes sont en place, avec une vérification chaque matin vers 7 h.\n\nLecture réussie : ${d.comptes.length} compte(s), ${d.echeances.length} échéance(s), ${d.documents.length} document(s).` });
}

function verifier() {
  const d = lireTout(), reg = d.reglages.find(r => r.id === 'alertes') || { actif: true, jours: 7, seuil: 10000, plancher: 0 };
  if (!reg.actif) return;
  const props = PropertiesService.getScriptProperties(), deja = JSON.parse(props.getProperty('envoyes') || '[]');
  const neuves = preparerAlertes(d, reg, aujourdhui()).filter(a => !deja.includes(a.cle));
  if (!neuves.length) return;
  MailApp.sendEmail({ to: Session.getEffectiveUser().getEmail(), name: 'Budget maison', subject: neuves.length === 1 ? neuves[0].titre : `Budget maison : ${neuves.length} points à regarder`,
    body: neuves.map(a => `${a.titre}\n${a.texte}`).join('\n\n') });
  props.setProperty('envoyes', JSON.stringify(deja.concat(neuves.map(a => a.cle)).slice(-120)));
}

const eur = c => `${c < 0 ? '-' : ''}${String(Math.floor(Math.abs(c) / 100)).replace(/\B(?=(\d{3})+$)/g, ' ')},${String(Math.abs(c) % 100).padStart(2, '0')} €`;
const plus = (j, n) => new Date(Date.parse(j) + n * 864e5).toISOString().slice(0, 10);

function preparerAlertes(d, reg, jour) {
  const out = [], tx = d.transactions, nom = x => (d.comptes.find(c => c.id === cptDe(x)) || {}).name || '';
  for (const o of occurrencesLibres(d.echeances, tx, jour, plus(jour, reg.jours))) {
    if (o.amount < 0 && -o.amount >= reg.seuil && o.e.cat !== INTERNE) out.push({ cle: o.cle, titre: `${o.e.name} : ${eur(-o.amount)} le ${dateFr(o.date)}`, texte: `Échéance prévue sur ${nom(o.e)}.` });
  }
  const p = rapprocher(tx, occurrencesLibres(d.echeances, tx, plus(jour, -120), plus(jour, 31)));
  const suivies = new Set(p.surs.concat(p.proposes).map(x => x.t.id));
  for (const c of d.comptes) {
    if (!c.date || c.type === 'epargne') continue;
    const cour = courantes(tx.filter(t => cptDe(t) === c.id), suivies, jour), r = passageSous(c, tx, d.echeances, reg.plancher, 30, cour, jour);
    if (r) out.push({ cle: `solde|${c.id}|${r.date.slice(0, 7)}`, titre: `${c.name} : solde estimé à ${eur(r.solde)} le ${dateFr(r.date)}`, texte: `Il passerait sous votre minimum de ${eur(reg.plancher)}. Estimation avec vos échéances${cour ? ` et environ ${eur(cour)} de dépenses courantes par mois` : ''}, à partir du solde connu au ${dateFr(dateConnue(c, tx, jour))}.` });
  }
  for (const x of d.documents) if (x.garantie && x.garantie >= jour && x.garantie <= plus(jour, 30)) out.push({ cle: `garantie|${x.id}|${x.garantie}`, titre: `Garantie : ${x.name} se termine le ${dateFr(x.garantie)}`, texte: 'Signalez un éventuel défaut avant cette date.' });
  return out;
}

function lireTout() {
  const o = {};
  for (const [n, champs] of [['transactions'], ['echeances'], ['comptes'], ['reglages'], ['documents', ['name', 'garantie']]]) o[n] = lireCollection(n, champs);
  return o;
}
function lireCollection(nom, champs) {
  const out = []; let page = '';
  do {
    const u = `https://firestore.googleapis.com/v1/projects/${PROJET}/databases/(default)/documents/${nom}?pageSize=300${(champs || []).map(c => `&mask.fieldPaths=${c}`).join('')}${page && `&pageToken=${encodeURIComponent(page)}`}`;
    const r = UrlFetchApp.fetch(u, { headers: { Authorization: `Bearer ${ScriptApp.getOAuthToken()}`, 'x-goog-user-project': PROJET }, muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) throw new Error(`Lecture de ${nom} refusée (${r.getResponseCode()}) : ${r.getContentText().slice(0, 300)}`);
    const j = JSON.parse(r.getContentText());
    (j.documents || []).forEach(x => out.push({ ...objet(x.fields || {}), id: x.name.split('/').pop() }));
    page = j.nextPageToken || '';
  } while (page);
  return out;
}
const objet = f => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, valeurFs(v)]));
const valeurFs = v => 'integerValue' in v ? +v.integerValue : 'doubleValue' in v ? v.doubleValue : 'arrayValue' in v ? (v.arrayValue.values || []).map(valeurFs) : 'mapValue' in v ? objet(v.mapValue.fields || {}) : 'nullValue' in v ? null : Object.values(v)[0];

// ======== Copie de js/calc.js ========
// Calculs purs : dates, montants (en centimes), échéances, cumuls, rapprochement.

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MOIS_COURT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const REVENU = '_revenu';
const INTERNE = '_interne';
const PRINCIPAL = 'principal';
const cptDe = x => x.compte || PRINCIPAL;
const memeCpt = (x, compte) => cptDe(x) === (compte?.id || PRINCIPAL);

const p2 = n => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${p2(m + 1)}-${p2(d)}`; // m : 0 à 11
const moisDe = (y, m) => `${y}-${p2(m + 1)}`;
const finMois = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const aujourdhui = () => { const d = new Date(); return iso(d.getFullYear(), d.getMonth(), d.getDate()); };
const ecartJours = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);

const fmt2 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const fmt0 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const euros = c => fmt2.format((c || 0) / 100);
const eurosRond = c => fmt0.format(Math.round((c || 0) / 100) || 0);
const dateFr = (s, annee = true) => { const [y, m, d] = s.split('-'); return annee ? `${d}/${m}/${y}` : `${d}/${m}`; };
const dateLongue = s => { const [y, m, d] = s.split('-').map(Number); return `${d === 1 ? '1er' : d} ${MOIS[m - 1]} ${y}`; };

// « 1 234,56 », « 1.234,56 », « 1,234.56 », « -12.5 », « 12,00 € » → centimes ; null si illisible
function lireMontant(txt) {
  let s = String(txt ?? '').replace(/[\s\u00a0\u202f€]|EUR/gi, '').replace(/[−–]/g, '-');
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (/-$/.test(s)) { neg = true; s = s.slice(0, -1); }
  if (/^[+-]/.test(s)) { if (s[0] === '-') neg = !neg; s = s.slice(1); }
  const dec = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  if (dec >= 0) {
    const sep = s[dec], autre = sep === ',' ? '.' : ',';
    const plusieurs = s.split(sep).length > 2;
    const milliers = plusieurs || (s.length - dec - 1 === 3 && sep === '.' && !s.includes(autre) && dec > 0 && !/^0/.test(s));
    s = milliers ? s.split(sep).join('').replace(autre, '.') : s.split(autre).join('').replace(sep, '.');
  }
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(s)) return null;
  const c = Math.round(parseFloat(s) * 100);
  return neg ? -c : c;
}

function lireDate(txt) {
  const s = String(txt ?? '').trim();
  let y, m, d, r;
  if ((r = s.match(/^(\d{4})[-/.]?(\d{2})[-/.]?(\d{2})/))) [, y, m, d] = r.map(Number);
  else if ((r = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})\b/))) { [, d, m, y] = r.map(Number); if (y < 100) y += 2000; }
  else return null;
  return m >= 1 && m <= 12 && d >= 1 && d <= finMois(y, m - 1) && y > 1990 && y < 2100 ? iso(y, m - 1, d) : null;
}

const VIDES = new Set('CARTE CB PAIEMENT PRLV PRELEVEMENT SEPA VIR VIREMENT ACHAT FACTURE FACT DU DE LA LE PAR INST RECU EUR WEB EN FAVEUR EMIS PSC RECURRENT EUROPEEN'.split(' '));
const sansAccent = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
function cleLibelle(label) {
  const mots = sansAccent(label).split(/[^A-Z0-9]+/).filter(w => w.length > 1 && !/\d/.test(w) && !VIDES.has(w));
  return mots.slice(0, 2).join(' ');
}

const INDICES = [
  ['alimentation', 'Courses', /CARREFOUR|LECLERC|AUCHAN|INTERMARCHE|LIDL|ALDI|MONOPRIX|FRANPRIX|CASINO|PICARD|BIOCOOP|SUPER U|HYPER U|BOULANG|GRAND FRAIS/],
  ['transports', 'Carburant', /TOTALENERGIES|STATION|ESSO|SHELL|CARBURANT|AVIA\b/],
  ['transports', 'Trains et transports', /SNCF|RATP|NAVIGO|UBER(?! ?EATS)|BLABLACAR|TISSEO/],
  ['transports', 'Péages et parking', /PEAGE|VINCI AUTOROUTE|APRR|SANEF|ASF\b|PARKING|INDIGO|ULYS/],
  ['abonnements', 'Téléphone et internet', /ORANGE|\bSFR\b|BOUYGUES TEL|FREE MOBILE|FREE TELECOM|FREE HAUTDEBIT|SOSH/],
  ['abonnements', 'Vidéo et musique', /NETFLIX|SPOTIFY|DEEZER|DISNEY|CANAL|PRIME VIDEO|YOUTUBE/],
  ['logement', 'Énergie et eau', /\bEDF\b|ENGIE|VEOLIA|SUEZ|SAUR\b|EKWATEUR|OCTOPUS ENERGY/],
  ['logement', 'Loyer ou prêt', /LOYER|ECHEANCE PRET|PRET IMMO|FONCIA|NEXITY/],
  ['logement', 'Assurance', /MAIF|MACIF|MATMUT|GROUPAMA|\bAXA\b|\bGMF\b|MAAF|ALLIANZ/],
  ['sante', 'Pharmacie et soins', /PHARMACIE|DOCTEUR|\bDR\b|DENTISTE|LABORATOIRE|OPTIC|MUTUELLE/],
  ['impots', 'Impôts', /DGFIP|IMPOT|TRESOR PUBLIC|FINANCES PUBLIQUES/],
  ['loisirs', 'Restaurants', /RESTAURANT|MCDO|BURGER|UBER ?EATS|DELIVEROO|BRASSERIE|PIZZ/],
  ['achats', 'Achats', /AMAZON|FNAC|DARTY|DECATHLON|IKEA|ZALANDO|CDISCOUNT|LEROY MERLIN|CASTORAMA|ACTION\b/],
];

// Reprend le classement de la dernière opération semblable, sinon les enseignes connues.
function devinerClassement(label, montant, transactions, familles) {
  const cle = cleLibelle(label);
  if (cle) {
    let best = null;
    for (const t of transactions) if (t.cat && Math.sign(t.amount) === Math.sign(montant) && (!best || t.date > best.date) && cleLibelle(t.label) === cle) best = t;
    if (best) return { cat: best.cat, item: best.item || '' };
  }
  if (montant > 0) return { cat: REVENU, item: '' };
  const l = sansAccent(label);
  for (const [cat, item, re] of INDICES) {
    const f = familles.find(f => f.id === cat);
    if (f && re.test(l)) return { cat, item: f.postes.includes(item) ? item : '' };
  }
  return { cat: '', item: '' };
}

// ---- Échéances (abonnements et prévisions) ----
function montantEcheance(e, date) {
  let a = e.amount;
  for (const c of [...(e.changes || [])].sort((x, y) => x.from < y.from ? -1 : 1)) if (c.from <= date) a = c.amount;
  return a * e.sens;
}

// Toutes les occurrences entre deux dates incluses. cle = « id|AAAA-MM »
function occurrences(e, de, a) {
  const [y0, m0, d0] = e.start.split('-').map(Number);
  const out = [];
  for (let k = 0; k < 1200; k++) {
    const n = m0 - 1 + k * (e.every || 0), y = y0 + Math.floor(n / 12), m = n % 12;
    const date = iso(y, m, Math.min(d0, finMois(y, m)));
    if (date > a || (e.end && date > e.end)) break;
    if (date >= de && !(e.skips || []).includes(date.slice(0, 7))) out.push({ e, date, cle: `${e.id}|${date.slice(0, 7)}`, amount: montantEcheance(e, date) });
    if (!e.every) break;
  }
  return out;
}

function occurrencesLibres(echeances, transactions, de, a) {
  const pris = new Set(transactions.map(t => t.link).filter(Boolean));
  return echeances.flatMap(e => occurrences(e, de, a)).filter(o => !pris.has(o.cle)).sort((x, y) => x.date < y.date ? -1 : 1);
}

// ---- Trésorerie ----
function dateConnue(compte, transactions, jour = aujourdhui()) {
  let d = compte?.date || '';
  for (const t of transactions) if (t.source === 'releve' && t.date > d && memeCpt(t, compte)) d = t.date;
  return d > jour ? jour : d;
}
function soldeAu(compte, transactions, date) {
  let s = compte.solde;
  for (const t of transactions) {
    if (!memeCpt(t, compte)) continue;
    if (t.date > compte.date && t.date <= date) s += t.amount;
    else if (t.date <= compte.date && t.date > date) s -= t.amount;
  }
  return s;
}
function soldePrevu(compte, transactions, echeances, date) {
  const ref = dateConnue(compte, transactions);
  let s = soldeAu(compte, transactions, date);
  if (date > ref) for (const o of occurrencesLibres(echeances, transactions, ref, date)) if (o.date > ref) {
    if (memeCpt(o.e, compte)) s += o.amount;
    if (o.e.vers && o.e.vers === (compte.id || PRINCIPAL)) s -= o.amount; // virement reçu d'un autre compte
  }
  return s;
}
// Moyenne mensuelle des dépenses sans échéance (courses, essence...) sur les 3 derniers mois complets
function courantes(transactions, suivies = new Set(), jour = aujourdhui()) {
  const prem = transactions.reduce((m, t) => t.source === 'releve' && t.date < m ? t.date : m, '9999').slice(0, 7);
  let total = 0, n = 0;
  for (let k = 1; k <= 3; k++) {
    const d = new Date(Date.UTC(+jour.slice(0, 4), +jour.slice(5, 7) - 1 - k, 1)).toISOString().slice(0, 7); if (d < prem) break; n++;
    for (const t of transactions) if (t.date.startsWith(d) && t.amount < 0 && !t.link && t.cat !== INTERNE && !suivies.has(t.id)) total -= t.amount;
  }
  return n ? Math.round(total / n) : 0;
}
// Premier jour où le compte passerait sous le plancher, dépenses courantes comprises ; null sinon
function passageSous(compte, transactions, echeances, plancher, jours, parMois, jour = aujourdhui()) {
  const ref = dateConnue(compte, transactions);
  for (let k = 0; k <= jours; k++) {
    const d = new Date(Date.parse(jour) + k * 864e5).toISOString().slice(0, 10);
    const s = Math.round(soldePrevu(compte, transactions, echeances, d) - Math.max(0, ecartJours(d, ref)) * parMois / 30);
    if (s < plancher) return { date: d, solde: s };
  }
  return null;
}

// ---- Cumuls d'une année : [12] × { reel, prevu, revReel, revPrevu } ----
// reel[famille][poste] en centimes, dépense comptée positivement.
function cumuls(annee, transactions, echeances) {
  const mois = Array.from({ length: 12 }, () => ({ reel: {}, prevu: {}, revReel: 0, revPrevu: 0 }));
  const poser = (o, cat, item, v) => { const f = o[cat || ''] || (o[cat || ''] = {}); f[item || ''] = (f[item || ''] || 0) + v; };
  const pre = `${annee}-`;
  for (const t of transactions) {
    if (!t.date.startsWith(pre) || t.cat === INTERNE) continue;
    const m = mois[+t.date.slice(5, 7) - 1];
    if (t.cat === REVENU || (!t.cat && t.amount > 0)) m.revReel += t.amount; else poser(m.reel, t.cat, t.item, -t.amount);
  }
  for (const o of occurrencesLibres(echeances, transactions, `${pre}01-01`, `${pre}12-31`)) {
    if (o.e.cat === INTERNE) continue;
    const m = mois[+o.date.slice(5, 7) - 1];
    if (o.amount > 0) m.revPrevu += o.amount; else poser(m.prevu, o.e.cat, o.e.item, -o.amount);
  }
  return mois;
}
const somme = o => Object.values(o || {}).reduce((a, b) => a + b, 0);

// ---- Rapprochement ----
function noter(t, o) {
  if (Math.sign(t.amount) !== Math.sign(o.amount) || cptDe(t) !== cptDe(o.e)) return 0;
  const j = Math.abs(ecartJours(t.date, o.date));
  const ecart = Math.abs(t.amount - o.amount) / Math.max(1, Math.abs(o.amount));
  const l = sansAccent(t.label);
  const mot = sansAccent(o.e.motcle || '').trim();
  const nom = mot ? l.includes(mot) : sansAccent(o.e.name).split(/[^A-Z0-9]+/).some(w => w.length > 3 && l.includes(w));
  if (j > (o.e.every ? 10 : 31)) return 0;
  if (nom && ecart <= 0.02) return 100 - j;
  if (nom && ecart <= (mot ? 0.6 : 0.3)) return 60 - j;
  if (ecart === 0 && j <= 5) return 55 - j;
  return 0;
}
// Renvoie { surs:[{t,o}], proposes:[{t,o}] } : au plus une opération par échéance.
function rapprocher(transactions, libres) {
  const paires = [];
  for (const t of transactions) if (!t.link) for (const o of libres) { const n = noter(t, o); if (n) paires.push({ t, o, n }); }
  paires.sort((a, b) => b.n - a.n);
  const vusT = new Set(), vusO = new Set(), surs = [], proposes = [];
  for (const p of paires) {
    if (vusT.has(p.t.id) || vusO.has(p.o.cle)) continue;
    vusT.add(p.t.id); vusO.add(p.o.cle);
    (p.n > 60 ? surs : proposes).push(p);
  }
  return { surs, proposes };
}

// Somme à mettre de côté chaque mois pour les dépenses non mensuelles des 12 prochains mois.
function provision(libres, jour = aujourdhui()) {
  let total = 0, parMois = 0;
  for (const o of libres) {
    if (o.e.every === 1 || o.amount >= 0 || o.date < jour) continue;
    const m = Math.max(1, (+o.date.slice(0, 4) - +jour.slice(0, 4)) * 12 + +o.date.slice(5, 7) - +jour.slice(5, 7));
    total -= o.amount; parMois -= o.amount / m;
  }
  return { total, parMois: Math.round(parMois) };
}
