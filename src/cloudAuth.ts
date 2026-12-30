import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
const env = import.meta.env;
const allowedAdminUids = String(env.VITE_ADMIN_UIDS ?? '')
  .split(',')
  .map((uid) => uid.trim())
  .filter(Boolean);
export const authorizedUser = (uid: string) =>
  uid === env.VITE_OWNER_UID || allowedAdminUids.includes(uid);
export const firebaseConfigured = Boolean(
  env.VITE_FIREBASE_API_KEY &&
  env.VITE_FIREBASE_PROJECT_ID &&
  env.VITE_FIREBASE_AUTH_DOMAIN &&
  env.VITE_FIREBASE_APP_ID,
);
export const configured = firebaseConfigured && Boolean(env.VITE_OWNER_UID);
export const app = firebaseConfigured
  ? initializeApp({
      apiKey: env.VITE_FIREBASE_API_KEY,
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      appId: env.VITE_FIREBASE_APP_ID,
    })
  : null;
export const auth = app ? getAuth(app) : null;
