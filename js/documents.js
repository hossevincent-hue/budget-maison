// Photos et PDF : réduction avant envoi, vignettes, affichage.
import { chargerPdf } from './import.js';

const MAX_PDF = 8e6;
const lisible = m => Object.assign(new Error(m), { lisible: m });
const versBlob = (cv, q) => new Promise((ok, ko) => cv.toBlob(b => b ? ok(b) : ko(new Error('image')), 'image/jpeg', q));

function reduire(src, w, h, cote) {
  const k = Math.min(1, cote / Math.max(w, h)), cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
  const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height); x.drawImage(src, 0, 0, cv.width, cv.height);
  return cv;
}
async function dessinerPdf(page, largeur) {
  const v = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: largeur / v.width }), cv = document.createElement('canvas');
  cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
  await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
  return cv;
}

export async function preparerPage(file) {
  const debut = new TextDecoder('latin1').decode(await file.slice(0, 5).arrayBuffer());
  if (debut === '%PDF-') {
    if (file.size > MAX_PDF) throw lisible('Ce PDF dépasse 8 Mo. Réduisez-le ou photographiez les pages utiles.');
    const octets = new Uint8Array(await file.arrayBuffer());
    let vignette = '';
    try { const cv = await dessinerPdf(await (await chargerPdf(octets.slice())).getPage(1), 400); vignette = reduire(cv, cv.width, cv.height, 260).toDataURL('image/jpeg', 0.6); } catch (e) { console.warn(e); }
    return { mime: 'application/pdf', octets, vignette };
  }
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const cv = reduire(img, img.width, img.height, 2200); // redessiner retire aussi la position GPS de la photo
  let b = await versBlob(cv, 0.82); if (b.size > 1.7e6) b = await versBlob(cv, 0.6);
  const vignette = reduire(img, img.width, img.height, 260).toDataURL('image/jpeg', 0.6); img.close();
  return { mime: 'image/jpeg', octets: new Uint8Array(await b.arrayBuffer()), vignette };
}

export async function afficher(p, zone) {
  if (p.mime !== 'application/pdf') {
    const im = new Image(), u = URL.createObjectURL(new Blob([p.octets], { type: p.mime })); im.alt = p.nom; im.src = u;
    zone.append(im); await im.decode().catch(() => {}); URL.revokeObjectURL(u); return;
  }
  const d = await chargerPdf(p.octets.slice());
  for (let i = 1; i <= Math.min(d.numPages, 30); i++) zone.append(await dessinerPdf(await d.getPage(i), 1100));
}

export function telechargerOctets(octets, mime, nom) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([octets], { type: mime }));
  a.download = `${nom.replace(/[^\p{L}\d ._-]/gu, ' ').trim() || 'document'}.${mime === 'application/pdf' ? 'pdf' : 'jpg'}`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
