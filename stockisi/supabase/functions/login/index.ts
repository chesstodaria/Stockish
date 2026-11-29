
import { createClient } from "jsr:@supabase/supabase-js@2";

// CORS
// "*" digunakan untuk development.
// Untuk production, sebaiknya batasi ke domain aplikasi.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
    },
  });

const INVALID = {
  code: "invalid",
  message: "NIK atau kata sandi salah.",
};

Deno.serve(async (req) => {
  // 1. Handle CORS preflight terlebih dahulu
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      status: 200,
      headers: corsHeaders,
    });
  }

  // 2. Hanya izinkan POST
  if (req.method !== "POST") {
    return json(
      { code: "method", message: "Gunakan POST." },
      405,
    );
  }

  // 3. Parse payload
  let payload: { nik?: string; password?: string };

  try {
    payload = await req.json();
  } catch {
    return json(INVALID, 401);
  }

  const nik = String(payload.nik ?? "").trim();
  const password = String(payload.password ?? "");

  if (nik === "" || password === "") {
    return json(INVALID, 401);
  }

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const admin = createClient(url, serviceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    // 4. Cari profil berdasarkan NIK
    const { data: profile, error } = await admin
      .from("profiles")
      .select("nik, name, warehouse_code, is_active")
      .eq("nik", nik)
      .maybeSingle();

    if (error) {
      return json(
        {
          code: "unavailable",
          message: "Gagal memeriksa akun. Coba lagi.",
        },
        500,
      );
    }

    if (!profile) {
      return json(INVALID, 401);
    }

    if (!profile.is_active) {
      return json(
        {
          code: "inactive",
          message: "Akun Anda nonaktif. Hubungi admin gudang.",
        },
        403,
      );
    }

    // 5. Login Supabase Auth menggunakan email internal
    const email = nik + "@stockisi.local";

    const { data: signIn, error: authError } =
      await admin.auth.signInWithPassword({
        email,
        password,
      });

    if (authError || !signIn.session) {
      return json(INVALID, 401);
    }

    // 6. Ambil informasi gudang
    const { data: warehouse } = await admin
      .from("warehouses")
      .select("name")
      .eq("code", profile.warehouse_code)
      .maybeSingle();

    // 7. Kirim hasil login
    return json(
      {
        access_token: signIn.session.access_token,
        refresh_token: signIn.session.refresh_token,
        expires_at: signIn.session.expires_at,
        profile: {
          nik: profile.nik,
          name: profile.name,
          warehouse_code: profile.warehouse_code,
          warehouse_name:
            warehouse?.name ?? profile.warehouse_code,
          is_active: profile.is_active,
        },
      },
      200,
    );
  } catch (_e) {
    return json(
      {
        code: "unavailable",
        message: "Gagal memproses login. Coba lagi.",
      },
      500,
    );
  }
});
