// Extracted from settings.html (V.43.1-24122026) — Separated Control Center & Portal CMS
// =========================================================================
    // V.43.0-24122026 PROFESSIONAL SEPARATED SETTINGS CONTROL CENTER ENGINE
    // =========================================================================
    (function () {
      let currentProTab = 'branding';

      function tagEl(el, tabName) {
        if (!el) return;
        el.setAttribute('data-pro-section', tabName);
        el.classList.remove('hidden');
      }

      function mapExistingSettingsToPortalTabs() {
        const mainCol = document.getElementById('proSettingsMainCol');
        if (!mainCol) return;

        // Hide old v20 horizontal sub-nav strip
        const oldSubNav = document.querySelector('#view-settings [onclick*="switchSettingsSubTab"]')?.closest('div');
        if (oldSubNav) oldSubNav.id = 'v20SettingsSubNav';

        const directCards = Array.from(mainCol.children).filter(el => el.id !== 'proAboutCard');
        directCards.forEach(card => {
          const txt = card.textContent || '';
          if (card.querySelector('#settingsForm')) {
            card.setAttribute('data-pro-form-wrapper', '1');
            card.classList.remove('hidden');
            const form = card.querySelector('#settingsForm');
            if (form) {
              Array.from(form.children).forEach(child => {
                if (child.querySelector('#saveSettingsBtn')) {
                  child.setAttribute('data-pro-form-submit', '1');
                } else if (child.querySelector('#s_school_name') || child.querySelector('#s_right_logo_file')) {
                  child.setAttribute('data-pro-form-part', 'branding');
                } else if (child.querySelector('#s_announcement_active') || child.querySelector('#s_submissions_open') || child.querySelector('#s_email_domain')) {
                  child.setAttribute('data-pro-form-part', 'student_ops,student_email_ocr');
                } else if (child.querySelector('#s_team_notice_active') || child.querySelector('#s_maintenance_mode')) {
                  child.setAttribute('data-pro-form-part', 'student_ops,admin_routing');
                } else if (child.querySelector('#s_assign_arabic')) {
                  child.setAttribute('data-pro-form-part', 'admin_routing');
                } else if (child.querySelector('#s_working_hours_text') || child.querySelector('#s_sla_hours') || child.querySelector('#s_custom_tags')) {
                  child.setAttribute('data-pro-form-part', 'branding,admin_routing,admin_tools');
                } else {
                  child.setAttribute('data-pro-form-part', 'branding');
                }
              });
            }
            Array.from(card.children).forEach(ch => {
              if (ch.id !== 'settingsForm' && !ch.querySelector('#settingsForm')) {
                ch.setAttribute('data-pro-form-part', 'branding');
              }
            });
          } else if (card.querySelector('#settingsDevEmailsList') || card.querySelector('#settingsStaffList')) {
            tagEl(card, 'admin_team');
          } else if (card.querySelector('#s_auto_balance_enabled')) {
            tagEl(card, 'admin_routing');
          } else if (card.querySelector('#settingsQuickList') || card.querySelector('#settingsDashLinksList')) {
            tagEl(card, 'admin_tools');
          } else if (card.querySelector('#settingsVideoList') || card.querySelector('#settingsFaqList') || card.querySelector('#settingsGuidelinesList') || card.querySelector('#settingsTroubleshooterList')) {
            tagEl(card, 'student_content');
          } else if (txt.includes('هل استمارتي جاهزة')) {
            tagEl(card, 'student_visibility');
          } else if (txt.includes('مساحة التخزين') || txt.includes('صحة المنظومة')) {
            tagEl(card, 'system_health');
          } else if (txt.includes('قالب إعدادات المدرسة') || txt.includes('نسخ احتياطي شامل') || txt.includes('أرشفة وتصفير')) {
            tagEl(card, 'system_backup');
          } else if (card.getAttribute('data-settings-panel') === 'portal') {
            card.classList.remove('hidden');
            card.setAttribute('data-pro-cms-group', '1');
            Array.from(card.children).forEach(sub => {
              const st = sub.textContent || '';
              if (st.includes('إظهار وإخفاء أقسام')) tagEl(sub, 'student_visibility');
              else if (st.includes('محرك سحب البيانات') || st.includes('OCR')) tagEl(sub, 'student_email_ocr');
              else tagEl(sub, 'student_content');
            });
          }
        });
      }

      window.switchProSettingsTab = function (tabName) {
        currentProTab = tabName || 'branding';
        const searchEl = document.getElementById('proSettingsSearch');
        if (searchEl && searchEl.value) searchEl.value = '';

        document.querySelectorAll('[data-pro-nav]').forEach(btn => {
          btn.classList.toggle('active', btn.getAttribute('data-pro-nav') === currentProTab);
        });

        document.querySelectorAll('[data-pro-section]').forEach(el => {
          const match = el.getAttribute('data-pro-section') === currentProTab;
          el.classList.toggle('pro-hidden', !match);
          if (match) el.classList.remove('hidden');
        });

        const formWrapper = document.querySelector('[data-pro-form-wrapper="1"]');
        if (formWrapper) {
          let anyPartVisible = false;
          formWrapper.querySelectorAll('[data-pro-form-part]').forEach(part => {
            const tabs = (part.getAttribute('data-pro-form-part') || '').split(',');
            const show = tabs.includes(currentProTab);
            part.classList.toggle('pro-hidden', !show);
            if (show) anyPartVisible = true;
          });
          formWrapper.classList.toggle('pro-hidden', !anyPartVisible);
        }

        try { history.replaceState(null, '', '#' + currentProTab); } catch (_) {}
        window.scrollTo({ top: 0, behavior: 'smooth' });
      };

      window.filterProSettings = function (query) {
        const q = (query || '').trim().toLowerCase();
        if (!q) {
          switchProSettingsTab(currentProTab);
          return;
        }
        document.querySelectorAll('[data-pro-section]').forEach(el => {
          const match = (el.textContent || '').toLowerCase().includes(q);
          el.classList.toggle('pro-hidden', !match);
          if (match) el.classList.remove('hidden');
        });
        const formWrapper = document.querySelector('[data-pro-form-wrapper="1"]');
        if (formWrapper) {
          let anyMatch = false;
          formWrapper.querySelectorAll('[data-pro-form-part]').forEach(part => {
            const match = (part.textContent || '').toLowerCase().includes(q);
            part.classList.toggle('pro-hidden', !match);
            if (match) anyMatch = true;
          });
          formWrapper.classList.toggle('pro-hidden', !anyMatch);
        }
      };

      window.copyProAboutText = function (val) {
        navigator.clipboard?.writeText(val);
        if (typeof showToast === 'function') showToast('تم النسخ بنجاح ✓');
      };

      function initStickySaveWatch() {
        const form = document.getElementById('settingsForm');
        const bar = document.getElementById('proStickySaveBar');
        if (!form || !bar) return;
        const markDirty = () => bar.classList.remove('hidden');
        form.addEventListener('input', markDirty);
        form.addEventListener('change', markDirty);
        form.addEventListener('submit', () => {
          setTimeout(() => bar.classList.add('hidden'), 600);
        });
      }

      const origShowView = window.showView;
      window.showView = function (viewName) {
        if (typeof origShowView === 'function') {
          try { origShowView('settings'); } catch (_) {}
        }
        const vs = document.getElementById('view-settings');
        if (vs) vs.classList.remove('hidden');
      };

      function bootProControlCenter() {
        mapExistingSettingsToPortalTabs();
        initStickySaveWatch();
        const hash = (window.location.hash || '').replace('#', '').trim();
        const validTabs = ['branding', 'unified_portal', 'achievements_portal', 'student_ops', 'student_visibility', 'student_email_ocr', 'student_content', 'admin_team', 'admin_routing', 'admin_tools', 'system_health', 'system_backup', 'about'];
        switchProSettingsTab(validTabs.includes(hash) ? hash : 'branding');

        const darkBtn = document.getElementById('proDarkToggleBtn');
        const syncBtn = () => {
          if (darkBtn) darkBtn.textContent = document.documentElement.classList.contains('dark-mode') ? '☀️ نهاري' : '🌙 ليلي';
        };
        syncBtn();
        new MutationObserver(syncBtn).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

        setInterval(() => {
          const app = document.getElementById('appShell');
          const vs = document.getElementById('view-settings');
          if (app && !app.classList.contains('hidden') && vs && vs.classList.contains('hidden')) {
            vs.classList.remove('hidden');
          }
          const sn = document.getElementById('s_school_name')?.value;
          const lbl = document.getElementById('proSettingsSchoolLabel');
          if (sn && lbl && !lbl.textContent.includes(sn)) {
            lbl.textContent = sn + ' — إدارة متكاملة ومفصولة لبوابة الطلاب وبوابة الإدارة والنظام';
          }
        }, 600);
      }

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bootProControlCenter);
      } else {
        bootProControlCenter();
      }
    })();

