// Configuration, connexion et lecture/écriture Firestore.
import * as F from '../vendor/firebase.js';

const CLE = 'budget.config';
const CHAMPS = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'];

// Accepte le bloc « firebaseConfig » tel que Firebase l'affiche.
export function lireConfig(txt) {
  const c = {};
  for (const k of CHAMPS) { const r = String(txt).match(new RegExp(`["']?${k}["']?\\s*:\\s*["']([^"']+)["']`)); if (r) c[k] = r[1]; }
  return c.apiKey && c.projectId && c.appId && c.authDomain ? c : null;
}
export function configLocale() { try { return lireConfig(localStorage.getItem(CLE) || ''); } catch { return null; } }
export function enregistrerConfig(c) { localStorage.setItem(CLE, JSON.stringify(c)); }
export function oublierConfig() { localStorage.removeItem(CLE); }
export const lienConfig = () => `${location.origin}${location.pathname}#c=${btoa(JSON.stringify(configLocale()))}`;
export function configDuLien() {
  const r = location.hash.match(/^#c=(.+)$/); if (!r) return null;
  history.replaceState(null, '', location.pathname);
  try { return lireConfig(atob(decodeURIComponent(r[1]))); } catch { return null; }
}

let auth, db;
export function demarrer(config, surUtilisateur) {
  const app = F.initializeApp(config);
  auth = F.getAuth(app); auth.languageCode = 'fr';
  // Cache en mémoire seulement : aucune donnée bancaire n'est écrite sur le disque de l'appareil.
  db = F.initializeFirestore(app, { localCache: F.memoryLocalCache() });
  F.onAuthStateChanged(auth, surUtilisateur);
}
export async function connecter(mail, mdp, rester) {
  await F.setPersistence(auth, rester ? F.browserLocalPersistence : F.browserSessionPersistence);
  await F.signInWithEmailAndPassword(auth, mail, mdp);
}
export const deconnecter = () => F.signOut(auth);
export const motDePasseOublie = mail => F.sendPasswordResetEmail(auth, mail);
export const envoyerVerification = () => F.sendEmailVerification(auth.currentUser);
export async function actualiserUtilisateur() { await auth.currentUser.reload(); await auth.currentUser.getIdToken(true); return auth.currentUser; }

export const COLLECTIONS = ['transactions', 'echeances', 'familles', 'reglages'];
export function ecouter(surDonnees, surErreur) {
  const stops = COLLECTIONS.map(n => F.onSnapshot(F.collection(db, n), s => surDonnees(n, s.docs.map(d => ({ ...d.data(), id: d.id })), s.metadata.fromCache), surErreur));
  return () => stops.forEach(f => f());
}
// ops : [{ col, id, data }] ; data null = suppression
export async function ecrire(ops) {
  for (let i = 0; i < ops.length; i += 400) {
    const b = F.writeBatch(db);
    for (const o of ops.slice(i, i + 400)) {
      const r = F.doc(db, o.col, o.id);
      if (o.data === null) b.delete(r); else { const { id, ...d } = o.data; b.set(r, d); }
    }
    await b.commit();
  }
}
export const nouvelId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), b => b.toString(36).padStart(2, '0')).join('');
