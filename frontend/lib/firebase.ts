import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type Auth,
} from "firebase/auth";
import type { FirebaseWebConfig } from "./types";

function getEnvFirebaseConfig(): FirebaseWebConfig | null {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim();
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim();
  const appId = process.env.NEXT_PUBLIC_FIREBASE_APP_ID?.trim();
  if (!apiKey || !projectId || !appId) return null;
  return {
    apiKey,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim() || `${projectId}.firebaseapp.com`,
    projectId,
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim() || `${projectId}.firebasestorage.app`,
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID?.trim() || "",
    appId,
    measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID?.trim() || "",
  };
}

let cachedConfig: FirebaseWebConfig | null = null;

export function setRuntimeFirebaseConfig(config?: FirebaseWebConfig | null) {
  if (config && config.apiKey && config.projectId) {
    cachedConfig = config;
  }
}

export function isFirebaseConfigured(runtimeConfig?: FirebaseWebConfig | null): boolean {
  return Boolean(runtimeConfig?.apiKey || cachedConfig?.apiKey || getEnvFirebaseConfig());
}

function resolveFirebaseApp(runtimeConfig?: FirebaseWebConfig | null): FirebaseApp {
  if (getApps().length > 0) {
    return getApp();
  }
  const cfg = runtimeConfig?.apiKey ? runtimeConfig : cachedConfig || getEnvFirebaseConfig();
  if (!cfg || !cfg.apiKey || !cfg.projectId) {
    throw new Error("Firebase Web configuration is missing. Add NEXT_PUBLIC_FIREBASE_* environment variables.");
  }
  cachedConfig = cfg;
  return initializeApp(cfg);
}

export function getFirebaseAuth(runtimeConfig?: FirebaseWebConfig | null): Auth {
  return getAuth(resolveFirebaseApp(runtimeConfig));
}

export function formatFirebaseAuthError(error: unknown): string {
  const err = error as { code?: string; message?: string };
  const code = err?.code || "";
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Invalid email or password.";
    case "auth/email-already-in-use":
      return "An account with this email already exists. Try signing in instead.";
    case "auth/weak-password":
      return "Password is too weak. Use at least 8 characters with letters and numbers.";
    case "auth/invalid-email":
      return "Please enter a valid email address.";
    case "auth/too-many-requests":
      return "Too many attempts. Please wait a moment and try again.";
    case "auth/popup-closed-by-user":
      return "Google sign-in popup was closed before finishing.";
    case "auth/popup-blocked":
      return "Browser blocked the Google sign-in popup. Allow popups for this site and try again.";
    case "auth/unauthorized-domain":
      return "This domain is not yet in Firebase Authorized Domains. Add it in Firebase Console → Authentication → Settings → Authorized domains.";
    case "auth/operation-not-allowed":
      return "This sign-in provider is not enabled yet in Firebase Authentication.";
    default:
      return err?.message || "Firebase authentication failed.";
  }
}

export async function signInWithFirebaseGoogle(runtimeConfig?: FirebaseWebConfig | null) {
  const auth = getFirebaseAuth(runtimeConfig);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  const cred = await signInWithPopup(auth, provider);
  const idToken = await cred.user.getIdToken();
  return {
    idToken,
    user: cred.user,
  };
}

export async function signInWithFirebaseEmail(
  email: string,
  password: string,
  runtimeConfig?: FirebaseWebConfig | null
) {
  const auth = getFirebaseAuth(runtimeConfig);
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  const idToken = await cred.user.getIdToken();
  return {
    idToken,
    user: cred.user,
  };
}

export async function registerWithFirebaseEmail(
  name: string,
  email: string,
  password: string,
  runtimeConfig?: FirebaseWebConfig | null
) {
  const auth = getFirebaseAuth(runtimeConfig);
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (name.trim()) {
    await updateProfile(cred.user, { displayName: name.trim() });
  }
  const idToken = await cred.user.getIdToken(true);
  return {
    idToken,
    user: cred.user,
  };
}

export async function sendFirebasePasswordReset(
  email: string,
  runtimeConfig?: FirebaseWebConfig | null
) {
  const auth = getFirebaseAuth(runtimeConfig);
  await sendPasswordResetEmail(auth, email.trim());
}

export async function signOutFirebase() {
  if (getApps().length === 0) return;
  try {
    await signOut(getAuth(getApp()));
  } catch {
    // ignore signout errors if uninitialized
  }
}

export async function getCurrentFirebaseIdToken(
  runtimeConfig?: FirebaseWebConfig | null
): Promise<{ idToken: string; displayName?: string } | null> {
  try {
    const cfg = runtimeConfig?.apiKey ? runtimeConfig : cachedConfig || getEnvFirebaseConfig();
    if (!cfg?.apiKey || !cfg?.projectId) return null;
    const auth = getFirebaseAuth(cfg);
    if (typeof auth.authStateReady === "function") {
      await auth.authStateReady();
    }
    if (!auth.currentUser) return null;
    const idToken = await auth.currentUser.getIdToken(true);
    return {
      idToken,
      displayName: auth.currentUser.displayName || undefined,
    };
  } catch {
    return null;
  }
}
