/**
 * إعدادات الاتصال بـ Supabase لمنظومة متابعة الاستمارة والبريد الموحد
 */
window.APP_CONFIG = {
  SCHOOL_NAME: "منظومة متابعة الاستمارة الإلكترونية والبريد الموحد",
  SCHOOL_SUBTITLE: "إدارة الدعم الفني والتحول الرقمي",
  SUPABASE_URL: "https://hpetuxqewtmlhgvbvwre.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_Fhzl3beY9jhTsmnzl9VNrg_hYyWbVDb",
  STORAGE_BUCKET: "student-documents"
};

window.isSupabaseConfigured = function () {
  const cfg = window.APP_CONFIG || {};
  return (
    typeof cfg.SUPABASE_URL === "string" &&
    cfg.SUPABASE_URL.startsWith("https://") &&
    !cfg.SUPABASE_URL.includes("YOUR_SUPABASE_URL") &&
    typeof cfg.SUPABASE_ANON_KEY === "string" &&
    cfg.SUPABASE_ANON_KEY.length > 20 &&
    !cfg.SUPABASE_ANON_KEY.includes("YOUR_SUPABASE_ANON_KEY")
  );
};
