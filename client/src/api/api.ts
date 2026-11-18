import { env } from "@/env/env";
import axios from "axios";
import { supabase } from "@/auth/authClient";
import { getSelectedTenant } from "@/auth/attachAuth";

export const api = axios.create({
  baseURL: env.apiUrl,
});

// Same transport as the patched window.fetch (auth/attachAuth.ts): sign-in token + selected tenant.
api.interceptors.request.use(async (config) => {
  if (env.supabaseUrl) {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (token) {
      config.headers.set("Authorization", `Bearer ${token}`);
      const tenantId = getSelectedTenant();
      if (tenantId) config.headers.set("X-Tenant-Id", tenantId);
    }
  }
  return config;
});
