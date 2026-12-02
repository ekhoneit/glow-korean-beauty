'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import {
    isAuthenticated,
    getCurrentUser,
    refreshToken,
    clearSession,
    notifyAuthChange,
} from '@/lib/auth-helpers';
import PageSkeleton from '@/components/shared/PageSkeleton';
import { usePermission } from '@/context/PermissionProvider';
import { ShieldAlert } from 'lucide-react';

const AUTH_STATUS = {
    LOADING: 'loading',
    AUTHENTICATED: 'authenticated',
    UNAUTHENTICATED: 'unauthenticated',
    UNAUTHORIZED: 'unauthorized',
};

export function useProtectedRoute(options = {}) {
    const {
        redirectTo = '/',
        checkRole = false,
        allowedRoles = [],
    } = options;

    const router = useRouter();
    const pathname = usePathname();

    const [status, setStatus] = useState(AUTH_STATUS.LOADING);
    const [user, setUser] = useState(null);

    const roles = useMemo(() => allowedRoles, [allowedRoles.join(',')]);

    useEffect(() => {
        let mounted = true;

        const redirect = (path) => {
            sessionStorage.setItem('redirectAfterLogin', pathname);
            if (typeof window !== 'undefined') {
                window.location.replace(path);
            } else {
                router.replace(path);
            }
        };

        const authenticate = async () => {
            try {
                if (!isAuthenticated()) {
                    if (mounted) setStatus(AUTH_STATUS.UNAUTHENTICATED);
                    redirect(redirectTo);
                    return;
                }

                // Render immediately for a returning admin; verification continues below
                try {
                    const stored = localStorage.getItem('supabase_user');
                    if (stored && mounted) {
                        setUser((u) => u || JSON.parse(stored));
                        setStatus(AUTH_STATUS.AUTHENTICATED);
                    }
                } catch {}

                let currentUser = await getCurrentUser();

                if (!currentUser) {
                    try {
                        await refreshToken();
                        currentUser = await getCurrentUser();
                    } catch {
                        clearSession();
                        notifyAuthChange();

                        if (mounted) {
                            setStatus(AUTH_STATUS.UNAUTHENTICATED);
                        }

                        redirect(redirectTo);
                        return;
                    }
                }

                if (!currentUser) {
                    clearSession();
                    notifyAuthChange();

                    if (mounted) {
                        setStatus(AUTH_STATUS.UNAUTHENTICATED);
                    }

                    redirect(redirectTo);
                    return;
                }

                if (checkRole && roles.length > 0) {
                    const role =
                        currentUser?.user_metadata?.role ?? 'user';

                    if (!roles.includes(role)) {
                        if (mounted) {
                            setStatus(AUTH_STATUS.UNAUTHORIZED);
                        }

                        router.replace('/unauthorized');
                        return;
                    }
                }

                if (mounted) {
                    setUser(currentUser);
                    setStatus(AUTH_STATUS.AUTHENTICATED);
                }
            } catch (err) {
                console.error(err);

                clearSession();
                notifyAuthChange();

                if (mounted) {
                    setStatus(AUTH_STATUS.UNAUTHENTICATED);
                }

                redirect(redirectTo);
            }
        };

        authenticate();

        if (typeof window !== 'undefined') {
            const handleAuthChange = () => {
                authenticate();
            };
            window.addEventListener('auth-change', handleAuthChange);
            return () => {
                mounted = false;
                window.removeEventListener('auth-change', handleAuthChange);
            };
        }

        return () => {
            mounted = false;
        };
    }, [pathname, redirectTo, checkRole, roles, router]);

    return {
        user,
        loading: status === AUTH_STATUS.LOADING,
        isAuthorized: status === AUTH_STATUS.AUTHENTICATED,
        status,
    };
}

export function ProtectedRoute({
    children,
    redirectTo = '/',
    loadingComponent = null,
    unauthorizedComponent = null,
    checkRole = false,
    allowedRoles = [],
    requiredPermission = null,
}) {
    const { user, loading, isAuthorized } = useProtectedRoute({
        redirectTo,
        checkRole,
        allowedRoles,
    });
    const { hasPermission, loading: permLoading, user: profile } = usePermission();

    if (loading) {
        return loadingComponent ?? <PageSkeleton />;
    }

    if (!isAuthorized) {
        return unauthorizedComponent ?? null;
    }

    if (requiredPermission) {
        if (permLoading && !profile) return loadingComponent ?? <PageSkeleton />;
        if (!hasPermission(requiredPermission)) {
            return unauthorizedComponent ?? (
                <div className="max-w-md mx-auto mt-16 text-center bg-white border border-slate-200 rounded-lg p-8">
                    <ShieldAlert className="w-10 h-10 mx-auto text-amber-500" />
                    <h2 className="mt-3 text-lg font-semibold text-slate-900">No access</h2>
                    <p className="mt-1 text-sm text-slate-500">Your role doesn&apos;t include permission to open this page. Ask an administrator to grant it.</p>
                </div>
            );
        }
    }

    return (
        <>
            {typeof children === 'function'
                ? children(user)
                : children}
        </>
    );
}

export function AdminRoute(props) {
    return (
        <ProtectedRoute
            {...props}
            checkRole
            allowedRoles={['admin']}
        />
    );
}

export function PublicOnlyRoute({
    children,
    redirectTo = '/',
}) {
    const router = useRouter();

    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (isAuthenticated()) {
            router.replace(redirectTo);
        } else {
            setLoading(false);
        }
    }, [router, redirectTo]);

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center">
                <div className="h-10 w-10 animate-spin rounded-full border-4 border-gray-300 border-t-teal-500" />
            </div>
        );
    }

    return children;
}