"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  Bot,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { ErrorBoundary } from "@/components/error-boundary";
import { getUserFromToken, logout, type TokenUser } from "@/lib/auth";

const navigation = [
  {
    href: "/overview",
    label: "Overview",
    icon: LayoutDashboard,
    activePaths: ["/operations"],
  },
  { href: "/decisions", label: "Decision Center", icon: ClipboardCheck },
  { href: "/agents", label: "Agent Control Room", icon: Bot },
  { href: "/what-if", label: "Compare controllers", icon: SlidersHorizontal },
];
const scNavigation = [
  { href: "/dispatch-simulator", label: "Dispatch Simulator", icon: Activity },
  {
    href: "/sc-matchppo/factory",
    label: "Factory Simulation",
    icon: LayoutDashboard,
  },
  { href: "/sc-matchppo/dashboard", label: "Dashboard", icon: LayoutDashboard },
  {
    href: "/sc-matchppo/decisions",
    label: "Decision Center",
    icon: ClipboardCheck,
  },
  { href: "/sc-matchppo/activity", label: "Activity", icon: Bot },
  {
    href: "/sc-matchppo/compare",
    label: "Compare controllers",
    icon: SlidersHorizontal,
  },
  { href: "/sc-matchppo/what-if", label: "What-if", icon: SlidersHorizontal },
];

function NavItem({
  href,
  label,
  icon: Icon,
  collapsed,
  activePaths = [],
}: {
  href: string;
  label: string;
  icon: typeof Activity;
  collapsed: boolean;
  activePaths?: string[];
}) {
  const pathname = usePathname();
  const baseHref = href.split("?")[0];
  const active =
    pathname === baseHref ||
    pathname.startsWith(`${baseHref}/`) ||
    activePaths.includes(pathname);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      title={collapsed ? label : undefined}
      className={`workspace-nav-link ${active ? "is-active" : ""}`}
    >
      <Icon size={19} aria-hidden="true" />
      <span className={collapsed ? "sr-only" : undefined}>{label}</span>
    </Link>
  );
}

export function AppShell({
  children,
  title = "Operations overview",
  simulationId,
  simulationEngine,
}: {
  children: ReactNode;
  title?: string;
  simulationId?: string;
  simulationEngine?: "sc-matchppo";
}) {
  const router = useRouter();
  const [user, setUser] = useState<TokenUser | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [density, setDensity] = useState<"comfortable" | "compact">(
    "comfortable",
  );

  useEffect(() => {
    try {
      if (localStorage.getItem("dss-density") === "compact")
        setDensity("compact");
    } catch {
      /* Storage may be disabled; the control still works for this session. */
    }
  }, []);

  const changeDensity = (value: "comfortable" | "compact") => {
    setDensity(value);
    try {
      localStorage.setItem("dss-density", value);
    } catch {
      /* Session-only preference. */
    }
  };

  useEffect(() => {
    let cancelled = false;
    void getUserFromToken().then((currentUser) => {
      if (cancelled) return;
      if (!currentUser) router.replace("/login");
      else setUser(currentUser);
    });
    return () => {
      cancelled = true;
    };
  }, [router]);

  if (!user)
    return (
      <div className="workspace-loading" role="status">
        <Activity size={24} aria-hidden="true" />
        <p>Opening your workspace…</p>
      </div>
    );
  const displayName = user.fullName || user.username || user.role;
  const isSC = simulationEngine === "sc-matchppo";
  const params = new URLSearchParams(
    isSC && typeof window !== "undefined" ? window.location.search : "",
  );
  if (simulationId) params.set("session", simulationId);
  const suffix = params.size ? `?${params}` : "";

  return (
    <div
      className={`workspace-shell ${collapsed ? "sidebar-collapsed" : ""}`}
      data-density={density}
    >
      <a href="#workspace-content" className="skip-link">
        Skip to content
      </a>
      <aside className="workspace-sidebar" aria-label="Workspace sidebar">
        <Link
          href={`${isSC ? "/dispatch-simulator" : "/overview"}${suffix}`}
          className="workspace-brand"
          title="Maintenance Coordination Workspace"
        >
          <span className="brand-symbol">
            <Activity size={23} aria-hidden="true" />
          </span>
          <span className={collapsed ? "sr-only" : "brand-name"}>
            MCC Workspace<span>Demand & capacity</span>
          </span>
        </Link>
        <nav aria-label="Primary navigation" className="workspace-navigation">
          <p className={collapsed ? "sr-only" : "nav-group-label"}>
            Application
          </p>
          {(isSC ? scNavigation : navigation).map((item) => (
            <NavItem
              key={item.href}
              {...item}
              href={`${item.href}${suffix}`}
              collapsed={collapsed}
            />
          ))}
          {!isSC && (
            <NavItem
              href="/dispatch-simulator"
              label="SC-MatchPPO workspace"
              icon={Activity}
              collapsed={collapsed}
            />
          )}
          {process.env.NEXT_PUBLIC_RESEARCH_ENABLED !== "false" && (
            <>
              <p
                className={
                  collapsed ? "sr-only" : "nav-group-label nav-group-secondary"
                }
              >
                Research
              </p>
              <NavItem
                href="/research"
                label="Research workspace"
                icon={FlaskConical}
                collapsed={collapsed}
              />
            </>
          )}
          <p
            className={
              collapsed ? "sr-only" : "nav-group-label nav-group-secondary"
            }
          >
            Legacy & administration
          </p>
          <NavItem
            href="/experiments"
            label="Legacy CNC experiments"
            icon={FlaskConical}
            collapsed={collapsed}
          />
          {user.role === "ADMIN" && (
            <NavItem
              href="/admin"
              label="Users"
              icon={Users}
              collapsed={collapsed}
            />
          )}
        </nav>
        <div className="sidebar-footer">
          <button
            type="button"
            className="workspace-nav-link sidebar-toggle"
            onClick={() => setCollapsed((value) => !value)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? (
              <ChevronRight size={18} aria-hidden="true" />
            ) : (
              <ChevronLeft size={18} aria-hidden="true" />
            )}
            {!collapsed && <span>Collapse sidebar</span>}
          </button>
          <div className="workspace-account">
            <span className="account-avatar" aria-hidden="true">
              {displayName.slice(0, 1).toUpperCase()}
            </span>
            <div className={collapsed ? "sr-only" : "account-name"}>
              <p>{displayName}</p>
              <span>{user.role === "ADMIN" ? "Administrator" : user.role}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="workspace-nav-link"
            aria-label="Log out"
            title="Log out"
          >
            <LogOut size={18} aria-hidden="true" />
            <span className={collapsed ? "sr-only" : undefined}>Log out</span>
          </button>
        </div>
      </aside>
      <div className="workspace-body">
        <header className="workspace-topbar">
          <div className="workspace-breadcrumb">
            <span>Workspace</span>
            <ChevronRight size={15} aria-hidden="true" />
            <p>{title}</p>
          </div>
          <div
            className="workspace-display-controls"
            role="group"
            aria-label="Display density"
          >
            <span>Density</span>
            {(["comfortable", "compact"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={density === value}
                onClick={() => changeDensity(value)}
              >
                {value === "comfortable" ? "Comfortable" : "Compact"}
              </button>
            ))}
          </div>
        </header>
        <div id="workspace-content" tabIndex={-1}>
          <ErrorBoundary>{children}</ErrorBoundary>
        </div>
      </div>
    </div>
  );
}
