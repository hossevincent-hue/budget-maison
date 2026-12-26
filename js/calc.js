// Calculs purs : dates, montants (en centimes), échéances, cumuls, rapprochement.

export const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const MOIS_COURT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
export const REVENU = '_revenu';
export const INTERNE = '_interne';
export const PRINCIPAL = 'principal';
export const cptDe = x => x.compte || PRINCIPAL;
const memeCpt = (x, compte) => cptDe(x) === (compte?.id || PRINCIPAL);

const p2 = n => String(n).padStart(2, '0');
export const iso = (y, m, d) => `${y}-${p2(m + 1)}-${p2(d)}`; // m : 0 à 11
export const moisDe = (y, m) => `${y}-${p2(m + 1)}`;
export const finMois = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
export const aujourdhui = () => { const d = new Date(); return iso(d.getFullYear(), d.getMonth(), d.getDate()); };
export const ecartJours = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);

const fmt2 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const fmt0 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
export const euros = c => fmt2.format((c || 0) / 100);
export const eurosRond = c => fmt0.format(Math.round((c || 0) / 100) || 0);
export const dateFr = (s, annee = true) => { const [y, m, d] = s.split('-'); return annee ? `${d}/${m}/${y}` : `${d}/${m}`; };
export const dateLongue = s => { const [y, m, d] = s.split('-').map(Number); return `${d === 1 ? '1er' : d} ${MOIS[m - 1]} ${y}`; };

// « 1 234,56 », « 1.234,56 », « 1,234.56 », « -12.5 », « 12,00 € » → centimes ; null si illisible
export function lireMontant(txt) {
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

export function lireDate(txt) {
  const s = String(txt ?? '').trim();
  let y, m, d, r;
  if ((r = s.match(/^(\d{4})[-/.]?(\d{2})[-/.]?(\d{2})/))) [, y, m, d] = r.map(Number);
  else if ((r = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})\b/))) { [, d, m, y] = r.map(Number); if (y < 100) y += 2000; }
  else return null;
  return m >= 1 && m <= 12 && d >= 1 && d <= finMois(y, m - 1) && y > 1990 && y < 2100 ? iso(y, m - 1, d) : null;
}

const VIDES = new Set('CARTE CB PAIEMENT PRLV PRELEVEMENT SEPA VIR VIREMENT ACHAT FACTURE FACT DU DE LA LE PAR INST RECU EUR WEB EN FAVEUR EMIS PSC RECURRENT EUROPEEN'.split(' '));
export const sansAccent = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
export function cleLibelle(label) {
  const mots = sansAccent(label).split(/[^A-Z0-9]+/).filter(w => w.length > 1 && !/\d/.test(w) && !VIDES.has(w));
  return mots.slice(0, 2).join(' ');
}