// =========================================================================
    // V.43.0-24122026: UNIFIED PORTAL CMS + ACHIEVEMENTS & STORAGE POLICY MANAGER
    // =========================================================================
    (function () {
      const DEFAULT_UP_CARDS = [
        {
          id: 'complaints',
          title: 'بوابة شكاوى الاستمارة الإلكترونية والبريد الموحد',
          description: 'تسجيل شكاوى الاستمارة الإلكترونية وتفعيل البريد المدرسي الموحد ومتابعة حالة الطلب والردود الرسمية.',
          icon: '📝', color: 'teal', url: 'index.html', button_text: 'الدخول للخدمة ←', status: 'active'
        },
        {
          id: 'achievements',
          title: 'بوابة توثيق البطولات والمسابقات والإنجازات',
          description: 'رفع صور شهادات الطلاب المشاركين في البطولات الرياضية والمسابقات العلمية والثقافية لحصر المراكز والتكريم.',
          icon: '🏆', color: 'amber', url: 'achievements.html', button_text: 'تسجيل إنجاز جديد ←', status: 'active'
        }
      ];
      let upCardsState = JSON.parse(JSON.stringify(DEFAULT_UP_CARDS));

      function renderUpCardsEditor() {
        const list = document.getElementById('upCardsEditorList');
        if (!list) return;
        list.innerHTML = upCardsState.map((c, idx) => `
          <div class="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <span class="text-xs font-black text-slate-800">كارت #${idx + 1} (${c.status === 'active' ? '🟢 نشط' : c.status === 'soon' ? '🟡 قريباً' : '⚫ مخفي'})</span>
              <div class="flex items-center gap-1.5">
                <button type="button" onclick="moveUpCard(${idx}, -1)" class="px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs font-bold">↑</button>
                <button type="button" onclick="moveUpCard(${idx}, 1)" class="px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs font-bold">↓</button>
                <button type="button" onclick="deleteUpCard(${idx})" class="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-700 text-xs font-extrabold">حذف 🗑️</button>
              </div>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div class="sm:col-span-2">
                <label class="block font-bold text-slate-600 mb-1">عنوان الكارت</label>
                <input type="text" value="${escapeHtml(c.title || '')}" oninput="updateUpCard(${idx}, 'title', this.value)" class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold" />
              </div>
              <div>
                <label class="block font-bold text-slate-600 mb-1">الأيقونة (إيموجي)</label>
                <input type="text" value="${escapeHtml(c.icon || '✨')}" oninput="updateUpCard(${idx}, 'icon', this.value)" class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold text-center" />
              </div>
              <div class="sm:col-span-3">
                <label class="block font-bold text-slate-600 mb-1">الوصف المختصر</label>
                <input type="text" value="${escapeHtml(c.description || '')}" oninput="updateUpCard(${idx}, 'description', this.value)" class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold" />
              </div>
              <div>
                <label class="block font-bold text-slate-600 mb-1">رابط الصفحة / URL</label>
                <input type="text" dir="ltr" value="${escapeHtml(c.url || '')}" oninput="updateUpCard(${idx}, 'url', this.value)" class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono font-bold" />
              </div>
              <div>
                <label class="block font-bold text-slate-600 mb-1">نص الزر</label>
                <input type="text" value="${escapeHtml(c.button_text || 'الدخول للخدمة ←')}" oninput="updateUpCard(${idx}, 'button_text', this.value)" class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold" />
              </div>
              <div class="grid grid-cols-2 gap-1.5">
                <div>
                  <label class="block font-bold text-slate-600 mb-1">اللون</label>
                  <select onchange="updateUpCard(${idx}, 'color', this.value)" class="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-bold">
                    ${['teal', 'amber', 'indigo', 'emerald', 'sky', 'rose'].map(col => `<option value="${col}" ${c.color === col ? 'selected' : ''}>${col}</option>`).join('')}
                  </select>
                </div>
                <div>
                  <label class="block font-bold text-slate-600 mb-1">الحالة</label>
                  <select onchange="updateUpCard(${idx}, 'status', this.value)" class="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-bold">
                    <option value="active" ${c.status === 'active' ? 'selected' : ''}>نشط</option>
                    <option value="soon" ${c.status === 'soon' ? 'selected' : ''}>قريباً</option>
                    <option value="hidden" ${c.status === 'hidden' ? 'selected' : ''}>مخفي</option>
                  </select>
                </div>
              </div>
            </div>
          </div>`).join('');
      }

      window.updateUpCard = function (idx, key, val) {
        if (upCardsState[idx]) upCardsState[idx][key] = val;
      };
      window.addUnifiedPortalCard = function () {
        upCardsState.push({
          id: 'svc_' + Date.now(),
          title: 'خدمة طلابية جديدة',
          description: 'وصف مختصر للخدمة الجديدة.',
          icon: '✨', color: 'indigo', url: '', button_text: 'الدخول للخدمة ←', status: 'active'
        });
        renderUpCardsEditor();
      };
      window.deleteUpCard = function (idx) {
        if (!confirm('حذف هذا الكارت من البوابة الموحدة؟')) return;
        upCardsState.splice(idx, 1);
        renderUpCardsEditor();
      };
      window.moveUpCard = function (idx, dir) {
        const next = idx + dir;
        if (next < 0 || next >= upCardsState.length) return;
        const tmp = upCardsState[idx];
        upCardsState[idx] = upCardsState[next];
        upCardsState[next] = tmp;
        renderUpCardsEditor();
      };

      function loadV38PortalConfigToUI() {
        const pCfg = (typeof currentSettings !== 'undefined' && currentSettings && currentSettings.portal_config) || {};
        const up = pCfg.unified_portal || {};
        const ap = pCfg.achievements_portal || {};
        const sp = pCfg.storage_policy || {};

        const setV = (id, v) => { const e = document.getElementById(id); if (e) e.value = v ?? ''; };
        const setC = (id, v) => { const e = document.getElementById(id); if (e) e.checked = !!v; };

        setV('up_header_title', up.header_title || 'البوابة الموحدة للخدمات الرقمية للطلاب');
        setV('up_header_subtitle', up.header_subtitle || 'منصة الخدمات الطلابية الإلكترونية الرسمية');
        setV('up_welcome_title', up.welcome_title || 'أهلاً بك في بوابة الخدمات الرقمية');
        setV('up_welcome_subtitle', up.welcome_subtitle || 'اختر الخدمة المطلوبة من البطاقات التالية للبدء فوراً بكل سهولة وأمان.');
        setV('up_announcement_text', up.announcement_text || '');
        setV('up_footer_text', up.footer_text || 'جميع الحقوق محفوظة — منظومة الخدمات الرقمية للطلاب');
        setC('up_announcement_active', up.announcement_active === true);
        setC('up_show_logos', up.show_logos !== false);
        setC('up_show_welcome', up.show_welcome !== false);
        setC('up_show_dark_toggle', up.show_dark_toggle !== false);
        setC('up_show_version', up.show_version !== false);
        setC('up_show_footer', up.show_footer !== false);

        upCardsState = (Array.isArray(up.cards) && up.cards.length) ? JSON.parse(JSON.stringify(up.cards)) : JSON.parse(JSON.stringify(DEFAULT_UP_CARDS));
        renderUpCardsEditor();

        setC('ap_open', ap.open !== false);
        setV('ap_title', ap.title || '🏆 بوابة توثيق البطولات والمسابقات والإنجازات');
        setV('ap_max_photos', ap.max_event_photos || 4);
        setV('ap_instruction', ap.instruction || 'جميع البيانات والصور المطلوبة إلزامية (ما عدا «الجهة المنظمة» اختياري). يُسمح بالتسجيل أكثر من مرة لنفس الطالب عند اختلاف البطولة أو المركز.');
        setV('ap_closed_message', ap.closed_message || '');

        setV('sp_threshold_pct', sp.threshold_pct || 75);
        setC('sp_monthly_auto', sp.monthly_auto !== false);
      }

      window.saveV38PortalConfig = async function () {
        if (typeof sb === 'undefined' || !sb) return;
        try {
          const { data: curRow } = await sb.from('school_settings').select('portal_config').eq('id', 1).maybeSingle();
          const merged = Object.assign({}, (curRow && curRow.portal_config) || {});
          merged.unified_portal = {
            header_title: document.getElementById('up_header_title')?.value.trim() || '',
            header_subtitle: document.getElementById('up_header_subtitle')?.value.trim() || '',
            welcome_title: document.getElementById('up_welcome_title')?.value.trim() || '',
            welcome_subtitle: document.getElementById('up_welcome_subtitle')?.value.trim() || '',
            announcement_text: document.getElementById('up_announcement_text')?.value.trim() || '',
            footer_text: document.getElementById('up_footer_text')?.value.trim() || '',
            announcement_active: !!document.getElementById('up_announcement_active')?.checked,
            show_logos: !!document.getElementById('up_show_logos')?.checked,
            show_welcome: !!document.getElementById('up_show_welcome')?.checked,
            show_dark_toggle: !!document.getElementById('up_show_dark_toggle')?.checked,
            show_version: !!document.getElementById('up_show_version')?.checked,
            show_footer: !!document.getElementById('up_show_footer')?.checked,
            cards: upCardsState
          };
          merged.achievements_portal = {
            open: !!document.getElementById('ap_open')?.checked,
            title: document.getElementById('ap_title')?.value.trim() || '',
            max_event_photos: Math.max(1, Math.min(6, Number(document.getElementById('ap_max_photos')?.value || 4))),
            instruction: document.getElementById('ap_instruction')?.value.trim() || '',
            closed_message: document.getElementById('ap_closed_message')?.value.trim() || ''
          };
          merged.storage_policy = {
            threshold_pct: Math.max(30, Math.min(95, Number(document.getElementById('sp_threshold_pct')?.value || 75))),
            monthly_auto: !!document.getElementById('sp_monthly_auto')?.checked
          };

          const { error } = await sb.from('school_settings').update({ portal_config: merged }).eq('id', 1);
          if (error) throw error;
          if (typeof currentSettings !== 'undefined' && currentSettings) currentSettings.portal_config = merged;
          if (typeof showToast === 'function') showToast('✅ تم حفظ إعدادات البوابة الموحدة والبطولات والسحابة بنجاح');
        } catch (err) {
          alert('تعذر حفظ الإعدادات: ' + (err.message || err));
        }
      };

      let _v38SettingsLoaded = false;
      setInterval(() => {
        if (!_v38SettingsLoaded && typeof currentSettings !== 'undefined' && currentSettings && currentSettings.school_name) {
          _v38SettingsLoaded = true;
          loadV38PortalConfigToUI();
        }
      }, 500);
      setTimeout(() => { if (!_v38SettingsLoaded) loadV38PortalConfigToUI(); }, 1200);
    })();

