// lib/auth-helper

import { createClient } from '@/utils/supabase/client.js';
import axios from 'axios';

const API_URL = process.env.NEXT_PUBLIC_API_URL;
let cachedUser = null;

export function notifyAuthChange() {
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('auth-change'));
    }
}

export function isTokenExpired(token) {
    if (!token) return true;
    try {
        const parts = token.split('.');
        if (parts.length !== 3) return true;
        
        let jsonPayload;
        if (typeof window === 'undefined') {
            jsonPayload = Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf-8');
        } else {
            const base64Url = parts[1];
            const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
            jsonPayload = decodeURIComponent(
                window.atob(base64)
                    .split('')
                    .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
                    .join('')
            );
        }
        const payload = JSON.parse(jsonPayload);
        const currentTime = Math.floor(Date.now() / 1000);
        return payload.exp ? (payload.exp < currentTime + 10) : true;
    } catch (e) {
        return true;
    }
}

// ---- Inactivity timeout ----
// The admin is signed out after 1 hour with no activity (mouse, keyboard, scroll, touch).
// The deadline lives in localStorage so every open tab shares it.
export const IDLE_TIMEOUT_MS = 60 * 60 * 1000;
const SESSION_DEADLINE_KEY = 'admin_session_expires_at';

export function isSessionIdleExpired() {
    if (typeof window === 'undefined') return false;
    const at = Number(localStorage.getItem(SESSION_DEADLINE_KEY));
    return Number.isFinite(at) && at > 0 && Date.now() > at;
}

// Push the deadline 1 hour ahead. An already expired session is never revived
// (e.g. a laptop waking from sleep), unless force is set on a fresh sign-in.
export function touchSession(force = false) {
    if (typeof window === 'undefined') return false;
    if (!force) {
        if (!localStorage.getItem('supabase_access_token')) return false;
        if (isSessionIdleExpired()) return false;
    }
    localStorage.setItem(SESSION_DEADLINE_KEY, String(Date.now() + IDLE_TIMEOUT_MS));
    return true;
}

export function clearSession() {
    if (typeof window !== 'undefined') {
        localStorage.removeItem('supabase_access_token');
        localStorage.removeItem('supabase_refresh_token');
        localStorage.removeItem('supabase_user');
        localStorage.removeItem('admin_session_expires_at');
        // cached admin profile + cached API data belong to this session only
        localStorage.removeItem('vg_admin_profile');
        localStorage.removeItem('vg_swr_cache_v1');
        localStorage.removeItem('vg_followups_cache_v1');
        localStorage.removeItem('vg_followups_cache_v2');
        sessionStorage.clear();
        window.dispatchEvent(new Event('vg-cache-purge'));
    }
    cachedUser = null;
}

// ---- Per-account cache safety ----
// Every cache is tagged with the signed-in account. A different account (or no
// account) never sees another person's cached menu, permissions or data.
export function currentSessionOwner() {
    try {
        const u = JSON.parse(localStorage.getItem('supabase_user') || 'null');
        return (u?.email || u?.id || '').toLowerCase() || null;
    } catch {
        return null;
    }
}
export function readOwnedProfileCache() {
    try {
        const raw = JSON.parse(localStorage.getItem('vg_admin_profile') || 'null');
        const owner = currentSessionOwner();
        return raw && owner && raw.owner === owner ? raw.profile : null;
    } catch {
        return null;
    }
}
export function purgeAccountCaches() {
    try {
        localStorage.removeItem('vg_admin_profile');
        localStorage.removeItem('vg_swr_cache_v1');
        localStorage.removeItem('vg_followups_cache_v1');
        localStorage.removeItem('vg_followups_cache_v2');
    } catch {}
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('vg-cache-purge'));
}

