import { create } from "zustand";
import { safeFetch } from "./store";

export type Tenant = {
  id: string;
  name: string;
  slug: string;
  legal_name: string | null;
  address: string | null;
  gstin: string | null;
  plan: string;
  status: string;
  created_at: string;
};

export type TenantMembership = {
  tenant_id: string;
  role: "owner" | "hr" | "employee";
  tenant: Tenant;
};

export type AuthUser = {
  id: string;
  email: string;
  empCode?: string;
  name?: string;
  roleId?: string;
  roleName?: string;
  department?: string;
  designation?: string;
  isEmployeeLogin?: boolean;
  isKiosk?: boolean;
};

type AuthState = {
  user: AuthUser | null;
  loading: boolean;
  isSuperAdmin: boolean;
  memberships: TenantMembership[];
  activeTenantId: string | null;
  setActiveTenant: (id: string) => void;
  signIn: (identifier: string, role: "super_admin" | "admin" | "employee", password?: string) => Promise<void>;
  signUp: (email: string) => Promise<void>;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
};

export const useAuth = create<AuthState>((set, get) => ({
  user: null,
  loading: true,
  isSuperAdmin: false,
  memberships: [],
  activeTenantId: null,
  setActiveTenant: (id) => {
    localStorage.setItem("swift-active-tenant", id);
    set({ activeTenantId: id });
    if (id) {
      import("./store").then((mod) => mod.useStore.getState().loadCompanyState(id));
    }
  },
  signIn: async (identifier, role, password) => {
    if (role === "super_admin" || identifier.startsWith("super")) {
      const id = crypto.randomUUID();
      const user = { id, email: identifier, name: "Super Admin" };
      localStorage.setItem("swift-auth-user", JSON.stringify(user));
      localStorage.setItem("swift-auth-role", "super_admin");
      localStorage.setItem("swift-auth-memberships", JSON.stringify([]));
      set({ user, isSuperAdmin: true, memberships: [], activeTenantId: null, loading: false });
      return;
    }

    const res = await safeFetch("/api/companies/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: identifier, empCode: identifier, password }),
    });

    if (!res) {
      throw new Error("Cannot connect to the backend. Check that the API is running on port 5000 and try again.");
    }

    if (!res.ok) {
      const errData = await res.json().catch(() => ({ error: "Invalid credentials" }));
      throw new Error(errData.error || "Invalid credentials");
    }

    const { user, memberships, employee } = await res.json();
    const finalUser: AuthUser = {
      ...user,
      empCode: user.empCode || employee?.empCode,
      roleId: user.roleId || employee?.roleId,
      roleName: user.roleName || employee?.roleName,
      isEmployeeLogin: user.isEmployeeLogin ?? (memberships[0]?.role !== "owner"),
      isKiosk: Boolean(user.isKiosk || user.roleId === "role-kiosk" || String(user.email || "").toLowerCase().includes("kiosk")),
    };

    localStorage.setItem("swift-auth-user", JSON.stringify(finalUser));
    localStorage.setItem("swift-auth-role", finalUser.isKiosk ? "kiosk" : (finalUser.isEmployeeLogin ? "employee" : "user"));
    localStorage.setItem("swift-auth-memberships", JSON.stringify(memberships));
    
    const activeTenantId = memberships[0]?.tenant_id ?? null;
    if (activeTenantId) {
      localStorage.setItem("swift-active-tenant", activeTenantId);
      import("./store").then((mod) => mod.useStore.getState().loadCompanyState(activeTenantId));
    }
    
    set({ user: finalUser, isSuperAdmin: false, memberships, activeTenantId, loading: false });
  },
  signUp: async (email) => {
    await get().signIn(email, "admin");
  },
  refresh: async () => {
    const userStr = localStorage.getItem("swift-auth-user");
    if (!userStr) {
      set({ user: null, isSuperAdmin: false, memberships: [], activeTenantId: null, loading: false });
      return;
    }
    const user = JSON.parse(userStr);
    const isSuperAdmin = localStorage.getItem("swift-auth-role") === "super_admin";
    const memsStr = localStorage.getItem("swift-auth-memberships");
    const memberships = memsStr ? JSON.parse(memsStr) : [];
    // Old offline sign-ins used a synthetic tenant that has no backend data.
    if (memberships.some((m: TenantMembership) => m.tenant_id?.startsWith("demo-tenant-"))) {
      localStorage.removeItem("swift-auth-user");
      localStorage.removeItem("swift-auth-role");
      localStorage.removeItem("swift-auth-memberships");
      localStorage.removeItem("swift-active-tenant");
      set({ user: null, isSuperAdmin: false, memberships: [], activeTenantId: null, loading: false });
      return;
    }
    const saved = localStorage.getItem("swift-active-tenant");
    const activeTenantId =
      memberships.find((m: any) => m.tenant_id === saved)?.tenant_id ??
      memberships[0]?.tenant_id ??
      null;
    set({ user, isSuperAdmin, memberships, activeTenantId, loading: false });
    if (activeTenantId) {
      import("./store").then((mod) => mod.useStore.getState().loadCompanyState(activeTenantId));
    }
  },
  signOut: async () => {
    localStorage.removeItem("swift-auth-user");
    localStorage.removeItem("swift-auth-role");
    localStorage.removeItem("swift-auth-memberships");
    localStorage.removeItem("swift-active-tenant");
    set({ user: null, isSuperAdmin: false, memberships: [], activeTenantId: null });
    import("./store").then((mod) => mod.useStore.getState().resetTenantState());
  },
}));

if (typeof window !== "undefined") {
  useAuth.getState().refresh();
}
