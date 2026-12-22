import React, { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { setTracking } from '../lib/track';
import { MOCK_USERS, type UserPersona, type UserProfile } from '../lib/mockBackend';

// ---------------------------------------------------------------------------
// Which of the three products this device runs, remembered between launches.
// Still backed by mockBackend (real accounts: see ToDo-stack P2); the first name
// lives on the device only.
// ---------------------------------------------------------------------------

const PERSONA_KEY = 'sg.persona';
const NAME_KEY = 'sg.first-name';

interface AuthContextType {
  user: UserProfile | null;
  /** False until the remembered choice has been read; render nothing before that. */
  ready: boolean;
  login: (persona: UserPersona) => void;
  logout: () => void;
  setFirstName: (name: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const isPersona = (v: string | null): v is UserPersona => v !== null && v in MOCK_USERS;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [persona, setPersona] = useState<UserPersona | null>(null);
  const [firstName, setName] = useState('');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let live = true;
    Promise.all([AsyncStorage.getItem(PERSONA_KEY), AsyncStorage.getItem(NAME_KEY)])
      .then(([p, n]) => {
        if (!live) return;
        if (isPersona(p)) setPersona(p);
        if (n) setName(n);
      })
      .catch(() => {}) // storage unavailable: just ask again
      .finally(() => { if (live) setReady(true); });
    return () => { live = false; };
  }, []);

  const login = useCallback((p: UserPersona) => {
    setPersona(p);
    AsyncStorage.setItem(PERSONA_KEY, p).catch(() => {});
  }, []);

  const logout = useCallback(() => {
    setPersona(null);
    AsyncStorage.removeItem(PERSONA_KEY).catch(() => {});
  }, []);

  const setFirstName = useCallback(async (name: string) => {
    const n = name.trim().slice(0, 40);
    await AsyncStorage.setItem(NAME_KEY, n);
    setName(n);
  }, []);

  // Anonymous counts are for the consumer app only, never for children or schools.
  useEffect(() => { setTracking(persona === 'b2c_user'); }, [persona]);

  const user = useMemo<UserProfile | null>(() => {
    if (!persona) return null;
    const base = MOCK_USERS[persona];
    return persona === 'b2c_user' ? { ...base, name: firstName } : base;
  }, [persona, firstName]);

  const value = useMemo(
    () => ({ user, ready, login, logout, setFirstName }),
    [user, ready, login, logout, setFirstName],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
