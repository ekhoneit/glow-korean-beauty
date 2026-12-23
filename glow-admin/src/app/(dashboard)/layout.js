'use client';

import React, { useState, useCallback, useEffect } from 'react';
import { prefetchFollowUps } from "@/hooks/useFollowUps";
import Topbar from "@/components/shared/Topbar";
import Sidebar from "@/components/shared/Sidebar";
import { AuthProvider } from "@/context/AuthContext";
import { useActivityPing } from "@/lib/agentActivity";


const Layout = ({ children }) => {

    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    const [mobileOpen, setMobileOpen] = useState(false);
    const [userMenuOpen, setUserMenuOpen] = useState(false);

    useActivityPing();

    // Warm Follow-up data in the background so the page opens without a skeleton
    useEffect(() => {
        const t = setTimeout(prefetchFollowUps, 300);
        return () => clearTimeout(t);
    }, []);

    const toggleSidebar = useCallback(() => {
        setSidebarCollapsed(prev => !prev);
    }, []);

    const toggleMobileSidebar = useCallback(() => {
        setMobileOpen(prev => !prev);
    }, []);

    const closeMobileSidebar = useCallback(() => {
        setMobileOpen(false);
    }, []);

    const toggleUserMenu = useCallback(() => {
        setUserMenuOpen(prev => !prev);
    }, []);

    // Close user menu when clicking outside
    const closeUserMenu = useCallback(() => {
        if (userMenuOpen) {
            setUserMenuOpen(false);
        }
    }, [userMenuOpen]);

    return (
        <div className="min-h-screen bg-[#F5F7FA] font-sans">
            <Sidebar 
                sidebarCollapsed={sidebarCollapsed}
                mobileOpen={mobileOpen}
                onCloseMobile={closeMobileSidebar}
            />
            <div
                className={`transition-all duration-300 ${sidebarCollapsed ? 'lg:pl-20' : 'lg:pl-72'
                    }`}
                onClick={closeUserMenu}>
                <Topbar
                    sidebarCollapsed={sidebarCollapsed}
                    onToggleSidebar={toggleSidebar}
                    onToggleMobileSidebar={toggleMobileSidebar}
                    userMenuOpen={userMenuOpen}
                    onToggleUserMenu={toggleUserMenu}
                />

                <AuthProvider>
                    <main className="admin-main py-5 sm:py-6 px-3 sm:px-6 lg:px-8 text-slate-800 max-w-[1600px] mx-auto w-full min-w-0 overflow-x-clip">
                        {children}
                    </main>
                </AuthProvider>
            </div>
        </div>
    );
};

export default Layout;