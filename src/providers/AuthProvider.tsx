"use client";

import { createContext, useContext, useEffect, useMemo, useState, ReactNode } from "react";
import { User, onAuthStateChanged } from "firebase/auth";
import { auth, db } from "@/lib/firebase/config";
import { doc, setDoc, onSnapshot } from "firebase/firestore";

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

    // If Firebase is not configured, skip auth subscription
    if (!auth) {
      setLoading(false);
      return;
    }

    let unsubscribeProfile: (() => void) | null = null;

    const unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      
      // Clean up previous profile listener if any
      if (unsubscribeProfile) {
        unsubscribeProfile();
        unsubscribeProfile = null;
      }

      if (firebaseUser && db) {
        const userRef = doc(db, "users", firebaseUser.uid);
        
        // Real-time listener for user profile so balance and lockedBalance update immediately
        unsubscribeProfile = onSnapshot(userRef, async (userSnap) => {
          if (userSnap.exists()) {
            setProfile({ ...userSnap.data(), uid: firebaseUser.uid } as UserProfile);
            setLoading(false);
          } else {
            // User does not exist or was deleted from database: sign out and DO NOT recreate
            setProfile(null);
            setLoading(false);
            try {
              await auth.signOut();
            } catch (err) {
              console.error("Sign out error for deleted user:", err);
            }
          }
        }, (error) => {
          console.error("Error listening to user profile:", error);
          setLoading(false);
        });
      } else {
        setProfile(null);
        setLoading(false);
      }
    });

    return () => {
      unsubscribeAuth();
      if (unsubscribeProfile) {
        unsubscribeProfile();
      }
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