// ================= V.43.2: INSTANT TELEGRAM ADMIN NOTIFICATIONS UI =================
async function loadTelegramSettingsUI() {
  const badge = document.getElementById('tgStatusBadge');
  if (!badge || typeof sb === 'undefined' || !sb) return;
  try {
    const { data, error } = await sb.rpc('get_telegram_settings');
    if (error) {
      badge.textContent = 'يتطلب تشغيل SQL (Section 27)';
      badge.className = 'px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 text-[11px] font-extrabold';
      return;
    }
    if (data) {
      const chatInp = document.getElementById('tgChatIdInput');
      const cChk = document.getElementById('tgNotifyComplaintsChk');
      const aChk = document.getElementById('tgNotifyAchievementsChk');
      if (chatInp) chatInp.value = data.telegram_chat_id || '';
      if (cChk) cChk.checked = data.notify_complaints !== false;
      if (aChk) aChk.checked = data.notify_achievements !== false;
      if (data.has_token && data.telegram_chat_id) {
        badge.textContent = '✅ مُفعّل وجاهز';
        badge.className = 'px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-900 text-[11px] font-extrabold';
      } else {
        badge.textContent = 'غير مُعدّ بعد';
        badge.className = 'px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-[11px] font-extrabold';
      }
    }
  } catch (_) {}
}

