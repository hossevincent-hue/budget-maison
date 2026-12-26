// Lecture des relevés dans le navigateur : rien n'est envoyé à un service tiers.
import { lireMontant, lireDate, sansAccent, iso } from './calc.js';

export function decoder(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); }
}

// ---- CSV ----
export function lireCsv(texte) {
  texte = texte.replace(/^\ufeff/, '');
  const debut = texte.split(/\r?\n/).slice(0, 30).join('\n');
  const sep = [';', '\t', ',', '|'].map(s => [s, debut.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const lignes = []; let l = [], c = '', q = false;
  for (let i = 0; i < texte.length; i++) {
    const x = texte[i];
    if (q) { if (x === '"') { if (texte[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += x; }
    else if (x === '"' && !c.trim()) { q = true; c = ''; }
    else if (x === sep) { l.push(c.trim()); c = ''; }
    else if (x === '\n' || x === '\r') { if (x === '\r' && texte[i + 1] === '\n') i++; l.push(c.trim()); if (l.some(Boolean)) lignes.push(l); l = []; c = ''; }
    else c += x;
  }
  l.push(c.trim()); if (l.some(Boolean)) lignes.push(l);
  return lignes;
}

// Repère la ligne de titres et propose une correspondance des colonnes (-1 = absente).
export function devinerColonnes(lignes) {
  for (let i = 0; i < Math.min(lignes.length, 30); i++) {
    const t = lignes[i].map(sansAccent);
    const ch = (...res) => { for (const re of res) { const k = t.findIndex(x => x.length < 45 && re.test(x)); if (k >= 0) return k; } return -1; };
    const date = ch(/^DATE.*(OPERATION|COMPTA)/, /^DATE(?!.*VALEUR)/, /DATE/);
    const debit = ch(/^(MONTANT )?DEBIT/), credit = ch(/^(MONTANT )?CREDIT/);
    const montant = debit >= 0 && credit >= 0 ? -1 : ch(/^MONTANT/, /^AMOUNT|^VALEUR EN/);
    const libelle = ch(/^LIBELLE.*(OPERATION|SIMPLIFIE)/, /^LIBELLE|^LABEL/, /^(NATURE|DESCRIPTION|OPERATION|INTITULE|TIERS|DETAIL)/);
    if (date >= 0 && (montant >= 0 || debit >= 0 || credit >= 0)) return { titre: i, date, libelle, montant, debit: montant >= 0 ? -1 : debit, credit: montant >= 0 ? -1 : credit };
  }
  // Pas de titres : on regarde le contenu.
  const ref = lignes.find(l => l.some(c => lireDate(c))) || [];
  const date = ref.findIndex(c => lireDate(c));
  const nums = ref.map((c, i) => i !== date && !lireDate(c) && /[,.]\d{1,2}\s*€?$/.test(c) && lireMontant(c) !== null ? i : -1).filter(i => i >= 0);
  let libelle = -1; ref.forEach((c, i) => { if (i !== date && !nums.includes(i) && /[a-z]/i.test(c) && (libelle < 0 || c.length > ref[libelle].length)) libelle = i; });
  return { titre: -1, date, libelle, montant: nums[0] ?? -1, debit: -1, credit: -1 };
}

export function appliquerColonnes(lignes, col) {
  const ops = []; let rejets = 0;
  for (const l of lignes.slice(col.titre + 1)) {
    const date = lireDate(l[col.date]);
    let amount = null;
    if (col.montant >= 0) amount = lireMontant(l[col.montant]);
    else {
      const d = lireMontant(l[col.debit]), c = lireMontant(l[col.credit]);
      if (d) amount = -Math.abs(d); else if (c) amount = Math.abs(c);
    }
    if (!date || !amount) { rejets++; continue; }
    ops.push({ date, amount, label: nettoyer(l[col.libelle]) });
  }
  return { ops, rejets };
}
const nettoyer = s => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) || 'Sans libellé';

// ---- OFX / QFX ----
export function lireOfx(texte) {
  const ent = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const champ = (b, n) => { const r = b.match(new RegExp(`<${n}>([^<\\r\\n]*)`, 'i')); return r ? ent(r[1].trim()) : ''; };
  const ops = [], vus = new Set();
  for (const b of texte.split(/<STMTTRN>/i).slice(1)) {
    const bloc = b.split(/<\/STMTTRN>|<\/BANKTRANLIST>/i)[0];
    const date = lireDate(champ(bloc, 'DTPOSTED')), amount = lireMontant(champ(bloc, 'TRNAMT'));
    const nom = champ(bloc, 'NAME'), memo = champ(bloc, 'MEMO');
    // Même identifiant bancaire, même jour, même montant : la banque a répété la ligne
    const fit = champ(bloc, 'FITID'), cle = `${fit}|${date}|${amount}|${nom}|${memo}`; if (fit && vus.has(cle)) continue; vus.add(cle);
    if (date && amount) ops.push({ date, amount, label: nettoyer(memo && !memo.includes(nom) ? `${nom} ${memo}` : memo || nom) });
  }
  const lb = texte.split(/<LEDGERBAL>/i)[1];
  const solde = lb ? { montant: lireMontant(champ(lb, 'BALAMT')), date: lireDate(champ(lb, 'DTASOF')) } : null;
  const comptes = new Set([...texte.matchAll(/<ACCTID>([^<\r\n]*)/gi)].map(r => r[1].trim())).size;
  const acct = comptes === 1 ? champ(texte, 'ACCTID').replace(/\s/g, '').slice(-4) : '';
  return { ops, acct, solde: solde && solde.date && solde.montant !== null && comptes <= 1 ? solde : null, comptes };
}

// ---- QIF ----
export function lireQif(texte) {
  const ops = []; let o = {};
  for (const l of texte.split(/\r?\n/)) {
    const v = l.slice(1).trim();
    if (l[0] === 'D') o.date = lireDate(v.replace("'", '/').replace(/\s/g, ''));
    else if (l[0] === 'T') o.amount = lireMontant(v);
    else if (l[0] === 'P') o.label = v;
    else if (l[0] === 'M' && !o.label) o.label = v;
    else if (l[0] === '^') { if (o.date && o.amount) ops.push({ ...o, label: nettoyer(o.label) }); o = {}; }
  }
  return { ops };
}

// ---- PDF ----
export async function chargerPdf(data) {
  const pdf = await import('../vendor/pdf.js');
  pdf.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.js', import.meta.url).href;
  return pdf.getDocument({ data, isEvalSupported: false }).promise;
}
export async function lirePdf(buf) {
  const docu = await chargerPdf(buf);
  const pages = [];
  for (let i = 1; i <= docu.numPages; i++) {
    const tc = await (await docu.getPage(i)).getTextContent();
    pages.push(tc.items.filter(t => t.str.trim()).map(t => ({ s: t.str, x: t.transform[4], y: t.transform[5], w: t.width })));
  }
  return analyserPdf(pages);
}

export function analyserPdf(pages) {
  // Reconstitue les lignes, en gardant la position horizontale de chaque caractère.
  const lignes = [];
  for (const items of pages) {
    const tri = [...items].sort((a, b) => b.y - a.y || a.x - b.x), ls = [];
    for (const t of tri) { const l = ls[ls.length - 1]; if (l && Math.abs(l.y - t.y) < 3) l.it.push(t); else ls.push({ y: t.y, it: [t] }); }
    ls.forEach((l, k) => {
      let txt = '', xs = [], fin = null;
      for (const t of l.it.sort((a, b) => a.x - b.x)) {
        const cw = t.w / t.s.length;
        if (fin !== null) { const e = t.x - fin; const sp = e > Math.max(8, cw * 1.8) ? '   ' : e > 0.8 ? ' ' : ''; for (const c of sp) { txt += c; xs.push(fin); } }
        [...t.s].forEach((c, i) => { txt += c; xs.push(t.x + cw * (i + 1)); });
        fin = t.x + t.w;
      }
      lignes.push({ txt, xs, debutPage: k === 0, y: l.y });
    });
  }
  const tout = lignes.map(l => l.txt).join('\n');
  if (tout.replace(/\s/g, '').length < 40) return { ops: [], scan: true };
  const datees = [...tout.matchAll(/\b(\d{2})[/.](\d{2})[/.](20\d{2})\b/g)].map(r => lireDate(`${r[1]}/${r[2]}/${r[3]}`)).filter(Boolean).sort();
  // La date la plus fréquente en fin de période sert à donner une année aux dates « jj/mm ».
  const refD = datees[datees.length - 1] || iso(new Date().getFullYear(), new Date().getMonth(), 28);
  const re = /(?<![\d,./])([+-]? ?\d{1,3}(?:[ .\u00a0\u202f]\d{3})+,\d{2}|[+-]? ?\d+,\d{2})(?![\d%])/g;
  let colD = null, colC = null, cour = null, suite = 0; const ops = [];
  for (const l of lignes) {
    const s = sansAccent(l.txt);
    if (l.debutPage) cour = null;
    const iD = s.search(/\bDEBITS?\b/), iC = s.search(/\bCREDITS?\b/);
    if (iD >= 0 && iC >= 0 && !/\d,\d{2}/.test(s)) { colD = l.xs[Math.min(iD + 4, l.xs.length - 1)]; colC = l.xs[Math.min(iC + 5, l.xs.length - 1)]; cour = null; continue; }
    const r = l.txt.match(/^\s*(\d{2})[/. ](\d{2})(?:[/. ](\d{4}|\d{2}))?(?=\s)/);
    const ms = [...l.txt.matchAll(re)];
    if (r && ms.length && !/\b(SOLDE|TOTAL|TOTAUX)\b/.test(s)) {
      let date;
      if (r[3]) date = lireDate(`${r[1]}/${r[2]}/${r[3]}`);
      else { const y = +refD.slice(0, 4); date = lireDate(`${r[1]}/${r[2]}/${y}`); if (date && date > refD) date = lireDate(`${r[1]}/${r[2]}/${y - 1}`); }
      // Avec une colonne « solde » à droite, on garde le montant le plus proche de débit ou crédit.
      let m = ms[ms.length - 1], sens = 0;
      if (colD !== null) {
        const pos = q => l.xs[Math.min(q.index + q[0].length - 1, l.xs.length - 1)];
        const d = q => Math.min(Math.abs(pos(q) - colD), Math.abs(pos(q) - colC));
        m = ms.reduce((a, b) => d(b) < d(a) ? b : a);
        sens = Math.abs(pos(m) - colD) <= Math.abs(pos(m) - colC) ? -1 : 1;
      }
      let a = lireMontant(m[1]);
      if (!date || !a) { cour = null; continue; }
      a = sens ? sens * Math.abs(a) : /^[+]/.test(m[1]) ? a : a < 0 ? a : -a;
      const label = l.txt.slice(r[0].length, m.index).replace(/(^|\s)\d{2}[/.]\d{2}([/.]\d{2,4})?(?=\s|$)/g, ' ');
      cour = { date, amount: a, label: nettoyer(label), y: l.y }; suite = 0; ops.push(cour);
    } else if (cour && !ms.length && !r && suite < 2 && cour.y - l.y < 30 && l.txt.trim().length > 2 && !/\b(SOLDE|TOTAL|TOTAUX|PAGE)\b/.test(s)) {
      cour.label = nettoyer(`${cour.label === 'Sans libellé' ? '' : cour.label} ${l.txt}`); cour.y = l.y; suite++;
    } else cour = null;
  }
  return { ops: ops.map(({ y, ...o }) => o) };
}

export async function lireFichier(file) {
  const buf = await file.arrayBuffer(), ext = file.name.split('.').pop().toLowerCase();
  const tete = new TextDecoder('latin1').decode(buf.slice(0, 2000));
  if (tete.startsWith('%PDF')) return { format: 'PDF', ...(await lirePdf(buf)) };
  const texte = decoder(buf);
  if (/<OFX>|OFXHEADER/i.test(tete) || ext === 'ofx' || ext === 'qfx') return { format: 'OFX', ...lireOfx(texte) };
  if (/^!Type:/im.test(tete) || ext === 'qif') return { format: 'QIF', ...lireQif(texte) };
  if (tete.startsWith('PK')) throw new Error('Ce fichier est un classeur Excel. Enregistrez-le au format CSV, puis réessayez.');
  const lignes = lireCsv(texte), colonnes = devinerColonnes(lignes);
  return { format: 'CSV', lignes, colonnes, ...appliquerColonnes(lignes, colonnes) };
}

// Identifiant stable : la même opération, réimportée, retombe sur le même document.
export function identifier(ops, compte = 'principal') {
  const n = {}, pre = compte === 'principal' ? 'r' : `r_${compte}`;
  return ops.map(o => { const k = `${o.date}_${o.amount}`; n[k] = (n[k] ?? -1) + 1; return { ...o, id: `${pre}_${k}_${n[k]}` }; });
}
