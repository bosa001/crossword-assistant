"use client";

import React, { Suspense, useEffect } from "react";
import { ThemeProvider } from "./ThemeProvider";
import { LanguageProvider } from "./LanguageProvider";
import { AuthProvider } from "./AuthProvider";
import {
  OfflineIndicator,
  PWAInstallBanner,
  ServiceWorkerRegister,
} from "@/app/components/pwa/PWAInstallPrompt";
import { MobileBottomNav } from "@/app/components/layout/MobileBottomNav";
import { CookieDisclaimer } from "@/app/components/common/CookieDisclaimer";
import { GlobalLoadingBar } from "@/app/components/common/LoadingIndicators";
import { LoadingProvider } from "@/lib/loading/LoadingContext";
import { recordSecurityEvent } from "@/lib/security/monitoring";

export function AppProviders({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    const handleCspViolation = (event: SecurityPolicyViolationEvent) => {
      recordSecurityEvent({
        type: "csp_violation",
        severity: "high",
        source: "document-csp",
        detail: `${event.effectiveDirective || event.violatedDirective || "csp"}: ${
          event.blockedURI || "inline"
        }`,
      });
    };

    document.addEventListener("securitypolicyviolation", handleCspViolation);
    return () => {
      document.removeEventListener(
        "securitypolicyviolation",
        handleCspViolation
      );
    };
  }, []);

  return (
    <ThemeProvider>
      <LanguageProvider>
        <AuthProvider>
          <LoadingProvider>
            <ServiceWorkerRegister />
            <GlobalLoadingBar />
            {children}
            <Suspense fallback={null}>
              <MobileBottomNav />
              <CookieDisclaimer />
              <PWAInstallBanner />
              <OfflineIndicator />
            </Suspense>
          </LoadingProvider>
        </AuthProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
}