window.saveTelegramSettingsUI = async function () {
  if (typeof sb === 'undefined' || !sb) return alert('غير متصل بـ Supabase');
  const token = (document.getElementById('tgBotTokenInput')?.value || '').trim();
  const chatId = (document.getElementById('tgChatIdInput')?.value || '').trim();
  const nC = Boolean(document.getElementById('tgNotifyComplaintsChk')?.checked);
  const nA = Boolean(document.getElementById('tgNotifyAchievementsChk')?.checked);
  try {
    const { error } = await sb.rpc('save_telegram_settings', {
      p_bot_token: token,
      p_chat_id: chatId,
      p_notify_complaints: nC,
      p_notify_achievements: nA
    });
    if (error) return alert('تعذر حفظ إعدادات تلجرام: ' + error.message);
    const tokInp = document.getElementById('tgBotTokenInput');
    if (tokInp) tokInp.value = '';
    await loadTelegramSettingsUI();
    if (typeof showToast === 'function') showToast('💾 تم حفظ إعدادات تلجرام بأمان ✓');
    else alert('تم حفظ إعدادات تلجرام بأمان ✓');
  } catch (err) {
    alert('خطأ: ' + (err.message || err));
  }
};

window.sendTelegramTestUI = async function () {
  if (typeof sb === 'undefined' || !sb) return alert('غير متصل بـ Supabase');
  try {
    if (typeof showToast === 'function') showToast('⏳ جارٍ إرسال رسالة الاختبار...');
    const { data, error } = await sb.functions.invoke('telegram-notify', { body: { type: 'test' } });
    if (error) return alert('تعذر استدعاء دالة telegram-notify: ' + error.message);
    if (data && data.ok) {
      if (typeof showToast === 'function') showToast('✅ وصلت رسالة الاختبار إلى تلجرام بنجاح!');
      else alert('✅ وصلت رسالة الاختبار إلى تلجرام بنجاح!');
    } else {
      alert('لم تُرسل الرسالة: ' + JSON.stringify(data || {}));
    }
  } catch (err) {
    alert('خطأ في الاختبار: ' + (err.message || err));
  }
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => setTimeout(loadTelegramSettingsUI, 1200));
} else {
  setTimeout(loadTelegramSettingsUI, 1200);
}