// Last known user from this browser session — used when the API is briefly unreachable
function readStoredUser() {
    try {
        const raw = localStorage.getItem('supabase_user');
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}


// Sign Up
export async function signUp(email, password, name) {
    try {
        const response = await axios.post(`${API_URL}/api/admin-auth/signup`, {
            email,
            password,
            name
        });

        console.log('✅ Sign up response:', response.data);
        return response.data;
    } catch (error) {
        console.error('❌ Sign up error:', error.response?.data);
        throw new Error(error.response?.data?.error || 'Sign up failed');
    }
}


// In your auth-helpers.js
export async function resendOtp(email) {
    try {
        const response = await axios.post(`${API_URL}/api/admin-auth/resend-otp`, {
            email
        });
        return response.data;
    } catch (error) {
        throw new Error(error.response?.data?.error || 'Failed to resend OTP');
    }
}


// Verify OTP
export async function verifyOtp(email, otp, isPasswordReset = false) {
    try {
        const response = await axios.post(`${API_URL}/api/admin-auth/verify-otp`, {
            email,
            otp,
            isPasswordReset
        });

        if (response.data.success && response.data.data.session) {
            // New sign-in: drop anything cached for the previous account first
            purgeAccountCaches();
            // Store session in localStorage (signs out after 1 hour of inactivity)
            localStorage.setItem('supabase_access_token', response.data.data.session.access_token);
            localStorage.setItem('supabase_refresh_token', response.data.data.session.refresh_token);
            touchSession(true);

            // Store user data
            localStorage.setItem('supabase_user', JSON.stringify(response.data.data.user));

            // Update cache
            cachedUser = response.data.data.user;
            notifyAuthChange();
        }

        return response.data;
    } catch (error) {
        console.error('❌ OTP verification error:', error.response?.data);
        throw new Error(error.response?.data?.error || 'OTP verification failed');
    }
}

// Login with Email/Password
export async function login(email, password) {
    try {
        const response = await axios.post(`${API_URL}/api/admin-auth/login`, {
            email,
            password
        });

        if (response.data.success && response.data.data.session) {
            // New sign-in: drop anything cached for the previous account first
            purgeAccountCaches();
            // Store session in localStorage (signs out after 1 hour of inactivity)
            localStorage.setItem('supabase_access_token', response.data.data.session.access_token);
            localStorage.setItem('supabase_refresh_token', response.data.data.session.refresh_token);
            touchSession(true);

            // Store user data
            localStorage.setItem('supabase_user', JSON.stringify(response.data.data.user));

            // Update cache
            cachedUser = response.data.data.user;
            notifyAuthChange();
        }

        return response.data;
    } catch (error) {
        console.error('❌ Login error:', error.response?.data);
        throw new Error(error.response?.data?.error || 'Login failed');
    }
}


// Request Password Reset
export async function requestPasswordReset(email) {
    try {
        const response = await axios.post(`${API_URL}/api/admin-auth/request-password-reset`, {
            email
        });

        return response.data;
    } catch (error) {
        console.error('❌ Password reset request error:', error.response?.data);
        throw new Error(error.response?.data?.error || 'Password reset request failed');
    }
}

// Update Password
export async function updatePassword(newPassword) {
    try {
        const token = localStorage.getItem('supabase_access_token');

        if (!token) {
            throw new Error('No authentication token found');
        }

        const response = await axios.put(
            `${API_URL}/api/admin-auth/update-password`,
            { newPassword },
            {
                headers: {
                    Authorization: `Bearer ${token}`
                }
            }
        );

        return response.data;
    } catch (error) {
        console.error('❌ Password update error:', error.response?.data);
        throw new Error(error.response?.data?.error || 'Password update failed');
    }
}

// Logout
export async function logout() {
    try {
        const token = localStorage.getItem('supabase_access_token');

        if (token) {
            await axios.post(
                `${API_URL}/api/admin-auth/logout`,
                {},
                {
                    headers: {
                        Authorization: `Bearer ${token}`
                    }
                }
            );
        }

        // Clear all auth data
        clearSession();
        notifyAuthChange();

        return { success: true };
    } catch (error) {
        // Clear local storage even if request fails
        clearSession();
        notifyAuthChange();

        console.error('❌ Logout error:', error.response?.data);
        throw new Error(error.response?.data?.error || 'Logout failed');
    }
}

// Get Current User
export async function getCurrentUser() {
    const token = localStorage.getItem('supabase_access_token');
    if (!token) {
        cachedUser = null;
        return null;
    }

    let currentToken = token;
    if (isTokenExpired(currentToken)) {
        cachedUser = null;
        try {
            await refreshToken();
            currentToken = localStorage.getItem('supabase_access_token');
        } catch (error) {
            clearSession();
            notifyAuthChange();
            return null;
        }
    }

    if (cachedUser) return cachedUser;

    try {
        const res = await axios.get(`${API_URL}/api/admin-auth/me`, {
            headers: { Authorization: `Bearer ${currentToken}` }
        });

        cachedUser = res.data.data.user;
        return cachedUser;

    } catch (error) {
        if (error.response?.status === 401) {
            clearSession();
            notifyAuthChange();
            return null;
        }
        // Network blip / server 5xx: keep the admin signed in with the stored user.
        // Every API call is still verified server-side with the token.
        return readStoredUser();
    }
}

// Refresh Token
export async function refreshToken() {
    try {
        const refresh_token = localStorage.getItem('supabase_refresh_token');

        if (!refresh_token) {
            throw new Error('No refresh token found');
        }

        const response = await axios.post(`${API_URL}/api/admin-auth/refresh-token`, {
            refreshToken: refresh_token
        });

        if (response.data.success && response.data.data.session) {
            localStorage.setItem('supabase_access_token', response.data.data.session.access_token);
            localStorage.setItem('supabase_refresh_token', response.data.data.session.refresh_token);
        }

        return response.data;
    } catch (error) {
        console.error('❌ Token refresh error:', error.response?.data);
        clearSession();
        notifyAuthChange();
        throw new Error(error.response?.data?.error || 'Token refresh failed');
    }
}


// Check if user is authenticated (expires after 1 hour of inactivity)
export function isAuthenticated() {
    if (typeof window === 'undefined') return false;
    const token = localStorage.getItem('supabase_access_token');
    const user = localStorage.getItem('supabase_user');
    if (!token || !user) return false;
    if (isSessionIdleExpired()) {
        clearSession();
        return false;
    }
    return true;
}


// Get stored user data
export function getStoredUser() {
    try {
        const userStr = localStorage.getItem('supabase_user');
        return userStr ? JSON.parse(userStr) : null;
    } catch (error) {
        console.error('Error parsing stored user:', error);
        return null;
    }
}



// Get Current Admin Profile (RBAC)
export async function getCurrentAdminProfile() {
    try {
        let token = localStorage.getItem("supabase_access_token");

        if (!token) return null;

        if (isTokenExpired(token)) {
            try {
                await refreshToken();
                token = localStorage.getItem("supabase_access_token");
            } catch (err) {
                clearSession();
                notifyAuthChange();
                return null;
            }
        }

        const res = await axios.get(`${API_URL}/api/admin-user/profile`, {
            headers: {
                Authorization: `Bearer ${token}`,
            },
        });

        try { localStorage.setItem('vg_admin_profile', JSON.stringify({ owner: currentSessionOwner(), profile: res.data })); } catch {}
        return res.data;

    } catch (error) {
        if (error.response?.status === 401) {
            clearSession();
            notifyAuthChange();
            return null;
        }
        // Transient failure: keep the last known permissions instead of hiding the whole menu
        return readOwnedProfileCache();
    }
}