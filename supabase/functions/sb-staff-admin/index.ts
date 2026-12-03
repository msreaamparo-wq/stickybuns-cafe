// Stickybuns Cafe — owner-only staff administration.
// Runs server-side with the service-role key (provided automatically by Supabase as an env var).
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // Identify the caller from their JWT and confirm they are an active owner.
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: userData, error: userErr } = await admin.auth.getUser(jwt);
  if (userErr || !userData?.user) return json({ error: "Not signed in" }, 401);
  const caller = userData.user;
  const { data: callerProfile } = await admin.from("sb_profiles").select("role,is_active").eq("id", caller.id).maybeSingle();
  if (!callerProfile || callerProfile.role !== "owner" || !callerProfile.is_active) return json({ error: "Owner access required" }, 403);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const action = String(body.action ?? "");
  const audit = (act: string, entityId: string, details: unknown) =>
    admin.from("sb_audit_logs").insert({ user_id: caller.id, action: act, entity_type: "sb_profiles", entity_id: entityId, details });

  try {
    if (action === "create_staff") {
      const email = String(body.email ?? "").trim().toLowerCase();
      const fullName = String(body.full_name ?? "").trim().slice(0, 120);
      const password = body.password ? String(body.password) : "";
      const redirectTo = body.redirect_to ? String(body.redirect_to) : undefined;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "Enter a valid email" }, 400);
      if (fullName.length < 2) return json({ error: "Enter the staff member's name" }, 400);
      if (password && password.length < 10) return json({ error: "Password must be at least 10 characters" }, 400);

      let userId: string | undefined;
      if (password) {
        const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } });
        if (error) return json({ error: error.message }, 400);
        userId = data.user?.id;
      } else {
        const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { data: { full_name: fullName }, redirectTo });
        if (error) return json({ error: error.message }, 400);
        userId = data.user?.id;
      }
      if (!userId) return json({ error: "Could not create the account" }, 500);

      const { data: existing } = await admin.from("sb_profiles").select("role").eq("id", userId).maybeSingle();
      if (existing?.role === "owner") return json({ error: "That account is an owner" }, 400);
      const { error: pErr } = await admin.from("sb_profiles").upsert({
        id: userId, full_name: fullName, email, role: "staff", is_active: true,
        can_record_payments: body.can_record_payments !== false, can_edit_menu: body.can_edit_menu === true,
      });
      if (pErr) return json({ error: pErr.message }, 400);
      await audit("staff:create", userId, { email, invited: !password });
      return json({ ok: true, user_id: userId, invited: !password });
    }

    if (action === "set_active") {
      const userId = String(body.user_id ?? "");
      const active = body.active === true;
      const { data: target } = await admin.from("sb_profiles").select("role").eq("id", userId).maybeSingle();
      if (!target || target.role !== "staff") return json({ error: "Staff member not found" }, 404);
      await admin.from("sb_profiles").update({ is_active: active }).eq("id", userId);
      // Also block sign-in at the auth level when deactivated.
      await admin.auth.admin.updateUserById(userId, { ban_duration: active ? "none" : "876000h" });
      await audit(active ? "staff:activate" : "staff:deactivate", userId, null);
      return json({ ok: true });
    }

    if (action === "revoke") {
      const userId = String(body.user_id ?? "");
      const { data: target } = await admin.from("sb_profiles").select("role").eq("id", userId).maybeSingle();
      if (!target || target.role !== "staff") return json({ error: "Staff member not found" }, 404);
      await admin.from("sb_profiles").update({ role: "customer", is_active: false, can_edit_menu: false, can_record_payments: false }).eq("id", userId);
      await admin.auth.admin.updateUserById(userId, { ban_duration: "876000h" });
      await audit("staff:revoke", userId, null);
      return json({ ok: true });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
