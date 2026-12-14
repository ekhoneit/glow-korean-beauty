'use client';

import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
} from 'react';

import {
    getCurrentUser,
    refreshToken,
    clearSession,
    notifyAuthChange,
    isTokenExpired,
    isSessionIdleExpired,
    touchSession,
} from '@/lib/auth-helpers';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);

    const loadUser = useCallback(async () => {
        try {
            let currentUser = await getCurrentUser();

            if (!currentUser) {
                try {
                    await refreshToken();
                    currentUser = await getCurrentUser();
                } catch (error) {
                    console.error('Token refresh failed:', error);
                    clearSession();
                    currentUser = null;
                }
            }

            setUser(currentUser);

            return currentUser;
        } catch (error) {
            console.error('Failed to initialize authentication:', error);

            clearSession();
            setUser(null);

            return null;
        }
    }, []);

    const refreshUser = useCallback(async () => {
        return await loadUser();
    }, [loadUser]);

    const logout = useCallback(() => {
        clearSession();
        setUser(null);
        notifyAuthChange();
    }, []);

    useEffect(() => {
        let isMounted = true;

        const initialize = async () => {
            if (!isMounted) return;

            setLoading(true);

            await loadUser();

            if (isMounted) {
                setLoading(false);
            }
        };

        initialize();

        return () => {
            isMounted = false;
        };
    }, [loadUser]);

    useEffect(() => {
        if (typeof window === 'undefined') return;

        const handleAuthChange = () => {
            const token = localStorage.getItem('supabase_access_token');
            if (!token) {
                setUser(null);
            } else {
                loadUser();
            }
        };

        window.addEventListener('auth-change', handleAuthChange);
        return () => {
            window.removeEventListener('auth-change', handleAuthChange);
        };
    }, [loadUser]);

    useEffect(() => {
        if (typeof window === 'undefined') return;

        const checkTokenExpiry = async () => {
            const token = localStorage.getItem('supabase_access_token');
            const storedUser = localStorage.getItem('supabase_user');

            if (!token || !storedUser) {
                if (user !== null) {
                    logout();
                }
                return;
            }

            if (isTokenExpired(token)) {
                try {
                    await refreshToken();
                } catch (error) {
                    console.error('Auto-refresh token failed on check:', error);
                    logout();
                }
            }
        };

        // Run check initially
        checkTokenExpiry();

        // Run check every 2 seconds
        const interval = setInterval(checkTokenExpiry, 2000);

        return () => clearInterval(interval);
    }, [logout, user]);

    // Auto sign-out after 1 hour without any activity
    useEffect(() => {
        if (typeof window === 'undefined') return;

        let lastTouch = 0;
        const signOutIfIdle = () => {
            if (localStorage.getItem('supabase_access_token') && isSessionIdleExpired()) {
                logout();
                return true;
            }
            return false;
        };
        const onActivity = () => {
            const now = Date.now();
            if (now - lastTouch < 15000) return; // write at most every 15 s
            lastTouch = now;
            if (!signOutIfIdle()) touchSession();
        };
        const onVisible = () => {
            if (document.visibilityState === 'visible') {
                lastTouch = 0;
                onActivity();
            }
        };

        const events = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'wheel'];
        events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
        document.addEventListener('visibilitychange', onVisible);

        signOutIfIdle() || touchSession();
        const interval = setInterval(signOutIfIdle, 30000);

        return () => {
            events.forEach((e) => window.removeEventListener(e, onActivity));
            document.removeEventListener('visibilitychange', onVisible);
            clearInterval(interval);
        };
    }, [logout]);

    useEffect(() => {
        if (typeof window === 'undefined') return;

        const handleStorageChange = (e) => {
            if (e.key === 'supabase_access_token' || e.key === 'supabase_user') {
                if (!e.newValue) {
                    logout();
                }
            }
        };

        window.addEventListener('storage', handleStorageChange);
        return () => {
            window.removeEventListener('storage', handleStorageChange);
        };
    }, [logout]);

    const value = useMemo(
        () => ({
            user,
            setUser,
            loading,
            refreshUser,
            logout,
            isAuthenticated: !!user,
        }),
        [user, loading, refreshUser, logout]
    );

    return (
        <AuthContext.Provider value={value}>
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    const context = useContext(AuthContext);

    if (!context) {
        throw new Error('useAuth must be used inside AuthProvider');
    }

    return context;
}