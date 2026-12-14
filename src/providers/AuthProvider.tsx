"use client";

import { createContext, useContext, useEffect, useMemo, useState, ReactNode } from "react";
import type { User } from "firebase/auth";

interface UserProfile {
  uid: string;
  email?: string | null;
  phoneNumber: string | null;
  displayName: string | null;
  photoURL?: string;
  balance: number;
  lockedBalance: number;
  role: 'USER' | 'ADMIN' | 'REVIEWER' | 'SUPER_ADMIN';
  createdAt: number;
}

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  profile: null,
  loading: true,
});

export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (process.env.NEXT_PUBLIC_DEV_MODE === 'true') {
      const mockAdmin = { 
        uid: "dev-admin-123", 
        phoneNumber: "+919999999999",
        getIdToken: async () => "mock-token" 
      } as unknown as User;
      setUser(mockAdmin);
      setProfile({
        uid: mockAdmin.uid,
        phoneNumber: mockAdmin.phoneNumber,
        displayName: "Admin (Dev)",
        balance: 99999,
        lockedBalance: 0,
        role: 'ADMIN',
        createdAt: Date.now(),
      });
      setLoading(false);
      return;
    }

    let cancelled = false;
    let unsubscribeAuth: (() => void) | null = null;
    let unsubscribeProfile: (() => void) | null = null;

    // Dynamically load Firebase SDK after initial render so unauthenticated pages
    // (like the homepage) paint and become interactive without parsing Firestore/Auth upfront.
    (async () => {
      try {
        const [{ auth, db }, { onAuthStateChanged }, firestoreMod] = await Promise.all([
          import("@/lib/firebase/config"),
          import("firebase/auth"),
          import("firebase/firestore"),
        ]);

        if (cancelled) return;

        if (!auth) {
          setLoading(false);
          return;
        }

        const { doc, onSnapshot } = firestoreMod;

        unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
          if (cancelled) return;
          setUser(firebaseUser);

          if (unsubscribeProfile) {
            unsubscribeProfile();
            unsubscribeProfile = null;
          }

          if (firebaseUser && db) {
            const userRef = doc(db, "users", firebaseUser.uid);

            // Real-time listener for user profile so balance and lockedBalance update immediately
            unsubscribeProfile = onSnapshot(
              userRef,
              async (userSnap) => {
                if (userSnap.exists()) {
                  setProfile({ ...userSnap.data(), uid: firebaseUser.uid } as UserProfile);
                  setLoading(false);
                } else {
                  setProfile(null);
                  setLoading(false);
                  try {
                    await auth.signOut();
                  } catch (err) {
                    console.error("Sign out error for deleted user:", err);
                  }
                }
              },
              (error) => {
                console.error("Error listening to user profile:", error);
                setLoading(false);
              }
            );
          } else {
            setProfile(null);
            setLoading(false);
          }
        });
      } catch (err) {
        console.error("Auth initialization error:", err);
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      if (unsubscribeAuth) unsubscribeAuth();
      if (unsubscribeProfile) unsubscribeProfile();
    };
  }, []);

  const contextValue = useMemo(
    () => ({ user, profile, loading }),
    [user, profile, loading]
  );

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
};
