"use client";

import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { User, onAuthStateChanged } from "firebase/auth";
import { auth, db } from "@/lib/firebase/config";
import { doc, setDoc, onSnapshot } from "firebase/firestore";

interface UserProfile {
  uid: string;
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
            // Create basic profile on first login
            const newProfile: UserProfile = {
              uid: firebaseUser.uid,
              phoneNumber: firebaseUser.phoneNumber,
              displayName: "Player " + Math.floor(1000 + Math.random() * 9000),
              balance: 0,
              lockedBalance: 0,
              role: 'USER',
              createdAt: Date.now(),
            };
            try {
              await setDoc(userRef, newProfile);
              setProfile(newProfile);
            } catch (err) {
              console.error("Failed to initialize user profile document:", err);
            } finally {
              setLoading(false);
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

  return (
    <AuthContext.Provider value={{ user, profile, loading }}>
      {children}
    </AuthContext.Provider>
  );
};
