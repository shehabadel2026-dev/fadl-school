// Unified Core Engine (V.46.0-01012027) — Shared by admin.html & settings.html
function escapeHtml(str) {
      return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    const ADMIN_ISSUE_OPTIONS = {
      'الاستمارة الإلكترونية': [
        'خطأ في البيانات الأساسية (الاسم / الرقم القومي / الديانة)',
        'تعديل الشعبة أو اللغة الثانية في الاستمارة',
        'مشكلة رفع أو مطابقة الصورة الشخصية 4×6',
        'تعذر حفظ أو اعتماد الاستمارة النهائية',
        'بعد تسجيل الدخول تظهر رسالة الحساب غير مستهدف',
        'استبدال البريد البديل',
        'مشكلة أخرى في الاستمارة الإلكترونية'
      ],
      'البريد المدرسي الموحد': [
        'تفعيل البريد المدرسي الموحد لأول مرة',
        'نسيان أو إعادة تعيين كلمة المرور',
        'الحساب غير نشط أو غير مرتبط بكود الطالب',
        'تعذر استلام كود التحقق على الهاتف أو البريد البديل',
        'ظهور رسالة خطأ عند الدخول على Office 365',
        'مشكلة أخرى في البريد المدرسي الموحد'
      ]
    };

    function parseComplaintMeta(desc) {
      const raw = desc || '';
      let extraPhone = '';
      let altEmail = '';
      let cleanDesc = raw;
      if (raw.includes('\n---\n')) {
        const [metaPart, ...rest] = raw.split('\n---\n');
        cleanDesc = rest.join('\n---\n').trim();
        metaPart.split('\n').forEach(line => {
          if (line.startsWith('رقم هاتف إضافي:')) extraPhone = line.replace('رقم هاتف إضافي:', '').trim();
          if (line.startsWith('البريد البديل:')) altEmail = line.replace('البريد البديل:', '').trim();
        });
      }
      return { extraPhone, altEmail, cleanDesc };
    }

    const DEMO_STORAGE_KEY = 'school_support_demo_complaints_v1';
    const DEMO_SETTINGS_KEY = 'school_support_demo_settings_v1';
    let sb = null;
    let isDemo = !window.isSupabaseConfigured();
    let currentAdminEmail = 'مسؤول الدعم الفني';
    let allComplaints = [];
    let selectedComplaintId = null;
    let gradeChartInstance = null;
    let serviceChartInstance = null;
    let dailyTrendChartInstance = null;
    let rawAllComplaints = [];

    const DEFAULT_QUICK_SOLUTIONS = [
      { label: 'إعادة تعيين كلمة المرور', text: 'تم إعادة تعيين كلمة مرور البريد المدرسي الموحد وإرسالها للطالب على الواتساب.', status: 'تم الحل' },
      { label: 'تعديل البيانات واعتماد الاستمارة', text: 'تم تعديل البيانات ومراجعتها مع شئون الطلاب وإتاحة الاستمارة للحفظ والطباعة.', status: 'تم الحل' },
      { label: 'معالجة ورفع الصورة 4×6', text: 'تم معالجة ورفع الصورة الشخصية 4×6 بنجاح واستكمال تسجيل الاستمارة.', status: 'تم الحل' },
      { label: 'تفعيل البريد الموحد', text: 'تم تفعيل حساب البريد المدرسي الموحد بنجاح وتجربة الدخول.', status: 'تم الحل' },
      { label: 'عمل الاستمارة وإرسالها واتساب', text: 'تم عمل الاستمارة الإلكترونية من خلال موقع الوزارة وإرسال الاستمارة على الواتساب لولي الأمر.', status: 'تم الحل' },
      {
        label: 'مطلوب استكمال بيانات الاستمارة',
        text: 'مطلوب:\n- صورة الطالب\n- عنوان السكن\n- قسم الشرطة التابع للسكن\n- رقمين تليفون\n- مهنة الأب\n- الشعبة\n- اللغة الثانية\n- سيتم عمل الاستمارة وإرسالها لكم',
        status: 'قيد المتابعة'
      }
    ];

    let currentSettings = {
      school_name: window.APP_CONFIG?.SCHOOL_NAME || 'منظومة متابعة الاستمارة الإلكترونية والبريد الموحد',
      education_admin: window.APP_CONFIG?.SCHOOL_SUBTITLE || 'إدارة الدعم الفني والتحول الرقمي',
      right_logo_url: null,
      left_logo_url: null,
      announcement_text: '',
      announcement_active: false,
      submissions_open: true,
      closed_message: 'تم إغلاق استقبال الشكاوى الجديدة مؤقتاً، ويمكنكم الاستمرار في الاستعلام عن الشكاوى السابقة.',
      email_domain: 'giza1.moe.edu.eg',
      quick_solutions: null
    };
    let selectedBulkIds = new Set();
    let attachmentRotations = {};
    let pendingLogos = { right: null, left: null };

    if (!isDemo) {
      sb = window.supabase.createClient(window.APP_CONFIG.SUPABASE_URL, window.APP_CONFIG.SUPABASE_ANON_KEY);
      sb.auth.getSession().then(({ data }) => {
        if (data?.session?.user) {
          onAdminAuthenticated(data.session.user.email);
        }
      });
    } else {
      document.getElementById('demoLoginWrap').classList.remove('hidden');
    }

    document.getElementById('loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (isDemo) return enterDemoMode();
      const email = document.getElementById('adminEmail').value.trim();
      const password = document.getElementById('adminPassword').value;
      const errEl = document.getElementById('loginError');
      errEl.classList.add('hidden');

      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) {
        errEl.textContent = 'بيانات الدخول غير صحيحة: ' + error.message;
        errEl.classList.remove('hidden');
        return;
      }
      onAdminAuthenticated(data.user.email);
    });

    function enterDemoMode() {
      isDemo = true;
      onAdminAuthenticated('معاينة محلية (Demo)');
    }

    function onAdminAuthenticated(email) {
      currentAdminEmail = email;
      document.getElementById('currentAdminLabel').textContent = email;
      document.getElementById('loginOverlay').classList.add('hidden');
      document.getElementById('appShell').classList.remove('hidden');
      loadSchoolSettings();
      loadComplaints();
      subscribeRealtime();
    }

    async function logoutAdmin() {
      if (sb) await sb.auth.signOut();
      location.reload();
    }

    function showToast(msg) {
      const t = document.getElementById('toast');
      t.textContent = msg;
      t.classList.remove('hidden');
      setTimeout(() => t.classList.add('hidden'), 5000);
    }

    function showView(name) {
      if (name === 'settings' && !isEffectiveDeveloper()) {
        showToast('إعدادات البرنامج مخصصة للمبرمج فقط 🔒');
        name = 'dashboard';
      }
      ['dashboard', 'complaints', 'new', 'reports', 'achievements', 'settings'].forEach(v => {
        const viewEl = document.getElementById(`view-${v}`);
        if (viewEl) viewEl.classList.toggle('hidden', v !== name);
      });
      document.querySelectorAll('[data-nav]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.nav === name);
      });
      if (name === 'complaints') { unreadNewCount = 0; updateUnreadBadgeUI(); }
      if (name === 'reports') renderOfficialReport();
      if (name === 'achievements' && typeof loadAchievementsAdmin === 'function') loadAchievementsAdmin();
    }

    /* ================= OFFICIAL PRINTABLE REPORTS ================= */
    function getReportFilteredComplaints() {
      const grade = document.getElementById('r_grade')?.value || '';
      const section = document.getElementById('r_section')?.value || '';
      const service = document.getElementById('r_service')?.value || '';
      const status = document.getElementById('r_status')?.value || '';
      const track = document.getElementById('r_track')?.value || '';
      const lang = document.getElementById('r_lang')?.value || '';
      const fromDate = document.getElementById('r_from')?.value || '';
      const toDate = document.getElementById('r_to')?.value || '';

      return allComplaints.filter(c => {
        if (grade && c.grade !== grade) return false;
        if (section && c.section !== section) return false;
        if (service && c.service_type !== service) return false;
        if (status && c.status !== status) return false;
        if (track && c.track !== track) return false;
        if (lang && c.second_language !== lang) return false;
        if (fromDate || toDate) {
          const dStr = new Date(c.created_at).toISOString().slice(0, 10);
          if (fromDate && dStr < fromDate) return false;
          if (toDate && dStr > toDate) return false;
        }
        return true;
      });
    }

    function renderOfficialReport() {
      const rows = getReportFilteredComplaints();
      const mode = document.getElementById('r_mode')?.value || 'both';

      // Sync branding to report header
      document.getElementById('repSchoolName').textContent = currentSettings.school_name || 'منظومة متابعة الاستمارة الإلكترونية والبريد الموحد';
      document.getElementById('repEduAdmin').textContent = currentSettings.education_admin || 'إدارة الدعم الفني والتحول الرقمي';
      document.getElementById('repPrintDate').textContent = new Date().toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' });
      document.getElementById('repRecordCount').textContent = rows.length;

      const rLogo = document.getElementById('repRightLogo');
      const lLogo = document.getElementById('repLeftLogo');
      if (currentSettings.right_logo_url) { rLogo.src = currentSettings.right_logo_url; rLogo.classList.remove('hidden'); } else { rLogo.classList.add('hidden'); }
      if (currentSettings.left_logo_url) { lLogo.src = currentSettings.left_logo_url; lLogo.classList.remove('hidden'); } else { lLogo.classList.add('hidden'); }

      // Active filter summary
      const scopeParts = [];
      const labels = [
        ['r_grade', 'الصف'],
        ['r_section', 'القسم'],
        ['r_service', 'الخدمة'],
        ['r_status', 'الحالة'],
        ['r_track', 'الشعبة'],
        ['r_lang', 'اللغة الثانية']
      ];
      labels.forEach(([id, lbl]) => {
        const val = document.getElementById(id)?.value;
        if (val) scopeParts.push(`${lbl}: ${val}`);
      });
      const fromD = document.getElementById('r_from')?.value;
      const toD = document.getElementById('r_to')?.value;
      if (fromD || toD) scopeParts.push(`الفترة: ${fromD || '...'} إلى ${toD || '...'}`);
      document.getElementById('repScopeBadge').textContent = scopeParts.length
        ? `نطاق التقرير: ${scopeParts.join('  |  ')}`
        : 'نطاق التقرير: شامل جميع الصفوف والأقسام والخدمات والحالات';

      // KPIs
      const total = rows.length;
      const open = rows.filter(c => c.status === 'مفتوحة').length;
      const prog = rows.filter(c => c.status === 'قيد المتابعة').length;
      const res = rows.filter(c => c.status === 'تم الحل').length;
      const rate = total ? Math.round((res / total) * 100) : 0;

      document.getElementById('repKpiTotal').textContent = total;
      document.getElementById('repKpiOpen').textContent = open;
      document.getElementById('repKpiProgress').textContent = prog;
      document.getElementById('repKpiResolved').textContent = `${res} (${rate}%)`;

      // Toggle summary vs detailed visibility
      document.getElementById('repSummaryTables').classList.toggle('hidden', mode === 'detailed');
      document.getElementById('repDetailedTableWrap').classList.toggle('hidden', mode === 'summary');

      // 1) Grade x Section x Status Matrix
      const grades = [...new Set(rows.map(c => c.grade))];
      const gradeBody = document.getElementById('repGradeMatrixBody');
      if (!grades.length) {
        gradeBody.innerHTML = '<tr><td colspan="7" class="border border-slate-300 py-4 text-slate-400">لا توجد بيانات مطابقة لهذا التصنيف</td></tr>';
      } else {
        let sumAr = 0, sumEn = 0, sumOp = 0, sumPr = 0, sumRe = 0;
        const rowsHtml = grades.map(g => {
          const list = rows.filter(c => c.grade === g);
          const ar = list.filter(c => c.section === 'عربي').length;
          const en = list.filter(c => c.section === 'لغات').length;
          const op = list.filter(c => c.status === 'مفتوحة').length;
          const pr = list.filter(c => c.status === 'قيد المتابعة').length;
          const re = list.filter(c => c.status === 'تم الحل').length;
          sumAr += ar; sumEn += en; sumOp += op; sumPr += pr; sumRe += re;
          return `
            <tr>
              <td class="border border-slate-300 py-1.5 px-2 text-right font-bold">${g}</td>
              <td class="border border-slate-300 py-1.5 px-2">${ar}</td>
              <td class="border border-slate-300 py-1.5 px-2">${en}</td>
              <td class="border border-slate-300 py-1.5 px-2 text-amber-700 font-bold">${op}</td>
              <td class="border border-slate-300 py-1.5 px-2 text-blue-700 font-bold">${pr}</td>
              <td class="border border-slate-300 py-1.5 px-2 text-emerald-700 font-bold">${re}</td>
              <td class="border border-slate-300 py-1.5 px-2 font-extrabold bg-slate-50">${list.length}</td>
            </tr>
          `;
        }).join('');
        gradeBody.innerHTML = rowsHtml + `
          <tr class="bg-slate-100 font-extrabold">
            <td class="border border-slate-300 py-2 px-2 text-right">الإجمالي الكلي</td>
            <td class="border border-slate-300 py-2 px-2">${sumAr}</td>
            <td class="border border-slate-300 py-2 px-2">${sumEn}</td>
            <td class="border border-slate-300 py-2 px-2">${sumOp}</td>
            <td class="border border-slate-300 py-2 px-2">${sumPr}</td>
            <td class="border border-slate-300 py-2 px-2">${sumRe}</td>
            <td class="border border-slate-300 py-2 px-2 bg-slate-200/80">${total}</td>
          </tr>
        `;
      }

      // 2) Service x Issue Matrix
      const issueMap = new Map();
      rows.forEach(c => {
        const key = `${c.service_type}|||${c.issue_type}`;
        if (!issueMap.has(key)) issueMap.set(key, { service: c.service_type, issue: c.issue_type, pending: 0, resolved: 0, total: 0 });
        const entry = issueMap.get(key);
        entry.total++;
        if (c.status === 'تم الحل') entry.resolved++; else entry.pending++;
      });
      const issueList = [...issueMap.values()].sort((a, b) => b.total - a.total);
      const issueBody = document.getElementById('repIssueMatrixBody');
      issueBody.innerHTML = issueList.length
        ? issueList.map(it => `
            <tr>
              <td class="border border-slate-300 py-1.5 px-2 text-right font-bold">${it.service}</td>
              <td class="border border-slate-300 py-1.5 px-2 text-right">${it.issue}</td>
              <td class="border border-slate-300 py-1.5 px-2 text-amber-700 font-bold">${it.pending}</td>
              <td class="border border-slate-300 py-1.5 px-2 text-emerald-700 font-bold">${it.resolved}</td>
              <td class="border border-slate-300 py-1.5 px-2 font-extrabold bg-slate-50">${it.total}</td>
            </tr>
          `).join('')
        : '<tr><td colspan="5" class="border border-slate-300 py-4 text-slate-400">لا توجد بيانات</td></tr>';

      // 3) Detailed Student Roster
      const detBody = document.getElementById('repDetailedBody');
      detBody.innerHTML = rows.length
        ? rows.map((c, idx) => `
            <tr>
              <td class="border border-slate-300 py-1.5 px-1.5 text-center font-bold">${idx + 1}</td>
              <td class="border border-slate-300 py-1.5 px-1.5 font-mono font-bold">${c.ticket_code}</td>
              <td class="border border-slate-300 py-1.5 px-2"><div class="font-bold">${c.student_name}</div><div class="font-mono text-[10px] text-slate-500">${c.national_id}</div></td>
              <td class="border border-slate-300 py-1.5 px-1.5">${c.grade} (${c.section})</td>
              <td class="border border-slate-300 py-1.5 px-1.5">${c.track || '-'} / ${c.second_language || '-'}</td>
              <td class="border border-slate-300 py-1.5 px-2"><div class="font-bold">${c.service_type}</div><div class="text-slate-600">${c.issue_type}</div></td>
              <td class="border border-slate-300 py-1.5 px-2">${c.resolution || '—'}</td>
              <td class="border border-slate-300 py-1.5 px-1.5 text-center font-bold">${c.status}</td>
            </tr>
          `).join('')
        : '<tr><td colspan="8" class="border border-slate-300 py-5 text-center text-slate-400">لا توجد شكاوى مطابقة للتصنيف المحدد</td></tr>';
    }

    function printOfficialReport() {
      renderOfficialReport();
      document.body.classList.add('printing-official-report');
      window.print();
      setTimeout(() => document.body.classList.remove('printing-official-report'), 500);
    }

    function exportReportToExcel() {
      const rows = getReportFilteredComplaints();
      if (!rows.length) return showToast('لا توجد بيانات مطابقة للتصنيف المحدد');
      const buf = buildExcelArrayBuffer(rows);
      const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `تقرير_مصنف_${new Date().toISOString().slice(0,10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }

    /* ================= SCHOOL BRANDING SETTINGS ================= */
    async function loadSchoolSettings() {
      try {
        if (sb) {
          const { data } = await sb.from('school_settings').select('*').eq('id', 1).maybeSingle();
          if (data) currentSettings = { ...currentSettings, ...data };
        } else {
          const saved = JSON.parse(localStorage.getItem(DEMO_SETTINGS_KEY) || 'null');
          if (saved) currentSettings = { ...currentSettings, ...saved };
        }
      } catch (_) {}

      document.getElementById('s_school_name').value = currentSettings.school_name || '';
      document.getElementById('s_education_admin').value = currentSettings.education_admin || '';
      if (document.getElementById('s_patron_name')) document.getElementById('s_patron_name').value = currentSettings.patron_name || 'الأستاذ الفاضل/ عادل فاروق خفاجي';
      if (document.getElementById('s_patron_title')) document.getElementById('s_patron_title').value = currentSettings.patron_title || 'المدير التنفيذي للمدارس';
      document.getElementById('sidebarSchoolName').textContent = currentSettings.school_name || 'منظومة متابعة الاستمارة';
      syncAdminPageTitle(currentSettings.school_name);
      const mobName = document.getElementById('mobSchoolName');
      if (mobName) mobName.textContent = currentSettings.school_name || 'لوحة الدعم الفني';
      document.getElementById('sidebarEduAdmin').textContent = currentSettings.education_admin || 'والبريد المدرسي الموحد';
      const annAct = document.getElementById('s_announcement_active');
      const annTxt = document.getElementById('s_announcement_text');
      const subOpen = document.getElementById('s_submissions_open');
      const closedMsg = document.getElementById('s_closed_message');
      const emailDom = document.getElementById('s_email_domain');
      if (annAct) annAct.checked = Boolean(currentSettings.announcement_active);
      if (annTxt) annTxt.value = currentSettings.announcement_text || '';
      if (subOpen) subOpen.checked = currentSettings.submissions_open !== false;
      if (closedMsg) closedMsg.value = currentSettings.closed_message || 'تم إغلاق استقبال الشكاوى الجديدة مؤقتاً، ويمكنكم الاستمرار في الاستعلام عن الشكاوى السابقة.';
      if (emailDom) emailDom.value = currentSettings.email_domain || 'giza1.moe.edu.eg';
      const dlEl = document.getElementById('s_deadline_at');
      if (dlEl) {
        if (currentSettings.deadline_at) {
          const d = new Date(currentSettings.deadline_at);
          if (!isNaN(d)) {
            const pad = n => String(n).padStart(2, '0');
            dlEl.value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
          }
        } else {
          dlEl.value = '';
        }
      }
      const rules = currentSettings.auto_assign_rules || {};
      const aAr = document.getElementById('s_assign_arabic');
      const aLa = document.getElementById('s_assign_languages');
      const aP3 = document.getElementById('s_assign_prep3');
      const aS3 = document.getElementById('s_assign_sec3');
      if (aAr) aAr.value = rules.arabic || '';
      if (aLa) aLa.value = rules.languages || '';
      if (aP3) aP3.value = rules.grades?.['الثالث الإعدادي'] || '';
      if (aS3) aS3.value = rules.grades?.['الثالث الثانوي'] || '';
      const sWa = document.getElementById('s_support_whatsapp');
      if (sWa) sWa.value = currentSettings.support_whatsapp || '';

      renderQuickSolutionChipsUI();
      renderSettingsQuickList();
      renderSettingsVideoList();
      renderSettingsFaqList();
      renderSettingsGuidelinesList();
      renderSettingsTroubleshooterList();
      const tsVisEl = document.getElementById('s_troubleshooter_visible');
      if (tsVisEl) tsVisEl.checked = currentSettings.troubleshooter_visible !== false;
      const abEl = document.getElementById('s_auto_balance_enabled');
      if (abEl) abEl.checked = Boolean(currentSettings.auto_balance_enabled);
      updateReadinessRosterBadge();
      loadPortalConfigToAdminUI();
      const faqVisEl = document.getElementById('s_faq_visible');
      if (faqVisEl) faqVisEl.checked = currentSettings.faq_visible !== false;
      const guideVisEl = document.getElementById('s_guidelines_visible');
      if (guideVisEl) guideVisEl.checked = currentSettings.guidelines_visible !== false;
      renderDashboardQuickLinks();
      renderSettingsDashLinksList();
      applyUserRoleUI();
      renderSettingsDevEmailsList();
      renderSettingsStaffList();
      const tnAct = document.getElementById('s_team_notice_active');
      const tnTxt = document.getElementById('s_team_notice_text');
      const mmAct = document.getElementById('s_maintenance_mode');
      const mmTxt = document.getElementById('s_maintenance_message');
      if (tnAct) tnAct.checked = Boolean(currentSettings.team_notice_active);
      if (tnTxt) tnTxt.value = currentSettings.team_notice_text || '';
      if (mmAct) mmAct.checked = Boolean(currentSettings.maintenance_mode);
      if (mmTxt) mmTxt.value = currentSettings.maintenance_message || 'جارٍ تحديث البوابة وإجراء صيانة سريعة، يرجى المحاولة بعد دقائق قليلة.';
      const whEl = document.getElementById('s_working_hours_text');
      const slaTxtEl = document.getElementById('s_expected_sla_text');
      const slaHrsEl = document.getElementById('s_sla_hours');
      const tagsEl = document.getElementById('s_custom_tags');
      if (whEl) whEl.value = currentSettings.working_hours_text || 'من الأحد إلى الخميس • 8:00 ص – 2:30 م';
      if (slaTxtEl) slaTxtEl.value = currentSettings.expected_sla_text || 'متوسط الرد خلال 24 ساعة عمل';
      if (slaHrsEl) slaHrsEl.value = currentSettings.sla_hours || 24;
      if (tagsEl) tagsEl.value = (Array.isArray(currentSettings.custom_tags) && currentSettings.custom_tags.length ? currentSettings.custom_tags : DEFAULT_ADMIN_TAGS).join('، ');
      const odLbl = document.getElementById('filterOverdueLabel');
      if (odLbl) odLbl.textContent = `متأخرة +${currentSettings.sla_hours || 24}س`;
      populateTagFilterOptions();
      renderInternalTeamNotice();
      updateLogoPreviewsUI();
      updateSettingsPreview();
    }

    function updateSettingsPreview() {
      document.getElementById('prevSchoolName').textContent = document.getElementById('s_school_name').value.trim() || 'اسم المدرسة';
      document.getElementById('prevEduAdmin').textContent = document.getElementById('s_education_admin').value.trim() || 'الإدارة التعليمية';
    }

    function updateLogoPreviewsUI() {
      const rUrl = pendingLogos.right?.dataUrl || currentSettings.right_logo_url;
      const lUrl = pendingLogos.left?.dataUrl || currentSettings.left_logo_url;

      const rThumb = document.getElementById('s_right_logo_thumb');
      const rPrev = document.getElementById('prevRightLogo');
      if (rUrl) {
        rThumb.src = rUrl; rThumb.classList.remove('hidden');
        rPrev.src = rUrl; rPrev.classList.remove('hidden');
      } else {
        rThumb.classList.add('hidden');
        rPrev.classList.add('hidden');
      }

      const lThumb = document.getElementById('s_left_logo_thumb');
      const lPrev = document.getElementById('prevLeftLogo');
      if (lUrl) {
        lThumb.src = lUrl; lThumb.classList.remove('hidden');
        lPrev.src = lUrl; lPrev.classList.remove('hidden');
      } else {
        lThumb.classList.add('hidden');
        lPrev.classList.add('hidden');
      }
    }

    function previewLogoFile(input, side) {
      const file = input.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = e => {
        pendingLogos[side] = { file, dataUrl: e.target.result };
        updateLogoPreviewsUI();
      };
      reader.readAsDataURL(file);
    }

    function clearLogo(side) {
      pendingLogos[side] = null;
      if (side === 'right') {
        currentSettings.right_logo_url = null;
        document.getElementById('s_right_logo_file').value = '';
      } else {
        currentSettings.left_logo_url = null;
        document.getElementById('s_left_logo_file').value = '';
      }
      updateLogoPreviewsUI();
    }

    async function uploadBrandingLogo(pending, side) {
      if (!pending?.file) return null;
      if (!sb) return pending.dataUrl;
      const ext = (pending.file.name.split('.').pop() || 'png').toLowerCase();
      const path = `logo_${side}_${Date.now()}.${ext}`;
      const { error } = await sb.storage
        .from('school-branding')
        .upload(path, pending.file, { contentType: pending.file.type || 'image/png', upsert: true });
      if (error) throw new Error('تعذر رفع الشعار: ' + error.message);
      const { data } = sb.storage.from('school-branding').getPublicUrl(path);
      return data.publicUrl;
    }

    document.getElementById('settingsForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('saveSettingsBtn');
      btn.disabled = true;
      btn.textContent = 'جارٍ الحفظ والمزامنة...';

      try {
        let right_logo_url = currentSettings.right_logo_url;
        let left_logo_url = currentSettings.left_logo_url;

        if (pendingLogos.right) right_logo_url = await uploadBrandingLogo(pendingLogos.right, 'right');
        if (pendingLogos.left) left_logo_url = await uploadBrandingLogo(pendingLogos.left, 'left');

        const updated = {
          id: 1,
          school_name: document.getElementById('s_school_name').value.trim(),
          education_admin: document.getElementById('s_education_admin').value.trim(),
          ...(document.getElementById('s_patron_name') ? { patron_name: (document.getElementById('s_patron_name').value || '').trim() || 'الأستاذ الفاضل/ عادل فاروق خفاجي' } : {}),
          ...(document.getElementById('s_patron_title') ? { patron_title: (document.getElementById('s_patron_title').value || '').trim() || 'المدير التنفيذي للمدارس' } : {}),
          right_logo_url,
          left_logo_url,
          announcement_active: Boolean(document.getElementById('s_announcement_active')?.checked),
          announcement_text: (document.getElementById('s_announcement_text')?.value || '').trim(),
          submissions_open: document.getElementById('s_submissions_open')?.checked !== false,
          closed_message: (document.getElementById('s_closed_message')?.value || '').trim(),
          email_domain: (document.getElementById('s_email_domain')?.value || 'giza1.moe.edu.eg').trim().replace(/^@/, ''),
          quick_solutions: getActiveQuickSolutions(),
          tutorial_videos: getTutorialVideosList(),
          faq_visible: document.getElementById('s_faq_visible')?.checked !== false,
          faq_items: getFaqItemsList(),
          guidelines_visible: document.getElementById('s_guidelines_visible')?.checked !== false,
          guidelines_items: getGuidelinesItemsList(),
          troubleshooter_visible: document.getElementById('s_troubleshooter_visible')?.checked !== false,
          troubleshooter_items: getTroubleshooterItemsList(),
          auto_balance_enabled: Boolean(document.getElementById('s_auto_balance_enabled')?.checked),
          dashboard_links: getDashboardLinksList(),
          developer_emails: getDeveloperEmailsList(),
          staff_profiles: getStaffProfilesList(),
          team_notice_active: Boolean(document.getElementById('s_team_notice_active')?.checked),
          team_notice_text: (document.getElementById('s_team_notice_text')?.value || '').trim(),
          maintenance_mode: Boolean(document.getElementById('s_maintenance_mode')?.checked),
          maintenance_message: (document.getElementById('s_maintenance_message')?.value || '').trim(),
          deadline_at: document.getElementById('s_deadline_at')?.value ? new Date(document.getElementById('s_deadline_at').value).toISOString() : null,
          support_whatsapp: (document.getElementById('s_support_whatsapp')?.value || '').trim(),
          working_hours_text: (document.getElementById('s_working_hours_text')?.value || '').trim(),
          expected_sla_text: (document.getElementById('s_expected_sla_text')?.value || '').trim(),
          sla_hours: Math.max(1, parseInt(document.getElementById('s_sla_hours')?.value || '24', 10) || 24),
          custom_tags: (document.getElementById('s_custom_tags')?.value || '').split(/[،,]/).map(s => s.trim()).filter(Boolean),
          auto_assign_rules: {
            arabic: (document.getElementById('s_assign_arabic')?.value || '').trim(),
            languages: (document.getElementById('s_assign_languages')?.value || '').trim(),
            grades: {
              'الثالث الإعدادي': (document.getElementById('s_assign_prep3')?.value || '').trim(),
              'الثالث الثانوي': (document.getElementById('s_assign_sec3')?.value || '').trim()
            }
          },
          updated_at: new Date().toISOString()
        };

        if (sb) {
          const { error } = await sb.from('school_settings').upsert(updated, { onConflict: 'id' });
          if (error) throw new Error(error.message);
        } else {
          localStorage.setItem(DEMO_SETTINGS_KEY, JSON.stringify(updated));
        }

        currentSettings = updated;
        pendingLogos = { right: null, left: null };
        document.getElementById('sidebarSchoolName').textContent = updated.school_name;
        const mobNameSave = document.getElementById('mobSchoolName');
        if (mobNameSave) mobNameSave.textContent = updated.school_name || 'لوحة التحكم';
        syncAdminPageTitle(updated.school_name);
        document.getElementById('sidebarEduAdmin').textContent = updated.education_admin;
        showToast('تم حفظ هوية وشعارات المدرسة وتطبيقها على بوابة الطالب والتقارير بنجاح');
      } catch (err) {
        showToast('حدث خطأ أثناء الحفظ: ' + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = 'حفظ وتطبيق الهوية على بوابة الطالب';
      }
    });

    /* ================= PROTECTED ARCHIVE & RESET ================= */
    function openResetModal() {
      document.getElementById('resetConfirmCheck').checked = false;
      document.getElementById('resetConfirmWord').value = '';
      document.getElementById('executeResetBtn').disabled = true;
      document.getElementById('resetProgressWrap').classList.add('hidden');
      document.getElementById('resetErrorBox').classList.add('hidden');
      document.getElementById('resetModal').classList.remove('hidden');
    }

    function closeResetModal() {
      document.getElementById('resetModal').classList.add('hidden');
    }

    function validateResetConfirmation() {
      const checked = document.getElementById('resetConfirmCheck').checked;
      const word = document.getElementById('resetConfirmWord').value.trim();
      document.getElementById('executeResetBtn').disabled = !(checked && word === 'تصفير');
    }

    function setResetProgress(percent, text) {
      document.getElementById('resetProgressWrap').classList.remove('hidden');
      document.getElementById('resetProgressBar').style.width = `${percent}%`;
      document.getElementById('resetProgressText').textContent = text;
    }

    function buildExcelArrayBuffer(rows) {
      const sheetData = rows.map(c => {
        const meta = parseComplaintMeta(c.issue_description);
        return {
          'رقم الشكوى': c.ticket_code,
          'اسم الطالب': c.student_name,
          'الرقم القومي': c.national_id,
          'كود الطالب': c.student_code,
          'الصف الدراسي': c.grade,
          'القسم': c.section,
          'الشعبة': c.track || '-',
          'اللغة الثانية': c.second_language,
          'العنوان الحالي': c.current_address || '-',
          'قسم الشرطة': c.police_station || '-',
          'مهنة ولي الأمر': c.guardian_job || '-',
          'الواتساب': c.whatsapp,
          'رقم هاتف إضافي': meta.extraPhone || '-',
          'البريد البديل': meta.altEmail || '-',
          'الخدمة': c.service_type,
          'نوع المشكلة': c.issue_type,
          'وصف المشكلة': meta.cleanDesc,
          'الحالة': c.status,
          'الحل المتخذ': c.resolution || '',
          'المسؤول المتابع': c.assigned_to || '',
          'تاريخ التسجيل': new Date(c.created_at).toLocaleString('ar-EG')
        };
      });

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(sheetData.length ? sheetData : [{ 'ملاحظة': 'لا توجد شكاوى مسجلة وقت الأرشفة' }]);
      ws['!views'] = [{ RTL: true }];
      XLSX.utils.book_append_sheet(wb, ws, 'سجل الشكاوى');
      return XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    }

    function dataUrlToBlob(dataUrl) {
      const [meta, b64] = dataUrl.split(',');
      const mime = (meta.match(/:(.*?);/) || [])[1] || 'image/jpeg';
      const bin = atob(b64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return new Blob([arr], { type: mime });
    }

    async function fetchAttachmentBlob(path) {
      if (!path || path === 'manual_entry') return null;
      if (path.startsWith('data:image')) return dataUrlToBlob(path);
      if (!sb) return null;
      const { data, error } = await sb.storage.from(window.APP_CONFIG.STORAGE_BUCKET).download(path);
      if (error) return null;
      return data;
    }

    async function executeArchiveAndReset() {
      const execBtn = document.getElementById('executeResetBtn');
      const cancelBtn = document.getElementById('resetCancelBtn');
      const closeBtn = document.getElementById('resetCloseBtn');
      const errBox = document.getElementById('resetErrorBox');

      execBtn.disabled = true;
      cancelBtn.disabled = true;
      closeBtn.disabled = true;
      errBox.classList.add('hidden');

      try {
        setResetProgress(10, '1/4: جارٍ تجهيز سجل الشكاوى وملف Excel الشامل...');
        let rows = allComplaints;
        if (sb) {
          rows = await fetchAllComplaintsFromSupabase();
        }

        const zip = new JSZip();
        const dateStamp = new Date().toISOString().slice(0, 10);
        const excelBuf = buildExcelArrayBuffer(rows);
        zip.file(`سجل_الشكاوى_${dateStamp}.xlsx`, excelBuf);

        const imageTasks = [];
        const storagePathsToDelete = new Set();

        for (const c of rows) {
          const safePrefix = `${c.ticket_code}_${c.student_code || c.national_id}`;
          if (c.id_card_path && c.id_card_path !== 'manual_entry') {
            imageTasks.push({ path: c.id_card_path, zipName: `images/id_cards/${safePrefix}_ID.jpg` });
            if (!c.id_card_path.startsWith('data:')) storagePathsToDelete.add(c.id_card_path);
          }
          if (c.photo_4x6_path) {
            imageTasks.push({ path: c.photo_4x6_path, zipName: `images/photos_4x6/${safePrefix}_4x6.jpg` });
            if (!c.photo_4x6_path.startsWith('data:')) storagePathsToDelete.add(c.photo_4x6_path);
          }
          if (c.error_screenshot_path) {
            imageTasks.push({ path: c.error_screenshot_path, zipName: `images/error_screenshots/${safePrefix}_Error.jpg` });
            if (!c.error_screenshot_path.startsWith('data:')) storagePathsToDelete.add(c.error_screenshot_path);
          }
        }

        for (let i = 0; i < imageTasks.length; i++) {
          const t = imageTasks[i];
          const pct = 15 + Math.round(((i + 1) / Math.max(imageTasks.length, 1)) * 45);
          setResetProgress(pct, `2/4: جارٍ تحميل وتجميع صور الطلاب (${i + 1} من ${imageTasks.length})...`);
          const blob = await fetchAttachmentBlob(t.path);
          if (blob) zip.file(t.zipName, blob);
        }

        setResetProgress(68, '3/4: جارٍ ضغط وحفظ ملف الأرشيف الكامل على جهازك...');
        const archiveBlob = await zip.generateAsync({ type: 'blob' });
        const downloadUrl = URL.createObjectURL(archiveBlob);
        const a = document.createElement('a');
        a.href = downloadUrl;
        a.download = `ارشيف_الاستمارة_والبريد_${dateStamp}.zip`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(downloadUrl), 15000);

        await new Promise(r => setTimeout(r, 800));

        setResetProgress(82, '4/4: جارٍ حذف الشكاوى والصور القديمة وتنظيف الذاكرة...');
        if (sb) {
          for (const folder of ['id_cards', 'photos_4x6', 'error_screenshots']) {
            const { data: listed } = await sb.storage.from(window.APP_CONFIG.STORAGE_BUCKET).list(folder, { limit: 1000 });
            if (listed?.length) {
              listed.forEach(f => {
                if (f.name) storagePathsToDelete.add(`${folder}/${f.name}`);
              });
            }
          }

          const pathsArr = [...storagePathsToDelete];
          for (let i = 0; i < pathsArr.length; i += 100) {
            const batch = pathsArr.slice(i, i + 100);
            await sb.storage.from(window.APP_CONFIG.STORAGE_BUCKET).remove(batch);
          }

          const { error: delErr } = await sb.from('complaints').delete().neq('ticket_code', '');
          if (delErr) throw new Error('تم تحميل الأرشيف بنجاح، لكن تعذر حذف بعض الشكاوى: ' + delErr.message);
        }

        localStorage.removeItem(DEMO_STORAGE_KEY);
        sessionStorage.clear();
        allComplaints = [];
        if (gradeChartInstance) { gradeChartInstance.destroy(); gradeChartInstance = null; }
        if (serviceChartInstance) { serviceChartInstance.destroy(); serviceChartInstance = null; }

        setResetProgress(100, 'تم تحميل الأرشيف وتصفير البرنامج وتنظيف الذاكرة بنجاح ✓');
        setTimeout(() => {
          closeResetModal();
          loadComplaints();
          showView('dashboard');
          showToast('تم حفظ الأرشيف الكامل على جهازك وتصفير البرنامج بنجاح للعام الجديد');
        }, 1200);
      } catch (err) {
        errBox.textContent = 'توقف التصفير لحماية البيانات: ' + (err.message || 'خطأ غير متوقع');
        errBox.classList.remove('hidden');
      } finally {
        cancelBtn.disabled = false;
        closeBtn.disabled = false;
      }
    }

    /* ================= COMPLAINTS LOGIC ================= */
    function populateManualIssues() {
      const service = document.getElementById('m_service').value;
      const sel = document.getElementById('m_issue');
      const list = ADMIN_ISSUE_OPTIONS[service] || [];
      sel.innerHTML = '<option value="">اختر نوع المشكلة *</option>' +
        list.map(item => `<option value="${item}">${item}</option>`).join('');
      toggleManualAltEmail();
    }

    function toggleManualAltEmail() {
      // البريد الإلكتروني البديل ظاهر وإجباري دائماً
    }

    function toggleManualFormOnlyFields() {
      const isForm = document.getElementById('m_service').value === 'الاستمارة الإلكترونية';
      const wrap = document.getElementById('m_formOnlyFields');
      wrap.classList.toggle('hidden', !isForm);
      ['m_address', 'm_police', 'm_job'].forEach(id => {
        const el = document.getElementById(id);
        el.required = isForm;
        if (!isForm) el.value = '';
      });
      populateManualIssues();
    }

    let soundEnabled = localStorage.getItem('school_sound_alert') !== 'off';
    let unreadNewCount = 0;
    let BASE_PAGE_TITLE = 'لوحة تحكم';
    function syncAdminPageTitle(schoolName) {
      const clean = (schoolName || '').trim();
      BASE_PAGE_TITLE = clean ? `لوحة تحكم ${clean}` : 'لوحة تحكم';
      document.title = unreadNewCount > 0 ? `(${unreadNewCount}) ${BASE_PAGE_TITLE}` : BASE_PAGE_TITLE;
    }

    function updateSoundButtonUI() {
      const btn = document.getElementById('soundToggleBtn');
      if (btn) btn.textContent = soundEnabled ? '🔔 التنبيه الصوتي: مفعل' : '🔕 التنبيه الصوتي: صامت';
    }

    function toggleSoundAlert() {
      soundEnabled = !soundEnabled;
      localStorage.setItem('school_sound_alert', soundEnabled ? 'on' : 'off');
      updateSoundButtonUI();
      if (soundEnabled) playNotificationChime();
    }

    function playNotificationChime() {
      if (!soundEnabled) return;
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const now = ctx.currentTime;
        [880, 1174.66].forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + i * 0.14);
          gain.gain.setValueAtTime(0.001, now + i * 0.14);
          gain.gain.exponentialRampToValueAtTime(0.18, now + i * 0.14 + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.14 + 0.28);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + i * 0.14);
          osc.stop(now + i * 0.14 + 0.3);
        });
      } catch (_) {}
    }

    function updateUnreadBadgeUI() {
      const badge = document.getElementById('unreadNavBadge');
      if (badge) {
        badge.textContent = unreadNewCount;
        badge.classList.toggle('hidden', unreadNewCount === 0);
      }
      document.title = unreadNewCount > 0 ? `(${unreadNewCount}) ${BASE_PAGE_TITLE}` : BASE_PAGE_TITLE;
    }

    function isComplaintOverdue(c) {
      if (!c || c.status === 'تم الحل' || !c.created_at) return false;
      const hrs = Number(currentSettings?.sla_hours) || 24;
      return (Date.now() - new Date(c.created_at).getTime()) > hrs * 60 * 60 * 1000;
    }

    function openOverdueComplaints() {
      showView('complaints');
      const cb = document.getElementById('filterOverdue');
      if (cb) { cb.checked = true; renderComplaintsTable(); }
    }

    function populateIssueFilterOptions() {
      const sel = document.getElementById('filterIssue');
      if (!sel) return;
      const prev = sel.value;
      const defaults = [
        ...(ADMIN_ISSUE_OPTIONS['الاستمارة الإلكترونية'] || []),
        ...(ADMIN_ISSUE_OPTIONS['البريد المدرسي الموحد'] || [])
      ];
      const existing = allComplaints.map(c => c.issue_type).filter(Boolean);
      const uniqueIssues = [...new Set([...defaults, ...existing])];
      sel.innerHTML = '<option value="">نوع المشكلة: الكل</option>' +
        uniqueIssues.map(it => `<option value="${it}">${it}</option>`).join('');
      if (uniqueIssues.includes(prev)) sel.value = prev;
    }

    function rotateAttachmentPreview(idx, rawPath) {
      const deg = ((attachmentRotations[rawPath] || 0) + 90) % 360;
      attachmentRotations[rawPath] = deg;
      const imgEl = document.getElementById(`attPreviewImg_${idx}`);
      if (imgEl) imgEl.style.transform = `rotate(${deg}deg)`;
    }

    async function processMinistryPhotoBlob(storagePath, rotationDeg = 0) {
      const blob = await fetchAttachmentBlob(storagePath);
      if (!blob) throw new Error('تعذر تحميل الصورة الأصلية من الخادم.');
      const objUrl = URL.createObjectURL(blob);
      const img = await new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error('تعذر قراءة الصورة.'));
        im.src = objUrl;
      });
      URL.revokeObjectURL(objUrl);

      // Step 1: apply rotation onto an intermediate canvas if needed
      let srcCanvas = img;
      let srcW = img.width;
      let srcH = img.height;
      if (rotationDeg % 360 !== 0) {
        const rotCanvas = document.createElement('canvas');
        const swap = rotationDeg === 90 || rotationDeg === 270;
        rotCanvas.width = swap ? img.height : img.width;
        rotCanvas.height = swap ? img.width : img.height;
        const rCtx = rotCanvas.getContext('2d');
        rCtx.fillStyle = '#FFFFFF';
        rCtx.fillRect(0, 0, rotCanvas.width, rotCanvas.height);
        rCtx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
        rCtx.rotate((rotationDeg * Math.PI) / 180);
        rCtx.drawImage(img, -img.width / 2, -img.height / 2);
        srcCanvas = rotCanvas;
        srcW = rotCanvas.width;
        srcH = rotCanvas.height;
      }

      // Step 2: EMIS 4x6 portrait ratio (250 x 300 px) with head-safe crop
      const targetW = 250;
      const targetH = 300;
      const targetRatio = targetW / targetH;
      const srcRatio = srcW / srcH;
      let sx = 0, sy = 0, sw = srcW, sh = srcH;
      if (srcRatio > targetRatio) {
        sw = srcH * targetRatio;
        sx = (srcW - sw) / 2;
      } else {
        sh = srcW / targetRatio;
        sy = Math.max(0, (srcH - sh) * 0.2);
      }

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, targetW, targetH);

      let quality = 0.90;
      let outBlob = null;
      while (quality >= 0.45) {
        outBlob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', quality));
        if (outBlob && outBlob.size <= 95 * 1024) break;
        quality -= 0.08;
      }
      if (!outBlob) throw new Error('تعذر معالجة الصورة.');
      return outBlob;
    }

    async function downloadMinistryPhoto4x6(storagePath, nationalId) {
      try {
        showToast('جارٍ تجهيز صورة 4×6 بمقاس موقع الوزارة (250×300 / أقل من 100KB)...');
        const rot = attachmentRotations[storagePath] || 0;
        const outBlob = await processMinistryPhotoBlob(storagePath, rot);
        const dlUrl = URL.createObjectURL(outBlob);
        const a = document.createElement('a');
        a.href = dlUrl;
        a.download = `${nationalId || 'student'}_4x6_EMIS.jpg`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(dlUrl), 10000);
        showToast(`تم تجهيز وتحميل الصورة بنجاح (${Math.round(outBlob.size / 1024)} KB — 250×300) ✓`);
      } catch (err) {
        showToast('تعذر تجهيز الصورة: ' + (err.message || 'خطأ غير متوقع'));
      }
    }

    async function downloadFilteredMinistryPhotosZip() {
      const rows = getFilteredComplaints().filter(c => c.photo_4x6_path);
      if (!rows.length) return showToast('لا توجد صور 4×6 مرفقة في النتائج المفلترة الحالية');
      const btn = document.getElementById('batchPhotoZipBtn');
      btn.disabled = true;
      btn.textContent = `جارٍ تجهيز ${rows.length} صورة...`;
      try {
        const zip = new JSZip();
        let okCount = 0;
        for (let i = 0; i < rows.length; i++) {
          const c = rows[i];
          btn.textContent = `تجهيز (${i + 1} / ${rows.length})...`;
          try {
            const blob = await processMinistryPhotoBlob(c.photo_4x6_path, 0);
            zip.file(`${c.national_id}_${c.student_code || 'student'}.jpg`, blob);
            okCount++;
          } catch (_) {}
        }
        if (!okCount) throw new Error('لم يتمكن النظام من تحميل أي صورة.');
        const zipBlob = await zip.generateAsync({ type: 'blob' });
        const url = URL.createObjectURL(zipBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `صور_4x6_موقع_الوزارة_${new Date().toISOString().slice(0,10)}.zip`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 12000);
        showToast(`تم تجهيز وتحميل ${okCount} صورة 4×6 جاهزة لموقع الوزارة ✓`);
      } catch (err) {
        showToast('تعذر تجهيز الحزمة: ' + (err.message || 'خطأ غير متوقع'));
      } finally {
        btn.disabled = false;
        btn.textContent = 'تحميل صور 4×6 للمفلتر (ZIP) ⬇';
      }
    }

    function subscribeRealtime() {
      if (!sb) return;
      sb.channel('complaints-live')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'complaints' }, (payload) => {
          if (payload.eventType === 'INSERT') {
            unreadNewCount++;
            updateUnreadBadgeUI();
            playNotificationChime();
            showToast(`🔔 شكوى جديدة وصلت: ${payload.new.student_name} (${payload.new.ticket_code})`);
            fireDesktopNotification('شكوى جديدة وصلت', `${payload.new.student_name} — ${payload.new.ticket_code}`);
          } else if (payload.eventType === 'UPDATE' && payload.new?.status === 'مفتوحة' && payload.old?.status === 'قيد المتابعة') {
            unreadNewCount++;
            updateUnreadBadgeUI();
            playNotificationChime();
            showToast(`🔔 استكمال بيانات من الطالب: ${payload.new.student_name} (${payload.new.ticket_code})`);
            fireDesktopNotification('استكمال بيانات من طالب', `${payload.new.student_name} — ${payload.new.ticket_code}`);
          }
          loadComplaints();
        })
        .subscribe();

      // V.40: Live Realtime for student_achievements
      sb.channel('achievements-live')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'student_achievements' }, (payload) => {
          if (payload.eventType === 'INSERT' && payload.new) {
            playNotificationChime();
            showToast(`🏆 إنجاز جديد وصل: ${payload.new.student_name} — ${payload.new.championship_name}`);
            fireDesktopNotification('إنجاز طلابي جديد', `${payload.new.student_name} — ${payload.new.championship_name}`);
          }
          if (typeof window.loadAchievementsAdmin === 'function') window.loadAchievementsAdmin(false);
          if (typeof window.refreshLiveCloudStorage === 'function') window.refreshLiveCloudStorage(false);
        })
        .subscribe();
    }

    async function fetchAllComplaintsFromSupabase() {
      const pageSize = 1000;
      let from = 0;
      let allRows = [];
      while (true) {
        const { data, error } = await sb
          .from('complaints')
          .select('*')
          .order('created_at', { ascending: false })
          .range(from, from + pageSize - 1);
        if (error) throw error;
        if (!data || !data.length) break;
        allRows = allRows.concat(data);
        if (data.length < pageSize) break;
        from += pageSize;
      }
      return allRows;
    }

    async function loadComplaints() {
      if (sb) {
        try {
          rawAllComplaints = await fetchAllComplaintsFromSupabase();
        } catch (err) {
          return showToast('خطأ في تحميل الشكاوى: ' + (err.message || err));
        }
      } else {
        rawAllComplaints = JSON.parse(localStorage.getItem(DEMO_STORAGE_KEY) || '[]');
      }
      allComplaints = applyStaffSectionScope(rawAllComplaints);
      populateIssueFilterOptions();
      populateAssigneeFilterOptions();
      updateKPIs();
      renderBottleneckAnalytics();
      renderCharts();
      renderLatestTable();
      renderTeamPerformance();
      renderResponseSpeedAnalytics();
      renderGlobalActivityFeed();
      renderSavedQuickViewsBar();
      renderV21DailyHero();
      renderComplaintsTable();
      renderOfficialReport();
      updateWallboardData();
    }

    function updateKPIs() {
      const total = allComplaints.length;
      const open = allComplaints.filter(c => c.status === 'مفتوحة').length;
      const prog = allComplaints.filter(c => c.status === 'قيد المتابعة').length;
      const res = allComplaints.filter(c => c.status === 'تم الحل').length;
      const rate = total ? Math.round((res / total) * 100) : 0;

      document.getElementById('kpiTotal').textContent = total;
      document.getElementById('kpiOpen').textContent = open;
      document.getElementById('kpiProgress').textContent = prog;
      document.getElementById('kpiResolved').textContent = res;
      document.getElementById('kpiRate').textContent = `${rate}%`;
      const urgentCount = allComplaints.filter(c => c.is_urgent && c.status !== 'تم الحل').length;
      const uBtn = document.getElementById('kpiUrgentBtn');
      const uCnt = document.getElementById('kpiUrgentCount');
      if (uBtn && uCnt) {
        uCnt.textContent = urgentCount;
        uBtn.classList.toggle('hidden', urgentCount === 0);
      }
      const overdueCount = allComplaints.filter(isComplaintOverdue).length;
      const ovBtn = document.getElementById('kpiOverdueBtn');
      const ovSpan = document.getElementById('kpiOverdueCount');
      if (ovBtn && ovSpan) {
        ovSpan.textContent = overdueCount;
        ovBtn.classList.toggle('hidden', overdueCount === 0);
      }
    }

    function renderCharts() {
      const grades = [...new Set(allComplaints.map(c => c.grade))];
      const arabicCounts = grades.map(g => allComplaints.filter(c => c.grade === g && c.section === 'عربي').length);
      const langCounts = grades.map(g => allComplaints.filter(c => c.grade === g && c.section === 'لغات').length);

      if (gradeChartInstance) gradeChartInstance.destroy();
      gradeChartInstance = new Chart(document.getElementById('gradeChart'), {
        type: 'bar',
        data: {
          labels: grades.length ? grades : ['لا توجد بيانات'],
          datasets: [
            { label: 'عربي', data: grades.length ? arabicCounts : [0], backgroundColor: '#0F766E', borderRadius: 6 },
            { label: 'لغات', data: grades.length ? langCounts : [0], backgroundColor: '#F59E0B', borderRadius: 6 }
          ]
        },
        options: getChartThemeOptions('bar')
      });

      const formCount = allComplaints.filter(c => c.service_type === 'الاستمارة الإلكترونية').length;
      const mailCount = allComplaints.filter(c => c.service_type === 'البريد المدرسي الموحد').length;

      if (serviceChartInstance) serviceChartInstance.destroy();
      serviceChartInstance = new Chart(document.getElementById('serviceChart'), {
        type: 'doughnut',
        data: {
          labels: ['الاستمارة الإلكترونية', 'البريد المدرسي الموحد'],
          datasets: [{ data: [formCount, mailCount], backgroundColor: ['#0F766E', '#3B82F6'] }]
        },
        options: getChartThemeOptions('doughnut')
      });
    }

    function statusBadge(status) {
      if (status === 'تم الحل') return '<span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">تم الحل</span>';
      if (status === 'قيد المتابعة') return '<span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-800">قيد المتابعة</span>';
      return '<span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800">انتظار</span>';
    }

    function sectionBadge(sec) {
      return sec === 'لغات'
        ? '<span class="px-2 py-0.5 rounded-md text-xs font-bold bg-amber-100 text-amber-800">لغات</span>'
        : '<span class="px-2 py-0.5 rounded-md text-xs font-bold bg-teal-100 text-teal-800">عربي</span>';
    }

    function renderLatestTable() {
      const tbody = document.getElementById('latestTableBody');
      const rows = allComplaints.filter(c => c.status !== 'تم الحل').slice(0, 30);
      if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="py-6 text-center text-slate-400">لا توجد شكاوى مسجلة بعد</td></tr>';
        return;
      }
      tbody.innerHTML = rows.map(c => {
        const overdue = isComplaintOverdue(c);
        return `
        <tr class="${overdue ? 'bg-rose-50/50 hover:bg-rose-50' : 'hover:bg-slate-50'}">
          <td class="py-2.5 px-3 font-mono font-bold text-teal-800">${c.ticket_code}</td>
          <td class="py-2.5 px-3 font-bold text-slate-800">${c.student_name}${overdue ? ' <span class="mr-1 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-extrabold">متأخرة +24س</span>' : ''}</td>
          <td class="py-2.5 px-3 text-slate-600">${c.grade}</td>
          <td class="py-2.5 px-3">${sectionBadge(c.section)}</td>
          <td class="py-2.5 px-3 text-slate-600">${c.service_type} — ${c.issue_type}</td>
          <td class="py-2.5 px-3">${statusBadge(c.status)}</td>
          <td class="py-2.5 px-3"><button onclick="openDetailModal('${c.id}')" class="text-xs font-bold text-teal-700 hover:underline">متابعة</button></td>
        </tr>
      `;
      }).join('');
    }

    function getFilteredComplaints() {
      const q = (document.getElementById('filterSearch')?.value || '').trim().toLowerCase();
      const grade = document.getElementById('filterGrade')?.value || '';
      const section = document.getElementById('filterSection')?.value || '';
      const service = document.getElementById('filterService')?.value || '';
      const status = document.getElementById('filterStatus')?.value || '';
      const issue = document.getElementById('filterIssue')?.value || '';
      const onlyOverdue = document.getElementById('filterOverdue')?.checked || false;
      const onlyUrgent = document.getElementById('filterUrgent')?.checked || false;
      const onlySupplemented = document.getElementById('filterSupplemented')?.checked || false;
      const filterTag = document.getElementById('filterTag')?.value || '';
      const activeTab = window.complaintsViewTab || 'active';

      return allComplaints.filter(c => {
        // V.44.10: Strict tab separation — 'تم الحل' never appears unless user opens 'أرشيف الحل'
        if (activeTab === 'resolved') {
          if (c.status !== 'تم الحل') return false;
        } else {
          if (c.status === 'تم الحل') return false;
        }
        if (grade && c.grade !== grade) return false;
        if (section && c.section !== section) return false;
        if (service && c.service_type !== service) return false;
        if (status && c.status !== status) return false;
        if (issue && c.issue_type !== issue) return false;
        if (onlyOverdue && !isComplaintOverdue(c)) return false;
        if (onlyUrgent && !c.is_urgent) return false;
        if (onlySupplemented && !isRecentlySupplemented(c)) return false;
        if (filterTag && !(Array.isArray(c.tags) && c.tags.includes(filterTag))) return false;

        const dateRange = document.getElementById('filterDateRange')?.value || '';
        if (dateRange && c.created_at) {
          const created = new Date(c.created_at);
          const now = new Date();
          if (dateRange === 'today') {
            if (created.toISOString().slice(0, 10) !== now.toISOString().slice(0, 10)) return false;
          } else if (dateRange === '7d') {
            if ((now - created) > 7 * 24 * 60 * 60 * 1000) return false;
          } else if (dateRange === '30d') {
            if ((now - created) > 30 * 24 * 60 * 60 * 1000) return false;
          }
        }

        const assignee = document.getElementById('filterAssignee')?.value || '';
        if (assignee && (c.assigned_to || 'غير محدد') !== assignee) return false;

        if (q) {
          const meta = parseComplaintMeta(c.issue_description);
          const hay = `${c.student_name} ${c.national_id} ${c.student_code} ${c.ticket_code} ${c.whatsapp} ${meta.extraPhone} ${meta.altEmail} ${c.assigned_to || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    }

    function updateComplaintsTabUI() {
      const resolvedCnt = allComplaints.filter(c => c.status === 'تم الحل').length;
      const activeCnt = allComplaints.length - resolvedCnt;
      const acEl = document.getElementById('cmpTabActiveCount');
      const rcEl = document.getElementById('cmpTabResolvedCount');
      if (acEl) acEl.textContent = activeCnt;
      if (rcEl) rcEl.textContent = resolvedCnt;

      const isRes = (window.complaintsViewTab || 'active') === 'resolved';
      const bAct = document.getElementById('cmpTabBtn_active');
      const bRes = document.getElementById('cmpTabBtn_resolved');
      if (bAct) {
        bAct.className = !isRes
          ? 'px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-black shadow-sm transition flex items-center gap-2'
          : 'px-4 py-2 rounded-xl bg-white hover:bg-teal-50 text-slate-700 border border-slate-300 text-xs font-extrabold shadow-sm transition flex items-center gap-2';
      }
      if (bRes) {
        bRes.className = isRes
          ? 'px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-black shadow-sm transition flex items-center gap-2'
          : 'px-4 py-2 rounded-xl bg-white hover:bg-emerald-50 text-slate-700 border border-slate-300 text-xs font-extrabold shadow-sm transition flex items-center gap-2';
      }
    }

    window.setComplaintsViewTab = function (tab) {
      window.complaintsViewTab = (tab === 'resolved') ? 'resolved' : 'active';
      const stSel = document.getElementById('filterStatus');
      if (stSel) stSel.value = '';
      renderComplaintsTable();
    };

    function renderComplaintsTable() {
      updateComplaintsTabUI();
      const rows = getFilteredComplaints().sort((a, b) => {
        const aPin = (a.is_urgent && a.status !== 'تم الحل') ? 1 : 0;
        const bPin = (b.is_urgent && b.status !== 'تم الحل') ? 1 : 0;
        if (bPin !== aPin) return bPin - aPin;
        return new Date(b.created_at || 0) - new Date(a.created_at || 0);
      });
      const tabNameLbl = (window.complaintsViewTab === 'resolved') ? 'أرشيف الحل' : 'النشطة (انتظار / قيد المتابعة)';
      document.getElementById('filteredCountText').textContent = `القسم الحالي: ${tabNameLbl} — المعروض: ${rows.length} شكوى`;
      const tbody = document.getElementById('directoryTableBody');
      if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="10" class="py-8 text-center text-slate-400">لا توجد نتائج مطابقة للبحث</td></tr>';
        updateBulkBarUI();
        return;
      }
      tbody.innerHTML = rows.map(c => {
        const overdue = isComplaintOverdue(c);
        const checked = selectedBulkIds.has(c.id) ? 'checked' : '';
        return `
        <tr class="${c.is_urgent && c.status !== 'تم الحل' ? 'bg-red-50/70 hover:bg-red-50 border-r-4 border-r-red-500' : (overdue ? 'bg-rose-50/50 hover:bg-rose-50' : 'hover:bg-slate-50')}">
          <td class="py-3 px-2 text-center no-print"><input type="checkbox" ${checked} onchange="toggleBulkRow('${c.id}', this.checked)" class="w-4 h-4 accent-teal-700" /></td>
          <td class="py-3 px-3 font-mono font-bold text-teal-800">${c.ticket_code}${c.is_urgent ? '<div class="mt-0.5"><span class="px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-extrabold">🔥 عاجل</span></div>' : ''}${isRecentlySupplemented(c) ? '<div class="mt-0.5"><span class="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-extrabold">✨ تم استكمالها</span></div>' : ''}${isActivelyLockedByOther(c) ? `<div class="mt-0.5"><span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">👁️ يعمل عليها: ${c.locked_by}</span></div>` : ''}${overdue ? `<div class="mt-0.5"><span class="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-extrabold">⏰ متأخرة +${Number(currentSettings?.sla_hours)||24}س</span></div>` : ''}</td>
          <td class="py-3 px-3 font-bold text-slate-800">${c.student_name}<div class="text-[11px] font-mono text-slate-400">${c.national_id}</div>${renderMasterListMiniBadge(c)}${Array.isArray(c.tags) && c.tags.length ? `<div class="mt-1 flex flex-wrap gap-1">${c.tags.map(t => `<span class="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[9px] font-extrabold">🏷️ ${t}</span>`).join('')}</div>` : ''}</td>
          <td class="py-3 px-3 text-slate-700">${c.grade}${c.track ? `<div class="text-[11px] text-teal-700 font-bold">${c.track}</div>` : ''}</td>
          <td class="py-3 px-3">${sectionBadge(c.section)}</td>
          <td class="py-3 px-3 text-slate-600">${c.second_language || '-'}</td>
          <td class="py-3 px-3 text-slate-700"><span class="font-bold">${c.service_type}</span><div class="text-[11px] text-slate-500">${c.issue_type}</div></td>
          <td class="py-3 px-3 text-slate-600 max-w-[200px] truncate">${c.resolution || '—'}</td>
          <td class="py-3 px-3">${statusBadge(c.status)}</td>
          <td class="py-3 px-3 no-print">
            <div class="flex flex-wrap items-center gap-1.5">
              <button type="button" onclick="toggleUrgentComplaint('${c.id}')" title="${c.is_urgent ? 'إلغاء العاجل' : 'تثبيت كعاجل'}" class="px-2 py-1 rounded-lg ${c.is_urgent ? 'bg-red-600 text-white' : 'bg-slate-100 hover:bg-red-100 text-slate-600'} text-xs font-bold transition">🔥</button>
              ${c.whatsapp ? `<button type="button" onclick="openWhatsAppChat('${c.whatsapp}')" title="مراسلة واتساب مباشرة" class="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold transition">💬</button>` : ''}
              <button type="button" onclick="openDetailModal('${c.id}')" class="px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-extrabold shadow-sm transition">فتح وحل</button>
              <button type="button" onclick="openEditComplaintModal('${c.id}')" class="perm-edit px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-bold">تعديل</button>
              <button type="button" onclick="deleteComplaint('${c.id}')" class="perm-delete px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold">حذف</button>
            </div>
          </td>
        </tr>
      `;
      }).join('');
    }

    /* ================= EDIT & DELETE COMPLAINT ================= */
    let editingComplaintId = null;

    function populateEditIssues(service, currentVal = '') {
      const sel = document.getElementById('e_issue');
      const list = [...(ADMIN_ISSUE_OPTIONS[service] || [])];
      if (currentVal && !list.includes(currentVal)) list.unshift(currentVal);
      sel.innerHTML = list.map(item => `<option value="${item}">${item}</option>`).join('');
      if (currentVal) sel.value = currentVal;
      toggleEditAltEmail();
    }

    function onEditServiceChange() {
      const service = document.getElementById('e_service').value;
      const isForm = service === 'الاستمارة الإلكترونية';
      document.getElementById('e_formOnlyWrap').classList.toggle('hidden', !isForm);
      populateEditIssues(service);
    }

    function toggleEditAltEmail() {
      // البريد الإلكتروني البديل ظاهر دائماً للتعديل
    }

    function openEditComplaintModal(id) {
      const c = allComplaints.find(item => item.id === id);
      if (!c) return;
      editingComplaintId = id;
      const meta = parseComplaintMeta(c.issue_description);

      document.getElementById('e_ticket_badge').textContent = `رقم الشكوى: ${c.ticket_code}`;
      document.getElementById('e_name').value = c.student_name || '';
      document.getElementById('e_nid').value = c.national_id || '';
      document.getElementById('e_code').value = c.student_code || '';
      document.getElementById('e_whatsapp').value = c.whatsapp || '';
      document.getElementById('e_extra_phone').value = meta.extraPhone || '';
      document.getElementById('e_grade').value = c.grade || 'الثالث الثانوي';
      document.getElementById('e_section').value = c.section || 'عربي';
      document.getElementById('e_track').value = c.track || '';
      document.getElementById('e_lang').value = c.second_language || 'فرنسي';
      document.getElementById('e_service').value = c.service_type || 'الاستمارة الإلكترونية';
      document.getElementById('e_formOnlyWrap').classList.toggle('hidden', c.service_type !== 'الاستمارة الإلكترونية');
      populateEditIssues(c.service_type || 'الاستمارة الإلكترونية', c.issue_type || '');
      document.getElementById('e_alt_email').value = meta.altEmail || '';
      document.getElementById('e_address').value = c.current_address || '';
      document.getElementById('e_police').value = c.police_station || '';
      document.getElementById('e_job').value = c.guardian_job || '';
      document.getElementById('e_desc').value = meta.cleanDesc || '';
      document.getElementById('editErrorBox').classList.add('hidden');
      document.getElementById('editComplaintModal').classList.remove('hidden');
    }

    function closeEditComplaintModal() {
      document.getElementById('editComplaintModal').classList.add('hidden');
      editingComplaintId = null;
    }

    document.getElementById('editComplaintForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!editingComplaintId) return;
      const errBox = document.getElementById('editErrorBox');
      errBox.classList.add('hidden');

      const national_id = normalizeImportDigits(document.getElementById('e_nid').value);
      if (!/^\d{14}$/.test(national_id)) {
        errBox.textContent = 'الرقم القومي يجب أن يتكون من 14 رقماً صحيحاً.';
        errBox.classList.remove('hidden');
        return;
      }

      const service_type = document.getElementById('e_service').value;
      const isForm = service_type === 'الاستمارة الإلكترونية';
      const issue_type = document.getElementById('e_issue').value;
      const extraPhone = normalizeImportDigits(document.getElementById('e_extra_phone').value);
      const altEmail = document.getElementById('e_alt_email').value.trim();
      const rawDesc = document.getElementById('e_desc').value.trim();

      const metaLines = [];
      if (extraPhone) metaLines.push(`رقم هاتف إضافي: ${extraPhone}`);
      if (altEmail) metaLines.push(`البريد البديل: ${altEmail}`);
      const issue_description = metaLines.length ? `${metaLines.join('\n')}\n---\n${rawDesc}` : rawDesc;

      const updatedFields = {
        student_name: document.getElementById('e_name').value.trim(),
        national_id,
        student_code: normalizeImportDigits(document.getElementById('e_code').value),
        whatsapp: normalizeImportDigits(document.getElementById('e_whatsapp').value),
        grade: document.getElementById('e_grade').value,
        section: document.getElementById('e_section').value,
        track: document.getElementById('e_track').value || null,
        second_language: document.getElementById('e_lang').value,
        service_type,
        issue_type,
        current_address: isForm ? (document.getElementById('e_address').value.trim() || null) : null,
        police_station: isForm ? (document.getElementById('e_police').value.trim() || null) : null,
        guardian_job: isForm ? (document.getElementById('e_job').value.trim() || null) : null,
        issue_description
      };

      const btn = document.getElementById('saveEditComplaintBtn');
      btn.disabled = true;
      btn.textContent = 'جارٍ الحفظ...';
      try {
        if (sb) {
          const { error } = await sb.from('complaints').update(updatedFields).eq('id', editingComplaintId);
          if (error) throw new Error(error.message);
        } else {
          const idx = allComplaints.findIndex(item => item.id === editingComplaintId);
          if (idx > -1) {
            allComplaints[idx] = { ...allComplaints[idx], ...updatedFields };
            localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(allComplaints));
          }
        }
        closeEditComplaintModal();
        await loadComplaints();
        showToast('تم تعديل بيانات الشكوى بنجاح ✓');
      } catch (err) {
        errBox.textContent = 'تعذر حفظ التعديلات: ' + (err.message || 'خطأ غير متوقع');
        errBox.classList.remove('hidden');
      } finally {
        btn.disabled = false;
        btn.textContent = 'حفظ التعديلات';
      }
    });

    async function deleteComplaint(id) {
      if (!hasStaffPermission('can_delete')) return showToast('ليس لديك صلاحية حذف الشكاوى 🔒');
      const c = allComplaints.find(item => item.id === id);
      if (!c) return;
      const ok = confirm(`هل أنت متأكد من حذف شكوى الطالب "${c.student_name}" (${c.ticket_code}) نهائياً؟\nسيتم حذف السجل وصوره المرفقة ولا يمكن التراجع.`);
      if (!ok) return;

      try {
        if (sb) {
          const paths = [c.id_card_path, c.photo_4x6_path, c.error_screenshot_path]
            .filter(p => p && p !== 'manual_entry' && !p.startsWith('data:'));
          if (paths.length) {
            await sb.storage.from(window.APP_CONFIG.STORAGE_BUCKET).remove(paths);
          }
          const { error } = await sb.from('complaints').delete().eq('id', id);
          if (error) throw new Error(error.message);
        } else {
          allComplaints = allComplaints.filter(item => item.id !== id);
          localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(allComplaints));
        }
        await loadComplaints();
        showToast(`تم حذف شكوى الطالب ${c.student_name} بنجاح`);
      } catch (err) {
        showToast('تعذر حذف الشكوى: ' + (err.message || 'خطأ غير متوقع'));
      }
    }

    async function resolveAttachmentUrl(path) {
      if (!path) return null;
      if (path.startsWith('data:image')) return path;
      if (!sb) return null;
      const { data } = await sb.storage.from(window.APP_CONFIG.STORAGE_BUCKET).createSignedUrl(path, 3600);
      return data?.signedUrl || null;
    }

    async function openDetailModal(id) {
      const c = allComplaints.find(item => item.id === id);
      if (!c) return;
      selectedComplaintId = id;

      document.getElementById('d_ticket_code').textContent = c.ticket_code;
      document.getElementById('d_student_name').textContent = c.student_name;
      attachmentRotations = {};
      document.getElementById('d_resolution').value = c.resolution || '';
      setDetailResolutionImageUI(c.resolution_image_url || '');
      const notesEl = document.getElementById('d_internal_notes');
      if (notesEl) notesEl.value = c.internal_notes || '';
      renderQuickSolutionChipsUI();
      syncQuickChipStates();
      document.getElementById('d_status').value = c.status;
      document.getElementById('d_assigned').value = c.assigned_to || getCurrentDisplayName();
      handleTicketLockOnOpen(c);
      const urgEl = document.getElementById('d_is_urgent');
      if (urgEl) urgEl.checked = Boolean(c.is_urgent);
      updateDetailNavControls();

      const copyBtn = (val, lbl) => val ? `<button type="button" onclick="copyFieldText('${String(val).replace(/'/g, "\\'")}', '${lbl}')" title="نسخ ${lbl}" class="mr-1 px-1.5 py-0.5 rounded bg-slate-200/80 hover:bg-teal-100 text-slate-700 text-[10px] font-bold transition">📋</button>` : '';
      const emailDomain = (currentSettings.email_domain || 'giza1.moe.edu.eg').trim().replace(/^@/, '');
      const predictedEmail = c.student_code && c.student_code !== '-' ? `${c.student_code}@${emailDomain}` : '';
      const predictedPass = computeExpectedPassword(c.national_id);

      const formExtraHtml = c.service_type === 'الاستمارة الإلكترونية' ? `
        <div><strong>العنوان الحالي:</strong> ${c.current_address || '—'} ${copyBtn(c.current_address, 'العنوان')}</div>
        <div><strong>قسم الشرطة:</strong> ${c.police_station || '—'} ${copyBtn(c.police_station, 'قسم الشرطة')}</div>
        <div><strong>مهنة ولي الأمر:</strong> ${c.guardian_job || '—'} ${copyBtn(c.guardian_job, 'مهنة ولي الأمر')}</div>
      ` : '';

      const meta = parseComplaintMeta(c.issue_description);
      const extraPhoneHtml = meta.extraPhone
        ? `<div class="sm:col-span-2 flex flex-wrap items-center gap-2"><strong>رقم هاتف إضافي:</strong> <a href="tel:${meta.extraPhone}" class="text-slate-800 font-bold underline font-mono">${meta.extraPhone}</a> ${copyBtn(meta.extraPhone, 'الهاتف الإضافي')} <button type="button" onclick="openWhatsAppChat('${meta.extraPhone}')" class="px-2 py-0.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition">فتح تطبيق الواتساب ↗</button></div>`
        : '';
      const altEmailHtml = meta.altEmail
        ? `<div class="sm:col-span-2 bg-amber-50 p-2.5 rounded-lg border border-amber-200 text-amber-900 flex flex-wrap items-center justify-between gap-2"><div><strong>البريد الإلكتروني البديل:</strong> <span class="font-mono font-bold select-all" dir="ltr">${meta.altEmail}</span></div>${copyBtn(meta.altEmail, 'البريد البديل')}</div>`
        : '';
      const predictedEmailHtml = (predictedEmail || predictedPass)
        ? `<div class="sm:col-span-2 bg-sky-50/90 p-3 rounded-xl border border-sky-200 text-sky-950 space-y-2">
             <div class="flex flex-wrap items-center justify-between gap-2">
               <strong class="text-xs text-sky-900">📧 البريد الموحد وكلمة المرور الافتراضية المتوقعة:</strong>
               <div class="flex flex-wrap items-center gap-1.5">
                 ${(predictedEmail && predictedPass) ? `<button type="button" onclick="copyFieldText('${predictedEmail}\n${predictedPass}', 'البريد وكلمة المرور')" class="px-2 py-0.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-[10px] font-extrabold transition">📋 نسخ الاثنين معاً</button>` : ''}
                 ${(predictedEmail || predictedPass) ? `<button type="button" onclick="insertExpectedCredsToResolution('${predictedEmail}', '${predictedPass}')" class="px-2 py-0.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[10px] font-extrabold transition">➕ إدراج في الرد</button>` : ''}
               </div>
             </div>
             <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
               ${predictedEmail ? `<div class="bg-white rounded-lg border border-sky-200 px-2.5 py-1.5 flex items-center justify-between gap-1.5"><span class="text-[11px]"><strong>البريد:</strong> <span class="font-mono font-bold select-all" dir="ltr">${predictedEmail}</span></span>${copyBtn(predictedEmail, 'البريد الموحد')}</div>` : ''}
               ${predictedPass ? `<div class="bg-amber-50/80 rounded-lg border border-amber-200 px-2.5 py-1.5 flex items-center justify-between gap-1.5"><span class="text-[11px] text-amber-950"><strong>كلمة المرور:</strong> <span class="font-mono font-extrabold select-all" dir="ltr">${predictedPass}</span></span>${copyBtn(predictedPass, 'كلمة المرور المتوقعة')}</div>` : ''}
             </div>
           </div>`
        : '';

      document.getElementById('d_infoGrid').innerHTML = `
        <div class="sm:col-span-2 flex flex-wrap items-center gap-2">
          <span><strong>الرقم القومي:</strong> <span class="font-mono font-bold">${c.national_id}</span> ${copyBtn(c.national_id, 'الرقم القومي')}</span>
          ${renderAdminNidBadge(c.national_id)}
        </div>
        <div><strong>كود الطالب:</strong> <span class="font-mono">${c.student_code}</span> ${copyBtn(c.student_code, 'كود الطالب')}</div>
        <div><strong>الصف الدراسي:</strong> ${c.grade} (${c.section})</div>
        <div><strong>الشعبة / اللغة الثانية:</strong> ${c.track || 'غير مطبق'} — ${c.second_language}</div>
        ${formExtraHtml}
        <div class="sm:col-span-2 flex flex-wrap items-center gap-2">
          <strong>الواتساب:</strong>
          <span class="font-mono font-bold text-slate-800">${c.whatsapp}</span> ${copyBtn(c.whatsapp, 'الواتساب')}
          <select id="waTemplateSelect" class="rounded-lg border border-emerald-300 bg-white px-2 py-1 text-[11px] font-bold text-slate-700">
            <option value="resolution">رسالة الحل الحالية</option>
            <option value="received">تأكيد استلام الشكوى</option>
            <option value="print_reminder">تذكير بطباعة وتسليم الاستمارة</option>
            <option value="attend_school">طلب الحضور لشئون الطلاب</option>
          </select>
          <button type="button" onclick="openWhatsAppChat('${c.whatsapp}')" class="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition">فتح تطبيق الواتساب ↗</button>
          <button type="button" onclick="copyFullWhatsAppReply()" class="px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold transition">📋 نسخ رسالة الرد للواتساب</button>
        </div>
        ${extraPhoneHtml}
        ${predictedEmailHtml}
        <div class="sm:col-span-2"><strong>الخدمة والمشكلة:</strong> ${c.service_type} — ${c.issue_type}</div>
        ${altEmailHtml}
        <div class="sm:col-span-2 bg-white p-2.5 rounded-lg border border-slate-200 whitespace-pre-line"><strong>وصف الشكوى:</strong> ${meta.cleanDesc}</div>
      `;

      const attWrap = document.getElementById('d_attachments');
      attWrap.innerHTML = '<div class="text-xs text-slate-400">جارٍ تحميل الصور المحمية...</div>';
      renderEmisQuickCopyBar(c);
      renderDetailMasterVerify(c);
      renderDetailTagsPicker(c);
      renderDetailSupplementChecklist(c);
      renderActivityLogUI(c);
      document.getElementById('detailModal').classList.remove('hidden');

      const [idUrl, photoUrl, errUrl] = await Promise.all([
        resolveAttachmentUrl(c.id_card_path),
        resolveAttachmentUrl(c.photo_4x6_path),
        resolveAttachmentUrl(c.error_screenshot_path)
      ]);

      const cards = [
        { title: 'صورة البطاقة الشخصية', url: idUrl, filename: `${c.student_code}_ID.jpg`, is4x6: false, rawPath: c.id_card_path },
        ...(c.service_type === 'الاستمارة الإلكترونية'
          ? [{ title: 'صورة شخصية 4×6', url: photoUrl, filename: `${c.student_code}_4x6.jpg`, is4x6: true, rawPath: c.photo_4x6_path }]
          : []),
        { title: 'صورة رسالة الخطأ', url: errUrl, filename: `${c.student_code}_Error.jpg`, is4x6: false, rawPath: c.error_screenshot_path }
      ];

      attWrap.innerHTML = cards.map((item, idx) => item.url ? `
        <div class="border border-slate-200 rounded-xl p-2 text-center bg-slate-50 space-y-1.5">
          <div class="flex items-center justify-between gap-1">
            <span class="text-[11px] font-bold text-slate-700">${item.title}</span>
            <button type="button" onclick="rotateAttachmentPreview(${idx}, '${item.rawPath}')" class="px-1.5 py-0.5 rounded bg-slate-200 hover:bg-slate-300 text-slate-700 text-[10px] font-bold" title="تدوير 90 درجة">تدوير ↻</button>
          </div>
          <a href="${item.url}" target="_blank" class="block overflow-hidden rounded-lg border border-slate-200 bg-white">
            <img id="attPreviewImg_${idx}" src="${item.url}" class="h-28 w-full object-contain transition-transform duration-200" />
          </a>
          <a href="${item.url}" download="${item.filename}" target="_blank" class="block text-[11px] font-bold text-teal-700 hover:underline">عرض / تحميل الأصلية ⬇</a>
          ${item.is4x6 ? `<button type="button" onclick="downloadMinistryPhoto4x6('${item.rawPath}', '${c.national_id}')" class="w-full py-1.5 px-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-[11px] font-extrabold transition">تجهيز لموقع الوزارة (250×300) ⬇</button><button type="button" onclick="openAdminPhotoCropper('${item.url}', '${c.national_id}')" class="w-full py-1.5 px-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-extrabold transition">✂️ قص وتوسيط 4×6 يدوياً</button>` : ''}
        </div>
      ` : `
        <div class="border border-dashed border-slate-200 rounded-xl p-3 flex items-center justify-center text-[11px] text-slate-400">${item.title}: غير مرفقة</div>
      `).join('');
    }

    function copyFieldText(text, label) {
      if (!text) return;
      navigator.clipboard?.writeText(text).then(() => {
        showToast(`تم نسخ ${label} ✓`);
      }).catch(() => showToast('تعذر النسخ التلقائي'));
    }

    function openWhatsAppChat(rawPhone) {
      const digits = (rawPhone || '').replace(/\D/g, '');
      if (!digits) return showToast('رقم الهاتف غير صالح');
      const intlPhone = digits.startsWith('20') ? digits : (digits.startsWith('0') ? '2' + digits : '20' + digits);
      const c = allComplaints.find(item => item.id === selectedComplaintId);
      const tpl = document.getElementById('waTemplateSelect')?.value || 'resolution';
      const resText = (document.getElementById('d_resolution')?.value || '').trim();
      const lines = [
        `السلام عليكم ورحمة الله وبركاته،`,
        c ? `بخصوص طلب الطالب: ${c.student_name} (رقم الشكوى: ${c.ticket_code})` : ''
      ].filter(Boolean);

      if (tpl === 'received') {
        lines.push('نؤكد استلام شكواكم وجارٍ مراجعتها حالياً من قِبل فريق الدعم الفني، وسيتم إبلاغكم فور الانتهاء.');
      } else if (tpl === 'print_reminder') {
        lines.push('يُرجى طباعة الاستمارة الإلكترونية بعد مراجعة البيانات وتسليمها لشئون الطلاب بالمدرسة مرفقاً بها الأوراق المطلوبة.');
      } else if (tpl === 'attend_school') {
        lines.push('يُرجى التوجه إلى قسم شئون الطلاب بالمدرسة مع أصل شهادة الميلاد المميكنة لاستكمال مراجعة وتعديل بيانات الطالب.');
      } else if (resText) {
        lines.push(`الرد / الإجراء: ${resText}`);
      }

      lines.push(currentSettings.school_name || 'إدارة الدعم الفني والتحول الرقمي');
      const encoded = encodeURIComponent(lines.join('\n'));
      window.open(`https://wa.me/${intlPhone}?text=${encoded}`, '_blank', 'noopener,noreferrer');
    }

    function getActiveQuickSolutions() {
      return Array.isArray(currentSettings.quick_solutions) && currentSettings.quick_solutions.length
        ? currentSettings.quick_solutions
        : DEFAULT_QUICK_SOLUTIONS;
    }

    function renderQuickSolutionChipsUI() {
      const wrap = document.getElementById('quickSolutionChips');
      const bulkSel = document.getElementById('bulkTemplateSelect');
      const list = getActiveQuickSolutions();
      if (wrap) {
        wrap.innerHTML = list.map((item, idx) => {
          const tone = item.status === 'قيد المتابعة'
            ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300'
            : 'bg-teal-50 hover:bg-teal-100 text-teal-800 border-teal-200';
          return `<button type="button" data-quick-idx="${idx}" onclick="toggleQuickSolution(${idx})" class="quick-chip text-xs ${tone} border px-3 py-1.5 rounded-full font-bold transition">${item.label}</button>`;
        }).join('');
      }
      if (bulkSel) {
        bulkSel.innerHTML = '<option value="">بدون تغيير نص الحل...</option>' +
          list.map((item, idx) => `<option value="${idx}">${item.label}</option>`).join('');
      }
    }

    function renderSettingsQuickList() {
      const wrap = document.getElementById('settingsQuickList');
      if (!wrap) return;
      const list = getActiveQuickSolutions();
      wrap.innerHTML = list.map((item, idx) => `
        <div class="flex items-start justify-between gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs">
          <div class="space-y-0.5">
            <div class="font-extrabold text-slate-800">${item.label} <span class="mr-1 px-2 py-0.5 rounded-full text-[10px] ${item.status === 'قيد المتابعة' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}">${item.status}</span></div>
            <div class="text-slate-600 whitespace-pre-line">${item.text}</div>
          </div>
          <button type="button" onclick="deleteCustomQuickSolution(${idx})" class="shrink-0 text-rose-600 hover:underline font-bold">حذف</button>
        </div>
      `).join('');
    }

    async function persistQuickSolutionsList(newList) {
      currentSettings.quick_solutions = newList;
      if (sb) {
        const { error } = await sb.from('school_settings').upsert({ id: 1, quick_solutions: newList, updated_at: new Date().toISOString() }, { onConflict: 'id' });
        if (error) return showToast('تعذر حفظ القوالب (تأكد من تشغيل كود SQL): ' + error.message);
      } else {
        localStorage.setItem(DEMO_SETTINGS_KEY, JSON.stringify(currentSettings));
      }
      renderQuickSolutionChipsUI();
      renderSettingsQuickList();
      showToast('تم تحديث قوالب الحلول السريعة بنجاح ✓');
    }

    function addCustomQuickSolution() {
      const label = document.getElementById('newQuickLabel').value.trim();
      const text = document.getElementById('newQuickText').value.trim();
      const status = document.getElementById('newQuickStatus').value;
      if (!label || !text) return showToast('يرجى إدخال اسم الزر ونص الرد الكامل');
      const next = [...getActiveQuickSolutions(), { label, text, status }];
      document.getElementById('newQuickLabel').value = '';
      document.getElementById('newQuickText').value = '';
      persistQuickSolutionsList(next);
    }

    function deleteCustomQuickSolution(idx) {
      const list = getActiveQuickSolutions();
      if (list.length <= 1) return showToast('يجب الإبقاء على قالب واحد على الأقل');
      const next = list.filter((_, i) => i !== idx);
      persistQuickSolutionsList(next);
    }

    function syncQuickChipStates() {
      const currentVal = document.getElementById('d_resolution')?.value || '';
      const list = getActiveQuickSolutions();
      document.querySelectorAll('#quickSolutionChips .quick-chip').forEach(btn => {
        const idx = Number(btn.dataset.quickIdx);
        const item = list[idx];
        const isSelected = Boolean(item && currentVal.includes(item.text));
        btn.classList.toggle('chip-selected', isSelected);
      });
    }

    function toggleQuickSolution(idx) {
      const list = getActiveQuickSolutions();
      const item = list[idx];
      if (!item) return;
      const area = document.getElementById('d_resolution');
      let current = area.value.trim();

      if (current.includes(item.text)) {
        current = current.replace(item.text, '').replace(/\n{3,}/g, '\n\n').trim();
        area.value = current;
      } else {
        area.value = current ? `${current}\n${item.text}` : item.text;
        const statusEl = document.getElementById('d_status');
        if (item.status === 'قيد المتابعة') {
          statusEl.value = 'قيد المتابعة';
        } else {
          const hasPendingTpl = list.some(t => t.status === 'قيد المتابعة' && area.value.includes(t.text));
          if (!hasPendingTpl) statusEl.value = 'تم الحل';
        }
      }
      syncQuickChipStates();
    }

    /* ================= BULK ACTIONS, TEAM PERFORMANCE, TODAY REPORT & QR POSTER ================= */
    function toggleBulkRow(id, checked) {
      if (checked) selectedBulkIds.add(id); else selectedBulkIds.delete(id);
      updateBulkBarUI();
    }

    function toggleSelectAllComplaints(checked) {
      const rows = getFilteredComplaints();
      if (checked) rows.forEach(c => selectedBulkIds.add(c.id));
      else rows.forEach(c => selectedBulkIds.delete(c.id));
      renderComplaintsTable();
      updateBulkBarUI();
    }

    function clearBulkSelection() {
      selectedBulkIds.clear();
      const master = document.getElementById('selectAllCheckbox');
      if (master) master.checked = false;
      renderComplaintsTable();
      updateBulkBarUI();
    }

    function updateBulkBarUI() {
      const bar = document.getElementById('bulkActionsBar');
      const countEl = document.getElementById('bulkSelectedCount');
      if (!bar || !countEl) return;
      countEl.textContent = selectedBulkIds.size;
      bar.classList.toggle('hidden', selectedBulkIds.size === 0);
    }

    async function applyBulkUpdate() {
      const ids = [...selectedBulkIds];
      if (!ids.length) return;
      const status = document.getElementById('bulkStatusSelect').value;
      const tplIdx = document.getElementById('bulkTemplateSelect').value;
      const updateObj = { status, assigned_to: currentAdminEmail };
      if (tplIdx !== '') {
        const tpl = getActiveQuickSolutions()[Number(tplIdx)];
        if (tpl) updateObj.resolution = tpl.text;
      }

      if (sb) {
        const { error } = await sb.from('complaints').update(updateObj).in('id', ids);
        if (error) return showToast('تعذر التحديث الجماعي: ' + error.message);
      } else {
        allComplaints = allComplaints.map(c => selectedBulkIds.has(c.id) ? { ...c, ...updateObj } : c);
        localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(allComplaints));
      }
      clearBulkSelection();
      await loadComplaints();
      showToast(`تم تحديث ${ids.length} شكوى بنجاح ✓`);
    }

    function populateAssigneeFilterOptions() {
      const sel = document.getElementById('filterAssignee');
      if (!sel) return;
      const prev = sel.value;
      const assignees = [...new Set(allComplaints.map(c => c.assigned_to || 'غير محدد'))];
      sel.innerHTML = '<option value="">المسؤول المتابع: الكل</option>' +
        assignees.map(a => `<option value="${a}">${a}</option>`).join('');
      if (assignees.includes(prev)) sel.value = prev;
    }

    function renderTeamPerformance() {
      const tbody = document.getElementById('teamPerformanceBody');
      if (!tbody) return;
      if (!allComplaints.length) {
        tbody.innerHTML = '<tr><td colspan="5" class="py-4 text-center text-slate-400">لا توجد بيانات بعد</td></tr>';
        return;
      }
      const map = new Map();
      allComplaints.forEach(c => {
        const key = c.assigned_to || 'غير محدد';
        if (!map.has(key)) map.set(key, { name: key, total: 0, resolved: 0, hoursSum: 0, hoursCount: 0 });
        const st = map.get(key);
        st.total++;
        if (c.status === 'تم الحل') {
          st.resolved++;
          if (c.created_at && c.resolved_at) {
            const hrs = Math.max(0, (new Date(c.resolved_at) - new Date(c.created_at)) / 3600000);
            st.hoursSum += hrs;
            st.hoursCount++;
          }
        }
      });
      const list = [...map.values()].sort((a, b) => b.resolved - a.resolved);
      tbody.innerHTML = list.map(st => {
        const rate = st.total ? Math.round((st.resolved / st.total) * 100) : 0;
        const avgHrs = st.hoursCount ? `${(st.hoursSum / st.hoursCount).toFixed(1)} ساعة` : '—';
        return `
          <tr class="hover:bg-slate-50">
            <td class="py-2 px-3 font-bold text-slate-800">${st.name}</td>
            <td class="py-2 px-3 text-center font-bold">${st.total}</td>
            <td class="py-2 px-3 text-center font-extrabold text-emerald-700">${st.resolved}</td>
            <td class="py-2 px-3 text-center"><span class="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-bold text-[11px]">${rate}%</span></td>
            <td class="py-2 px-3 text-center text-slate-600">${avgHrs}</td>
          </tr>
        `;
      }).join('');
    }

    function openTodayReport() {
      const today = new Date().toISOString().slice(0, 10);
      ['r_grade', 'r_section', 'r_service', 'r_status', 'r_track', 'r_lang'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
      });
      document.getElementById('r_from').value = today;
      document.getElementById('r_to').value = today;
      showView('reports');
      showToast(`تم تجهيز تقرير إنجاز اليوم (${today})`);
    }

    // V.46.0: Unified QR Portal Presets & Poster Printer (enhanced popup on settings.html)
    const QR_PORTAL_PRESETS = {
      portal: {
        file: 'portal.html',
        badge: 'البوابة الموحدة للخدمات الرقمية للطلاب وأولياء الأمور',
        headline: 'امسح الكود للدخول على البوابة الموحدة للمدرسة',
        sub: 'وجّه كاميرا هاتفك نحو الرمز التالي للوصول السريع إلى جميع الخدمات الطلابية الإلكترونية'
      },
      achievements: {
        file: 'achievements.html',
        badge: 'بوابة توثيق البطولات والمسابقات والإنجازات',
        headline: 'امسح الكود لتسجيل بطولات وإنجازات الطلاب',
        sub: 'ارفع شهادة البطولة وصور التكريم لإدراج الطالب في كشوف الحصر ولوحة الشرف'
      },
      honor: {
        file: 'honor-roll.html',
        badge: 'لوحة الشرف الإلكترونية الرسمية للمدرسة',
        headline: 'امسح الكود لاستعراض لوحة شرف أبطال المدرسة',
        sub: 'تعرّف على الطلاب المتميزين والمكرّمين في البطولات الرياضية والعلمية والثقافية'
      },
      complaints: {
        file: 'index.html',
        badge: 'بوابة الدعم الفني للطلاب وأولياء الأمور',
        headline: 'امسح الكود لتسجيل ومتابعة مشاكل الاستمارة الإلكترونية والبريد الموحد',
        sub: 'وجّه كاميرا هاتفك نحو الرمز التالي للدخول مباشرة على البوابة وتسجيل شكواك أو الاستعلام عن حالتها'
      }
    };
    let activeQrPresetKey = 'portal';

    function resolveBasePortalUrl(filename) {
      const base = location.href.split('#')[0].split('?')[0].replace(/[^/]*$/, '');
      return filename === 'index.html' ? base : (base + filename);
    }

    window.setQrPortalPreset = function (key) {
      activeQrPresetKey = QR_PORTAL_PRESETS[key] ? key : 'portal';
      const preset = QR_PORTAL_PRESETS[activeQrPresetKey];
      const input = document.getElementById('qrPortalUrlInput');
      if (input) input.value = resolveBasePortalUrl(preset.file);
      renderQrCodeBox();
    };

    function openQrPosterModal() {
      const input = document.getElementById('qrPortalUrlInput');
      if (window.__CORE_MODE__ === 'settings') {
        if (input) input.value = resolveBasePortalUrl(QR_PORTAL_PRESETS[activeQrPresetKey].file);
      } else {
        const defaultPortalUrl = location.href.replace(/admin\.html.*$/i, '').replace(/\?.*$/, '');
        if (input && !input.value) input.value = defaultPortalUrl;
      }
      document.getElementById('qrSchoolName').textContent = currentSettings.school_name || 'المدرسة';
      document.getElementById('qrEduAdmin').textContent = currentSettings.education_admin || 'إدارة الدعم الفني والتحول الرقمي';
      const rL = document.getElementById('qrRightLogo');
      const lL = document.getElementById('qrLeftLogo');
      if (currentSettings.right_logo_url) { rL.src = currentSettings.right_logo_url; rL.classList.remove('hidden'); } else { rL.classList.add('hidden'); }
      if (currentSettings.left_logo_url) { lL.src = currentSettings.left_logo_url; lL.classList.remove('hidden'); } else { lL.classList.add('hidden'); }
      document.getElementById('qrPosterModal').classList.remove('hidden');
      renderQrCodeBox();
    }

    function closeQrPosterModal() {
      document.getElementById('qrPosterModal').classList.add('hidden');
    }

    function renderQrCodeBox() {
      const fallbackUrl = window.__CORE_MODE__ === 'settings' ? resolveBasePortalUrl('portal.html') : location.origin;
      const url = (document.getElementById('qrPortalUrlInput')?.value || '').trim() || fallbackUrl;
      const wrap = document.getElementById('qrCodeCanvasWrap');
      const cap = document.getElementById('qrUrlCaption');
      if (!wrap) return;
      wrap.innerHTML = '';
      if (cap) cap.textContent = url;
      if (typeof QRCode !== 'undefined') {
        new QRCode(wrap, { text: url, width: 220, height: 220, colorDark: '#0F172A', colorLight: '#FFFFFF', correctLevel: QRCode.CorrectLevel.H });
      } else {
        wrap.innerHTML = '<div class="text-xs text-rose-600 p-4">تعذر تحميل مكتبة QR، تأكد من الاتصال بالإنترنت</div>';
      }
    }

    function printQrPoster() {
      if (window.__CORE_MODE__ !== 'settings') {
        document.body.classList.add('printing-qr-poster');
        window.print();
        setTimeout(() => document.body.classList.remove('printing-qr-poster'), 500);
        return;
      }
      const url = (document.getElementById('qrPortalUrlInput')?.value || '').trim() || resolveBasePortalUrl('portal.html');
      const preset = QR_PORTAL_PRESETS[activeQrPresetKey] || QR_PORTAL_PRESETS.portal;
      const schoolName = currentSettings.school_name || 'المدرسة';
      const eduAdmin = currentSettings.education_admin || 'إدارة الدعم الفني والتحول الرقمي';
      const rLogo = currentSettings.right_logo_url || '';
      const lLogo = currentSettings.left_logo_url || '';
      const patronName = currentSettings.patron_name || '';
      const patronTitle = currentSettings.patron_title || '';

      let qrDataUrl = '';
      const qrCanvas = document.querySelector('#qrCodeCanvasWrap canvas');
      const qrImg = document.querySelector('#qrCodeCanvasWrap img');
      if (qrCanvas) {
        try { qrDataUrl = qrCanvas.toDataURL('image/png'); } catch (_) {}
      }
      if (!qrDataUrl && qrImg && qrImg.src) qrDataUrl = qrImg.src;
      if (!qrDataUrl) qrDataUrl = `https://api.qrserver.com/v1/create-qr-code/?size=420x420&margin=6&data=${encodeURIComponent(url)}`;

      const esc = (v) => String(v == null ? '' : v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
      const w = window.open('', '_blank', 'width=850,height=1120');
      if (!w) { alert('يرجى السماح بالنوافذ المنبثقة لطباعة البوستر.'); return; }
      w.document.write(`<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="UTF-8" /><title>بوستر QR — ${esc(schoolName)}</title>
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@700;800;900&display=swap" rel="stylesheet" />
<style>
  @page { size: A4 portrait; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: 'Cairo', sans-serif; background: #fff; color: #0f172a; }
  .sheet { width: 210mm; height: 297mm; padding: 12mm; display: flex; align-items: stretch; justify-content: center; }
  .card { width: 100%; border: 4px solid #0f766e; border-radius: 24px; padding: 12mm 12mm 10mm; display: flex; flex-direction: column; justify-content: space-between; text-align: center; background: #fff; }
  .hdr { display: flex; align-items: center; justify-content: space-between; gap: 12px; border-bottom: 2px solid #e2e8f0; padding-bottom: 8mm; }
  .logo { width: 24mm; height: 24mm; object-fit: contain; }
  .edu { font-size: 11pt; font-weight: 800; color: #475569; }
  .school { font-size: 20pt; font-weight: 900; color: #0f172a; margin: 3px 0 0; }
  .badge { display: inline-block; background: #0f766e; color: #fff; padding: 6px 22px; border-radius: 99px; font-size: 12pt; font-weight: 900; }
  .headline { font-size: 23pt; font-weight: 900; color: #0f172a; margin: 6mm 0 3mm; line-height: 1.45; }
  .sub { font-size: 12pt; font-weight: 700; color: #475569; margin: 0 auto; max-width: 155mm; line-height: 1.7; }
  .qr-box { display: inline-flex; padding: 7mm; border: 4px solid #0f172a; border-radius: 22px; background: #fff; margin: 7mm auto 4mm; }
  .qr-box img { width: 78mm; height: 78mm; display: block; }
  .url-pill { display: inline-block; direction: ltr; font-family: monospace; font-size: 11pt; font-weight: 800; color: #0f766e; background: #f0fdfa; border: 1.5px solid #99f6e4; padding: 6px 18px; border-radius: 12px; max-width: 100%; word-break: break-all; }
  .steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 6mm; }
  .step { border: 1.5px solid #e2e8f0; background: #f8fafc; border-radius: 12px; padding: 8px; font-size: 10pt; font-weight: 800; color: #334155; }
  .patron { border-top: 1.5px solid #e2e8f0; padding-top: 4mm; font-size: 10.5pt; font-weight: 800; color: #b45309; }
</style></head><body>
  <div class="sheet">
    <div class="card">
      <div class="hdr">
        ${rLogo ? `<img src="${esc(rLogo)}" class="logo" />` : '<div style="width:24mm"></div>'}
        <div style="flex:1">
          <div class="edu">${esc(eduAdmin)}</div>
          <h1 class="school">${esc(schoolName)}</h1>
        </div>
        ${lLogo ? `<img src="${esc(lLogo)}" class="logo" />` : '<div style="width:24mm"></div>'}
      </div>
      <div>
        <div class="badge">${esc(preset.badge)}</div>
        <div class="headline">${esc(preset.headline)}</div>
        <p class="sub">${esc(preset.sub)}</p>
        <div class="qr-box"><img src="${qrDataUrl}" alt="QR Code" /></div>
        <div><span class="url-pill">${esc(url)}</span></div>
      </div>
      <div>
        <div class="steps">
          <div class="step">1. افتح كاميرا الموبايل</div>
          <div class="step">2. وجّهها نحو رمز الـ QR</div>
          <div class="step">3. ادخل مباشرة على البوابة</div>
        </div>
        ${patronName ? `<div class="patron">تحت رعاية ${esc(patronName)}${patronTitle ? ' — ' + esc(patronTitle) : ''}</div>` : ''}
      </div>
    </div>
  </div>
  <script>window.onload=function(){setTimeout(function(){window.print();},450);};<\/script>
</body></html>`);
      w.document.close();
    }

    function clearResolutionText() {
      document.getElementById('d_resolution').value = '';
      syncQuickChipStates();
    }

    function closeDetailModal() {
      releaseTicketLock(selectedComplaintId);
      document.getElementById('detailModal').classList.add('hidden');
      selectedComplaintId = null;
    }

    async function saveComplaintUpdate() {
      if (!selectedComplaintId) return;
      const resolution = document.getElementById('d_resolution').value.trim();
      const internal_notes = (document.getElementById('d_internal_notes')?.value || '').trim();
      let status = document.getElementById('d_status').value;
      const assigned_to = document.getElementById('d_assigned').value.trim();
      const is_urgent = Boolean(document.getElementById('d_is_urgent')?.checked);
      const tags = getSelectedDetailTags();
      const supplement_checklist = getSelectedSupplementChecklist();
      if (supplement_checklist.length > 0 && status === 'مفتوحة') {
        status = 'قيد المتابعة';
      }

      const resolution_image_url = window._dResolutionImageUrl || null;
      const currentObj = allComplaints.find(c => c.id === selectedComplaintId);
      const nextLog = appendActivityLog(currentObj?.activity_log, `تحديث الحالة إلى (${status})`, assigned_to ? `المسؤول: ${assigned_to}` : '');
      if (sb) {
        let { error } = await sb.from('complaints')
          .update({ resolution, resolution_image_url, internal_notes, status, assigned_to, is_urgent, tags, supplement_checklist, activity_log: nextLog })
          .eq('id', selectedComplaintId);
        if (error && /(resolution_image_url)/i.test(error.message || '')) {
          ({ error } = await sb.from('complaints')
            .update({ resolution, internal_notes, status, assigned_to, is_urgent, tags, supplement_checklist, activity_log: nextLog })
            .eq('id', selectedComplaintId));
        }
        if (error && /(activity_log|is_urgent|tags|supplement_checklist)/i.test(error.message || '')) {
          ({ error } = await sb.from('complaints')
            .update({ resolution, internal_notes, status, assigned_to })
            .eq('id', selectedComplaintId));
        }
        if (error) return showToast('تعذر الحفظ: ' + error.message);
      } else {
        const idx = allComplaints.findIndex(c => c.id === selectedComplaintId);
        if (idx > -1) {
          allComplaints[idx] = { ...allComplaints[idx], resolution, resolution_image_url, internal_notes, status, assigned_to, is_urgent, tags, supplement_checklist, activity_log: nextLog };
          localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(allComplaints));
        }
      }
      showToast('تم حفظ التحديث بنجاح');
      closeDetailModal();
      loadComplaints();
    }

    document.getElementById('manualForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const ticket_code = `ST-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const service_type = document.getElementById('m_service').value;
      const isForm = service_type === 'الاستمارة الإلكترونية';
      const mExtraPhone = document.getElementById('m_extra_phone').value.trim();
      const mIssueType = document.getElementById('m_issue').value.trim();
      const mAltEmail = document.getElementById('m_alt_email').value.trim();
      const mRawDesc = document.getElementById('m_desc').value.trim();
      const mMeta = [];
      if (mExtraPhone) mMeta.push(`رقم هاتف إضافي: ${mExtraPhone}`);
      if (mAltEmail) mMeta.push(`البريد البديل: ${mAltEmail}`);
      const mFinalDesc = mMeta.length ? `${mMeta.join('\n')}\n---\n${mRawDesc || '-'}` : (mRawDesc || '-');
      // V.44.11: Optional photo & ID uploads for unrestricted manual entry
      let uploadedIdPath = 'manual_entry';
      let uploadedPhotoPath = null;
      const photoFile = document.getElementById('m_photo_file')?.files?.[0] || null;
      const idFile = document.getElementById('m_id_file')?.files?.[0] || null;
      if (sb && (photoFile || idFile)) {
        const nidKey = (document.getElementById('m_nid').value.trim() || 'manual').replace(/[^\dA-Za-z_-]/g, '');
        if (idFile) {
          const ext = (idFile.name.split('.').pop() || 'jpg').toLowerCase();
          const idPath = `manual/${nidKey}_id_${Date.now()}.${ext}`;
          const { error: uErr } = await sb.storage.from('student-documents').upload(idPath, idFile, { upsert: false });
          if (!uErr) uploadedIdPath = idPath;
          else showToast('تنبيه: تعذر رفع صورة البطاقة: ' + uErr.message);
        }
        if (photoFile) {
          const pExt = (photoFile.name.split('.').pop() || 'jpg').toLowerCase();
          const pPath = `manual/${nidKey}_photo_${Date.now()}.${pExt}`;
          const { error: pErr } = await sb.storage.from('student-documents').upload(pPath, photoFile, { upsert: false });
          if (!pErr) uploadedPhotoPath = pPath;
          else showToast('تنبيه: تعذر رفع الصورة الشخصية: ' + pErr.message);
        }
      }

      const payload = {
        ticket_code,
        student_name: document.getElementById('m_name').value.trim() || 'بدون اسم',
        national_id: document.getElementById('m_nid').value.trim() || '-',
        student_code: document.getElementById('m_code').value.trim() || '-',
        whatsapp: document.getElementById('m_whatsapp').value.trim() || '-',
        grade: document.getElementById('m_grade').value || 'غير محدد',
        section: document.getElementById('m_section').value || 'عربي',
        track: document.getElementById('m_track').value || null,
        second_language: document.getElementById('m_lang').value || 'فرنسي',
        current_address: isForm ? (document.getElementById('m_address').value.trim() || null) : null,
        police_station: isForm ? (document.getElementById('m_police').value.trim() || null) : null,
        guardian_job: isForm ? (document.getElementById('m_job').value.trim() || null) : null,
        service_type,
        issue_type: mIssueType || 'تسجيل يدوي',
        issue_description: mFinalDesc,
        resolution: document.getElementById('m_resolution').value.trim(),
        status: document.getElementById('m_status').value || 'مفتوحة',
        assigned_to: currentAdminEmail,
        id_card_path: uploadedIdPath,
        ...(uploadedPhotoPath ? { photo_4x6_path: uploadedPhotoPath } : {}),
        source: 'تسجيل يدوي'
      };

      if (sb) {
        const { error } = await sb.from('complaints').insert(payload);
        if (error) return showToast('خطأ في التسجيل: ' + error.message);
      } else {
        allComplaints.unshift({ ...payload, id: crypto.randomUUID(), created_at: new Date().toISOString() });
        localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(allComplaints));
      }
      e.target.reset();
      toggleManualFormOnlyFields();
      showToast(`تم تسجيل الشكوى بنجاح (${ticket_code})`);
      loadComplaints();
      showView('complaints');
    });

    /* ================= EXCEL IMPORT WITH DUPLICATE REVIEW ================= */
    let pendingImportRows = [];
    let pendingImportStats = { total: 0, dup: 0, invalid: 0 };

    function normalizeImportDigits(val) {
      return String(val ?? '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\s+/g, '').trim();
    }

    function openImportExcelModal() {
      if (!isEffectiveDeveloper()) return showToast('استيراد البيانات الجماعي مخصص للمبرمج فقط 🔒');
      pendingImportRows = [];
      pendingImportStats = { total: 0, dup: 0, invalid: 0 };
      document.getElementById('excelImportInput').value = '';
      document.getElementById('importReviewSection').classList.add('hidden');
      document.getElementById('importErrorBox').classList.add('hidden');
      document.getElementById('confirmImportBtn').disabled = true;
      document.getElementById('confirmImportBtn').textContent = 'حفظ السجلات الجديدة فقط';
      document.getElementById('importExcelModal').classList.remove('hidden');
    }

    function closeImportExcelModal() {
      document.getElementById('importExcelModal').classList.add('hidden');
    }

    async function handleExcelImportFile(input) {
      const file = input.files?.[0];
      const errBox = document.getElementById('importErrorBox');
      errBox.classList.add('hidden');
      if (!file) return;

      try {
        // Refresh current records first so duplicate check is 100% up-to-date
        if (sb) {
          const { data } = await sb.from('complaints').select('*').order('created_at', { ascending: false });
          if (data) allComplaints = data;
        }

        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array' });
        const sheetName = wb.SheetNames[0];
        const rawRows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { defval: '' });

        if (!rawRows.length) {
          throw new Error('ملف Excel فارغ ولا يحتوي على بيانات.');
        }

        const existingCodes = new Set(allComplaints.map(c => String(c.ticket_code || '').trim().toUpperCase()));
        const existingKeys = new Set(allComplaints.map(c =>
          `${normalizeImportDigits(c.national_id)}|${String(c.service_type || '').trim()}|${String(c.issue_type || '').trim()}`
        ));
        const seenInFileCodes = new Set();
        const seenInFileKeys = new Set();

        const pick = (row, keys) => {
          for (const k of keys) {
            if (row[k] !== undefined && String(row[k]).trim() !== '') return String(row[k]).trim();
          }
          return '';
        };

        const previewItems = [];
        pendingImportRows = [];
        let dupCount = 0;
        let invalidCount = 0;

        rawRows.forEach((row, idx) => {
          const student_name = pick(row, ['اسم الطالب', 'الاسم', 'الاسم رباعي', 'student_name']);
          const national_id = normalizeImportDigits(pick(row, ['الرقم القومي', 'national_id']));
          const student_code = normalizeImportDigits(pick(row, ['كود الطالب', 'الكود', 'student_code'])) || '-';
          const grade = pick(row, ['الصف الدراسي', 'الصف', 'grade']);
          const rawSection = pick(row, ['القسم', 'section']);
          const section = rawSection.includes('لغات') ? 'لغات' : 'عربي';
          const rawTrack = pick(row, ['الشعبة', 'track']);
          const track = ['أدبي', 'علمي علوم', 'علمي رياضة'].includes(rawTrack) ? rawTrack : null;
          const rawLang = pick(row, ['اللغة الثانية', 'اللغة 2', 'second_language']);
          const second_language = rawLang.includes('ألماني') || rawLang.includes('الماني') ? 'ألماني' : 'فرنسي';
          const rawService = pick(row, ['الخدمة', 'service_type']);
          const service_type = rawService.includes('البريد') ? 'البريد المدرسي الموحد' : 'الاستمارة الإلكترونية';
          const issue_type = pick(row, ['نوع المشكلة', 'issue_type']) || (service_type === 'البريد المدرسي الموحد' ? 'مشكلة أخرى في البريد المدرسي الموحد' : 'مشكلة أخرى في الاستمارة الإلكترونية');
          const rawDesc = pick(row, ['وصف المشكلة', 'issue_description']) || issue_type;
          const extra_phone = normalizeImportDigits(pick(row, ['رقم هاتف إضافي', 'هاتف إضافي', 'extra_phone']));
          const alt_email = pick(row, ['البريد البديل', 'alt_email']);
          const whatsapp = normalizeImportDigits(pick(row, ['الواتساب', 'رقم الواتساب', 'الهاتف', 'whatsapp'])) || '01000000000';
          const current_address = pick(row, ['العنوان الحالي', 'العنوان', 'current_address']) || null;
          const police_station = pick(row, ['قسم الشرطة', 'police_station']) || null;
          const guardian_job = pick(row, ['مهنة ولي الأمر', 'guardian_job']) || null;
          const rawStatus = pick(row, ['الحالة', 'status']);
          const status = ['مفتوحة', 'قيد المتابعة', 'تم الحل'].includes(rawStatus) ? rawStatus : 'مفتوحة';
          const resolution = pick(row, ['الحل المتخذ', 'الحل', 'resolution']);
          const assigned_to = pick(row, ['المسؤول المتابع', 'assigned_to']) || currentAdminEmail;
          let ticket_code = pick(row, ['رقم الشكوى', 'ticket_code']).toUpperCase();

          // Validate required fields
          if (!student_name || !/^\d{14}$/.test(national_id) || !grade) {
            invalidCount++;
            previewItems.push({
              name: student_name || `صف #${idx + 2}`,
              nid: national_id || '—',
              gradeSec: `${grade || '—'} / ${section}`,
              service: service_type,
              badge: '<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 font-bold">مرفوض (بيانات ناقصة أو رقم قومي غير صحيح)</span>'
            });
            return;
          }

          const compositeKey = `${national_id}|${service_type}|${issue_type}`;
          const isDup = (ticket_code && (existingCodes.has(ticket_code) || seenInFileCodes.has(ticket_code)))
            || existingKeys.has(compositeKey)
            || seenInFileKeys.has(compositeKey);

          if (isDup) {
            dupCount++;
            previewItems.push({
              name: student_name,
              nid: national_id,
              gradeSec: `${grade} / ${section}`,
              service: service_type,
              badge: '<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold">موجود مسبقاً — سيتم تجاهله</span>'
            });
            return;
          }

          if (!ticket_code) {
            do {
              ticket_code = `ST-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
            } while (existingCodes.has(ticket_code) || seenInFileCodes.has(ticket_code));
          }
          seenInFileCodes.add(ticket_code);
          seenInFileKeys.add(compositeKey);

          const metaLines = [];
          if (extra_phone && extra_phone !== '-') metaLines.push(`رقم هاتف إضافي: ${extra_phone}`);
          if (alt_email && alt_email !== '-') metaLines.push(`البريد البديل: ${alt_email}`);
          const issue_description = (metaLines.length && !rawDesc.includes('\n---\n'))
            ? `${metaLines.join('\n')}\n---\n${rawDesc}`
            : rawDesc;

          pendingImportRows.push({
            ticket_code,
            student_name,
            national_id,
            student_code,
            grade,
            section,
            track,
            second_language,
            current_address: current_address === '-' ? null : current_address,
            police_station: police_station === '-' ? null : police_station,
            guardian_job: guardian_job === '-' ? null : guardian_job,
            whatsapp,
            service_type,
            issue_type,
            issue_description,
            id_card_path: 'manual_entry',
            photo_4x6_path: null,
            error_screenshot_path: null,
            status,
            resolution,
            assigned_to,
            source: 'استيراد Excel'
          });

          previewItems.push({
            name: student_name,
            nid: national_id,
            gradeSec: `${grade} / ${section}`,
            service: service_type,
            badge: '<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">جديد — سيُحفظ ✓</span>'
          });
        });

        pendingImportStats = { total: rawRows.length, dup: dupCount, invalid: invalidCount };
        document.getElementById('impTotalCount').textContent = rawRows.length;
        document.getElementById('impNewCount').textContent = pendingImportRows.length;
        document.getElementById('impDupCount').textContent = dupCount;
        document.getElementById('impInvalidCount').textContent = invalidCount;

        document.getElementById('impPreviewBody').innerHTML = previewItems.slice(0, 100).map(it => `
          <tr>
            <td class="py-2 px-2.5 font-bold text-slate-800">${it.name}</td>
            <td class="py-2 px-2.5 font-mono text-slate-600">${it.nid}</td>
            <td class="py-2 px-2.5 text-slate-600">${it.gradeSec}</td>
            <td class="py-2 px-2.5 text-slate-600">${it.service}</td>
            <td class="py-2 px-2.5">${it.badge}</td>
          </tr>
        `).join('') + (previewItems.length > 100
          ? `<tr><td colspan="5" class="py-2 text-center text-slate-400">... يتم عرض أول 100 صف من إجمالي ${previewItems.length} صف</td></tr>`
          : '');

        document.getElementById('importReviewSection').classList.remove('hidden');
        const btn = document.getElementById('confirmImportBtn');
        btn.disabled = pendingImportRows.length === 0;
        btn.textContent = pendingImportRows.length
          ? `حفظ ${pendingImportRows.length} سجل جديد فقط`
          : 'لا توجد سجلات جديدة للحفظ';
      } catch (err) {
        errBox.textContent = 'تعذر قراءة الملف: ' + (err.message || 'تأكد أن الملف بصيغة Excel صحيحة');
        errBox.classList.remove('hidden');
      }
    }

    async function confirmExcelImport() {
      if (!pendingImportRows.length) return;
      const btn = document.getElementById('confirmImportBtn');
      const errBox = document.getElementById('importErrorBox');
      btn.disabled = true;
      btn.textContent = 'جارٍ حفظ السجلات الجديدة...';
      errBox.classList.add('hidden');

      try {
        if (sb) {
          for (let i = 0; i < pendingImportRows.length; i += 50) {
            const batch = pendingImportRows.slice(i, i + 50);
            const { error } = await sb.from('complaints').insert(batch);
            if (error) throw new Error(error.message);
          }
        } else {
          const stamped = pendingImportRows.map(r => ({ ...r, id: crypto.randomUUID(), created_at: new Date().toISOString() }));
          allComplaints = [...stamped, ...allComplaints];
          localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(allComplaints));
        }

        const savedCount = pendingImportRows.length;
        const skippedCount = pendingImportStats.dup;
        closeImportExcelModal();
        await loadComplaints();
        showToast(`تم حفظ ${savedCount} سجل جديد بنجاح وتجاهل ${skippedCount} سجل موجود مسبقاً`);
      } catch (err) {
        errBox.textContent = 'حدث خطأ أثناء الحفظ: ' + (err.message || 'خطأ غير متوقع');
        errBox.classList.remove('hidden');
        btn.disabled = false;
        btn.textContent = `حفظ ${pendingImportRows.length} سجل جديد فقط`;
      }
    }

    function exportToExcel(exportAll = false) {
      const source = exportAll ? allComplaints : getFilteredComplaints();
      if (!source.length) return showToast('لا توجد بيانات لتصديرها');

      const buf = buildExcelArrayBuffer(source);
      const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `شكاوى_الاستمارة_والبريد_${new Date().toISOString().slice(0,10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }

    function setDeviceMode(mode, save = false) {
      document.body.classList.remove('mode-desktop', 'mode-mobile');
      document.body.classList.add(mode === 'mobile' ? 'mode-mobile' : 'mode-desktop');
      document.querySelectorAll('[data-device-mode]').forEach(btn => {
        btn.classList.toggle('active-mode', btn.dataset.deviceMode === mode);
      });
      if (save) localStorage.setItem('school_ui_device_mode', mode);
      setTimeout(() => {
        if (gradeChartInstance) gradeChartInstance.resize();
        if (serviceChartInstance) serviceChartInstance.resize();
      }, 150);
    }

    const savedAdminMode = localStorage.getItem('school_ui_device_mode');
    setDeviceMode(savedAdminMode || (window.innerWidth < 900 ? 'mobile' : 'desktop'), false);
    updateSoundButtonUI();
    renderQuickSolutionChipsUI();
    renderSettingsQuickList();
    populateManualIssues();

    /* ================= V13 FEATURES: NID PARSER, ACTIVITY LOG, HANDOVER A4 SHEET, DEADLINE PRESET, FULL BACKUP ================= */
    const ADMIN_EGYPT_GOVS = {
      '01':'القاهرة','02':'الإسكندرية','03':'بورسعيد','04':'السويس','11':'دمياط','12':'الدقهلية',
      '13':'الشرقية','14':'القليوبية','15':'كفر الشيخ','16':'الغربية','17':'المنوفية','18':'البحيرة',
      '19':'الإسماعيلية','21':'الجيزة','22':'بني سويف','23':'الفيوم','24':'المنيا','25':'أسيوط',
      '26':'سوهاج','27':'قنا','28':'أسوان','29':'الأقصر','31':'البحر الأحمر','32':'الوادي الجديد',
      '33':'مطروح','34':'شمال سيناء','35':'جنوب سيناء','88':'خارج الجمهورية'
    };

    function parseAdminNationalId(raw) {
      const nid = String(raw || '').trim();
      if (!/^\d{14}$/.test(nid)) return { valid: false, error: 'غير مكتمل (ليس 14 رقماً)' };
      const century = nid[0] === '2' ? 1900 : (nid[0] === '3' ? 2000 : null);
      if (!century) return { valid: false, error: 'رقم القرن غير صحيح' };
      const year = century + parseInt(nid.slice(1, 3), 10);
      const month = parseInt(nid.slice(3, 5), 10);
      const day = parseInt(nid.slice(5, 7), 10);
      const gov = ADMIN_EGYPT_GOVS[nid.slice(7, 9)];
      if (!gov) return { valid: false, error: 'كود محافظة غير صحيح' };
      const dt = new Date(year, month - 1, day);
      if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) {
        return { valid: false, error: 'تاريخ ميلاد غير صحيح' };
      }
      const gender = parseInt(nid[12], 10) % 2 === 1 ? 'ذكر' : 'أنثى';
      const dob = `${year}/${String(month).padStart(2, '0')}/${String(day).padStart(2, '0')}`;
      return { valid: true, dob, gender, gov };
    }

    function renderAdminNidBadge(nid) {
      const res = parseAdminNationalId(nid);
      if (res.valid) {
        return `<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">✓ ميلاد: ${res.dob} • ${res.gender} • ${res.gov}</span>`;
      }
      return `<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-extrabold">⚠️ رقم قومي غير سليم (${res.error})</span>`;
    }

    function appendActivityLog(existingLog, action, note = '') {
      const arr = Array.isArray(existingLog) ? [...existingLog] : [];
      arr.push({
        at: new Date().toISOString(),
        actor: currentAdminEmail || 'الإدارة',
        action,
        note
      });
      return arr.slice(-30);
    }

    function renderActivityLogUI(c) {
      const box = document.getElementById('d_activity_log');
      if (!box) return;
      const items = [];
      if (c.created_at) {
        items.push({ at: c.created_at, actor: c.source || 'بوابة الطالب', action: 'إنشاء وتسجيل الشكوى', note: `${c.service_type} — ${c.issue_type}` });
      }
      if (Array.isArray(c.activity_log)) {
        c.activity_log.forEach(ev => items.push(ev));
      }
      if (c.resolved_at && !(c.activity_log || []).some(e => /تم الحل/.test(e.action || ''))) {
        items.push({ at: c.resolved_at, actor: c.assigned_to || 'الإدارة', action: 'إغلاق وحل الشكوى', note: '' });
      }
      if (!items.length) {
        box.innerHTML = '<div class="text-slate-400 text-center py-2">لا توجد حركات مسجلة بعد.</div>';
        return;
      }
      box.innerHTML = items.reverse().map(ev => `
        <div class="flex items-start justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200/80">
          <div>
            <span class="font-extrabold text-teal-800">${ev.action || 'تحديث'}</span>
            <span class="text-slate-500"> • بواسطة: ${ev.actor || '—'}</span>
            ${ev.note ? `<div class="text-slate-600 mt-0.5">${ev.note}</div>` : ''}
          </div>
          <span class="font-mono text-[10px] text-slate-400 shrink-0">${ev.at ? new Date(ev.at).toLocaleString('ar-EG') : ''}</span>
        </div>
      `).join('');
    }

    function setPresetDeadline2026() {
      const dlEl = document.getElementById('s_deadline_at');
      if (dlEl) dlEl.value = '2026-12-31T23:59';
    }

    function clearDeadlineInput() {
      const dlEl = document.getElementById('s_deadline_at');
      if (dlEl) dlEl.value = '';
    }

    function openHandoverSheetModal() {
      renderHandoverSheetPreview();
      document.getElementById('handoverSheetModal').classList.remove('hidden');
    }

    function closeHandoverSheetModal() {
      document.getElementById('handoverSheetModal').classList.add('hidden');
    }

    function renderHandoverSheetPreview() {
      const scope = document.querySelector('input[name="handoverScope"]:checked')?.value || 'resolved';
      let rows = getFilteredComplaints();
      if (scope === 'resolved') rows = rows.filter(r => r.status === 'تم الحل');
      const badge = document.getElementById('handoverCountBadge');
      if (badge) badge.textContent = `عدد الطلاب بالكشف: ${rows.length}`;
      const area = document.getElementById('handoverSheetPrintArea');
      if (!area) return;

      const schoolName = currentSettings.school_name || 'المدرسة';
      const eduAdmin = currentSettings.education_admin || 'الإدارة التعليمية';
      const todayStr = new Date().toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' });
      const rLogo = currentSettings.right_logo_url ? `<img src="${currentSettings.right_logo_url}" class="h-14 w-14 object-contain" />` : '';
      const lLogo = currentSettings.left_logo_url ? `<img src="${currentSettings.left_logo_url}" class="h-14 w-14 object-contain" />` : '';

      area.innerHTML = `
        <div class="flex items-center justify-between border-b-2 border-slate-800 pb-3">
          <div class="w-16 flex justify-start">${rLogo}</div>
          <div class="text-center space-y-0.5">
            <div class="text-base font-extrabold text-slate-900">${schoolName}</div>
            <div class="text-xs font-bold text-slate-600">${eduAdmin}</div>
            <div class="text-sm font-extrabold text-teal-800 pt-1">كشف تسليم وتوقيع الاستمارات الإلكترونية (${scope === 'resolved' ? 'الشكاوى المحلولة' : 'السجل المفلتر'})</div>
            <div class="text-[11px] text-slate-500">تاريخ الطباعة: ${todayStr} — إجمالي الطلاب: ${rows.length}</div>
          </div>
          <div class="w-16 flex justify-end">${lLogo}</div>
        </div>
        ${rows.length ? `
          <table class="w-full border-collapse border border-slate-400 text-right text-[11px]">
            <thead>
              <tr class="bg-slate-100 text-slate-800 font-extrabold">
                <th class="border border-slate-400 px-2 py-2 text-center w-8">م</th>
                <th class="border border-slate-400 px-2 py-2">اسم الطالب</th>
                <th class="border border-slate-400 px-2 py-2">الصف / القسم</th>
                <th class="border border-slate-400 px-2 py-2 text-center">الرقم القومي</th>
                <th class="border border-slate-400 px-2 py-2 text-center">رقم الشكوى</th>
                <th class="border border-slate-400 px-2 py-2 text-center w-36">التوقيع بالاستلام</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map((r, i) => `
                <tr>
                  <td class="border border-slate-400 px-2 py-2 text-center font-bold">${i + 1}</td>
                  <td class="border border-slate-400 px-2 py-2 font-bold text-slate-900">${r.student_name}</td>
                  <td class="border border-slate-400 px-2 py-2">${r.grade} (${r.section})</td>
                  <td class="border border-slate-400 px-2 py-2 text-center font-mono">${r.national_id}</td>
                  <td class="border border-slate-400 px-2 py-2 text-center font-mono">${r.ticket_code}</td>
                  <td class="border border-slate-400 px-2 py-2 h-9"></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        ` : `<div class="text-center py-8 text-slate-400 font-bold">لا توجد شكاوى مطابقة لعرضها في الكشف حالياً.</div>`}
        <div class="grid grid-cols-2 gap-6 pt-6 text-center text-xs font-extrabold text-slate-800">
          <div>توقيع مسؤول الإحصاء / شئون الطلاب<br/><span class="inline-block mt-6 border-b border-dashed border-slate-400 w-44"></span></div>
          <div>يعتمد مدير المدرسة<br/><span class="inline-block mt-6 border-b border-dashed border-slate-400 w-44"></span></div>
        </div>
      `;
    }

    function printHandoverSheet() {
      const content = document.getElementById('handoverSheetPrintArea')?.innerHTML || '';
      const w = window.open('', '_blank', 'width=960,height=780');
      if (!w) return showToast('يرجى السماح بالنوافذ المنبثقة للطباعة');
      w.document.write(`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>كشف تسليم الاستمارات</title>
        <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap" rel="stylesheet">
        <script src="https://cdn.tailwindcss.com"><\/script>
        <style>body{font-family:'Cairo',sans-serif;padding:18px;}@media print{body{padding:0;}@page{size:A4 portrait;margin:12mm;}}</style>
      </head><body>${content}<script>setTimeout(()=>window.print(),450);<\/script></body></html>`);
      w.document.close();
    }

    function downloadFullJsonBackup() {
      const stamp = new Date().toISOString().slice(0, 10);
      const bundle = {
        exported_at: new Date().toISOString(),
        school_name: currentSettings.school_name || 'المدرسة',
        total_complaints: allComplaints.length,
        school_settings: currentSettings,
        complaints: allComplaints
      };
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `school_support_backup_${stamp}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(`تم تنزيل النسخة الاحتياطية الكاملة (${allComplaints.length} شكوى) ✓`);
    }

    function downloadFullExcelBackup() {
      if (typeof XLSX === 'undefined') return showToast('مكتبة Excel غير محمّلة حالياً');
      const stamp = new Date().toISOString().slice(0, 10);
      const rows = allComplaints.map((c, idx) => {
        const meta = parseComplaintMeta(c.issue_description);
        return {
          'م': idx + 1,
          'رقم الشكوى': c.ticket_code,
          'اسم الطالب': c.student_name,
          'الرقم القومي': c.national_id,
          'كود الطالب': c.student_code,
          'القسم': c.section,
          'الصف': c.grade,
          'الشعبة': c.track || '',
          'اللغة الثانية': c.second_language || '',
          'الواتساب': c.whatsapp,
          'هاتف إضافي': meta.extraPhone || '',
          'البريد البديل': meta.altEmail || '',
          'العنوان': c.current_address || '',
          'قسم الشرطة': c.police_station || '',
          'مهنة ولي الأمر': c.guardian_job || '',
          'الخدمة': c.service_type,
          'نوع المشكلة': c.issue_type,
          'وصف المشكلة': meta.cleanDesc,
          'الحالة': c.status,
          'الرد والحل': c.resolution || '',
          'الملاحظات الداخلية السرية': c.internal_notes || '',
          'المسؤول المتابع': c.assigned_to || '',
          'تاريخ التسجيل': c.created_at ? new Date(c.created_at).toLocaleString('ar-EG') : ''
        };
      });
      const wb = XLSX.utils.book_new();
      const ws1 = XLSX.utils.json_to_sheet(rows);
      XLSX.utils.book_append_sheet(wb, ws1, 'سجل الشكاوى الكامل');

      const summary = [
        { 'البند': 'إجمالي الشكاوى', 'العدد': allComplaints.length },
        { 'البند': 'مفتوحة', 'العدد': allComplaints.filter(x => x.status === 'مفتوحة').length },
        { 'البند': 'قيد المتابعة', 'العدد': allComplaints.filter(x => x.status === 'قيد المتابعة').length },
        { 'البند': 'تم الحل', 'العدد': allComplaints.filter(x => x.status === 'تم الحل').length },
        { 'البند': 'قسم عربي', 'العدد': allComplaints.filter(x => x.section === 'عربي').length },
        { 'البند': 'قسم لغات', 'العدد': allComplaints.filter(x => x.section === 'لغات').length }
      ];
      const ws2 = XLSX.utils.json_to_sheet(summary);
      XLSX.utils.book_append_sheet(wb, ws2, 'ملخص الإحصائيات');
      XLSX.writeFile(wb, `school_support_full_archive_${stamp}.xlsx`);
      showToast(`تم تنزيل نسخة الإكسل الشاملة (${allComplaints.length} شكوى) ✓`);
    }


    /* ================= V14 FEATURES: URGENT PINNING, BOTTLENECK ANALYTICS, EXEC A4 REPORT, MODAL NAV & KEYBOARD SHORTCUTS ================= */
    function openUrgentComplaints() {
      showView('complaints');
      const cb = document.getElementById('filterUrgent');
      if (cb) { cb.checked = true; renderComplaintsTable(); }
    }

    async function toggleUrgentComplaint(id) {
      const c = allComplaints.find(x => x.id === id);
      if (!c) return;
      const nextVal = !Boolean(c.is_urgent);
      c.is_urgent = nextVal;
      if (sb) {
        const { error } = await sb.from('complaints').update({ is_urgent: nextVal }).eq('id', id);
        if (error) {
          showToast('لتثبيت العاجل دائماً يرجى تشغيل كود SQL الخاص بالتحديث أولاً');
        }
      } else {
        localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(allComplaints));
      }
      updateKPIs();
      renderComplaintsTable();
      showToast(nextVal ? 'تم تمييز الشكوى كعاجلة وتثبيتها بالأعلى 🔥' : 'تم إلغاء تمييز العاجل');
    }

    function getDetailNavList() {
      return getFilteredComplaints().sort((a, b) => {
        const aPin = (a.is_urgent && a.status !== 'تم الحل') ? 1 : 0;
        const bPin = (b.is_urgent && b.status !== 'تم الحل') ? 1 : 0;
        if (bPin !== aPin) return bPin - aPin;
        return new Date(b.created_at || 0) - new Date(a.created_at || 0);
      });
    }

    function updateDetailNavControls() {
      const list = getDetailNavList();
      const idx = list.findIndex(x => x.id === selectedComplaintId);
      const posEl = document.getElementById('d_navPos');
      const prevBtn = document.getElementById('d_prevBtn');
      const nextBtn = document.getElementById('d_nextBtn');
      if (posEl) posEl.textContent = idx >= 0 ? `${idx + 1} / ${list.length}` : '';
      if (prevBtn) prevBtn.disabled = idx <= 0;
      if (nextBtn) nextBtn.disabled = idx < 0 || idx >= list.length - 1;
    }

    function navigateDetailModal(step) {
      const list = getDetailNavList();
      const idx = list.findIndex(x => x.id === selectedComplaintId);
      const nextIdx = idx + step;
      if (nextIdx >= 0 && nextIdx < list.length) {
        openDetailModal(list[nextIdx].id);
      }
    }

    function renderBottleneckAnalytics() {
      const issuesBox = document.getElementById('bottleneckTopIssues');
      const gradesBox = document.getElementById('bottleneckOpenGrades');
      if (!issuesBox || !gradesBox) return;

      const issueCounts = {};
      allComplaints.forEach(c => {
        const k = c.issue_type || 'غير محدد';
        issueCounts[k] = (issueCounts[k] || 0) + 1;
      });
      const topIssues = Object.entries(issueCounts).sort((a, b) => b[1] - a[1]).slice(0, 3);
      const maxIssue = topIssues[0]?.[1] || 1;

      issuesBox.innerHTML = topIssues.length ? topIssues.map(([name, cnt]) => {
        const pct = Math.round((cnt / maxIssue) * 100);
        const safeName = name.replace(/'/g, "\\'");
        return `
          <button type="button" onclick="jumpFilterByIssue('${safeName}')" class="w-full text-right group">
            <div class="flex items-center justify-between gap-2 mb-1">
              <span class="font-bold text-slate-800 group-hover:text-teal-700 truncate">${name}</span>
              <span class="font-extrabold text-teal-800 bg-teal-100 px-2 py-0.5 rounded-full shrink-0">${cnt}</span>
            </div>
            <div class="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
              <div class="bg-teal-600 h-1.5 rounded-full" style="width:${pct}%"></div>
            </div>
          </button>
        `;
      }).join('') : '<div class="text-slate-400">لا توجد بيانات كافية بعد.</div>';

      const openGradeCounts = {};
      allComplaints.filter(c => c.status !== 'تم الحل').forEach(c => {
        const key = `${c.grade}||${c.section}`;
        openGradeCounts[key] = (openGradeCounts[key] || 0) + 1;
      });
      const topGrades = Object.entries(openGradeCounts).sort((a, b) => b[1] - a[1]).slice(0, 3);
      const maxGrade = topGrades[0]?.[1] || 1;

      gradesBox.innerHTML = topGrades.length ? topGrades.map(([key, cnt]) => {
        const [grade, section] = key.split('||');
        const pct = Math.round((cnt / maxGrade) * 100);
        return `
          <button type="button" onclick="jumpFilterByGradeSection('${grade}', '${section}')" class="w-full text-right group">
            <div class="flex items-center justify-between gap-2 mb-1">
              <span class="font-bold text-slate-800 group-hover:text-amber-800">${grade} (${section})</span>
              <span class="font-extrabold text-amber-900 bg-amber-200 px-2 py-0.5 rounded-full shrink-0">${cnt} مفتوحة</span>
            </div>
            <div class="w-full bg-amber-100 rounded-full h-1.5 overflow-hidden">
              <div class="bg-amber-500 h-1.5 rounded-full" style="width:${pct}%"></div>
            </div>
          </button>
        `;
      }).join('') : '<div class="text-emerald-700 font-bold">ممتاز! لا توجد اختناقات مفتوحة حالياً ✓</div>';
    }

    function jumpFilterByIssue(issueName) {
      showView('complaints');
      const sel = document.getElementById('filterIssue');
      if (sel) { sel.value = issueName; renderComplaintsTable(); }
    }

    function jumpFilterByGradeSection(grade, section) {
      showView('complaints');
      const g = document.getElementById('filterGrade');
      const s = document.getElementById('filterSection');
      const st = document.getElementById('filterStatus');
      if (g) g.value = grade;
      if (s) s.value = section;
      if (st) st.value = '';
      renderComplaintsTable();
    }

    function printExecutiveOnePageSummary() {
      const total = allComplaints.length;
      const resolved = allComplaints.filter(c => c.status === 'تم الحل').length;
      const pending = total - resolved;
      const rate = total ? Math.round((resolved / total) * 100) : 0;

      const resolvedWithTime = allComplaints.filter(c => c.status === 'تم الحل' && c.created_at && c.resolved_at);
      const avgHrs = resolvedWithTime.length
        ? (resolvedWithTime.reduce((sum, c) => sum + Math.max(0, (new Date(c.resolved_at) - new Date(c.created_at)) / 3600000), 0) / resolvedWithTime.length).toFixed(1)
        : '—';

      const secStats = ['عربي', 'لغات'].map(sec => {
        const list = allComplaints.filter(c => c.section === sec);
        const sol = list.filter(c => c.status === 'تم الحل').length;
        return { sec, total: list.length, sol, pen: list.length - sol, pct: list.length ? Math.round((sol / list.length) * 100) : 0 };
      });

      const issueMap = {};
      allComplaints.forEach(c => { issueMap[c.issue_type] = (issueMap[c.issue_type] || 0) + 1; });
      const topIssues = Object.entries(issueMap).sort((a, b) => b[1] - a[1]).slice(0, 5);

      const schoolName = currentSettings.school_name || 'المدرسة';
      const eduAdmin = currentSettings.education_admin || 'الإدارة التعليمية';
      const todayStr = new Date().toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' });
      const rLogo = currentSettings.right_logo_url ? `<img src="${currentSettings.right_logo_url}" class="h-14 w-14 object-contain" />` : '';
      const lLogo = currentSettings.left_logo_url ? `<img src="${currentSettings.left_logo_url}" class="h-14 w-14 object-contain" />` : '';

      const w = window.open('', '_blank', 'width=960,height=800');
      if (!w) return showToast('يرجى السماح بالنوافذ المنبثقة للطباعة');
      w.document.write(`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>التقرير التنفيذي — ${schoolName}</title>
        <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap" rel="stylesheet">
        <script src="https://cdn.tailwindcss.com"><\/script>
        <style>body{font-family:'Cairo',sans-serif;padding:24px;}@media print{body{padding:0;}@page{size:A4 portrait;margin:14mm;}}</style>
      </head><body class="text-slate-800 space-y-5">
        <div class="flex items-center justify-between border-b-2 border-slate-900 pb-3">
          <div class="w-16">${rLogo}</div>
          <div class="text-center">
            <h1 class="text-xl font-extrabold text-slate-900">${schoolName}</h1>
            <div class="text-xs font-bold text-slate-600">${eduAdmin}</div>
            <div class="text-base font-extrabold text-teal-800 mt-1">التقرير التنفيذي لمتابعة الاستمارة الإلكترونية والبريد الموحد</div>
            <div class="text-xs text-slate-500">تاريخ التقرير: ${todayStr}</div>
          </div>
          <div class="w-16 flex justify-end">${lLogo}</div>
        </div>

        <div class="grid grid-cols-4 gap-3 text-center">
          <div class="border border-slate-300 rounded-xl p-3 bg-slate-50"><div class="text-xs text-slate-500 font-bold">إجمالي الشكاوى</div><div class="text-2xl font-extrabold text-slate-900 mt-1">${total}</div></div>
          <div class="border border-emerald-300 rounded-xl p-3 bg-emerald-50"><div class="text-xs text-emerald-700 font-bold">تم الحل (${rate}%)</div><div class="text-2xl font-extrabold text-emerald-700 mt-1">${resolved}</div></div>
          <div class="border border-amber-300 rounded-xl p-3 bg-amber-50"><div class="text-xs text-amber-800 font-bold">قيد المتابعة / مفتوحة</div><div class="text-2xl font-extrabold text-amber-700 mt-1">${pending}</div></div>
          <div class="border border-sky-300 rounded-xl p-3 bg-sky-50"><div class="text-xs text-sky-800 font-bold">متوسط زمن الحل</div><div class="text-2xl font-extrabold text-sky-800 mt-1">${avgHrs} <span class="text-xs">ساعة</span></div></div>
        </div>

        <div>
          <h2 class="text-sm font-extrabold text-slate-800 mb-2">أولاً: مقارنة الأداء بين قسم عربي وقسم لغات</h2>
          <table class="w-full border-collapse border border-slate-400 text-xs text-center">
            <thead class="bg-slate-100 font-extrabold">
              <tr><th class="border border-slate-400 p-2">القسم</th><th class="border border-slate-400 p-2">إجمالي الشكاوى</th><th class="border border-slate-400 p-2">تم الحل</th><th class="border border-slate-400 p-2">متبقي</th><th class="border border-slate-400 p-2">نسبة الإنجاز</th></tr>
            </thead>
            <tbody>
              ${secStats.map(s => `<tr><td class="border border-slate-400 p-2 font-extrabold">${s.sec}</td><td class="border border-slate-400 p-2 font-bold">${s.total}</td><td class="border border-slate-400 p-2 text-emerald-700 font-bold">${s.sol}</td><td class="border border-slate-400 p-2 text-amber-700 font-bold">${s.pen}</td><td class="border border-slate-400 p-2 font-extrabold">${s.pct}%</td></tr>`).join('')}
            </tbody>
          </table>
        </div>

        <div>
          <h2 class="text-sm font-extrabold text-slate-800 mb-2">ثانياً: أكثر المشكلات تكراراً</h2>
          <table class="w-full border-collapse border border-slate-400 text-xs text-right">
            <thead class="bg-slate-100 font-extrabold">
              <tr><th class="border border-slate-400 p-2 w-10 text-center">م</th><th class="border border-slate-400 p-2">نوع المشكلة</th><th class="border border-slate-400 p-2 w-24 text-center">العدد</th></tr>
            </thead>
            <tbody>
              ${topIssues.map(([t, c], i) => `<tr><td class="border border-slate-400 p-2 text-center font-bold">${i + 1}</td><td class="border border-slate-400 p-2 font-bold">${t}</td><td class="border border-slate-400 p-2 text-center font-extrabold">${c}</td></tr>`).join('')}
            </tbody>
          </table>
        </div>

        <div class="grid grid-cols-2 gap-8 pt-10 text-center text-xs font-extrabold">
          <div>إعداد: فريق الدعم الفني والإحصاء<br/><span class="inline-block mt-8 border-b border-dashed border-slate-400 w-48"></span></div>
          <div>يعتمد / المدير التنفيذي للمدارس<br/><span class="inline-block mt-8 border-b border-dashed border-slate-400 w-48"></span></div>
        </div>
        <script>setTimeout(()=>window.print(),450);<\/script>
      </body></html>`);
      w.document.close();
    }

    // Global Admin Keyboard Shortcuts
    document.addEventListener('keydown', (e) => {
      const detailOpen = !document.getElementById('detailModal')?.classList.contains('hidden');
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      const typing = tag === 'input' || tag === 'textarea' || tag === 'select';

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && detailOpen) {
        e.preventDefault();
        saveComplaintUpdate();
        return;
      }
      if (e.key === 'Escape') {
        if (detailOpen) closeDetailModal();
        else if (!document.getElementById('editComplaintModal')?.classList.contains('hidden')) closeEditComplaintModal();
        else if (!document.getElementById('handoverSheetModal')?.classList.contains('hidden')) closeHandoverSheetModal();
        else if (!document.getElementById('qrPosterModal')?.classList.contains('hidden')) closeQrPosterModal();
        else if (!document.getElementById('resetModal')?.classList.contains('hidden')) closeResetModal();
        return;
      }
      if (typing) return;
      if (e.key === '/') {
        e.preventDefault();
        showView('complaints');
        setTimeout(() => document.getElementById('filterSearch')?.focus(), 50);
      } else if (detailOpen && e.key === 'ArrowRight') {
        e.preventDefault();
        navigateDetailModal(-1);
      } else if (detailOpen && e.key === 'ArrowLeft') {
        e.preventDefault();
        navigateDetailModal(1);
      }
    });


    /* ================= V15 FEATURE: MULTI-VIDEO TUTORIAL MANAGER ================= */
    function getTutorialVideosList() {
      return Array.isArray(currentSettings.tutorial_videos) ? currentSettings.tutorial_videos : [];
    }

    function renderSettingsVideoList() {
      const box = document.getElementById('settingsVideoList');
      const badge = document.getElementById('adminVideosCountBadge');
      if (!box) return;
      const list = getTutorialVideosList();
      const visibleCount = list.filter(v => v.active !== false).length;
      if (badge) badge.textContent = `${list.length} فيديو (${visibleCount} ظاهر للطلاب)`;
      if (!list.length) {
        box.innerHTML = '<div class="text-xs text-slate-400 bg-slate-50 border border-dashed border-slate-200 rounded-xl p-4 text-center">لم تتم إضافة فيديوهات بعد — أضف رابط فيديو بالأسفل وسيظهر للطلاب فوراً.</div>';
        return;
      }
      box.innerHTML = list.map((v, i) => {
        const isVis = v.active !== false;
        return `
          <div class="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border ${isVis ? 'border-indigo-200 bg-indigo-50/40' : 'border-slate-200 bg-slate-50 opacity-75'} text-xs">
            <div class="min-w-0 flex-1 space-y-0.5">
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-extrabold text-slate-900">${i + 1}. ${v.title || 'فيديو بدون عنوان'}</span>
                <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${isVis ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}">${isVis ? 'ظاهر للطلاب 👁️' : 'مخفي 🙈'}</span>
              </div>
              ${v.description ? `<div class="text-slate-600">${v.description}</div>` : ''}
              <a href="${v.url}" target="_blank" rel="noopener noreferrer" dir="ltr" class="inline-block font-mono text-[11px] text-indigo-700 hover:underline truncate max-w-full">${v.url}</a>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" onclick="moveTutorialVideo(${i}, -1)" ${i === 0 ? 'disabled' : ''} title="تحريك لأعلى" class="px-2 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-40 font-bold">▲</button>
              <button type="button" onclick="moveTutorialVideo(${i}, 1)" ${i === list.length - 1 ? 'disabled' : ''} title="تحريك لأسفل" class="px-2 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-40 font-bold">▼</button>
              <button type="button" onclick="toggleTutorialVideoActive(${i})" class="px-2.5 py-1 rounded-lg font-extrabold transition ${isVis ? 'bg-amber-100 hover:bg-amber-200 text-amber-900' : 'bg-emerald-600 hover:bg-emerald-700 text-white'}">${isVis ? 'إخفاء' : 'إظهار'}</button>
              <button type="button" onclick="deleteTutorialVideo(${i})" class="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold">حذف</button>
            </div>
          </div>
        `;
      }).join('');
    }

    async function persistTutorialVideosList(newList) {
      currentSettings.tutorial_videos = newList;
      if (sb) {
        const { error } = await sb.from('school_settings')
          .update({ tutorial_videos: newList, updated_at: new Date().toISOString() })
          .eq('id', 1);
        if (error) {
          showToast('تعذر حفظ الفيديوهات في Supabase — تأكد من تشغيل كود SQL الخاص بالفيديوهات أولاً');
          return;
        }
      } else {
        localStorage.setItem(DEMO_SETTINGS_KEY, JSON.stringify(currentSettings));
      }
      renderSettingsVideoList();
      showToast('تم تحديث مكتبة الفيديوهات وتطبيقها على بوابة الطلاب ✓');
    }

    function addTutorialVideo() {
      const title = (document.getElementById('newVideoTitle')?.value || '').trim();
      const url = (document.getElementById('newVideoUrl')?.value || '').trim();
      const description = (document.getElementById('newVideoDesc')?.value || '').trim();
      if (!title || !url) return showToast('يرجى إدخال عنوان الفيديو والرابط');
      if (!/^https?:\/\//i.test(url)) return showToast('يرجى إدخال رابط صحيح يبدأ بـ https://');
      const next = [...getTutorialVideosList(), { id: 'vid_' + Date.now(), title, url, description, active: true }];
      document.getElementById('newVideoTitle').value = '';
      document.getElementById('newVideoUrl').value = '';
      document.getElementById('newVideoDesc').value = '';
      persistTutorialVideosList(next);
    }

    function toggleTutorialVideoActive(idx) {
      const next = getTutorialVideosList().map((v, i) => i === idx ? { ...v, active: v.active === false } : v);
      persistTutorialVideosList(next);
    }

    function moveTutorialVideo(idx, dir) {
      const next = [...getTutorialVideosList()];
      const target = idx + dir;
      if (target < 0 || target >= next.length) return;
      [next[idx], next[target]] = [next[target], next[idx]];
      persistTutorialVideosList(next);
    }

    function deleteTutorialVideo(idx) {
      const next = getTutorialVideosList().filter((_, i) => i !== idx);
      persistTutorialVideosList(next);
    }


    /* ================= V16 FEATURE: DASHBOARD QUICK LINKS MANAGER ================= */
    const DEFAULT_DASHBOARD_LINKS = [
      { id: 'lnk_emis_student', label: 'بيانات تلميذ', url: 'https://student.emis.gov.eg/login', color: 'indigo', active: true },
      { id: 'lnk_emis_form', label: 'الاستمارة الإلكترونية', url: 'https://moe-register.emis.gov.eg/login', color: 'teal', active: true }
    ];

    const DASH_LINK_COLORS = {
      indigo: 'bg-indigo-700 hover:bg-indigo-800 text-white',
      teal: 'bg-teal-700 hover:bg-teal-800 text-white',
      emerald: 'bg-emerald-700 hover:bg-emerald-800 text-white',
      sky: 'bg-sky-700 hover:bg-sky-800 text-white',
      amber: 'bg-amber-600 hover:bg-amber-700 text-white',
      purple: 'bg-purple-700 hover:bg-purple-800 text-white',
      rose: 'bg-rose-700 hover:bg-rose-800 text-white',
      slate: 'bg-slate-800 hover:bg-slate-900 text-white'
    };

    function getDashboardLinksList() {
      return Array.isArray(currentSettings.dashboard_links) ? currentSettings.dashboard_links : DEFAULT_DASHBOARD_LINKS;
    }

    function renderDashboardQuickLinks() {
      const wrap = document.getElementById('dashboardQuickLinksWrap');
      if (!wrap) return;
      const visible = getDashboardLinksList().filter(item => item && item.active !== false && (item.url || '').trim());
      wrap.innerHTML = visible.map(item => {
        const cls = DASH_LINK_COLORS[item.color] || DASH_LINK_COLORS.indigo;
        return `<a href="${item.url}" target="_blank" rel="noopener noreferrer" class="px-4 py-2 rounded-xl ${cls} text-xs font-extrabold shadow-sm transition">${item.label || 'رابط'} ↗</a>`;
      }).join('');
    }

    function renderSettingsDashLinksList() {
      const box = document.getElementById('settingsDashLinksList');
      const badge = document.getElementById('adminDashLinksCountBadge');
      if (!box) return;
      const list = getDashboardLinksList();
      const visCount = list.filter(x => x.active !== false).length;
      if (badge) badge.textContent = `${list.length} زر (${visCount} ظاهر)`;

      if (!list.length) {
        box.innerHTML = '<div class="text-xs text-slate-400 bg-slate-50 border border-dashed border-slate-200 rounded-xl p-4 text-center">لا توجد أزرار روابط حالياً — أضف زراً جديداً من الأسفل.</div>';
        return;
      }

      box.innerHTML = list.map((item, i) => {
        const isVis = item.active !== false;
        const cls = DASH_LINK_COLORS[item.color] || DASH_LINK_COLORS.indigo;
        return `
          <div class="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border ${isVis ? 'border-teal-200 bg-teal-50/35' : 'border-slate-200 bg-slate-50 opacity-75'} text-xs">
            <div class="min-w-0 flex-1 space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold ${cls}">${item.label || 'رابط'} ↗</span>
                <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${isVis ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}">${isVis ? 'ظاهر 👁️' : 'مخفي 🙈'}</span>
              </div>
              <a href="${item.url}" target="_blank" rel="noopener noreferrer" dir="ltr" class="inline-block font-mono text-[11px] text-teal-800 hover:underline truncate max-w-full">${item.url}</a>
            </div>
            <div class="flex flex-wrap items-center gap-1.5 shrink-0">
              <button type="button" onclick="moveDashboardLink(${i}, -1)" ${i === 0 ? 'disabled' : ''} title="تحريك لأعلى" class="px-2 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-40 font-bold">▲</button>
              <button type="button" onclick="moveDashboardLink(${i}, 1)" ${i === list.length - 1 ? 'disabled' : ''} title="تحريك لأسفل" class="px-2 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-40 font-bold">▼</button>
              <button type="button" onclick="startEditDashboardLink(${i})" class="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-extrabold transition">تعديل ✎</button>
              <button type="button" onclick="toggleDashboardLinkActive(${i})" class="px-2.5 py-1 rounded-lg font-extrabold transition ${isVis ? 'bg-amber-100 hover:bg-amber-200 text-amber-900' : 'bg-emerald-600 hover:bg-emerald-700 text-white'}">${isVis ? 'إخفاء' : 'إظهار'}</button>
              <button type="button" onclick="deleteDashboardLink(${i})" class="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold">حذف</button>
            </div>
          </div>
        `;
      }).join('');
    }

    async function persistDashboardLinksList(newList) {
      currentSettings.dashboard_links = newList;
      renderDashboardQuickLinks();
      renderSettingsDashLinksList();
      if (sb) {
        const { error } = await sb.from('school_settings')
          .update({ dashboard_links: newList, updated_at: new Date().toISOString() })
          .eq('id', 1);
        if (error) {
          showToast('تم التطبيق مؤقتاً — يرجى تشغيل سطر SQL الخاص بعمود dashboard_links لحفظه دائماً');
          return;
        }
      } else {
        localStorage.setItem(DEMO_SETTINGS_KEY, JSON.stringify(currentSettings));
      }
      showToast('تم حفظ وتحديث أزرار لوحة التحكم بنجاح ✓');
    }

    function startEditDashboardLink(idx) {
      const list = getDashboardLinksList();
      const item = list[idx];
      if (!item) return;
      document.getElementById('editDashLinkIdx').value = String(idx);
      document.getElementById('newDashLinkLabel').value = item.label || '';
      document.getElementById('newDashLinkUrl').value = item.url || '';
      document.getElementById('newDashLinkColor').value = item.color || 'indigo';
      document.getElementById('saveDashLinkBtn').textContent = 'حفظ التعديل ✓';
      document.getElementById('cancelDashLinkEditBtn').classList.remove('hidden');
      document.getElementById('newDashLinkLabel').focus();
    }

    function cancelEditDashboardLink() {
      document.getElementById('editDashLinkIdx').value = '-1';
      document.getElementById('newDashLinkLabel').value = '';
      document.getElementById('newDashLinkUrl').value = '';
      document.getElementById('newDashLinkColor').value = 'indigo';
      document.getElementById('saveDashLinkBtn').textContent = '+ إضافة زر';
      document.getElementById('cancelDashLinkEditBtn').classList.add('hidden');
    }

    function saveDashboardLinkItem() {
      const label = (document.getElementById('newDashLinkLabel')?.value || '').trim();
      const url = (document.getElementById('newDashLinkUrl')?.value || '').trim();
      const color = document.getElementById('newDashLinkColor')?.value || 'indigo';
      const editIdx = parseInt(document.getElementById('editDashLinkIdx')?.value || '-1', 10);
      if (!label || !url) return showToast('يرجى إدخال اسم الزر والرابط');
      if (!/^https?:\/\//i.test(url)) return showToast('يرجى إدخال رابط صحيح يبدأ بـ https://');

      const list = [...getDashboardLinksList()];
      if (editIdx >= 0 && editIdx < list.length) {
        list[editIdx] = { ...list[editIdx], label, url, color };
      } else {
        list.push({ id: 'lnk_' + Date.now(), label, url, color, active: true });
      }
      cancelEditDashboardLink();
      persistDashboardLinksList(list);
    }

    function toggleDashboardLinkActive(idx) {
      const next = getDashboardLinksList().map((item, i) => i === idx ? { ...item, active: item.active === false } : item);
      persistDashboardLinksList(next);
    }

    function moveDashboardLink(idx, dir) {
      const next = [...getDashboardLinksList()];
      const target = idx + dir;
      if (target < 0 || target >= next.length) return;
      [next[idx], next[target]] = [next[target], next[idx]];
      cancelEditDashboardLink();
      persistDashboardLinksList(next);
    }

    function deleteDashboardLink(idx) {
      const next = getDashboardLinksList().filter((_, i) => i !== idx);
      cancelEditDashboardLink();
      persistDashboardLinksList(next);
    }

    // Ensure default buttons render immediately even before settings fetch completes
    renderDashboardQuickLinks();


    /* ================= V17 FEATURE: DEVELOPER VS STAFF ROLE-BASED ACCESS ================= */
    let previewAsStaff = false;

    function getDeveloperEmailsList() {
      const fromDb = Array.isArray(currentSettings.developer_emails) ? currentSettings.developer_emails : [];
      const fromCfg = Array.isArray(window.APP_CONFIG?.DEVELOPER_EMAILS) ? window.APP_CONFIG.DEVELOPER_EMAILS : [];
      return [...new Set([...fromDb, ...fromCfg].map(e => String(e || '').trim().toLowerCase()).filter(Boolean))];
    }

    function isTrueDeveloper() {
      if (isDemo) return true;
      const list = getDeveloperEmailsList();
      // If no developer has been locked in yet, allow current logged-in admin so they can claim ownership
      if (!list.length) return true;
      return list.includes(String(currentAdminEmail || '').trim().toLowerCase());
    }

    function isEffectiveDeveloper() {
      return isTrueDeveloper() && !previewAsStaff;
    }

    function applyUserRoleUI() {
      const trueDev = isTrueDeveloper();
      const effDev = isEffectiveDeveloper();
      document.body.classList.toggle('role-staff', !effDev);

      const badge = document.getElementById('roleBadge');
      const previewBtn = document.getElementById('toggleStaffPreviewBtn');
      const claimBtn = document.getElementById('claimDevBtn');

      if (badge) {
        if (effDev) {
          badge.className = 'mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-purple-900/80 text-purple-200 border border-purple-500/40';
          badge.textContent = '🛠️ واجهة المبرمج (تحكم كامل)';
        } else {
          badge.className = 'mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-teal-900/80 text-teal-200 border border-teal-500/40';
          badge.textContent = previewAsStaff ? '👁️ معاينة واجهة الموظف' : '👤 واجهة الموظف (حل الشكاوى)';
        }
      }

      if (previewBtn) {
        previewBtn.classList.toggle('hidden', !trueDev);
        previewBtn.textContent = previewAsStaff ? '🛠️ العودة لواجهة المبرمج' : '👁️ معاينة واجهة الموظف';
      }

      if (claimBtn) {
        const list = getDeveloperEmailsList();
        const needsClaim = !isDemo && list.length === 0 && Boolean(currentAdminEmail);
        claimBtn.classList.toggle('hidden', !needsClaim);
      }

      if (!effDev && !document.getElementById('view-settings')?.classList.contains('hidden')) {
        showView('dashboard');
      }
    }

    function toggleStaffPreviewMode() {
      if (!isTrueDeveloper()) return;
      previewAsStaff = !previewAsStaff;
      applyUserRoleUI();
      showToast(previewAsStaff ? 'تم التبديل إلى معاينة واجهة الموظف 👁️' : 'تمت العودة إلى واجهة المبرمج 🛠️');
    }

    function renderSettingsDevEmailsList() {
      const box = document.getElementById('settingsDevEmailsList');
      if (!box) return;
      const list = getDeveloperEmailsList();
      if (!list.length) {
        box.innerHTML = `
          <div class="text-xs bg-amber-50 border border-amber-300 text-amber-900 rounded-xl p-3 font-bold">
            ⚠️ لم يتم تثبيت بريد المبرمج بعد! اضغط على زر <strong>«🔒 تثبيت بريدي الحالي كمبرمج رئيسي»</strong> بالأعلى لقفل الإعدادات عليك وحدك قبل تسليم حسابات الموظفين.
          </div>
        `;
        return;
      }
      box.innerHTML = list.map((email, idx) => {
        const isMe = email === String(currentAdminEmail || '').trim().toLowerCase();
        return `
          <div class="flex items-center justify-between gap-2 bg-white border border-purple-200 rounded-xl px-3.5 py-2 text-xs">
            <div class="flex items-center gap-2 min-w-0">
              <span class="font-mono font-bold text-slate-800 truncate" dir="ltr">${email}</span>
              ${isMe ? '<span class="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 text-[10px] font-extrabold">حسابك الحالي</span>' : ''}
            </div>
            ${list.length > 1 ? `<button type="button" onclick="removeDeveloperEmail(${idx})" class="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold shrink-0">إزالة</button>` : '<span class="text-[10px] text-slate-400 font-bold">المبرمج الرئيسي</span>'}
          </div>
        `;
      }).join('');
    }

    async function persistDeveloperEmailsList(newList) {
      if (!isTrueDeveloper()) return;
      currentSettings.developer_emails = newList;
      applyUserRoleUI();
      renderSettingsDevEmailsList();
      if (sb) {
        const { error } = await sb.from('school_settings')
          .update({ developer_emails: newList, updated_at: new Date().toISOString() })
          .eq('id', 1);
        if (error) {
          showToast('يرجى تشغيل سطر SQL الخاص بعمود developer_emails في Supabase لحفظ الصلاحيات');
          return;
        }
      } else {
        localStorage.setItem(DEMO_SETTINGS_KEY, JSON.stringify(currentSettings));
      }
      showToast('تم حفظ وتحديث صلاحيات المبرمج بنجاح 🔒');
    }

    function claimCurrentAsDeveloper() {
      const me = String(currentAdminEmail || '').trim().toLowerCase();
      if (!me || !me.includes('@')) return showToast('سجّل الدخول بحسابك أولاً');
      const next = [...new Set([...getDeveloperEmailsList(), me])];
      persistDeveloperEmailsList(next);
    }

    function addDeveloperEmail() {
      const inp = document.getElementById('newDevEmailInput');
      const email = String(inp?.value || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showToast('يرجى إدخال بريد إلكتروني صحيح');
      const next = [...new Set([...getDeveloperEmailsList(), email])];
      if (inp) inp.value = '';
      persistDeveloperEmailsList(next);
    }

    function removeDeveloperEmail(idx) {
      const list = getDeveloperEmailsList();
      if (list.length <= 1) return showToast('لا يمكن إزالة آخر مبرمج من النظام');
      const next = list.filter((_, i) => i !== idx);
      persistDeveloperEmailsList(next);
    }


    /* ================= V18 FEATURES: STAFF PROFILES & GRANULAR PERMISSIONS, TEAM NOTICE, ACTIVE LOCK, 7-DAY TREND CHART ================= */
    function getStaffProfilesList() {
      return Array.isArray(currentSettings.staff_profiles) ? currentSettings.staff_profiles : [];
    }

    function getCurrentStaffProfile() {
      const me = String(currentAdminEmail || '').trim().toLowerCase();
      if (!me) return null;
      return getStaffProfilesList().find(s => String(s.email || '').trim().toLowerCase() === me) || null;
    }

    function getCurrentDisplayName() {
      const prof = getCurrentStaffProfile();
      return (prof && prof.name) ? prof.name : (currentAdminEmail || 'الدعم الفني');
    }

    function hasStaffPermission(permKey) {
      if (isEffectiveDeveloper()) return true;
      const prof = getCurrentStaffProfile();
      if (!prof) {
        // Default permissions for an authenticated staff user not explicitly listed
        return permKey !== 'can_delete';
      }
      return Boolean(prof.permissions?.[permKey]);
    }

    function applyStaffSectionScope(list) {
      if (isEffectiveDeveloper()) return list;
      const prof = getCurrentStaffProfile();
      if (!prof || !prof.section_scope || prof.section_scope === 'الكل') return list;
      return list.filter(c => c.section === prof.section_scope);
    }

    // Enhance applyUserRoleUI with granular permissions, disabled-account check & section scope badge
    const _origApplyUserRoleUI = applyUserRoleUI;
    applyUserRoleUI = function() {
      _origApplyUserRoleUI();
      const effDev = isEffectiveDeveloper();
      const prof = getCurrentStaffProfile();

      if (!effDev && !previewAsStaff && prof && prof.active === false) {
        alert('تم إيقاف حسابك مؤقتاً من قبل إدارة النظام. يرجى التواصل مع المسؤول.');
        logoutAdmin();
        return;
      }

      const nameLbl = document.getElementById('currentAdminLabel');
      if (nameLbl && prof?.name) nameLbl.textContent = `${prof.name} (${currentAdminEmail})`;

      const scopeBadge = document.getElementById('staffScopeBadge');
      if (scopeBadge) {
        if (!effDev && prof?.section_scope && prof.section_scope !== 'الكل') {
          scopeBadge.textContent = `📌 القسم المخصص: ${prof.section_scope} فقط`;
          scopeBadge.classList.remove('hidden');
        } else {
          scopeBadge.classList.add('hidden');
        }
      }

      document.body.classList.toggle('no-perm-edit', !hasStaffPermission('can_edit'));
      document.body.classList.toggle('no-perm-delete', !hasStaffPermission('can_delete'));
      document.body.classList.toggle('no-perm-export', !hasStaffPermission('can_export'));
      document.body.classList.toggle('no-perm-manual', !hasStaffPermission('can_manual_add'));
      document.body.classList.toggle('no-perm-bulk', !hasStaffPermission('can_bulk'));

      if (rawAllComplaints.length) {
        allComplaints = applyStaffSectionScope(rawAllComplaints);
        updateKPIs();
        renderBottleneckAnalytics();
        renderCharts();
          renderLatestTable();
        renderComplaintsTable();
      }
    };

    function renderInternalTeamNotice() {
      const bar = document.getElementById('internalTeamNoticeBanner');
      const txt = document.getElementById('internalTeamNoticeText');
      if (!bar || !txt) return;
      const show = Boolean(currentSettings.team_notice_active && (currentSettings.team_notice_text || '').trim());
      txt.textContent = (currentSettings.team_notice_text || '').trim();
      bar.classList.toggle('hidden', !show);
    }

    function renderSettingsStaffList() {
      const box = document.getElementById('settingsStaffList');
      const badge = document.getElementById('adminStaffCountBadge');
      if (!box) return;
      const list = getStaffProfilesList();
      if (badge) badge.textContent = `${list.length} موظف`;
      if (!list.length) {
        box.innerHTML = '<div class="text-xs text-slate-400 bg-slate-50 border border-dashed border-slate-200 rounded-xl p-4 text-center">لم تتم إضافة موظفين مخصصين بعد — أضف موظفاً من النموذج بالأسفل وحدد له القسم والصلاحيات.</div>';
        return;
      }
      box.innerHTML = list.map((s, i) => {
        const active = s.active !== false;
        const p = s.permissions || {};
        const permTags = [
          p.can_edit !== false ? 'تعديل' : null,
          p.can_export !== false ? 'تصدير' : null,
          p.can_manual_add !== false ? 'إضافة يدوية' : null,
          p.can_bulk !== false ? 'جماعي' : null,
          p.can_delete ? 'حذف' : null
        ].filter(Boolean);
        return `
          <div class="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border ${active ? 'border-teal-200 bg-teal-50/30' : 'border-slate-200 bg-slate-100 opacity-70'} text-xs">
            <div class="space-y-1 min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-extrabold text-slate-900">${s.name || 'موظف'}</span>
                <span class="font-mono text-[11px] text-slate-500" dir="ltr">${s.email}</span>
                <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-100 text-indigo-800">القسم: ${s.section_scope || 'الكل'}</span>
                <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${active ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-700'}">${active ? 'نشط ✓' : 'موقوف ⏸️'}</span>
              </div>
              <div class="text-[11px] text-slate-600">الصلاحيات: ${permTags.length ? permTags.join(' • ') : 'عرض وحل الشكاوى فقط'}</div>
            </div>
            <div class="flex flex-wrap items-center gap-1.5 shrink-0">
              <button type="button" onclick="startEditStaffProfile(${i})" class="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-extrabold">تعديل ✎</button>
              <button type="button" onclick="toggleStaffActive(${i})" class="px-2.5 py-1 rounded-lg font-extrabold ${active ? 'bg-amber-100 hover:bg-amber-200 text-amber-900' : 'bg-emerald-600 hover:bg-emerald-700 text-white'}">${active ? 'إيقاف' : 'تفعيل'}</button>
              <button type="button" onclick="deleteStaffProfile(${i})" class="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold">حذف</button>
            </div>
          </div>
        `;
      }).join('');
    }

    async function persistStaffProfilesList(newList) {
      if (!isTrueDeveloper()) return;
      currentSettings.staff_profiles = newList;
      renderSettingsStaffList();
      if (sb) {
        const { error } = await sb.from('school_settings')
          .update({ staff_profiles: newList, updated_at: new Date().toISOString() })
          .eq('id', 1);
        if (error) {
          showToast('يرجى تشغيل كود SQL الخاص بالإصدار v18 لحفظ قائمة الموظفين دائماً');
          return;
        }
      } else {
        localStorage.setItem(DEMO_SETTINGS_KEY, JSON.stringify(currentSettings));
      }
      showToast('تم حفظ بيانات وصلاحيات الموظفين بنجاح ✓');
    }

    function startEditStaffProfile(idx) {
      const s = getStaffProfilesList()[idx];
      if (!s) return;
      document.getElementById('editStaffIdx').value = String(idx);
      document.getElementById('newStaffName').value = s.name || '';
      document.getElementById('newStaffEmail').value = s.email || '';
      document.getElementById('newStaffPassword').value = '';
      document.getElementById('newStaffScope').value = s.section_scope || 'الكل';
      document.getElementById('permStaffEdit').checked = s.permissions?.can_edit !== false;
      document.getElementById('permStaffExport').checked = s.permissions?.can_export !== false;
      document.getElementById('permStaffManual').checked = s.permissions?.can_manual_add !== false;
      document.getElementById('permStaffBulk').checked = s.permissions?.can_bulk !== false;
      document.getElementById('permStaffDelete').checked = Boolean(s.permissions?.can_delete);
      document.getElementById('saveStaffBtn').textContent = 'حفظ تعديل الموظف ✓';
      document.getElementById('cancelStaffEditBtn').classList.remove('hidden');
      document.getElementById('newStaffName').focus();
    }

    function cancelEditStaffProfile() {
      document.getElementById('editStaffIdx').value = '-1';
      document.getElementById('newStaffName').value = '';
      document.getElementById('newStaffEmail').value = '';
      document.getElementById('newStaffPassword').value = '';
      document.getElementById('newStaffScope').value = 'الكل';
      document.getElementById('permStaffEdit').checked = true;
      document.getElementById('permStaffExport').checked = true;
      document.getElementById('permStaffManual').checked = true;
      document.getElementById('permStaffBulk').checked = true;
      document.getElementById('permStaffDelete').checked = false;
      document.getElementById('saveStaffBtn').textContent = '+ إضافة موظف وحفظ الصلاحيات';
      document.getElementById('cancelStaffEditBtn').classList.add('hidden');
    }

    async function saveStaffProfileItem() {
      const name = (document.getElementById('newStaffName')?.value || '').trim();
      const email = (document.getElementById('newStaffEmail')?.value || '').trim().toLowerCase();
      const password = (document.getElementById('newStaffPassword')?.value || '').trim();
      const section_scope = document.getElementById('newStaffScope')?.value || 'الكل';
      const editIdx = parseInt(document.getElementById('editStaffIdx')?.value || '-1', 10);

      if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return showToast('يرجى إدخال اسم الموظف وبريد إلكتروني صحيح');
      }

      const permissions = {
        can_edit: Boolean(document.getElementById('permStaffEdit')?.checked),
        can_export: Boolean(document.getElementById('permStaffExport')?.checked),
        can_manual_add: Boolean(document.getElementById('permStaffManual')?.checked),
        can_bulk: Boolean(document.getElementById('permStaffBulk')?.checked),
        can_delete: Boolean(document.getElementById('permStaffDelete')?.checked)
      };

      // If password provided and Supabase configured, also register login credentials without logging out Developer
      if (password && sb) {
        if (password.length < 6) return showToast('كلمة المرور يجب أن تكون 6 أحرف على الأقل');
        try {
          const tempSb = window.supabase.createClient(window.APP_CONFIG.SUPABASE_URL, window.APP_CONFIG.SUPABASE_ANON_KEY, {
            auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
          });
          const { error: signErr } = await tempSb.auth.signUp({ email, password });
          if (signErr && !/already registered/i.test(signErr.message || '')) {
            showToast('تنبيه إنشاء الحساب: ' + signErr.message);
          } else {
            showToast('تم إنشاء حساب دخول الموظف في Supabase بنجاح ✓');
          }
        } catch (_) {}
      }

      const list = [...getStaffProfilesList()];
      if (editIdx >= 0 && editIdx < list.length) {
        list[editIdx] = { ...list[editIdx], name, email, section_scope, permissions };
      } else {
        const existingIdx = list.findIndex(x => String(x.email || '').toLowerCase() === email);
        if (existingIdx >= 0) {
          list[existingIdx] = { ...list[existingIdx], name, section_scope, permissions, active: true };
        } else {
          list.push({ id: 'stf_' + Date.now(), name, email, section_scope, permissions, active: true });
        }
      }
      cancelEditStaffProfile();
      await persistStaffProfilesList(list);
    }

    function toggleStaffActive(idx) {
      const next = getStaffProfilesList().map((s, i) => i === idx ? { ...s, active: s.active === false } : s);
      persistStaffProfilesList(next);
    }

    function deleteStaffProfile(idx) {
      const next = getStaffProfilesList().filter((_, i) => i !== idx);
      cancelEditStaffProfile();
      persistStaffProfilesList(next);
    }

    // Active Ticket Lock / Presence helpers
    function isActivelyLockedByOther(c) {
      if (!c || !c.locked_by || !c.locked_at) return false;
      const myName = getCurrentDisplayName();
      if (c.locked_by === myName || c.locked_by === currentAdminEmail) return false;
      const ageMs = Date.now() - new Date(c.locked_at).getTime();
      return ageMs >= 0 && ageMs < 10 * 60 * 1000;
    }

    async function handleTicketLockOnOpen(c) {
      const warn = document.getElementById('d_lockWarning');
      if (warn) {
        if (isActivelyLockedByOther(c)) {
          const mins = Math.max(1, Math.round((Date.now() - new Date(c.locked_at).getTime()) / 60000));
          warn.textContent = `⚠️ تنبيه: هذه الشكوى مفتوحة حالياً بواسطة (${c.locked_by}) منذ ${mins} دقيقة — يرجى التنسيق معه لتجنب الرد المزدوج.`;
          warn.classList.remove('hidden');
          return;
        }
        warn.classList.add('hidden');
      }
      if (sb && c?.id) {
        const myName = getCurrentDisplayName();
        c.locked_by = myName;
        c.locked_at = new Date().toISOString();
        try {
          await sb.from('complaints').update({ locked_by: myName, locked_at: c.locked_at }).eq('id', c.id);
        } catch (_) {}
      }
    }

    async function releaseTicketLock(id) {
      if (!sb || !id) return;
      const c = allComplaints.find(x => x.id === id);
      const myName = getCurrentDisplayName();
      if (c && (c.locked_by === myName || c.locked_by === currentAdminEmail)) {
        c.locked_by = '';
        c.locked_at = null;
        try {
          await sb.from('complaints').update({ locked_by: '', locked_at: null }).eq('id', id);
        } catch (_) {}
      }
    }

    // 7-Day Daily Trend Chart (Incoming vs Resolved)
    function renderDailyTrendChart() { return; // removed in V.44.11
      const ctx = document.getElementById('dailyTrendChart');
      if (!ctx) return;
      if (!ctx || typeof Chart === 'undefined') return;
      const days = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const key = d.toISOString().slice(0, 10);
        const label = d.toLocaleDateString('ar-EG', { weekday: 'short', day: 'numeric', month: 'numeric' });
        days.push({ key, label, incoming: 0, resolved: 0 });
      }
      const map = Object.fromEntries(days.map(d => [d.key, d]));
      allComplaints.forEach(c => {
        if (c.created_at) {
          const k = new Date(c.created_at).toISOString().slice(0, 10);
          if (map[k]) map[k].incoming++;
        }
        if (c.status === 'تم الحل' && (c.resolved_at || c.updated_at)) {
          const k = new Date(c.resolved_at || c.updated_at).toISOString().slice(0, 10);
          if (map[k]) map[k].resolved++;
        }
      });

      if (dailyTrendChartInstance) dailyTrendChartInstance.destroy();
      dailyTrendChartInstance = new Chart(ctx, {
        type: 'line',
        data: {
          labels: days.map(d => d.label),
          datasets: [
            { label: 'الشكاوى الواردة', data: days.map(d => d.incoming), borderColor: '#F59E0B', backgroundColor: 'rgba(245, 158, 11, 0.14)', fill: true, tension: 0.35, borderWidth: 2.5 },
            { label: 'تم الحل والإغلاق', data: days.map(d => d.resolved), borderColor: '#10B981', backgroundColor: 'rgba(16, 185, 129, 0.14)', fill: true, tension: 0.35, borderWidth: 2.5 }
          ]
        },
        options: getChartThemeOptions('line')
      });
    }


    // =========================================================================
    // v19 FEATURES — Admin Dashboard (Master List Verify, A4 Dossier,
    // Supplemented Filter, Dark Mode, Admin 4x6 Cropper, Configurable SLA,
    // Desktop Notifications, WhatsApp Parser, Storage Meter & Cleaner,
    // Response Speed Analytics, EMIS Escalation Letter, EMIS Quick Copy Bar,
    // Live TV Wallboard, Custom Tags, Walk-in Slip, Data Quality Scanner,
    // Global Activity Feed, Repeat Issues Tracker, Supplement Checklist,
    // Saved Quick Views)
    // =========================================================================
    const DEFAULT_ADMIN_TAGS = ['يحتاج شهادة ميلاد', 'تم الرفع للإدارة', 'تحويل من مدرسة أخرى', 'تم التواصل هاتفياً', 'تعارض رقم قومي'];
    const DEFAULT_SUPPLEMENT_ITEMS = [
      'صورة شخصية 4×6 بخلفية بيضاء',
      'صورة شهادة الميلاد المميكنة',
      'صورة بطاقة ولي الأمر',
      'تأكيد كود الطالب الصحيح',
      'إيصال سداد المصروفات',
      'العنوان الحالي وقسم الشرطة'
    ];
    const MASTER_LIST_KEY = 'fadl_master_students_v19';
    const SAVED_VIEWS_KEY = 'fadl_saved_views_v19';

    // #1 PWA Service Worker
    if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
    let _v19AdminDeferredPwa = null;
    const _isAdminStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    function syncAdminPwaButtons() {
      document.querySelectorAll('.admin-pwa-install-btn').forEach(btn => {
        btn.classList.toggle('hidden', _isAdminStandalone);
      });
    }
    syncAdminPwaButtons();
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      _v19AdminDeferredPwa = e;
      syncAdminPwaButtons();
    });
    window.addEventListener('appinstalled', () => {
      _v19AdminDeferredPwa = null;
      document.querySelectorAll('.admin-pwa-install-btn').forEach(btn => btn.classList.add('hidden'));
      showToast('✓ تم تثبيت لوحة التحكم كتطبيق على جهازك بنجاح!');
    });
    async function triggerAdminPwaInstall() {
      if (_v19AdminDeferredPwa) {
        _v19AdminDeferredPwa.prompt();
        const choice = await _v19AdminDeferredPwa.userChoice;
        if (choice && choice.outcome === 'accepted') {
          _v19AdminDeferredPwa = null;
        }
        return;
      }
      document.getElementById('adminPwaHelpModal')?.classList.remove('hidden');
    }
    function closeAdminPwaHelpModal() {
      document.getElementById('adminPwaHelpModal')?.classList.add('hidden');
    }


    // V.42.4: 3-Mode Theme Switcher (light -> calm -> dark)
    function applyAdminThemeMode(mode) {
      const m = (mode === 'calm' || mode === 'dark') ? mode : 'light';
      document.documentElement.classList.toggle('dark-mode', m === 'dark');
      document.documentElement.classList.toggle('theme-calm', m === 'calm');
      const labels = {
        light: '☀️ نهاري',
        calm:  '🌊 أزرق هادئ',
        dark:  '🌙 ليلي'
      };
      const cls = {
        light: 'px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-[11px] font-extrabold text-amber-900 transition',
        calm:  'px-2.5 py-1.5 rounded-xl bg-sky-100 hover:bg-sky-200 border border-sky-400 text-[11px] font-extrabold text-sky-950 transition',
        dark:  'px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-500 text-[11px] font-extrabold text-amber-300 transition'
      };
      ['adminDarkToggleBtn', 'proDarkToggleBtn'].forEach(id => {
        const btn = document.getElementById(id);
        if (btn) {
          btn.textContent = labels[m];
          btn.className = cls[m];
          btn.title = 'اضغط للتبديل: نهاري ← أزرق هادئ ← ليلي';
        }
      });
      if (typeof syncChartsDarkTheme === 'function') syncChartsDarkTheme(m === 'dark');
    }
    function applyAdminDarkMode(isDark) {
      applyAdminThemeMode(isDark ? 'dark' : 'light');
    }
    function toggleAdminDarkMode() {
      const cur = localStorage.getItem('fadl_ui_theme')
        || (document.documentElement.classList.contains('dark-mode') ? 'dark' : (document.documentElement.classList.contains('theme-calm') ? 'calm' : 'light'));
      const order = ['light', 'calm', 'dark'];
      const next = order[(order.indexOf(cur) + 1) % order.length];
      localStorage.setItem('fadl_ui_theme', next);
      localStorage.setItem('fadl_dark_mode', next === 'dark' ? '1' : '0');
      applyAdminThemeMode(next);
    }
    (function initAdminThemeV424() {
      const saved = localStorage.getItem('fadl_ui_theme')
        || (localStorage.getItem('fadl_dark_mode') === '1' ? 'dark' : 'light');
      applyAdminThemeMode(saved);
    })();


    // #13 Desktop Notification API enhancement
    function fireDesktopNotification(title, body) {
      try {
        if (!soundAlertEnabled || !('Notification' in window)) return;
        if (Notification.permission === 'granted') {
          new Notification(title, { body });
        }
      } catch (_) {}
    }
    const _origToggleSoundV19 = toggleSoundAlert;
    toggleSoundAlert = function() {
      _origToggleSoundV19();
      if (soundAlertEnabled && 'Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {});
      }
    };

    // #4 Recently Student-Supplemented Detector
    function isRecentlySupplemented(c) {
      if (!c || c.status === 'تم الحل') return false;
      if (c.student_supplemented_at) return true;
      if (Array.isArray(c.activity_log)) {
        return c.activity_log.some(ev => ev && ev.actor === 'الطالب');
      }
      return false;
    }

    // #2 Master Student List Verification (Local Excel Roster)
    let _masterStudentMap = null;
    function loadMasterStudentMap() {
      if (_masterStudentMap) return _masterStudentMap;
      try {
        const raw = JSON.parse(localStorage.getItem(MASTER_LIST_KEY) || '{}');
        _masterStudentMap = raw && typeof raw === 'object' ? raw : {};
      } catch (_) { _masterStudentMap = {}; }
      return _masterStudentMap;
    }
    function verifyAgainstMasterList(c) {
      const map = loadMasterStudentMap();
      const total = Object.keys(map).length;
      if (!total || !c || !c.national_id) return null;
      const rec = map[String(c.national_id).trim()];
      if (!rec) return { status: 'missing', label: '❓ غير موجود بكشف المدرسة' };
      const codeMatch = !rec.code || String(rec.code).trim() === String(c.student_code || '').trim();
      if (codeMatch) return { status: 'match', label: '✓ مطابق لكشف المدرسة', rec };
      return { status: 'mismatch', label: `⚠️ اختلاف بالكود (الكشف: ${rec.code})`, rec };
    }
    function renderMasterListMiniBadge(c) {
      const v = verifyAgainstMasterList(c);
      if (!v) return '';
      if (v.status === 'match') return '<div class="mt-0.5"><span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-extrabold">✓ مطابق للكشف</span></div>';
      if (v.status === 'mismatch') return `<div class="mt-0.5"><span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9px] font-extrabold">${v.label}</span></div>`;
      return '<div class="mt-0.5"><span class="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[9px] font-extrabold">❓ غير موجود بالكشف</span></div>';
    }
    function renderDetailMasterVerify(c) {
      const el = document.getElementById('d_masterVerifyBanner');
      if (!el) return;
      const v = verifyAgainstMasterList(c);
      if (!v) { el.classList.add('hidden'); return; }
      el.classList.remove('hidden');
      if (v.status === 'match') {
        el.className = 'mb-3 rounded-xl px-3.5 py-2 text-xs font-extrabold border border-emerald-300 bg-emerald-50 text-emerald-900';
        el.textContent = `✓ مطابق لكشف المدرسة الرسمي (${v.rec.name || c.student_name} — كود: ${v.rec.code || c.student_code})`;
      } else if (v.status === 'mismatch') {
        el.className = 'mb-3 rounded-xl px-3.5 py-2 text-xs font-extrabold border border-amber-400 bg-amber-50 text-amber-950 flex flex-wrap items-center justify-between gap-2';
        el.innerHTML = `<span>⚠️ تعارض مع كشف المدرسة: الاسم بالكشف (${v.rec.name || '—'}) • الكود الصحيح: <strong class="font-mono">${v.rec.code}</strong></span>
          <button type="button" onclick="copyFieldText('${v.rec.code}', 'الكود الصحيح من الكشف')" class="px-2 py-0.5 rounded bg-amber-600 text-white text-[11px]">📋 نسخ الكود الصحيح</button>`;
      } else {
        el.className = 'mb-3 rounded-xl px-3.5 py-2 text-xs font-extrabold border border-rose-300 bg-rose-50 text-rose-900';
        el.textContent = '❓ هذا الرقم القومي غير موجود في كشف المدرسة المرفوع حالياً — يرجى التحقق من الرقم القومي أو شئون الطلاب.';
      }
    }
    function openMasterListModal() {
      const count = Object.keys(loadMasterStudentMap()).length;
      const box = document.getElementById('masterListStatusBox');
      if (box) box.textContent = count > 0
        ? `✓ يوجد حالياً كشف محمّل يحتوي على ${count} طالباً ومفعّل للمطابقة التلقائية في الجدول.`
        : 'لا يوجد كشف مدرسة محمّل حالياً. ارفع ملف Excel يحتوي على أعمدة (الرقم القومي، الاسم، كود الطالب).';
      document.getElementById('masterListModal')?.classList.remove('hidden');
    }
    function closeMasterListModal() {
      document.getElementById('masterListModal')?.classList.add('hidden');
    }
    async function handleMasterListExcelUpload(input) {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array' });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
        const map = {};
        let added = 0;
        rows.forEach(r => {
          const keys = Object.keys(r);
          const findVal = (rx) => { const k = keys.find(x => rx.test(x)); return k ? String(r[k]).trim() : ''; };
          const nid = normalizeImportDigits(findVal(/قومي|national|nid|هوية/i));
          if (/^\d{14}$/.test(nid)) {
            map[nid] = {
              name: findVal(/اسم|name|طالب/i),
              code: normalizeImportDigits(findVal(/كود|code/i))
            };
            added++;
          }
        });
        if (!added) return showToast('لم يتم العثور على أرقام قومية صحيحة (14 رقم) في الملف.');
        localStorage.setItem(MASTER_LIST_KEY, JSON.stringify(map));
        _masterStudentMap = map;
        openMasterListModal();
        renderComplaintsTable();
        showToast(`✓ تم تحميل كشف المدرسة بنجاح (${added} طالب)`);
      } catch (err) {
        showToast('تعذر قراءة ملف Excel: ' + err.message);
      }
      input.value = '';
    }
    function clearMasterStudentList() {
      localStorage.removeItem(MASTER_LIST_KEY);
      _masterStudentMap = {};
      openMasterListModal();
      renderComplaintsTable();
      showToast('تم مسح كشف المدرسة المحلي');
    }

    // #20 EMIS Quick-Fill Copy Bar inside Detail Modal
    function renderEmisQuickCopyBar(c) {
      const bar = document.getElementById('d_emisCopyBar');
      if (!bar || !c) return;
      const domain = (currentSettings?.email_domain || 'giza1.moe.edu.eg').replace(/^@/, '');
      const predictedEmail = c.student_code ? `${c.student_code}@${domain}` : '';
      bar.innerHTML = `
        <span class="font-extrabold text-teal-900 ml-1">⚡ نسخ سريع لـ EMIS:</span>
        <button type="button" onclick="copyFieldText('${c.national_id || ''}', 'الرقم القومي')" class="px-2 py-1 rounded-lg bg-white hover:bg-teal-100 border border-teal-200 font-bold text-slate-800">📋 القومي</button>
        <button type="button" onclick="copyFieldText('${c.student_code || ''}', 'كود الطالب')" class="px-2 py-1 rounded-lg bg-white hover:bg-teal-100 border border-teal-200 font-bold text-slate-800">📋 الكود</button>
        <button type="button" onclick="copyFieldText('${(c.student_name || '').replace(/'/g, '')}', 'الاسم')" class="px-2 py-1 rounded-lg bg-white hover:bg-teal-100 border border-teal-200 font-bold text-slate-800">📋 الاسم</button>
        ${predictedEmail ? `<button type="button" onclick="copyFieldText('${predictedEmail}', 'البريد الموحد')" class="px-2 py-1 rounded-lg bg-white hover:bg-teal-100 border border-teal-200 font-bold text-slate-800">📋 البريد المتوقع</button>` : ''}
        ${computeExpectedPassword(c.national_id) ? `<button type="button" onclick="copyFieldText('${computeExpectedPassword(c.national_id)}', 'كلمة المرور المتوقعة')" class="px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 font-bold text-amber-950">🔑 كلمة المرور المتوقعة</button>` : ''}
        <a href="https://moe-register.emis.gov.eg/login" target="_blank" class="px-2 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-bold">🔗 الاستمارة</a>
        <a href="https://student.emis.gov.eg/login" target="_blank" class="px-2 py-1 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-bold">🔗 بيانات تلميذ</a>`;
    }

    // #23 Custom Admin Tags
    function getAvailableAdminTags() {
      return (Array.isArray(currentSettings?.custom_tags) && currentSettings.custom_tags.length)
        ? currentSettings.custom_tags
        : DEFAULT_ADMIN_TAGS;
    }
    function populateTagFilterOptions() {
      const sel = document.getElementById('filterTag');
      if (!sel) return;
      const cur = sel.value;
      const tags = getAvailableAdminTags();
      sel.innerHTML = '<option value="">الوسم / التصنيف: الكل</option>' + tags.map(t => `<option value="${t}">🏷️ ${t}</option>`).join('');
      sel.value = cur;
    }
    let _activeDetailTags = new Set();
    function renderDetailTagsPicker(c) {
      const wrap = document.getElementById('d_tagsPicker');
      if (!wrap) return;
      _activeDetailTags = new Set(Array.isArray(c?.tags) ? c.tags : []);
      const all = Array.from(new Set([...getAvailableAdminTags(), ..._activeDetailTags]));
      wrap.innerHTML = all.map(t => {
        const on = _activeDetailTags.has(t);
        return `<button type="button" onclick="toggleDetailTag('${t.replace(/'/g, "\'")}')" class="px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${on ? 'bg-indigo-600 text-white border-indigo-700' : 'bg-white text-slate-700 border-slate-300 hover:bg-indigo-50'}">🏷️ ${t}</button>`;
      }).join('');
    }
    function toggleDetailTag(tag) {
      if (_activeDetailTags.has(tag)) _activeDetailTags.delete(tag);
      else _activeDetailTags.add(tag);
      const c = allComplaints.find(x => x.id === selectedComplaintId);
      renderDetailTagsPicker({ ...c, tags: Array.from(_activeDetailTags) });
    }
    function getSelectedDetailTags() { return Array.from(_activeDetailTags); }

    // #29 Structured Supplement Checklist
    let _activeSupplementItems = new Set();
    let _extraSupplementOptions = [];
    function renderDetailSupplementChecklist(c) {
      const wrap = document.getElementById('d_supplementChecklistPicker');
      if (!wrap) return;
      const existing = Array.isArray(c?.supplement_checklist) ? c.supplement_checklist : [];
      _activeSupplementItems = new Set(existing);
      const items = Array.from(new Set([...DEFAULT_SUPPLEMENT_ITEMS, ..._extraSupplementOptions, ...existing]));
      wrap.innerHTML = items.map(item => `
        <label class="flex items-center gap-1.5 bg-white border border-amber-200 rounded-lg px-2.5 py-1.5 cursor-pointer select-none">
          <input type="checkbox" ${ _activeSupplementItems.has(item) ? 'checked' : '' } onchange="toggleSupplementCheckItem('${item.replace(/'/g, "\'")}', this.checked)" class="w-3.5 h-3.5 accent-amber-600" />
          <span class="text-slate-800 font-semibold">${item}</span>
        </label>`).join('');
    }
    function toggleSupplementCheckItem(item, checked) {
      if (checked) {
        _activeSupplementItems.add(item);
        const stEl = document.getElementById('d_status');
        if (stEl && stEl.value !== 'قيد المتابعة') {
          stEl.value = 'قيد المتابعة';
          showToast('تم تحويل الحالة تلقائياً إلى «قيد المتابعة» لفتح زر الاستكمال للطالب ✓');
        }
      } else {
        _activeSupplementItems.delete(item);
      }
    }
    function addCustomSupplementItem() {
      const inp = document.getElementById('d_customChecklistItem');
      const val = (inp?.value || '').trim();
      if (!val) return;
      _extraSupplementOptions.push(val);
      _activeSupplementItems.add(val);
      inp.value = '';
      const c = allComplaints.find(x => x.id === selectedComplaintId);
      renderDetailSupplementChecklist({ ...c, supplement_checklist: Array.from(_activeSupplementItems) });
    }
    function getSelectedSupplementChecklist() { return Array.from(_activeSupplementItems); }

    // #16 Response Speed Analytics & Period Comparison
    function renderResponseSpeedAnalytics() {
      const box = document.getElementById('responseSpeedAnalyticsBody');
      if (!box) return;
      const now = Date.now();
      const weekMs = 7 * 24 * 60 * 60 * 1000;
      const resolved = allComplaints.filter(c => c.status === 'تم الحل' && c.created_at && (c.resolved_at || c.updated_at));
      let avgHours = 0;
      let withinSla = 0;
      const slaHrs = Number(currentSettings?.sla_hours) || 24;
      if (resolved.length) {
        const hrsList = resolved.map(c => Math.max(0.1, (new Date(c.resolved_at || c.updated_at) - new Date(c.created_at)) / 3600000));
        avgHours = hrsList.reduce((a, b) => a + b, 0) / hrsList.length;
        withinSla = Math.round((hrsList.filter(h => h <= slaHrs).length / hrsList.length) * 100);
      }
      const thisWeek = resolved.filter(c => (now - new Date(c.resolved_at || c.updated_at).getTime()) <= weekMs).length;
      const lastWeek = resolved.filter(c => {
        const age = now - new Date(c.resolved_at || c.updated_at).getTime();
        return age > weekMs && age <= 2 * weekMs;
      }).length;
      const diff = lastWeek > 0 ? Math.round(((thisWeek - lastWeek) / lastWeek) * 100) : (thisWeek > 0 ? 100 : 0);
      const diffBadge = diff >= 0 ? `<span class="text-emerald-700">↑ ${diff}%</span>` : `<span class="text-rose-700">↓ ${Math.abs(diff)}%</span>`;
      box.innerHTML = `
        <div class="rounded-xl bg-teal-50 border border-teal-200 p-3">
          <div class="text-[11px] font-bold text-teal-800">متوسط زمن الحل</div>
          <div class="text-xl font-extrabold font-mono text-teal-950 mt-1">${avgHours ? avgHours.toFixed(1) + 'س' : '—'}</div>
        </div>
        <div class="rounded-xl bg-indigo-50 border border-indigo-200 p-3">
          <div class="text-[11px] font-bold text-indigo-800">إنجاز هذا الأسبوع</div>
          <div class="text-xl font-extrabold font-mono text-indigo-950 mt-1">${thisWeek}</div>
          <div class="text-[10px] font-extrabold mt-0.5">${diffBadge} عن الماضي (${lastWeek})</div>
        </div>
        <div class="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
          <div class="text-[11px] font-bold text-emerald-800">الالتزام بـ SLA (${slaHrs}س)</div>
          <div class="text-xl font-extrabold font-mono text-emerald-950 mt-1">${resolved.length ? withinSla + '%' : '—'}</div>
        </div>`;
    }

    // #26 Global Live Activity Feed (Developer Only)
    function renderGlobalActivityFeed() {
      const box = document.getElementById('globalActivityFeedBody');
      if (!box) return;
      const events = [];
      allComplaints.forEach(c => {
        if (Array.isArray(c.activity_log)) {
          c.activity_log.forEach(ev => {
            if (ev && ev.at) events.push({ ...ev, ticket_code: c.ticket_code, student_name: c.student_name, id: c.id });
          });
        }
      });
      events.sort((a, b) => new Date(b.at) - new Date(a.at));
      const top = events.slice(0, 15);
      if (!top.length) {
        box.innerHTML = '<div class="text-slate-400 text-center py-4">لا توجد تحركات مسجلة في السجل الزمني بعد.</div>';
        return;
      }
      box.innerHTML = top.map(ev => `
        <div class="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
          <div class="truncate">
            <button type="button" onclick="openDetailModal('${ev.id}')" class="font-mono font-extrabold text-teal-700 hover:underline">${ev.ticket_code}</button>
            <span class="font-bold text-slate-800 mx-1">${ev.actor || 'مسؤول'}:</span>
            <span class="text-slate-600">${ev.action || ''}</span>
          </div>
          <span class="text-[10px] font-mono text-slate-400 shrink-0">${new Date(ev.at).toLocaleString('ar-EG', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}</span>
        </div>`).join('');
    }

    // #14 Smart WhatsApp Paste Parser
    function parseWhatsAppToManualForm() {
      const raw = (document.getElementById('m_whatsapp_paste')?.value || '').trim();
      if (!raw) return showToast('الصق رسالة واتساب أولاً');
      const norm = normalizeImportDigits(raw);
      const nidMatch = norm.match(/\b[23]\d{13}\b/);
      const phoneMatches = norm.match(/\b01[0125]\d{8}\b/g) || [];
      const emailMatch = raw.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
      const codeMatch = norm.replace(nidMatch ? nidMatch[0] : '', '').replace(/\b01[0125]\d{8}\b/g, '').match(/\b\d{8,10}\b/);
      if (nidMatch) document.getElementById('m_nid').value = nidMatch[0];
      if (codeMatch) document.getElementById('m_code').value = codeMatch[0];
      if (phoneMatches[0]) document.getElementById('m_whatsapp').value = phoneMatches[0];
      if (phoneMatches[1]) document.getElementById('m_extra_phone').value = phoneMatches[1];
      if (emailMatch) document.getElementById('m_alt_email').value = emailMatch[0];
      const firstLine = raw.split(/\r?\n/)[0].replace(/[^\u0600-\u06FF\s]/g, '').trim();
      if (firstLine && firstLine.split(/\s+/).length >= 2 && !document.getElementById('m_name').value) {
        document.getElementById('m_name').value = firstLine;
      }
      if (!document.getElementById('m_desc').value) document.getElementById('m_desc').value = raw;
      showToast('✨ تم استخراج البيانات وتوزيعها بنجاح — راجع الحقول وأكمل الباقي');
    }

    // #3 Print Individual Student Dossier (A4)
    function printStudentDossierA4() {
      const c = allComplaints.find(x => x.id === selectedComplaintId);
      if (!c) return;
      const schoolName = currentSettings?.school_name || 'المدرسة';
      const eduAdmin = currentSettings?.education_admin || 'الإدارة التعليمية';
      const meta = parseComplaintMeta(c.issue_description);
      const logHtml = (Array.isArray(c.activity_log) ? c.activity_log : []).map(ev =>
        `<tr><td class="border p-1.5">${new Date(ev.at).toLocaleString('ar-EG')}</td><td class="border p-1.5 font-bold">${ev.actor || ''}</td><td class="border p-1.5">${ev.action || ''} ${ev.note ? '— ' + ev.note : ''}</td></tr>`
      ).join('') || '<tr><td colspan="3" class="border p-2 text-center text-slate-400">لا يوجد سجل حركات</td></tr>';
      const win = window.open('', '_blank');
      win.document.write(`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>ملف الطالب ${c.ticket_code}</title>
        <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap" rel="stylesheet"/>
        <script src="https://cdn.tailwindcss.com"><\/script>
        <style>body{font-family:'Cairo',sans-serif;padding:24px;}@page{size:A4 portrait;margin:12mm;}</style>
        </head><body class="text-slate-900">
        <div class="border-b-2 border-slate-900 pb-3 mb-4 flex justify-between items-center">
          <div><div class="text-xs font-bold text-slate-600">${eduAdmin}</div><h1 class="text-xl font-extrabold">${schoolName}</h1><div class="text-xs font-bold text-teal-800">ملف شكوى طالب فردي — وحدة الدعم الفني والإحصاء</div></div>
          <div class="text-left"><div class="font-mono text-lg font-extrabold text-teal-800">${c.ticket_code}</div><div class="text-xs font-bold">الحالة: ${c.status}</div></div>
        </div>
        <table class="w-full text-xs border-collapse mb-4">
          <tr><td class="border p-2 bg-slate-100 font-bold w-1/4">اسم الطالب</td><td class="border p-2 font-bold">${c.student_name}</td><td class="border p-2 bg-slate-100 font-bold w-1/4">الرقم القومي</td><td class="border p-2 font-mono">${c.national_id}</td></tr>
          <tr><td class="border p-2 bg-slate-100 font-bold">كود الطالب</td><td class="border p-2 font-mono">${c.student_code}</td><td class="border p-2 bg-slate-100 font-bold">الصف والقسم</td><td class="border p-2">${c.grade} (${c.section}) ${c.track || ''}</td></tr>
          <tr><td class="border p-2 bg-slate-100 font-bold">الواتساب</td><td class="border p-2 font-mono">${c.whatsapp}</td><td class="border p-2 bg-slate-100 font-bold">البريد البديل</td><td class="border p-2 font-mono">${meta.altEmail || '—'}</td></tr>
          <tr><td class="border p-2 bg-slate-100 font-bold">الخدمة ونوع المشكلة</td><td class="border p-2" colspan="3">${c.service_type} — ${c.issue_type}</td></tr>
          <tr><td class="border p-2 bg-slate-100 font-bold">وصف الشكوى</td><td class="border p-2 whitespace-pre-line" colspan="3">${meta.cleanDesc || c.issue_description || ''}</td></tr>
          <tr><td class="border p-2 bg-emerald-50 font-bold">الإجراء والحل الرسمي</td><td class="border p-2 whitespace-pre-line font-bold text-emerald-900" colspan="3">${c.resolution || 'قيد المراجعة'}</td></tr>
        </table>
        <h3 class="text-xs font-extrabold mb-1.5">سجل حركة الشكوى الزمني:</h3>
        <table class="w-full text-[11px] border-collapse mb-6"><thead><tr class="bg-slate-100"><th class="border p-1.5">التوقيت</th><th class="border p-1.5">المسؤول</th><th class="border p-1.5">الإجراء</th></tr></thead><tbody>${logHtml}</tbody></table>
        <div class="grid grid-cols-3 gap-4 text-center text-xs font-bold pt-8 border-t border-slate-300">
          <div>مسؤول الإحصاء والدعم الفني<div class="mt-8 text-slate-400">.......................</div></div>
          <div>مدير المدرسة<div class="mt-8 text-slate-400">.......................</div></div>
          <div>تحت رعاية المدير التنفيذي<div class="mt-2 font-extrabold">أ/ عادل فاروق خفاجي</div></div>
        </div>
        <script>setTimeout(()=>window.print(),450);<\/script></body></html>`);
      win.document.close();
    }

    // #18 Official EMIS Escalation Letter (A4) — Single or Bulk
    function printEscalationLetter(list) {
      if (!list || !list.length) return showToast('لا توجد شكاوى محددة لإنشاء الخطاب');
      const schoolName = currentSettings?.school_name || 'المدرسة';
      const eduAdmin = currentSettings?.education_admin || 'الإدارة التعليمية';
      const today = new Date().toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' });
      const rowsHtml = list.map((c, i) => `
        <tr>
          <td class="border p-1.5 text-center">${i + 1}</td>
          <td class="border p-1.5 font-bold">${c.student_name}</td>
          <td class="border p-1.5 font-mono text-center">${c.national_id}</td>
          <td class="border p-1.5 font-mono text-center">${c.student_code}</td>
          <td class="border p-1.5 text-center">${c.grade} (${c.section})</td>
          <td class="border p-1.5">${c.issue_type}</td>
        </tr>`).join('');
      const win = window.open('', '_blank');
      win.document.write(`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>خطاب رسمي لقسم الإحصاء</title>
        <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap" rel="stylesheet"/>
        <script src="https://cdn.tailwindcss.com"><\/script>
        <style>body{font-family:'Cairo',sans-serif;padding:28px;}@page{size:A4 portrait;margin:14mm;}</style>
        </head><body class="text-slate-900 space-y-5">
        <div class="border-b-2 border-slate-900 pb-3 flex justify-between items-start">
          <div><div class="text-xs font-bold">مديرية التربية والتعليم بالجيزة</div><div class="text-xs font-bold">${eduAdmin}</div><div class="text-lg font-extrabold">${schoolName}</div></div>
          <div class="text-xs font-bold text-left">التاريخ: ${today}</div>
        </div>
        <div class="text-sm font-extrabold">السيد الأستاذ الفاضل / مدير قسم الإحصاء والمعلومات — ${eduAdmin}</div>
        <div class="text-sm font-bold text-center">تحية طيبة وبعد،،،</div>
        <p class="text-sm leading-relaxed">نتشرف بأن نحيط سيادتكم علماً بوجود حالات لطلاب بالمدرسة تحتاج إلى تدخل ومراجعة فنية على قاعدة البيانات المركزية (EMIS / البريد الموحد / الاستمارة الإلكترونية) وفق البيان الموضح بالجدول التالي، ونرجو من سيادتكم التكرم بالتوجيه لاتخاذ اللازم حتى يتمكن الطلاب من اعتماد استماراتهم الامتحانية في الموعد المحدد:</p>
        <table class="w-full text-xs border-collapse">
          <thead><tr class="bg-slate-100"><th class="border p-2">م</th><th class="border p-2">اسم الطالب</th><th class="border p-2">الرقم القومي</th><th class="border p-2">كود الطالب</th><th class="border p-2">الصف والقسم</th><th class="border p-2">المطلوب / المشكلة</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <div class="text-sm font-bold text-center pt-2">وتفضلوا بقبول فائق الاحترام والتقدير،،،</div>
        <div class="grid grid-cols-3 gap-4 text-center text-xs font-bold pt-8">
          <div>مسؤول الإحصاء بالمدرسة<div class="mt-8 text-slate-400">.......................</div></div>
          <div>مدير المدرسة<div class="mt-8 text-slate-400">.......................</div></div>
          <div>يعتمد / المدير التنفيذي للمدارس<div class="mt-3 font-extrabold">أ/ عادل فاروق خفاجي</div></div>
        </div>
        <script>setTimeout(()=>window.print(),450);<\/script></body></html>`);
      win.document.close();
    }
    function printEscalationLetterForSingle() {
      const c = allComplaints.find(x => x.id === selectedComplaintId);
      if (c) printEscalationLetter([c]);
    }
    function printEscalationLetterForBulk() {
      const list = allComplaints.filter(c => selectedBulkIds.has(c.id));
      printEscalationLetter(list);
    }

    // #24 Walk-in Half-A4 Receipt Slip with QR
    function printWalkInReceiptSlip(c) {
      if (!c) return;
      const schoolName = currentSettings?.school_name || 'المدرسة';
      const slaTxt = currentSettings?.expected_sla_text || 'متوسط الرد خلال 24 ساعة عمل';
      const portalBase = window.location.href.replace(/admin\.html.*$/, 'index.html');
      const trackUrl = `${portalBase}?ticket=${encodeURIComponent(c.ticket_code)}`;
      const win = window.open('', '_blank');
      win.document.write(`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>إيصال استلام ${c.ticket_code}</title>
        <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;700;800&display=swap" rel="stylesheet"/>
        <script src="https://cdn.tailwindcss.com"><\/script>
        <script src="https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js"><\/script>
        <style>body{font-family:'Cairo',sans-serif;padding:18px;}@page{size:A5 portrait;margin:10mm;}</style>
        </head><body class="text-slate-900">
        <div class="border-2 border-slate-900 rounded-2xl p-5 max-w-md mx-auto space-y-3">
          <div class="text-center border-b border-slate-300 pb-2">
            <div class="text-base font-extrabold">${schoolName}</div>
            <div class="text-xs font-bold text-teal-800">إيصال استلام شكوى دعم فني</div>
          </div>
          <div class="bg-teal-50 border border-teal-200 rounded-xl p-2.5 text-center">
            <div class="text-[11px] font-bold text-slate-600">رقم التذكرة للمتابعة من المنزل</div>
            <div class="text-2xl font-mono font-extrabold text-teal-900">${c.ticket_code}</div>
          </div>
          <div class="text-xs space-y-1">
            <div><strong>الطالب:</strong> ${c.student_name}</div>
            <div><strong>الصف:</strong> ${c.grade} (${c.section})</div>
            <div><strong>الخدمة:</strong> ${c.service_type} — ${c.issue_type}</div>
            <div><strong>التاريخ:</strong> ${new Date().toLocaleString('ar-EG')}</div>
          </div>
          <div class="flex flex-col items-center pt-2">
            <div id="slipQr"></div>
            <div class="text-[10px] text-slate-500 mt-1.5">امسح الكود لمتابعة حالة الشكوى والرد الرسمي فوراً</div>
            <div class="text-[11px] font-bold text-teal-800 mt-1">${slaTxt}</div>
          </div>
        </div>
        <script>
          new QRCode(document.getElementById('slipQr'), { text: ${JSON.stringify(trackUrl)}, width: 120, height: 120 });
          setTimeout(()=>window.print(), 500);
        <\/script></body></html>`);
      win.document.close();
    }
    function printWalkInReceiptSlipById(id) {
      const c = allComplaints.find(x => x.id === id);
      if (c) printWalkInReceiptSlip(c);
    }
    function printLastManualWalkInSlip() {
      if (window._lastManualCreatedComplaint) printWalkInReceiptSlip(window._lastManualCreatedComplaint);
    }

    // #25 Bulk Data Quality Scanner
    function openDataQualityModal() {
      const issues = [];
      const nidNames = {};
      allComplaints.forEach(c => {
        if (c.national_id) {
          if (!nidNames[c.national_id]) nidNames[c.national_id] = new Set();
          nidNames[c.national_id].add((c.student_name || '').trim());
        }
        if (c.status === 'تم الحل' && !(c.resolution || '').trim()) {
          issues.push({ type: 'شكوى محلولة بدون نص رد', c, badge: 'bg-amber-100 text-amber-900' });
        }
        if (!/^\d{14}$/.test(String(c.national_id || '').trim())) {
          issues.push({ type: 'رقم قومي غير مكتمل (ليس 14 رقم)', c, badge: 'bg-rose-100 text-rose-800' });
        }
        if (String(c.student_code || '').trim().length < 7) {
          issues.push({ type: 'كود طالب قصير أو ناقص', c, badge: 'bg-purple-100 text-purple-800' });
        }
        if (c.service_type === 'الاستمارة الإلكترونية' && !c.photo_4x6_path && c.status !== 'تم الحل') {
          issues.push({ type: 'شكوى استمارة بدون صورة 4×6 مرفقة', c, badge: 'bg-sky-100 text-sky-900' });
        }
      });
      Object.entries(nidNames).forEach(([nid, set]) => {
        if (set.size > 1) {
          const sample = allComplaints.find(x => x.national_id === nid);
          if (sample) issues.push({ type: `تضارب أسماء لنفس الرقم القومي (${Array.from(set).join(' / ')})`, c: sample, badge: 'bg-red-100 text-red-900' });
        }
      });
      const box = document.getElementById('dataQualityResults');
      if (box) {
        box.innerHTML = !issues.length
          ? '<div class="p-6 text-center rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-extrabold">🎉 ممتاز! جميع الشكاوى المسجلة سليمة ولا توجد أخطاء بيانات مكتشفة.</div>'
          : `<div class="text-xs font-bold text-slate-600 mb-2">تم اكتشاف <strong>${issues.length}</strong> ملاحظة جودة:</div>` + issues.slice(0, 60).map(item => `
            <div class="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
              <div>
                <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${item.badge}">${item.type}</span>
                <span class="font-bold text-slate-800 mx-1.5">${item.c.student_name}</span>
                <span class="font-mono text-teal-700">${item.c.ticket_code}</span>
              </div>
              <button type="button" onclick="closeDataQualityModal(); openDetailModal('${item.c.id}')" class="px-3 py-1 rounded-lg bg-teal-700 text-white text-[11px] font-bold">فتح للتعديل</button>
            </div>`).join('');
      }
      document.getElementById('dataQualityModal')?.classList.remove('hidden');
    }
    function closeDataQualityModal() { document.getElementById('dataQualityModal')?.classList.add('hidden'); }

    // #28 Repeat Issues Tracker
    function openRepeatIssuesModal() {
      const grouped = {};
      allComplaints.forEach(c => {
        const key = (c.national_id || c.student_name || '').trim();
        if (!key) return;
        if (!grouped[key]) grouped[key] = [];
        grouped[key].push(c);
      });
      const repeats = Object.values(grouped).filter(arr => arr.length >= 2).sort((a, b) => b.length - a.length);
      const box = document.getElementById('repeatIssuesResults');
      if (box) {
        box.innerHTML = !repeats.length
          ? '<div class="p-6 text-center rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-extrabold">لا يوجد طلاب متكررة شكاواهم حالياً.</div>'
          : repeats.map(arr => {
              const first = arr[0];
              return `<div class="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div class="font-extrabold text-slate-900">${first.student_name} <span class="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] mr-1">${arr.length} شكاوى</span></div>
                  <div class="text-[11px] text-slate-500 font-mono">${first.national_id} • ${first.grade} (${first.section})</div>
                  <div class="text-[11px] text-slate-600 mt-1">${arr.map(x => `${x.ticket_code} (${x.status})`).join(' • ')}</div>
                </div>
                <button type="button" onclick="closeRepeatIssuesModal(); document.getElementById('filterSearch').value='${first.national_id}'; renderComplaintsTable();" class="px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold">عرض كل شكاواه</button>
              </div>`;
            }).join('');
      }
      document.getElementById('repeatIssuesModal')?.classList.remove('hidden');
    }
    function closeRepeatIssuesModal() { document.getElementById('repeatIssuesModal')?.classList.add('hidden'); }

    // #30 Saved Quick Views Bar
    function getSavedQuickViews() {
      try { return JSON.parse(localStorage.getItem(SAVED_VIEWS_KEY) || '[]'); } catch (_) { return []; }
    }
    function saveCurrentQuickView() {
      const name = prompt('اكتب اسماً مختصراً لهذا العرض المفضّل (مثال: لغات + قيد الانتظار):');
      if (!name || !name.trim()) return;
      const view = {
        id: Date.now().toString(),
        name: name.trim(),
        q: document.getElementById('filterSearch')?.value || '',
        grade: document.getElementById('filterGrade')?.value || '',
        section: document.getElementById('filterSection')?.value || '',
        service: document.getElementById('filterService')?.value || '',
        status: document.getElementById('filterStatus')?.value || '',
        issue: document.getElementById('filterIssue')?.value || '',
        overdue: Boolean(document.getElementById('filterOverdue')?.checked),
        urgent: Boolean(document.getElementById('filterUrgent')?.checked),
        supplemented: Boolean(document.getElementById('filterSupplemented')?.checked),
        tag: document.getElementById('filterTag')?.value || ''
      };
      const list = getSavedQuickViews();
      list.push(view);
      localStorage.setItem(SAVED_VIEWS_KEY, JSON.stringify(list));
      renderSavedQuickViewsBar();
      showToast('⭐ تم حفظ العرض السريع');
    }
    function applySavedQuickView(id) {
      const v = getSavedQuickViews().find(x => x.id === id);
      if (!v) return;
      if (document.getElementById('filterSearch')) document.getElementById('filterSearch').value = v.q || '';
      if (document.getElementById('filterGrade')) document.getElementById('filterGrade').value = v.grade || '';
      if (document.getElementById('filterSection')) document.getElementById('filterSection').value = v.section || '';
      if (document.getElementById('filterService')) document.getElementById('filterService').value = v.service || '';
      if (document.getElementById('filterStatus')) document.getElementById('filterStatus').value = v.status || '';
      if (document.getElementById('filterIssue')) document.getElementById('filterIssue').value = v.issue || '';
      if (document.getElementById('filterOverdue')) document.getElementById('filterOverdue').checked = Boolean(v.overdue);
      if (document.getElementById('filterUrgent')) document.getElementById('filterUrgent').checked = Boolean(v.urgent);
      if (document.getElementById('filterSupplemented')) document.getElementById('filterSupplemented').checked = Boolean(v.supplemented);
      if (document.getElementById('filterTag')) document.getElementById('filterTag').value = v.tag || '';
      renderComplaintsTable();
    }
    function deleteSavedQuickView(id) {
      const list = getSavedQuickViews().filter(x => x.id !== id);
      localStorage.setItem(SAVED_VIEWS_KEY, JSON.stringify(list));
      renderSavedQuickViewsBar();
    }
    function renderSavedQuickViewsBar() {
      const bar = document.getElementById('savedQuickViewsBar');
      if (!bar) return;
      const list = getSavedQuickViews();
      if (!list.length) { bar.classList.add('hidden'); return; }
      bar.classList.remove('hidden');
      bar.innerHTML = '<span class="font-extrabold text-slate-600">⭐ عروضك المحفوظة:</span>' + list.map(v => `
        <span class="inline-flex items-center gap-1 bg-white border border-slate-300 rounded-full px-2.5 py-1 shadow-sm">
          <button type="button" onclick="applySavedQuickView('${v.id}')" class="font-bold text-teal-800 hover:underline">${v.name}</button>
          <button type="button" onclick="deleteSavedQuickView('${v.id}')" class="text-slate-400 hover:text-rose-600 font-bold">×</button>
        </span>`).join('');
    }

    // #11 Admin 4x6 Photo Cropper for EMIS
    const _adminCrop = { img: null, x: 0, y: 0, dragging: false, sx: 0, sy: 0, nid: '' };
    function openAdminPhotoCropper(url, nid) {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => {
        _adminCrop.img = im; _adminCrop.x = 0; _adminCrop.y = 0; _adminCrop.nid = nid || 'student';
        const z = document.getElementById('adminCropZoom'); if (z) z.value = '1';
        document.getElementById('adminCrop4x6Modal')?.classList.remove('hidden');
        renderAdminCropPreview();
      };
      im.onerror = () => showToast('تعذر تحميل الصورة للقص');
      im.src = url;
    }
    function closeAdminPhotoCropper() { document.getElementById('adminCrop4x6Modal')?.classList.add('hidden'); }
    function renderAdminCropPreview() {
      const c = document.getElementById('adminCropCanvas');
      const im = _adminCrop.img;
      if (!c || !im) return;
      const zoom = parseFloat(document.getElementById('adminCropZoom')?.value || '1');
      const lbl = document.getElementById('adminCropZoomLbl');
      if (lbl) lbl.textContent = Math.round(zoom * 100) + '%';
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, c.width, c.height);
      const base = Math.max(c.width / im.width, c.height / im.height);
      const w = im.width * base * zoom, h = im.height * base * zoom;
      ctx.drawImage(im, (c.width - w) / 2 + _adminCrop.x, (c.height - h) / 2 + _adminCrop.y, w, h);
    }
    (function initAdminCropDrag() {
      const c = document.getElementById('adminCropCanvas');
      if (!c) return;
      const pt = (e) => e.touches ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : { x: e.clientX, y: e.clientY };
      const dn = (e) => { const p = pt(e); _adminCrop.dragging = true; _adminCrop.sx = p.x - _adminCrop.x; _adminCrop.sy = p.y - _adminCrop.y; };
      const mv = (e) => { if (!_adminCrop.dragging) return; e.preventDefault(); const p = pt(e); _adminCrop.x = p.x - _adminCrop.sx; _adminCrop.y = p.y - _adminCrop.sy; renderAdminCropPreview(); };
      const up = () => { _adminCrop.dragging = false; };
      c.addEventListener('mousedown', dn); window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
      c.addEventListener('touchstart', dn, { passive: false }); c.addEventListener('touchmove', mv, { passive: false }); c.addEventListener('touchend', up);
    })();
    function downloadAdminCropped4x6() {
      const c = document.getElementById('adminCropCanvas');
      if (!c) return;
      const a = document.createElement('a');
      a.download = `${_adminCrop.nid || 'student'}_4x6_EMIS.jpg`;
      a.href = c.toDataURL('image/jpeg', 0.92);
      a.click();
      closeAdminPhotoCropper();
      showToast('✓ تم تحميل الصورة المقصوصة بمقاس 250×300 جاهزة لـ EMIS');
    }

    // #15 Storage Meter & Old Photos Cleaner (Developer Only)
    async function checkSupabaseStorageUsage() {
      const box = document.getElementById('storageMeterBox');
      if (!box) return;
      if (!sb) { box.textContent = 'يعمل فحص مساحة التخزين عند الاتصال المباشر بـ Supabase فقط.'; return; }
      box.textContent = 'جارٍ فحص ملفات مجلد student-documents...';
      try {
        const folders = ['id_cards', 'photos_4x6', 'error_screenshots'];
        let totalFiles = 0; let totalBytes = 0;
        for (const folder of folders) {
          const { data } = await sb.storage.from('student-documents').list(folder, { limit: 1000 });
          if (Array.isArray(data)) {
            data.forEach(item => {
              if (item && item.name && item.metadata && item.metadata.size) {
                totalFiles++; totalBytes += Number(item.metadata.size) || 0;
              }
            });
          }
        }
        const mb = (totalBytes / (1024 * 1024)).toFixed(2);
        const pct = Math.min(100, (totalBytes / (1024 * 1024 * 1024)) * 100).toFixed(2);
        box.innerHTML = `
          <div class="flex flex-wrap items-center justify-between gap-2 font-extrabold text-slate-800 mb-2">
            <span>عدد الصور المحفوظة: <strong class="text-teal-700">${totalFiles}</strong> ملف</span>
            <span>المساحة المستهلكة: <strong class="font-mono text-indigo-700">${mb} MB</strong> من 1024 MB (${pct}%)</span>
          </div>
          <div class="w-full h-3 bg-slate-200 rounded-full overflow-hidden"><div class="h-full bg-teal-600" style="width:${Math.max(1, Number(pct))}%"></div></div>`;
      } catch (err) {
        box.textContent = 'تعذر فحص المساحة: ' + err.message;
      }
    }
    async function cleanOldClosedPhotos() {
      if (!sb) return showToast('غير متاح في الوضع التجريبي');
      const days = parseInt(document.getElementById('storageCleanDays')?.value || '30', 10);
      const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
      const targets = allComplaints.filter(c =>
        c.status === 'تم الحل' &&
        new Date(c.resolved_at || c.updated_at || c.created_at).getTime() < cutoff &&
        (c.id_card_path || c.photo_4x6_path || c.error_screenshot_path)
      );
      if (!targets.length) return showToast(`لا توجد صور لشكاوى مغلقة أقدم من ${days} يوماً.`);
      if (!confirm(`سيتم تنزيل أرشيف ZIP لصور ${targets.length} شكوى مغلقة ثم حذف صورها من التخزين مع الإبقاء على بيانات الشكاوى النصية. هل تريد المتابعة؟`)) return;
      try {
        const zip = new JSZip();
        const pathsToRemove = [];
        for (const c of targets) {
          for (const [k, suffix] of [['id_card_path', 'ID'], ['photo_4x6_path', '4x6'], ['error_screenshot_path', 'ERR']]) {
            if (c[k]) {
              const blob = await fetchAttachmentBlob(c[k]);
              if (blob) zip.file(`${c.ticket_code}_${c.national_id}_${suffix}.jpg`, blob);
              pathsToRemove.push(c[k]);
            }
          }
        }
        const zBlob = await zip.generateAsync({ type: 'blob' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(zBlob);
        a.download = `archive_old_photos_${days}d_${new Date().toISOString().slice(0, 10)}.zip`;
        a.click();
        if (pathsToRemove.length) {
          for (let i = 0; i < pathsToRemove.length; i += 100) {
            await sb.storage.from('student-documents').remove(pathsToRemove.slice(i, i + 100));
          }
          for (const c of targets) {
            await sb.from('complaints').update({ id_card_path: null, photo_4x6_path: null, error_screenshot_path: null }).eq('id', c.id);
          }
        }
        showToast(`✓ تم أرشفة وتنظيف صور ${targets.length} شكوى بنجاح`);
        checkSupabaseStorageUsage();
        loadComplaints();
      } catch (err) {
        showToast('حدث خطأ أثناء التنظيف: ' + err.message);
      }
    }

    // #22 Live TV / Wallboard Mode (?board=1)
    let _wbClockTimer = null;
    function openWallboardMode() {
      const el = document.getElementById('wallboardOverlay');
      if (!el) return;
      el.classList.remove('hidden');
      updateWallboardData();
      if (_wbClockTimer) clearInterval(_wbClockTimer);
      const tick = () => {
        const c = document.getElementById('wbClock');
        if (c) c.textContent = new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      };
      tick();
      _wbClockTimer = setInterval(tick, 1000);
    }
    function closeWallboardMode() {
      document.getElementById('wallboardOverlay')?.classList.add('hidden');
      if (_wbClockTimer) clearInterval(_wbClockTimer);
    }
    function updateWallboardData() {
      const el = document.getElementById('wallboardOverlay');
      if (!el || el.classList.contains('hidden')) return;
      const sn = document.getElementById('wbSchoolName');
      if (sn) sn.textContent = currentSettings?.school_name || 'المدرسة';
      const total = allComplaints.length;
      const open = allComplaints.filter(c => c.status === 'مفتوحة').length;
      const prog = allComplaints.filter(c => c.status === 'قيد المتابعة').length;
      const done = allComplaints.filter(c => c.status === 'تم الحل').length;
      const urgent = allComplaints.filter(c => c.is_urgent && c.status !== 'تم الحل').length;
      const grid = document.getElementById('wbKpiGrid');
      if (grid) {
        grid.innerHTML = [
          ['إجمالي الشكاوى', total, 'border-slate-700 bg-slate-900 text-white'],
          ['قيد الانتظار', open, 'border-sky-600 bg-sky-950/60 text-sky-300'],
          ['قيد المتابعة', prog, 'border-amber-600 bg-amber-950/60 text-amber-300'],
          ['تم الحل', done, 'border-emerald-600 bg-emerald-950/60 text-emerald-300'],
          ['🔥 عاجل مفتوح', urgent, 'border-red-600 bg-red-950/60 text-red-300']
        ].map(([lbl, val, cls]) => `<div class="rounded-2xl border-2 ${cls} p-5 text-center"><div class="text-sm font-bold opacity-80">${lbl}</div><div class="text-4xl sm:text-5xl font-mono font-extrabold mt-2">${val}</div></div>`).join('');
      }
      const ar = allComplaints.filter(c => c.section === 'عربي');
      const lg = allComplaints.filter(c => c.section === 'لغات');
      const arDone = ar.filter(c => c.status === 'تم الحل').length;
      const lgDone = lg.filter(c => c.status === 'تم الحل').length;
      const arPct = ar.length ? Math.round((arDone / ar.length) * 100) : 0;
      const lgPct = lg.length ? Math.round((lgDone / lg.length) * 100) : 0;
      const br = document.getElementById('wbBreakdown');
      if (br) {
        br.innerHTML = `
          <div class="rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-2">
            <div class="flex justify-between text-lg font-extrabold"><span class="text-emerald-400">القسم العربي</span><span class="font-mono">${arDone} / ${ar.length} (${arPct}%)</span></div>
            <div class="w-full h-4 bg-slate-800 rounded-full overflow-hidden"><div class="h-full bg-emerald-500 transition-all" style="width:${arPct}%"></div></div>
          </div>
          <div class="rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-2">
            <div class="flex justify-between text-lg font-extrabold"><span class="text-amber-300">قسم اللغات</span><span class="font-mono">${lgDone} / ${lg.length} (${lgPct}%)</span></div>
            <div class="w-full h-4 bg-slate-800 rounded-full overflow-hidden"><div class="h-full bg-amber-400 transition-all" style="width:${lgPct}%"></div></div>
          </div>`;
      }
    }
    if (new URLSearchParams(window.location.search).get('board') === '1') {
      setTimeout(openWallboardMode, 1200);
    }

    // =========================================================================
    // v20 UX REORGANIZATION CONTROLLERS (Tabs, Dropdowns, Collapsible Filters)
    // =========================================================================
    function switchDashAnalyticsTab(tab) {
      document.querySelectorAll('.dash-tab-panel').forEach(p => p.classList.add('hidden'));
      document.getElementById('dashPanel_' + tab)?.classList.remove('hidden');
      document.querySelectorAll('.dash-tab-btn').forEach(btn => {
        const active = btn.dataset.dashTab === tab;
        btn.classList.toggle('bg-teal-700', active);
        btn.classList.toggle('text-white', active);
        btn.classList.toggle('bg-slate-100', !active);
        btn.classList.toggle('text-slate-700', !active);
      });
    }

    function switchSettingsTab(tab) {
      document.querySelectorAll('[data-settings-panel]').forEach(p => {
        p.classList.toggle('hidden', p.dataset.settingsPanel !== tab);
      });
      document.querySelectorAll('.settings-tab-btn').forEach(btn => {
        const active = btn.dataset.settingsTab === tab;
        btn.classList.toggle('bg-teal-700', active);
        btn.classList.toggle('text-white', active);
        btn.classList.toggle('bg-slate-100', !active);
        btn.classList.toggle('text-slate-700', !active);
      });
    }

    function switchDetailTab(tab) {
      document.querySelectorAll('.detail-tab-panel').forEach(p => p.classList.add('hidden'));
      document.getElementById('dTab_' + tab)?.classList.remove('hidden');
      document.querySelectorAll('.detail-tab-btn').forEach(btn => {
        const active = btn.dataset.detailTab === tab;
        btn.classList.toggle('bg-teal-700', active);
        btn.classList.toggle('text-white', active);
        btn.classList.toggle('bg-slate-100', !active);
        btn.classList.toggle('text-slate-700', !active);
      });
    }

    // Reset Detail Modal to Tab 1 whenever opened
    const _origOpenDetailV20 = openDetailModal;
    openDetailModal = async function(id) {
      switchDetailTab('resolve');
      return _origOpenDetailV20(id);
    };

    function toggleComplaintsToolsMenu() {
      document.getElementById('complaintsToolsMenu')?.classList.toggle('hidden');
    }
    function closeComplaintsToolsMenu() {
      document.getElementById('complaintsToolsMenu')?.classList.add('hidden');
    }
    document.addEventListener('click', (e) => {
      const menu = document.getElementById('complaintsToolsMenu');
      if (menu && !menu.classList.contains('hidden') && !e.target.closest('#complaintsToolsMenu') && !e.target.closest('[onclick*="toggleComplaintsToolsMenu"]')) {
        menu.classList.add('hidden');
      }
    });

    function toggleAdvancedFilters() {
      const panel = document.getElementById('advancedFiltersPanel');
      const btn = document.getElementById('toggleAdvFiltersBtn');
      if (!panel) return;
      const hidden = panel.classList.toggle('hidden');
      if (btn) btn.textContent = hidden ? '🎛️ فلاتر متقدمة ▾' : '🎛️ إخفاء الفلاتر ▴';
    }

    // =========================================================================
    // v21 EXECUTIVE EDITION (Hero Greeting & Daily Goal, Smart Status Pills,
    // Global Ctrl+K Command Palette, Dashboard Tools Dropdown)
    // =========================================================================
    function toggleDashToolsMenu() {
      document.getElementById('dashToolsMenu')?.classList.toggle('hidden');
    }
    function closeDashToolsMenu() {
      document.getElementById('dashToolsMenu')?.classList.add('hidden');
    }
    document.addEventListener('click', (e) => {
      const m = document.getElementById('dashToolsMenu');
      if (m && !m.classList.contains('hidden') && !e.target.closest('#dashToolsMenu') && !e.target.closest('[onclick*="toggleDashToolsMenu"]')) {
        m.classList.add('hidden');
      }
    });

    function renderV21DailyHero() {
      const h = new Date().getHours();
      const greet = h < 12 ? 'صباح الخير' : (h < 18 ? 'طاب يومك' : 'مساء الخير');
      const who = typeof getCurrentDisplayName === 'function' ? getCurrentDisplayName() : 'فريق الدعم';
      const titleEl = document.getElementById('v21GreetingTitle');
      if (titleEl) titleEl.textContent = `${greet} يا ${who} 👋`;
      const todayKey = new Date().toISOString().slice(0, 10);
      const todayNew = allComplaints.filter(c => (c.created_at || '').slice(0, 10) === todayKey).length;
      const todaySolved = allComplaints.filter(c => c.status === 'تم الحل' && ((c.resolved_at || c.updated_at || '').slice(0, 10) === todayKey)).length;
      const totalAll = allComplaints.length;
      const totalSolved = allComplaints.filter(c => c.status === 'تم الحل').length;
      const pct = totalAll ? Math.round((totalSolved / totalAll) * 100) : 0;
      const txtEl = document.getElementById('v21DailyGoalText');
      if (txtEl) txtEl.textContent = `اليوم: وصلت ${todayNew} شكوى وتم إغلاق ${todaySolved} شكوى • إجمالي الإنجاز العام: ${pct}% (${totalSolved} من ${totalAll})`;
      const barEl = document.getElementById('v21DailyGoalBar');
      if (barEl) barEl.style.width = pct + '%';
    }

    function applySmartStatusPill(mode) {
      const st = document.getElementById('filterStatus');
      const od = document.getElementById('filterOverdue');
      const ur = document.getElementById('filterUrgent');
      const sp = document.getElementById('filterSupplemented');
      if (st) st.value = '';
      if (od) od.checked = false;
      if (ur) ur.checked = false;
      if (sp) sp.checked = false;
      if (mode === 'open' && st) st.value = 'مفتوحة';
      else if (mode === 'prog' && st) st.value = 'قيد المتابعة';
      else if (mode === 'done' && st) st.value = 'تم الحل';
      else if (mode === 'urgent' && ur) ur.checked = true;
      else if (mode === 'overdue' && od) od.checked = true;
      else if (mode === 'supp' && sp) sp.checked = true;
      renderComplaintsTable();
    }

    function renderSmartStatusPillsBar(activeMode = null) { return; // removed in V.44.11
      const bar = document.getElementById('smartStatusPillsBar');
      if (!bar) return;
      const counts = {
        all: allComplaints.length,
        open: allComplaints.filter(c => c.status === 'مفتوحة').length,
        prog: allComplaints.filter(c => c.status === 'قيد المتابعة').length,
        done: allComplaints.filter(c => c.status === 'تم الحل').length,
        urgent: allComplaints.filter(c => c.is_urgent && c.status !== 'تم الحل').length,
        overdue: allComplaints.filter(c => isComplaintOverdue(c)).length,
        supp: allComplaints.filter(c => isRecentlySupplemented(c)).length
      };
      const pills = [
        ['all', 'الكل', counts.all, 'bg-slate-800 text-white', 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'],
        ['open', '🔵 مفتوحة', counts.open, 'bg-sky-600 text-white', 'bg-sky-50 text-sky-900 border-sky-200 hover:bg-sky-100'],
        ['prog', '🟡 قيد المتابعة', counts.prog, 'bg-amber-500 text-white', 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100'],
        ['done', '🟢 تم الحل', counts.done, 'bg-emerald-600 text-white', 'bg-emerald-50 text-emerald-900 border-emerald-200 hover:bg-emerald-100'],
        ['urgent', '🔥 عاجل', counts.urgent, 'bg-red-600 text-white', 'bg-red-50 text-red-900 border-red-200 hover:bg-red-100'],
        ['overdue', '⏰ متأخرة', counts.overdue, 'bg-rose-600 text-white', 'bg-rose-50 text-rose-900 border-rose-200 hover:bg-rose-100'],
        ['supp', '✨ مستكملة', counts.supp, 'bg-teal-600 text-white', 'bg-teal-50 text-teal-900 border-teal-200 hover:bg-teal-100']
      ];
      bar.innerHTML = pills.map(([id, lbl, cnt, actCls, idleCls]) => {
        const isAct = activeMode === id || (activeMode === null && id === 'all' && !document.getElementById('filterStatus')?.value && !document.getElementById('filterUrgent')?.checked && !document.getElementById('filterOverdue')?.checked && !document.getElementById('filterSupplemented')?.checked);
        return `<button type="button" onclick="applySmartStatusPill('${id}')" class="px-3 py-1.5 rounded-full border text-xs font-extrabold transition flex items-center gap-1.5 shadow-sm ${isAct ? actCls + ' border-transparent' : idleCls}">
          <span>${lbl}</span>
          <span class="px-1.5 py-0.5 rounded-full text-[10px] font-mono ${isAct ? 'bg-white/25 text-white' : 'bg-black/10'}">${cnt}</span>
        </button>`;
      }).join('');
    }

    // Global Command Palette Search (Ctrl+K)
    function openGlobalCommandSearch() {
      const m = document.getElementById('globalCommandModal');
      const inp = document.getElementById('globalCommandInput');
      if (!m || !inp) return;
      m.classList.remove('hidden');
      inp.value = '';
      renderGlobalCommandResults('');
      setTimeout(() => inp.focus(), 50);
    }
    function closeGlobalCommandSearch() {
      document.getElementById('globalCommandModal')?.classList.add('hidden');
    }
    function renderGlobalCommandResults(q) {
      const box = document.getElementById('globalCommandResults');
      if (!box) return;
      const clean = (q || '').trim().toLowerCase();
      const matches = (clean
        ? allComplaints.filter(c => `${c.student_name} ${c.national_id} ${c.student_code} ${c.ticket_code} ${c.whatsapp}`.toLowerCase().includes(clean))
        : allComplaints.slice(0, 8)
      ).slice(0, 12);
      if (!matches.length) {
        box.innerHTML = '<div class="py-6 text-center text-slate-400 font-bold">لا توجد نتائج مطابقة</div>';
        return;
      }
      box.innerHTML = matches.map(c => `
        <button type="button" onclick="closeGlobalCommandSearch(); openDetailModal('${c.id}')" class="w-full text-right p-2.5 rounded-xl hover:bg-teal-50 border border-transparent hover:border-teal-200 flex items-center justify-between gap-2 transition">
          <div>
            <div class="font-extrabold text-slate-900">${c.student_name} <span class="font-mono text-teal-700 mr-1">${c.ticket_code}</span></div>
            <div class="text-[11px] text-slate-500">${c.grade} (${c.section}) • ${c.issue_type}</div>
          </div>
          <div>${statusBadge(c.status)}</div>
        </button>`).join('');
    }
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openGlobalCommandSearch();
      } else if (e.key === 'Escape') {
        closeGlobalCommandSearch();
      }
    });

    // =========================================================================
    // v24 FAQ & STUDENT GUIDELINES MANAGERS (Content + Show/Hide Toggles)
    // =========================================================================
    const DEFAULT_ADMIN_FAQS = [
      {
        q: 'ما هي شروط الصورة الشخصية 4×6 للاستمارة الإلكترونية؟',
        a: 'يجب أن تكون صورة حديثة وواضحة للوجه بالكامل بخلفية بيضاء سادة، ويمكنك قصّها وتوسيطها مباشرة داخل الخطوة 3.'
      },
      {
        q: 'نسيت كلمة مرور البريد المدرسي الموحد (Office 365)، ماذا أفعل؟',
        a: 'اختر خدمة «البريد المدرسي الموحد» ← «نسيان أو إعادة تعيين كلمة المرور»، وأدخل بريدك البديل الصحيح ورقم الواتساب.'
      },
      {
        q: 'ظهرت رسالة «الحساب غير مستهدف» عند فتح الاستمارة، ما السبب؟',
        a: 'تظهر عادةً قبل ربط الطالب بكشوف التقدم. قدّم شكوى واختر «الحساب غير مستهدف» لمراجعة قيدك على موقع الوزارة.'
      },
      {
        q: 'طُلب مني استكمال بيانات أو صورة لشكوى سابقة، هل أقدم شكوى جديدة؟',
        a: 'لا تقدم شكوى جديدة! اذهب إلى «متابعة حالة شكوى سابقة» وأدخل رقمك القومي ثم اضغط «استكمال البيانات أو الصور الناقصة».'
      }
    ];

    const DEFAULT_ADMIN_GUIDELINES = [
      'تأكد من كتابة الرقم القومي (14 رقماً) بالأرقام الإنجليزية دون مسافات.',
      'عند اختيار الاستمارة الإلكترونية فقط، يُطلب إدخال العنوان وقسم الشرطة ومهنة ولي الأمر وصورة 4×6 بخلفية بيضاء.',
      'احتفظ برقم المتابعة الذي سيظهر بعد الإرسال للاستعلام عن الحل لاحقاً.',
      'جميع الصور والمستندات محفوظة بشكل خاص ولا يطلع عليها إلا مسؤول الدعم الفني بالمدرسة.'
    ];

    function getFaqItemsList() {
      return (Array.isArray(currentSettings.faq_items) && currentSettings.faq_items.length)
        ? currentSettings.faq_items
        : DEFAULT_ADMIN_FAQS.map(x => ({ ...x }));
    }

    function getGuidelinesItemsList() {
      return (Array.isArray(currentSettings.guidelines_items) && currentSettings.guidelines_items.length)
        ? currentSettings.guidelines_items
        : [...DEFAULT_ADMIN_GUIDELINES];
    }

    async function persistFaqAndGuidelinesPatch(patch, successMsg) {
      currentSettings = { ...currentSettings, ...patch };
      if (sb) {
        const { error } = await sb.from('school_settings')
          .update({ ...patch, updated_at: new Date().toISOString() })
          .eq('id', 1);
        if (error) {
          showToast('تعذر الحفظ في Supabase — تأكد من تشغيل كود SQL الخاص بالإصدار v24 أولاً');
          return false;
        }
      } else {
        localStorage.setItem(DEMO_SETTINGS_KEY, JSON.stringify(currentSettings));
      }
      renderSettingsFaqList();
      renderSettingsGuidelinesList();
      if (successMsg) showToast(successMsg);
      return true;
    }

    function renderSettingsFaqList() {
      const wrap = document.getElementById('settingsFaqList');
      if (!wrap) return;
      const list = getFaqItemsList();
      wrap.innerHTML = list.map((item, idx) => `
        <div class="flex items-start justify-between gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs">
          <div class="space-y-1 flex-1 min-w-0">
            <div class="font-extrabold text-slate-800">${idx + 1}. ${escapeHtml(item.q || '')}</div>
            <div class="text-slate-600 whitespace-pre-line leading-relaxed">${escapeHtml(item.a || '')}</div>
          </div>
          <div class="shrink-0 flex items-center gap-1.5">
            <button type="button" onclick="editFaqItem(${idx})" class="px-2 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold">تعديل</button>
            <button type="button" onclick="deleteFaqItem(${idx})" class="px-2 py-1 rounded-lg bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 font-bold">حذف</button>
          </div>
        </div>
      `).join('');
    }

    function toggleFaqVisibilitySetting(isVisible) {
      persistFaqAndGuidelinesPatch(
        { faq_visible: Boolean(isVisible) },
        isVisible ? 'تم إظهار قسم الأسئلة الشائعة في بوابة الطالب ✓' : 'تم إخفاء قسم الأسئلة الشائعة من بوابة الطالب ✓'
      );
    }

    function addFaqItem() {
      const qEl = document.getElementById('newFaqQ');
      const aEl = document.getElementById('newFaqA');
      const q = (qEl?.value || '').trim();
      const a = (aEl?.value || '').trim();
      if (!q || !a) return showToast('يرجى كتابة السؤال والإجابة معاً');
      const next = [...getFaqItemsList(), { q, a }];
      if (qEl) qEl.value = '';
      if (aEl) aEl.value = '';
      persistFaqAndGuidelinesPatch({ faq_items: next }, 'تمت إضافة السؤال الشائع وتحديث بوابة الطالب ✓');
    }

    function editFaqItem(idx) {
      const list = getFaqItemsList();
      const item = list[idx];
      if (!item) return;
      const newQ = prompt('تعديل السؤال:', item.q);
      if (newQ === null || !newQ.trim()) return;
      const newA = prompt('تعديل الإجابة:', item.a);
      if (newA === null || !newA.trim()) return;
      const next = list.map((x, i) => i === idx ? { q: newQ.trim(), a: newA.trim() } : x);
      persistFaqAndGuidelinesPatch({ faq_items: next }, 'تم تعديل السؤال الشائع بنجاح ✓');
    }

    function deleteFaqItem(idx) {
      const list = getFaqItemsList();
      if (list.length <= 1) return showToast('اترك سؤالاً واحداً على الأقل أو أخفِ القسم من زر الإظهار أعلاه');
      const next = list.filter((_, i) => i !== idx);
      persistFaqAndGuidelinesPatch({ faq_items: next }, 'تم حذف السؤال الشائع ✓');
    }

    function resetFaqDefaults() {
      if (!confirm('هل تريد استعادة الأسئلة الشائعة الافتراضية؟')) return;
      persistFaqAndGuidelinesPatch(
        { faq_items: DEFAULT_ADMIN_FAQS.map(x => ({ ...x })), faq_visible: true },
        'تمت استعادة الأسئلة الشائعة الافتراضية ✓'
      );
      const vis = document.getElementById('s_faq_visible');
      if (vis) vis.checked = true;
    }

    function renderSettingsGuidelinesList() {
      const wrap = document.getElementById('settingsGuidelinesList');
      if (!wrap) return;
      const list = getGuidelinesItemsList();
      wrap.innerHTML = list.map((txt, idx) => `
        <div class="flex items-start justify-between gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs">
          <div class="text-slate-700 font-bold leading-relaxed flex-1 min-w-0">${idx + 1}. ${escapeHtml(txt || '')}</div>
          <div class="shrink-0 flex items-center gap-1.5">
            <button type="button" onclick="editGuidelineItem(${idx})" class="px-2 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold">تعديل</button>
            <button type="button" onclick="deleteGuidelineItem(${idx})" class="px-2 py-1 rounded-lg bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 font-bold">حذف</button>
          </div>
        </div>
      `).join('');
    }

    function toggleGuidelinesVisibilitySetting(isVisible) {
      persistFaqAndGuidelinesPatch(
        { guidelines_visible: Boolean(isVisible) },
        isVisible ? 'تم إظهار بطاقة الإرشادات للطلاب ✓' : 'تم إخفاء بطاقة الإرشادات من بوابة الطالب ✓'
      );
    }

    function addGuidelineItem() {
      const el = document.getElementById('newGuidelineText');
      const txt = (el?.value || '').trim();
      if (!txt) return showToast('يرجى كتابة نص الإرشاد أولاً');
      const next = [...getGuidelinesItemsList(), txt];
      if (el) el.value = '';
      persistFaqAndGuidelinesPatch({ guidelines_items: next }, 'تمت إضافة الإرشاد وتحديث بوابة الطالب ✓');
    }

    function editGuidelineItem(idx) {
      const list = getGuidelinesItemsList();
      const cur = list[idx];
      if (cur === undefined) return;
      const updated = prompt('تعديل نص الإرشاد:', cur);
      if (updated === null || !updated.trim()) return;
      const next = list.map((x, i) => i === idx ? updated.trim() : x);
      persistFaqAndGuidelinesPatch({ guidelines_items: next }, 'تم تعديل الإرشاد بنجاح ✓');
    }

    function deleteGuidelineItem(idx) {
      const list = getGuidelinesItemsList();
      if (list.length <= 1) return showToast('اترك بنداً واحداً على الأقل أو أخفِ البطاقة من زر الإظهار أعلاه');
      const next = list.filter((_, i) => i !== idx);
      persistFaqAndGuidelinesPatch({ guidelines_items: next }, 'تم حذف الإرشاد ✓');
    }

    function resetGuidelinesDefaults() {
      if (!confirm('هل تريد استعادة الإرشادات الافتراضية؟')) return;
      persistFaqAndGuidelinesPatch(
        { guidelines_items: [...DEFAULT_ADMIN_GUIDELINES], guidelines_visible: true },
        'تمت استعادة الإرشادات الافتراضية ✓'
      );
      const vis = document.getElementById('s_guidelines_visible');
      if (vis) vis.checked = true;
    }


    // =========================================================================
    // v25 ADMIN UPGRADES:
    // 1) QR Camera Scanner
    // 2) EMIS Excel Cross-Matcher
    // 3) Fair Load Balancing
    // 4) Rectangular 4x6 Auto-Crop + Auto-Enhancer + Name/Track Strip
    // 5) Troubleshooter Editor (Show/Hide + Edit Existing + Add/Delete)
    // 6) Privacy-Safe SHA-256 Readiness Roster Uploader
    // 7) School Preset Export/Import (JSON)
    // 8) System Health & Free-Tier Monitor
    // =========================================================================

    // --- 1) QR Camera Scanner ---
    let _qrStream = null;
    let _qrScanTimer = null;

    async function openQrScannerModal() {
      document.getElementById('qrScannerModal')?.classList.remove('hidden');
      const st = document.getElementById('qrScannerStatus');
      const vid = document.getElementById('qrScannerVideo');
      const inp = document.getElementById('qrManualFallbackInput');
      if (inp) inp.value = '';
      if (st) st.textContent = 'جاري تشغيل الكاميرا...';
      try {
        _qrStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (vid) {
          vid.srcObject = _qrStream;
          await vid.play();
        }
        if ('BarcodeDetector' in window) {
          const detector = new BarcodeDetector({ formats: ['qr_code', 'code_128'] });
          if (st) st.textContent = '✓ الكاميرا جاهزة — وجّهها نحو رمز QR لإيصال الطالب';
          _qrScanTimer = setInterval(async () => {
            if (!vid || vid.readyState < 2) return;
            try {
              const codes = await detector.detect(vid);
              if (codes && codes.length && codes[0].rawValue) {
                handleScannedQrValue(codes[0].rawValue);
              }
            } catch (_) {}
          }, 450);
        } else {
          if (st) st.textContent = 'المتصفح يعمل بدون BarcodeDetector — يمكنك الكتابة أو المسح بقارئ USB بالأسفل.';
        }
      } catch (e) {
        if (st) st.textContent = 'تعذر فتح الكاميرا (تأكد من منح الإذن) — يمكنك البحث اليدوي بالأسفل.';
      }
    }

    function closeQrScannerModal() {
      if (_qrScanTimer) { clearInterval(_qrScanTimer); _qrScanTimer = null; }
      if (_qrStream) { _qrStream.getTracks().forEach(t => t.stop()); _qrStream = null; }
      document.getElementById('qrScannerModal')?.classList.add('hidden');
    }

    function handleScannedQrValue(rawVal) {
      const txt = String(rawVal || '').trim();
      if (!txt) return;
      const ticketMatch = txt.match(/ST-\d{4}-\d+/i);
      const nidMatch = txt.match(/\b\d{14}\b/);
      const needle = (ticketMatch ? ticketMatch[0] : (nidMatch ? nidMatch[0] : txt)).toUpperCase();
      const found = allComplaints.find(c =>
        (c.ticket_code || '').toUpperCase() === needle ||
        (c.national_id || '') === needle
      );
      if (found) {
        closeQrScannerModal();
        openDetailModal(found.id);
        showToast(`✓ تم فتح الشكوى ${found.ticket_code} فوراً`);
      } else {
        showToast(`لم يتم العثور على شكوى مطابقة لـ: ${needle}`);
      }
    }

    // --- 2) EMIS Ministry Excel Cross-Matcher ---
    let _emisCompareData = null;

    function openEmisCompareModal() {
      document.getElementById('emisCompareModal')?.classList.remove('hidden');
    }
    function closeEmisCompareModal() {
      document.getElementById('emisCompareModal')?.classList.add('hidden');
    }

    async function processEmisCompareExcel(input) {
      const file = input?.files?.[0];
      if (!file) return;
      if (typeof XLSX === 'undefined') return showToast('مكتبة Excel غير محمّلة');
      try {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
        const emisRows = [];
        rows.forEach((r, idx) => {
          if (idx === 0) return;
          const cells = r.map(x => String(x || '').trim());
          const nidCell = cells.find(x => /^\d{14}$/.test(x.replace(/\D/g, '')));
          if (!nidCell) return;
          const nid = nidCell.replace(/\D/g, '');
          const nameCell = cells.find(x => x !== nidCell && /[\u0600-\u06FF]{3,}/.test(x)) || 'طالب بدون اسم بالكشف';
          emisRows.push({ nid, name: nameCell });
        });
        if (!emisRows.length) return showToast('لم يتم العثور على أرقام قومية (14 رقماً) داخل الملف');

        const openMatched = [];
        const solvedPending = [];
        const noComplaint = [];
        emisRows.forEach(er => {
          const matches = allComplaints.filter(c => (c.national_id || '').trim() === er.nid);
          if (!matches.length) {
            noComplaint.push(er);
          } else {
            const hasOpen = matches.find(m => m.status !== 'تم الحل');
            if (hasOpen) openMatched.push({ ...er, complaint: hasOpen });
            else solvedPending.push({ ...er, complaint: matches[0] });
          }
        });
        _emisCompareData = { openMatched, solvedPending, noComplaint };

        const sumEl = document.getElementById('emisCompareSummary');
        const resEl = document.getElementById('emisCompareResults');
        document.getElementById('emisExportUnmatchedBtn')?.classList.remove('hidden');
        if (sumEl) {
          sumEl.classList.remove('hidden');
          sumEl.innerHTML = `
            <div class="rounded-xl bg-rose-50 border border-rose-200 p-3 text-center"><div class="text-rose-700 font-bold">🔴 لديهم شكوى مفتوحة</div><div class="text-xl font-extrabold text-rose-900 mt-1">${openMatched.length}</div></div>
            <div class="rounded-xl bg-amber-50 border border-amber-200 p-3 text-center"><div class="text-amber-700 font-bold">🟡 حُلّت شكواهم (لم يطبعوا)</div><div class="text-xl font-extrabold text-amber-900 mt-1">${solvedPending.length}</div></div>
            <div class="rounded-xl bg-slate-100 border border-slate-200 p-3 text-center"><div class="text-slate-700 font-bold">⚪ لم يقدموا شكوى</div><div class="text-xl font-extrabold text-slate-900 mt-1">${noComplaint.length}</div></div>`;
        }
        if (resEl) {
          resEl.innerHTML = `
            <div class="space-y-2">
              <div class="font-extrabold text-rose-800">🔴 طلاب بالكشف ولديهم شكوى مفتوحة حالياً (${openMatched.length}):</div>
              ${openMatched.slice(0, 25).map(x => `
                <div class="flex items-center justify-between bg-rose-50/50 border border-rose-200 rounded-xl px-3 py-2">
                  <div><span class="font-extrabold">${escapeHtml(x.complaint.student_name || x.name)}</span> — <span class="font-mono text-[11px]">${x.nid}</span> <span class="text-rose-700 font-bold">(${x.complaint.status})</span></div>
                  <button type="button" onclick="closeEmisCompareModal(); openDetailModal('${x.complaint.id}')" class="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold">فتح الشكوى</button>
                </div>`).join('') || '<div class="text-slate-500">لا يوجد.</div>'}
            </div>
            <div class="space-y-2 pt-2">
              <div class="font-extrabold text-amber-800">🟡 طلاب تم حل شكواهم وما زالوا بكشف عدم الاعتماد (${solvedPending.length}):</div>
              ${solvedPending.slice(0, 25).map(x => `
                <div class="flex items-center justify-between bg-amber-50/50 border border-amber-200 rounded-xl px-3 py-2">
                  <div><span class="font-extrabold">${escapeHtml(x.complaint.student_name || x.name)}</span> — <span class="font-mono text-[11px]">${x.nid}</span></div>
                  <button type="button" onclick="closeEmisCompareModal(); openDetailModal('${x.complaint.id}')" class="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-bold">متابعة</button>
                </div>`).join('') || '<div class="text-slate-500">لا يوجد.</div>'}
            </div>
            <div class="text-[11px] text-slate-500 pt-1">💡 استخدم زر «تصدير نتيجة المطابقة Excel» بالأعلى لتحميل التقرير الكامل بجميع القوائم الثلاث.</div>`;
        }
      } catch (err) {
        showToast('تعذر قراءة ملف Excel: ' + err.message);
      }
    }

    function exportEmisCompareReport() {
      if (!_emisCompareData || typeof XLSX === 'undefined') return;
      const rows = [
        ..._emisCompareData.openMatched.map(x => ({ 'التصنيف': 'لديه شكوى مفتوحة', 'الرقم القومي': x.nid, 'الاسم': x.complaint.student_name || x.name, 'رقم التذكرة': x.complaint.ticket_code, 'الحالة': x.complaint.status, 'الواتساب': x.complaint.whatsapp || '' })),
        ..._emisCompareData.solvedPending.map(x => ({ 'التصنيف': 'حُلت الشكوى ولم يعتمد', 'الرقم القومي': x.nid, 'الاسم': x.complaint.student_name || x.name, 'رقم التذكرة': x.complaint.ticket_code, 'الحالة': x.complaint.status, 'الواتساب': x.complaint.whatsapp || '' })),
        ..._emisCompareData.noComplaint.map(x => ({ 'التصنيف': 'لم يقدم شكوى', 'الرقم القومي': x.nid, 'الاسم': x.name, 'رقم التذكرة': '', 'الحالة': '', 'الواتساب': '' }))
      ];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'مطابقة_EMIS');
      XLSX.writeFile(wb, `emis_compare_report_${new Date().toISOString().slice(0,10)}.xlsx`);
    }

    // --- 3) Fair Load Balancing ---
    function toggleAutoBalanceSetting(enabled) {
      persistFaqAndGuidelinesPatch(
        { auto_balance_enabled: Boolean(enabled) },
        enabled ? 'تم تفعيل التوزيع التلقائي العادل ✓' : 'تم إيقاف التوزيع التلقائي العادل'
      );
    }

    async function balanceUnassignedTicketsNow() {
      const profiles = (typeof getStaffProfilesList === 'function' ? getStaffProfilesList() : [])
        .filter(p => p && p.email && p.active !== false);
      if (!profiles.length) return showToast('أضف الموظفين أولاً في تبويب «الفريق والصلاحيات» لتفعيل التوزيع العادل');
      const unassigned = allComplaints.filter(c => c.status !== 'تم الحل' && !(c.assigned_to || '').trim());
      if (!unassigned.length) return showToast('✓ جميع الشكاوى المفتوحة مسندة بالفعل');

      // Count current open load per staff member
      const loadMap = {};
      profiles.forEach(p => { loadMap[p.name || p.email] = 0; });
      allComplaints.filter(c => c.status !== 'تم الحل' && c.assigned_to).forEach(c => {
        if (loadMap[c.assigned_to] !== undefined) loadMap[c.assigned_to]++;
      });

      let assignedCount = 0;
      for (const c of unassigned) {
        const eligible = profiles.filter(p => !p.section_scope || p.section_scope === 'الكل' || p.section_scope === c.section);
        const pool = eligible.length ? eligible : profiles;
        pool.sort((a, b) => (loadMap[a.name || a.email] || 0) - (loadMap[b.name || b.email] || 0));
        const chosen = pool[0];
        const assigneeName = chosen.name || chosen.email;
        loadMap[assigneeName] = (loadMap[assigneeName] || 0) + 1;
        c.assigned_to = assigneeName;
        if (sb) {
          await sb.from('complaints').update({ assigned_to: assigneeName, updated_at: new Date().toISOString() }).eq('id', c.id);
        }
        assignedCount++;
      }
      if (!sb) localStorage.setItem(DEMO_KEY, JSON.stringify(allComplaints));
      renderComplaintsTable();
      showToast(`⚖️ تم توزيع ${assignedCount} شكوى غير مسندة بالتساوي على فريق العمل ✓`);
    }

    // --- 4) Rectangular 4x6 Admin Auto-Cropper + Auto-Enhancer + Name/Track Strip ---
    function detectAdminPortraitBounds(img) {
      const sw = 120, sh = Math.max(80, Math.round(120 * (img.height / img.width)));
      const tmp = document.createElement('canvas');
      tmp.width = sw; tmp.height = sh;
      const tctx = tmp.getContext('2d');
      tctx.drawImage(img, 0, 0, sw, sh);
      const data = tctx.getImageData(0, 0, sw, sh).data;
      const bgR = (data[0] + data[(sw - 1) * 4]) / 2;
      const bgG = (data[1] + data[(sw - 1) * 4 + 1]) / 2;
      const bgB = (data[2] + data[(sw - 1) * 4 + 2]) / 2;
      let minX = sw, maxX = 0, minY = sh, maxY = 0, found = 0;
      for (let y = 0; y < sh; y++) {
        for (let x = 0; x < sw; x++) {
          const i = (y * sw + x) * 4;
          const diff = Math.abs(data[i] - bgR) + Math.abs(data[i + 1] - bgG) + Math.abs(data[i + 2] - bgB);
          if (diff > 55) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            found++;
          }
        }
      }
      if (found < 60 || (maxX - minX) < 12 || (maxY - minY) < 12) return { cx: 0.5, cy: 0.42, wRatio: 0.85, hRatio: 0.85 };
      return { cx: ((minX + maxX) / 2) / sw, cy: ((minY + maxY) / 2) / sh, wRatio: (maxX - minX) / sw, hRatio: (maxY - minY) / sh };
    }

    function applyAdminWhiteBgEnhance(ctx, width, height) {
      const imgData = ctx.getImageData(0, 0, width, height);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        let r = Math.min(255, Math.max(0, (d[i] - 128) * 1.07 + 135));
        let g = Math.min(255, Math.max(0, (d[i + 1] - 128) * 1.07 + 135));
        let b = Math.min(255, Math.max(0, (d[i + 2] - 128) * 1.07 + 135));
        const maxC = Math.max(r, g, b), minC = Math.min(r, g, b);
        if (minC > 195 && (maxC - minC) < 26) { r = 255; g = 255; b = 255; }
        d[i] = r; d[i + 1] = g; d[i + 2] = b;
      }
      ctx.putImageData(imgData, 0, 0);
    }

    function drawAdminRect4x6(canvas, im, sx, sy, zoom, enhance, showCap, capName, capMeta, previewW) {
      const ctx = canvas.getContext('2d');
      const W = canvas.width, H = canvas.height;
      const sf = W / (previewW || 240);
      const photoH = showCap ? Math.round(H * 0.78) : H;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, W, H);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W, photoH);
      ctx.clip();
      const base = Math.max(W / im.width, photoH / im.height);
      const dw = im.width * base * zoom, dh = im.height * base * zoom;
      ctx.drawImage(im, (W - dw) / 2 + sx * sf, (photoH - dh) / 2 + sy * sf, dw, dh);
      ctx.restore();
      if (enhance) applyAdminWhiteBgEnhance(ctx, W, photoH);
      if (showCap) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, photoH, W, H - photoH);
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = Math.max(1, sf);
        ctx.beginPath(); ctx.moveTo(0, photoH); ctx.lineTo(W, photoH); ctx.stroke();
        ctx.direction = 'rtl'; ctx.textAlign = 'center';
        ctx.fillStyle = '#0f172a';
        ctx.font = `800 ${Math.round(12.5 * sf)}px Cairo, sans-serif`;
        ctx.fillText((capName || 'الاسم رباعي').trim(), W / 2, photoH + Math.round(25 * sf), W - Math.round(16 * sf));
        ctx.fillStyle = '#334155';
        ctx.font = `700 ${Math.round(10.5 * sf)}px Cairo, sans-serif`;
        ctx.fillText((capMeta || 'الشعبة / المسار').trim(), W / 2, photoH + Math.round(48 * sf), W - Math.round(16 * sf));
      }
    }

    function autoFitAdminCrop4x6() {
      const im = _adminCrop.img;
      if (!im) return;
      const b = detectAdminPortraitBounds(im);
      const zEl = document.getElementById('adminCropZoom');
      const tz = Math.max(0.85, Math.min(1.6, 0.86 / Math.max(b.wRatio, b.hRatio, 0.55)));
      if (zEl) zEl.value = tz.toFixed(2);
      const showCap = document.getElementById('adminCropShowCaption')?.checked !== false;
      const photoH = showCap ? Math.round(360 * 0.78) : 360;
      const base = Math.max(240 / im.width, photoH / im.height);
      _adminCrop.x = Math.round((0.5 - b.cx) * im.width * base * tz);
      _adminCrop.y = Math.round((0.46 - b.cy) * im.height * base * tz);
      renderAdminCropPreview();
    }

    window.openAdminPhotoCropper = function(url, nid) {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => {
        _adminCrop.img = im; _adminCrop.x = 0; _adminCrop.y = 0; _adminCrop.nid = nid || 'student';
        const z = document.getElementById('adminCropZoom'); if (z) z.value = '1';
        const c = (typeof activeComplaint !== 'undefined' && activeComplaint) ? activeComplaint : allComplaints.find(x => x.national_id === nid);
        const cn = document.getElementById('adminCropCaptionName');
        const cm = document.getElementById('adminCropCaptionMeta');
        if (cn) cn.value = c?.student_name || '';
        if (cm) cm.value = [c?.track, c?.section, c?.grade].filter(Boolean).join(' — ');
        document.getElementById('adminCrop4x6Modal')?.classList.remove('hidden');
        autoFitAdminCrop4x6();
      };
      im.onerror = () => showToast('تعذر تحميل الصورة للقص');
      im.src = url;
    };

    window.renderAdminCropPreview = function() {
      const c = document.getElementById('adminCropCanvas');
      const im = _adminCrop.img;
      if (!c || !im) return;
      const zoom = parseFloat(document.getElementById('adminCropZoom')?.value || '1');
      const lbl = document.getElementById('adminCropZoomLbl');
      if (lbl) lbl.textContent = Math.round(zoom * 100) + '%';
      const enhance = Boolean(document.getElementById('adminCropEnhance')?.checked);
      const showCap = Boolean(document.getElementById('adminCropShowCaption')?.checked);
      const capName = document.getElementById('adminCropCaptionName')?.value || '';
      const capMeta = document.getElementById('adminCropCaptionMeta')?.value || '';
      drawAdminRect4x6(c, im, _adminCrop.x, _adminCrop.y, zoom, enhance, showCap, capName, capMeta, 240);
    };

    window.downloadAdminCropped4x6 = function() {
      const im = _adminCrop.img;
      if (!im) return;
      const zoom = parseFloat(document.getElementById('adminCropZoom')?.value || '1');
      const enhance = Boolean(document.getElementById('adminCropEnhance')?.checked);
      const showCap = Boolean(document.getElementById('adminCropShowCaption')?.checked);
      const capName = document.getElementById('adminCropCaptionName')?.value || '';
      const capMeta = document.getElementById('adminCropCaptionMeta')?.value || '';
      const out = document.createElement('canvas');
      out.width = 400; out.height = 600;
      drawAdminRect4x6(out, im, _adminCrop.x, _adminCrop.y, zoom, enhance, showCap, capName, capMeta, 240);
      const a = document.createElement('a');
      a.download = `${_adminCrop.nid || 'student'}_4x6_rect.jpg`;
      a.href = out.toDataURL('image/jpeg', 0.92);
      a.click();
      closeAdminPhotoCropper();
      showToast('✓ تم تحميل الصورة 4×6 المستطيلة بالوجه والكتفين والبيانات');
    };

    // --- 5) Troubleshooter Editor ---
    const DEFAULT_ADMIN_TROUBLESHOOTER = [
      {
        key: 'password',
        label: '🔑 نسيت كلمة سر البريد الموحد',
        title: '🔑 خطوات استعادة كلمة سر البريد الموحد بسرعة:',
        steps: [
          'ادخل على موقع البريد الموحد: office365.emis.gov.eg واختر «حساب الطالب».',
          'أدخل الرقم القومي وكود الطالب ثم اضغط «التحقق من البيانات» واضغط «إعادة تعيين كلمة المرور».',
          'إذا ظهرت رسالة خطأ أو رقم الهاتف القديم غير متاح، افتح شكوى جديدة بالأسفل وسنقوم بإعادة تعيينها لك.'
        ],
        service: 'البريد المدرسي الموحد'
      },
      {
        key: 'photo',
        label: '📷 رفض الصورة 4×6 على الموقع',
        title: '📷 شروط قبول الصورة 4×6 على موقع الاستمارة:',
        steps: [
          'يجب أن تكون الصورة بخلفية بيضاء سادة، حديثة، واضحة، وتُظهر الوجه والكتفين بدون نظارة شمسية.',
          'يمكنك استخدام زر «قص وتعديل الصورة 4×6» داخل الخطوة 3 لقصها تلقائياً وتحسين الإضاءة والخلفية.',
          'إذا استمر الرفض، ارفعها في الشكوى وسنجهزها لك بمقاس الوزارة ونرفعها.'
        ],
        service: 'الاستمارة الإلكترونية'
      },
      {
        key: 'activate',
        label: '📧 تفعيل البريد الموحد لأول مرة',
        title: '📧 خطوات تفعيل البريد المدرسي الموحد:',
        steps: [
          'افتح office365.emis.gov.eg ← «حساب الطالب» وأدخل الرقم القومي وكود الطالب.',
          'أدخل رقم موبايلك وبريدك البديل لتصلك رسالة التفعيل وكلمة المرور المؤقتة.',
          'في حالة وجود رسالة «الحساب غير موجود» أو خطأ بالبيانات، قدّم شكوى بالأسفل.'
        ],
        service: 'البريد المدرسي الموحد'
      },
      {
        key: 'data',
        label: '📝 خطأ في الاسم أو الشعبة',
        title: '📝 كيفية تصحيح خطأ في الاسم أو الشعبة أو اللغة الثانية:',
        steps: [
          'جهّز صورة واضحة من شهادة الميلاد المميكنة أو البطاقة الشخصية.',
          'افتح شكوى «الاستمارة الإلكترونية» بالأسفل وسيتولى مسؤول الإحصاء التعديل فوراً.'
        ],
        service: 'الاستمارة الإلكترونية'
      }
    ];

    function getTroubleshooterItemsList() {
      return (Array.isArray(currentSettings.troubleshooter_items) && currentSettings.troubleshooter_items.length)
        ? currentSettings.troubleshooter_items
        : DEFAULT_ADMIN_TROUBLESHOOTER.map(x => ({ ...x, steps: [...x.steps] }));
    }

    function renderSettingsTroubleshooterList() {
      const wrap = document.getElementById('settingsTroubleshooterList');
      if (!wrap) return;
      const list = getTroubleshooterItemsList();
      wrap.innerHTML = list.map((item, idx) => `
        <div class="flex items-start justify-between gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs">
          <div class="space-y-1 flex-1 min-w-0">
            <div class="font-extrabold text-indigo-950">${idx + 1}. ${escapeHtml(item.label || item.title || '')} <span class="mr-1 px-2 py-0.5 rounded-full text-[10px] bg-indigo-100 text-indigo-800">${escapeHtml(item.service || '')}</span></div>
            <ol class="list-decimal pr-4 text-slate-600 space-y-0.5">${(item.steps || []).map(st => `<li>${escapeHtml(st)}</li>`).join('')}</ol>
          </div>
          <div class="shrink-0 flex items-center gap-1.5">
            <button type="button" onclick="editTroubleshooterItem(${idx})" class="px-2 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold">تعديل</button>
            <button type="button" onclick="deleteTroubleshooterItem(${idx})" class="px-2 py-1 rounded-lg bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 font-bold">حذف</button>
          </div>
        </div>
      `).join('');
    }

    function toggleTroubleshooterVisibility(vis) {
      persistFaqAndGuidelinesPatch(
        { troubleshooter_visible: Boolean(vis) },
        vis ? 'تم إظهار «الحل السريع» للطلاب ✓' : 'تم إخفاء «الحل السريع» من بوابة الطالب ✓'
      );
    }

    function addTroubleshooterItem() {
      const label = (document.getElementById('newTsLabel')?.value || '').trim();
      const service = document.getElementById('newTsService')?.value || 'الاستمارة الإلكترونية';
      const stepsRaw = (document.getElementById('newTsSteps')?.value || '').trim();
      if (!label || !stepsRaw) return showToast('يرجى كتابة اسم الزر وخطوات الحل');
      const steps = stepsRaw.split('|').map(s => s.trim()).filter(Boolean);
      const next = [...getTroubleshooterItemsList(), { key: 'ts_' + Date.now(), label, title: label + ':', steps, service }];
      document.getElementById('newTsLabel').value = '';
      document.getElementById('newTsSteps').value = '';
      persistFaqAndGuidelinesPatch({ troubleshooter_items: next }, 'تمت إضافة الحل السريع بنجاح ✓').then(() => renderSettingsTroubleshooterList());
    }

    function editTroubleshooterItem(idx) {
      const list = getTroubleshooterItemsList();
      const item = list[idx];
      if (!item) return;
      const newLabel = prompt('تعديل اسم الزر / العنوان:', item.label || item.title || '');
      if (newLabel === null || !newLabel.trim()) return;
      const newStepsRaw = prompt('تعديل خطوات الحل (افصل بين كل خطوة بعلامة | ):', (item.steps || []).join(' | '));
      if (newStepsRaw === null || !newStepsRaw.trim()) return;
      const steps = newStepsRaw.split('|').map(s => s.trim()).filter(Boolean);
      const next = list.map((x, i) => i === idx ? { ...x, label: newLabel.trim(), title: newLabel.trim(), steps } : x);
      persistFaqAndGuidelinesPatch({ troubleshooter_items: next }, 'تم تعديل الحل السريع بنجاح ✓').then(() => renderSettingsTroubleshooterList());
    }

    function deleteTroubleshooterItem(idx) {
      const list = getTroubleshooterItemsList();
      if (list.length <= 1) return showToast('اترك حلاً واحداً على الأقل أو أخفِ القسم من زر الإظهار أعلاه');
      const next = list.filter((_, i) => i !== idx);
      persistFaqAndGuidelinesPatch({ troubleshooter_items: next }, 'تم حذف الحل السريع ✓').then(() => renderSettingsTroubleshooterList());
    }

    function resetTroubleshooterDefaults() {
      if (!confirm('هل تريد استعادة حلول «الحل السريع» الافتراضية؟')) return;
      persistFaqAndGuidelinesPatch(
        { troubleshooter_items: DEFAULT_ADMIN_TROUBLESHOOTER.map(x => ({ ...x, steps: [...x.steps] })), troubleshooter_visible: true },
        'تمت استعادة الحلول الافتراضية ✓'
      ).then(() => renderSettingsTroubleshooterList());
      const vis = document.getElementById('s_troubleshooter_visible');
      if (vis) vis.checked = true;
    }

    // --- 6) Privacy-Safe SHA-256 Readiness Roster Uploader ---
    async function adminSha256Prefix16(text) {
      const buf = new TextEncoder().encode(String(text || '').trim());
      const hashBuf = await crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(hashBuf)).map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
    }

    function updateReadinessRosterBadge() {
      const b = document.getElementById('readinessRosterCountBadge');
      if (!b) return;
      const obj = (currentSettings.readiness_roster && typeof currentSettings.readiness_roster === 'object' && !Array.isArray(currentSettings.readiness_roster)) ? currentSettings.readiness_roster : {};
      b.textContent = `${Object.keys(obj).length} طالب مرفوع`;
    }

    async function uploadReadinessRosterFile(input) {
      const file = input?.files?.[0];
      if (!file || typeof XLSX === 'undefined') return;
      try {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
        const rosterMap = {};
        for (let idx = 1; idx < rows.length; idx++) {
          const cells = rows[idx].map(x => String(x || '').trim());
          const nidCell = cells.find(x => /^\d{14}$/.test(x.replace(/\D/g, '')));
          if (!nidCell) continue;
          const nid = nidCell.replace(/\D/g, '');
          const rest = cells.filter(x => x && x !== nidCell).join(' — ');
          const isReady = /جاهز|معتمد|سليم|تم|ready|ok/i.test(rest) && !/ناقص|مرفوض|غير|خطأ/i.test(rest);
          const h = await adminSha256Prefix16(nid);
          rosterMap[h] = { st: isReady ? 'ready' : 'missing', note: rest || (isReady ? 'بياناتك جاهزة ومعتمدة' : 'يرجى استكمال البيانات الناقصة') };
        }
        const count = Object.keys(rosterMap).length;
        if (!count) return showToast('لم يتم العثور على أرقام قومية (14 رقماً) داخل الملف');
        await persistFaqAndGuidelinesPatch({ readiness_roster: rosterMap }, `✓ تم تشفير ورفع كشف الجاهزية لـ ${count} طالب بنجاح`);
        updateReadinessRosterBadge();
      } catch (e) {
        showToast('تعذر معالجة الملف: ' + e.message);
      }
    }

    async function clearReadinessRoster() {
      if (!confirm('هل تريد مسح كشف «هل استمارتي جاهزة؟» وإخفاء الأداة من بوابة الطالب؟')) return;
      await persistFaqAndGuidelinesPatch({ readiness_roster: {} }, 'تم مسح كشف الجاهزية وإخفاء الأداة ✓');
      updateReadinessRosterBadge();
    }

    // --- 7) School Preset Export / Import (JSON) ---
    function exportSchoolPresetJson() {
      const preset = {
        preset_version: 'v25',
        exported_at: new Date().toISOString(),
        faq_visible: currentSettings.faq_visible !== false,
        faq_items: getFaqItemsList(),
        guidelines_visible: currentSettings.guidelines_visible !== false,
        guidelines_items: getGuidelinesItemsList(),
        troubleshooter_visible: currentSettings.troubleshooter_visible !== false,
        troubleshooter_items: getTroubleshooterItemsList(),
        quick_solutions: getActiveQuickSolutions(),
        tutorial_videos: getTutorialVideosList(),
        dashboard_links: getDashboardLinksList(),
        working_hours_text: currentSettings.working_hours_text || '',
        expected_sla_text: currentSettings.expected_sla_text || '',
        sla_hours: currentSettings.sla_hours || 24,
        custom_tags: currentSettings.custom_tags || [],
        portal_config: currentSettings.portal_config || {}
      };
      const blob = new Blob([JSON.stringify(preset, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `school_preset_${new Date().toISOString().slice(0,10)}.json`;
      a.click();
      showToast('📤 تم تصدير قالب إعدادات المدرسة جاهزاً للنقل لأي مدرسة أخرى ✓');
    }

    async function importSchoolPresetJson(input) {
      const file = input?.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const p = JSON.parse(text);
        if (!p || typeof p !== 'object') throw new Error('ملف غير صالح');
        const patch = {};
        ['faq_visible','faq_items','guidelines_visible','guidelines_items','troubleshooter_visible','troubleshooter_items','quick_solutions','tutorial_videos','dashboard_links','working_hours_text','expected_sla_text','sla_hours','custom_tags','portal_config'].forEach(k => {
          if (p[k] !== undefined) patch[k] = p[k];
        });
        await persistFaqAndGuidelinesPatch(patch, '📥 تم استيراد قالب الإعدادات وتطبيقه بنجاح ✓');
        loadSchoolSettings();
      } catch (e) {
        showToast('تعذر استيراد القالب: ' + e.message);
      } finally {
        input.value = '';
      }
    }

    // --- 8) System Health & Free-Tier Monitor ---
    async function runSystemHealthCheck() {
      const rowsEl = document.getElementById('hlTotalRows');
      const pingEl = document.getElementById('hlPingMs');
      const mediaEl = document.getElementById('hlMediaCount');
      const rtEl = document.getElementById('hlRealtimeStatus');
      if (rowsEl) rowsEl.textContent = allComplaints.length + ' شكوى';
      const photosCount = allComplaints.reduce((acc, c) => acc + (c.photo_4x6_path ? 1 : 0) + (c.id_card_path ? 1 : 0) + (c.error_screenshot_path ? 1 : 0), 0);
      if (mediaEl) mediaEl.textContent = `${photosCount} صورة (~${(photosCount * 0.25).toFixed(1)} MB)`;
      if (sb) {
        const t0 = performance.now();
        const { error } = await sb.from('school_settings').select('id').eq('id', 1).maybeSingle();
        const ms = Math.round(performance.now() - t0);
        if (pingEl) pingEl.textContent = error ? 'خطأ' : `${ms} ms`;
        if (rtEl) rtEl.textContent = error ? 'تحقق من الاتصال' : 'نشطة ✓';
      } else {
        if (pingEl) pingEl.textContent = 'محلي (Demo)';
      }
    }


    // =========================================================================
    // v26 FULL STUDENT PORTAL CMS STUDIO CONTROLLER
    // =========================================================================
    const DEFAULT_PORTAL_CMS = {
      show_working_hours_bar: true,
      show_deadline_bar: true,
      show_quick_help_bar: true,
      show_progress_bar: true,
      show_lookup_card: true,
      show_email_finder_card: true,
      show_official_links_card: true,
      show_voice_reader: true,
      show_footer_bar: true,
      form_title: 'تقديم شكوى جديدة',
      form_subtitle: 'يرجى إدخال البيانات بدقة كما في شهادة الميلاد أو البطاقة الشخصية',
      lookup_title: 'متابعة حالة شكوى سابقة',
      lookup_subtitle: 'أدخل رقم الشكوى أو الرقم القومي',
      guidelines_title: '📌 إرشادات هامة للطلاب',
      email_finder_title: 'اعرف بريدك المدرسي الموحد',
      email_finder_subtitle: 'اكتب كود الطالب لإظهار بريدك الموحد المتوقع ونسخه',
      official_links_title: 'الروابط الرسمية الموثوقة للوزارة',
      official_links_subtitle: 'ادخل مباشرة من هنا لتجنب المواقع المقلدة',
      success_title: 'تم تسجيل شكواك بنجاح',
      success_subtitle: 'تم إرسال بياناتك فوراً إلى فريق الدعم الفني، احتفظ برقم المتابعة التالي:',
      footer_text: '',
      official_links: [
        { label: '📧 إنشاء وتفعيل البريد المدرسي الموحد', url: 'https://office365.emis.gov.eg/' },
        { label: '📝 بوابة تسجيل الاستمارة الإلكترونية', url: 'https://moe-register.emis.gov.eg/login' }
      ],
      grades_list: [
        'الصف الثالث الثانوي',
        'الصف الثاني الثانوي',
        'الصف الأول الثانوي',
        'الصف الثالث الإعدادي',
        'الصف الثاني الإعدادي',
        'الصف الأول الإعدادي'
      ],
      tracks_list: ['أدبي', 'علمي علوم', 'علمي رياضة'],
      languages_list: ['ألماني', 'فرنسي'],
      issues_form: [
        'خطأ في البيانات الأساسية (الاسم / الرقم القومي / الديانة)',
        'تعديل الشعبة أو اللغة الثانية في الاستمارة',
        'مشكلة رفع أو مطابقة الصورة الشخصية 4×6',
        'تعذر حفظ أو اعتماد الاستمارة النهائية',
        'بعد تسجيل الدخول تظهر رسالة الحساب غير مستهدف',
        'استبدال البريد البديل',
        'مشكلة أخرى في الاستمارة الإلكترونية'
      ],
      issues_email: [
        'تفعيل البريد المدرسي الموحد لأول مرة',
        'نسيان أو إعادة تعيين كلمة المرور',
        'الحساب غير نشط أو غير مرتبط بكود الطالب',
        'تعذر استلام كود التحقق على الهاتف أو البريد البديل',
        'ظهور رسالة خطأ عند الدخول على Office 365',
        'مشكلة أخرى في البريد المدرسي الموحد'
      ],
      student_code_help: [
        'إيصال سداد المصروفات بالبريد أو فوري: ستجد كود الطالب مكوّن من 9 أرقام مطبوعاً أسفل اسم الطالب.',
        'استمارة العام الماضي أو شهادة النجاح: مكتوب بوضوح بجوار الرقم القومي.',
        'بوابة البريد الموحد: عند إدخال الرقم القومي في office365.emis.gov.eg يظهر الكود تلقائياً.',
        'شؤون الطلاب بالمدرسة: يمكنك الاستعلام عنه مباشرة من مسؤول الإحصاء بالمدرسة.'
      ]
    };

    let _pcOfficialLinksBuffer = [];

    function getMergedPortalConfig() {
      const saved = (currentSettings.portal_config && typeof currentSettings.portal_config === 'object') ? currentSettings.portal_config : {};
      return { ...DEFAULT_PORTAL_CMS, ...saved };
    }

    function loadPortalConfigToAdminUI() {
      const cfg = getMergedPortalConfig();
      const boolKeys = [
        'show_working_hours_bar', 'show_deadline_bar', 'show_quick_help_bar', 'show_progress_bar',
        'show_lookup_card', 'show_email_finder_card', 'show_official_links_card', 'show_voice_reader', 'show_footer_bar'
      ];
      boolKeys.forEach(k => {
        const el = document.getElementById('pc_' + k);
        if (el) el.checked = cfg[k] !== false;
      });
      const textKeys = [
        'form_title', 'form_subtitle', 'lookup_title', 'lookup_subtitle', 'guidelines_title',
        'email_finder_title', 'email_finder_subtitle', 'official_links_title', 'official_links_subtitle',
        'success_title', 'success_subtitle', 'footer_text'
      ];
      textKeys.forEach(k => {
        const el = document.getElementById('pc_' + k);
        if (el) el.value = cfg[k] || '';
      });
      const listKeys = ['grades_list', 'tracks_list', 'languages_list', 'issues_form', 'issues_email', 'student_code_help'];
      listKeys.forEach(k => {
        const el = document.getElementById('pc_' + k);
        if (el) el.value = (Array.isArray(cfg[k]) ? cfg[k] : DEFAULT_PORTAL_CMS[k]).join('\n');
      });
      _pcOfficialLinksBuffer = (Array.isArray(cfg.official_links) && cfg.official_links.length)
        ? cfg.official_links.map(x => ({ ...x }))
        : DEFAULT_PORTAL_CMS.official_links.map(x => ({ ...x }));
      const ocrModeEl = document.getElementById('pc_id_ocr_mode');
      if (ocrModeEl) ocrModeEl.value = cfg.id_ocr_mode || 'local';
      const ocrFnEl = document.getElementById('pc_id_ocr_fn_name');
      if (ocrFnEl) ocrFnEl.value = cfg.id_ocr_fn_name || 'ocr-national-id';
      renderPortalOfficialLinksAdmin();
    }

    function renderPortalOfficialLinksAdmin() {
      const wrap = document.getElementById('pcOfficialLinksList');
      if (!wrap) return;
      wrap.innerHTML = _pcOfficialLinksBuffer.map((lk, idx) => `
        <div class="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs">
          <div class="min-w-0 flex-1">
            <div class="font-extrabold text-slate-800 truncate">${escapeHtml(lk.label || '')}</div>
            <div class="text-[11px] font-mono text-indigo-700 truncate" dir="ltr">${escapeHtml(lk.url || '')}</div>
          </div>
          <div class="shrink-0 flex items-center gap-1.5">
            <button type="button" onclick="editPortalOfficialLink(${idx})" class="px-2 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold">تعديل</button>
            <button type="button" onclick="deletePortalOfficialLink(${idx})" class="px-2 py-1 rounded-lg bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 font-bold">حذف</button>
          </div>
        </div>
      `).join('');
    }

    function addPortalOfficialLink() {
      const lbl = (document.getElementById('pcNewLinkLabel')?.value || '').trim();
      const url = (document.getElementById('pcNewLinkUrl')?.value || '').trim();
      if (!lbl || !url) return showToast('يرجى كتابة عنوان الرابط والرابط URL');
      if (!/^https?:\/\//i.test(url)) return showToast('يرجى إدخال رابط صحيح يبدأ بـ https://');
      _pcOfficialLinksBuffer.push({ label: lbl, url });
      document.getElementById('pcNewLinkLabel').value = '';
      document.getElementById('pcNewLinkUrl').value = '';
      renderPortalOfficialLinksAdmin();
      saveFullPortalConfig();
    }

    function editPortalOfficialLink(idx) {
      const lk = _pcOfficialLinksBuffer[idx];
      if (!lk) return;
      const nl = prompt('تعديل عنوان الرابط:', lk.label);
      if (nl === null || !nl.trim()) return;
      const nu = prompt('تعديل الرابط (URL):', lk.url);
      if (nu === null || !nu.trim()) return;
      _pcOfficialLinksBuffer[idx] = { label: nl.trim(), url: nu.trim() };
      renderPortalOfficialLinksAdmin();
      saveFullPortalConfig();
    }

    function deletePortalOfficialLink(idx) {
      _pcOfficialLinksBuffer.splice(idx, 1);
      renderPortalOfficialLinksAdmin();
      saveFullPortalConfig();
    }

    function collectPortalConfigFromUI() {
      const lines = (id) => (document.getElementById(id)?.value || '').split('\n').map(x => x.trim()).filter(Boolean);
      const val = (id) => (document.getElementById(id)?.value || '').trim();
      const chk = (id) => document.getElementById(id)?.checked !== false;
      return {
        show_working_hours_bar: chk('pc_show_working_hours_bar'),
        show_deadline_bar: chk('pc_show_deadline_bar'),
        show_quick_help_bar: chk('pc_show_quick_help_bar'),
        show_progress_bar: chk('pc_show_progress_bar'),
        show_lookup_card: chk('pc_show_lookup_card'),
        show_email_finder_card: chk('pc_show_email_finder_card'),
        show_official_links_card: chk('pc_show_official_links_card'),
        show_voice_reader: chk('pc_show_voice_reader'),
        show_footer_bar: chk('pc_show_footer_bar'),
        form_title: val('pc_form_title'),
        form_subtitle: val('pc_form_subtitle'),
        lookup_title: val('pc_lookup_title'),
        lookup_subtitle: val('pc_lookup_subtitle'),
        guidelines_title: val('pc_guidelines_title'),
        email_finder_title: val('pc_email_finder_title'),
        email_finder_subtitle: val('pc_email_finder_subtitle'),
        official_links_title: val('pc_official_links_title'),
        official_links_subtitle: val('pc_official_links_subtitle'),
        success_title: val('pc_success_title'),
        success_subtitle: val('pc_success_subtitle'),
        footer_text: val('pc_footer_text'),
        official_links: _pcOfficialLinksBuffer.map(x => ({ ...x })),
        grades_list: lines('pc_grades_list'),
        tracks_list: lines('pc_tracks_list'),
        languages_list: lines('pc_languages_list'),
        issues_form: lines('pc_issues_form'),
        issues_email: lines('pc_issues_email'),
        student_code_help: lines('pc_student_code_help'),
        id_ocr_mode: val('pc_id_ocr_mode') || 'local',
        id_ocr_fn_name: val('pc_id_ocr_fn_name') || 'ocr-national-id'
      };
    }

    async function saveFullPortalConfig() {
      const cfg = collectPortalConfigFromUI();
      await persistFaqAndGuidelinesPatch({ portal_config: cfg }, '🎛️ تم حفظ جميع تعديلات بوابة الطالب وتطبيقها فوراً ✓');
    }

    async function resetFullPortalConfig() {
      if (!confirm('هل تريد استعادة جميع نصوص وقوائم بوابة الطالب إلى الوضع الافتراضي؟')) return;
      await persistFaqAndGuidelinesPatch({ portal_config: {} }, '↺ تمت استعادة الإعدادات الافتراضية لبوابة الطالب ✓');
      loadPortalConfigToAdminUI();
    }


    // =========================================================================
    // v28 SMART AUTO-RESPONSIVE ENGINE FOR ADMIN (Strict Mobile Lock + Resize)
    // =========================================================================
    function isStrictMobileAdminViewport() {
      const w = Math.min(window.innerWidth || 9999, document.documentElement?.clientWidth || 9999);
      const uaMobile = /Android|webOS|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent || '');
      const coarseTouch = Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
      if (w < 960) return true;
      if (uaMobile && w < 1024) return true;
      if (coarseTouch && w < 960) return true;
      return false;
    }

    function autoAdaptAdminViewportMode() {
      try { localStorage.removeItem('school_ui_device_mode'); } catch (_) {}
      const isMob = isStrictMobileAdminViewport();
      document.body.classList.remove('mode-desktop', 'mode-mobile');
      document.body.classList.add(isMob ? 'mode-mobile' : 'mode-desktop');
      setTimeout(() => {
        if (typeof gradeChartInstance !== 'undefined' && gradeChartInstance) gradeChartInstance.resize();
        if (typeof serviceChartInstance !== 'undefined' && serviceChartInstance) serviceChartInstance.resize();
        if (typeof trendChartInstance !== 'undefined' && trendChartInstance) trendChartInstance.resize();
      }, 150);
    }

    // Override setDeviceMode: refuses desktop mode on mobile & enforces live screen dimensions
    window.setDeviceMode = function() {
      autoAdaptAdminViewportMode();
    };

    autoAdaptAdminViewportMode();
    let _v28AdminResizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(_v28AdminResizeTimer);
      _v28AdminResizeTimer = setTimeout(autoAdaptAdminViewportMode, 120);
    });
    window.addEventListener('orientationchange', () => setTimeout(autoAdaptAdminViewportMode, 180));

  
    // =========================================================================
    // v30: REPLY PROOF IMAGE + FULL WHATSAPP REPLY COPY + OFFICIAL SEASON REPORT (A4)
    // =========================================================================
    window._dResolutionImageUrl = '';

    function setDetailResolutionImageUI(url) {
      window._dResolutionImageUrl = url || '';
      const inp = document.getElementById('d_resolution_image_input');
      const wrap = document.getElementById('d_resImgPreviewWrap');
      const img = document.getElementById('d_resImgPreview');
      const lnk = document.getElementById('d_resImgPreviewLink');
      const clr = document.getElementById('d_resImgClearBtn');
      const st = document.getElementById('d_resImgStatus');
      if (inp) inp.value = '';
      if (url) {
        if (img) img.src = url;
        if (lnk) lnk.href = url;
        wrap?.classList.remove('hidden');
        clr?.classList.remove('hidden');
        if (st) st.textContent = '✓ مرفقة وستظهر للطالب';
      } else {
        if (img) img.src = '';
        if (lnk) lnk.href = '#';
        wrap?.classList.add('hidden');
        clr?.classList.add('hidden');
        if (st) st.textContent = '';
      }
    }

    function clearDetailResolutionImage() {
      setDetailResolutionImageUI('');
      showToast('تمت إزالة صورة الرد — اضغط «حفظ التحديث» لتأكيد الإزالة');
    }

    async function uploadDetailResolutionImage(input) {
      const file = input?.files?.[0];
      if (!file) return;
      const st = document.getElementById('d_resImgStatus');
      if (st) st.textContent = '⏳ جارٍ ضغط ورفع الصورة...';
      try {
        const compressedBlob = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const im = new Image();
            im.onload = () => {
              const maxSide = 1280;
              let w = im.width, h = im.height;
              if (w > maxSide || h > maxSide) {
                const ratio = Math.min(maxSide / w, maxSide / h);
                w = Math.round(w * ratio);
                h = Math.round(h * ratio);
              }
              const cnv = document.createElement('canvas');
              cnv.width = w; cnv.height = h;
              const ctx = cnv.getContext('2d');
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, w, h);
              ctx.drawImage(im, 0, 0, w, h);
              cnv.toBlob(b => b ? resolve(b) : reject(new Error('تعذر ضغط الصورة')), 'image/jpeg', 0.85);
            };
            im.onerror = () => reject(new Error('ملف صورة غير صالح'));
            im.src = reader.result;
          };
          reader.onerror = () => reject(new Error('تعذر قراءة الملف'));
          reader.readAsDataURL(file);
        });

        const c = allComplaints.find(item => item.id === selectedComplaintId);
        const safeCode = String(c?.ticket_code || 'ticket').replace(/[^a-zA-Z0-9_-]/g, '');
        if (sb) {
          const path = `reply-proofs/${safeCode}_${Date.now()}.jpg`;
          const { error: upErr } = await sb.storage.from('school-branding').upload(path, compressedBlob, {
            contentType: 'image/jpeg',
            upsert: true
          });
          if (upErr) throw upErr;
          const { data } = sb.storage.from('school-branding').getPublicUrl(path);
          setDetailResolutionImageUI(data.publicUrl);
          showToast('✓ تم رفع صورة الإثبات — اضغط «حفظ التحديث» لحفظها مع الرد');
        } else {
          const dataUrl = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(compressedBlob); });
          setDetailResolutionImageUI(dataUrl);
          showToast('✓ تم إرفاق الصورة (وضع تجريبي)');
        }
      } catch (err) {
        if (st) st.textContent = '❌ فشل الرفع';
        showToast('تعذر رفع صورة الرد: ' + (err.message || err));
      }
    }

    function copyFullWhatsAppReply() {
      const c = allComplaints.find(item => item.id === selectedComplaintId);
      if (!c) return;
      const schoolName = (currentSettings.school_name || 'إدارة الدعم الفني والتحول الرقمي').trim();
      const statusVal = document.getElementById('d_status')?.value || c.status || '';
      const resText = (document.getElementById('d_resolution')?.value || '').trim();
      const checklist = typeof getSelectedSupplementChecklist === 'function' ? getSelectedSupplementChecklist() : (c.supplement_checklist || []);
      const portalUrl = window.location.href.split('?')[0].replace(/admin\.html$/i, '');

      const lines = [
        `السلام عليكم ورحمة الله وبركاته،`,
        `تحية طيبة من *${schoolName}* 🏫`,
        ``,
        `👤 *الطالب:* ${c.student_name}`,
        `🎫 *رقم الشكوى:* ${c.ticket_code}`,
        `📌 *الحالة الحالية:* ${statusVal}`
      ];

      if (resText) {
        lines.push(``, `✅ *الرد والإجراء المتخذ:*`, resText);
      }

      if (Array.isArray(checklist) && checklist.length > 0) {
        lines.push(``, `📋 *المستندات / البيانات المطلوبة للاستكمال:*`);
        checklist.forEach((item, i) => lines.push(`${i + 1}. ${item}`));
      }

      if (window._dResolutionImageUrl && /^https?:\/\//i.test(window._dResolutionImageUrl)) {
        lines.push(``, `🖼️ *صورة توضيحية مرفقة:*`, window._dResolutionImageUrl);
      }

      lines.push(
        ``,
        `🔗 *للمتابعة أو استكمال البيانات عبر البوابة:*`,
        portalUrl,
        ``,
        `مع خالص التمنيات بالتوفيق 🌿`
      );

      const fullMsg = lines.join('\n');
      navigator.clipboard?.writeText(fullMsg).then(() => {
        showToast('✓ تم نسخ رسالة الرد كاملة — جاهزة للصق في الواتساب');
      }).catch(() => {
        showToast('تعذر النسخ التلقائي للحافظة');
      });
    }

    function openEndOfSeasonOfficialReportA4() {
      const list = Array.isArray(allComplaints) ? allComplaints : [];
      const schoolName = (currentSettings.school_name || 'بوابة الدعم الفني المدرسي').trim();
      const schoolSub = (currentSettings.school_subtitle || 'وحدة التحول الرقمي وشئون الطلاب').trim();
      const logoUrl = (currentSettings.school_logo_url || '').trim();
      const todayStr = new Date().toLocaleDateString('ar-EG', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
      const yearNum = new Date().getFullYear();

      const total = list.length;
      const resolved = list.filter(c => c.status === 'تم الحل').length;
      const followUp = list.filter(c => c.status === 'قيد المتابعة').length;
      const openCnt = list.filter(c => c.status === 'مفتوحة').length;
      const rate = total ? Math.round((resolved / total) * 100) : 0;

      // Average resolution time
      const durationsHrs = list
        .filter(c => c.status === 'تم الحل' && c.created_at && (c.resolved_at || c.updated_at))
        .map(c => (new Date(c.resolved_at || c.updated_at) - new Date(c.created_at)) / 3600000)
        .filter(h => Number.isFinite(h) && h >= 0 && h < 24 * 60);
      const avgHrs = durationsHrs.length ? (durationsHrs.reduce((a, b) => a + b, 0) / durationsHrs.length) : null;
      const avgText = avgHrs === null ? '—' : (avgHrs < 1 ? `${Math.max(1, Math.round(avgHrs * 60))} دقيقة` : `${avgHrs.toFixed(1)} ساعة`);

      // Grade & Section breakdown
      const gradeMap = {};
      list.forEach(c => {
        const g = c.grade || 'غير محدد';
        if (!gradeMap[g]) gradeMap[g] = { total: 0, ar: 0, lang: 0, resolved: 0, pending: 0 };
        gradeMap[g].total++;
        if (c.section === 'لغات') gradeMap[g].lang++; else gradeMap[g].ar++;
        if (c.status === 'تم الحل') gradeMap[g].resolved++; else gradeMap[g].pending++;
      });
      const gradeRows = Object.entries(gradeMap).sort((a, b) => b[1].total - a[1].total);

      // Service & Top Issues breakdown
      const serviceMap = {};
      const issueMap = {};
      list.forEach(c => {
        const sv = c.service_type || 'أخرى';
        serviceMap[sv] = (serviceMap[sv] || 0) + 1;
        const iss = c.issue_type || 'أخرى';
        issueMap[iss] = (issueMap[iss] || 0) + 1;
      });
      const topIssues = Object.entries(issueMap).sort((a, b) => b[1] - a[1]).slice(0, 8);

      // Per-staff performance
      const staffMap = {};
      list.forEach(c => {
        const st = (c.assigned_to || 'غير مسند').trim();
        if (!staffMap[st]) staffMap[st] = { total: 0, resolved: 0, pending: 0, hrs: [] };
        staffMap[st].total++;
        if (c.status === 'تم الحل') {
          staffMap[st].resolved++;
          if (c.created_at && (c.resolved_at || c.updated_at)) {
            const h = (new Date(c.resolved_at || c.updated_at) - new Date(c.created_at)) / 3600000;
            if (Number.isFinite(h) && h >= 0 && h < 24 * 60) staffMap[st].hrs.push(h);
          }
        } else {
          staffMap[st].pending++;
        }
      });
      const staffRows = Object.entries(staffMap).sort((a, b) => b[1].resolved - a[1].resolved);

      const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

      const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>التقرير الختامي الرسمي — ${esc(schoolName)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800;900&display=swap" rel="stylesheet" />
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; font-family: 'Cairo', Tahoma, sans-serif; }
    body { margin: 0; padding: 16px; background: #f1f5f9; color: #0f172a; }
    .sheet { max-width: 210mm; margin: 0 auto; background: #fff; padding: 18px 22px; border-radius: 12px; box-shadow: 0 8px 30px rgba(15,23,42,.08); }
    .toolbar { max-width: 210mm; margin: 0 auto 12px; display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .btn { border: 0; border-radius: 10px; padding: 9px 18px; font-weight: 800; font-size: 13px; cursor: pointer; }
    .btn-primary { background: #0f766e; color: #fff; }
    .btn-ghost { background: #e2e8f0; color: #1e293b; }
    .header { display: flex; align-items: center; justify-content: space-between; gap: 14px; border-bottom: 3px solid #0f766e; padding-bottom: 12px; margin-bottom: 14px; }
    .header img { width: 64px; height: 64px; object-fit: contain; border-radius: 10px; border: 1px solid #e2e8f0; padding: 3px; }
    .header-title { flex: 1; text-align: center; }
    .header-title h1 { margin: 0; font-size: 19px; font-weight: 900; color: #0f172a; }
    .header-title h2 { margin: 3px 0 0; font-size: 14px; font-weight: 800; color: #0f766e; }
    .header-title p { margin: 3px 0 0; font-size: 11px; color: #475569; }
    .kpis { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-bottom: 14px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 10px; padding: 9px 8px; text-align: center; background: #f8fafc; }
    .kpi .v { font-size: 19px; font-weight: 900; color: #0f766e; line-height: 1.2; }
    .kpi .l { font-size: 10.5px; font-weight: 700; color: #475569; margin-top: 2px; }
    h3.sec { margin: 14px 0 7px; font-size: 13.5px; font-weight: 900; color: #0f172a; border-right: 4px solid #0f766e; padding-right: 8px; }
    table { width: 100%; border-collapse: collapse; font-size: 11.5px; margin-bottom: 10px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: center; }
    th { background: #0f766e; color: #fff; font-weight: 800; }
    td.r { text-align: right; font-weight: 700; }
    tr:nth-child(even) td { background: #f8fafc; }
    .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .sigs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; margin-top: 24px; padding-top: 14px; border-top: 1.5px dashed #94a3b8; text-align: center; font-size: 12px; }
    .sig-box { min-height: 70px; display: flex; flex-direction: column; justify-content: space-between; }
    .sig-role { font-weight: 800; color: #0f172a; }
    .sig-line { color: #64748b; font-size: 11px; margin-top: 28px; }
    .foot { margin-top: 10px; text-align: center; font-size: 10px; color: #64748b; }
    @media print {
      body { background: #fff; padding: 0; }
      .toolbar { display: none !important; }
      .sheet { box-shadow: none; padding: 0; border-radius: 0; max-width: 100%; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <button class="btn btn-primary" onclick="window.print()">🖨️ طباعة / حفظ كـ PDF (A4)</button>
    <button class="btn btn-ghost" onclick="window.close()">✕ إغلاق النافذة</button>
  </div>
  <div class="sheet">
    <div class="header">
      ${logoUrl ? `<img src="${esc(logoUrl)}" alt="شعار المدرسة" />` : '<div style="width:64px"></div>'}
      <div class="header-title">
        <h1>${esc(schoolName)}</h1>
        <h2>التقرير الختامي الرسمي لموسم الاستمارة الإلكترونية والبريد المدرسي الموحد (${yearNum})</h2>
        <p>${esc(schoolSub)} • تاريخ الإصدار: ${esc(todayStr)}</p>
      </div>
      <div style="width:64px; text-align:left; font-size:10px; color:#475569; font-weight:700;">نسخة رسمية<br/>معتمدة</div>
    </div>

    <div class="kpis">
      <div class="kpi"><div class="v">${total}</div><div class="l">إجمالي الشكاوى</div></div>
      <div class="kpi"><div class="v" style="color:#059669">${resolved}</div><div class="l">تم حلها بنجاح</div></div>
      <div class="kpi"><div class="v" style="color:#0284c7">${rate}%</div><div class="l">نسبة الإنجاز الكلية</div></div>
      <div class="kpi"><div class="v" style="color:#d97706">${followUp + openCnt}</div><div class="l">متبقية (مفتوحة/متابعة)</div></div>
      <div class="kpi"><div class="v" style="color:#4f46e5; font-size:16px">${esc(avgText)}</div><div class="l">متوسط زمن الحل</div></div>
    </div>

    <h3 class="sec">أولاً: التوزيع الإحصائي حسب الصف الدراسي والقسم</h3>
    <table>
      <thead><tr><th>الصف الدراسي</th><th>الإجمالي</th><th>قسم عربي</th><th>قسم لغات</th><th>تم الحل</th><th>متبقي</th><th>نسبة الإنجاز</th></tr></thead>
      <tbody>
        ${gradeRows.length ? gradeRows.map(([g, d]) => `
          <tr>
            <td class="r">${esc(g)}</td>
            <td><strong>${d.total}</strong></td>
            <td>${d.ar}</td>
            <td>${d.lang}</td>
            <td style="color:#059669;font-weight:800">${d.resolved}</td>
            <td>${d.pending}</td>
            <td><strong>${d.total ? Math.round((d.resolved / d.total) * 100) : 0}%</strong></td>
          </tr>
        `).join('') : '<tr><td colspan="7">لا توجد بيانات مسجلة حتى الآن.</td></tr>'}
      </tbody>
    </table>

    <div class="two-col">
      <div>
        <h3 class="sec">ثانياً: توزيع الخدمات</h3>
        <table>
          <thead><tr><th>نوع الخدمة</th><th>العدد</th><th>النسبة</th></tr></thead>
          <tbody>
            ${Object.entries(serviceMap).sort((a,b)=>b[1]-a[1]).map(([sv, cnt]) => `
              <tr><td class="r">${esc(sv)}</td><td><strong>${cnt}</strong></td><td>${total ? Math.round((cnt/total)*100) : 0}%</td></tr>
            `).join('') || '<tr><td colspan="3">—</td></tr>'}
          </tbody>
        </table>
      </div>
      <div>
        <h3 class="sec">ثالثاً: أكثر المشكلات تكراراً</h3>
        <table>
          <thead><tr><th>نوع المشكلة</th><th>العدد</th><th>النسبة</th></tr></thead>
          <tbody>
            ${topIssues.map(([iss, cnt]) => `
              <tr><td class="r">${esc(iss)}</td><td><strong>${cnt}</strong></td><td>${total ? Math.round((cnt/total)*100) : 0}%</td></tr>
            `).join('') || '<tr><td colspan="3">—</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>

    <h3 class="sec">رابعاً: مؤشرات أداء فريق الدعم الفني</h3>
    <table>
      <thead><tr><th>اسم المسؤول / الموظف</th><th>المُسند إليه</th><th>تم الحل</th><th>متبقي</th><th>نسبة الإنجاز</th><th>متوسط زمن الحل</th></tr></thead>
      <tbody>
        ${staffRows.length ? staffRows.map(([st, d]) => {
          const avg = d.hrs.length ? (d.hrs.reduce((a,b)=>a+b,0)/d.hrs.length) : null;
          const avgS = avg === null ? '—' : (avg < 1 ? `${Math.max(1, Math.round(avg*60))} د` : `${avg.toFixed(1)} س`);
          return `<tr>
            <td class="r">${esc(st)}</td>
            <td><strong>${d.total}</strong></td>
            <td style="color:#059669;font-weight:800">${d.resolved}</td>
            <td>${d.pending}</td>
            <td><strong>${d.total ? Math.round((d.resolved/d.total)*100) : 0}%</strong></td>
            <td>${avgS}</td>
          </tr>`;
        }).join('') : '<tr><td colspan="6">—</td></tr>'}
      </tbody>
    </table>

    <div class="sigs">
      <div class="sig-box"><div class="sig-role">مسؤول التحول الرقمي والدعم الفني</div><div class="sig-line">التوقيع: ..........................</div></div>
      <div class="sig-box"><div class="sig-role">رئيس قسم شئون الطلاب</div><div class="sig-line">التوقيع: ..........................</div></div>
      <div class="sig-box"><div class="sig-role">يُعتمد، مدير المدرسة</div><div class="sig-line">التوقيع والختم: ..........................</div></div>
    </div>
    <div class="foot">تم إنشاء هذا التقرير آلياً من منظومة الدعم الفني (${esc(schoolName)}) — الإصدار v30</div>
  </div>
</body>
</html>`;

      const win = window.open('', '_blank', 'width=960,height=850');
      if (!win) {
        showToast('يرجى السماح بفتح النوافذ المنبثقة لعرض التقرير الختامي');
        return;
      }
      win.document.open();
      win.document.write(html);
      win.document.close();
    }

  
    // =========================================================================
    // v31 HYBRID EGYPTIAN NATIONAL ID OCR ENGINE (Local Tesseract.js + Optional Gemini Vision)
    // =========================================================================
    function loadTesseractLib() {
      if (window.Tesseract) return Promise.resolve(window.Tesseract);
      if (window._tesseractLoadPromise) return window._tesseractLoadPromise;
      window._tesseractLoadPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
        s.async = true;
        s.onload = () => window.Tesseract ? resolve(window.Tesseract) : reject(new Error('تعذر تحميل محرك القراءة المحلي'));
        s.onerror = () => { window._tesseractLoadPromise = null; reject(new Error('تعذر الاتصال بتحميل محرك القراءة المحلي')); };
        document.head.appendChild(s);
      });
      return window._tesseractLoadPromise;
    }

    function normalizeArabicDigitsOcr(str) {
      return String(str || '')
        .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
    }

    function isValidEgyptianNidOcr(nid) {
      if (!/^[23]\d{13}$/.test(nid)) return false;
      const yy = parseInt(nid.slice(1, 3), 10);
      const mm = parseInt(nid.slice(3, 5), 10);
      const dd = parseInt(nid.slice(5, 7), 10);
      const gov = parseInt(nid.slice(7, 9), 10);
      if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return false;
      const validGovs = [1,2,3,4,11,12,13,14,15,16,17,18,19,21,22,23,24,25,26,27,28,29,31,32,33,34,35,88];
      return validGovs.includes(gov) && yy >= 0 && yy <= 99;
    }

    function decodeEgyptianNidSummary(nid) {
      if (!isValidEgyptianNidOcr(nid)) return null;
      const century = nid[0] === '2' ? 1900 : 2000;
      const year = century + parseInt(nid.slice(1, 3), 10);
      const month = nid.slice(3, 5);
      const day = nid.slice(5, 7);
      const gender = (parseInt(nid[12], 10) % 2 === 1) ? 'ذكر' : 'أنثى';
      const govMap = {
        '01':'القاهرة','02':'الإسكندرية','03':'بورسعيد','04':'السويس','11':'دمياط','12':'الدقهلية',
        '13':'الشرقية','14':'القليوبية','15':'كفر الشيخ','16':'الغربية','17':'المنوفية','18':'البحيرة',
        '19':'الإسماعيلية','21':'الجيزة','22':'بني سويف','23':'الفيوم','24':'المنيا','25':'أسيوط',
        '26':'سوهاج','27':'قنا','28':'أسوان','29':'الأقصر','31':'البحر الأحمر','32':'الوادي الجديد',
        '33':'مطروح','34':'شمال سيناء','35':'جنوب سيناء','88':'خارج الجمهورية'
      };
      return { birthDate: `${year}-${month}-${day}`, gender, gov: govMap[nid.slice(7, 9)] || 'مصر' };
    }

    async function preprocessIdImageForOcr(file) {
      const dataUrl = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = () => reject(new Error('تعذر قراءة الصورة'));
        r.readAsDataURL(file);
      });
      const im = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error('ملف صورة غير صالح'));
        i.src = dataUrl;
      });

      // 1) Compressed color JPEG for Gemini Vision (max 1100px)
      const aiMax = 1100;
      let aw = im.width, ah = im.height;
      if (aw > aiMax || ah > aiMax) {
        const ratio = Math.min(aiMax / aw, aiMax / ah);
        aw = Math.round(aw * ratio); ah = Math.round(ah * ratio);
      }
      const aiCnv = document.createElement('canvas');
      aiCnv.width = aw; aiCnv.height = ah;
      const aiCtx = aiCnv.getContext('2d');
      aiCtx.fillStyle = '#ffffff';
      aiCtx.fillRect(0, 0, aw, ah);
      aiCtx.drawImage(im, 0, 0, aw, ah);
      const aiBase64 = aiCnv.toDataURL('image/jpeg', 0.85);

      // 2) High-contrast grayscale canvas for local Tesseract OCR (optimal width ~1400px)
      const ocrW = Math.min(1500, Math.max(900, im.width));
      const ocrH = Math.round(im.height * (ocrW / im.width));
      const ocrCnv = document.createElement('canvas');
      ocrCnv.width = ocrW; ocrCnv.height = ocrH;
      const ctx = ocrCnv.getContext('2d');
      ctx.drawImage(im, 0, 0, ocrW, ocrH);
      const imgData = ctx.getImageData(0, 0, ocrW, ocrH);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        // Contrast stretch for Egyptian ID patterned background
        const contrasted = Math.max(0, Math.min(255, (gray - 128) * 1.65 + 135));
        const val = contrasted < 132 ? Math.max(0, contrasted - 25) : Math.min(255, contrasted + 25);
        d[i] = d[i + 1] = d[i + 2] = val;
      }
      ctx.putImageData(imgData, 0, 0);

      // 3) Dedicated bottom-right strip crop where the 14-digit NID sits on Egyptian ID front
      const stripCnv = document.createElement('canvas');
      const sx = Math.round(ocrW * 0.30);
      const sy = Math.round(ocrH * 0.68);
      const sw = Math.round(ocrW * 0.68);
      const sh = Math.round(ocrH * 0.26);
      stripCnv.width = sw; stripCnv.height = sh;
      const sctx = stripCnv.getContext('2d');
      sctx.drawImage(ocrCnv, sx, sy, sw, sh, 0, 0, sw, sh);

      return { aiBase64, fullCanvas: ocrCnv, nidStripCanvas: stripCnv };
    }

    function parseEgyptianIdFromLocalText(fullText, stripText) {
      const combined = `${stripText || ''}\n${fullText || ''}`;
      const normCombined = normalizeArabicDigitsOcr(combined);

      // 1) Extract 14-digit NID (allowing spaces/dashes between digit groups)
      let national_id = '';
      const rawMatches = normCombined.match(/[23][\d\s\-]{13,22}/g) || [];
      for (const m of rawMatches) {
        const digits = m.replace(/\D/g, '');
        if (digits.length >= 14) {
          for (let start = 0; start <= digits.length - 14; start++) {
            const cand = digits.slice(start, start + 14);
            if (isValidEgyptianNidOcr(cand)) { national_id = cand; break; }
          }
          if (national_id) break;
        }
      }
      if (!national_id) {
        const allDigits = normCombined.replace(/\D/g, '');
        for (let start = 0; start <= allDigits.length - 14; start++) {
          const cand = allDigits.slice(start, start + 14);
          if (isValidEgyptianNidOcr(cand)) { national_id = cand; break; }
        }
      }

      // 2) Clean Arabic lines to separate Name, Address, Police Station
      const boilerplateRe = /(جمهورية|مصر|العربية|بطاقة|تحقيق|الشخصية|وزارة|الداخلية|الرقم|القومي|تاريخ|الانتهاء|سارية)/;
      const rawLines = String(fullText || '')
        .split(/\r?\n/)
        .map(l => l.replace(/[^\u0600-\u06FF0-9٠-٩\s\-\/]/g, ' ').replace(/\s+/g, ' ').trim())
        .filter(l => l.length >= 3 && /[\u0600-\u06FF]{2,}/.test(l) && !boilerplateRe.test(l));

      const pureArabicLines = [];
      const addressLines = [];
      const policeKeywords = /(قسم|مركز|أول|اول|ثان|ثاني|الهرم|فيصل|العمرانية|الطالبية|أكتوبر|اكتوبر|الشيخ زايد|بولاق|الدقي|العجوزة|إمبابة|امبابة|الوراق|المعادي|مدينة نصر|مصر الجديدة|شبرا|حلوان|التجمع|العبور|الشروق|الجيزة|القاهرة|الإسكندرية|الاسكندرية)/;
      const addressHints = /(شارع|ش\s|حارة|عمارة|برج|مساكن|حي|منطقة|قرية|كفر|عزبة|المجاورة|الحي|قطعة|دور|شقة|\d|[٠-٩])/;

      for (const line of rawLines) {
        const digitsOnly = normalizeArabicDigitsOcr(line).replace(/\D/g, '');
        if (digitsOnly.length >= 10) continue; // skip NID line
        if (addressHints.test(line) || policeKeywords.test(line) || addressLines.length > 0) {
          addressLines.push(line);
        } else if (pureArabicLines.length < 2 && !/\d/.test(normalizeArabicDigitsOcr(line))) {
          pureArabicLines.push(line);
        } else {
          addressLines.push(line);
        }
      }

      const student_name = pureArabicLines.join(' ').replace(/\s+/g, ' ').trim();
      const current_address = addressLines.join(' - ').replace(/\s+/g, ' ').trim();

      let police_station = '';
      for (let i = addressLines.length - 1; i >= 0; i--) {
        const ln = addressLines[i];
        const m = ln.match(/(?:قسم|مركز)\s+[\u0600-\u06FF]+(?:\s+[\u0600-\u06FF]+)?/);
        if (m) { police_station = m[0].trim(); break; }
        if (policeKeywords.test(ln)) {
          const parts = ln.split(/[\-،]/).map(s => s.trim()).filter(Boolean);
          police_station = parts[0] || ln;
          break;
        }
      }

      return {
        engine: 'local_tesseract',
        student_name,
        national_id,
        current_address,
        police_station,
        guardian_job: ''
      };
    }

    async function runHybridEgyptianIdOcr(file, options = {}) {
      const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
      const mode = options.mode || 'local';
      const fnName = options.edgeFunctionName || 'ocr-national-id';
      const sbClient = options.sbClient || null;

      onProgress('🖼️ جارٍ تجهيز صورة البطاقة وتحسين التباين...');
      const { aiBase64, fullCanvas, nidStripCanvas } = await preprocessIdImageForOcr(file);

      // Try High-Accuracy Gemini Vision Edge Function first if Hybrid AI mode is enabled
      if (mode === 'hybrid_ai' && sbClient && sbClient.functions) {
        try {
          onProgress('🤖 جارٍ القراءة فائقة الدقة عبر الذكاء الاصطناعي...');
          const { data, error } = await sbClient.functions.invoke(fnName, {
            body: { image_base64: aiBase64, mime_type: 'image/jpeg' }
          });
          if (!error && data && (data.student_name || data.national_id || data.current_address)) {
            return {
              engine: 'gemini_vision',
              student_name: String(data.student_name || '').trim(),
              national_id: normalizeArabicDigitsOcr(data.national_id || '').replace(/\D/g, '').slice(0, 14),
              current_address: String(data.current_address || '').trim(),
              police_station: String(data.police_station || '').trim(),
              guardian_job: String(data.guardian_job || '').trim()
            };
          }
        } catch (_) {
          // Seamless fallback to local Tesseract.js
        }
        onProgress('💻 جارٍ التحويل التلقائي للقراءة المحلية المجانية...');
      }

      // Local In-Browser Tesseract.js (100% Free, Zero API Key)
      onProgress('📥 جارٍ تحميل محرك القراءة العربي (مرة واحدة فقط)...');
      const Tesseract = await loadTesseractLib();
      onProgress('🔍 جارٍ قراءة الرقم القومي والبيانات من البطاقة...');
      const worker = await Tesseract.createWorker('ara', 1, {
        logger: m => {
          if (m.status === 'recognizing text' && typeof m.progress === 'number') {
            onProgress(`🔍 جارٍ استخراج البيانات... (${Math.round(m.progress * 100)}%)`);
          }
        }
      });
      try {
        const [fullRes, stripRes] = await Promise.all([
          worker.recognize(fullCanvas),
          worker.recognize(nidStripCanvas)
        ]);
        return parseEgyptianIdFromLocalText(fullRes?.data?.text || '', stripRes?.data?.text || '');
      } finally {
        await worker.terminate();
      }
    }

    function closeAdminIdOcrModal() {
      document.getElementById('adminIdOcrReviewModal')?.classList.add('hidden');
      const inp = document.getElementById('admin_id_ocr_file');
      if (inp) inp.value = '';
    }

    function updateAdminOcrNidStatus() {
      const el = document.getElementById('a_ocr_nid');
      const st = document.getElementById('a_ocr_nid_status');
      if (!el || !st) return;
      const clean = normalizeArabicDigitsOcr(el.value).replace(/\D/g, '').slice(0, 14);
      el.value = clean;
      if (!clean) { st.textContent = ''; return; }
      const info = decodeEgyptianNidSummary(clean);
      if (info) {
        st.className = 'mt-1 text-[11px] font-extrabold text-emerald-700';
        st.textContent = `✓ رقم قومي صحيح — ميلاد: ${info.birthDate} | ${info.gender} | ${info.gov}`;
      } else {
        st.className = 'mt-1 text-[11px] font-bold text-amber-700';
        st.textContent = '⚠️ تأكد من صحة الـ 14 رقماً.';
      }
    }

    async function startAdminManualIdOcr(file) {
      if (!file) return;
      const modal = document.getElementById('adminIdOcrReviewModal');
      const progBox = document.getElementById('adminOcrProgressBox');
      const progTxt = document.getElementById('adminOcrProgressText');
      const resBox = document.getElementById('adminOcrResultBox');
      const errBox = document.getElementById('adminOcrErrorBox');
      const badge = document.getElementById('adminOcrEngineBadge');

      modal?.classList.remove('hidden');
      progBox?.classList.remove('hidden');
      resBox?.classList.add('hidden');
      errBox?.classList.add('hidden');
      if (badge) badge.textContent = 'جارٍ التحليل...';

      const cfg = currentSettings?.portal_config || {};
      const mode = cfg.id_ocr_mode === 'hybrid_ai' ? 'hybrid_ai' : 'local';
      const fnName = cfg.id_ocr_fn_name || 'ocr-national-id';

      try {
        const res = await runHybridEgyptianIdOcr(file, {
          mode,
          edgeFunctionName: fnName,
          sbClient: typeof sb !== 'undefined' ? sb : null,
          onProgress: (txt) => { if (progTxt) progTxt.textContent = txt; }
        });

        progBox?.classList.add('hidden');
        resBox?.classList.remove('hidden');
        if (badge) {
          badge.textContent = res.engine === 'gemini_vision'
            ? '🤖 تم الاستخراج بمحرك AI Vision فائق الدقة'
            : '💻 تم الاستخراج بالقراءة المحلية المجانية (داخل المتصفح)';
        }
        document.getElementById('a_ocr_name').value = res.student_name || '';
        document.getElementById('a_ocr_nid').value = res.national_id || '';
        document.getElementById('a_ocr_address').value = res.current_address || '';
        document.getElementById('a_ocr_police').value = res.police_station || '';
        updateAdminOcrNidStatus();
      } catch (err) {
        progBox?.classList.add('hidden');
        if (errBox) {
          errBox.textContent = 'تعذر قراءة البطاقة تلقائياً: ' + (err.message || err);
          errBox.classList.remove('hidden');
        }
      }
    }

    function applyAdminOcrFields() {
      const name = (document.getElementById('a_ocr_name')?.value || '').trim();
      const nid = normalizeArabicDigitsOcr(document.getElementById('a_ocr_nid')?.value || '').replace(/\D/g, '').slice(0, 14);
      const addr = (document.getElementById('a_ocr_address')?.value || '').trim();
      const police = (document.getElementById('a_ocr_police')?.value || '').trim();

      if (name) { const el = document.getElementById('m_name'); if (el) el.value = name; }
      if (nid) { const el = document.getElementById('m_nid'); if (el) el.value = nid; }
      if (addr) { const el = document.getElementById('m_address'); if (el) el.value = addr; }
      if (police) { const el = document.getElementById('m_police'); if (el) el.value = police; }

      if (typeof updateManualExpectedCreds === 'function') updateManualExpectedCreds();
      closeAdminIdOcrModal();
      showToast('✓ تم توزيع بيانات البطاقة على حقول النموذج بنجاح');
    }

  
    // =========================================================================
    // v32: EXPECTED UNIFIED EMAIL & DEFAULT PASSWORD (Std# + digits 2..7 of NID)
    // =========================================================================
    function computeExpectedPassword(rawNid) {
      const clean = normalizeArabicDigitsOcr(rawNid || '').replace(/\D/g, '');
      if (clean.length < 7) return '';
      return `Std#${clean.slice(1, 7)}`;
    }

    function updateManualExpectedCreds() {
      const code = normalizeArabicDigitsOcr(document.getElementById('m_code')?.value || '').replace(/\D/g, '');
      const nid = normalizeArabicDigitsOcr(document.getElementById('m_nid')?.value || '').replace(/\D/g, '');
      const domain = (currentSettings?.email_domain || 'giza1.moe.edu.eg').trim().replace(/^@/, '');
      const email = code.length >= 4 ? `${code}@${domain}` : '';
      const pass = computeExpectedPassword(nid);

      const emailEl = document.getElementById('m_expectedEmailText');
      const passEl = document.getElementById('m_expectedPassText');
      const btnE = document.getElementById('m_copyEmailBtn');
      const btnP = document.getElementById('m_copyPassBtn');
      const btnB = document.getElementById('m_copyBothCredsBtn');

      if (emailEl) emailEl.textContent = email || '— (أدخل كود الطالب)';
      if (passEl) passEl.textContent = pass || 'Std#000000';
      btnE?.classList.toggle('hidden', !email);
      btnP?.classList.toggle('hidden', !pass);
      btnB?.classList.toggle('hidden', !(email && pass));
    }

    function copyManualExpectedEmail() {
      const txt = (document.getElementById('m_expectedEmailText')?.textContent || '').trim();
      if (txt && txt.includes('@')) copyFieldText(txt, 'البريد الموحد المتوقع');
    }

    function copyManualExpectedPass() {
      const txt = (document.getElementById('m_expectedPassText')?.textContent || '').trim();
      if (txt && txt !== 'Std#000000') copyFieldText(txt, 'كلمة المرور المتوقعة');
    }

    function copyManualBothCreds() {
      const e = (document.getElementById('m_expectedEmailText')?.textContent || '').trim();
      const p = (document.getElementById('m_expectedPassText')?.textContent || '').trim();
      if (e.includes('@') && p && p !== 'Std#000000') {
        copyFieldText(`البريد المدرسي الموحد:\n${e}\nكلمة المرور الافتراضية:\n${p}`, 'البريد وكلمة المرور');
      }
    }

    function insertExpectedCredsToResolution(email, pass) {
      const area = document.getElementById('d_resolution');
      if (!area) return;
      const lines = [];
      if (email) lines.push(email);
      if (pass) lines.push(pass);
      if (!lines.length) return;
      const block = lines.join('\n');
      const cur = area.value.trim();
      if (cur && cur.includes(block)) {
        showToast('البريد وكلمة المرور موجودان بالفعل في خانة الرد');
        return;
      }
      area.value = cur ? `${cur}\n${block}` : block;
      if (typeof syncQuickChipStates === 'function') syncQuickChipStates();
      showToast('✓ تم إدراج البريد وكلمة المرور في خانة الرد');
    }

  
    // =========================================================================
    // v33: CHART DARK/LIGHT THEME SYNC + COLLAPSIBLE DAILY TREND CARD
    // =========================================================================
    function getChartThemeOptions(kind) {
      const isDark = document.documentElement.classList.contains('dark-mode');
      const txtColor = isDark ? '#e2e8f0' : '#334155';
      const gridColor = isDark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(148, 163, 184, 0.22)';
      const base = {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            display: kind !== 'bar',
            position: kind === 'doughnut' ? 'right' : 'top',
            labels: {
              color: txtColor,
              boxWidth: 10,
              padding: 6,
              font: { family: 'Cairo', weight: 'bold', size: kind === 'doughnut' ? 10 : 11 }
            }
          }
        }
      };
      if (kind === 'bar') {
        base.scales = {
          x: {
            ticks: { color: txtColor, font: { family: 'Cairo', weight: 'bold', size: 10 } },
            grid: { display: false }
          },
          y: {
            beginAtZero: true,
            ticks: { color: txtColor, precision: 0, maxTicksLimit: 3, font: { family: 'Cairo', size: 9 } },
            grid: { color: gridColor }
          }
        };
      } else if (kind === 'line') {
        base.scales = {
          x: {
            ticks: { color: txtColor, font: { family: 'Cairo', weight: 'bold', size: 11 } },
            grid: { color: gridColor }
          },
          y: {
            beginAtZero: true,
            ticks: { color: txtColor, precision: 0, font: { family: 'Cairo', size: 11 } },
            grid: { color: gridColor }
          }
        };
      }
      return base;
    }

    function applyDashboardTopStripVisibility(isOpen) {
      const body = document.getElementById('dashboardTopStrip');
      const btn = document.getElementById('toggleTopStripBtn');
      if (!body || !btn) return;
      body.classList.toggle('hidden', !isOpen);
      btn.textContent = isOpen ? '▴ إخفاء' : '▾ إظهار';
      if (isOpen) {
        setTimeout(() => {
          try { if (typeof gradeChartInstance !== 'undefined' && gradeChartInstance) gradeChartInstance.resize(); } catch (_) {}
          try { if (typeof serviceChartInstance !== 'undefined' && serviceChartInstance) serviceChartInstance.resize(); } catch (_) {}
        }, 60);
      }
    }

    function toggleDashboardTopStrip() {
      const body = document.getElementById('dashboardTopStrip');
      if (!body) return;
      const nextOpen = body.classList.contains('hidden');
      try { localStorage.setItem('admin_top_strip_open_v34', nextOpen ? '1' : '0'); } catch (_) {}
      applyDashboardTopStripVisibility(nextOpen);
    }

    function syncChartsDarkTheme(isDark) {
      const txtColor = isDark ? '#e2e8f0' : '#334155';
      const gridColor = isDark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(148, 163, 184, 0.22)';
      if (typeof Chart !== 'undefined' && Chart.defaults) {
        Chart.defaults.color = txtColor;
        Chart.defaults.borderColor = gridColor;
      }
      const charts = [
        typeof gradeChartInstance !== 'undefined' ? gradeChartInstance : null,
        typeof serviceChartInstance !== 'undefined' ? serviceChartInstance : null,
        typeof dailyTrendChartInstance !== 'undefined' ? dailyTrendChartInstance : null
      ].filter(Boolean);
      charts.forEach(ch => {
        if (ch.options?.plugins?.legend?.labels) ch.options.plugins.legend.labels.color = txtColor;
        if (ch.options?.scales?.x) {
          if (ch.options.scales.x.ticks) ch.options.scales.x.ticks.color = txtColor;
          if (ch.options.scales.x.grid) ch.options.scales.x.grid.color = gridColor;
        }
        if (ch.options?.scales?.y) {
          if (ch.options.scales.y.ticks) ch.options.scales.y.ticks.color = txtColor;
          if (ch.options.scales.y.grid) ch.options.scales.y.grid.color = gridColor;
        }
        try { ch.update('none'); } catch (_) {}
      });
    }

    function applyDailyTrendVisibility(isOpen) {
      const body = document.getElementById('dailyTrendBody');
      const btn = document.getElementById('toggleDailyTrendBtn');
      if (!body || !btn) return;
      body.classList.toggle('hidden', !isOpen);
      btn.textContent = isOpen ? '▴ إخفاء' : '▾ إظهار';
      if (isOpen && typeof dailyTrendChartInstance !== 'undefined' && dailyTrendChartInstance) {
        setTimeout(() => { try { dailyTrendChartInstance.resize(); } catch (_) {} }, 60);
      }
    }

    function toggleDailyTrendCard() {
      const body = document.getElementById('dailyTrendBody');
      if (!body) return;
      const nextOpen = body.classList.contains('hidden');
      try { localStorage.setItem('admin_daily_trend_open_v33', nextOpen ? '1' : '0'); } catch (_) {}
      applyDailyTrendVisibility(nextOpen);
    }

    // Initialize daily trend state & chart theme on load
    (function initV33DashboardPrefs() {
      const saved = localStorage.getItem('admin_daily_trend_open_v33');
      applyDailyTrendVisibility(saved !== '0');
      const savedTop = localStorage.getItem('admin_top_strip_open_v34');
      applyDashboardTopStripVisibility(savedTop !== '0');
      syncChartsDarkTheme(document.documentElement.classList.contains('dark-mode'));
    })();


    // V.44.8: Quick Direct WhatsApp Chat launcher in Complaints Directory
    window.normalizePhoneForWhatsApp = function (raw) {
      let s = String(raw || '').trim();
      // Convert Arabic-Indic and Eastern Arabic-Indic digits to Western digits
      const arDigits = '٠١٢٣٤٥٦٧٨٩';
      const faDigits = '۰۱۲۳۴۵۶۷۸۹';
      s = s.replace(/[٠-٩]/g, d => String(arDigits.indexOf(d)));
      s = s.replace(/[۰-۹]/g, d => String(faDigits.indexOf(d)));
      s = s.replace(/[^\d+]/g, '');
      if (s.startsWith('+')) s = s.slice(1);
      if (s.startsWith('00')) s = s.slice(2);
      if (/^01[0125]\d{8}$/.test(s)) return '2' + s;
      if (/^1[0125]\d{8}$/.test(s)) return '20' + s;
      return s;
    };

    window.openQuickWhatsAppChat = function () {
      const inp = document.getElementById('quickWaPhone');
      const raw = inp ? inp.value : '';
      const digits = window.normalizePhoneForWhatsApp(raw);
      if (!digits || digits.length < 8) {
        if (typeof showToast === 'function') showToast('⚠️ يرجى إدخال رقم هاتف صحيح (مثال: 01012345678)');
        else alert('يرجى إدخال رقم هاتف صحيح (مثال: 01012345678)');
        if (inp) inp.focus();
        return;
      }
      window.open(`https://wa.me/${digits}`, '_blank', 'noopener');
    };