// Deux libellés désignent-ils la même opération ? Un mot significatif en commun suffit.
const motsDe = s => new Set(sansAccent(s).split(/[^A-Z0-9]+/).filter(w => w.length > 2 && !/\d/.test(w) && !VIDES.has(w)));
export function semblables(a, b) {
  const A = motsDe(a), B = motsDe(b); if (!A.size || !B.size) return true;
  for (const w of A) if (B.has(w)) return true;
  return false;
}
// Repère, parmi des opérations à importer (avec id), celles qui sont sans doute déjà enregistrées
// sous une autre date (date d'opération ou de valeur, autre format de fichier). Renvoie Map(id importé → existante).
export function dejaPresentes(ops, existantes) {
  const ids = new Set(ops.map(o => o.id)), connus = new Set(existantes.map(t => t.id)), jours = ops.map(o => o.date).sort();
  const min = jours[0], max = jours[jours.length - 1], paires = [], out = new Map(), pris = new Set();
  // Une opération enregistrée, dans la période du fichier mais absente du fichier : c'est la même, datée autrement.
  const orphelines = existantes.filter(t => t.source === 'releve' && !ids.has(t.id));
  for (const o of ops) if (!connus.has(o.id)) for (const t of orphelines) {
    const j = Math.abs(ecartJours(o.date, t.date)); if (t.amount !== o.amount || j > 5) continue;
    const meme = semblables(o.label, t.label), dedans = t.date >= min && t.date <= max;
    if (meme || (dedans && j <= 3)) paires.push({ o, t, n: j + (meme ? 0 : 10), sur: dedans });
  }
  paires.sort((a, b) => a.n - b.n);
  for (const { o, t, sur } of paires) if (!out.has(o.id) && !pris.has(t.id)) { out.set(o.id, { t, sur }); pris.add(t.id); }
  return out;
}
// Lignes répétées dans le fichier lui-même. Renvoie Map(id → { ref, retirer }) ; retirer = proposition par défaut.
export function repeteesDansFichier(ops) {
  const out = new Map(), bases = new Map();
  for (const o of [...ops].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0)) {
    const l = bases.get(o.amount) || []; bases.set(o.amount, l);
    const ref = l.find(b => ecartJours(o.date, b.date) <= 3 && semblables(o.label, b.label));
    if (!ref) { l.push(o); continue; }
    // Des identifiants bancaires différents signalent deux vraies opérations
    out.set(o.id, { ref, retirer: o.fit && ref.fit ? o.fit === ref.fit : o.date === ref.date });
  }
  return out;
}
// Doublons déjà enregistrés : même montant, dates proches, libellés semblables.
export function chercherDoublons(transactions) {
  const l = [...transactions].sort((a, b) => a.amount - b.amount || (a.date < b.date ? -1 : 1)), pris = new Set(), out = [];
  for (let i = 0; i < l.length; i++) for (let k = i + 1; k < l.length && l[k].amount === l[i].amount && ecartJours(l[k].date, l[i].date) <= 5; k++) {
    const a = l[i], b = l[k], memeCompte = cptDe(a) === cptDe(b); if (pris.has(a.id) || pris.has(b.id)) continue;
    if (!memeCompte && a.date !== b.date) continue;
    if (!semblables(a.label, b.label)) continue;
    pris.add(a.id); pris.add(b.id); out.push([a, b]);
  }
  return out.sort((x, y) => x[0].date < y[0].date ? 1 : -1);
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
export function devinerClassement(label, montant, transactions, familles, typeCompte = 'courant') {
  const cle = cleLibelle(label);
  if (cle) {
    let best = null;
    for (const t of transactions) if (t.cat && Math.sign(t.amount) === Math.sign(montant) && (!best || t.date > best.date) && cleLibelle(t.label) === cle) best = t;
    if (best) return { cat: best.cat, item: best.item || '' };
  }
  const l = sansAccent(label);
  // Compte joint : les entrées sont des versements des titulaires, pas des revenus
  if (montant > 0) return { cat: typeCompte === 'joint' || (typeCompte === 'epargne' && !/INTERET/.test(l)) ? INTERNE : REVENU, item: '' };
  for (const [cat, item, re] of INDICES) {
    const f = familles.find(f => f.id === cat);
    if (f && re.test(l)) return { cat, item: f.postes.includes(item) ? item : '' };
  }
  return { cat: '', item: '' };
}

// ---- Échéances (abonnements et prévisions) ----
export function montantEcheance(e, date) {
  let a = e.amount;
  for (const c of [...(e.changes || [])].sort((x, y) => x.from < y.from ? -1 : 1)) if (c.from <= date) a = c.amount;
  return a * e.sens;
}

// Toutes les occurrences entre deux dates incluses. cle = « id|AAAA-MM »
export function occurrences(e, de, a) {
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

export function occurrencesLibres(echeances, transactions, de, a) {
  const pris = new Set(transactions.map(t => t.link).filter(Boolean));
  return echeances.flatMap(e => occurrences(e, de, a)).filter(o => !pris.has(o.cle)).sort((x, y) => x.date < y.date ? -1 : 1);
}

// ---- Trésorerie ----
export function dateConnue(compte, transactions, jour = aujourdhui()) {
  let d = compte?.date || '';
  for (const t of transactions) if (t.source === 'releve' && t.date > d && memeCpt(t, compte)) d = t.date;
  return d > jour ? jour : d;
}
export function soldeAu(compte, transactions, date) {
  let s = compte.solde;
  for (const t of transactions) {
    if (!memeCpt(t, compte)) continue;
    if (t.date > compte.date && t.date <= date) s += t.amount;
    else if (t.date <= compte.date && t.date > date) s -= t.amount;
  }
  return s;
}
export function soldePrevu(compte, transactions, echeances, date) {
  const ref = dateConnue(compte, transactions);
  let s = soldeAu(compte, transactions, date);
  if (date > ref) for (const o of occurrencesLibres(echeances, transactions, ref, date)) if (o.date > ref) {
    if (memeCpt(o.e, compte)) s += o.amount;
    if (o.e.vers && o.e.vers === (compte.id || PRINCIPAL)) s -= o.amount; // virement reçu d'un autre compte
  }
  return s;
}
// Moyenne mensuelle des dépenses sans échéance (courses, essence...) sur les 3 derniers mois complets
export function courantes(transactions, suivies = new Set(), jour = aujourdhui()) {
  const prem = transactions.reduce((m, t) => t.source === 'releve' && t.date < m ? t.date : m, '9999').slice(0, 7);
  let total = 0, n = 0;
  for (let k = 1; k <= 3; k++) {
    const d = new Date(Date.UTC(+jour.slice(0, 4), +jour.slice(5, 7) - 1 - k, 1)).toISOString().slice(0, 7); if (d < prem) break; n++;
    for (const t of transactions) if (t.date.startsWith(d) && t.amount < 0 && !t.link && t.cat !== INTERNE && !suivies.has(t.id)) total -= t.amount;
  }
  return n ? Math.round(total / n) : 0;
}
// Premier jour où le compte passerait sous le plancher, dépenses courantes comprises ; null sinon
export function passageSous(compte, transactions, echeances, plancher, jours, parMois, jour = aujourdhui()) {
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
// recu / emis : virements internes, comptés à part des dépenses et des revenus. compte vide = tous.
export function cumuls(annee, transactions, echeances, compte = '') {
  const vu = id => !compte || id === compte;
  const mois = Array.from({ length: 12 }, () => ({ reel: {}, prevu: {}, revReel: 0, revPrevu: 0, recuReel: 0, recuPrevu: 0, emisReel: 0, emisPrevu: 0 }));
  const poser = (o, cat, item, v) => { const f = o[cat || ''] || (o[cat || ''] = {}); f[item || ''] = (f[item || ''] || 0) + v; };
  const pre = `${annee}-`;
  for (const t of transactions) {
    if (!t.date.startsWith(pre) || !vu(cptDe(t))) continue;
    const m = mois[+t.date.slice(5, 7) - 1];
    if (t.cat === INTERNE) { if (t.amount > 0) m.recuReel += t.amount; else m.emisReel -= t.amount; } else if (t.cat === REVENU || (!t.cat && t.amount > 0)) m.revReel += t.amount; else poser(m.reel, t.cat, t.item, -t.amount);
  }
  for (const o of occurrencesLibres(echeances, transactions, `${pre}01-01`, `${pre}12-31`)) {
    const m = mois[+o.date.slice(5, 7) - 1];
    if (o.e.cat === INTERNE) {
      if (vu(cptDe(o.e))) { if (o.amount > 0) m.recuPrevu += o.amount; else m.emisPrevu -= o.amount; }
      if (o.e.vers && vu(o.e.vers)) m.recuPrevu -= o.amount;
      continue;
    }
    if (!vu(cptDe(o.e))) continue;
    if (o.amount > 0) m.revPrevu += o.amount; else poser(m.prevu, o.e.cat, o.e.item, -o.amount);
  }
  return mois;
}
export const somme = o => Object.values(o || {}).reduce((a, b) => a + b, 0);

// ---- Rapprochement ----
export function noter(t, o) {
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
export function rapprocher(transactions, libres) {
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
export function provision(libres, jour = aujourdhui()) {
  let total = 0, parMois = 0;
  for (const o of libres) {
    if (o.e.every === 1 || o.amount >= 0 || o.date < jour) continue;
    const m = Math.max(1, (+o.date.slice(0, 4) - +jour.slice(0, 4)) * 12 + +o.date.slice(5, 7) - +jour.slice(5, 7));
    total -= o.amount; parMois -= o.amount / m;
  }
  return { total, parMois: Math.round(parMois) };
}
