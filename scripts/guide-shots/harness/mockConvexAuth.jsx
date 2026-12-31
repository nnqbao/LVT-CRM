// Stand-in for `@convex-dev/auth/react` inside the guide harness only.
import React from 'react';

const guide = () => window.__GUIDE__ || {};

export function ConvexAuthProvider({ children }) {
  return <>{children}</>;
}

export function useAuthActions() {
  return {
    signIn: async () => ({ signingIn: false }),
    signOut: async () => {},
  };
}

export function useConvexAuth() {
  return {
    isLoading: false,
    isAuthenticated: !guide().signedOut,
    // A placeholder bearer so gateway calls reach the guide's fetch stubs (never a real token).
    fetchAccessToken: async () => (guide().signedOut ? null : 'guide-demo-token'),
  };
}

export function useAuthToken() {
  return null;
}
