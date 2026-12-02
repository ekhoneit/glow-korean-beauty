// Glow Korean Beauty runs only against its real API. This file exists so the shared
// admin code (which also powers the SoftX demo) works unchanged; demo mode is always off.
export const isDemoMode = () => false;

export async function handleDemoApi() {
  throw new Error("Demo mode is not available on this store");
}

export function resetDemoDatabase() {}
