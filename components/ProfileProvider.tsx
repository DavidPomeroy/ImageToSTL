"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  DEFAULT_PROFILE,
  loadProfile,
  saveProfile,
  type PrintProfile,
} from "@/lib/printProfile";

interface ProfileContextValue {
  profile: PrintProfile;
  setProfile: (profile: PrintProfile) => void;
  resetProfile: () => void;
}

const ProfileContext = createContext<ProfileContextValue | null>(null);

/**
 * Holds the active printer/material profile for every tool. The default is
 * rendered on the server; the stored profile is loaded after hydration so the
 * static export and the client markup stay identical.
 */
export function PrintProfileProvider({ children }: { children: ReactNode }) {
  const [profile, setProfileState] = useState<PrintProfile>(DEFAULT_PROFILE);

  useEffect(() => {
    setProfileState(loadProfile());
  }, []);

  const setProfile = useCallback((next: PrintProfile) => {
    setProfileState(saveProfile(next));
  }, []);

  const resetProfile = useCallback(() => {
    setProfileState(saveProfile(DEFAULT_PROFILE));
  }, []);

  return (
    <ProfileContext.Provider value={{ profile, setProfile, resetProfile }}>
      {children}
    </ProfileContext.Provider>
  );
}

export function usePrintProfile(): ProfileContextValue {
  const ctx = useContext(ProfileContext);
  if (!ctx) {
    throw new Error("usePrintProfile must be used inside <PrintProfileProvider>");
  }
  return ctx;
}
