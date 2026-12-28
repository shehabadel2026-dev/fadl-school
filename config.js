/**
 * إعدادات الاتصال بـ Supabase والإصدار المركزي لمنظومة الدعم المدرسي
 */
window.APP_CONFIG = {
  APP_VERSION: "V.44.10-28122026",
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

// Centralized version badge sync (reads APP_VERSION from config.js on all pages)
window.syncAppVersionBadges = function () {
  const ver = (window.APP_CONFIG && window.APP_CONFIG.APP_VERSION) || "";
  if (!ver) return;
  document.querySelectorAll("[data-app-version], #adminVersionBadge, #appVersionBadge").forEach(function (el) {
    el.textContent = ver;
  });
  if (document.title && /V\.\d+(?:\.\d+)?-\d{8}/.test(document.title)) {
    document.title = document.title.replace(/V\.\d+(?:\.\d+)?-\d{8}/g, ver);
  }
};

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", window.syncAppVersionBadges);
} else {
  window.syncAppVersionBadges();
}
