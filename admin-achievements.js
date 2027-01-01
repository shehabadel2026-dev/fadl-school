// Extracted from admin.html (V.43.1-24122026) — Achievements, Storage, Poster Studio & Certificates
// =========================================================================
    // V.43.0-24122026: ACHIEVEMENTS PORTAL ADMIN + LIVE CLOUD STORAGE + SAFE PURGE
    // =========================================================================
    (function () {
      let allAchievements = [];
      let currentDetailAch = null;
      let lastCloudUsage = null;
      let preparedPurgeFiles = []; // { path, table, recordId }
      let backupCompletedForScope = false;

      function fmtMB(bytes) {
        return (Number(bytes || 0) / (1024 * 1024)).toFixed(1) + ' MB';
      }

      function sanitizeZipName(name) {
        return String(name || 'غير_مسمى').trim().replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').slice(0, 80) || 'item';
      }

      function normalizeArabicKey(raw) {
        let s = String(raw || '').trim().toLowerCase();
        s = s.replace(/[\u064B-\u065F\u0670\u0640]/g, '');
        s = s.replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
        s = s.replace(/[^\u0600-\u06FFa-z0-9\s]/g, ' ');
        const stopWords = new Set(['بطوله', 'مسابقه', 'دوره', 'في', 'ل', 'عن']);
        const tokens = s.split(/\s+/).filter(Boolean).map(w => {
          if (w.startsWith('ال') && w.length > 3) w = w.slice(2);
          else if (w.startsWith('لل') && w.length > 3) w = w.slice(2);
          return w;
        }).filter(w => !stopWords.has(w));
        return (tokens.length ? tokens.join('_') : s.replace(/\s+/g, '_')).slice(0, 80);
      }

      // ================= 1. LIVE CLOUD STORAGE MONITOR =================
      window.refreshLiveCloudStorage = async function (showFeedback = false) {
        if (typeof sb === 'undefined' || !sb) return;
        try {
          const { data, error } = await sb.rpc('get_cloud_storage_usage');
          if (error || !data) {
            const numEl = document.getElementById('cloudStorageNumbers');
            if (numEl) numEl.textContent = 'قم بتشغيل القسم 23 في SQL لتفعيل العداد الحي';
            return;
          }
          lastCloudUsage = data;
          const quota = Number(data.quota_bytes || 1073741824);
          const used = Number(data.used_bytes || 0);
          const free = Math.max(0, quota - used);
          const pct = Math.min(100, (used / quota) * 100);
          const pctStr = pct.toFixed(1) + '%';

          // Dynamic color shift based on fullness
          let barClass = 'bg-emerald-500';
          let badgeClass = 'bg-emerald-100 text-emerald-800';
          let dotClass = 'bg-emerald-50 border-emerald-200 text-emerald-700';
          let statusIcon = '☁️';
          if (pct >= 90) {
            barClass = 'bg-rose-600'; badgeClass = 'bg-rose-100 text-rose-800'; dotClass = 'bg-rose-50 border-rose-300 text-rose-700'; statusIcon = '🚨';
          } else if (pct >= 75) {
            barClass = 'bg-orange-500'; badgeClass = 'bg-orange-100 text-orange-800'; dotClass = 'bg-orange-50 border-orange-300 text-orange-700'; statusIcon = '⚠️';
          } else if (pct >= 50) {
            barClass = 'bg-amber-500'; badgeClass = 'bg-amber-100 text-amber-800'; dotClass = 'bg-amber-50 border-amber-300 text-amber-700'; statusIcon = '⛅';
          }

          const fill = document.getElementById('cloudStorageProgressFill');
          const badge = document.getElementById('cloudStoragePctBadge');
          const dot = document.getElementById('cloudStorageStatusDot');
          const nums = document.getElementById('cloudStorageNumbers');
          const brk = document.getElementById('cloudStorageBreakdown');

          if (fill) { fill.className = `h-full rounded-full transition-all duration-500 ${barClass}`; fill.style.width = Math.max(2, pct) + '%'; }
          if (badge) { badge.className = `px-2 py-0.5 rounded-full text-[10px] font-black ${badgeClass}`; badge.textContent = pctStr; }
          if (dot) { dot.className = `w-9 h-9 rounded-xl border flex items-center justify-center text-lg shrink-0 ${dotClass}`; dot.textContent = statusIcon; }
          if (nums) nums.textContent = `المستهلك: ${fmtMB(used)} | المتاح: ${fmtMB(free)} من 1024 MB`;
          if (brk) {
            brk.innerHTML = `
              <span>📄 الشكاوى: <b>${fmtMB(data.complaints_bytes)}</b> (${data.complaints_files || 0} ملف)</span>
              <span>🏆 البطولات: <b>${fmtMB(data.achievements_bytes)}</b> (${data.achievements_files || 0} ملف)</span>
              <span>🎨 الشعارات: <b>${fmtMB(data.branding_bytes)}</b> (${data.branding_files || 0} ملف)</span>`;
          }

          // Update modal bar too
          const mBar = document.getElementById('purgeModalProgressBar');
          const mTxt = document.getElementById('purgeModalStorageText');
          if (mBar) { mBar.className = `h-full rounded-full transition-all ${barClass}`; mBar.style.width = Math.max(2, pct) + '%'; }
          if (mTxt) mTxt.textContent = `${fmtMB(used)} / 1024 MB (${pctStr}) — المتاح ${fmtMB(free)}`;

          if (showFeedback && typeof showToast === 'function') showToast('تم تحديث المساحة السحابية الحية ✓');

          // Auto-trigger check: >= threshold (default 75%) OR last 3 days of month without backup
          const cfgThreshold = Number((typeof currentSettings !== 'undefined' ? currentSettings : {})?.portal_config?.storage_policy?.threshold_pct || 75);
          const monthlyEnabled = (typeof currentSettings !== 'undefined' ? currentSettings : {})?.portal_config?.storage_policy?.monthly_auto !== false;
          const now = new Date();
          const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
          const isEndOfMonth = (daysInMonth - now.getDate()) <= 2;
          const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
          const lastBackedMonth = localStorage.getItem('fadl_last_cloud_backup_month') || '';

          const snoozeUntil = Number(localStorage.getItem('fadl_cloud_backup_snooze_until') || 0);
          const isSnoozed = snoozeUntil > Date.now();
          if (!window._v38AutoPurgePrompted && used > 0) {
            if (pct >= cfgThreshold) {
              window._v38AutoPurgePrompted = true;
              openCloudSafePurgeModal(`⚠️ تنبيه تلقائي: وصلت المساحة السحابية إلى ${pctStr} (تجاوزت الحد الآمن ${cfgThreshold}%) — يُنصح بالنسخ الاحتياطي والتفريغ الآن.`);
            } else if (monthlyEnabled && isEndOfMonth && lastBackedMonth !== monthKey && !isSnoozed && (data.total_files || 0) > 0) {
              window._v38AutoPurgePrompted = true;
              openCloudSafePurgeModal(`📅 تذكير آخر الشهر (${monthKey}): حان موعد النسخة الاحتياطية الشهرية وتفريغ السحابة الآمن.`);
            }
          }

          // Keep snooze button state synced with current usage
          const snzBtn = document.getElementById('purgeSnoozeBtn');
          const snzInfo = document.getElementById('purgeSnoozeInfo');
          if (snzBtn) {
            if (pct >= cfgThreshold) {
              snzBtn.disabled = true;
              snzBtn.textContent = '⚠️ لا يمكن التأجيل الآن';
              if (snzInfo) snzInfo.textContent = `المساحة تجاوزت الحد الآمن (${cfgThreshold}%) — يرجى النسخ الاحتياطي والتفريغ.`;
            } else {
              snzBtn.disabled = false;
              snzBtn.textContent = '⏰ تأجيل لمدة شهر';
              if (snzInfo) {
                if (isSnoozed) {
                  const untilStr = new Date(snoozeUntil).toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' });
                  snzInfo.textContent = `✅ مؤجّل حالياً حتى ${untilStr} (أو عند وصول المساحة إلى ${cfgThreshold}%).`;
                } else {
                  snzInfo.textContent = `يمكن التأجيل لمدة 30 يوماً تلقائياً طالما المساحة أقل من ${cfgThreshold}%.`;
                }
              }
            }
          }
        } catch (err) {
          console.warn('Cloud storage check warning:', err);
        }
      };

      window.openCloudSafePurgeModal = function (reasonMsg) {
        if (reasonMsg) document.getElementById('purgeReasonSub').textContent = reasonMsg;
        resetPurgeDownloadLock();
        document.getElementById('cloudSafePurgeModal').classList.remove('hidden');
        refreshLiveCloudStorage(false);
      };
      window.closeCloudSafePurgeModal = function () {
        document.getElementById('cloudSafePurgeModal').classList.add('hidden');
      };

      // V.44.13: Snooze monthly backup & purge reminder for 30 days while storage permits
      window.snoozeCloudBackupForMonth = function () {
        const cfgThreshold = Number((typeof currentSettings !== 'undefined' ? currentSettings : {})?.portal_config?.storage_policy?.threshold_pct || 75);
        const curUsed = Number(lastCloudUsage?.total_bytes || 0);
        const curLimit = Number(lastCloudUsage?.limit_bytes || (1024 * 1024 * 1024));
        const curPct = curLimit > 0 ? (curUsed / curLimit) * 100 : 0;
        if (curPct >= cfgThreshold) {
          alert(`⚠️ لا يمكن تأجيل النسخ الاحتياطي لأن المساحة السحابية وصلت إلى ${curPct.toFixed(1)}% (تجاوزت الحد الآمن ${cfgThreshold}%).`);
          return;
        }
        const untilTs = Date.now() + 30 * 24 * 60 * 60 * 1000;
        try { localStorage.setItem('fadl_cloud_backup_snooze_until', String(untilTs)); } catch (_) {}
        const untilStr = new Date(untilTs).toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' });
        if (typeof showToast === 'function') {
          showToast(`⏰ تم تأجيل التذكير حتى ${untilStr} (سيعمل تلقائياً لو وصلت المساحة إلى ${cfgThreshold}%).`);
        }
        closeCloudSafePurgeModal();
      };

      window.resetPurgeDownloadLock = function () {
        backupCompletedForScope = false;
        preparedPurgeFiles = [];
        document.getElementById('purgeStep1Status').classList.add('hidden');
        const box2 = document.getElementById('purgeStep2Box');
        const chk = document.getElementById('purgeConfirmSavedChk');
        const btn = document.getElementById('purgeExecuteBtn');
        if (box2) box2.classList.add('opacity-60');
        if (chk) { chk.checked = false; chk.disabled = true; }
        if (btn) btn.disabled = true;
      };

      window.syncPurgeExecBtn = function () {
        const chk = document.getElementById('purgeConfirmSavedChk');
        const btn = document.getElementById('purgeExecuteBtn');
        if (btn) btn.disabled = !(backupCompletedForScope && chk && chk.checked);
      };

      async function fetchStorageBlob(bucket, path) {
        const { data, error } = await sb.storage.from(bucket).download(path);
        if (error || !data) return null;
        return data;
      }

      window.runSafeBackupZip = async function (useLocalFolderApi) {
        if (typeof JSZip === 'undefined') { alert('مكتبة الضغط JSZip لم تُحمّل بعد.'); return; }
        const scope = document.querySelector('input[name="purgeScope"]:checked')?.value || 'safe_completed';
        const btn = document.getElementById('purgeDownloadZipBtn');
        const statusEl = document.getElementById('purgeStep1Status');
        btn.disabled = true;
        btn.textContent = '⏳ جارٍ تجميع وضغط الصور والبيانات...';
        statusEl.classList.add('hidden');

        try {
          const zip = new JSZip();
          const filesToPurge = [];
          const touchedComplaints = new Set();
          const touchedAchievements = new Set();

          // 1. Fetch complaints
          let cQuery = sb.from('complaints').select('*');
          if (scope === 'safe_completed') cQuery = cQuery.eq('status', 'تم الحل');
          const { data: cRows } = await cQuery;
          const complaintsList = cRows || [];

          for (const c of complaintsList) {
            const paths = [
              ['01_البطاقة.jpg', c.id_card_url],
              ['02_صورة_4x6.jpg', c.photo_4x6_url],
              ['03_الخطأ.jpg', c.error_image_url]
            ].filter(p => p[1] && !String(p[1]).startsWith('http'));
            if (!paths.length) continue;
            const folder = zip.folder(`صور_الشكاوى/${sanitizeZipName(c.ticket_code + '_' + c.student_name)}`);
            for (const [fname, spath] of paths) {
              const blob = await fetchStorageBlob('student-documents', spath);
              if (blob) {
                folder.file(fname, blob);
                filesToPurge.push({ path: spath, table: 'complaints', recordId: c.id });
                touchedComplaints.add(c.id);
              }
            }
          }

          // 2. Fetch achievements
          let aQuery = sb.from('student_achievements').select('*');
          if (scope === 'safe_completed') aQuery = aQuery.in('status', ['معتمد', 'تم النشر']);
          const { data: aRows } = await aQuery;
          const achList = aRows || [];

          for (const a of achList) {
            const evs = Array.isArray(a.event_photos) ? a.event_photos : [];
            const paths = [
              ['01_الصورة_الشخصية_4x6.jpg', a.photo_4x6_url],
              ['02_شهادة_البطولة.jpg', a.certificate_url],
              ...evs.map((p, idx) => [`03_أثناء_البطولة_${idx + 1}.jpg`, p])
            ].filter(p => p[1] && !String(p[1]).startsWith('http'));
            if (!paths.length) continue;
            const champDir = sanitizeZipName(a.championship_name);
            const stuDir = sanitizeZipName(a.student_name + '_' + a.achievement_code);
            const folder = zip.folder(`صور_البطولات/${champDir}/${stuDir}`);
            for (const [fname, spath] of paths) {
              const blob = await fetchStorageBlob('student-documents', spath);
              if (blob) {
                folder.file(fname, blob);
                filesToPurge.push({ path: spath, table: 'student_achievements', recordId: a.id });
                touchedAchievements.add(a.id);
              }
            }
          }

          if (!filesToPurge.length) {
            statusEl.textContent = 'لا توجد صور مؤهلة للأرشفة ضمن هذا النطاق حالياً.';
            statusEl.classList.remove('hidden');
            return;
          }

          // Include JSON metadata snapshot inside ZIP
          zip.file('backup_metadata.json', JSON.stringify({
            exported_at: new Date().toISOString(),
            scope,
            complaints_count: complaintsList.length,
            achievements_count: achList.length,
            files_count: filesToPurge.length,
            complaints: complaintsList,
            achievements: achList
          }, null, 2));

          const zipBlob = await zip.generateAsync({ type: 'blob' });
          const stamp = new Date().toISOString().slice(0, 10);
          const zipName = `school_cloud_archive_${scope}_${stamp}.zip`;

          if (useLocalFolderApi && typeof window.showSaveFilePicker === 'function') {
            const handle = await window.showSaveFilePicker({
              suggestedName: zipName,
              types: [{ description: 'ZIP Archive', accept: { 'application/zip': ['.zip'] } }]
            });
            const writable = await handle.createWritable();
            await writable.write(zipBlob);
            await writable.close();
          } else {
            const a = document.createElement('a');
            a.href = URL.createObjectURL(zipBlob);
            a.download = zipName;
            a.click();
          }

          preparedPurgeFiles = filesToPurge;
          window._v38TouchedComplaints = Array.from(touchedComplaints);
          window._v38TouchedAchievements = Array.from(touchedAchievements);
          backupCompletedForScope = true;

          const now = new Date();
          localStorage.setItem('fadl_last_cloud_backup_month', `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);

          statusEl.textContent = `✅ تم إنشاء وتحميل الأرشيف (${zipName}) بنجاح — يحتوي على ${filesToPurge.length} صورة. يمكنك الآن تنفيذ الخطوة 2 بأمان.`;
          statusEl.classList.remove('hidden');
          document.getElementById('purgeStep2Box').classList.remove('opacity-60');
          document.getElementById('purgeConfirmSavedChk').disabled = false;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
          alert('حدث خطأ أثناء تجهيز الأرشيف: ' + (err.message || err));
        } finally {
          btn.disabled = false;
          btn.textContent = '📦 ضغط وتحميل النسخة الاحتياطية (ZIP)';
        }
      };

      window.executeSafeCloudPurge = async function () {
        if (!backupCompletedForScope || !preparedPurgeFiles.length) return;
        const btn = document.getElementById('purgeExecuteBtn');
        btn.disabled = true;
        btn.textContent = '⏳ جارٍ تفريغ الصور المؤرشفة من السحابة...';
        try {
          const allPaths = preparedPurgeFiles.map(f => f.path);
          // Delete in batches of 50
          for (let i = 0; i < allPaths.length; i += 50) {
            const batch = allPaths.slice(i, i + 50);
            await sb.storage.from('student-documents').remove(batch);
          }

          const archiveDate = new Date().toISOString().slice(0, 10);
          if (window._v38TouchedComplaints && window._v38TouchedComplaints.length) {
            await sb.from('complaints')
              .update({ id_card_url: null, photo_4x6_url: null, error_image_url: null, photos_archived_at: archiveDate })
              .in('id', window._v38TouchedComplaints);
          }
          if (window._v38TouchedAchievements && window._v38TouchedAchievements.length) {
            await sb.from('student_achievements')
              .update({ photo_4x6_url: '', certificate_url: '', event_photos: [], photos_archived_at: archiveDate })
              .in('id', window._v38TouchedAchievements);
          }

          if (typeof showToast === 'function') showToast(`🧹 تم تفريغ ${allPaths.length} صورة من السحابة بنجاح مع حفظ كل البيانات النصية ✓`);
          closeCloudSafePurgeModal();
          await refreshLiveCloudStorage(false);
          if (allAchievements.length) await loadAchievementsAdmin();
        } catch (err) {
          alert('حدث خطأ أثناء التفريغ: ' + (err.message || err));
        } finally {
          btn.textContent = '🧹 تفريغ الصور المؤرشفة من السحابة الآن (مع بقاء البيانات النصية)';
        }
      };

      // ================= 2. ACHIEVEMENTS ADMIN VIEW (V.40) =================
      const selectedAchIds = new Set();
      let currentPosterTheme = 'royal';

      window.loadAchievementsAdmin = async function (userTriggered = false) {
        if (typeof sb === 'undefined' || !sb) return;
        const btn = document.getElementById('achRefreshBtn');
        if (userTriggered && btn) {
          btn.disabled = true;
          btn.textContent = '⏳ جارٍ التحديث...';
        }
        try {
          const { data, error } = await sb
            .from('student_achievements')
            .select('*')
            .order('created_at', { ascending: false });
          if (error) {
            document.getElementById('achTableBody').innerHTML =
              `<tr><td colspan="8" class="p-6 text-center text-rose-600">تأكد من تشغيل القسم 23 في Supabase SQL Editor لتفعيل جدول البطولات.</td></tr>`;
            return;
          }
          allAchievements = data || [];
          // Prune stale selections
          const validSet = new Set(allAchievements.map(x => x.id));
          Array.from(selectedAchIds).forEach(id => { if (!validSet.has(id)) selectedAchIds.delete(id); });
          populateAchFilterOptions();
          updateAchKpis();
          renderAchievementsTable();
          updateAchBulkBar();
          detectSimilarChampionships();
          if (userTriggered) {
            if (typeof refreshLiveCloudStorage === 'function') refreshLiveCloudStorage(false);
            if (typeof showToast === 'function') showToast(`تم تحديث سجل الإنجازات (${allAchievements.length} سجل) ✓`);
          }
        } catch (err) {
          console.warn('loadAchievementsAdmin error:', err);
          if (userTriggered && typeof showToast === 'function') showToast('تعذر تحديث السجل، تحقق من الاتصال.');
        } finally {
          if (userTriggered && btn) {
            btn.disabled = false;
            btn.textContent = '🔄 تحديث';
          }
        }
      };

      // Sync or remove student 4x6 portrait in public school-branding/honor-roll/<id>.jpg
      async function syncHonorRollPublicPhoto(ach, shouldPublish) {
        if (!ach || !sb) return '';
        const pubPath = `honor-roll/${ach.id}.jpg`;
        try {
          if (!shouldPublish) {
            if (ach.public_photo_url) {
              await sb.storage.from('school-branding').remove([pubPath]).catch(() => {});
              await sb.from('student_achievements').update({ public_photo_url: '' }).eq('id', ach.id);
              ach.public_photo_url = '';
            }
            return '';
          }
          if (!ach.photo_4x6_url) return ach.public_photo_url || '';
          const blob = await fetchStorageBlob('student-documents', ach.photo_4x6_url);
          if (!blob) return ach.public_photo_url || '';
          const { error: upErr } = await sb.storage.from('school-branding').upload(pubPath, blob, {
            contentType: blob.type || 'image/jpeg',
            upsert: true
          });
          if (upErr) return ach.public_photo_url || '';
          const { data: pubData } = sb.storage.from('school-branding').getPublicUrl(pubPath);
          const pubUrl = pubData?.publicUrl ? `${pubData.publicUrl}?v=${Date.now()}` : '';
          if (pubUrl) {
            await sb.from('student_achievements').update({ public_photo_url: pubUrl }).eq('id', ach.id);
            ach.public_photo_url = pubUrl;
          }
          return pubUrl;
        } catch (e) {
          console.warn('syncHonorRollPublicPhoto:', e);
          return '';
        }
      }

      // V.45.6: One-click sync for published achievements missing public_photo_url
      window.syncMissingArchivePhotos = async function () {
        if (!sb) return;
        const missing = allAchievements.filter(a => normalizeAchStatus(a.status) === 'تم النشر' && !a.public_photo_url);
        if (!missing.length) {
          if (typeof showToast === 'function') showToast('جميع صور الأرشيف متزامنة وظاهرة في لوحة الشرف ✓');
          else alert('جميع صور الأرشيف متزامنة بالفعل.');
          return;
        }
        const btn = document.getElementById('achSyncPhotosBtn');
        const oldHtml = btn ? btn.innerHTML : '';
        if (btn) {
          btn.disabled = true;
          btn.innerHTML = '<span>⏳ جارٍ المزامنة...</span>';
        }
        let synced = 0, noPhoto = 0, failed = 0;
        try {
          for (const a of missing) {
            if (!a.photo_4x6_url) { noPhoto++; continue; }
            const url = await syncHonorRollPublicPhoto(a, true);
            if (url) synced++;
            else failed++;
          }
          renderAchievementsTable();
          const msg = `نتيجة مزامنة صور الأرشيف (${missing.length} سجل بدون صورة عامة):\n` +
            `• تم استعادة ورفع: ${synced} صورة\n` +
            `• لا توجد صورة 4×6 مرفوعة أصلاً: ${noPhoto} سجل\n` +
            (failed ? `• تعذر رفع: ${failed} صورة (تأكد من الاتصال أو أن الملف لم يُفرّغ)` : '');
          alert(msg);
          if (typeof showToast === 'function' && synced > 0) showToast(`تمت مزامنة ${synced} صورة في لوحة الشرف ✓`);
        } finally {
          if (btn) {
            btn.disabled = false;
            btn.innerHTML = oldHtml || '<span>🔄 مزامنة صور الأرشيف</span>';
          }
        }
      };

      function updateAchBulkBar() {
        const bar = document.getElementById('achBulkBar');
        const cnt = document.getElementById('achBulkCount');
        const selAll = document.getElementById('achSelectAll');
        if (cnt) cnt.textContent = selectedAchIds.size;
        if (bar) bar.classList.toggle('hidden', selectedAchIds.size === 0);
        if (selAll) {
          const visible = getFilteredAchievements();
          selAll.checked = visible.length > 0 && visible.every(a => selectedAchIds.has(a.id));
        }
      }

      window.toggleSelectAch = function (id, checked) {
        if (checked) selectedAchIds.add(id);
        else selectedAchIds.delete(id);
        updateAchBulkBar();
      };

      window.toggleSelectAllAchievements = function (checked) {
        const visible = getFilteredAchievements();
        visible.forEach(a => {
          if (checked) selectedAchIds.add(a.id);
          else selectedAchIds.delete(a.id);
        });
        renderAchievementsTable();
        updateAchBulkBar();
      };

      window.clearAchSelection = function () {
        selectedAchIds.clear();
        renderAchievementsTable();
        updateAchBulkBar();
      };

      window.bulkUpdateAchStatus = async function (newStatus) {
        const ids = Array.from(selectedAchIds);
        if (!ids.length) return;
        const { error } = await sb.from('student_achievements').update({ status: newStatus }).in('id', ids);
        if (error) { alert('تعذر التحديث الجماعي: ' + error.message); return; }
        const shouldPub = newStatus === 'تم النشر';
        for (const id of ids) {
          const a = allAchievements.find(x => x.id === id);
          if (a) await syncHonorRollPublicPhoto(a, shouldPub);
        }
        if (typeof showToast === 'function') showToast(`تم تحديث حالة ${ids.length} سجل إلى «${newStatus}» ✓`);
        selectedAchIds.clear();
        await loadAchievementsAdmin(false);
      };

      // V.45.5: Smart Bulk Publish — route approved to archive & rejected to rejected archive
      window.bulkSmartPublishSelected = async function () {
        const ids = Array.from(selectedAchIds);
        if (!ids.length) return;
        const toArchive = [];
        const toRejectedArchive = [];
        const skipped = [];
        for (const id of ids) {
          const a = allAchievements.find(x => x.id === id);
          if (!a) continue;
          const st = normalizeAchStatus(a.status);
          if (st === 'معتمد') toArchive.push(a);
          else if (st === 'مرفوض') toRejectedArchive.push(a);
          else skipped.push(a);
        }
        if (!toArchive.length && !toRejectedArchive.length) {
          alert('لم يتم نقل أي سجل. يُرجى تصنيف السجلات المحددة أولاً إلى «معتمد» أو «مرفوض» ثم الضغط على «نشر».');
          return;
        }
        if (toArchive.length) {
          const archIds = toArchive.map(a => a.id);
          const { error } = await sb.from('student_achievements').update({ status: 'تم النشر' }).in('id', archIds);
          if (error) { alert('تعذر نقل السجلات المعتمدة للأرشيف: ' + error.message); return; }
          for (const a of toArchive) await syncHonorRollPublicPhoto(a, true);
        }
        if (toRejectedArchive.length) {
          const rejIds = toRejectedArchive.map(a => a.id);
          const { error } = await sb.from('student_achievements').update({ status: 'مرفوض - أرشيف' }).in('id', rejIds);
          if (error) { alert('تعذر نقل السجلات المرفوضة لأرشيف المرفوض: ' + error.message); return; }
          for (const a of toRejectedArchive) await syncHonorRollPublicPhoto(a, false);
        }
        const parts = [];
        if (toArchive.length) parts.push(`تم نقل ${toArchive.length} معتمد إلى الأرشيف`);
        if (toRejectedArchive.length) parts.push(`ونقل ${toRejectedArchive.length} مرفوض إلى أرشيف المرفوض`);
        if (skipped.length) parts.push(`(تم تجاهل ${skipped.length} سجل غير مصنّف)`);
        if (typeof showToast === 'function') showToast(parts.join(' ') + ' ✓');
        selectedAchIds.clear();
        await loadAchievementsAdmin(false);
      };

      // V.45.5 + V.45.9: Prep Publish Classification, Ready Facebook Post & Copy Modal
      window.prepPublishMode = window.prepPublishMode || 'list';

      window.setPrepPublishMode = function (mode) {
        window.prepPublishMode = mode === 'facebook' ? 'facebook' : 'list';
        const isFb = window.prepPublishMode === 'facebook';
        const bList = document.getElementById('prepModeBtn_list');
        const bFb = document.getElementById('prepModeBtn_facebook');
        if (bList) {
          bList.className = !isFb
            ? 'flex-1 px-3 py-2 rounded-xl bg-white text-indigo-700 shadow-sm text-xs font-black transition'
            : 'flex-1 px-3 py-2 rounded-xl text-slate-600 hover:text-slate-900 text-xs font-extrabold transition';
        }
        if (bFb) {
          bFb.className = isFb
            ? 'flex-1 px-3 py-2 rounded-xl bg-blue-600 text-white shadow-sm text-xs font-black transition'
            : 'flex-1 px-3 py-2 rounded-xl text-slate-600 hover:text-slate-900 text-xs font-extrabold transition';
        }
        const fbOpts = document.getElementById('prepFbOptions');
        if (fbOpts) fbOpts.classList.toggle('hidden', !isFb);
        const lbl = document.getElementById('prepPublishPreviewLabel');
        if (lbl) lbl.textContent = isFb ? 'معاينة بوست فيسبوك الجاهز:' : 'معاينة النص المصنّف:';
        const copyBtn = document.getElementById('prepCopyBtn');
        if (copyBtn) {
          copyBtn.className = isFb
            ? 'px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-sm transition flex items-center gap-1.5'
            : 'px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shadow-sm transition flex items-center gap-1.5';
          copyBtn.innerHTML = isFb ? '<span>📘 نسخ البوست</span>' : '<span>📋 نسخ القائمة</span>';
        }
        window.renderPrepPublishText();
      };

      function buildPrepPublishText() {
        const approved = allAchievements.filter(a => normalizeAchStatus(a.status) === 'معتمد');
        const grp = splitAchByDomainAndGender(approved);
        const isFb = window.prepPublishMode === 'facebook';
        const includeName = document.getElementById('prepChk_name')?.checked !== false;
        const includeGrade = document.getElementById('prepChk_grade')?.checked !== false;
        const includeChamp = document.getElementById('prepChk_champ')?.checked !== false;
        const includeRank = document.getElementById('prepChk_rank')?.checked !== false;
        const includeLevel = document.getElementById('prepChk_level')?.checked !== false;
        const includePatron = document.getElementById('prepChk_patron')?.checked !== false;
        const includeHashtags = document.getElementById('prepChk_hashtags')?.checked !== false;

        const formatGroup = (title, items) => {
          if (!items.length) return '';
          const lines = items.map((a, idx) => {
            const fields = [];
            if (includeName && a.student_name) fields.push(String(a.student_name).trim());
            if (includeGrade && a.grade) fields.push(String(a.grade).trim());
            if (includeChamp && a.championship_name) fields.push(String(a.championship_name).trim());
            if (includeRank && a.rank_title) fields.push(String(a.rank_title).trim());
            if (includeLevel && a.level) fields.push(`المستوى: ${String(a.level).trim()}`);
            return isFb ? `🌟 ${fields.join(' — ')}` : `${idx + 1}. ${fields.join(' — ')}`;
          });
          return isFb
            ? `${title}\n${lines.join('\n')}`
            : `${title} (${items.length}):\n` + lines.join('\n');
        };

        const sections = [
          formatGroup('🏅 رياضي بنات', grp.sportsGirls),
          formatGroup('🏆 رياضي بنين', grp.sportsBoys),
          formatGroup('📚 علمي وثقافي بنات', grp.sciGirls),
          formatGroup('💡 علمي وثقافي بنين', grp.sciBoys)
        ].filter(Boolean);

        if (!sections.length) {
          return {
            grp,
            total: approved.length,
            text: 'لا يوجد طلاب مصنّفون كـ «معتمد» حالياً (غير مؤرشفين).'
          };
        }

        if (!isFb) {
          return {
            grp,
            total: approved.length,
            text: sections.join('\n\n')
          };
        }

        const schoolName = (typeof currentSettings !== 'undefined' && currentSettings?.school_name)
          ? String(currentSettings.school_name).trim()
          : 'مدارس فضل الحديثة';
        const patron = getPatronInfo();
        const schoolTag = '#' + schoolName.replace(/[^\u0600-\u06FF\w]+/g, '_').replace(/^_+|_+$/g, '');
        const parts = [
          `🏆✨ تهنئة وفخر من ${schoolName} ✨🏆`,
          `تتقدم إدارة المدرسة بخالص التهنئة والتقدير لأبطالنا وبناتنا المتفوقين بمناسبة إنجازاتهم المتميّزة في مختلف البطولات والمسابقات:`,
          sections.join('\n\n'),
          `نتمنى لهم دوام التفوق والنجاح والتميّز دائماً، ومن نجاح إلى نجاح! 🎉👏`
        ];
        if (includePatron && patron?.name) {
          parts.push(`🎖️ تحت رعاية:\n${patron.name}\n${patron.title || ''}`.trim());
        }
        if (includeHashtags) {
          const tags = [schoolTag, '#أبطال_المدرسة', '#تفوق_وإنجاز', '#لوحة_الشرف']
            .filter(t => t && t.length > 1);
          parts.push(Array.from(new Set(tags)).join(' '));
        }
        return {
          grp,
          total: approved.length,
          text: parts.join('\n\n')
        };
      }

      window.renderPrepPublishText = function () {
        const res = buildPrepPublishText();
        const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
        setTxt('prepCntSportsGirls', res.grp.sportsGirls.length);
        setTxt('prepCntSportsBoys', res.grp.sportsBoys.length);
        setTxt('prepCntSciGirls', res.grp.sciGirls.length);
        setTxt('prepCntSciBoys', res.grp.sciBoys.length);
        setTxt('prepPublishTotalBadge', `إجمالي المعتمد: ${res.total}`);
        const ta = document.getElementById('prepPublishPreview');
        if (ta) ta.value = res.text;
      };

      window.openPrepPublishModal = function () {
        const modal = document.getElementById('achPrepPublishModal');
        if (!modal) return;
        window.renderPrepPublishText();
        modal.classList.remove('hidden');
        modal.style.display = 'flex';
      };

      window.closePrepPublishModal = function () {
        const modal = document.getElementById('achPrepPublishModal');
        if (!modal) return;
        modal.classList.add('hidden');
        modal.style.display = 'none';
      };

      window.copyPrepPublishText = async function () {
        const ta = document.getElementById('prepPublishPreview');
        const text = ta ? ta.value : '';
        if (!text) return;
        const msg = window.prepPublishMode === 'facebook'
          ? '📘 تم نسخ بوست فيسبوك الجاهز إلى الحافظة ✓'
          : '📋 تم نسخ القائمة المصنّفة إلى الحافظة ✓';
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
          } else {
            ta.select();
            document.execCommand('copy');
          }
          if (typeof showToast === 'function') showToast(msg);
        } catch (e) {
          ta.select();
          document.execCommand('copy');
          if (typeof showToast === 'function') showToast(msg);
        }
      };

      window.downloadSelectedAchievementsZip = async function () {
        const ids = Array.from(selectedAchIds);
        if (!ids.length) return;
        if (typeof JSZip === 'undefined') { alert('مكتبة ZIP غير متاحة.'); return; }
        const list = allAchievements.filter(a => selectedAchIds.has(a.id));
        if (typeof showToast === 'function') showToast(`⏳ جارٍ ضغط صور ${list.length} طالب محدد...`);
        const zip = new JSZip();
        let count = 0;
        for (const a of list) {
          const evs = Array.isArray(a.event_photos) ? a.event_photos : [];
          const items = [
            ['01_الصورة_الشخصية_4x6.jpg', a.photo_4x6_url],
            ['02_شهادة_البطولة.jpg', a.certificate_url],
            ...evs.map((p, i) => [`03_أثناء_البطولة_${i + 1}.jpg`, p])
          ].filter(x => x[1]);
          if (!items.length) continue;
          const folder = zip.folder(`محدد/${sanitizeZipName(a.championship_name)}/${sanitizeZipName(a.student_name)}`);
          for (const [fname, spath] of items) {
            const blob = await fetchStorageBlob('student-documents', spath);
            if (blob) { folder.file(fname, blob); count++; }
          }
        }
        if (!count) { alert('لا توجد صور متاحة على السحابة للطلاب المحددين.'); return; }
        const outBlob = await zip.generateAsync({ type: 'blob' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(outBlob);
        link.download = `صور_الطلاب_المحددين_${new Date().toISOString().slice(0, 10)}.zip`;
        link.click();
        if (typeof showToast === 'function') showToast(`📦 تم تحميل ${count} صورة بنجاح ✓`);
      };

      function populateAchFilterOptions() {
        const champs = Array.from(new Set(allAchievements.map(a => a.championship_name).filter(Boolean))).sort();
        const ranks = Array.from(new Set(allAchievements.map(a => a.rank_title).filter(Boolean))).sort();
        const cSel = document.getElementById('achF_champ');
        const rSel = document.getElementById('achF_rank');
        if (cSel) {
          const cur = cSel.value;
          cSel.innerHTML = '<option value="">كل البطولات والمسابقات</option>' + champs.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
          cSel.value = cur;
        }
        if (rSel) {
          const cur = rSel.value;
          rSel.innerHTML = '<option value="">كل المراكز</option>' + ranks.map(r => `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`).join('');
          rSel.value = cur;
        }
      }

      function normalizeAchStatus(s) {
        const v = String(s || '').trim();
        if (!v || v === 'قيد المراجعة') return 'جاري المراجعة';
        return v;
      }

      function getAchStatusBadgeMeta(status) {
        const st = normalizeAchStatus(status);
        if (st === 'معتمد') return { text: '✅ معتمد', cls: 'bg-emerald-100 text-emerald-800 border border-emerald-200' };
        if (st === 'في انتظار النشر') return { text: '📣 في انتظار النشر', cls: 'bg-sky-100 text-sky-800 border border-sky-200' };
        if (st === 'تم النشر') return { text: '🌟 تم النشر', cls: 'bg-purple-100 text-purple-800 border border-purple-200' };
        if (st === 'مرفوض - أرشيف') return { text: '🗂️ مرفوض - أرشيف', cls: 'bg-rose-200 text-rose-900 border border-rose-300' };
        if (st === 'مرفوض') return { text: '❌ مرفوض', cls: 'bg-rose-100 text-rose-800 border border-rose-200' };
        return { text: '⏳ جاري المراجعة', cls: 'bg-amber-100 text-amber-900 border border-amber-200' };
      }

      function formatEgyptWhatsAppNumber(raw) {
        const arabicNums = '٠١٢٣٤٥٦٧٨٩';
        let digits = String(raw || '').replace(/[٠-٩]/g, d => String(arabicNums.indexOf(d))).replace(/\D/g, '');
        if (!digits) return '';
        if (digits.startsWith('00')) digits = digits.slice(2);
        if (digits.startsWith('0') && digits.length === 11) return '2' + digits;
        if (digits.startsWith('1') && digits.length === 10) return '20' + digits;
        return digits;
      }

      function updateAchKpis() {
        const total = allAchievements.length;
        let pending = 0, approved = 0, rejected = 0, published = 0;
        for (const a of allAchievements) {
          const st = normalizeAchStatus(a.status);
          if (st === 'تم النشر') published++;
          else if (st === 'مرفوض' || st === 'مرفوض - أرشيف') rejected++;
          else if (st === 'معتمد') approved++;
          else pending++;
        }
        const setTxt = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
        setTxt('achKpiTotal', total);
        setTxt('achKpiPending', pending);
        setTxt('achKpiApproved', approved);
        setTxt('achKpiRejected', rejected);
        setTxt('achKpiPublished', published);
        const navBadge = document.getElementById('achPendingNavBadge');
        if (navBadge) {
          navBadge.textContent = pending;
          navBadge.classList.toggle('hidden', pending === 0);
        }
      }

      // V.45.9: Detect non-Arabic / legacy English student names (matches V.45.4 rule)
      function isNonArabicStudentName(name) {
        const s = String(name || '').trim();
        if (!s) return false;
        return !/^[\u0600-\u06FF\s]+$/.test(s);
      }

      window.toggleAchNonArabicFilter = function () {
        window.achFilterNonArabicOnly = !window.achFilterNonArabicOnly;
        if (typeof window.renderAchievementsTable === 'function') window.renderAchievementsTable();
      };

      function getFilteredAchievements() {
        const q = (document.getElementById('achF_search')?.value || '').trim().toLowerCase();
        const ch = document.getElementById('achF_champ')?.value || '';
        const cat = document.getElementById('achF_category')?.value || '';
        const lvl = document.getElementById('achF_level')?.value || '';
        const rnk = document.getElementById('achF_rank')?.value || '';
        const stg = document.getElementById('achF_stage')?.value || '';
        const sec = document.getElementById('achF_section')?.value || '';
        const st = document.getElementById('achF_status')?.value || '';
        const rec = document.getElementById('achF_recency')?.value || '';
        const onlyNonAr = !!window.achFilterNonArabicOnly;

        const activeAchTab = window.achViewTab || 'active';
        let filtered = allAchievements.filter(a => {
          if (onlyNonAr && !isNonArabicStudentName(a.student_name)) return false;
          if (!st) {
            const normSt = normalizeAchStatus(a.status);
            const isPub = normSt === 'تم النشر';
            const isRejArch = normSt === 'مرفوض - أرشيف';
            if (activeAchTab === 'published' && !isPub) return false;
            if (activeAchTab === 'rejected' && !isRejArch) return false;
            if (activeAchTab === 'active' && (isPub || isRejArch)) return false;
          }
          if (ch && a.championship_name !== ch) return false;
          if (cat && a.category !== cat) return false;
          if (lvl && a.level !== lvl) return false;
          if (rnk && a.rank_title !== rnk) return false;
          if (stg && a.stage !== stg) return false;
          if (sec && a.section !== sec) return false;
          if (st && normalizeAchStatus(a.status) !== st) return false;
          if (q) {
            const hay = `${a.student_name} ${a.national_id} ${a.whatsapp || ''} ${a.championship_name} ${a.rank_title} ${a.organizer || ''} ${a.achievement_code}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          if (rec === '24h' || rec === '3d' || rec === '7d' || rec === '30d') {
            const msMap = { '24h': 864e5, '3d': 3*864e5, '7d': 7*864e5, '30d': 30*864e5 };
            const t = a.created_at ? new Date(a.created_at).getTime() : 0;
            if (!t || (Date.now() - t) > msMap[rec]) return false;
          }
          return true;
        });
        filtered.sort((a, b) => (new Date(b.created_at || 0).getTime()) - (new Date(a.created_at || 0).getTime()));
        if (rec === 'top10') filtered = filtered.slice(0, 10);
        else if (rec === 'top25') filtered = filtered.slice(0, 25);
        return filtered;
      }

      function formatAchCreatedAt(iso) {
        if (!iso) return '';
        const d = new Date(iso);
        if (isNaN(d.getTime())) return '';
        const dateStr = d.toLocaleDateString('en-CA');
        const timeStr = d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
        return `${dateStr} • ${timeStr}`;
      }

      function updateAchievementsTabUI() {
        const pubCnt = allAchievements.filter(a => normalizeAchStatus(a.status) === 'تم النشر').length;
        const rejArchCnt = allAchievements.filter(a => normalizeAchStatus(a.status) === 'مرفوض - أرشيف').length;
        const actCnt = allAchievements.length - pubCnt - rejArchCnt;
        const acEl = document.getElementById('achTabActiveCount');
        const pcEl = document.getElementById('achTabPublishedCount');
        const rcEl = document.getElementById('achTabRejectedCount');
        if (acEl) acEl.textContent = actCnt;
        if (pcEl) pcEl.textContent = pubCnt;
        if (rcEl) rcEl.textContent = rejArchCnt;

        const curTab = window.achViewTab || 'active';
        const bAct = document.getElementById('achTabBtn_active');
        const bPub = document.getElementById('achTabBtn_published');
        const bRej = document.getElementById('achTabBtn_rejected');
        const naBtn = document.getElementById('achNonArabicFilterBtn');
        const naCntEl = document.getElementById('achNonArabicCount');
        const activeAchTab = window.achViewTab || 'active';
        const nonArCnt = allAchievements.filter(a => {
          const normSt = normalizeAchStatus(a.status);
          const isPub = normSt === 'تم النشر';
          const isRejArch = normSt === 'مرفوض - أرشيف';
          if (activeAchTab === 'published' && !isPub) return false;
          if (activeAchTab === 'rejected' && !isRejArch) return false;
          if (activeAchTab === 'active' && (isPub || isRejArch)) return false;
          return isNonArabicStudentName(a.student_name);
        }).length;
        if (naCntEl) naCntEl.textContent = nonArCnt;
        if (naBtn) {
          const activeFilter = !!window.achFilterNonArabicOnly;
          naBtn.classList.toggle('hidden', nonArCnt === 0 && !activeFilter);
          naBtn.className = (nonArCnt === 0 && !activeFilter ? 'hidden ' : '') + (activeFilter
            ? 'px-3 py-2 rounded-xl bg-rose-600 text-white border border-rose-700 text-xs font-black shadow-sm transition flex items-center gap-1.5 ring-2 ring-rose-300'
            : 'px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-300 text-xs font-black shadow-sm transition flex items-center gap-1.5');
        }
        if (bAct) {
          bAct.className = curTab === 'active'
            ? 'px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-black shadow-sm transition flex items-center gap-2'
            : 'px-4 py-2 rounded-xl bg-white hover:bg-teal-50 text-slate-700 border border-slate-300 text-xs font-extrabold shadow-sm transition flex items-center gap-2';
        }
        if (bPub) {
          bPub.className = curTab === 'published'
            ? 'px-4 py-2 rounded-xl bg-purple-700 text-white text-xs font-black shadow-sm transition flex items-center gap-2'
            : 'px-4 py-2 rounded-xl bg-white hover:bg-purple-50 text-slate-700 border border-slate-300 text-xs font-extrabold shadow-sm transition flex items-center gap-2';
        }
        if (bRej) {
          bRej.className = curTab === 'rejected'
            ? 'px-4 py-2 rounded-xl bg-rose-700 text-white text-xs font-black shadow-sm transition flex items-center gap-2'
            : 'px-4 py-2 rounded-xl bg-white hover:bg-rose-50 text-slate-700 border border-slate-300 text-xs font-extrabold shadow-sm transition flex items-center gap-2';
        }
      }

      window.setAchievementsViewTab = function (tab) {
        window.achViewTab = (tab === 'published' || tab === 'rejected') ? tab : 'active';
        const stSel = document.getElementById('achF_status');
        if (stSel) stSel.value = '';
        if (typeof window.renderAchievementsTable === 'function') window.renderAchievementsTable();
      };

      window.renderAchievementsTable = function () {
        updateAchievementsTabUI();
        const list = getFilteredAchievements();
        const tbody = document.getElementById('achTableBody');
        if (!tbody) return;
        if (!list.length) {
          tbody.innerHTML = '<tr><td colspan="8" class="p-8 text-center text-slate-400">لا توجد إنجازات مطابقة للفلاتر الحالية.</td></tr>';
          return;
        }
        tbody.innerHTML = list.map(a => {
          const badge = getAchStatusBadgeMeta(a.status);
          const stBadge = `<span class="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-extrabold ${badge.cls}">${badge.text}</span>`;
          const archTag = a.photos_archived_at ? `<div class="text-[10px] text-amber-700 mt-0.5">📦 مؤرشفة ${escapeHtml(a.photos_archived_at)}</div>` : '';
          const normSt = normalizeAchStatus(a.status);
          const rowTintCls = normSt === 'معتمد'
            ? 'bg-emerald-50/90 hover:bg-emerald-100/80 border-r-4 border-r-emerald-500'
            : ((normSt === 'مرفوض' || normSt === 'مرفوض - أرشيف')
              ? 'bg-rose-50/90 hover:bg-rose-100/80 border-r-4 border-r-rose-500'
              : (selectedAchIds.has(a.id) ? 'bg-teal-50/60 hover:bg-teal-50/80' : 'hover:bg-teal-50/40'));
          return `
            <tr onclick="openAchDetailModal('${a.id}')" class="cursor-pointer transition ${rowTintCls}">
              <td class="p-3 text-center" onclick="event.stopPropagation()">
                <input type="checkbox" ${selectedAchIds.has(a.id) ? 'checked' : ''} onchange="toggleSelectAch('${a.id}', this.checked)" class="w-4 h-4 accent-teal-600 cursor-pointer" />
              </td>
              <td class="p-3">
                <div class="font-black text-slate-900 flex items-center gap-1.5 flex-wrap">
                  <span>${escapeHtml(a.student_name)}</span>
                  ${isNonArabicStudentName(a.student_name) ? '<span title="اسم مسجّل بحروف غير عربية قبل قاعدة V.45.4 — اضغط لتعديله" class="px-1.5 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-300 text-[9px] font-black">⚠️ غير عربي</span>' : ''}
                </div>
                <div dir="ltr" class="text-[10px] font-mono text-slate-500 text-right">${escapeHtml(a.achievement_code)} • ${escapeHtml(a.national_id)}</div>
                ${a.created_at ? `<div class="text-[10px] font-bold text-indigo-700 mt-0.5">🕒 ${escapeHtml(formatAchCreatedAt(a.created_at))}</div>` : ''}
              </td>
              <td class="p-3">
                <div>${escapeHtml(a.grade)}</div>
                <div class="text-[10px] text-slate-500">${escapeHtml(a.stage || '')} • ${escapeHtml(a.section)}</div>
              </td>
              <td class="p-3">
                <div class="font-extrabold text-teal-800">${escapeHtml(a.championship_name)}</div>
                ${a.organizer ? `<div class="text-[10px] text-slate-500">${escapeHtml(a.organizer)}</div>` : ''}
              </td>
              <td class="p-3">
                <div>${escapeHtml(a.category)}</div>
                <div class="text-[10px] text-slate-500">${escapeHtml(a.level)}</div>
              </td>
              <td class="p-3">
                <div class="font-extrabold text-amber-700">${escapeHtml(a.rank_title)}</div>
                <div dir="ltr" class="text-[10px] font-mono text-slate-500 text-right">${escapeHtml(a.achievement_date)}</div>
              </td>
              <td class="p-3">${stBadge}${archTag}</td>
              <td class="p-3 text-center" onclick="event.stopPropagation()">
                <div class="flex items-center justify-center gap-1.5 flex-wrap">
                  <button type="button" onclick="toggleAchFeatured('${a.id}')" title="تمييز كنجم الشهر في لوحة الشرف" class="px-2 py-1.5 rounded-lg ${a.is_featured ? 'bg-amber-400 text-slate-950 ring-2 ring-amber-300' : 'bg-slate-200 hover:bg-amber-100 text-slate-600'} text-[11px] font-extrabold">⭐</button>
                  <button type="button" onclick="openAchPosterStudio('${a.id}')" title="تصميم بوستر تكريم جاهز للفيسبوك" class="px-2 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-extrabold">🎨</button>
                  <button type="button" onclick="openAchWhatsApp('${a.id}')" title="تواصل عبر واتساب" class="px-2 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold">💬</button>
                  <button type="button" onclick="downloadSingleStudentAchZip('${a.id}')" title="تحميل كل صور الطالب ZIP" class="px-2 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-amber-300 text-[11px] font-extrabold">📦</button>
                  <button type="button" onclick="deleteAchievementById('${a.id}')" title="حذف السجل نهائياً" class="px-2 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-extrabold">🗑️</button>
                </div>
              </td>
            </tr>`;
        }).join('');
      };

      async function getSignedUrl(path) {
        if (!path) return '';
        if (String(path).startsWith('http')) return path;
        const { data } = await sb.storage.from('student-documents').createSignedUrl(path, 3600);
        return data?.signedUrl || '';
      }

      function highlightAchStatusButtons(activeStatus) {
        const norm = normalizeAchStatus(activeStatus);
        const styles = {
          'جاري المراجعة': { on: 'bg-amber-500 text-white border-amber-600 ring-2 ring-amber-300 shadow-sm', off: 'bg-white text-amber-800 border-amber-200 hover:bg-amber-50' },
          'معتمد': { on: 'bg-emerald-600 text-white border-emerald-700 ring-2 ring-emerald-300 shadow-sm', off: 'bg-white text-emerald-800 border-emerald-200 hover:bg-emerald-50' },
          'في انتظار النشر': { on: 'bg-sky-600 text-white border-sky-700 ring-2 ring-sky-300 shadow-sm', off: 'bg-white text-sky-800 border-sky-200 hover:bg-sky-50' },
          'تم النشر': { on: 'bg-purple-600 text-white border-purple-700 ring-2 ring-purple-300 shadow-sm', off: 'bg-white text-purple-800 border-purple-200 hover:bg-purple-50' },
          'مرفوض': { on: 'bg-rose-600 text-white border-rose-700 ring-2 ring-rose-300 shadow-sm', off: 'bg-white text-rose-800 border-rose-200 hover:bg-rose-50' }
        };
        document.querySelectorAll('#achStatusBtnGroup .ach-status-btn').forEach(btn => {
          const st = btn.getAttribute('data-ach-status');
          const cfg = styles[st] || styles['جاري المراجعة'];
          btn.className = `ach-status-btn px-3 py-2.5 rounded-xl border-2 text-xs font-extrabold transition ${st === norm ? cfg.on : cfg.off}${st === 'مرفوض' ? ' col-span-2 sm:col-span-1' : ''}`;
        });
        const badgeEl = document.getElementById('achDetStatusBadge');
        if (badgeEl) {
          const meta = getAchStatusBadgeMeta(norm);
          badgeEl.className = `px-2.5 py-1 rounded-full text-[11px] font-extrabold ${meta.cls}`;
          badgeEl.textContent = meta.text;
        }
      }

      window.syncAchEditStageFromGrade = function () {
        const gSel = document.getElementById('achEdit_grade');
        const sSel = document.getElementById('achEdit_stage');
        if (!gSel || !sSel) return;
        const opt = gSel.options[gSel.selectedIndex];
        const stg = opt?.getAttribute('data-stage');
        if (stg) sSel.value = stg;
      };

      window.openAchWhatsApp = function (idParam) {
        const a = idParam ? allAchievements.find(x => x.id === idParam) : currentDetailAch;
        if (!a) return;
        const rawWa = (!idParam && document.getElementById('achEdit_wa')) ? document.getElementById('achEdit_wa').value : a.whatsapp;
        const phone = formatEgyptWhatsAppNumber(rawWa);
        if (!phone) {
          alert('لا يوجد رقم واتساب صالح مسجل لهذا الطالب.');
          return;
        }
        const schoolName = (typeof currentSettings !== 'undefined' && currentSettings?.school_name) ? currentSettings.school_name : 'إدارة المدرسة';
        const st = normalizeAchStatus(a.status);
        let statusLine = 'طلب توثيق إنجازكم حالياً قيد المراجعة والتدقيق.';
        if (st === 'معتمد') statusLine = 'يسعدنا إبلاغكم بأنه تم اعتماد إنجازكم بنجاح وإدراجه في كشوف الحصر والتكريم 🎉';
        else if (st === 'في انتظار النشر') statusLine = 'يسعدنا إبلاغكم بأن إنجازكم معتمد وحالياً في انتظار النشر على الصفحة الرسمية للمدرسة 📣🏆';
        else if (st === 'تم النشر') statusLine = 'ألف مبروك! تم نشر تكريمكم وإنجازكم رسمياً على صفحة المدرسة 🌟🏆';
        else if (st === 'مرفوض') statusLine = 'يرجى التواصل معنا بخصوص مراجعة بيانات أو مرفقات الشهادة المسجلة.';

        const msg = `السلام عليكم ورحمة الله وبركاته،
تحية طيبة من ${schoolName} 🌟

بخصوص إنجاز الطالب/ة: ${a.student_name}
🏆 البطولة: ${a.championship_name}
🥇 المركز: ${a.rank_title}
🔖 كود التوثيق: ${a.achievement_code}

${statusLine}`;
        window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
      };

      window.openAchDetailModal = async function (id) {
        const a = allAchievements.find(x => x.id === id);
        if (!a) return;
        currentDetailAch = a;
        if (typeof window.syncAchDetailNav === 'function') window.syncAchDetailNav();
        const normStatus = normalizeAchStatus(a.status);

        document.getElementById('achDetName').textContent = a.student_name;
        document.getElementById('achDetMeta').textContent = `${a.grade} (${a.section}) • كود: ${a.achievement_code}`;
        highlightAchStatusButtons(normStatus);
        const starBtn = document.getElementById('achDetStarBtn');
        if (starBtn) {
          starBtn.textContent = a.is_featured ? '⭐ نجم الشهر (مفعّل)' : '☆ تمييز كنجم شهر';
          starBtn.className = a.is_featured
            ? 'px-3 py-2 rounded-xl bg-amber-400 hover:bg-amber-500 text-slate-950 text-xs font-black shadow-sm transition'
            : 'px-3 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-extrabold shadow-sm transition';
        }

        // Populate editable fields
        document.getElementById('achEdit_name').value = a.student_name || '';
        document.getElementById('achEdit_nid').value = a.national_id || '';
        document.getElementById('achEdit_wa').value = a.whatsapp || '';
        const gSel = document.getElementById('achEdit_grade');
        if (gSel) {
          if (!Array.from(gSel.options).some(o => o.value === a.grade) && a.grade) {
            const extra = document.createElement('option');
            extra.value = a.grade;
            extra.textContent = a.grade;
            gSel.appendChild(extra);
          }
          gSel.value = a.grade || '';
        }
        document.getElementById('achEdit_stage').value = a.stage || 'ابتدائي';
        document.getElementById('achEdit_section').value = a.section || 'عربي';
        document.getElementById('achEdit_champ').value = a.championship_name || '';
        document.getElementById('achEdit_category').value = a.category || 'رياضي';
        document.getElementById('achEdit_level').value = a.level || 'مدرسة';
        document.getElementById('achEdit_rank').value = a.rank_title || '';
        document.getElementById('achEdit_date').value = a.achievement_date || '';
        document.getElementById('achEdit_organizer').value = a.organizer || '';
        document.getElementById('achEdit_details').value = a.details || '';
        document.getElementById('achEdit_notes').value = a.admin_notes || '';

        // V.40: Populate Student Grouped Profile (all achievements with same national_id)
        const sameStudent = allAchievements.filter(x => x.national_id && x.national_id === a.national_id);
        const histBox = document.getElementById('achStudentHistoryBox');
        const histTitle = document.getElementById('achStudentHistoryTitle');
        const histList = document.getElementById('achStudentHistoryList');
        if (histBox && histTitle && histList) {
          if (sameStudent.length > 1) {
            histTitle.textContent = `🏅 ملف الطالب المجمّع (${sameStudent.length} إنجازات وبطولات مسجلة لنفس الطالب):`;
            histList.innerHTML = sameStudent.map(s => {
              const activeCls = s.id === a.id
                ? 'bg-indigo-700 text-white border-indigo-700 shadow-sm'
                : 'bg-white hover:bg-indigo-100 text-indigo-900 border-indigo-200';
              return `<button type="button" onclick="openAchDetailModal('${s.id}')" class="px-3 py-1.5 rounded-xl border text-[11px] font-extrabold transition">${escapeHtml(s.championship_name)} — ${escapeHtml(s.rank_title)} (${escapeHtml(normalizeAchStatus(s.status))})</button>`.replace('border text-[11px]', `border ${activeCls} text-[11px]`);
            }).join('');
            histBox.classList.remove('hidden');
          } else {
            histBox.classList.add('hidden');
          }
        }

        const archNotice = document.getElementById('achDetArchivedNotice');
        if (a.photos_archived_at) {
          archNotice.textContent = `📦 تم أرشفة صور هذا الطالب محلياً وتفريغها من السحابة بتاريخ ${a.photos_archived_at}`;
          archNotice.classList.remove('hidden');
        } else {
          archNotice.classList.add('hidden');
        }

        // V.46.1: Reset 4x6 portrait hero photo preview immediately
        const heroImg = document.getElementById('achDetHeroPhotoImg');
        const heroEmpty = document.getElementById('achDetHeroPhotoEmpty');
        const heroEditBtn = document.getElementById('achDetHeroPhotoEditBtn');
        if (heroImg) { heroImg.src = ''; heroImg.classList.add('hidden'); }
        if (heroEmpty) heroEmpty.classList.remove('hidden');
        if (heroEditBtn) heroEditBtn.classList.add('hidden');

        const grid = document.getElementById('achDetPhotosGrid');
        grid.innerHTML = '<div class="col-span-full text-center text-xs text-slate-400 py-4">جارٍ تحميل الصور...</div>';
        document.getElementById('achDetailModal').classList.remove('hidden');

        const evs = Array.isArray(a.event_photos) ? a.event_photos : [];
        const items = [
          { label: 'الصورة الشخصية (4×6)', path: a.photo_4x6_url },
          { label: 'شهادة البطولة', path: a.certificate_url },
          ...evs.map((p, idx) => ({ label: `أثناء البطولة (${idx + 1})`, path: p }))
        ].filter(x => x.path);

        if (!items.length) {
          grid.innerHTML = '<div class="col-span-full text-center text-xs text-slate-400 py-4">لا توجد صور على السحابة (ربما تمت أرشفتها محلياً).</div>';
          return;
        }
        const cards = [];
        for (const it of items) {
          const url = await getSignedUrl(it.path);
          if (!url) continue;
          if (a.photo_4x6_url && it.path === a.photo_4x6_url && heroImg) {
            heroImg.src = url;
            heroImg.classList.remove('hidden');
            if (heroEmpty) heroEmpty.classList.add('hidden');
            if (heroEditBtn) heroEditBtn.classList.remove('hidden');
          }
          cards.push(`
            <div class="rounded-xl overflow-hidden border border-slate-200 bg-slate-50 hover:border-teal-500 transition flex flex-col">
              <a href="${url}" target="_blank" rel="noopener" class="block">
                <img src="${url}" class="w-full h-36 object-cover" alt="${escapeHtml(it.label)}" />
              </a>
              <div class="p-2 flex items-center justify-between gap-1">
                <span class="text-[10px] font-extrabold text-slate-700 truncate">${escapeHtml(it.label)}</span>
                <button type="button" onclick="openPhotoEditor('${escapeHtml(it.path)}', '${escapeHtml(it.label)}')" class="px-2 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[10px] font-black shrink-0">✏️ تعديل</button>
              </div>
            </div>`);
        }
        grid.innerHTML = cards.join('') || '<div class="col-span-full text-center text-xs text-slate-400 py-4">تعذر عرض الصور.</div>';
      };

      window.editCurrentAchHeroPhoto = function () {
        if (!currentDetailAch || !currentDetailAch.photo_4x6_url) return;
        if (typeof window.openPhotoEditor === 'function') {
          window.openPhotoEditor(currentDetailAch.photo_4x6_url, 'الصورة الشخصية (4×6)');
        }
      };

      window.closeAchDetailModal = function () {
        document.getElementById('achDetailModal').classList.add('hidden');
      };

      // ================= V.44.4: BUILT-IN PHOTO EDITOR (CROP, ROTATE, FLIP, LIGHT/COLOR) =================
      let peState = { path: '', label: '', img: null, rot90: 0, flipX: false };

      window.openPhotoEditor = async function (storagePath, label) {
        if (!storagePath || !sb) return;
        peState = { path: storagePath, label: label || 'صورة', img: null, rot90: 0, flipX: false };
        const lblEl = document.getElementById('peTargetLabel');
        if (lblEl) lblEl.textContent = label || '';
        document.getElementById('achPhotoEditorModal')?.classList.remove('hidden');
        peReset(false);
        const blob = await fetchStorageBlob('student-documents', storagePath);
        if (!blob) { alert('تعذر تحميل الصورة للتعديل.'); closePhotoEditor(); return; }
        peState.img = await blobToImage(blob);
        peRender();
      };

      window.closePhotoEditor = function () {
        document.getElementById('achPhotoEditorModal')?.classList.add('hidden');
      };

      window.peRotate = function (deg) {
        peState.rot90 = (peState.rot90 + deg + 360) % 360;
        peRender();
      };

      window.peToggleFlip = function () {
        peState.flipX = !peState.flipX;
        peRender();
      };

      window.peReset = function (doRender = true) {
        peState.rot90 = 0; peState.flipX = false;
        const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
        set('peFineRot', 0); set('peZoom', 100); set('peCropRatio', 'free');
        set('peBri', 100); set('peCon', 100); set('peSat', 100); set('peWarm', 0);
        if (doRender) peRender();
      };

      window.peStepZoom = function (delta) {
        const el = document.getElementById('peZoom');
        if (!el) return;
        const next = Math.max(50, Math.min(300, Number(el.value || 100) + delta));
        el.value = next;
        peRender();
      };

      window.peAutoEnhance = function () {
        const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
        set('peBri', 108); set('peCon', 114); set('peSat', 115); set('peWarm', 6);
        peRender();
      };

      window.peRender = function () {
        const canvas = document.getElementById('peCanvas');
        const img = peState.img;
        if (!canvas || !img) return;
        const fine = Number(document.getElementById('peFineRot')?.value || 0);
        const zoomPct = Number(document.getElementById('peZoom')?.value || 100);
        const zoom = Math.max(0.5, Math.min(3, zoomPct / 100));
        const bri = Number(document.getElementById('peBri')?.value || 100);
        const con = Number(document.getElementById('peCon')?.value || 100);
        const sat = Number(document.getElementById('peSat')?.value || 100);
        const warm = Number(document.getElementById('peWarm')?.value || 0);
        const cropMode = document.getElementById('peCropRatio')?.value || 'free';

        document.getElementById('peFineRotVal').textContent = fine;
        const zoomValEl = document.getElementById('peZoomVal');
        if (zoomValEl) zoomValEl.textContent = zoomPct;
        document.getElementById('peBriVal').textContent = bri;
        document.getElementById('peConVal').textContent = con;
        document.getElementById('peSatVal').textContent = sat;
        document.getElementById('peWarmVal').textContent = warm;

        // Determine crop source rect
        let sx = 0, sy = 0, sw = img.width, sh = img.height;
        const ratioMap = { '4x6': 4/6, '1x1': 1, 'a4l': 297/210 };
        if (cropMode in ratioMap) {
          const targetR = ratioMap[cropMode];
          const curR = sw / sh;
          if (curR > targetR) { const nw = sh * targetR; sx = (sw - nw) / 2; sw = nw; }
          else { const nh = sw / targetR; sy = (sh - nh) / 2; sh = nh; }
        } else if (cropMode === 'zoom10' || cropMode === 'zoom20') {
          const p = cropMode === 'zoom10' ? 0.1 : 0.2;
          sx = sw * p; sy = sh * p; sw = sw * (1 - 2 * p); sh = sh * (1 - 2 * p);
        }

        const is90 = (peState.rot90 === 90 || peState.rot90 === 270);
        let dw = is90 ? sh : sw;
        let dh = is90 ? sw : sh;
        const maxDim = 1400;
        if (Math.max(dw, dh) > maxDim) {
          const sc = maxDim / Math.max(dw, dh);
          dw = Math.round(dw * sc); dh = Math.round(dh * sc);
        }
        canvas.width = dw; canvas.height = dh;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, dw, dh);
        ctx.save();
        ctx.filter = `brightness(${bri}%) contrast(${con}%) saturate(${sat}%) sepia(${warm}%)`;
        ctx.translate(dw / 2, dh / 2);
        ctx.rotate(((peState.rot90 + fine) * Math.PI) / 180);
        ctx.scale(peState.flipX ? -zoom : zoom, zoom);
        const drawW = is90 ? dh : dw;
        const drawH = is90 ? dw : dh;
        ctx.drawImage(img, sx, sy, sw, sh, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
      };

      window.peDownload = function () {
        const canvas = document.getElementById('peCanvas');
        if (!canvas || !peState.img) return;
        const a = document.createElement('a');
        a.download = `معدلة_${sanitizeZipName(peState.label)}.jpg`;
        a.href = canvas.toDataURL('image/jpeg', 0.92);
        a.click();
      };

      // V.44.7: Replace current photo inside editor from local device file
      window.peHandleReplaceFile = async function (input) {
        const file = input && input.files && input.files[0];
        if (!file) return;
        try {
          const newImg = await blobToImage(file);
          peState.img = newImg;
          peState.rot90 = 0;
          peState.flipX = false;
          peReset(false);
          peRender();
          if (typeof showToast === 'function') showToast('تم تحميل الصورة الجديدة للمعاينة — اضغط «💾 حفظ وتحديث الصورة» لاعتمادها ✓');
        } catch (err) {
          alert('تعذر قراءة الصورة المختارة: ' + (err?.message || err));
        } finally {
          input.value = '';
        }
      };

      window.peSaveToCloud = async function () {
        const canvas = document.getElementById('peCanvas');
        if (!canvas || !peState.img || !peState.path) return;
        const btn = document.getElementById('peSaveBtn');
        if (btn) { btn.disabled = true; btn.textContent = '⏳ جارٍ الحفظ...'; }
        try {
          const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.9));
          if (!blob) { alert('تعذر تجهيز الصورة المعدّلة.'); return; }
          const oldPath = peState.path;
          const lastSlash = oldPath.lastIndexOf('/');
          const dir = lastSlash >= 0 ? oldPath.slice(0, lastSlash) : '';
          const file = lastSlash >= 0 ? oldPath.slice(lastSlash + 1) : oldPath;
          const baseStem = file.replace(/_edited_\d+/g, '').replace(/\.[^.]+$/, '');
          const newPath = (dir ? dir + '/' : '') + `${baseStem}_edited_${Date.now()}.jpg`;

          // V.44.6: Upload as a NEW unique file (INSERT-only) to avoid Storage UPDATE RLS errors
          const { error } = await sb.storage.from('student-documents').upload(newPath, blob, { contentType: 'image/jpeg', upsert: false });
          if (error) { alert('تعذر حفظ الصورة: ' + error.message); return; }

          if (currentDetailAch) {
            const dbPatch = {};
            if (currentDetailAch.photo_4x6_url === oldPath) {
              dbPatch.photo_4x6_url = newPath;
            } else if (currentDetailAch.certificate_url === oldPath) {
              dbPatch.certificate_url = newPath;
            } else if (Array.isArray(currentDetailAch.event_photos) && currentDetailAch.event_photos.includes(oldPath)) {
              dbPatch.event_photos = currentDetailAch.event_photos.map(p => (p === oldPath ? newPath : p));
            }
            if (Object.keys(dbPatch).length) {
              const { error: dbErr } = await sb.from('student_achievements').update(dbPatch).eq('id', currentDetailAch.id);
              if (dbErr) { alert('تم رفع الصورة الجديدة لكن تعذر تحديث رابطها في السجل: ' + dbErr.message); return; }
              Object.assign(currentDetailAch, dbPatch);
              const idx = allAchievements.findIndex(x => x.id === currentDetailAch.id);
              if (idx >= 0) Object.assign(allAchievements[idx], dbPatch);
            }
          }

          // Best-effort cleanup of old file (ignore if delete policy is restricted)
          try { await sb.storage.from('student-documents').remove([oldPath]); } catch (_) {}

          // V.45.7: Auto-sync edited 4x6 portrait immediately to public Honor Roll if published
          if (currentDetailAch && currentDetailAch.photo_4x6_url === newPath && normalizeAchStatus(currentDetailAch.status) === 'تم النشر') {
            await syncHonorRollPublicPhoto(currentDetailAch, true);
          }

          peState.path = newPath;
          if (typeof showToast === 'function') showToast('تم حفظ وتحديث الصورة بنجاح ✓');
          closePhotoEditor();
          if (currentDetailAch) openAchDetailModal(currentDetailAch.id);
          const hrModal = document.getElementById('achHonorSettingsModal');
          if (hrModal && !hrModal.classList.contains('hidden') && typeof renderHonorProfileSettingsModal === 'function') {
            renderHonorProfileSettingsModal();
          }
        } catch (err) {
          alert('حدث خطأ أثناء حفظ الصورة: ' + (err?.message || err));
        } finally {
          if (btn) { btn.disabled = false; btn.textContent = '💾 حفظ وتحديث الصورة'; }
        }
      };

      window.saveAchFullEdit = async function (ev) {
        if (ev) ev.preventDefault();
        if (!currentDetailAch) return;
        const btn = document.getElementById('achSaveEditBtn');
        const champName = document.getElementById('achEdit_champ').value.trim();
        const studentName = document.getElementById('achEdit_name').value.trim();
        if (studentName.length < 3 || champName.length < 2) {
          alert('يرجى التأكد من إدخال اسم الطالب واسم البطولة بشكل صحيح.');
          return;
        }
        const payload = {
          student_name: studentName,
          national_id: document.getElementById('achEdit_nid').value.trim(),
          whatsapp: document.getElementById('achEdit_wa').value.trim(),
          grade: document.getElementById('achEdit_grade').value,
          stage: document.getElementById('achEdit_stage').value,
          section: document.getElementById('achEdit_section').value,
          championship_name: champName,
          championship_key: normalizeArabicKey(champName),
          category: document.getElementById('achEdit_category').value,
          level: document.getElementById('achEdit_level').value,
          rank_title: document.getElementById('achEdit_rank').value.trim(),
          achievement_date: document.getElementById('achEdit_date').value,
          organizer: document.getElementById('achEdit_organizer').value.trim(),
          details: document.getElementById('achEdit_details').value.trim(),
          admin_notes: document.getElementById('achEdit_notes').value.trim()
        };
        if (btn) { btn.disabled = true; btn.textContent = '⏳ جارٍ الحفظ...'; }
        try {
          const { error } = await sb.from('student_achievements')
            .update(payload)
            .eq('id', currentDetailAch.id);
          if (error) { alert('تعذر حفظ التعديلات: ' + error.message); return; }
          Object.assign(currentDetailAch, payload);
          document.getElementById('achDetName').textContent = payload.student_name;
          document.getElementById('achDetMeta').textContent = `${payload.grade} (${payload.section}) • كود: ${currentDetailAch.achievement_code}`;
          if (typeof showToast === 'function') showToast('تم حفظ تعديلات بيانات الطالب بنجاح ✓');
          await loadAchievementsAdmin();
          currentDetailAch = allAchievements.find(x => x.id === currentDetailAch.id) || currentDetailAch;
        } finally {
          if (btn) { btn.disabled = false; btn.textContent = '💾 حفظ تعديلات البيانات'; }
        }
      };

      window.updateAchStatus = async function (newStatus) {
        if (!currentDetailAch) return;
        const { error } = await sb.from('student_achievements')
          .update({ status: newStatus })
          .eq('id', currentDetailAch.id);
        if (error) { alert(error.message); return; }
        currentDetailAch.status = newStatus;
        highlightAchStatusButtons(newStatus);
        await syncHonorRollPublicPhoto(currentDetailAch, newStatus === 'تم النشر');
        if (typeof showToast === 'function') {
          showToast(newStatus === 'تم النشر' ? '🌟 تم النشر وإدراج الطالب في لوحة الشرف الإلكترونية ✓' : `تم تحديث الحالة إلى: ${newStatus} ✓`);
        }
        await loadAchievementsAdmin(false);
        currentDetailAch = allAchievements.find(x => x.id === currentDetailAch.id) || currentDetailAch;
      };

      window.deleteAchievementById = async function (id) {
        const target = allAchievements.find(x => x.id === id);
        if (!target) return;
        if (!confirm(`هل أنت متأكد من حذف إنجاز الطالب «${target.student_name}» وسجله وصوره نهائياً؟`)) return;
        const paths = [target.photo_4x6_url, target.certificate_url, ...(Array.isArray(target.event_photos) ? target.event_photos : [])].filter(Boolean);
        if (paths.length) {
          try { await sb.storage.from('student-documents').remove(paths); } catch (_) {}
        }
        try { await sb.storage.from('school-branding').remove([`honor-roll/${target.id}.jpg`]); } catch (_) {}
        const { error } = await sb.from('student_achievements').delete().eq('id', target.id);
        if (error) { alert('تعذر الحذف: ' + error.message); return; }
        if (typeof showToast === 'function') showToast('تم حذف سجل الطالب وصوره نهائياً ✓');
        if (currentDetailAch && currentDetailAch.id === target.id) closeAchDetailModal();
        await loadAchievementsAdmin();
        await refreshLiveCloudStorage(false);
      };

      window.deleteCurrentAchievement = async function () {
        if (!currentDetailAch) return;
        await deleteAchievementById(currentDetailAch.id);
      };

            // ================= V.41: SMART HELPERS (SINGLE-LINE AUTO-FIT, QUAD NAME, SPORT & MEDAL DETECTOR) =================
      function formatDisplayStudentName(fullName, mode = 'autofit') {
        const clean = String(fullName || '').trim().replace(/\s+/g, ' ');
        if (mode !== 'quad') return clean;
        const tokens = clean.split(' ');
        const compounds = new Set(['عبد', 'أبو', 'ابو', 'أبي', 'ابي', 'أبى', 'ابن', 'بنت', 'آل', 'ال', 'ذو', 'نور', 'سيف', 'صلاح', 'علاء', 'بهاء', 'عماد', 'حسام', 'جمال', 'شهاب', 'ضياء', 'تقي', 'محيي', 'فخر', 'زين', 'نصر']);
        const parts = [];
        for (let i = 0; i < tokens.length; i++) {
          if (compounds.has(tokens[i]) && i + 1 < tokens.length) {
            parts.push(tokens[i] + ' ' + tokens[i + 1]);
            i++;
          } else {
            parts.push(tokens[i]);
          }
          if (parts.length >= 4) break;
        }
        return parts.join(' ');
      }

      function drawSingleLineAutoFit(ctx, text, x, y, maxWidth, startSize, minSize = 22, weight = '900', family = 'Cairo, sans-serif') {
        let size = startSize;
        const str = String(text || '').trim();
        while (size > minSize) {
          ctx.font = `${weight} ${size}px ${family}`;
          if (ctx.measureText(str).width <= maxWidth) break;
          size -= 2;
        }
        ctx.font = `${weight} ${size}px ${family}`;
        ctx.fillText(str, x, y);
        return size;
      }

      function detectMedalSpec(rankTitle) {
        const r = String(rankTitle || '');
        if (r.includes('الأول') || r.includes('الاول') || r.includes('ذهبي') || r.includes('1')) {
          return { num: '1', label: 'Gold Medal (1st Place)', color: '#f59e0b', ring: '#fde047', text: '#78350f' };
        }
        if (r.includes('الثاني') || r.includes('الثانى') || r.includes('فضي') || r.includes('2')) {
          return { num: '2', label: 'Silver Medal (2nd Place)', color: '#cbd5e1', ring: '#f8fafc', text: '#1e293b' };
        }
        if (r.includes('الثالث') || r.includes('برونزي') || r.includes('3')) {
          return { num: '3', label: 'Bronze Medal (3rd Place)', color: '#d97706', ring: '#fdba74', text: '#451a03' };
        }
        return { num: '★', label: 'Golden Excellence Star Trophy', color: '#eab308', ring: '#fef08a', text: '#713f12' };
      }

      function getCleanSchoolNameOnly() {
        const raw = (typeof currentSettings !== 'undefined' && currentSettings?.school_name) ? currentSettings.school_name : 'مدارس فضل الحديثة';
        return String(raw).replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim() || 'مدارس فضل الحديثة';
      }

      function detectDisciplineVisuals(ach) {
        const hay = `${ach.championship_name || ''} ${ach.category || ''} ${ach.details || ''}`.toLowerCase();
        const isSports = ach.category === 'رياضي' || /كاراتيه|كارا|تايكوندو|جودو|كونغ|مصارع|ملاكم|سباح|جمباز|قدم|سلة|يد|طائر|تنس|اسكواش|شطرنج|رياض/.test(hay);

        if (isSports) {
          let silhouette = 'ظل رياضي أبيض/ذهبي ديناميكي لحركة رياضية حماسية';
          let prop = 'كأس بطولة ذهبي ثلاثي الأبعاد في أسفل اليسار';
          if (/كاراتيه|كارا|تايكوندو|جودو|كونغ|مصارع|ملاكم|قتال/.test(hay)) {
            silhouette = 'ظل أبيض/ذهبي حاد لحركة ركلة كاراتيه/فنون قتالية على الجانب الأيمن السفلي';
          } else if (/سباح|غطس|مائي/.test(hay)) {
            silhouette = 'ظل أبيض/ذهبي انسيابي لسبّاح وسط خطوط موجة ذهبية خفيفة';
          } else if (/جمباز/.test(hay)) {
            silhouette = 'ظل أبيض/ذهبي رشيق للاعب/ة جمباز في قفزة فنية';
          } else if (/شطرنج/.test(hay)) {
            silhouette = 'ظل أبيض/ذهبي أنيق لملك وحصان الشطرنج';
          } else if (/قدم|سلة|يد|طائر|تنس|اسكواش|كورة|كرة/.test(hay)) {
            silhouette = 'ظل رياضي أبيض/ذهبي ديناميكي للاعب مع كرة البطولة';
          }
          return {
            track: 'sports',
            palette: 'نفس هوية وتركيب ألوان قالب البطولات الفاخر: خلفية كحلية داكنة منقوشة في الجانب الأيمن، مع لافتات نبيتي عميق وكحلي بإطارات ذهبية لامعة، وأشرطة ذهبية وقرمزية منحنية تفصل بوضوح بين صورة البطل يساراً ولوحة النصوص يميناً',
            layoutStyle: 'قالب البطولات الرياضية الفاخر بانقسام قطري منحني: صورة البطل مضيئة وكاملة يساراً، الشعار الدائري أعلى اليسار، صورة الشهادة بإطار أبيض أسفل اليسار، كأس ذهبي 3D في الزاوية السفلية اليسرى، ولوحة التهنئة الفاخرة يميناً',
            silhouette,
            prop
          };
        }

        // Academic / Tech / Cultural / Religious / Art -> Light & Bright (White + Gold + Soft Pastel), Dark ONLY in Bottom Quarter
        let silhouette = 'رموز أكاديمية ذهبية ناعمة (نجوم، أغصان غار، كتاب مفتوح)';
        let prop = 'قبعة تخرج وكتب أكاديمية ثلاثية الأبعاد أنيقة أسفل اليسار';
        if (/تكنولوج|رقم|برمج|روبوت|حاسب|ذكاء|digital|coding|stem|robot/.test(hay) || ach.category === 'تكنولوجي') {
          silhouette = 'أيقونات تكنولوجية مضيئة ناعمة (لابتوب عصري بعلامة </>، شريحة AI ذهبية، وخطوط دوائر إلكترونية بيضاء خفيفة)';
          prop = 'لابتوب عصري ثلاثي الأبعاد مع شريحة AI وترس ذهبي أنيق أسفل اليمين وقبعة تخرج وكتب أسفل اليسار';
        } else if (ach.category === 'علمي' || /علم|رياضيات|فيزياء|كيمياء|توفاس|أولمبياد/.test(hay)) {
          silhouette = 'رموز علمية ذهبية وزرقاء ناعمة (مدار ذرة، أشكال هندسية، كتاب علمي مفتوح)';
          prop = 'قبعة تخرج وكتب ومجهر/كرة أرضية ذهبية ثلاثية الأبعاد أنيقة';
        } else if (ach.category === 'ديني' || /قرآن|قران|أزهر|ديني/.test(hay)) {
          silhouette = 'زخارف إسلامية هندسية ذهبية ناعمة على خلفية بيضاء عاجية مضيئة';
          prop = 'مصحف شريف وفانوس ذهبي أنيق بإضاءة دافئة';
        } else if (ach.category === 'فني' || /رسم|موسيق|مسرح|غناء|فن/.test(hay)) {
          silhouette = 'رموز فنية ذهبية ناعمة (باليتة ألوان، ريشة رسم، نوتات موسيقية)';
          prop = 'باليتة ألوان فنية وفرشاة بلمسات ذهبية أنيقة';
        }

        return {
          track: 'academic_light',
          palette: 'ألوان فاتحة ومشرقة وراقية في أغلب أجزاء التصميم (أبيض لؤلؤي، سماوي فاتح ناعم أو عاجي مضيء) متناغمة مع الذهبي اللامع والأبيض، ويقتصر اللون الغامق (كحلي ملكي داكن) على الربع الأسفل فقط (شريط الرعاية السفلي)',
          layoutStyle: 'تصميم مشرق وعصري للمسابقات الثقافية والعلمية والتكنولوجية بخلفيات فاتحة نظيفة وأشرطة ذهبية انسيابية، مع قصر اللون الغامق على الربع الأسفل فقط لإبراز تذييل الرعاية بالذهبي والأبيض',
          silhouette,
          prop
        };
      }

      function getPatronInfo() {
        const name = (typeof currentSettings !== 'undefined' && currentSettings?.patron_name)
          ? currentSettings.patron_name
          : 'الأستاذ الفاضل/ عادل فاروق خفاجي';
        const title = (typeof currentSettings !== 'undefined' && currentSettings?.patron_title)
          ? currentSettings.patron_title
          : 'المدير التنفيذي للمدارس';
        return { name, title };
      }

      function guessStudentGender(name) {
        const first = String(name || '').trim().split(/\s+/)[0] || '';
        const boys = new Set([
          'ياسين','حسين','أمين','امين','معين','متين','مروان','رمضان','عثمان','سليمان','ريان','سلطان','عدنان','حسان','عمر','بشار','نزار','منصور','تيمور','فهد','مهند','علاء','بهاء','ضياء','مصطفى','موسى','عيسى','يحيى','مرتضى','مجتبى','رضا','أسامة','اسامة','حمزة','حمزه','طلحة','عبادة','قتيبة','حذيفة','عكرمة','معاوية','هاني','رامي','فادي','سامي','شادي','مازن','يوسف','احمد','أحمد','محمد','محمود','ابراهيم','إبراهيم','خالد','علي','حسن','طارق','كريم','زياد','أدم','آدم','أدهم','ادهم','أنس','انس','اياد','إياد','باسل','تامر','جلال','حاتم','خليل','داود','رامز','سالم','سعيد','شريف','صلاح','عادل','عامر','عبدالله','عبدالرحمن','عصام','عماد','فارس','ماجد','نبيل','ناصر','وائل','وليد','ياسر'
        ]);
        if (boys.has(first)) return 'm';
        if (/ة$/.test(first)) return 'f';
        const girls = new Set([
          'يارا','سما','مها','علا','دينا','رنا','هنا','تقى','منى','ندى','ليلى','سلمى','نجوى','دنيا','مريم','ملك','جنى','فرح','مرح','نور','ريتاج','مارينا','وعد','عهد','حبيبة','ياسمين','آية','ايه','ميار','سارة','ساره','لجين','كنزي','حنين','رودينا','جودي','فاطمة','فاطمه','زينب','خديجة','عائشة','إسراء','اسراء','أسماء','اسماء','آلاء','الاء','منار','مي','هبة','هبه','منة','منه','دعاء','شيماء','ولاء','صفاء','وفاء','ريم','ندين','نادين','أروى','اروى','بسمة','تسنيم','تالا','جويرية','حور','حلا','خليدة','داليا','رانيا','رحمة','رغد','رقية','روان','رهف','زينة','سجدة','سهيلة','شذى','شهد','عبير','غادة','فريدة','كارما','كارين','كندة','لارا','لينا','مايا','مروة','مكة','مليكة','منةالله','ناهد','نرمين','نغم','نهى','نورهان','نيرة','هاجر','هدير','هالة','يمنى','إيمان','ايمان','بيان','أفنان','افنان','أريج','اريج','ابتسام','أحلام','احلام','أمل','امل','إنجي','انجي','سهام','إلهام','الهام','جيهان','شيرين','نسرين','سابين','نورين','تولين','إيلين','ايلين','دارين','سيلين','ميرام','مرام','سمر','قمر','شمس','بدور','غدير','سوزان','نيفين','شريهان','جومانة','جمانة'
        ]);
        return girls.has(first) ? 'f' : 'm';
      }

      // ================= ⭐ STAR OF THE MONTH & 🔍 SIMILAR CHAMPIONSHIP QUALITY ALERT =================
      window.toggleAchFeatured = async function (id) {
        const a = allAchievements.find(x => x.id === id);
        if (!a) return;
        const nextVal = !Boolean(a.is_featured);
        const { error } = await sb.from('student_achievements').update({ is_featured: nextVal }).eq('id', id);
        if (error) { alert('تأكد من تشغيل ملف supabase_v41_upgrade.sql أولاً: ' + error.message); return; }
        a.is_featured = nextVal;
        if (typeof showToast === 'function') {
          showToast(nextVal ? `⭐ تم تمييز «${a.student_name}» كنجم الشهر في لوحة الشرف` : `تم إلغاء تمييز «${a.student_name}»`);
        }
        renderAchievementsTable();
        if (currentDetailAch && currentDetailAch.id === id) openAchDetailModal(id);
      };

      window.toggleCurrentAchFeatured = function () {
        if (currentDetailAch) window.toggleAchFeatured(currentDetailAch.id);
      };

      // V.45.6: Smarter similar-championship detector (blocks mismatched numbers/levels/ages + ignore persistence)
      const IGNORED_CHAMP_PAIRS_KEY = 'fadl_ignored_champ_pairs';
      function getIgnoredChampPairs() {
        try {
          const raw = localStorage.getItem(IGNORED_CHAMP_PAIRS_KEY);
          const arr = raw ? JSON.parse(raw) : [];
          return new Set(Array.isArray(arr) ? arr : []);
        } catch (_) { return new Set(); }
      }
      function makeChampPairKey(a, b) {
        return [String(a || '').trim(), String(b || '').trim()].sort().join('|||');
      }
      function extractChampDigitsKey(str) {
        const arabicNums = '٠١٢٣٤٥٦٧٨٩';
        const ascii = String(str || '').replace(/[٠-٩]/g, d => String(arabicNums.indexOf(d)));
        const nums = ascii.match(/\d+/g) || [];
        return nums.sort().join(',');
      }
      function diceSimilarity(a, b) {
        if (a === b) return 1;
        if (a.length < 2 || b.length < 2) return 0;
        const bigrams = new Map();
        for (let i = 0; i < a.length - 1; i++) {
          const bg = a.slice(i, i + 2);
          bigrams.set(bg, (bigrams.get(bg) || 0) + 1);
        }
        let hits = 0;
        for (let i = 0; i < b.length - 1; i++) {
          const bg = b.slice(i, i + 2);
          const cnt = bigrams.get(bg) || 0;
          if (cnt > 0) { hits++; bigrams.set(bg, cnt - 1); }
        }
        return (2 * hits) / ((a.length - 1) + (b.length - 1));
      }

      window.ignoreSimilarChampPair = function (source, target) {
        const set = getIgnoredChampPairs();
        set.add(makeChampPairKey(source, target));
        try { localStorage.setItem(IGNORED_CHAMP_PAIRS_KEY, JSON.stringify(Array.from(set))); } catch (_) {}
        detectSimilarChampionships();
      };

      function detectSimilarChampionships() {
        const banner = document.getElementById('achQualityBanner');
        const listEl = document.getElementById('achQualityList');
        if (!banner || !listEl) return;
        const ignored = getIgnoredChampPairs();
        const counts = {};
        allAchievements.forEach(a => {
          const n = (a.championship_name || '').trim();
          if (n) counts[n] = (counts[n] || 0) + 1;
        });
        const names = Object.keys(counts);
        const pairs = [];
        for (let i = 0; i < names.length; i++) {
          for (let j = i + 1; j < names.length; j++) {
            if (ignored.has(makeChampPairKey(names[i], names[j]))) continue;
            // Never suggest merging names with different numbers, years, levels, or age groups
            if (extractChampDigitsKey(names[i]) !== extractChampDigitsKey(names[j])) continue;
            const k1 = normalizeArabicKey(names[i]);
            const k2 = normalizeArabicKey(names[j]);
            if (k1.length < 4 || k2.length < 4) continue;
            const lenRatio = Math.min(k1.length, k2.length) / Math.max(k1.length, k2.length);
            const sim = diceSimilarity(k1, k2);
            const isNearMatch = (k1 === k2) || (lenRatio >= 0.78 && sim >= 0.86);
            if (isNearMatch) {
              const target = counts[names[i]] >= counts[names[j]] ? names[i] : names[j];
              const source = target === names[i] ? names[j] : names[i];
              pairs.push({ source, target });
            }
          }
        }
        if (!pairs.length) {
          banner.classList.add('hidden');
          return;
        }
        listEl.innerHTML = pairs.slice(0, 5).map(p => {
          const escS = escapeHtml(p.source).replace(/'/g, "\\'");
          const escT = escapeHtml(p.target).replace(/'/g, "\\'");
          return `
          <div class="inline-flex flex-wrap items-center gap-2 rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 px-3 py-1.5">
            <span class="font-bold text-slate-700 dark:text-slate-200">«${escapeHtml(p.source)}» ≈ «${escapeHtml(p.target)}»</span>
            <button type="button" onclick="mergeSimilarChampionships('${escS}', '${escT}')" class="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-[11px]">توحيد باسم «${escapeHtml(p.target)}»</button>
            <button type="button" onclick="ignoreSimilarChampPair('${escS}', '${escT}')" title="تجاهل هذا الاقتراح" class="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-[11px]">✕ تجاهل</button>
          </div>`;
        }).join('');
        banner.classList.remove('hidden');
      }

      window.mergeSimilarChampionships = async function (fromName, toName) {
        if (!confirm(`هل تريد توحيد جميع السجلات المسجلة باسم «${fromName}» لتصبح «${toName}»؟`)) return;
        const newKey = normalizeArabicKey(toName);
        const { error } = await sb.from('student_achievements')
          .update({ championship_name: toName, championship_key: newKey })
          .eq('championship_name', fromName);
        if (error) { alert(error.message); return; }
        if (typeof showToast === 'function') showToast(`تم توحيد البطولة باسم «${toName}» بنجاح ✓`);
        await loadAchievementsAdmin(false);
      };

      // ================= V.41: SQUARE 1:1 POSTER STUDIO + GEMINI (NANO BANANA) LAUNCHER =================
      let posterAchTarget = null;
      let posterPortraitImg = null;
      let posterLogoImg = null;
      let posterCertImg = null;

      function blobToImage(blob) {
        return new Promise((resolve) => {
          if (!blob) return resolve(null);
          const url = URL.createObjectURL(blob);
          const img = new Image();
          img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
          img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
          img.src = url;
        });
      }

      async function urlToImageSafe(url) {
        if (!url) return null;
        try {
          const resp = await fetch(url, { mode: 'cors' });
          if (!resp.ok) return null;
          const blob = await resp.blob();
          return await blobToImage(blob);
        } catch (_) {
          return null;
        }
      }

      function buildFacebookCaption(a) {
        const schoolName = (typeof currentSettings !== 'undefined' && currentSettings?.school_name) ? currentSettings.school_name : 'مدارسنا';
        const patron = getPatronInfo();
        const isF = (document.getElementById('achPosterGender')?.value || 'm') === 'f';
        const heroWord = isF ? 'للبطلة' : 'للبطل';
        const gotWord = isF ? 'حصولها' : 'حصوله';
        const wishWord = isF ? 'لبطلتنا' : 'لبطلنا';
        const nameMode = document.getElementById('achPosterNameMode')?.value || 'autofit';
        const dispName = formatDisplayStudentName(a.student_name, nameMode);
        return `🏆✨ تهنئة وفخر من ${schoolName} ✨🏆\n\nتتقدم إدارة المدرسة بخالص التهنئة ${heroWord}:\n🌟 ${dispName}\n📚 الصف: ${a.grade} (${a.section})\n\nبمناسبة ${gotWord} على:\n🥇 ${a.rank_title}\n🏆 في: ${a.championship_name}${a.organizer ? ` (${a.organizer})` : ''}\n🌍 المستوى: ${a.level} — ${a.category}\n\nنتمنى ${wishWord} دوام التفوق والنجاح والتميّز دائماً! 🎉👏\n\n🎖️ تحت رعاية:\n${patron.name}\n${patron.title}\n\n#أبطال_المدرسة #تفوق_وإنجاز #لوحة_الشرف`;
      }

      function getCategoryFieldPhrase(category) {
        const map = {
          'تكنولوجي': 'في مجال التكنولوجيا والابتكار الرقمي',
          'علمي': 'في مجال التفوق العلمي والبحثي',
          'رياضي': 'في المجال الرياضي والبطولات',
          'ثقافي': 'في المجال الثقافي والأدبي',
          'فني': 'في المجال الفني والإبداعي',
          'ديني': 'في مجال القرآن الكريم والعلوم الدينية'
        };
        return map[category] || 'في مجال التفوق والتميّز الطلابي';
      }

      function buildGeminiNanoBananaPrompt(a) {
        const schoolName = getCleanSchoolNameOnly();
        const patron = getPatronInfo();
        const isF = (document.getElementById('achPosterGender')?.value || 'm') === 'f';
        const nameMode = document.getElementById('achPosterNameMode')?.value || 'autofit';
        const dispName = formatDisplayStudentName(a.student_name, nameMode);
        const medal = detectMedalSpec(a.rank_title);
        const vis = detectDisciplineVisuals(a);
        const fieldPhrase = getCategoryFieldPhrase(a.category);

        const genderRef = isF ? 'طالبة (مؤنث: للبطلة / للطالبة المتفوقة — حصولها / إتمامها / تميّزها)' : 'طالب (مذكر: للبطل / للطالب المتفوق — حصوله / إتمامه / تميّزه)';

        return `صمّم بوستر تهنئة مدرسي فاخر ومشرق بمقاس مربع تماماً (1:1)، بتوزيع احترافي واضح وهوية بصرية موحّدة وفخمة:

1) توزيع العناصر (قاعدة أساسية في كل التصاميم):
- **صورة الطالب/ة على الجانب الأيمن (Right Side):** اجعل صورة الطالب/ة المرفقة **كبيرة وواضحة وبارزة جداً** تملأ الجانب الأيمن بإضاءة استوديو مشرقة، مع الحفاظ التام والدقيق بنسبة 100% على ملامح الوجه الحقيقية دون أي تعديل أو تحريف.
- **النصوص ولافتات التهنئة على الجانب الأيسر (Left Side):** رتّب جميع النصوص واللافتات والأشرطة الذهبية بوضوح وتناسق كامل على الجانب الأيسر.
- **شعار المدرسة والشهادة:** ضع شعار المدرسة الدائري المرفق بوضوح في الزاوية العلوية اليسرى أو اليمنى داخل إطار ذهبي أنيق، وأظهر صورة الشهادة المرفقة بوضوح (بيد الطالب/ة أو داخل إطار أبيض أنيق متناسق دون أن تغطي الوجه).

2) الألوان الموحّدة والرموز المتنوعة حسب الحدث:
- **الخلفية الرئيسية (أغلب التصميم — الثلاثة أرباع العلوية):** درجات **الأبيض اللؤلؤي أو الكريمي/العاجي الفاتح المشرق** مع **اللون الذهبي اللامع** (أشرطة ذهبية منحنية، إطارات مذهّبة، وأغصان غار ذهبية).
- **اللون الملكي الغامق (في الربع الأسفل فقط):** أي لون ملكي غامق (مثل الكحلي الملكي أو النبيتي الملكي أو الزمردي الملكي) يُستخدم **في الربع الأسفل فقط من الصورة** (شريط الرعاية السفلي المنحني) لإبراز تذييل الرعاية بالذهبي والأبيض، مع بقاء الخلفية العلوية والوسطى فاتحة (أبيض/كريمي وذهبي).
- **رموز ورسومات تناسب الحدث:** أضف لمسة فنية راقية متناسقة مع نوع البطولة/المسابقة: ${vis.silhouette}، ومع (${vis.prop}).

3) القراءة المرنة لسبب التكريم من الشهادة المرفقة (خطوة أساسية قبل التصميم):
- اقرأ الشهادة المرفقة بدقة واستخرج منها **سبب التكريم الحقيقي وتفاصيله الدقيقة** (نوع المبادرة أو البطولة، المركز، المستوى أو الدفعة أو الفئة العمرية/التخصص كما هو مكتوب على الشهادة).
- صُغ عبارات التهنئة بمرونة كاملة لتطابق ما في الشهادة مع مراعاة جنس الطالب: (${genderRef}):
  • لشهادات إتمام المبادرات/البرمجة/الدورات: «بخالص التهنئة للطالب المتفوق / للطالبة المتفوقة» ← «بمناسبة إتمامه/إتمامها بنجاح» ثم اسم المبادرة والمستوى/الدفعة من الشهادة.
  • للبطولات الرياضية بمركز محدد: «بخالص التهنئة للبطل / للبطلة» ← «بمناسبة حصوله/حصولها على [المركز من الشهادة]» مع أيقونة 3D بارزة للمركز (${medal.label}) ثم اسم البطولة والفئة/التخصص من الشهادة.
  • لشهادات التقدير أو التميّز العام: صياغة مناسبة مثل «بمناسبة تميّزه/تميّزها في ...» بحسب نص الشهادة.
- بيانات مساعدة من السجل للتأكيد فقط:
  • البطولة/المبادرة: «${a.championship_name}» | المركز/التقدير: «${a.rank_title}» (مستوى: ${a.level})${a.organizer ? ` — ${a.organizer}` : ''}${a.details ? ` | تفاصيل: «${a.details}»` : ''}

4) التسلسل النصي على الجانب الأيسر (بخط عربي عريض وواضح جداً وتباين عالٍ بدون أي أخطاء إملائية):
- أعلى التصميم: «${schoolName}» فقط.
- لافتة مزخرفة بأغصان غار ذهبية بخط 3D ذهبي بارز: «تهنئة»
- سطر قصير تحتها: «تتقدم»
- لافتة أنيقة بإطار ذهبي: «${schoolName}»
- سطر الصفة المناسب للشهادة («بخالص التهنئة للبطل/للبطلة» أو «للطالب المتفوق/للطالبة المتفوقة»).
- لوحة بارزة بإطار ذهبي (اسم الطالب في سطر واحد فقط دون تقسيمه على سطرين): «${dispName}»
- سطر سبب التكريم المستخرج من الشهادة (مثل «بمناسبة حصوله/ها على ...» أو «بمناسبة إتمامه/ها بنجاح»).
- شريط ذهبي عريض (Golden Ribbon): المركز أو اسم البطولة/المسابقة كما في الشهادة، وأسفله تفاصيل المستوى/الفئة المستخرجة من الشهادة.
- كبسولة أنيقة بإطار ذهبي: «${fieldPhrase}» (الصف: ${a.grade} — ${a.section}).
- في الربع الأسفل الغامق (شريط الرعاية الملكي المنحني):
  لافتة ذهبية: «تحت رعاية»
  تحتها بالأبيض العريض: «${patron.name}»
  تحتها بالذهبي: «${patron.title}»
  تحتها شريط ذهبي بأغصان غار: «${schoolName}».

5) ممنوعات صارمة:
- ممنوع تماماً كتابة «جمهورية مصر العربية» أو «العلاقات العامة والإعلام» أو اسم أي إدارة تعليمية.
- اكتفِ فقط باسم المدرسة «${schoolName}» والنصوص المذكورة أعلاه دون إضافة أي عبارات زائدة.`;
      }

      window.openAchPosterStudio = async function (idParam) {
        const a = idParam ? allAchievements.find(x => x.id === idParam) : currentDetailAch;
        if (!a) return;
        posterAchTarget = a;
        currentDetailAch = a;
        currentPosterTheme = 'crimson_gold';

        const gSel = document.getElementById('achPosterGender');
        if (gSel) gSel.value = guessStudentGender(a.student_name);

        document.getElementById('achPosterModal').classList.remove('hidden');
        document.getElementById('achPosterStatus').textContent = '⏳ جارٍ تجهيز البوستر المربع (1080×1080)...';
        document.getElementById('achPosterCaption').value = buildFacebookCaption(a);

        posterPortraitImg = null;
        if (a.photo_4x6_url) {
          const pBlob = await fetchStorageBlob('student-documents', a.photo_4x6_url);
          posterPortraitImg = await blobToImage(pBlob);
        }
        posterCertImg = null;
        if (a.certificate_url) {
          const cBlob = await fetchStorageBlob('student-documents', a.certificate_url);
          posterCertImg = await blobToImage(cBlob);
        }
        const logoUrl = (typeof currentSettings !== 'undefined' && currentSettings?.right_logo_url) ? currentSettings.right_logo_url : '';
        posterLogoImg = logoUrl ? await urlToImageSafe(logoUrl) : null;

        populateCpDefaultTexts(a);
        setPosterTheme('crimson_gold');
        await initCustomPosterStudio(true);
      };

      window.onUnifiedGenderChange = function () {
        if (posterAchTarget) {
          const cap = document.getElementById('achPosterCaption');
          if (cap) cap.value = buildFacebookCaption(posterAchTarget);
        }
        renderCustomPosterCanvas();
      };

      window.onPosterOptionChange = function () {
        if (!posterAchTarget) return;
        document.getElementById('achPosterCaption').value = buildFacebookCaption(posterAchTarget);
        renderAchPosterCanvas();
      };

      window.closeAchPosterStudio = function () {
        document.getElementById('achPosterModal').classList.add('hidden');
      };

      window.setPosterTheme = function (theme) {
        currentPosterTheme = theme;
        ['crimson_gold', 'royal', 'emerald'].forEach(t => {
          const b = document.getElementById('pTheme_' + t);
          if (!b) return;
          b.classList.toggle('border-amber-500', t === theme);
          b.classList.toggle('border-slate-200', t !== theme);
        });
        renderAchPosterCanvas();
      };

      window.copyGeminiPromptOnly = async function () {
        if (!posterAchTarget) return;
        const promptTxt = buildGeminiNanoBananaPrompt(posterAchTarget);
        try {
          await navigator.clipboard.writeText(promptTxt);
          if (typeof showToast === 'function') showToast('✨ تم نسخ برومبت Gemini (Nano Banana) بنجاح ✓');
        } catch (_) {
          prompt('انسخ البرومبت:', promptTxt);
        }
      };

      // V.44.6: Reverted to V.44.3 direct download behavior (copy prompt + direct downloads + open Gemini)
      window.launchGeminiNanoBanana = async function () {
        if (!posterAchTarget) return;
        const a = posterAchTarget;
        const promptTxt = buildGeminiNanoBananaPrompt(a);
        try { await navigator.clipboard.writeText(promptTxt); } catch (_) {}

        const base = sanitizeZipName(a.student_name);
        const dl = (blob, name) => {
          const u = URL.createObjectURL(blob);
          const lnk = document.createElement('a');
          lnk.href = u; lnk.download = name; lnk.click();
          setTimeout(() => URL.revokeObjectURL(u), 3000);
        };

        let count = 0;
        if (a.photo_4x6_url) {
          const b1 = await fetchStorageBlob('student-documents', a.photo_4x6_url);
          if (b1) { dl(b1, `01_صورة_${base}.jpg`); count++; }
        }
        if (a.certificate_url) {
          const b2 = await fetchStorageBlob('student-documents', a.certificate_url);
          if (b2) { dl(b2, `02_شهادة_${base}.jpg`); count++; }
        }
        const logoUrl = (typeof currentSettings !== 'undefined' && currentSettings?.right_logo_url) ? currentSettings.right_logo_url : '';
        if (logoUrl) {
          try {
            const resp = await fetch(logoUrl, { mode: 'cors' });
            if (resp.ok) { dl(await resp.blob(), '03_شعار_المدرسة.png'); count++; }
          } catch (_) {}
        }

        if (typeof showToast === 'function') {
          showToast(count ? `تم نسخ البرومبت + تنزيل ${count} ملف + فتح Gemini ✓` : 'تم نسخ البرومبت + فتح Gemini ✓');
        }
        window.open('https://gemini.google.com/app', '_blank', 'noopener');
      };

        // V.44.0: Luxury vector plaques, 3D ribbons & stepped Islamic gold-bordered cartouches (watermark-free)
        const CP_CARTOUCHE_PALETTES = {
          cartouche_purple:  ['#5b0a7a', '#3a0452', '#220233'],
          cartouche_magenta: ['#c2186e', '#9c0d53', '#6b0737'],
          cartouche_sky:     ['#38bdf8', '#0284c7', '#0369a1'],
          cartouche_green:   ['#15803d', '#0f5e2c', '#063d1b'],
          cartouche_crimson: ['#b91c1c', '#881337', '#4c0519'],
          cartouche_navy:    ['#1d4ed8', '#0c3163', '#04142b'],
          cartouche_black:   ['#334155', '#1e293b', '#020617']
        };

        function traceIslamicCartouchePath(ctx, x, y, w, h) {
          const stepX = Math.min(28, h * 0.34);
          const stepY = Math.min(16, h * 0.22);
          const tip = Math.min(34, h * 0.42);
          const cy = y + h / 2;
          const rX = x + w;
          const bY = y + h;

          ctx.beginPath();
          ctx.moveTo(x + stepX, y);
          ctx.lineTo(rX - stepX, y);
          // Top-right stair step + scalloped tip
          ctx.lineTo(rX - stepX, y + stepY * 0.65);
          ctx.lineTo(rX - stepX * 0.32, y + stepY * 0.65);
          ctx.lineTo(rX - stepX * 0.32, y + stepY * 1.35);
          ctx.quadraticCurveTo(rX + tip * 0.55, y + h * 0.32, rX + tip, cy);
          ctx.quadraticCurveTo(rX + tip * 0.55, bY - h * 0.32, rX - stepX * 0.32, bY - stepY * 1.35);
          ctx.lineTo(rX - stepX * 0.32, bY - stepY * 0.65);
          ctx.lineTo(rX - stepX, bY - stepY * 0.65);
          ctx.lineTo(rX - stepX, bY);
          // Bottom edge
          ctx.lineTo(x + stepX, bY);
          // Bottom-left stair step + scalloped tip
          ctx.lineTo(x + stepX, bY - stepY * 0.65);
          ctx.lineTo(x + stepX * 0.32, bY - stepY * 0.65);
          ctx.lineTo(x + stepX * 0.32, bY - stepY * 1.35);
          ctx.quadraticCurveTo(x - tip * 0.55, bY - h * 0.32, x - tip, cy);
          ctx.quadraticCurveTo(x - tip * 0.55, y + h * 0.32, x + stepX * 0.32, y + stepY * 1.35);
          ctx.lineTo(x + stepX * 0.32, y + stepY * 0.65);
          ctx.lineTo(x + stepX, y + stepY * 0.65);
          ctx.closePath();
        }

        function drawCpTextPlaque(ctx, style, cx, cy, tw, size, maxPx, padY, customHeight, customFillColor) {
          if (!style || style === 'none') return { w: tw, h: customHeight || size };
          const isCartouche = style.startsWith('cartouche_');
          const pw = Math.min(maxPx + (isCartouche ? 82 : 58), Math.max(tw + (isCartouche ? 96 : 66), 210));
          const baseH = customHeight || size;
          const ph = Math.max(baseH + (padY || 22) * 1.35, isCartouche ? 66 : 56);
          const x = cx - pw / 2;
          const y = cy - ph / 2;

          ctx.save();
          ctx.shadowColor = 'rgba(15, 23, 42, 0.36)';
          ctx.shadowBlur = 14;
          ctx.shadowOffsetY = 6;

          const makeGold = (x1, y1, x2, y2) => {
            const g = ctx.createLinearGradient(x1, y1, x2, y2);
            g.addColorStop(0, '#9a6b16');
            g.addColorStop(0.25, '#f6d87b');
            g.addColorStop(0.5, '#fff4bf');
            g.addColorStop(0.75, '#d4a135');
            g.addColorStop(1, '#85580f');
            return g;
          };

          if (isCartouche) {
            const pal = CP_CARTOUCHE_PALETTES[style] || CP_CARTOUCHE_PALETTES.cartouche_purple;
            const gold = makeGold(x - 20, y, x + pw + 20, y + ph);
            // Outer filled body
            traceIslamicCartouchePath(ctx, x, y, pw, ph);
            if (customFillColor) {
              ctx.fillStyle = customFillColor;
            } else {
              const rg = ctx.createRadialGradient(cx, cy, ph * 0.1, cx, cy, pw * 0.58);
              rg.addColorStop(0, pal[0]);
              rg.addColorStop(0.6, pal[1]);
              rg.addColorStop(1, pal[2]);
              ctx.fillStyle = rg;
            }
            ctx.fill();

            // Subtle top glass sheen
            ctx.shadowColor = 'transparent';
            ctx.save();
            traceIslamicCartouchePath(ctx, x, y, pw, ph);
            ctx.clip();
            const sheen = ctx.createLinearGradient(x, y, x, y + ph * 0.55);
            sheen.addColorStop(0, 'rgba(255,255,255,0.22)');
            sheen.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = sheen;
            ctx.fillRect(x - 40, y, pw + 80, ph * 0.55);
            ctx.restore();

            // Outer gold metallic border
            traceIslamicCartouchePath(ctx, x + 5, y + 5, pw - 10, ph - 10);
            ctx.strokeStyle = gold;
            ctx.lineWidth = 4.2;
            ctx.stroke();

            // Inner delicate highlight line
            traceIslamicCartouchePath(ctx, x + 11, y + 10, pw - 22, ph - 20);
            ctx.strokeStyle = 'rgba(255, 244, 191, 0.42)';
            ctx.lineWidth = 1.4;
            ctx.stroke();
          } else if (style === 'gold_ribbon') {
            const tailW = 46, tailDrop = 14;
            ctx.fillStyle = '#8b6214';
            ctx.beginPath();
            ctx.moveTo(x + 12, y + tailDrop);
            ctx.lineTo(x - tailW, y + tailDrop);
            ctx.lineTo(x - tailW + 20, y + tailDrop + ph / 2);
            ctx.lineTo(x - tailW, y + tailDrop + ph);
            ctx.lineTo(x + 12, y + tailDrop + ph);
            ctx.closePath();
            ctx.fill();

            ctx.beginPath();
            ctx.moveTo(x + pw - 12, y + tailDrop);
            ctx.lineTo(x + pw + tailW, y + tailDrop);
            ctx.lineTo(x + pw + tailW - 20, y + tailDrop + ph / 2);
            ctx.lineTo(x + pw + tailW, y + tailDrop + ph);
            ctx.lineTo(x + pw - 12, y + tailDrop + ph);
            ctx.closePath();
            ctx.fill();

            if (customFillColor) {
              ctx.fillStyle = customFillColor;
            } else {
              const rg = ctx.createLinearGradient(x, y, x, y + ph);
              rg.addColorStop(0, '#f3d473');
              rg.addColorStop(0.28, '#fff2b2');
              rg.addColorStop(0.58, '#dfb24a');
              rg.addColorStop(1, '#9c7118');
              ctx.fillStyle = rg;
            }
            ctx.strokeStyle = '#82580e';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.roundRect(x, y, pw, ph, 10);
            ctx.fill();
            ctx.stroke();

            ctx.shadowColor = 'transparent';
            ctx.strokeStyle = 'rgba(255,255,255,0.65)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(x + 14, y + 6);
            ctx.lineTo(x + pw - 14, y + 6);
            ctx.stroke();
          } else if (style === 'crimson_royal') {
            const gold = makeGold(x, y, x + pw, y + ph);
            const tip = 24;
            ctx.fillStyle = gold;
            ctx.beginPath();
            ctx.moveTo(x - tip, cy);
            ctx.lineTo(x + 12, y - 4);
            ctx.lineTo(x + pw - 12, y - 4);
            ctx.lineTo(x + pw + tip, cy);
            ctx.lineTo(x + pw - 12, y + ph + 4);
            ctx.lineTo(x + 12, y + ph + 4);
            ctx.closePath();
            ctx.fill();

            ctx.shadowColor = 'transparent';
            ctx.fillStyle = gold;
            ctx.beginPath(); ctx.arc(x - 10, cy, 13, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.arc(x + pw + 10, cy, 13, 0, Math.PI * 2); ctx.fill();

            if (customFillColor) {
              ctx.fillStyle = customFillColor;
            } else {
              const bg = ctx.createLinearGradient(x, y, x, y + ph);
              bg.addColorStop(0, '#6a061c');
              bg.addColorStop(0.5, '#8f0a25');
              bg.addColorStop(1, '#4c0211');
              ctx.fillStyle = bg;
            }
            ctx.strokeStyle = gold;
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.roundRect(x + 4, y + 3, pw - 8, ph - 6, 18);
            ctx.fill();
            ctx.stroke();

            ctx.strokeStyle = 'rgba(254, 240, 138, 0.55)';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.roundRect(x + 12, y + 10, pw - 24, ph - 20, 12);
            ctx.stroke();
          } else if (style === 'navy_gold_pill' || style === 'emerald_gold_pill') {
            const gold = makeGold(x, y, x + pw, y + ph);
            ctx.fillStyle = gold;
            ctx.beginPath(); ctx.arc(x, cy, 15, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.arc(x + pw, cy, 15, 0, Math.PI * 2); ctx.fill();

            if (customFillColor) {
              ctx.fillStyle = customFillColor;
            } else {
              const bg = ctx.createLinearGradient(x, y, x, y + ph);
              if (style === 'emerald_gold_pill') {
                bg.addColorStop(0, '#065f46'); bg.addColorStop(0.5, '#047857'); bg.addColorStop(1, '#022c22');
              } else {
                bg.addColorStop(0, '#072247'); bg.addColorStop(0.5, '#0c3163'); bg.addColorStop(1, '#04142b');
              }
              ctx.fillStyle = bg;
            }
            ctx.strokeStyle = gold;
            ctx.lineWidth = 4.5;
            ctx.beginPath();
            ctx.roundRect(x, y, pw, ph, Math.min(ph / 2, 48));
            ctx.fill();
            ctx.stroke();
          } else if (style === 'navy_sleek') {
            if (customFillColor) {
              ctx.fillStyle = customFillColor;
            } else {
              const bg = ctx.createLinearGradient(x, y, x, y + ph);
              bg.addColorStop(0, '#072145'); bg.addColorStop(1, '#031226');
              ctx.fillStyle = bg;
            }
            ctx.strokeStyle = makeGold(x, y, x + pw, y);
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.roundRect(x, y, pw, ph, Math.min(ph / 2, 42));
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
          return { w: pw + (isCartouche ? 40 : 0), h: ph };
        }

      window.renderAchPosterCanvas = async function () {
        if (!posterAchTarget) return;
        const a = posterAchTarget;
        const canvas = document.getElementById('achPosterCanvas');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const W = 1080, H = 1080;

        const themes = {
          crimson_gold: { bg1: '#0b1324', bg2: '#151e34', bg3: '#2a0a14', accent: '#f59e0b', plaque: '#6b0f1a', plaqueBorder: '#fbbf24', text: '#ffffff', sub: '#e2e8f0', footer1: '#4c0519', footer2: '#881337' },
          royal: { bg1: '#071326', bg2: '#102a4e', bg3: '#0c3547', accent: '#f59e0b', plaque: '#1e3a5f', plaqueBorder: '#fbbf24', text: '#ffffff', sub: '#cbd5e1', footer1: '#0f172a', footer2: '#1e293b' },
          emerald: { bg1: '#04241e', bg2: '#094338', bg3: '#07221d', accent: '#fbbf24', plaque: '#065f46', plaqueBorder: '#fcd34d', text: '#ffffff', sub: '#d1fae5', footer1: '#022c22', footer2: '#064e3b' }
        };
        const th = themes[currentPosterTheme] || themes.crimson_gold;

        // 1. Background
        const bg = ctx.createLinearGradient(0, 0, W, H);
        bg.addColorStop(0, th.bg1);
        bg.addColorStop(0.55, th.bg2);
        bg.addColorStop(1, th.bg3);
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);

        // Soft golden spotlight behind portrait
        const glow = ctx.createRadialGradient(270, 410, 30, 270, 410, 320);
        glow.addColorStop(0, 'rgba(245,158,11,0.28)');
        glow.addColorStop(1, 'rgba(245,158,11,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, W, H);

        // 2. Luxury Outer Gold Border
        ctx.strokeStyle = th.accent;
        ctx.lineWidth = 7;
        ctx.strokeRect(22, 22, W - 44, H - 44);
        ctx.lineWidth = 2;
        ctx.strokeRect(34, 34, W - 68, H - 68);

        // 3. Left Zone: Framed Student Portrait + School Logo + Mini Certificate Inset
        // Student Portrait Card
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(62, 130, 390, 510, 34);
        ctx.fillStyle = '#1e293b';
        ctx.fill();
        ctx.clip();
        if (posterPortraitImg) {
          const iw = posterPortraitImg.width, ih = posterPortraitImg.height;
          const sc = Math.max(390 / iw, 510 / ih);
          const dw = iw * sc, dh = ih * sc;
          ctx.drawImage(posterPortraitImg, 62 + (390 - dw) / 2, 130, dw, dh);
        } else {
          ctx.fillStyle = '#f59e0b';
          ctx.textAlign = 'center';
          ctx.font = '900 130px Cairo, sans-serif';
          ctx.fillText('🏆', 257, 420);
        }
        ctx.restore();
        ctx.strokeStyle = th.accent;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.roundRect(62, 130, 390, 510, 34);
        ctx.stroke();

        // Top-Left School Logo in Gold Ring
        if (posterLogoImg) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(112, 112, 62, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
          ctx.clip();
          ctx.drawImage(posterLogoImg, 56, 56, 112, 112);
          ctx.restore();
          ctx.strokeStyle = th.accent;
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.arc(112, 112, 62, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Bottom-Left Mini Certificate Inset (tilted slightly like reference)
        if (posterCertImg) {
          ctx.save();
          ctx.translate(215, 695);
          ctx.rotate(-0.045);
          ctx.fillStyle = '#ffffff';
          ctx.shadowColor = 'rgba(0,0,0,0.45)';
          ctx.shadowBlur = 18;
          ctx.beginPath();
          ctx.roundRect(-155, -95, 310, 190, 14);
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.clip();
          const cw = posterCertImg.width, ch = posterCertImg.height;
          const csc = Math.max(300 / cw, 180 / ch);
          ctx.drawImage(posterCertImg, -cw * csc / 2, -ch * csc / 2, cw * csc, ch * csc);
          ctx.restore();
        }

        // 4. Right Typography Panel (x center = 758, width = 530)
        const RX = 758, RMAX = 515;
        ctx.direction = 'rtl';
        ctx.textAlign = 'center';

        const schoolName = getCleanSchoolNameOnly();
        const eduAdmin = (typeof currentSettings !== 'undefined' && currentSettings?.education_admin) ? currentSettings.education_admin : '';

        ctx.fillStyle = '#e2e8f0';
        drawSingleLineAutoFit(ctx, getCleanSchoolNameOnly(), RX, 95, RMAX, 26, 18, '900');

        // "تهنئة" Ornate Crimson-Gold Plaque (V.43.4)
        drawCpTextPlaque(ctx, 'crimson_royal', RX, 166, 290, 56, 380, 26);
        ctx.fillStyle = '#fde047';
        ctx.font = '900 56px Cairo, sans-serif';
        ctx.fillText('🌿 تهنئة 🌿', RX, 184);

        ctx.fillStyle = '#cbd5e1';
        ctx.font = '800 24px Cairo, sans-serif';
        ctx.fillText('تتقدم', RX, 250);

        // School Name Ornate Navy-Gold Pill (V.43.4)
        drawCpTextPlaque(ctx, 'navy_gold_pill', RX, 297, 420, 30, 440, 22);
        ctx.fillStyle = '#f6d87b';
        drawSingleLineAutoFit(ctx, schoolName, RX, 308, 430, 30, 19, '900');

        const isF = (document.getElementById('achPosterGender')?.value || 'm') === 'f';
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 26px Cairo, sans-serif';
        ctx.fillText(isF ? 'بخالص التهنئة للبطلة' : 'بخالص التهنئة للبطل', RX, 368);

        // Student Name Ornate Crimson-Gold Plaque (V.43.4) — GUARANTEED SINGLE LINE AUTO-FIT!
        const nameMode = document.getElementById('achPosterNameMode')?.value || 'autofit';
        const dispName = formatDisplayStudentName(a.student_name, nameMode);
        drawCpTextPlaque(ctx, 'crimson_royal', RX, 427, 440, 44, 460, 28);
        ctx.fillStyle = '#ffffff';
        drawSingleLineAutoFit(ctx, dispName, RX, 441, 460, 44, 20, '900');

        ctx.fillStyle = '#cbd5e1';
        ctx.font = '800 25px Cairo, sans-serif';
        ctx.fillText(isF ? 'بمناسبة حصولها على' : 'بمناسبة حصوله على', RX, 506);

        // Rank 3D Metallic Gold Ribbon + Medal Circle (V.43.4)
        const medal = detectMedalSpec(a.rank_title);
        drawCpTextPlaque(ctx, 'gold_ribbon', RX, 561, 390, 36, 405, 24);

        // Medal badge on right edge of rank pill
        ctx.fillStyle = medal.color;
        ctx.strokeStyle = medal.ring;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(RX + 198, 561, 34, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = medal.text;
        ctx.font = '900 32px Cairo, sans-serif';
        ctx.fillText(medal.num, RX + 198, 573);

        ctx.fillStyle = '#4c0211';
        drawSingleLineAutoFit(ctx, a.rank_title, RX - 22, 573, 345, 36, 22, '900');

        // Championship Name & Grade Box (Cleanly Spaced — Zero Overlap)
        ctx.fillStyle = '#fde047';
        drawSingleLineAutoFit(ctx, `في ${a.championship_name}`, RX, 646, RMAX, 32, 19, '900');

        if (a.organizer) {
          ctx.fillStyle = '#cbd5e1';
          drawSingleLineAutoFit(ctx, a.organizer, RX, 684, RMAX, 22, 15, '700');
        }

        // Grade & Stage Sleek Navy-Gold Pill (V.43.4)
        drawCpTextPlaque(ctx, 'navy_sleek', RX, 735, 380, 22, 420, 20);
        ctx.fillStyle = '#f8fafc';
        drawSingleLineAutoFit(ctx, `الصف: ${a.grade} — ${a.section} • ${a.achievement_date}`, RX, 743, 395, 22, 15, '800');

        // 5. Bottom Curved Luxury Patronage Footer Banner
        const fGrad = ctx.createLinearGradient(0, 825, W, H);
        fGrad.addColorStop(0, th.footer1);
        fGrad.addColorStop(0.5, th.footer2);
        fGrad.addColorStop(1, th.footer1);
        ctx.fillStyle = fGrad;
        ctx.fillRect(36, 822, W - 72, 222);

        ctx.strokeStyle = th.accent;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(36, 822);
        ctx.lineTo(W - 36, 822);
        ctx.stroke();

        // Trophy Emoji Left & Right Accents
        ctx.font = '900 96px Cairo, sans-serif';
        ctx.fillText('🏆', 135, 965);
        ctx.fillText('🏅', W - 135, 965);

        // Patronage Text Center
        const patron = getPatronInfo();
        ctx.fillStyle = th.accent;
        ctx.beginPath();
        ctx.roundRect(W / 2 - 110, 840, 220, 40, 20);
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.font = '900 22px Cairo, sans-serif';
        ctx.fillText('تحت رعاية', W / 2, 868);

        ctx.fillStyle = '#ffffff';
        drawSingleLineAutoFit(ctx, patron.name, W / 2, 926, 680, 38, 22, '900');

        ctx.fillStyle = '#fde047';
        drawSingleLineAutoFit(ctx, patron.title, W / 2, 966, 640, 24, 17, '800');

        ctx.fillStyle = 'rgba(245,158,11,0.22)';
        ctx.strokeStyle = th.accent;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(W / 2 - 220, 984, 440, 44, 22);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fde047';
        drawSingleLineAutoFit(ctx, `🌿 ${schoolName} 🌿`, W / 2, 1014, 400, 23, 16, '900');

        document.getElementById('achPosterStatus').textContent = 'جاهز للتحميل والنشر بجودة عالية (1080×1080 مربع 1:1) ✓';
      };

      window.copyAchPosterCaption = async function () {
        const txt = document.getElementById('achPosterCaption')?.value || '';
        try {
          await navigator.clipboard.writeText(txt);
          if (typeof showToast === 'function') showToast('تم نسخ نص المنشور جاهز للصق في فيسبوك ✓');
        } catch (_) {
          document.getElementById('achPosterCaption')?.select();
          document.execCommand('copy');
          if (typeof showToast === 'function') showToast('تم نسخ النص ✓');
        }
      };

      window.downloadAchPosterPng = async function (alsoMarkPublished = false) {
        if (!posterAchTarget) return;
        const canvas = document.getElementById('achPosterCanvas');
        if (!canvas) return;
        const link = document.createElement('a');
        link.download = `بوستر_تكريم_1x1_${sanitizeZipName(posterAchTarget.student_name)}.png`;
        link.href = canvas.toDataURL('image/png');
        link.click();
        if (alsoMarkPublished) {
          currentDetailAch = posterAchTarget;
          await updateAchStatus('تم النشر');
        } else if (typeof showToast === 'function') {
          showToast('🎨 تم تحميل البوستر المربع (1:1) بنجاح ✓');
        }
      };

      // ================= V.44.0: UNIFIED POSTER STUDIO (12 SHAPES, CARTOUCHES, HIT-TEST, REORDER, TAGS, MULTI-LINE, GENDER) =================
      const CP_LAYER_NAMES = {
        photo: 'صورة الطالب',
        cert: 'صورة الشهادة',
        logo: 'شعار المدرسة',
        name: 'اسم الطالب',
        rank: 'المركز / سبب التكريم',
        champ: 'اسم البطولة / المبادرة',
        extra: 'الصف / سطر إضافي',
        patron: 'شريط / نص الرعاية'
      };

      const CP_DEFAULT_ORDER = ['photo', 'cert', 'logo', 'name', 'rank', 'champ', 'extra', 'patron'];
      const CP_LAYER_ICONS = {
        photo: '📸', cert: '📜', logo: '🏫', name: '👤',
        rank: '🥇', champ: '🏆', extra: '🎓', patron: '🎖️'
      };

      const CP_DOMAIN_TAGS = [
        ['sports',   'رياضي ⚽',            ['رياض', 'كاراتيه', 'كونغ', 'سباح', 'قدم', 'سلة', 'طائرة', 'تايكوندو', 'جودو', 'جمباز', 'بطولة', 'عدو', 'ألعاب قوى']],
        ['science',  'علمي 🔬',             ['علم', 'ابتكار', 'فيزياء', 'كيمياء', 'أحياء', 'رياضيات', 'معرض', 'أولمبياد', 'بحث']],
        ['tech',     'برمجة وتكنولوجيا 💻', ['برمج', 'تكنولوج', 'روبوت', 'ذكاء اصطناع', 'كود', 'حاسب', 'رقمي', 'تطبيق', 'أشبال مصر', 'مبادرة']],
        ['cultural', 'ثقافي 📚',            ['ثقاف', 'أدب', 'شعر', 'قراءة', 'خطاب', 'إلقاء', 'إذاعة', 'قصة', 'تحدي القراءة']],
        ['art',      'فني وإبداعي 🎨',      ['فني', 'رسم', 'موسيق', 'مسرح', 'إنشاد', 'خط عربي', 'تصميم']],
        ['quran',    'قرآن وديني 🕌',       ['قرآن', 'حفظ', 'تجويد', 'تلاوة', 'ديني', 'أحاديث', 'سيرة', 'الأربعون']],
        ['academic', 'تفوق دراسي 🎓',       ['تفوق', 'أوائل', 'تقدير', 'امتحان', 'دراس', 'نتيجة', 'مركز أول']],
        ['general',  'عام / كل المجالات 🌟', []]
      ];

      function getDefaultPosterLayers() {
        return {
          photo:  { visible: true, order: 'front', shape: 'rounded', x: 74, y: 40, w: 38, h: 52, zoom: 100, offsetX: 0, offsetY: 0, rotate: 0, radius: 26, shadowBlur: 18, borderWidth: 6, borderColor: '#f59e0b', brightness: 100, contrast: 100, saturate: 100, warmth: 0 },
          cert:   { visible: true, x: 74, y: 69, size: 32, rotate: -3, borderWidth: 5, borderColor: '#ffffff' },
          logo:   { visible: true, x: 11, y: 11, size: 15, shape: 'circle', borderWidth: 4, borderColor: '#f59e0b' },
          name:   { visible: true, x: 29, y: 38, maxW: 48, fontSize: 42, lineHeight: 1.25, color: '#ffffff', strokeColor: '#0f172a', strokeWidth: 0, plaqueStyle: 'cartouche_crimson', plaqueColor: '', plaquePadY: 20, nameMode: 'autofit', text: '{{student_name}}' },
          rank:   { visible: true, x: 29, y: 50, maxW: 46, fontSize: 30, lineHeight: 1.3,  color: '#4c0211', strokeColor: '#ffffff', strokeWidth: 0, plaqueStyle: 'gold_ribbon', plaqueColor: '', plaquePadY: 18, text: '{{rank_title}}' },
          champ:  { visible: true, x: 29, y: 61, maxW: 48, fontSize: 28, lineHeight: 1.3,  color: '#fde047', strokeColor: '#0f172a', strokeWidth: 0, plaqueStyle: 'none', plaqueColor: '', plaquePadY: 16, text: 'في {{championship_name}}' },
          extra:  { visible: true, x: 29, y: 71, maxW: 46, fontSize: 21, lineHeight: 1.3,  color: '#ffffff', strokeColor: '#0f172a', strokeWidth: 0, plaqueStyle: 'navy_sleek', plaqueColor: '', plaquePadY: 14, text: 'الصف: {{grade}} — {{section}}' },
          patron: { visible: true, x: 50, y: 90, maxW: 86, fontSize: 26, lineHeight: 1.3,  color: '#ffffff', strokeColor: '#0f172a', strokeWidth: 0, plaqueStyle: 'none', plaqueColor: '', plaquePadY: 14, text: '{{patron}}' }
        };
      }

      let cpTemplates = [];
      let cpActiveTplId = '';
      let cpBgImg = null;
      let cpBgPreset = 'none';
      let cpActiveLayer = 'photo';
      let cpCustomOrder = [...CP_DEFAULT_ORDER];
      let cpHitBoxes = [];
      let cpSuppressSelection = false;
      let cpDragging = false;
      let cpResizing = false;
      let cpResizeStartDist = 0;
      let cpResizeInit = null;
      let cpDragOffsetX = 0;
      let cpDragOffsetY = 0;
      window.autoEnhanceCpPhoto = function () { if (!cpLayers.photo) return; cpLayers.photo.brightness = 108; cpLayers.photo.contrast = 114; cpLayers.photo.saturate = 116; cpLayers.photo.warmth = 5; renderCpLayerControls(); renderCustomPosterCanvas(); };
      window.resetCpPhotoFilters = function () { if (!cpLayers.photo) return; cpLayers.photo.brightness = 100; cpLayers.photo.contrast = 100; cpLayers.photo.saturate = 100; cpLayers.photo.warmth = 0; renderCpLayerControls(); renderCustomPosterCanvas(); };
      let cpDragTabKey = null;
      const CP_BG_PRESETS = {
        cream_gold:   { c1: '#fffdf7', c2: '#fef3c7', c3: '#0f172a', border: '#d97706', bottomDark: true },
        royal_navy:   { c1: '#0b1930', c2: '#172554', c3: '#4c0519', border: '#f59e0b', bottomDark: false },
        crimson_gold: { c1: '#450a0a', c2: '#1e1b4b', c3: '#0f172a', border: '#f59e0b', bottomDark: false },
        emerald_gold: { c1: '#064e3b', c2: '#022c22', c3: '#0f172a', border: '#fbbf24', bottomDark: false },
        white_gold:   { c1: '#ffffff', c2: '#f8fafc', c3: '#1e293b', border: '#ca8a04', bottomDark: true }
      };
      let cpLayers = getDefaultPosterLayers();
      let cpCustomTexts = { name: '', rank: '', champ: '', extra: '', patron: '' };

      function populateCpDefaultTexts(a) {
        if (!a) return;
        cpCustomTexts = {
          name: '{{student_name}}',
          rank: '{{rank_title}}',
          champ: 'في {{championship_name}}',
          extra: 'الصف: {{grade}} — {{section}}',
          patron: 'تحت رعاية: {{patron}}'
        };
      }

      // Unified studio: keep compatibility with any old button calls
      window.setPosterStudioMode = function () {
        initCustomPosterStudio(false);
      };

      function getBestMatchingTemplate(ach) {
        if (!cpTemplates.length || !ach) return { tpl: null, reason: '' };
        const cat = String(ach.category || '').toLowerCase();
        const text = `${ach.category || ''} ${ach.championship_name || ''} ${ach.rank_title || ''} ${ach.details || ''}`.toLowerCase();
        let best = null;
        let bestScore = 0;
        let bestTagLbl = '';

        cpTemplates.forEach(tpl => {
          const tags = Array.isArray(tpl.tags) ? tpl.tags : [];
          let score = 0;
          let matchedLbl = '';
          tags.forEach(tid => {
            const def = CP_DOMAIN_TAGS.find(x => x[0] === tid);
            if (!def) return;
            const [key, lbl, kws] = def;
            if (key === 'general') {
              if (score < 1) { score = 1; matchedLbl = lbl; }
              return;
            }
            if (cat && kws.some(kw => cat.includes(kw))) {
              score += 10;
              matchedLbl = lbl;
            }
            const kwHits = kws.filter(kw => text.includes(kw)).length;
            if (kwHits > 0) {
              score += 3 * kwHits;
              if (!matchedLbl) matchedLbl = lbl;
            }
          });
          if (score > bestScore) {
            bestScore = score;
            best = tpl;
            bestTagLbl = matchedLbl;
          }
        });

        if (best && bestScore >= 3) {
          return { tpl: best, reason: `اختيار تلقائي: ${bestTagLbl}` };
        }
        if (best && bestScore >= 1) {
          return { tpl: best, reason: `قالب عام: ${best.name}` };
        }
        return { tpl: cpTemplates[0], reason: '' };
      }

      function renderCpTplTags() {
        const wrap = document.getElementById('cpTplTagsWrap');
        if (!wrap) return;
        const tpl = cpTemplates.find(t => t.id === cpActiveTplId);
        const curTags = (tpl && Array.isArray(tpl.tags)) ? tpl.tags : [];
        wrap.innerHTML = CP_DOMAIN_TAGS.map(([key, lbl]) => {
          const active = curTags.includes(key);
          const cls = active
            ? 'bg-teal-700 text-white border-teal-800 shadow-sm'
            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100';
          return `<button type="button" onclick="toggleCpTplTag('${key}')" ${!tpl ? 'disabled' : ''} class="px-2 py-1 rounded-lg border text-[10px] font-extrabold transition ${cls} ${!tpl ? 'opacity-50 cursor-not-allowed' : ''}">${active ? '✓ ' : ''}${lbl}</button>`;
        }).join('');
      }

      window.toggleCpTplTag = function (tagKey) {
        const tpl = cpTemplates.find(t => t.id === cpActiveTplId);
        if (!tpl) {
          if (typeof showToast === 'function') showToast('ارفع أو اختر قالباً أولاً لتحديد وسومه');
          return;
        }
        if (!Array.isArray(tpl.tags)) tpl.tags = [];
        if (tpl.tags.includes(tagKey)) tpl.tags = tpl.tags.filter(t => t !== tagKey);
        else tpl.tags.push(tagKey);
        renderCpTplTags();
      };

      async function initCustomPosterStudio(autoMatch = false) {
        cpTemplates = Array.isArray(currentSettings?.poster_templates)
          ? JSON.parse(JSON.stringify(currentSettings.poster_templates))
          : [];
        if (posterAchTarget) populateCpDefaultTexts(posterAchTarget);

        const badge = document.getElementById('cpAutoMatchBadge');
        if (badge) { badge.classList.add('hidden'); badge.textContent = ''; }

        if (autoMatch && cpTemplates.length && posterAchTarget) {
          const match = getBestMatchingTemplate(posterAchTarget);
          if (match.tpl) {
            cpActiveTplId = match.tpl.id;
            if (match.reason && badge) {
              badge.textContent = `✨ ${match.reason}`;
              badge.classList.remove('hidden');
            }
          }
        }

        if (!cpTemplates.length) {
          cpActiveTplId = '';
          cpBgImg = null;
          cpBgPreset = 'cream_gold';
          cpLayers = getDefaultPosterLayers();
          cpCustomOrder = [...CP_DEFAULT_ORDER];
          loadBuiltinPresetIntoCustomStudio(true);
        }

        populateCpTplSelect();
        renderCpTplTags();
        highlightCpLayerTabs();
        renderCpLayerControls();
        renderCustomPosterCanvas();
      }

      function populateCpTplSelect() {
        const sel = document.getElementById('cpTplSelect');
        if (!sel) return;
        if (!cpTemplates.length) {
          sel.innerHTML = '<option value="">— قالب افتراضي فوري (أو ارفع خلفية جديدة) —</option>';
          return;
        }
        sel.innerHTML = cpTemplates.map(t => {
          const tagsCnt = Array.isArray(t.tags) && t.tags.length ? ` (${t.tags.length} وسم)` : '';
          return `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)}${tagsCnt}</option>`;
        }).join('');
        if (!cpActiveTplId || !cpTemplates.some(t => t.id === cpActiveTplId)) {
          cpActiveTplId = cpTemplates[0].id;
        }
        sel.value = cpActiveTplId;
        selectSavedPosterTemplate(cpActiveTplId);
      }

      window.selectSavedPosterTemplate = async function (tplId) {
        cpActiveTplId = tplId;
        const tpl = cpTemplates.find(t => t.id === tplId);
        if (!tpl) {
          cpBgImg = null;
          cpBgPreset = 'cream_gold';
          cpLayers = getDefaultPosterLayers();
          cpCustomOrder = [...CP_DEFAULT_ORDER];
          renderCpTplTags();
          highlightCpLayerTabs();
          renderCpLayerControls();
          renderCustomPosterCanvas();
          return;
        }
        const defs = getDefaultPosterLayers();
        cpLayers = {};
        Object.keys(defs).forEach(k => {
          cpLayers[k] = Object.assign({}, defs[k], (tpl.layers && tpl.layers[k]) ? tpl.layers[k] : {});
          if (cpLayers[k].shape === 'rect' && cpLayers[k].radius == null) cpLayers[k].radius = 0;
        });
        if (tpl.layers) {
          Object.keys(tpl.layers).forEach(k => {
            if (isStaticCpLayer(k)) {
              cpLayers[k] = Object.assign({}, tpl.layers[k]);
              cpCustomTexts[k] = tpl.layers[k].text || '';
            } else if (tpl.layers[k] && tpl.layers[k].text && tpl.layers[k].text.includes('{{')) {
              cpCustomTexts[k] = tpl.layers[k].text;
            }
          });
        }
        // Restore custom tab order if saved
        const allKeys = Object.keys(cpLayers);
        if (Array.isArray(tpl.layerOrder) && tpl.layerOrder.length) {
          cpCustomOrder = tpl.layerOrder.filter(k => allKeys.includes(k));
          allKeys.forEach(k => { if (!cpCustomOrder.includes(k)) cpCustomOrder.push(k); });
        } else {
          cpCustomOrder = [...CP_DEFAULT_ORDER, ...allKeys.filter(k => !CP_DEFAULT_ORDER.includes(k))];
        }
        cpBgPreset = tpl.bgPreset || 'none';
        cpBgImg = tpl.url ? await urlToImageSafe(tpl.url) : null;
        renderCpTplTags();
        highlightCpLayerTabs();
        renderCpLayerControls();
        renderCustomPosterCanvas();
      };

      window.uploadNewPosterTemplate = async function (ev) {
        const file = ev.target.files?.[0];
        if (!file || !sb) return;
        const name = (document.getElementById('cpNewTplName')?.value || '').trim() || `قالب بوستر ${cpTemplates.length + 1}`;
        const ext = (file.name.split('.').pop() || 'png').toLowerCase();
        const id = 'ptpl_' + Date.now();
        const storagePath = `poster-templates/${id}.${ext}`;
        if (typeof showToast === 'function') showToast('⏳ جارٍ رفع قالب البوستر...');
        const { error } = await sb.storage.from('school-branding').upload(storagePath, file, { contentType: file.type, upsert: true });
        if (error) { alert('تعذر رفع القالب: ' + error.message); return; }
        const { data: pub } = sb.storage.from('school-branding').getPublicUrl(storagePath);
        const layers = JSON.parse(JSON.stringify(cpLayers));
        if (ext === 'png') layers.photo.order = 'behind';
        const newTpl = { id, name, url: pub.publicUrl, storagePath, layers, layerOrder: [...cpCustomOrder], tags: ['general'], bgPreset: 'none' };
        cpTemplates.push(newTpl);
        await persistPosterTemplates();
        document.getElementById('cpNewTplName').value = '';
        ev.target.value = '';
        cpActiveTplId = id;
        populateCpTplSelect();
        if (typeof showToast === 'function') showToast('تم رفع وحفظ قالب البوستر بنجاح ✓');
      };

      async function persistPosterTemplates() {
        const { error } = await sb.from('school_settings').update({ poster_templates: cpTemplates }).eq('id', 1);
        if (error) { alert('تأكد من تشغيل supabase_v42_poster_templates.sql في Supabase أولاً: ' + error.message); return false; }
        if (typeof currentSettings !== 'undefined' && currentSettings) currentSettings.poster_templates = cpTemplates;
        return true;
      }

      window.saveCurrentPosterTemplateConfig = async function () {
        let tpl = cpTemplates.find(t => t.id === cpActiveTplId);
        if (!tpl) {
          // Allow saving a pure vector/color template without uploading an image!
          const name = (document.getElementById('cpNewTplName')?.value || '').trim() || `قالب ملوّن ${cpTemplates.length + 1}`;
          const id = 'ptpl_' + Date.now();
          tpl = { id, name, url: '', storagePath: '', layers: {}, layerOrder: [...cpCustomOrder], tags: ['general'], bgPreset: cpBgPreset === 'none' ? 'cream_gold' : cpBgPreset };
          cpTemplates.push(tpl);
          cpActiveTplId = id;
          if (document.getElementById('cpNewTplName')) document.getElementById('cpNewTplName').value = '';
        }
        const cleanLayers = {};
        Object.keys(cpLayers).forEach(k => {
          cleanLayers[k] = Object.assign({}, cpLayers[k]);
          if (isStaticCpLayer(k)) {
            cleanLayers[k].text = cpCustomTexts[k] || cleanLayers[k].text || '';
          } else if (cpCustomTexts[k] && cpCustomTexts[k].includes('{{')) {
            cleanLayers[k].text = cpCustomTexts[k];
          } else if ('text' in cleanLayers[k]) {
            cleanLayers[k].text = '';
          }
        });
        tpl.layers = cleanLayers;
        tpl.layerOrder = getAllCpLayerKeys();
        tpl.bgPreset = cpBgPreset || 'none';
        if (await persistPosterTemplates()) {
          populateCpTplSelect();
          if (typeof showToast === 'function') showToast('💾 تم حفظ مواضع وترتيب ووسوم القالب بنجاح ✓');
        }
      };

      window.deleteSelectedPosterTemplate = async function () {
        const tpl = cpTemplates.find(t => t.id === cpActiveTplId);
        if (!tpl) return;
        if (!confirm(`حذف قالب البوستر «${tpl.name}»؟`)) return;
        if (tpl.storagePath) {
          try { await sb.storage.from('school-branding').remove([tpl.storagePath]); } catch (_) {}
        }
        cpTemplates = cpTemplates.filter(t => t.id !== tpl.id);
        await persistPosterTemplates();
        cpActiveTplId = '';
        populateCpTplSelect();
        renderCpTplTags();
        renderCustomPosterCanvas();
      };

      window.setCpBgPreset = function (presetKey) {
        cpBgPreset = presetKey || 'none';
        renderCustomPosterCanvas();
        if (typeof showToast === 'function') {
          showToast(cpBgPreset === 'none' ? 'تم الرجوع لخلفية القالب المرفوعة ✓' : 'تم تغيير لون الخلفية بنجاح ✓');
        }
      };

      window.loadBuiltinPresetIntoCustomStudio = function (silent = false) {
        if (!cpBgImg && cpBgPreset === 'none') cpBgPreset = 'cream_gold';
        const isLightBg = (cpBgPreset === 'cream_gold' || cpBgPreset === 'white_gold');
        const mainTextCol = isLightBg ? '#0f172a' : '#ffffff';
        const subTextCol  = isLightBg ? '#334155' : '#cbd5e1';
        const goldCol     = isLightBg ? '#b45309' : '#fde047';

        cpLayers = {
          photo:  { visible: true, order: 'front', shape: 'islamic_8star', x: 75, y: 40, w: 38, h: 48, zoom: 100, offsetX: 0, offsetY: 0, rotate: 0, radius: 26, shadowBlur: 18, borderWidth: 8, borderColor: '#d4a135' },
          cert:   { visible: true, x: 75, y: 71, size: 28, rotate: -3, borderWidth: 5, borderColor: '#ffffff' },
          logo:   { visible: true, x: 10, y: 10, size: 14, shape: 'circle', borderWidth: 4, borderColor: '#d4a135' },
          name:   { visible: true, label: 'اسم الطالب', x: 29, y: 40, maxW: 48, fontSize: 38, lineHeight: 1.25, color: '#ffffff', strokeColor: '#0f172a', strokeWidth: 0, plaqueStyle: 'cartouche_crimson', plaqueColor: '', plaquePadY: 20, nameMode: 'autofit', text: '{{student_name}}' },
          rank:   { visible: true, label: 'المركز / السبب', x: 29, y: 53, maxW: 46, fontSize: 28, lineHeight: 1.3, color: '#4c0211', strokeColor: '#ffffff', strokeWidth: 0, plaqueStyle: 'gold_ribbon', plaqueColor: '', plaquePadY: 18, text: '{{rank_title}}' },
          champ:  { visible: true, label: 'البطولة / المبادرة', x: 29, y: 63, maxW: 46, fontSize: 26, lineHeight: 1.3, color: goldCol, strokeColor: '#0f172a', strokeWidth: 0, plaqueStyle: 'none', plaqueColor: '', plaquePadY: 14, text: 'في {{championship_name}}' },
          extra:  { visible: true, label: 'الصف والقسم', x: 29, y: 72, maxW: 44, fontSize: 20, lineHeight: 1.25, color: '#ffffff', strokeColor: '#0f172a', strokeWidth: 0, plaqueStyle: 'navy_sleek', plaqueColor: '', plaquePadY: 14, text: 'الصف: {{grade}} — {{section}}' },
          patron: { visible: true, label: 'شريط الرعاية', x: 50, y: 92, maxW: 88, fontSize: 25, lineHeight: 1.3, color: '#ffffff', strokeColor: '#0f172a', strokeWidth: 0, plaqueStyle: 'none', plaqueColor: '', plaquePadY: 14, text: '{{patron}}' },
          static_top_school:   { visible: true, label: 'المدرسة أعلى',  x: 29, y: 8,  maxW: 46, fontSize: 22, lineHeight: 1.25, color: subTextCol,  strokeColor: '#0f172a', strokeWidth: 0, plaqueStyle: 'none', plaqueColor: '', plaquePadY: 12, text: '{{school_name}}' },
          static_congrats:     { visible: true, label: 'عنوان تهنئة',   x: 29, y: 15, maxW: 44, fontSize: 48, lineHeight: 1.2,  color: goldCol,     strokeColor: '#0f172a', strokeWidth: 0, plaqueStyle: 'none', plaqueColor: '', plaquePadY: 12, text: '🌿 تهنئة 🌿' },
          static_present:      { visible: true, label: 'كلمة تتقدم',     x: 29, y: 22, maxW: 30, fontSize: 22, lineHeight: 1.2,  color: subTextCol,  strokeColor: '#0f172a', strokeWidth: 0, plaqueStyle: 'none', plaqueColor: '', plaquePadY: 12, text: 'تتقدم' },
          static_school_pill:  { visible: true, label: 'برواز المدرسة',   x: 29, y: 28, maxW: 46, fontSize: 24, lineHeight: 1.25, color: '#ffffff',   strokeColor: '#0f172a', strokeWidth: 0, plaqueStyle: 'cartouche_navy', plaqueColor: '', plaquePadY: 16, text: '{{school_name}}' },
          static_hero_line:    { visible: true, label: 'سطر الصفة',      x: 29, y: 34, maxW: 46, fontSize: 23, lineHeight: 1.25, color: mainTextCol, strokeColor: '#0f172a', strokeWidth: 0, plaqueStyle: 'none', plaqueColor: '', plaquePadY: 12, text: 'بخالص التهنئة {{hero_word}}' },
          static_reason_line:  { visible: true, label: 'سطر المناسبة',   x: 29, y: 47, maxW: 46, fontSize: 22, lineHeight: 1.25, color: subTextCol,  strokeColor: '#0f172a', strokeWidth: 0, plaqueStyle: 'none', plaqueColor: '', plaquePadY: 12, text: 'بمناسبة {{got_word}} على' },
          static_under_patron: { visible: true, label: 'تحت رعاية',      x: 50, y: 85, maxW: 40, fontSize: 23, lineHeight: 1.2,  color: '#fde047',   strokeColor: '#0f172a', strokeWidth: 0, plaqueStyle: 'none', plaqueColor: '', plaquePadY: 12, text: 'تحت رعاية' }
        };

        cpCustomOrder = Object.keys(cpLayers);
        cpCustomTexts = {};
        Object.keys(cpLayers).forEach(k => {
          if (cpLayers[k].text != null) cpCustomTexts[k] = cpLayers[k].text;
        });

        cpActiveLayer = 'name';
        highlightCpLayerTabs();
        renderCpLayerControls();
        renderCustomPosterCanvas();
        if (!silent && typeof showToast === 'function') {
          showToast('تم تحميل نصوص البوستر الفاخر ✓ اضغط على أي عنصر في الصورة لتحريكه');
        }
      };

      function getAllCpLayerKeys() {
        const all = Object.keys(cpLayers);
        const ordered = cpCustomOrder.filter(k => all.includes(k));
        all.forEach(k => { if (!ordered.includes(k)) ordered.push(k); });
        cpCustomOrder = ordered;
        return ordered;
      }

      function isStaticCpLayer(k) {
        return String(k || '').startsWith('static_');
      }

      function getCpLayerLabel(k) {
        const L = cpLayers[k];
        if (L && L.label && String(L.label).trim()) return L.label;
        if (CP_LAYER_NAMES[k]) return CP_LAYER_NAMES[k];
        return 'نص ثابت';
      }

      function getCpLayerIcon(k) {
        return CP_LAYER_ICONS[k] || '🔤';
      }

      function getStudentTokenMap(a) {
        const s = a || posterAchTarget || {};
        const patron = getPatronInfo();
        const isF = (document.getElementById('achPosterGender')?.value || guessStudentGender(s.student_name)) === 'f';
        return {
          student_name: s.student_name || '',
          student_quad: formatDisplayStudentName(s.student_name || '', 'quad'),
          grade: s.grade || '',
          stage: s.stage || '',
          section: s.section || '',
          championship_name: s.championship_name || '',
          rank_title: s.rank_title || '',
          category: s.category || '',
          level: s.level || '',
          organizer: s.organizer || '',
          achievement_date: s.achievement_date || '',
          details: s.details || '',
          achievement_code: s.achievement_code || '',
          school_name: getCleanSchoolNameOnly(),
          patron: `${patron.name} — ${patron.title}`,
          hero_word: isF ? 'للبطلة' : 'للبطل',
          student_word: isF ? 'للطالبة' : 'للطالب',
          got_word: isF ? 'حصولها' : 'حصوله',
          completed_word: isF ? 'إتمامها' : 'إتمامه',
          his_her: isF ? 'لها' : 'له'
        };
      }

      const CP_STUDENT_TOKEN_BUTTONS = [
        ['student_name', 'الاسم الكامل'],
        ['student_quad', 'الاسم الرباعي'],
        ['hero_word', 'للبطل/للبطلة'],
        ['student_word', 'للطالب/للطالبة'],
        ['got_word', 'حصوله/حصولها'],
        ['completed_word', 'إتمامه/إتمامها'],
        ['his_her', 'له/لها'],
        ['rank_title', 'المركز/السبب'],
        ['championship_name', 'البطولة/المبادرة'],
        ['details', 'التفاصيل'],
        ['grade', 'الصف'],
        ['stage', 'المرحلة'],
        ['section', 'القسم'],
        ['category', 'التصنيف'],
        ['level', 'المستوى'],
        ['organizer', 'الجهة المنظمة'],
        ['achievement_date', 'التاريخ'],
        ['achievement_code', 'الكود'],
        ['school_name', 'المدرسة'],
        ['patron', 'الرعاية']
      ];

      function resolveCpTokens(rawText) {
        const map = getStudentTokenMap(posterAchTarget);
        return String(rawText || '').replace(/\{\{(\w+)\}\}/g, (_, key) => (key in map ? map[key] : ''));
      }

      // Layer tab reordering (drag & drop + arrow buttons)
      window.moveCpLayerOrder = function (key, delta) {
        const ordered = getAllCpLayerKeys();
        const activeKeys = ordered.filter(k => cpLayers[k] && cpLayers[k].visible);
        const aIdx = activeKeys.indexOf(key);
        const targetIdx = aIdx + delta;
        if (aIdx === -1 || targetIdx < 0 || targetIdx >= activeKeys.length) return;
        const swapKey = activeKeys[targetIdx];
        const i1 = cpCustomOrder.indexOf(key);
        const i2 = cpCustomOrder.indexOf(swapKey);
        if (i1 !== -1 && i2 !== -1) {
          cpCustomOrder[i1] = swapKey;
          cpCustomOrder[i2] = key;
        }
        highlightCpLayerTabs();
        renderCustomPosterCanvas();
      };

      window.cpTabDragStart = function (ev, key) {
        cpDragTabKey = key;
        ev.dataTransfer.effectAllowed = 'move';
      };
      window.cpTabDragOver = function (ev) {
        ev.preventDefault();
        ev.dataTransfer.dropEffect = 'move';
      };
      window.cpTabDrop = function (ev, targetKey) {
        ev.preventDefault();
        if (!cpDragTabKey || cpDragTabKey === targetKey) return;
        const ordered = getAllCpLayerKeys();
        const fromIdx = ordered.indexOf(cpDragTabKey);
        const toIdx = ordered.indexOf(targetKey);
        if (fromIdx === -1 || toIdx === -1) return;
        ordered.splice(fromIdx, 1);
        ordered.splice(toIdx, 0, cpDragTabKey);
        cpCustomOrder = ordered;
        cpDragTabKey = null;
        highlightCpLayerTabs();
        renderCustomPosterCanvas();
      };

      window.updateCpLayerLabel = function (val) {
        const L = cpLayers[cpActiveLayer];
        if (!L) return;
        L.label = val;
        highlightCpLayerTabs();
      };

      function highlightCpLayerTabs() {
        const activeWrap = document.getElementById('cpLayerTabs');
        const removedTray = document.getElementById('cpRemovedLayersTray');
        const removedWrap = document.getElementById('cpRemovedTabs');
        const cntEl = document.getElementById('cpActiveCount');
        const totEl = document.getElementById('cpTotalCount');

        const allKeys = getAllCpLayerKeys();
        const activeKeys = allKeys.filter(k => cpLayers[k] && cpLayers[k].visible);
        const removedKeys = allKeys.filter(k => !cpLayers[k] || !cpLayers[k].visible);

        if (cntEl) cntEl.textContent = activeKeys.length;
        if (totEl) totEl.textContent = allKeys.length;

        if (!activeKeys.includes(cpActiveLayer) && activeKeys.length > 0) {
          cpActiveLayer = activeKeys[0];
        }

        if (activeWrap) {
          if (!activeKeys.length) {
            activeWrap.innerHTML = '<div class="text-[11px] font-bold text-slate-400 py-1">لا توجد طبقات مضافة حالياً — أضف أي طبقة أو نص ثابت.</div>';
          } else {
            activeWrap.innerHTML = activeKeys.map((k, idx) => {
              const selected = k === cpActiveLayer;
              const cls = selected
                ? 'bg-slate-900 text-amber-300 border-amber-500 border-2 shadow-sm'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100';
              const arrows = selected
                ? `<button type="button" onclick="moveCpLayerOrder('${k}', -1)" ${idx === 0 ? 'disabled' : ''} title="تحريك يميناً" class="px-1 py-1 text-[10px] hover:bg-white/15 disabled:opacity-30">▶</button>
                   <button type="button" onclick="moveCpLayerOrder('${k}', 1)" ${idx === activeKeys.length - 1 ? 'disabled' : ''} title="تحريك يساراً" class="px-1 py-1 text-[10px] hover:bg-white/15 disabled:opacity-30">◀</button>`
                : '';
              return `<div draggable="true" ondragstart="cpTabDragStart(event,'${k}')" ondragover="cpTabDragOver(event)" ondrop="cpTabDrop(event,'${k}')" class="inline-flex items-center rounded-xl overflow-hidden cursor-grab active:cursor-grabbing ${cls} transition">
                <button type="button" onclick="selectCpLayer('${k}')" class="px-2 py-1.5 text-[11px] font-black">${getCpLayerIcon(k)} ${escapeHtml(getCpLayerLabel(k))}</button>
                ${arrows}
                <button type="button" onclick="removeCpLayer('${k}')" title="إزالة طبقة ${escapeHtml(getCpLayerLabel(k))}" class="px-1.5 py-1.5 text-[10px] font-black text-rose-400 hover:text-rose-200 hover:bg-rose-600/80 transition">✕</button>
              </div>`;
            }).join('');
          }
        }

        if (removedTray && removedWrap) {
          if (removedKeys.length) {
            removedWrap.innerHTML = removedKeys.map(k =>
              `<button type="button" onclick="addCpLayer('${k}')" class="px-2.5 py-1.5 rounded-xl bg-white hover:bg-emerald-50 border border-amber-300 text-[11px] font-extrabold text-slate-800 transition">➕ ${getCpLayerIcon(k)} ${escapeHtml(getCpLayerLabel(k))}</button>`
            ).join('');
            removedTray.classList.remove('hidden');
          } else {
            removedTray.classList.add('hidden');
          }
        }
      }

      window.addCpStaticTextLayer = function () {
        const text = prompt('اكتب النص الثابت الذي تريد إضافته على القالب (مثال: تهنئة أو سبب التكريم):', 'تهنئة');
        if (text === null || !text.trim()) return;
        const id = 'static_' + Date.now();
        const label = text.trim().slice(0, 14);
        cpLayers[id] = {
          visible: true,
          isStatic: true,
          label,
          text: text.trim(),
          x: 50,
          y: 20,
          maxW: 70,
          fontSize: 36,
          lineHeight: 1.3,
          color: '#b45309',
          strokeColor: '#ffffff',
          strokeWidth: 0,
          plaqueStyle: 'none',
          plaqueColor: '',
          plaquePadY: 18
        };
        cpCustomTexts[id] = text.trim();
        cpCustomOrder.push(id);
        cpActiveLayer = id;
        highlightCpLayerTabs();
        renderCpLayerControls();
        renderCustomPosterCanvas();
      };

      window.deleteCpStaticTextLayer = function (key) {
        if (!isStaticCpLayer(key)) return;
        delete cpLayers[key];
        delete cpCustomTexts[key];
        cpCustomOrder = cpCustomOrder.filter(k => k !== key);
        cpActiveLayer = cpCustomOrder[0] || 'photo';
        highlightCpLayerTabs();
        renderCpLayerControls();
        renderCustomPosterCanvas();
      };

      window.removeCpLayer = function (key) {
        if (!cpLayers[key]) return;
        cpLayers[key].visible = false;
        highlightCpLayerTabs();
        renderCpLayerControls();
        renderCustomPosterCanvas();
      };

      window.addCpLayer = function (key) {
        if (!cpLayers[key]) return;
        cpLayers[key].visible = true;
        cpActiveLayer = key;
        highlightCpLayerTabs();
        renderCpLayerControls();
        renderCustomPosterCanvas();
      };

      window.setAllCpLayersVisible = function (visible) {
        getAllCpLayerKeys().forEach(k => {
          if (cpLayers[k]) cpLayers[k].visible = visible;
        });
        if (visible && !cpLayers[cpActiveLayer]?.visible) cpActiveLayer = 'photo';
        highlightCpLayerTabs();
        renderCpLayerControls();
        renderCustomPosterCanvas();
      };

      window.selectCpLayer = function (key) {
        cpActiveLayer = key;
        highlightCpLayerTabs();
        renderCpLayerControls();
        renderCustomPosterCanvas();
      };

      window.updateCpLayerProp = function (prop, value) {
        const L = cpLayers[cpActiveLayer];
        if (!L) return;
        L[prop] = value;
        renderCustomPosterCanvas();
      };

      window.updateCpLayerText = function (value) {
        cpCustomTexts[cpActiveLayer] = value;
        if (cpLayers[cpActiveLayer]) cpLayers[cpActiveLayer].text = value;
        renderCustomPosterCanvas();
      };

      window.insertStudentTokenIntoCpLayer = function (tokenKey, replaceMode = false) {
        const inp = document.getElementById('cpActiveTextInput');
        const token = `{{${tokenKey}}}`;
        let nextVal;
        if (replaceMode) {
          nextVal = token;
        } else if (inp && typeof inp.selectionStart === 'number') {
          const v = inp.value || '';
          const s = inp.selectionStart, e = inp.selectionEnd;
          nextVal = v.slice(0, s) + token + v.slice(e);
        } else {
          nextVal = (cpCustomTexts[cpActiveLayer] || '') + (cpCustomTexts[cpActiveLayer] ? ' ' : '') + token;
        }
        if (inp) inp.value = nextVal;
        updateCpLayerText(nextVal);
      };

      function renderCpLayerControls() {
        const box = document.getElementById('cpLayerControls');
        if (!box) return;
        const L = cpLayers[cpActiveLayer];
        if (!L) return;

        if (!L.visible) {
          box.innerHTML = `<div class="text-center py-4 space-y-2">
            <div class="text-xs font-bold text-slate-400">هذه الطبقة غير مضافة على القالب حالياً.</div>
            <button type="button" onclick="addCpLayer('${cpActiveLayer}')" class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black">➕ إضافة طبقة ${escapeHtml(getCpLayerLabel(cpActiveLayer))}</button>
          </div>`;
          return;
        }
        const delStaticBtn = isStaticCpLayer(cpActiveLayer)
          ? `<button type="button" onclick="deleteCpStaticTextLayer('${cpActiveLayer}')" class="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-extrabold">حذف نهائي</button>`
          : '';
        const visToggle = `
          <div class="flex items-center justify-between border-b border-slate-100 pb-2 gap-2 flex-wrap">
            <div class="flex items-center gap-1.5 flex-1 min-w-[180px]">
              <span class="font-black text-slate-800">${getCpLayerIcon(cpActiveLayer)}</span>
              <input type="text" value="${escapeHtml(getCpLayerLabel(cpActiveLayer))}" oninput="updateCpLayerLabel(this.value)" title="تعديل اسم الطبقة" class="px-2 py-1 rounded-lg border border-slate-300 text-xs font-black w-40" />
            </div>
            <div class="flex items-center gap-1.5">
              ${delStaticBtn}
              <button type="button" onclick="removeCpLayer('${cpActiveLayer}')" class="px-2.5 py-1 rounded-lg bg-rose-100 hover:bg-rose-600 text-rose-800 hover:text-white text-[11px] font-extrabold transition">🗑️ إزالة</button>
            </div>
          </div>`;

        if (cpActiveLayer === 'photo') {
          const sh = L.shape || 'rounded';
          box.innerHTML = visToggle + `
            <div class="grid grid-cols-2 gap-2.5">
              <div>
                <label class="block text-[11px] font-bold mb-0.5">الترتيب مع القالب</label>
                <select onchange="updateCpLayerProp('order', this.value)" class="w-full rounded-lg border border-slate-300 px-2 py-1.5 font-bold">
                  <option value="front" ${L.order === 'front' ? 'selected' : ''}>فوق القالب (JPG)</option>
                  <option value="behind" ${L.order === 'behind' ? 'selected' : ''}>خلف القالب المفرّغ (PNG)</option>
                </select>
              </div>
              <div>
                <label class="block text-[11px] font-bold mb-0.5">شكل الإطار (12 شكل فاخر)</label>
                <select onchange="updateCpLayerProp('shape', this.value)" class="w-full rounded-lg border border-slate-300 px-2 py-1.5 font-bold">
                  <option value="islamic_8star" ${sh === 'islamic_8star' ? 'selected' : ''}>✦ نجمة إسلامية ثمانية مذهّبة</option>
                  <option value="scallop_flower" ${sh === 'scallop_flower' ? 'selected' : ''}>✿ زهرة إسلامية متموجة مذهّبة</option>
                  <option value="square_arch" ${sh === 'square_arch' ? 'selected' : ''}>❖ قوس مربع أندلسي مذهّب</option>
                  <option value="quatrefoil" ${sh === 'quatrefoil' ? 'selected' : ''}>✧ رباعي الفصوص ملكي مذهّب</option>
                  <option value="rounded" ${sh === 'rounded' ? 'selected' : ''}>▭ مستطيل بحواف ناعمة</option>
                  <option value="rect" ${sh === 'rect' ? 'selected' : ''}>▬ مستطيل حاد</option>
                  <option value="circle" ${sh === 'circle' ? 'selected' : ''}>● دائرة</option>
                  <option value="oval" ${sh === 'oval' ? 'selected' : ''}>⬭ بيضاوي</option>
                  <option value="arch" ${sh === 'arch' ? 'selected' : ''}>∩ قوس محراب / بوابة</option>
                  <option value="diamond" ${sh === 'diamond' ? 'selected' : ''}>◆ معيّن / ماسي</option>
                  <option value="hexagon" ${sh === 'hexagon' ? 'selected' : ''}>⬢ سداسي هندسي</option>
                  <option value="shield" ${sh === 'shield' ? 'selected' : ''}>🛡 درع التفوق</option>
                </select>
              </div>
              <div><label class="block text-[11px] font-bold">أفقي X (${L.x}%)</label><input type="range" min="0" max="100" value="${L.x}" oninput="updateCpLayerProp('x', Number(this.value))" class="w-full accent-teal-600" /></div>
              <div><label class="block text-[11px] font-bold">رأسي Y (${L.y}%)</label><input type="range" min="0" max="100" value="${L.y}" oninput="updateCpLayerProp('y', Number(this.value))" class="w-full accent-teal-600" /></div>
              <div><label class="block text-[11px] font-bold">العرض (${L.w}%)</label><input type="range" min="15" max="100" value="${L.w}" oninput="updateCpLayerProp('w', Number(this.value))" class="w-full accent-teal-600" /></div>
              <div><label class="block text-[11px] font-bold">الارتفاع (${L.h}%)</label><input type="range" min="15" max="100" value="${L.h}" oninput="updateCpLayerProp('h', Number(this.value))" class="w-full accent-teal-600" /></div>
              <div><label class="block text-[11px] font-bold">تكبير الوجه (${L.zoom || 100}%)</label><input type="range" min="70" max="200" value="${L.zoom || 100}" oninput="updateCpLayerProp('zoom', Number(this.value))" class="w-full accent-amber-500" /></div>
              <div><label class="block text-[11px] font-bold">إزاحة الوجه أفقياً (${L.offsetX || 0})</label><input type="range" min="-150" max="150" value="${L.offsetX || 0}" oninput="updateCpLayerProp('offsetX', Number(this.value))" class="w-full accent-amber-500" /></div>
              <div><label class="block text-[11px] font-bold">إزاحة الوجه رأسياً (${L.offsetY || 0})</label><input type="range" min="-150" max="150" value="${L.offsetY || 0}" oninput="updateCpLayerProp('offsetY', Number(this.value))" class="w-full accent-amber-500" /></div>
              <div><label class="block text-[11px] font-bold">دوران الإطار (${L.rotate || 0}°)</label><input type="range" min="-30" max="30" value="${L.rotate || 0}" oninput="updateCpLayerProp('rotate', Number(this.value))" class="w-full accent-teal-600" /></div>
              <div><label class="block text-[11px] font-bold">استدارة الحواف (${L.radius ?? 26}px)</label><input type="range" min="0" max="120" value="${L.radius ?? 26}" oninput="updateCpLayerProp('radius', Number(this.value))" class="w-full accent-teal-600" /></div>
              <div><label class="block text-[11px] font-bold">الظل (${L.shadowBlur ?? 18}px)</label><input type="range" min="0" max="50" value="${L.shadowBlur ?? 18}" oninput="updateCpLayerProp('shadowBlur', Number(this.value))" class="w-full accent-teal-600" /></div>
              <div><label class="block text-[11px] font-bold">سمك الإطار (${L.borderWidth}px)</label><input type="range" min="0" max="20" value="${L.borderWidth}" oninput="updateCpLayerProp('borderWidth', Number(this.value))" class="w-full accent-teal-600" /></div>
              <div><label class="block text-[11px] font-bold">لون الإطار</label><input type="color" value="${L.borderColor || '#f59e0b'}" oninput="updateCpLayerProp('borderColor', this.value)" class="w-full h-8 rounded cursor-pointer" /></div>
            </div>
            <div class="rounded-xl bg-amber-50/70 border border-amber-200 p-2.5 space-y-2 mt-2">
              <div class="flex items-center justify-between flex-wrap gap-1">
                <span class="text-[11px] font-black text-amber-950">☀️ الإضاءة والألوان على الصورة:</span>
                <div class="flex gap-1">
                  <button type="button" onclick="autoEnhanceCpPhoto()" class="px-2 py-0.5 rounded bg-amber-400 hover:bg-amber-500 text-slate-950 text-[10px] font-black">✨ تحسين تلقائي</button>
                  <button type="button" onclick="resetCpPhotoFilters()" class="px-2 py-0.5 rounded bg-slate-200 hover:bg-slate-300 text-slate-800 text-[10px] font-extrabold">↺ ضبط</button>
                </div>
              </div>
              <div class="grid grid-cols-2 gap-2">
                <div><label class="block text-[10px] font-bold">السطوع (${L.brightness ?? 100}%)</label><input type="range" min="50" max="180" value="${L.brightness ?? 100}" oninput="updateCpLayerProp('brightness', Number(this.value))" class="w-full accent-amber-500" /></div>
                <div><label class="block text-[10px] font-bold">التباين (${L.contrast ?? 100}%)</label><input type="range" min="50" max="180" value="${L.contrast ?? 100}" oninput="updateCpLayerProp('contrast', Number(this.value))" class="w-full accent-amber-500" /></div>
                <div><label class="block text-[10px] font-bold">الألوان (${L.saturate ?? 100}%)</label><input type="range" min="0" max="200" value="${L.saturate ?? 100}" oninput="updateCpLayerProp('saturate', Number(this.value))" class="w-full accent-teal-600" /></div>
                <div><label class="block text-[10px] font-bold">الدفء (${L.warmth ?? 0}%)</label><input type="range" min="0" max="60" value="${L.warmth ?? 0}" oninput="updateCpLayerProp('warmth', Number(this.value))" class="w-full accent-rose-500" /></div>
              </div>
            </div>`;
          return;
        }

        if (cpActiveLayer === 'cert') {
          box.innerHTML = visToggle + `
            <div class="grid grid-cols-2 gap-2.5">
              <div><label class="block text-[11px] font-bold">أفقي X (${L.x}%)</label><input type="range" min="0" max="100" value="${L.x}" oninput="updateCpLayerProp('x', Number(this.value))" class="w-full accent-teal-600" /></div>
              <div><label class="block text-[11px] font-bold">رأسي Y (${L.y}%)</label><input type="range" min="0" max="100" value="${L.y}" oninput="updateCpLayerProp('y', Number(this.value))" class="w-full accent-teal-600" /></div>
              <div><label class="block text-[11px] font-bold">الحجم (${L.size}%)</label><input type="range" min="12" max="60" value="${L.size}" oninput="updateCpLayerProp('size', Number(this.value))" class="w-full accent-amber-500" /></div>
              <div><label class="block text-[11px] font-bold">زاوية الميل (${L.rotate}°)</label><input type="range" min="-25" max="25" value="${L.rotate}" oninput="updateCpLayerProp('rotate', Number(this.value))" class="w-full accent-amber-500" /></div>
              <div><label class="block text-[11px] font-bold">سمك الإطار (${L.borderWidth}px)</label><input type="range" min="0" max="14" value="${L.borderWidth}" oninput="updateCpLayerProp('borderWidth', Number(this.value))" class="w-full accent-teal-600" /></div>
              <div><label class="block text-[11px] font-bold">لون الإطار</label><input type="color" value="${L.borderColor}" oninput="updateCpLayerProp('borderColor', this.value)" class="w-full h-8 rounded cursor-pointer" /></div>
            </div>`;
          return;
        }

        if (cpActiveLayer === 'logo') {
          box.innerHTML = visToggle + `
            <div class="grid grid-cols-2 gap-2.5">
              <div>
                <label class="block text-[11px] font-bold mb-0.5">شكل الشعار</label>
                <select onchange="updateCpLayerProp('shape', this.value)" class="w-full rounded-lg border border-slate-300 px-2 py-1.5 font-bold">
                  <option value="circle" ${L.shape === 'circle' ? 'selected' : ''}>دائري بخلفية بيضاء</option>
                  <option value="raw" ${L.shape === 'raw' ? 'selected' : ''}>حر بدون خلفية</option>
                </select>
              </div>
              <div><label class="block text-[11px] font-bold">الحجم (${L.size}%)</label><input type="range" min="6" max="32" value="${L.size}" oninput="updateCpLayerProp('size', Number(this.value))" class="w-full accent-amber-500" /></div>
              <div><label class="block text-[11px] font-bold">أفقي X (${L.x}%)</label><input type="range" min="0" max="100" value="${L.x}" oninput="updateCpLayerProp('x', Number(this.value))" class="w-full accent-teal-600" /></div>
              <div><label class="block text-[11px] font-bold">رأسي Y (${L.y}%)</label><input type="range" min="0" max="100" value="${L.y}" oninput="updateCpLayerProp('y', Number(this.value))" class="w-full accent-teal-600" /></div>
              <div><label class="block text-[11px] font-bold">سمك الإطار (${L.borderWidth}px)</label><input type="range" min="0" max="12" value="${L.borderWidth}" oninput="updateCpLayerProp('borderWidth', Number(this.value))" class="w-full accent-teal-600" /></div>
              <div><label class="block text-[11px] font-bold">لون الإطار</label><input type="color" value="${L.borderColor}" oninput="updateCpLayerProp('borderColor', this.value)" class="w-full h-8 rounded cursor-pointer" /></div>
            </div>`;
          return;
        }

        // Text layers: multi-line textarea + gender tokens + Islamic cartouches
        const curText = (cpCustomTexts[cpActiveLayer] != null ? cpCustomTexts[cpActiveLayer] : (L.text || ''));
        const nameModeRow = cpActiveLayer === 'name'
          ? `<div>
              <label class="block text-[11px] font-bold mb-0.5">طريقة عرض الاسم</label>
              <select onchange="updateCpLayerProp('nameMode', this.value)" class="w-full rounded-lg border border-slate-300 px-2 py-1.5 font-bold">
                <option value="autofit" ${L.nameMode !== 'quad' ? 'selected' : ''}>الاسم الكامل (سطر واحد تلقائي)</option>
                <option value="quad" ${L.nameMode === 'quad' ? 'selected' : ''}>الاسم الرباعي فقط</option>
              </select>
            </div>`
          : '';
        const tokenChips = CP_STUDENT_TOKEN_BUTTONS.map(([tk, lbl]) =>
          `<button type="button" onclick="insertStudentTokenIntoCpLayer('${tk}', false)" title="إدراج ${lbl}" class="px-2 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-900 border border-teal-200 text-[10px] font-extrabold transition">+ ${lbl}</button>`
        ).join('');
        const ps = L.plaqueStyle || 'none';

        box.innerHTML = visToggle + `
          <div class="space-y-2.5">
            <div>
              <label class="block text-[11px] font-bold mb-0.5">✏️ النص (يدعم الكتابة على سطرين أو أكثر بزر Enter والالتفاف التلقائي):</label>
              <textarea id="cpActiveTextInput" rows="2" oninput="updateCpLayerText(this.value)" placeholder="اكتب النص هنا أو استخدم Enter لسطر جديد..." class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-bold leading-relaxed">${escapeHtml(curText)}</textarea>
            </div>
            <div class="rounded-xl bg-slate-50 border border-slate-200 p-2 space-y-1.5">
              <div class="text-[10px] font-black text-slate-600">📥 إدراج حقول الطالب والنوع الذكية (تتغيّر تلقائياً حسب مذكر/مؤنث):</div>
              <div class="flex flex-wrap gap-1">${tokenChips}</div>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-xl bg-amber-50/70 border border-amber-200 p-2.5">
              <div class="sm:col-span-2">
                <label class="block text-[11px] font-black mb-0.5">🎀 شكل الشريط / البرواز خلف النص (مكتبة مجانية بدون علامة مائية):</label>
                <select onchange="updateCpLayerProp('plaqueStyle', this.value)" class="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-bold">
                  <option value="none" ${ps === 'none' ? 'selected' : ''}>بدون برواز (نص حر)</option>
                  <optgroup label="براويز إسلامية متدرجة مذهّبة">
                    <option value="cartouche_purple" ${ps === 'cartouche_purple' ? 'selected' : ''}>إسلامي بنفسجي ملكي مذهّب</option>
                    <option value="cartouche_magenta" ${ps === 'cartouche_magenta' ? 'selected' : ''}>إسلامي فوشيا / وردي مذهّب</option>
                    <option value="cartouche_sky" ${ps === 'cartouche_sky' ? 'selected' : ''}>إسلامي سماوي أزرق مذهّب</option>
                    <option value="cartouche_green" ${ps === 'cartouche_green' ? 'selected' : ''}>إسلامي أخضر زمردي مذهّب</option>
                    <option value="cartouche_crimson" ${ps === 'cartouche_crimson' ? 'selected' : ''}>إسلامي عنابي مذهّب</option>
                    <option value="cartouche_navy" ${ps === 'cartouche_navy' ? 'selected' : ''}>إسلامي كحلي ملكي مذهّب</option>
                    <option value="cartouche_black" ${ps === 'cartouche_black' ? 'selected' : ''}>إسلامي أسود ملكي مذهّب</option>
                  </optgroup>
                  <optgroup label="أشرطة وكبسولات ملكية">
                    <option value="gold_ribbon" ${ps === 'gold_ribbon' ? 'selected' : ''}>شريط ذهبي معدني 3D بطيات</option>
                    <option value="crimson_royal" ${ps === 'crimson_royal' ? 'selected' : ''}>عنابي فاخر مزخرف بالذهب</option>
                    <option value="navy_gold_pill" ${ps === 'navy_gold_pill' ? 'selected' : ''}>كبسولة كحلية بإطار ذهبي وزخرفة</option>
                    <option value="emerald_gold_pill" ${ps === 'emerald_gold_pill' ? 'selected' : ''}>كبسولة زمردية بإطار ذهبي</option>
                    <option value="navy_sleek" ${ps === 'navy_sleek' ? 'selected' : ''}>كبسولة كحلية انسيابية</option>
                  </optgroup>
                </select>
              </div>
              <div>
                <div class="flex items-center justify-between">
                  <label class="text-[10px] font-black">لون مخصّص</label>
                  <button type="button" onclick="updateCpLayerProp('plaqueColor','')" class="text-[9px] font-extrabold text-rose-600 hover:underline">افتراضي</button>
                </div>
                <input type="color" value="${L.plaqueColor || '#4c0519'}" oninput="updateCpLayerProp('plaqueColor', this.value)" class="w-full h-8 rounded cursor-pointer mt-0.5" />
              </div>
              <div class="sm:col-span-3">
                <label class="block text-[11px] font-black mb-0.5">↕️ ارتفاع / سمك البرواز (${L.plaquePadY || 20}px)</label>
                <input type="range" min="10" max="58" value="${L.plaquePadY || 20}" oninput="updateCpLayerProp('plaquePadY', Number(this.value))" class="w-full accent-amber-500" />
              </div>
            </div>
            <div class="grid grid-cols-2 gap-2.5">
              ${nameModeRow}
              <div><label class="block text-[11px] font-bold">حجم الخط (${L.fontSize}px)</label><input type="range" min="16" max="90" value="${L.fontSize}" oninput="updateCpLayerProp('fontSize', Number(this.value))" class="w-full accent-amber-500" /></div>
              <div><label class="block text-[11px] font-bold">تباعد الأسطر (${(L.lineHeight || 1.3).toFixed(2)})</label><input type="range" min="1" max="2" step="0.05" value="${L.lineHeight || 1.3}" oninput="updateCpLayerProp('lineHeight', Number(this.value))" class="w-full accent-amber-500" /></div>
              <div><label class="block text-[11px] font-bold">أفقي X (${L.x}%)</label><input type="range" min="0" max="100" value="${L.x}" oninput="updateCpLayerProp('x', Number(this.value))" class="w-full accent-teal-600" /></div>
              <div><label class="block text-[11px] font-bold">رأسي Y (${L.y}%)</label><input type="range" min="0" max="100" value="${L.y}" oninput="updateCpLayerProp('y', Number(this.value))" class="w-full accent-teal-600" /></div>
              <div><label class="block text-[11px] font-bold">أقصى عرض (${L.maxW}%)</label><input type="range" min="20" max="96" value="${L.maxW}" oninput="updateCpLayerProp('maxW', Number(this.value))" class="w-full accent-teal-600" /></div>
              <div><label class="block text-[11px] font-bold">سمك التحديد (${L.strokeWidth}px)</label><input type="range" min="0" max="10" value="${L.strokeWidth}" oninput="updateCpLayerProp('strokeWidth', Number(this.value))" class="w-full accent-amber-500" /></div>
              <div><label class="block text-[11px] font-bold">لون النص</label><input type="color" value="${L.color}" oninput="updateCpLayerProp('color', this.value)" class="w-full h-8 rounded cursor-pointer" /></div>
              <div><label class="block text-[11px] font-bold">لون التحديد الخارجي</label><input type="color" value="${L.strokeColor}" oninput="updateCpLayerProp('strokeColor', this.value)" class="w-full h-8 rounded cursor-pointer" /></div>
            </div>
          </div>`;
      }

      // Direct hit-test click & drag on canvas
      function getCanvasPoint(ev) {
        const canvas = document.getElementById('achPosterCustomCanvas');
        if (!canvas) return null;
        const rect = canvas.getBoundingClientRect();
        return {
          x: ((ev.clientX - rect.left) / rect.width) * 1080,
          y: ((ev.clientY - rect.top) / rect.height) * 1080
        };
      }

      window.cpPointerDown = function (ev) {
        const pt = getCanvasPoint(ev);
        if (!pt) return;
        // 1) Check 4 corner resize handles of active layer first
        if (cpActiveLayer && cpLayers[cpActiveLayer]?.visible) {
          const activeHb = [...cpHitBoxes].reverse().find(h => h.key === cpActiveLayer);
          if (activeHb) {
            const x1 = activeHb.x - activeHb.w / 2 - 6, x2 = activeHb.x + activeHb.w / 2 + 6;
            const y1 = activeHb.y - activeHb.h / 2 - 6, y2 = activeHb.y + activeHb.h / 2 + 6;
            const corners = [[x1, y1], [x2, y1], [x1, y2], [x2, y2]];
            if (corners.some(([cx, cy]) => Math.hypot(pt.x - cx, pt.y - cy) <= 28)) {
              cpResizing = true;
              cpResizeStartDist = Math.max(20, Math.hypot(pt.x - activeHb.x, pt.y - activeHb.y));
              cpResizeInit = JSON.parse(JSON.stringify(cpLayers[cpActiveLayer]));
              return;
            }
          }
        }
        // 2) Hit-test layer boxes
        let hit = null;
        for (let i = cpHitBoxes.length - 1; i >= 0; i--) {
          const hb = cpHitBoxes[i];
          if (pt.x >= hb.x - hb.w / 2 && pt.x <= hb.x + hb.w / 2 && pt.y >= hb.y - hb.h / 2 && pt.y <= hb.y + hb.h / 2) {
            hit = hb;
            break;
          }
        }
        if (hit && cpLayers[hit.key]) {
          cpActiveLayer = hit.key;
          cpDragOffsetX = pt.x - (cpLayers[hit.key].x / 100) * 1080;
          cpDragOffsetY = pt.y - (cpLayers[hit.key].y / 100) * 1080;
          cpDragging = true;
          highlightCpLayerTabs();
          renderCpLayerControls();
          renderCustomPosterCanvas();
        } else if (cpLayers[cpActiveLayer] && cpLayers[cpActiveLayer].visible) {
          cpDragOffsetX = 0;
          cpDragOffsetY = 0;
          cpDragging = true;
          cpLayers[cpActiveLayer].x = Math.max(0, Math.min(100, Math.round((pt.x / 1080) * 100)));
          cpLayers[cpActiveLayer].y = Math.max(0, Math.min(100, Math.round((pt.y / 1080) * 100)));
          renderCustomPosterCanvas();
        }
      };

      window.cpPointerMove = function (ev) {
        if (!cpLayers[cpActiveLayer]) return;
        const pt = getCanvasPoint(ev);
        if (!pt) return;
        if (cpResizing && cpResizeInit) {
          const cx = (cpResizeInit.x / 100) * 1080, cy = (cpResizeInit.y / 100) * 1080;
          const dist = Math.max(20, Math.hypot(pt.x - cx, pt.y - cy));
          const ratio = dist / cpResizeStartDist;
          const L = cpLayers[cpActiveLayer];
          if (cpActiveLayer === 'photo') {
            L.w = Math.max(15, Math.min(100, Math.round((cpResizeInit.w || 38) * ratio)));
            L.h = Math.max(15, Math.min(100, Math.round((cpResizeInit.h || 50) * ratio)));
          } else if (cpActiveLayer === 'cert' || cpActiveLayer === 'logo') {
            L.size = Math.max(6, Math.min(65, Math.round((cpResizeInit.size || 20) * ratio)));
          } else {
            L.fontSize = Math.max(14, Math.min(100, Math.round((cpResizeInit.fontSize || 34) * ratio)));
          }
          renderCustomPosterCanvas();
          return;
        }
        if (!cpDragging) return;
        const nx = Math.max(0, Math.min(100, Math.round(((pt.x - cpDragOffsetX) / 1080) * 100)));
        const ny = Math.max(0, Math.min(100, Math.round(((pt.y - cpDragOffsetY) / 1080) * 100)));
        cpLayers[cpActiveLayer].x = nx;
        cpLayers[cpActiveLayer].y = ny;
        renderCustomPosterCanvas();
      };

      window.cpPointerUp = function () {
        if (cpDragging || cpResizing) {
          cpDragging = false;
          cpResizing = false;
          cpResizeInit = null;
          renderCpLayerControls();
        }
      };

      // Trace any of the 12 photo frame shapes (including the 4 exact Islamic gold frames)
      function traceCpPhotoShape(ctx, shape, w, h, radius) {
        const hw = w / 2, hh = h / 2;
        const r = Math.min(hw, hh);
        ctx.beginPath();

        if (shape === 'circle') {
          ctx.arc(0, 0, r, 0, Math.PI * 2);
        } else if (shape === 'oval') {
          ctx.ellipse(0, 0, hw, hh, 0, 0, Math.PI * 2);
        } else if (shape === 'rect') {
          ctx.rect(-hw, -hh, w, h);
        } else if (shape === 'diamond') {
          ctx.moveTo(0, -hh);
          ctx.lineTo(hw, 0);
          ctx.lineTo(0, hh);
          ctx.lineTo(-hw, 0);
          ctx.closePath();
        } else if (shape === 'hexagon') {
          for (let i = 0; i < 6; i++) {
            const ang = (Math.PI / 3) * i - Math.PI / 2;
            const px = Math.cos(ang) * hw, py = Math.sin(ang) * hh;
            if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.closePath();
        } else if (shape === 'shield') {
          ctx.moveTo(0, -hh);
          ctx.lineTo(hw, -hh * 0.65);
          ctx.lineTo(hw, hh * 0.12);
          ctx.quadraticCurveTo(hw * 0.85, hh * 0.72, 0, hh);
          ctx.quadraticCurveTo(-hw * 0.85, hh * 0.72, -hw, hh * 0.12);
          ctx.lineTo(-hw, -hh * 0.65);
          ctx.closePath();
        } else if (shape === 'arch') {
          const rad = Math.min(hw, hh * 0.9);
          ctx.moveTo(-hw, hh);
          ctx.lineTo(-hw, -hh + rad);
          ctx.arc(0, -hh + rad, hw, Math.PI, 0, false);
          ctx.lineTo(hw, hh);
          ctx.closePath();
        } else if (shape === 'islamic_8star') {
          // 8-pointed Rub el Hizb star (2 overlapping squares)
          const pts = 16;
          for (let i = 0; i < pts; i++) {
            const ang = (i * Math.PI) / 8 - Math.PI / 2;
            const radX = (i % 2 === 0) ? hw : hw * 0.76;
            const radY = (i % 2 === 0) ? hh : hh * 0.76;
            const px = Math.cos(ang) * radX, py = Math.sin(ang) * radY;
            if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.closePath();
        } else if (shape === 'scallop_flower') {
          // 8-petal scalloped Islamic flower rosette
          const petals = 8;
          for (let i = 0; i < petals; i++) {
            const a1 = (i * 2 * Math.PI) / petals - Math.PI / 2;
            const aMid = a1 + Math.PI / petals;
            const a2 = ((i + 1) * 2 * Math.PI) / petals - Math.PI / 2;
            const sx = Math.cos(a1) * hw * 0.74, sy = Math.sin(a1) * hh * 0.74;
            const cx = Math.cos(aMid) * hw * 1.12, cy = Math.sin(aMid) * hh * 1.12;
            const ex = Math.cos(a2) * hw * 0.74, ey = Math.sin(a2) * hh * 0.74;
            if (i === 0) ctx.moveTo(sx, sy);
            ctx.quadraticCurveTo(cx, cy, ex, ey);
          }
          ctx.closePath();
        } else if (shape === 'square_arch') {
          // Andalusian square with rounded cardinal arches
          const s = Math.min(hw, hh) * 0.68;
          ctx.moveTo(-s, -s);
          ctx.quadraticCurveTo(0, -hh * 1.18, s, -s);
          ctx.lineTo(s, -s);
          ctx.quadraticCurveTo(hw * 1.18, 0, s, s);
          ctx.quadraticCurveTo(0, hh * 1.18, -s, s);
          ctx.quadraticCurveTo(-hw * 1.18, 0, -s, -s);
          ctx.closePath();
        } else if (shape === 'quatrefoil') {
          // Ornate 4-lobe royal diamond quatrefoil
          ctx.moveTo(0, -hh);
          ctx.bezierCurveTo(hw * 0.25, -hh, hw * 0.25, -hh * 0.55, hw * 0.48, -hh * 0.48);
          ctx.bezierCurveTo(hw * 0.55, -hh * 0.25, hw, -hh * 0.25, hw, 0);
          ctx.bezierCurveTo(hw, hh * 0.25, hw * 0.55, hh * 0.25, hw * 0.48, hh * 0.48);
          ctx.bezierCurveTo(hw * 0.25, hh * 0.55, hw * 0.25, hh, 0, hh);
          ctx.bezierCurveTo(-hw * 0.25, hh, -hw * 0.25, hh * 0.55, -hw * 0.48, hh * 0.48);
          ctx.bezierCurveTo(-hw * 0.55, hh * 0.25, -hw, hh * 0.25, -hw, 0);
          ctx.bezierCurveTo(-hw, -hh * 0.25, -hw * 0.55, -hh * 0.25, -hw * 0.48, -hh * 0.48);
          ctx.bezierCurveTo(-hw * 0.25, -hh * 0.55, -hw * 0.25, -hh, 0, -hh);
          ctx.closePath();
        } else {
          ctx.roundRect(-hw, -hh, w, h, Math.max(0, radius ?? 26));
        }
      }

      function drawCpStudentPhoto(ctx, W, H, L) {
        if (!L.visible) return;
        const cx = (L.x / 100) * W, cy = (L.y / 100) * H;
        const pw = (L.w / 100) * W, ph = (L.h / 100) * H;
        const sh = L.shape || 'rounded';
        const isIslamicGold = ['islamic_8star', 'scallop_flower', 'square_arch', 'quatrefoil'].includes(sh);
        cpHitBoxes.push({ key: 'photo', x: cx, y: cy, w: pw, h: ph });

        ctx.save();
        ctx.translate(cx, cy);
        if (L.rotate) ctx.rotate((L.rotate * Math.PI) / 180);

        if ((L.shadowBlur ?? 18) > 0) {
          ctx.shadowColor = 'rgba(15, 23, 42, 0.32)';
          ctx.shadowBlur = L.shadowBlur ?? 18;
          ctx.shadowOffsetY = 8;
        }
        traceCpPhotoShape(ctx, sh, pw, ph, L.radius ?? 26);
        ctx.fillStyle = '#e2e8f0';
        ctx.fill();
        ctx.shadowColor = 'transparent';

        ctx.save();
        traceCpPhotoShape(ctx, sh, pw, ph, L.radius ?? 26);
        ctx.clip();
        if (posterPortraitImg) {
          const iw = posterPortraitImg.width, ih = posterPortraitImg.height;
          const sc = Math.max(pw / iw, ph / ih) * ((L.zoom || 100) / 100);
          const dw = iw * sc, dh = ih * sc;
          ctx.filter = `brightness(${L.brightness ?? 100}%) contrast(${L.contrast ?? 100}%) saturate(${L.saturate ?? 100}%) sepia(${L.warmth ?? 0}%)`;
          ctx.drawImage(posterPortraitImg, -dw / 2 + (L.offsetX || 0), -ph / 2 + (L.offsetY || 0), dw, dh);
          ctx.filter = 'none';
        }
        ctx.restore();

        if (L.borderWidth > 0) {
          if (isIslamicGold) {
            const g = ctx.createLinearGradient(-pw / 2, -ph / 2, pw / 2, ph / 2);
            g.addColorStop(0, '#8a5d10');
            g.addColorStop(0.25, '#f8e08a');
            g.addColorStop(0.5, '#fff6c9');
            g.addColorStop(0.75, '#c99327');
            g.addColorStop(1, '#784e0a');
            traceCpPhotoShape(ctx, sh, pw, ph, L.radius ?? 26);
            ctx.strokeStyle = L.borderColor && L.borderColor !== '#f59e0b' ? L.borderColor : g;
            ctx.lineWidth = Math.max(L.borderWidth * 1.6, 10);
            ctx.lineJoin = 'round';
            ctx.stroke();

            // Inner metallic highlight bevel
            traceCpPhotoShape(ctx, sh, pw - 8, ph - 8, L.radius ?? 26);
            ctx.strokeStyle = 'rgba(255, 250, 220, 0.78)';
            ctx.lineWidth = 2.4;
            ctx.stroke();
          } else {
            traceCpPhotoShape(ctx, sh, pw, ph, L.radius ?? 26);
            ctx.strokeStyle = L.borderColor || '#f59e0b';
            ctx.lineWidth = L.borderWidth;
            ctx.lineJoin = 'round';
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      function wrapCpTextLines(ctx, text, maxPx) {
        const paragraphs = String(text || '').split('\n');
        const lines = [];
        paragraphs.forEach(p => {
          const words = p.trim().split(/\s+/).filter(Boolean);
          if (!words.length) { lines.push(''); return; }
          let cur = words[0];
          for (let i = 1; i < words.length; i++) {
            const test = cur + ' ' + words[i];
            if (ctx.measureText(test).width <= maxPx) {
              cur = test;
            } else {
              lines.push(cur);
              cur = words[i];
            }
          }
          lines.push(cur);
        });
        return lines;
      }

      window.renderCustomPosterCanvas = function () {
        const canvas = document.getElementById('achPosterCustomCanvas');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const W = 1080, H = 1080;
        cpHitBoxes = [];
        ctx.clearRect(0, 0, W, H);

        const bp = CP_BG_PRESETS[cpBgPreset];
        if (!cpBgImg || bp) {
          const g = ctx.createLinearGradient(0, 0, W, H);
          if (bp) {
            g.addColorStop(0, bp.c1);
            g.addColorStop(1, bp.c2);
          } else {
            g.addColorStop(0, '#fffdf7');
            g.addColorStop(1, '#fef3c7');
          }
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, W, H);
          if (bp && bp.bottomDark) {
            ctx.fillStyle = bp.c3;
            ctx.fillRect(28, 818, W - 56, 232);
          }
          if (bp) {
            ctx.strokeStyle = bp.border;
            ctx.lineWidth = 10;
            ctx.strokeRect(18, 18, W - 36, H - 36);
            ctx.lineWidth = 3;
            ctx.strokeRect(32, 32, W - 64, H - 64);
          }
        }

        if (cpLayers.photo.order === 'behind') drawCpStudentPhoto(ctx, W, H, cpLayers.photo);

        if (cpBgImg && !bp) {
          ctx.drawImage(cpBgImg, 0, 0, W, H);
        }

        if (cpLayers.photo.order !== 'behind') drawCpStudentPhoto(ctx, W, H, cpLayers.photo);

        // Certificate layer
        const lc = cpLayers.cert;
        if (lc && lc.visible && posterCertImg) {
          const cw = (lc.size / 100) * W;
          const ratio = posterCertImg.height / posterCertImg.width;
          const ch = cw * ratio;
          const cx = (lc.x / 100) * W, cy = (lc.y / 100) * H;
          cpHitBoxes.push({ key: 'cert', x: cx, y: cy, w: cw, h: ch });
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(((lc.rotate || 0) * Math.PI) / 180);
          ctx.shadowColor = 'rgba(0,0,0,0.35)';
          ctx.shadowBlur = 18;
          ctx.fillStyle = lc.borderColor || '#ffffff';
          ctx.fillRect(-cw / 2 - lc.borderWidth, -ch / 2 - lc.borderWidth, cw + lc.borderWidth * 2, ch + lc.borderWidth * 2);
          ctx.shadowBlur = 0;
          ctx.drawImage(posterCertImg, -cw / 2, -ch / 2, cw, ch);
          ctx.restore();
        }

        // School Logo layer
        const ll = cpLayers.logo;
        if (ll && ll.visible && posterLogoImg) {
          const ls = (ll.size / 100) * W;
          const lx = (ll.x / 100) * W, ly = (ll.y / 100) * H;
          cpHitBoxes.push({ key: 'logo', x: lx, y: ly, w: ls, h: ls });
          ctx.save();
          if (ll.shape === 'circle') {
            ctx.beginPath(); ctx.arc(lx, ly, ls / 2, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.clip();
          }
          ctx.drawImage(posterLogoImg, lx - ls / 2, ly - ls / 2, ls, ls);
          ctx.restore();
          if (ll.shape === 'circle' && ll.borderWidth > 0) {
            ctx.strokeStyle = ll.borderColor || '#f59e0b';
            ctx.lineWidth = ll.borderWidth;
            ctx.beginPath(); ctx.arc(lx, ly, ls / 2, 0, Math.PI * 2); ctx.stroke();
          }
        }

        // Text layers (multi-line + plaques + Islamic cartouches)
        ctx.direction = 'rtl';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        getAllCpLayerKeys().filter(k => !['photo', 'cert', 'logo'].includes(k)).forEach(k => {
          const L = cpLayers[k];
          if (!L || !L.visible) return;
          let txt = resolveCpTokens(cpCustomTexts[k] != null ? cpCustomTexts[k] : (L.text || ''));
          if (k === 'name' && !String(cpCustomTexts[k] || '').includes('{{') && !txt.includes('\n')) {
            txt = formatDisplayStudentName(txt, L.nameMode || 'autofit');
          }
          if (!txt.trim()) return;
          const maxPx = (L.maxW / 100) * W;
          let size = L.fontSize || 34;
          const lhMult = L.lineHeight || 1.3;
          let lines = [];

          if (k === 'name' && !txt.includes('\n')) {
            while (size > 14) {
              ctx.font = `900 ${size}px Cairo, sans-serif`;
              if (ctx.measureText(txt).width <= maxPx) break;
              size -= 2;
            }
            lines = [txt];
          } else {
            ctx.font = `900 ${size}px Cairo, sans-serif`;
            lines = wrapCpTextLines(ctx, txt, maxPx);
          }

          ctx.font = `900 ${size}px Cairo, sans-serif`;
          const maxLineW = Math.max(...lines.map(ln => ctx.measureText(ln).width), 120);
          const lineStep = size * lhMult;
          const totalTextH = lines.length > 1 ? (lines.length - 1) * lineStep + size : size;
          const tx = (L.x / 100) * W, ty = (L.y / 100) * H;

          let boxW = maxLineW + 24, boxH = totalTextH + 20;
          if (L.plaqueStyle && L.plaqueStyle !== 'none') {
            const dim = drawCpTextPlaque(ctx, L.plaqueStyle, tx, ty, maxLineW, size, maxPx, L.plaquePadY || 20, totalTextH, L.plaqueColor || '');
            boxW = dim.w;
            boxH = dim.h;
          }
          cpHitBoxes.push({ key: k, x: tx, y: ty, w: Math.max(boxW, 120), h: Math.max(boxH, 46) });

          const startY = ty - ((lines.length - 1) * lineStep) / 2;
          lines.forEach((ln, i) => {
            const ly = startY + i * lineStep;
            if (L.strokeWidth > 0) {
              ctx.strokeStyle = L.strokeColor || '#000000';
              ctx.lineWidth = L.strokeWidth;
              ctx.lineJoin = 'round';
              ctx.strokeText(ln, tx, ly);
            }
            ctx.fillStyle = L.color || '#0f172a';
            ctx.fillText(ln, tx, ly);
          });
        });
        ctx.textBaseline = 'alphabetic';

        // Preview-only subtle selection highlight around active layer
        if (!cpSuppressSelection && cpActiveLayer) {
          const activeHb = [...cpHitBoxes].reverse().find(h => h.key === cpActiveLayer);
          if (activeHb) {
            ctx.save();
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 3;
            ctx.setLineDash([10, 8]);
            const sx1 = activeHb.x - activeHb.w / 2 - 6, sy1 = activeHb.y - activeHb.h / 2 - 6;
            const sw = activeHb.w + 12, sh = activeHb.h + 12;
            ctx.strokeRect(sx1, sy1, sw, sh);
            ctx.setLineDash([]);
            [[sx1, sy1], [sx1 + sw, sy1], [sx1, sy1 + sh], [sx1 + sw, sy1 + sh]].forEach(([hx, hy]) => {
              ctx.beginPath(); ctx.arc(hx, hy, 11, 0, Math.PI * 2);
              ctx.fillStyle = '#ffffff'; ctx.fill();
              ctx.strokeStyle = '#0284c7'; ctx.lineWidth = 3.5; ctx.stroke();
            });
            ctx.restore();
          }
        }
      };

      window.downloadCustomPosterPng = async function (alsoMarkPublished = false) {
        if (!posterAchTarget) return;
        const canvas = document.getElementById('achPosterCustomCanvas');
        if (!canvas) return;
        cpSuppressSelection = true;
        renderCustomPosterCanvas();
        const dataUrl = canvas.toDataURL('image/png');
        cpSuppressSelection = false;
        renderCustomPosterCanvas();

        const link = document.createElement('a');
        link.download = `بوستر_${sanitizeZipName(posterAchTarget.student_name)}.png`;
        link.href = dataUrl;
        link.click();
        if (alsoMarkPublished) {
          currentDetailAch = posterAchTarget;
          await updateAchStatus('تم النشر');
        } else if (typeof showToast === 'function') {
          showToast('🖼️ تم تحميل البوستر (PNG 1:1) بنجاح بدون إطار التحديد ✓');
        }
      };

      // ================= V.44.1: BULK POSTER EXPORT (ZIP) =================
      let bulkPosterTargetIds = [];
      let bulkPosterUseCurrentLayout = false;
      let bulkPosterRunning = false;

      window.openBulkPosterModal = async function (idsArr, preferCurrent = false) {
        const ids = Array.isArray(idsArr) && idsArr.length
          ? idsArr
          : (typeof selectedAchIds !== 'undefined' ? Array.from(selectedAchIds) : []);
        if (!ids.length) {
          if (typeof showToast === 'function') showToast('حدد طالباً واحداً على الأقل من الجدول أولاً.');
          return;
        }
        if (typeof JSZip === 'undefined') {
          alert('مكتبة JSZip غير محملة حالياً.');
          return;
        }
        bulkPosterTargetIds = ids;
        bulkPosterUseCurrentLayout = !!preferCurrent;
        cpTemplates = Array.isArray(currentSettings?.poster_templates)
          ? JSON.parse(JSON.stringify(currentSettings.poster_templates))
          : [];

        const lbl = document.getElementById('bulkPosterTargetLabel');
        if (lbl) lbl.textContent = `سيتم توليد وتحميل بوسترات (1:1 PNG) لعدد (${ids.length}) طالب داخل ملف ZIP واحد`;

        const sel = document.getElementById('bulkPosterTplMode');
        if (sel) {
          const opts = [];
          if (preferCurrent) {
            opts.push('<option value="__current__">🎨 استخدام التصميم والتعديلات المفتوحة حالياً في المحرر</option>');
          }
          if (cpTemplates.length) {
            opts.push('<option value="__auto__">✨ اختيار القالب تلقائياً لكل طالب حسب وسوم مجاله (موصى به)</option>');
            cpTemplates.forEach(t => {
              const tagsCnt = Array.isArray(t.tags) && t.tags.length ? ` (${t.tags.length} وسم)` : '';
              opts.push(`<option value="${escapeHtml(t.id)}">🗂️ قالب ثابت: ${escapeHtml(t.name)}${tagsCnt}</option>`);
            });
          } else if (!preferCurrent) {
            opts.push('<option value="__default__">✨ التصميم الافتراضي الفاخر (كريمي/ذهبي + براويز إسلامية)</option>');
          }
          sel.innerHTML = opts.join('');
        }

        document.getElementById('bulkPosterProgressWrap')?.classList.add('hidden');
        const btn = document.getElementById('bulkPosterStartBtn');
        if (btn) { btn.disabled = false; btn.textContent = '⬇️ إنشاء وتحميل ملف البوسترات (ZIP)'; }
        document.getElementById('achBulkPosterModal')?.classList.remove('hidden');
      };

      window.closeBulkPosterModal = function () {
        if (bulkPosterRunning) return;
        document.getElementById('achBulkPosterModal')?.classList.add('hidden');
      };

      function canvasToPngBlob(canvas) {
        return new Promise(resolve => {
          canvas.toBlob(blob => resolve(blob), 'image/png');
        });
      }

      window.runBulkPosterExport = async function () {
        if (bulkPosterRunning) return;
        const students = bulkPosterTargetIds
          .map(id => allAchievements.find(x => x.id === id))
          .filter(Boolean);
        if (!students.length) return;

        const mode = document.getElementById('bulkPosterTplMode')?.value || '__auto__';
        const includeCaptions = !!document.getElementById('bulkPosterIncludeCaptions')?.checked;
        const markPublished = !!document.getElementById('bulkPosterMarkPublished')?.checked;

        const progWrap = document.getElementById('bulkPosterProgressWrap');
        const progBar = document.getElementById('bulkPosterProgressBar');
        const progText = document.getElementById('bulkPosterProgressText');
        const progPct = document.getElementById('bulkPosterProgressPct');
        const btn = document.getElementById('bulkPosterStartBtn');
        const genderSel = document.getElementById('achPosterGender');
        const canvas = document.getElementById('achPosterCustomCanvas');
        if (!canvas) { alert('لوحة التصميم غير متاحة.'); return; }

        // Snapshot current studio state so we can restore it cleanly after batch export
        const snap = {
          ach: posterAchTarget,
          portrait: posterPortraitImg,
          cert: posterCertImg,
          logo: posterLogoImg,
          bgImg: cpBgImg,
          bgPreset: cpBgPreset,
          layers: JSON.parse(JSON.stringify(cpLayers)),
          order: [...cpCustomOrder],
          texts: JSON.parse(JSON.stringify(cpCustomTexts)),
          gender: genderSel ? genderSel.value : 'm',
          activeTplId: cpActiveTplId
        };

        bulkPosterRunning = true;
        if (btn) { btn.disabled = true; btn.textContent = '⏳ جارٍ تجهيز البوسترات...'; }
        progWrap?.classList.remove('hidden');

        try {
          const zip = new JSZip();
          const tplImgCache = {};
          const captionsList = [];

          // Ensure school logo is loaded once
          const logoUrl = (typeof currentSettings !== 'undefined' && currentSettings?.right_logo_url) ? currentSettings.right_logo_url : '';
          if (logoUrl && !posterLogoImg) posterLogoImg = await urlToImageSafe(logoUrl);

          const applyTemplateForStudent = async (tpl) => {
            if (!tpl) {
              if (mode === '__current__') {
                cpBgImg = snap.bgImg;
                cpBgPreset = snap.bgPreset;
                cpLayers = JSON.parse(JSON.stringify(snap.layers));
                cpCustomOrder = [...snap.order];
                cpCustomTexts = JSON.parse(JSON.stringify(snap.texts));
              } else {
                cpBgImg = null;
                cpBgPreset = 'cream_gold';
                loadBuiltinPresetIntoCustomStudio(true);
              }
              return;
            }
            const defs = getDefaultPosterLayers();
            cpLayers = {};
            Object.keys(defs).forEach(k => {
              cpLayers[k] = Object.assign({}, defs[k], (tpl.layers && tpl.layers[k]) ? tpl.layers[k] : {});
              if (cpLayers[k].shape === 'rect' && cpLayers[k].radius == null) cpLayers[k].radius = 0;
            });
            cpCustomTexts = { name: '{{student_name}}', rank: '{{rank_title}}', champ: 'في {{championship_name}}', extra: 'الصف: {{grade}} — {{section}}', patron: 'تحت رعاية: {{patron}}' };
            if (tpl.layers) {
              Object.keys(tpl.layers).forEach(k => {
                if (isStaticCpLayer(k)) {
                  cpLayers[k] = Object.assign({}, tpl.layers[k]);
                  cpCustomTexts[k] = tpl.layers[k].text || '';
                } else if (tpl.layers[k] && tpl.layers[k].text && tpl.layers[k].text.includes('{{')) {
                  cpCustomTexts[k] = tpl.layers[k].text;
                }
              });
            }
            const allKeys = Object.keys(cpLayers);
            if (Array.isArray(tpl.layerOrder) && tpl.layerOrder.length) {
              cpCustomOrder = tpl.layerOrder.filter(k => allKeys.includes(k));
              allKeys.forEach(k => { if (!cpCustomOrder.includes(k)) cpCustomOrder.push(k); });
            } else {
              cpCustomOrder = [...CP_DEFAULT_ORDER, ...allKeys.filter(k => !CP_DEFAULT_ORDER.includes(k))];
            }
            cpBgPreset = tpl.bgPreset || 'none';
            if (tpl.url) {
              if (!(tpl.url in tplImgCache)) tplImgCache[tpl.url] = await urlToImageSafe(tpl.url);
              cpBgImg = tplImgCache[tpl.url];
            } else {
              cpBgImg = null;
            }
          };

          cpSuppressSelection = true;
          for (let i = 0; i < students.length; i++) {
            const st = students[i];
            const pct = Math.round((i / students.length) * 100);
            if (progText) progText.textContent = `جارٍ تجهيز (${i + 1} / ${students.length}): ${st.student_name}`;
            if (progPct) progPct.textContent = `${pct}%`;
            if (progBar) progBar.style.width = `${pct}%`;

            posterAchTarget = st;
            if (genderSel) genderSel.value = guessStudentGender(st.student_name);

            // Load student portrait & certificate
            posterPortraitImg = null;
            if (st.photo_4x6_url) {
              try {
                const pBlob = await fetchStorageBlob('student-documents', st.photo_4x6_url);
                posterPortraitImg = await blobToImage(pBlob);
              } catch (_) {}
            }
            posterCertImg = null;
            if (st.certificate_url) {
              try {
                const cBlob = await fetchStorageBlob('student-documents', st.certificate_url);
                posterCertImg = await blobToImage(cBlob);
              } catch (_) {}
            }

            // Pick template
            let chosenTpl = null;
            if (mode === '__current__' || mode === '__default__') {
              chosenTpl = null;
            } else if (mode === '__auto__') {
              const match = getBestMatchingTemplate(st);
              chosenTpl = match.tpl || null;
            } else {
              chosenTpl = cpTemplates.find(t => t.id === mode) || null;
            }
            await applyTemplateForStudent(chosenTpl);

            // Render & export PNG blob
            renderCustomPosterCanvas();
            const blob = await canvasToPngBlob(canvas);
            const idxStr = String(i + 1).padStart(2, '0');
            if (blob) {
              zip.file(`${idxStr}_${sanitizeZipName(st.student_name)}.png`, blob);
            }
            if (markPublished) {
              st._posterBlob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.85));
            }

            if (includeCaptions) {
              captionsList.push(`========== ${idxStr}: ${st.student_name} ==========\n${buildFacebookCaption(st)}\n`);
            }
          }

          if (includeCaptions && captionsList.length) {
            zip.file('نصوص_منشورات_فيسبوك.txt', '\uFEFF' + captionsList.join('\n'));
          }

          if (progText) progText.textContent = 'جارٍ ضغط ملف ZIP النهائي...';
          if (progPct) progPct.textContent = '100%';
          if (progBar) progBar.style.width = '100%';

          const zipBlob = await zip.generateAsync({ type: 'blob' });
          const dStr = new Date().toISOString().slice(0, 10);
          const url = URL.createObjectURL(zipBlob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `بوسترات_التهنئة_${dStr}_${students.length}_طالب.zip`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 4000);

          if (markPublished) {
            for (const st of students) {
              if (st._posterBlob && sb) {
                const pubPath = `honor-roll/${st.id}.jpg`;
                const { error: upErr } = await sb.storage.from('school-branding').upload(pubPath, st._posterBlob, { contentType: 'image/jpeg', upsert: true });
                if (!upErr) {
                  const { data: pubData } = sb.storage.from('school-branding').getPublicUrl(pubPath);
                  const pubUrl = pubData?.publicUrl ? `${pubData.publicUrl}?v=${Date.now()}` : '';
                  if (pubUrl) {
                    await sb.from('student_achievements').update({ status: 'تم النشر', public_photo_url: pubUrl }).eq('id', st.id);
                    st.public_photo_url = pubUrl;
                    st.status = 'تم النشر';
                  }
                }
                delete st._posterBlob;
              }
            }
            if (typeof loadAchievementsAdmin === 'function') await loadAchievementsAdmin(false);
          } else if (typeof showToast === 'function') {
            showToast(`📦 تم تحميل ${students.length} بوستر داخل ملف ZIP بنجاح ✓`);
          }
          document.getElementById('achBulkPosterModal')?.classList.add('hidden');
        } catch (err) {
          console.error(err);
          alert('حدث خطأ أثناء التحميل الجماعي: ' + (err?.message || err));
        } finally {
          // Restore previous studio state cleanly
          cpSuppressSelection = false;
          posterAchTarget = snap.ach;
          posterPortraitImg = snap.portrait;
          posterCertImg = snap.cert;
          posterLogoImg = snap.logo;
          cpBgImg = snap.bgImg;
          cpBgPreset = snap.bgPreset;
          cpLayers = snap.layers;
          cpCustomOrder = snap.order;
          cpCustomTexts = snap.texts;
          cpActiveTplId = snap.activeTplId;
          if (genderSel) genderSel.value = snap.gender;
          renderCustomPosterCanvas();
          bulkPosterRunning = false;
          if (btn) { btn.disabled = false; btn.textContent = '⬇️ إنشاء وتحميل ملف البوسترات (ZIP)'; }
        }
      };

      // ================= V.44.2: MULTI-LAYER CERTIFICATE STUDIO (AUTO-MATCH + DIRECT DRAG + BATCH ZIP) =================
      let certTargetIds = [];
      let certTemplates = [];
      let activeCertTemplateId = '';
      let activeCertBgImg = null;
      let certLayers = {};
      let certActiveLayer = 'name';
      let certHitBoxes = [];
      let certSuppressSelection = false;
      let certDragging = false;
      let certResizing = false;
      let certResizeStartDist = 0;
      let certResizeInit = null;
      let certDragOffX = 0;
      let certDragOffY = 0;
      const certImgCache = {};

      const CERT_LAYER_ICONS = {
        name: '👤', grade: '🎓', reason: '🥇', champ: '🏆', date: '📅',
        code: '🔑', patron: '🎖️', qr: '📱', photo: '📸'
      };

      function getDefaultCertLayers() {
        return {
          name:   { visible: true,  label: 'اسم الطالب',       x: 50, y: 46, maxW: 72, fontSize: 58, lineHeight: 1.25, color: '#0f172a', strokeColor: '#ffffff', strokeWidth: 0, nameMode: 'autofit', text: '{{student_name}}' },
          grade:  { visible: false, label: 'الصف / القسم',     x: 50, y: 55, maxW: 60, fontSize: 28, lineHeight: 1.25, color: '#0f766e', strokeColor: '#ffffff', strokeWidth: 0, text: 'الصف: {{grade}} — {{section}}' },
          reason: { visible: false, label: 'سبب التكريم/المركز', x: 50, y: 63, maxW: 74, fontSize: 30, lineHeight: 1.35, color: '#b45309', strokeColor: '#ffffff', strokeWidth: 0, text: 'بمناسبة {{got_word}} على {{rank_title}}' },
          champ:  { visible: false, label: 'البطولة/المبادرة',  x: 50, y: 71, maxW: 72, fontSize: 28, lineHeight: 1.3,  color: '#1e293b', strokeColor: '#ffffff', strokeWidth: 0, text: 'في {{championship_name}}' },
          date:   { visible: false, label: 'التاريخ',          x: 78, y: 84, maxW: 30, fontSize: 22, lineHeight: 1.2,  color: '#334155', strokeColor: '#ffffff', strokeWidth: 0, text: '{{achievement_date}}' },
          code:   { visible: false, label: 'كود التوثيق',      x: 22, y: 84, maxW: 30, fontSize: 20, lineHeight: 1.2,  color: '#92400e', strokeColor: '#ffffff', strokeWidth: 0, text: 'كود: {{achievement_code}}' },
          patron: { visible: false, label: 'راعي التكريم',     x: 50, y: 88, maxW: 50, fontSize: 24, lineHeight: 1.25, color: '#0f172a', strokeColor: '#ffffff', strokeWidth: 0, text: '{{patron}}' },
          qr:     { visible: false, label: 'رمز QR للتحقق',    x: 11, y: 82, size: 120 },
          photo:  { visible: false, label: 'صورة الطالب',      x: 86, y: 30, size: 160, shape: 'circle', borderWidth: 5, borderColor: '#d4a135' }
        };
      }

      function normalizeCertLayersFromTpl(tpl) {
        const defs = getDefaultCertLayers();
        const out = {};
        if (tpl && tpl.layers && typeof tpl.layers === 'object') {
          Object.keys(defs).forEach(k => {
            out[k] = Object.assign({}, defs[k], tpl.layers[k] || {});
          });
          Object.keys(tpl.layers).forEach(k => {
            if (k.startsWith('static_')) out[k] = Object.assign({}, tpl.layers[k]);
          });
          return out;
        }
        // Seamless migration from older single-name templates
        Object.keys(defs).forEach(k => { out[k] = Object.assign({}, defs[k]); });
        if (tpl) {
          out.name.x = tpl.x ?? 50;
          out.name.y = tpl.y ?? 48;
          out.name.fontSize = tpl.size ?? 56;
          out.name.color = tpl.color || '#0f172a';
          out.name.nameMode = tpl.nameMode || 'autofit';
          out.qr.visible = Boolean(tpl.showQr);
        }
        return out;
      }

      function getCertTokenMap(a) {
        const s = a || allAchievements.find(x => x.id === certTargetIds[0]) || {};
        const patron = getPatronInfo();
        const isF = (document.getElementById('certGender')?.value || guessStudentGender(s.student_name)) === 'f';
        return {
          student_name: s.student_name || 'اسم الطالب التجريبي الرباعي',
          student_quad: formatDisplayStudentName(s.student_name || 'اسم الطالب التجريبي الرباعي', 'quad'),
          grade: s.grade || '',
          stage: s.stage || '',
          section: s.section || '',
          championship_name: s.championship_name || '',
          rank_title: s.rank_title || '',
          category: s.category || '',
          level: s.level || '',
          organizer: s.organizer || '',
          achievement_date: s.achievement_date || '',
          details: s.details || '',
          achievement_code: s.achievement_code || 'ACH-2026-0001',
          school_name: getCleanSchoolNameOnly(),
          patron: `${patron.name} — ${patron.title}`,
          hero_word: isF ? 'للبطلة' : 'للبطل',
          student_word: isF ? 'للطالبة' : 'للطالب',
          got_word: isF ? 'حصولها' : 'حصوله',
          completed_word: isF ? 'إتمامها' : 'إتمامه',
          his_her: isF ? 'لها' : 'له'
        };
      }

      function resolveCertTokens(raw, a) {
        const map = getCertTokenMap(a);
        return String(raw || '').replace(/\{\{(\w+)\}\}/g, (_, key) => (key in map ? map[key] : ''));
      }

      function getBestMatchingCertTemplate(ach) {
        if (!certTemplates.length || !ach) return { tpl: certTemplates[0] || null, reason: '' };
        const cat = String(ach.category || '').toLowerCase();
        const text = `${ach.category || ''} ${ach.championship_name || ''} ${ach.rank_title || ''} ${ach.details || ''}`.toLowerCase();
        let best = null, bestScore = 0, bestLbl = '';
        certTemplates.forEach(tpl => {
          const tags = Array.isArray(tpl.tags) ? tpl.tags : [];
          let score = 0, matchedLbl = '';
          tags.forEach(tid => {
            const def = (typeof CP_DOMAIN_TAGS !== 'undefined' ? CP_DOMAIN_TAGS : []).find(x => x[0] === tid);
            if (!def) return;
            const [key, lbl, kws] = def;
            if (key === 'general') { if (score < 1) { score = 1; matchedLbl = lbl; } return; }
            if (cat && kws.some(kw => cat.includes(kw))) { score += 10; matchedLbl = lbl; }
            const hits = kws.filter(kw => text.includes(kw)).length;
            if (hits > 0) { score += 3 * hits; if (!matchedLbl) matchedLbl = lbl; }
          });
          // Also check template name keywords!
          if (!score && tpl.name) {
            const tname = String(tpl.name).toLowerCase();
            if (cat && tname.includes(cat)) { score = 6; matchedLbl = tpl.name; }
          }
          if (score > bestScore) { bestScore = score; best = tpl; bestLbl = matchedLbl; }
        });
        if (best && bestScore >= 3) return { tpl: best, reason: `اختيار تلقائي: ${bestLbl}` };
        if (best && bestScore >= 1) return { tpl: best, reason: `نموذج عام: ${best.name}` };
        return { tpl: certTemplates[0], reason: '' };
      }

      function getHonorRollQrUrl(achCode) {
        const base = window.location.href.replace(/[^/]*$/, 'honor-roll.html');
        const target = `${base}?code=${encodeURIComponent(achCode || '')}`;
        return `https://api.qrserver.com/v1/create-qr-code/?size=200x200&margin=4&data=${encodeURIComponent(target)}`;
      }

      window.openCertStudio = async function (idsArr) {
        try {
          const modal = document.getElementById('achCertModal');
          if (!modal) {
            alert('تعذر العثور على نافذة استوديو الشهادات في الصفحة (يرجى عمل تحديث قوي Ctrl+Shift+R).');
            return;
          }
          // V.44.6: Force visibility above all other modals immediately
          modal.classList.remove('hidden');
          modal.style.zIndex = '9999';
          modal.style.display = 'flex';

          certTargetIds = Array.isArray(idsArr) && idsArr.length
            ? idsArr
            : (currentDetailAch ? [currentDetailAch.id] : (allAchievements[0] ? [allAchievements[0].id] : []));
          const sample = allAchievements.find(x => x.id === certTargetIds[0]);

          const lbl = document.getElementById('certTargetLabel');
          if (lbl) {
            if (certTargetIds.length > 1) lbl.textContent = `طباعة / تحميل جماعي لعدد (${certTargetIds.length}) طالب محدد دفعة واحدة`;
            else if (sample) lbl.textContent = `الطالب المحدد: ${sample.student_name} — ${sample.championship_name || ''}`;
            else lbl.textContent = 'إدارة وتجهيز نماذج شهادات التقدير الخاصة';
          }

          const gSel = document.getElementById('certGender');
          if (gSel && sample && typeof guessStudentGender === 'function') gSel.value = guessStudentGender(sample.student_name);

          const batchBtn = document.getElementById('certBatchZipBtn');
          const batchCnt = document.getElementById('certBatchZipCount');
          if (batchBtn && batchCnt) {
            batchCnt.textContent = certTargetIds.length;
            batchBtn.classList.toggle('hidden', certTargetIds.length < 2);
          }

          certTemplates = Array.isArray(currentSettings?.certificate_templates)
            ? JSON.parse(JSON.stringify(currentSettings.certificate_templates))
            : [];

          const badge = document.getElementById('certAutoMatchBadge');
          if (badge) { badge.classList.add('hidden'); badge.textContent = ''; }
          if (certTemplates.length && sample && typeof getBestMatchingCertTemplate === 'function') {
            const m = getBestMatchingCertTemplate(sample);
            if (m && m.tpl) {
              activeCertTemplateId = m.tpl.id;
              if (m.reason && badge) { badge.textContent = `✨ ${m.reason}`; badge.classList.remove('hidden'); }
            }
          }

          certLayers = normalizeCertLayersFromTpl(certTemplates.find(t => t.id === activeCertTemplateId));
          populateCertTplSelect();
          renderCertTplTags();
          renderCertLayerTabs();
          renderCertLayerControls();
          window.setCertMode(certTemplates.length ? 'custom' : 'builtin');
        } catch (err) {
          console.error('openCertStudio error:', err);
          alert('تعذر فتح استوديو الشهادات: ' + (err?.message || err));
        }
      };

      window.closeCertStudio = function () {
        const modal = document.getElementById('achCertModal');
        if (modal) {
          modal.classList.add('hidden');
          modal.style.display = 'none';
        }
      };

      // V.44.7: Safe global wrappers so inline onclick handlers never touch IIFE-scoped variables
      window.openCertStudioForSelected = function () {
        return window.openCertStudio(Array.from(selectedAchIds));
      };
      window.openCertStudioForCurrent = function () {
        return window.openCertStudio(currentDetailAch ? [currentDetailAch.id] : null);
      };
      window.openBulkPosterForSelected = function () {
        if (typeof window.openBulkPosterModal === 'function') {
          return window.openBulkPosterModal(Array.from(selectedAchIds));
        }
      };

      window.setCertMode = function (mode) {
        const isCustom = mode === 'custom';
        document.getElementById('certBuiltinPane')?.classList.toggle('hidden', isCustom);
        document.getElementById('certCustomPane')?.classList.toggle('hidden', !isCustom);
        const bb = document.getElementById('certModeBtn_builtin');
        const bc = document.getElementById('certModeBtn_custom');
        if (bb) bb.className = !isCustom
          ? 'px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black transition'
          : 'px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold transition';
        if (bc) bc.className = isCustom
          ? 'px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black transition'
          : 'px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold transition';
        if (isCustom && typeof window.renderCustomCertPreview === 'function') window.renderCustomCertPreview();
      };

      function renderCertTplTags() {
        const wrap = document.getElementById('certTplTagsWrap');
        if (!wrap || typeof CP_DOMAIN_TAGS === 'undefined') return;
        const tpl = certTemplates.find(t => t.id === activeCertTemplateId);
        const curTags = (tpl && Array.isArray(tpl.tags)) ? tpl.tags : [];
        wrap.innerHTML = CP_DOMAIN_TAGS.map(([key, lbl]) => {
          const active = curTags.includes(key);
          const cls = active
            ? 'bg-teal-700 text-white border-teal-800 shadow-sm'
            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100';
          return `<button type="button" onclick="toggleCertTplTag('${key}')" ${!tpl ? 'disabled' : ''} class="px-2 py-1 rounded-lg border text-[10px] font-extrabold transition ${cls} ${!tpl ? 'opacity-50 cursor-not-allowed' : ''}">${active ? '✓ ' : ''}${lbl}</button>`;
        }).join('');
      }

      window.toggleCertTplTag = function (tagKey) {
        const tpl = certTemplates.find(t => t.id === activeCertTemplateId);
        if (!tpl) { if (typeof showToast === 'function') showToast('ارفع أو اختر نموذج شهادة أولاً'); return; }
        if (!Array.isArray(tpl.tags)) tpl.tags = [];
        if (tpl.tags.includes(tagKey)) tpl.tags = tpl.tags.filter(t => t !== tagKey);
        else tpl.tags.push(tagKey);
        renderCertTplTags();
      };

      function populateCertTplSelect() {
        const sel = document.getElementById('certTplSelect');
        if (!sel) return;
        if (!certTemplates.length) {
          sel.innerHTML = '<option value="">— لا توجد نماذج مرفوعة بعد (ارفع صورة فارغة) —</option>';
          activeCertTemplateId = '';
          activeCertBgImg = null;
          return;
        }
        sel.innerHTML = certTemplates.map(t => {
          const tagsCnt = Array.isArray(t.tags) && t.tags.length ? ` (${t.tags.length} وسم)` : '';
          return `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)}${tagsCnt}</option>`;
        }).join('');
        if (!activeCertTemplateId || !certTemplates.some(t => t.id === activeCertTemplateId)) {
          activeCertTemplateId = certTemplates[0].id;
        }
        sel.value = activeCertTemplateId;
        selectSavedCertTemplate(activeCertTemplateId);
      }

      window.selectSavedCertTemplate = async function (tplId) {
        activeCertTemplateId = tplId;
        const tpl = certTemplates.find(t => t.id === tplId);
        if (!tpl) {
          activeCertBgImg = null;
          certLayers = getDefaultCertLayers();
          renderCertTplTags();
          renderCertLayerTabs();
          renderCertLayerControls();
          renderCustomCertPreview();
          return;
        }
        certLayers = normalizeCertLayersFromTpl(tpl);
        if (tpl.url) {
          if (!(tpl.url in certImgCache)) certImgCache[tpl.url] = await urlToImageSafe(tpl.url);
          activeCertBgImg = certImgCache[tpl.url];
        } else {
          activeCertBgImg = null;
        }
        renderCertTplTags();
        renderCertLayerTabs();
        renderCertLayerControls();
        renderCustomCertPreview();
      };

      window.uploadNewCertTemplate = async function (ev) {
        const file = ev.target.files?.[0];
        if (!file || !sb) return;
        const name = (document.getElementById('certNewTplName')?.value || '').trim() || `نموذج شهادة ${certTemplates.length + 1}`;
        const ext = (file.name.split('.').pop() || 'png').toLowerCase();
        const id = 'tpl_' + Date.now();
        const storagePath = `cert-templates/${id}.${ext}`;
        if (typeof showToast === 'function') showToast('⏳ جارٍ رفع نموذج الشهادة...');
        const { error } = await sb.storage.from('school-branding').upload(storagePath, file, { contentType: file.type, upsert: true });
        if (error) { alert('تعذر رفع الصورة: ' + error.message); return; }
        const { data: pub } = sb.storage.from('school-branding').getPublicUrl(storagePath);
        const newTpl = { id, name, url: pub.publicUrl, storagePath, tags: ['general'], layers: getDefaultCertLayers() };
        certTemplates.push(newTpl);
        await persistCertTemplates();
        document.getElementById('certNewTplName').value = '';
        ev.target.value = '';
        activeCertTemplateId = id;
        populateCertTplSelect();
        if (typeof showToast === 'function') showToast('تم رفع وحفظ نموذج الشهادة بنجاح ✓');
      };

      async function persistCertTemplates() {
        const { error } = await sb.from('school_settings').update({ certificate_templates: certTemplates }).eq('id', 1);
        if (error) { alert('تأكد من تشغيل supabase_v41_upgrade.sql أولاً: ' + error.message); return false; }
        if (typeof currentSettings !== 'undefined' && currentSettings) currentSettings.certificate_templates = certTemplates;
        return true;
      }

      window.saveCurrentCertTemplateConfig = async function () {
        const tpl = certTemplates.find(t => t.id === activeCertTemplateId);
        if (!tpl) { alert('ارفع نموذج شهادة فارغ أولاً.'); return; }
        tpl.layers = JSON.parse(JSON.stringify(certLayers));
        // Keep legacy fields synced for safety
        if (certLayers.name) {
          tpl.x = certLayers.name.x;
          tpl.y = certLayers.name.y;
          tpl.size = certLayers.name.fontSize;
          tpl.color = certLayers.name.color;
          tpl.nameMode = certLayers.name.nameMode || 'autofit';
        }
        tpl.showQr = Boolean(certLayers.qr?.visible);
        if (await persistCertTemplates()) {
          populateCertTplSelect();
          if (typeof showToast === 'function') showToast('💾 تم حفظ بيانات ومواضع ووسوم الشهادة بنجاح ✓');
        }
      };

      window.deleteSelectedCertTemplate = async function () {
        const tpl = certTemplates.find(t => t.id === activeCertTemplateId);
        if (!tpl) return;
        if (!confirm(`حذف نموذج «${tpl.name}»؟`)) return;
        if (tpl.storagePath) {
          try { await sb.storage.from('school-branding').remove([tpl.storagePath]); } catch (_) {}
        }
        certTemplates = certTemplates.filter(t => t.id !== tpl.id);
        await persistCertTemplates();
        activeCertTemplateId = '';
        populateCertTplSelect();
        renderCertTplTags();
        renderCustomCertPreview();
      };

      function getCertLayerIcon(k) { return CERT_LAYER_ICONS[k] || '🔤'; }

      function renderCertLayerTabs() {
        const activeWrap = document.getElementById('certLayerTabs');
        const removedTray = document.getElementById('certRemovedTray');
        const removedWrap = document.getElementById('certRemovedTabs');
        const allKeys = Object.keys(certLayers);
        const activeKeys = allKeys.filter(k => certLayers[k] && certLayers[k].visible);
        const removedKeys = allKeys.filter(k => !certLayers[k] || !certLayers[k].visible);
        if (!activeKeys.includes(certActiveLayer) && activeKeys.length) certActiveLayer = activeKeys[0];

        if (activeWrap) {
          activeWrap.innerHTML = activeKeys.length
            ? activeKeys.map(k => {
                const L = certLayers[k];
                const sel = k === certActiveLayer;
                const cls = sel ? 'bg-slate-900 text-amber-300 border-amber-500 border-2' : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100';
                return `<div class="inline-flex items-center rounded-xl overflow-hidden ${cls} transition">
                  <button type="button" onclick="selectCertLayer('${k}')" class="px-2 py-1 text-[11px] font-black">${getCertLayerIcon(k)} ${escapeHtml(L.label || k)}</button>
                  <button type="button" onclick="toggleCertLayerVisible('${k}', false)" title="إخفاء" class="px-1.5 py-1 text-[10px] text-rose-400 hover:bg-rose-600 hover:text-white">✕</button>
                </div>`;
              }).join('')
            : '<span class="text-[11px] text-slate-400 font-bold">اختر أي بيان من الأسفل لإظهاره على الشهادة</span>';
        }
        if (removedTray && removedWrap) {
          if (removedKeys.length) {
            removedWrap.innerHTML = removedKeys.map(k =>
              `<button type="button" onclick="toggleCertLayerVisible('${k}', true)" class="px-2 py-1 rounded-lg bg-white hover:bg-emerald-50 border border-amber-300 text-[10px] font-extrabold text-slate-800">➕ ${getCertLayerIcon(k)} ${escapeHtml(certLayers[k].label || k)}</button>`
            ).join('');
            removedTray.classList.remove('hidden');
          } else {
            removedTray.classList.add('hidden');
          }
        }
      }

      window.selectCertLayer = function (key) {
        certActiveLayer = key;
        renderCertLayerTabs();
        renderCertLayerControls();
        renderCustomCertPreview();
      };

      window.toggleCertLayerVisible = function (key, visible) {
        if (!certLayers[key]) return;
        certLayers[key].visible = visible;
        if (visible) certActiveLayer = key;
        renderCertLayerTabs();
        renderCertLayerControls();
        renderCustomCertPreview();
      };

      window.updateCertLayerProp = function (prop, val) {
        if (!certLayers[certActiveLayer]) return;
        certLayers[certActiveLayer][prop] = val;
        renderCustomCertPreview();
      };

      window.addCertCustomTextLayer = function () {
        const text = prompt('اكتب النص الثابت أو استخدم حقول مثل {{student_name}} أو {{rank_title}}:', 'مع أطيب التمنيات بدوام التفوق');
        if (text === null || !text.trim()) return;
        const id = 'static_' + Date.now();
        certLayers[id] = {
          visible: true, label: text.trim().slice(0, 14),
          x: 50, y: 76, maxW: 70, fontSize: 28, lineHeight: 1.3,
          color: '#0f172a', strokeColor: '#ffffff', strokeWidth: 0,
          text: text.trim()
        };
        certActiveLayer = id;
        renderCertLayerTabs();
        renderCertLayerControls();
        renderCustomCertPreview();
      };

      window.deleteCertCustomTextLayer = function (key) {
        if (!key.startsWith('static_')) return;
        delete certLayers[key];
        certActiveLayer = 'name';
        renderCertLayerTabs();
        renderCertLayerControls();
        renderCustomCertPreview();
      };

      window.insertCertToken = function (tk) {
        const inp = document.getElementById('certActiveTextInput');
        if (!inp || !certLayers[certActiveLayer]) return;
        const tok = `{{${tk}}}`;
        const v = inp.value || '';
        const s = typeof inp.selectionStart === 'number' ? inp.selectionStart : v.length;
        const e = typeof inp.selectionEnd === 'number' ? inp.selectionEnd : v.length;
        const next = v.slice(0, s) + tok + v.slice(e);
        inp.value = next;
        updateCertLayerProp('text', next);
      };

      function renderCertLayerControls() {
        const box = document.getElementById('certLayerControls');
        if (!box) return;
        const L = certLayers[certActiveLayer];
        if (!L || !L.visible) {
          box.innerHTML = '<div class="text-center py-3 text-[11px] font-bold text-slate-400">اضغط على أي بيان لإظهاره وتعديل موضعه</div>';
          return;
        }
        const delBtn = certActiveLayer.startsWith('static_')
          ? `<button type="button" onclick="deleteCertCustomTextLayer('${certActiveLayer}')" class="px-2 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-extrabold">حذف</button>`
          : '';
        const header = `<div class="flex items-center justify-between border-b border-slate-100 pb-2">
          <span class="font-black text-slate-800">${getCertLayerIcon(certActiveLayer)} ${escapeHtml(L.label || certActiveLayer)}</span>
          <div class="flex gap-1.5">${delBtn}<button type="button" onclick="toggleCertLayerVisible('${certActiveLayer}', false)" class="px-2 py-1 rounded-lg bg-rose-100 text-rose-800 text-[10px] font-extrabold">إخفاء</button></div>
        </div>`;

        if (certActiveLayer === 'qr') {
          box.innerHTML = header + `<div class="grid grid-cols-2 gap-2.5">
            <div><label class="block text-[11px] font-bold">أفقي X (${L.x}%)</label><input type="range" min="0" max="100" value="${L.x}" oninput="updateCertLayerProp('x', Number(this.value))" class="w-full accent-teal-600" /></div>
            <div><label class="block text-[11px] font-bold">رأسي Y (${L.y}%)</label><input type="range" min="0" max="100" value="${L.y}" oninput="updateCertLayerProp('y', Number(this.value))" class="w-full accent-teal-600" /></div>
            <div class="col-span-2"><label class="block text-[11px] font-bold">حجم رمز QR (${L.size}px)</label><input type="range" min="70" max="240" value="${L.size}" oninput="updateCertLayerProp('size', Number(this.value))" class="w-full accent-indigo-600" /></div>
          </div>`;
          return;
        }

        if (certActiveLayer === 'photo') {
          box.innerHTML = header + `<div class="grid grid-cols-2 gap-2.5">
            <div><label class="block text-[11px] font-bold">أفقي X (${L.x}%)</label><input type="range" min="0" max="100" value="${L.x}" oninput="updateCertLayerProp('x', Number(this.value))" class="w-full accent-teal-600" /></div>
            <div><label class="block text-[11px] font-bold">رأسي Y (${L.y}%)</label><input type="range" min="0" max="100" value="${L.y}" oninput="updateCertLayerProp('y', Number(this.value))" class="w-full accent-teal-600" /></div>
            <div><label class="block text-[11px] font-bold">الحجم (${L.size}px)</label><input type="range" min="80" max="320" value="${L.size}" oninput="updateCertLayerProp('size', Number(this.value))" class="w-full accent-amber-500" /></div>
            <div><label class="block text-[11px] font-bold">الشكل</label><select onchange="updateCertLayerProp('shape', this.value)" class="w-full rounded-lg border border-slate-300 px-2 py-1 font-bold"><option value="circle" ${L.shape==='circle'?'selected':''}>دائري</option><option value="rounded" ${L.shape==='rounded'?'selected':''}>مستطيل ناعم</option></select></div>
            <div><label class="block text-[11px] font-bold">سمك الإطار (${L.borderWidth}px)</label><input type="range" min="0" max="16" value="${L.borderWidth}" oninput="updateCertLayerProp('borderWidth', Number(this.value))" class="w-full accent-teal-600" /></div>
            <div><label class="block text-[11px] font-bold">لون الإطار</label><input type="color" value="${L.borderColor||'#d4a135'}" oninput="updateCertLayerProp('borderColor', this.value)" class="w-full h-8 rounded cursor-pointer" /></div>
          </div>`;
          return;
        }

        const tokens = [['student_name','الاسم'],['grade','الصف'],['section','القسم'],['rank_title','المركز/السبب'],['championship_name','البطولة'],['achievement_date','التاريخ'],['got_word','حصوله/ها'],['hero_word','للبطل/للبطلة'],['his_her','له/لها'],['patron','الرعاية']];
        const chips = tokens.map(([k, l]) => `<button type="button" onclick="insertCertToken('${k}')" class="px-1.5 py-0.5 rounded bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-900 text-[10px] font-extrabold">+ ${l}</button>`).join('');
        const nameModeHtml = certActiveLayer === 'name'
          ? `<div><label class="block text-[11px] font-bold mb-0.5">صيغة الاسم</label><select onchange="updateCertLayerProp('nameMode', this.value)" class="w-full rounded-lg border border-slate-300 px-2 py-1 font-bold"><option value="autofit" ${L.nameMode!=='quad'?'selected':''}>الاسم الكامل (سطر واحد)</option><option value="quad" ${L.nameMode==='quad'?'selected':''}>الاسم الرباعي فقط</option></select></div>`
          : '';
        box.innerHTML = header + `
          <div class="space-y-2">
            <textarea id="certActiveTextInput" rows="2" oninput="updateCertLayerProp('text', this.value)" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-bold">${escapeHtml(L.text || '')}</textarea>
            <div class="flex flex-wrap gap-1">${chips}</div>
            <div class="grid grid-cols-2 gap-2">
              ${nameModeHtml}
              <div><label class="block text-[11px] font-bold">حجم الخط (${L.fontSize}px)</label><input type="range" min="16" max="110" value="${L.fontSize}" oninput="updateCertLayerProp('fontSize', Number(this.value))" class="w-full accent-indigo-600" /></div>
              <div><label class="block text-[11px] font-bold">أفقي X (${L.x}%)</label><input type="range" min="0" max="100" value="${L.x}" oninput="updateCertLayerProp('x', Number(this.value))" class="w-full accent-teal-600" /></div>
              <div><label class="block text-[11px] font-bold">رأسي Y (${L.y}%)</label><input type="range" min="0" max="100" value="${L.y}" oninput="updateCertLayerProp('y', Number(this.value))" class="w-full accent-teal-600" /></div>
              <div><label class="block text-[11px] font-bold">أقصى عرض (${L.maxW || 72}%)</label><input type="range" min="20" max="95" value="${L.maxW || 72}" oninput="updateCertLayerProp('maxW', Number(this.value))" class="w-full accent-teal-600" /></div>
              <div><label class="block text-[11px] font-bold">تباعد الأسطر (${(L.lineHeight || 1.3).toFixed(2)})</label><input type="range" min="1" max="2" step="0.05" value="${L.lineHeight || 1.3}" oninput="updateCertLayerProp('lineHeight', Number(this.value))" class="w-full accent-amber-500" /></div>
              <div><label class="block text-[11px] font-bold">سمك التحديد (${L.strokeWidth || 0}px)</label><input type="range" min="0" max="10" value="${L.strokeWidth || 0}" oninput="updateCertLayerProp('strokeWidth', Number(this.value))" class="w-full accent-amber-500" /></div>
              <div><label class="block text-[11px] font-bold">لون الخط</label><input type="color" value="${L.color || '#0f172a'}" oninput="updateCertLayerProp('color', this.value)" class="w-full h-8 rounded cursor-pointer" /></div>
              <div><label class="block text-[11px] font-bold">لون التحديد</label><input type="color" value="${L.strokeColor || '#ffffff'}" oninput="updateCertLayerProp('strokeColor', this.value)" class="w-full h-8 rounded cursor-pointer" /></div>
            </div>
          </div>`;
      }

      // Direct hit-test drag on certificate canvas
      function getCertCanvasPt(ev) {
        const c = document.getElementById('certPreviewCanvas');
        if (!c) return null;
        const r = c.getBoundingClientRect();
        return { x: ((ev.clientX - r.left) / r.width) * 1400, y: ((ev.clientY - r.top) / r.height) * 990 };
      }
      window.certPointerDown = function (ev) {
        const pt = getCertCanvasPt(ev);
        if (!pt) return;
        if (certActiveLayer && certLayers[certActiveLayer]?.visible) {
          const ahb = [...certHitBoxes].reverse().find(h => h.key === certActiveLayer);
          if (ahb) {
            const x1 = ahb.x - ahb.w / 2 - 5, x2 = ahb.x + ahb.w / 2 + 5;
            const y1 = ahb.y - ahb.h / 2 - 5, y2 = ahb.y + ahb.h / 2 + 5;
            if ([[x1,y1],[x2,y1],[x1,y2],[x2,y2]].some(([cx,cy]) => Math.hypot(pt.x-cx, pt.y-cy) <= 30)) {
              certResizing = true;
              certResizeStartDist = Math.max(20, Math.hypot(pt.x - ahb.x, pt.y - ahb.y));
              certResizeInit = JSON.parse(JSON.stringify(certLayers[certActiveLayer]));
              return;
            }
          }
        }
        let hit = null;
        for (let i = certHitBoxes.length - 1; i >= 0; i--) {
          const hb = certHitBoxes[i];
          if (pt.x >= hb.x - hb.w / 2 && pt.x <= hb.x + hb.w / 2 && pt.y >= hb.y - hb.h / 2 && pt.y <= hb.y + hb.h / 2) { hit = hb; break; }
        }
        if (hit && certLayers[hit.key]) {
          certActiveLayer = hit.key;
          certDragOffX = pt.x - (certLayers[hit.key].x / 100) * 1400;
          certDragOffY = pt.y - (certLayers[hit.key].y / 100) * 990;
          certDragging = true;
          renderCertLayerTabs();
          renderCertLayerControls();
          renderCustomCertPreview();
        } else if (certLayers[certActiveLayer]?.visible) {
          certDragOffX = 0; certDragOffY = 0;
          certDragging = true;
          certLayers[certActiveLayer].x = Math.max(0, Math.min(100, Math.round((pt.x / 1400) * 100)));
          certLayers[certActiveLayer].y = Math.max(0, Math.min(100, Math.round((pt.y / 990) * 100)));
          renderCustomCertPreview();
        }
      };
      window.certPointerMove = function (ev) {
        if (!certLayers[certActiveLayer]) return;
        const pt = getCertCanvasPt(ev);
        if (!pt) return;
        if (certResizing && certResizeInit) {
          const cx = (certResizeInit.x / 100) * 1400, cy = (certResizeInit.y / 100) * 990;
          const ratio = Math.max(20, Math.hypot(pt.x - cx, pt.y - cy)) / certResizeStartDist;
          const L = certLayers[certActiveLayer];
          if (certActiveLayer === 'qr' || certActiveLayer === 'photo') L.size = Math.max(70, Math.min(340, Math.round((certResizeInit.size || 140) * ratio)));
          else L.fontSize = Math.max(16, Math.min(120, Math.round((certResizeInit.fontSize || 34) * ratio)));
          renderCustomCertPreview();
          return;
        }
        if (!certDragging) return;
        certLayers[certActiveLayer].x = Math.max(0, Math.min(100, Math.round(((pt.x - certDragOffX) / 1400) * 100)));
        certLayers[certActiveLayer].y = Math.max(0, Math.min(100, Math.round(((pt.y - certDragOffY) / 990) * 100)));
        renderCustomCertPreview();
      };
      window.certPointerUp = function () {
        if (certDragging || certResizing) { certDragging = false; certResizing = false; certResizeInit = null; renderCertLayerControls(); }
      };

      async function drawCustomCertificateOnCanvas(canvas, studentObj, bgImg, layersCfg, recordHitBoxes = false) {
        const ctx = canvas.getContext('2d');
        const W = canvas.width, H = canvas.height;
        if (recordHitBoxes) certHitBoxes = [];
        ctx.clearRect(0, 0, W, H);
        if (bgImg) {
          ctx.drawImage(bgImg, 0, 0, W, H);
        } else {
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(0, 0, W, H);
          ctx.fillStyle = '#cbd5e1';
          ctx.textAlign = 'center';
          ctx.font = '800 32px Cairo, sans-serif';
          ctx.fillText('ارفع صورة نموذج الشهادة الفارغ من القائمة الجانبية ⬆️', W / 2, H / 2);
          return;
        }

        // Optional Student Photo
        const lp = layersCfg.photo;
        if (lp && lp.visible) {
          const px = (lp.x / 100) * W, py = (lp.y / 100) * H, ps = lp.size || 160;
          if (recordHitBoxes) certHitBoxes.push({ key: 'photo', x: px, y: py, w: ps, h: ps });
          let pImg = null;
          if (studentObj?.photo_4x6_url) {
            try {
              const pBlob = await fetchStorageBlob('student-documents', studentObj.photo_4x6_url);
              pImg = await blobToImage(pBlob);
            } catch (_) {}
          }
          ctx.save();
          ctx.beginPath();
          if (lp.shape === 'circle') ctx.arc(px, py, ps / 2, 0, Math.PI * 2);
          else ctx.roundRect(px - ps / 2, py - ps / 2, ps, ps, 18);
          ctx.fillStyle = '#e2e8f0'; ctx.fill(); ctx.clip();
          if (pImg) {
            const sc = Math.max(ps / pImg.width, ps / pImg.height);
            ctx.drawImage(pImg, px - (pImg.width * sc) / 2, py - ps / 2, pImg.width * sc, pImg.height * sc);
          }
          ctx.restore();
          if ((lp.borderWidth || 0) > 0) {
            ctx.strokeStyle = lp.borderColor || '#d4a135';
            ctx.lineWidth = lp.borderWidth;
            ctx.beginPath();
            if (lp.shape === 'circle') ctx.arc(px, py, ps / 2, 0, Math.PI * 2);
            else ctx.roundRect(px - ps / 2, py - ps / 2, ps, ps, 18);
            ctx.stroke();
          }
        }

        // Optional QR
        const lq = layersCfg.qr;
        if (lq && lq.visible && studentObj?.achievement_code) {
          const qx = (lq.x / 100) * W, qy = (lq.y / 100) * H, qs = lq.size || 120;
          if (recordHitBoxes) certHitBoxes.push({ key: 'qr', x: qx, y: qy, w: qs + 14, h: qs + 14 });
          const qrImg = await urlToImageSafe(getHonorRollQrUrl(studentObj.achievement_code));
          if (qrImg) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(qx - qs / 2 - 7, qy - qs / 2 - 7, qs + 14, qs + 14);
            ctx.drawImage(qrImg, qx - qs / 2, qy - qs / 2, qs, qs);
          }
        }

        // Text layers
        ctx.direction = 'rtl';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        Object.keys(layersCfg).filter(k => k !== 'qr' && k !== 'photo').forEach(k => {
          const L = layersCfg[k];
          if (!L || !L.visible) return;
          let txt = resolveCertTokens(L.text || '', studentObj);
          if (k === 'name' && !txt.includes('\n')) txt = formatDisplayStudentName(txt, L.nameMode || 'autofit');
          if (!txt.trim()) return;
          const maxPx = ((L.maxW || 72) / 100) * W;
          let size = L.fontSize || 34;
          const lhMult = L.lineHeight || 1.3;
          let lines = [];
          if (k === 'name' && !txt.includes('\n')) {
            while (size > 16) {
              ctx.font = `900 ${size}px Cairo, sans-serif`;
              if (ctx.measureText(txt).width <= maxPx) break;
              size -= 2;
            }
            lines = [txt];
          } else {
            ctx.font = `900 ${size}px Cairo, sans-serif`;
            lines = wrapCpTextLines(ctx, txt, maxPx);
          }
          ctx.font = `900 ${size}px Cairo, sans-serif`;
          const tx = (L.x / 100) * W, ty = (L.y / 100) * H;
          const lineStep = size * lhMult;
          const maxW = Math.max(...lines.map(ln => ctx.measureText(ln).width), 120);
          const totalH = lines.length > 1 ? (lines.length - 1) * lineStep + size : size;
          if (recordHitBoxes) certHitBoxes.push({ key: k, x: tx, y: ty, w: maxW + 24, h: totalH + 18 });

          const startY = ty - ((lines.length - 1) * lineStep) / 2;
          lines.forEach((ln, i) => {
            const ly = startY + i * lineStep;
            if ((L.strokeWidth || 0) > 0) {
              ctx.strokeStyle = L.strokeColor || '#ffffff';
              ctx.lineWidth = L.strokeWidth;
              ctx.lineJoin = 'round';
              ctx.strokeText(ln, tx, ly);
            }
            ctx.fillStyle = L.color || '#0f172a';
            ctx.fillText(ln, tx, ly);
          });
        });
        ctx.textBaseline = 'alphabetic';

        // Dashed preview-only selection box
        if (recordHitBoxes && !certSuppressSelection && certActiveLayer) {
          const hb = [...certHitBoxes].reverse().find(h => h.key === certActiveLayer);
          if (hb) {
            ctx.save();
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 3;
            ctx.setLineDash([10, 8]);
            const sx1 = hb.x - hb.w / 2 - 5, sy1 = hb.y - hb.h / 2 - 5;
            const sw = hb.w + 10, sh = hb.h + 10;
            ctx.strokeRect(sx1, sy1, sw, sh);
            ctx.setLineDash([]);
            [[sx1, sy1], [sx1 + sw, sy1], [sx1, sy1 + sh], [sx1 + sw, sy1 + sh]].forEach(([hx, hy]) => {
              ctx.beginPath(); ctx.arc(hx, hy, 12, 0, Math.PI * 2);
              ctx.fillStyle = '#ffffff'; ctx.fill();
              ctx.strokeStyle = '#0284c7'; ctx.lineWidth = 3.5; ctx.stroke();
            });
            ctx.restore();
          }
        }
      }

      window.renderCustomCertPreview = async function () {
        const sample = allAchievements.find(a => a.id === certTargetIds[0]) || { student_name: 'اسم الطالب الرباعي التجريبي', achievement_code: 'ACH-2026-0001' };
        const canvas = document.getElementById('certPreviewCanvas');
        if (!canvas) return;
        await drawCustomCertificateOnCanvas(canvas, sample, activeCertBgImg, certLayers, true);
      };

      window.downloadCustomCertPng = async function () {
        if (!activeCertBgImg) { alert('ارفع نموذج شهادة أولاً.'); return; }
        certSuppressSelection = true;
        await renderCustomCertPreview();
        const dataUrl = document.getElementById('certPreviewCanvas').toDataURL('image/png');
        certSuppressSelection = false;
        await renderCustomCertPreview();
        const sample = allAchievements.find(a => a.id === certTargetIds[0]);
        const link = document.createElement('a');
        link.download = `شهادة_${sanitizeZipName(sample?.student_name || 'طالب')}.png`;
        link.href = dataUrl;
        link.click();
      };

      window.downloadBatchCertsZip = async function () {
        const list = certTargetIds.map(id => allAchievements.find(x => x.id === id)).filter(Boolean);
        if (!list.length) return;
        if (!certTemplates.length) { alert('ارفع نموذج شهادة أولاً.'); return; }
        if (typeof JSZip === 'undefined') { alert('مكتبة JSZip غير متاحة.'); return; }

        const autoMatch = Boolean(document.getElementById('certAutoMatchPrint')?.checked);
        const gSel = document.getElementById('certGender');
        const oldGender = gSel ? gSel.value : 'm';
        const tmpCanvas = document.createElement('canvas');
        tmpCanvas.width = 1400; tmpCanvas.height = 990;
        const zip = new JSZip();

        if (typeof showToast === 'function') showToast(`⏳ جارٍ تجهيز ${list.length} شهادة داخل ملف ZIP...`);
        for (let i = 0; i < list.length; i++) {
          const st = list[i];
          if (gSel) gSel.value = guessStudentGender(st.student_name);
          const chosenTpl = autoMatch
            ? (getBestMatchingCertTemplate(st).tpl || certTemplates[0])
            : (certTemplates.find(t => t.id === activeCertTemplateId) || certTemplates[0]);
          let bg = activeCertBgImg;
          if (chosenTpl.url) {
            if (!(chosenTpl.url in certImgCache)) certImgCache[chosenTpl.url] = await urlToImageSafe(chosenTpl.url);
            bg = certImgCache[chosenTpl.url];
          }
          const lcfg = chosenTpl.id === activeCertTemplateId ? certLayers : normalizeCertLayersFromTpl(chosenTpl);
          await drawCustomCertificateOnCanvas(tmpCanvas, st, bg, lcfg, false);
          const blob = await new Promise(r => tmpCanvas.toBlob(r, 'image/png'));
          if (blob) zip.file(`${String(i + 1).padStart(2, '0')}_${sanitizeZipName(st.student_name)}.png`, blob);
        }
        if (gSel) gSel.value = oldGender;
        const zBlob = await zip.generateAsync({ type: 'blob' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(zBlob);
        a.download = `شهادات_التقدير_${list.length}_طالب.zip`;
        a.click();
        if (typeof showToast === 'function') showToast(`📦 تم تحميل ${list.length} شهادة تقدير بنجاح ✓`);
      };

      window.executeCertPrint = async function (mode) {
        const list = certTargetIds.map(id => allAchievements.find(x => x.id === id)).filter(Boolean);
        if (!list.length) { alert('يرجى تحديد طالب واحد على الأقل.'); return; }

        if (mode === 'custom') {
          if (!certTemplates.length) { alert('يرجى رفع واختيار نموذج شهادة فارغ أولاً.'); return; }
          const autoMatch = Boolean(document.getElementById('certAutoMatchPrint')?.checked);
          const gSel = document.getElementById('certGender');
          const oldGender = gSel ? gSel.value : 'm';
          const tmpCanvas = document.createElement('canvas');
          tmpCanvas.width = 1400; tmpCanvas.height = 990;
          const imgsHtml = [];
          for (const st of list) {
            if (gSel) gSel.value = guessStudentGender(st.student_name);
            const chosenTpl = autoMatch
              ? (getBestMatchingCertTemplate(st).tpl || certTemplates[0])
              : (certTemplates.find(t => t.id === activeCertTemplateId) || certTemplates[0]);
            let bg = activeCertBgImg;
            if (chosenTpl.url) {
              if (!(chosenTpl.url in certImgCache)) certImgCache[chosenTpl.url] = await urlToImageSafe(chosenTpl.url);
              bg = certImgCache[chosenTpl.url];
            }
            const lcfg = chosenTpl.id === activeCertTemplateId ? certLayers : normalizeCertLayersFromTpl(chosenTpl);
            await drawCustomCertificateOnCanvas(tmpCanvas, st, bg, lcfg, false);
            imgsHtml.push(`<div class="page"><img src="${tmpCanvas.toDataURL('image/png')}" /></div>`);
          }
          if (gSel) gSel.value = oldGender;
          const w = window.open('', '_blank', 'width=1100,height=780');
          if (!w) { alert('اسمح بالنوافذ المنبثقة للطباعة.'); return; }
          w.document.write(`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8" /><title>طباعة شهادات التقدير</title><style>@page{size:A4 landscape;margin:0;}body{margin:0;background:#fff;}.page{width:297mm;height:210mm;page-break-after:always;display:flex;align-items:center;justify-content:center;}.page:last-child{page-break-after:auto;}img{width:100%;height:100%;object-fit:contain;}</style></head><body>${imgsHtml.join('')}<script>window.onload=function(){setTimeout(function(){window.print();},400);};<\/script></body></html>`);
          w.document.close();
          return;
        }

        // Built-in Formal A4 Certificate (Fixed Margins + Dual School Logos + Single-Line Name + QR Verification)
        const schoolName = (typeof currentSettings !== 'undefined' && currentSettings?.school_name) ? currentSettings.school_name : 'إدارة المدرسة';
        const eduAdmin = (typeof currentSettings !== 'undefined' && currentSettings?.education_admin) ? currentSettings.education_admin : '';
        const rLogo = currentSettings?.right_logo_url || '';
        const lLogo = currentSettings?.left_logo_url || '';
        const showQr = Boolean(document.getElementById('certBuiltinQr')?.checked);
        const nameMode = document.getElementById('certBuiltinNameMode')?.value || 'autofit';
        const patron = getPatronInfo();

        const pagesHtml = list.map(a => {
          const dispName = formatDisplayStudentName(a.student_name, nameMode);
          const nameFontSize = dispName.length > 34 ? '18pt' : (dispName.length > 26 ? '21pt' : '24pt');
          const qrHtml = showQr ? `<img src="${getHonorRollQrUrl(a.achievement_code)}" class="qr" alt="QR" />` : '';
          return `
            <div class="page">
              <div class="cert">
                <div class="top">
                  <div class="top-side">
                    ${rLogo ? `<img src="${escapeHtml(rLogo)}" class="logo" />` : '<span style="font-size:28pt">🏆</span>'}
                    <div class="school">
                      <h2>${escapeHtml(schoolName)}</h2>
                      ${eduAdmin ? `<p>${escapeHtml(eduAdmin)}</p>` : ''}
                    </div>
                  </div>
                  <div class="top-left">
                    <div class="code">كود التوثيق: ${escapeHtml(a.achievement_code)}</div>
                    ${lLogo ? `<img src="${escapeHtml(lLogo)}" class="logo" />` : ''}
                  </div>
                </div>
                <div class="mid">
                  <div class="title">شهادة تقدير وتفوق</div>
                  <p class="lead">تتشرف إدارة المدرسة بمنح هذه الشهادة للطالب / الطالبة</p>
                  <div class="student" style="font-size:${nameFontSize}">${escapeHtml(dispName)}</div>
                  <div class="grade">الصف: ${escapeHtml(a.grade)} — قسم ${escapeHtml(a.section)}</div>
                  <p class="body-text">
                    تقديراً لتميّزه/ها المشرف وحصوله/ها على <span class="highlight">${escapeHtml(a.rank_title)}</span>
                    في <span class="highlight">${escapeHtml(a.championship_name)}</span>
                    (المجال: ${escapeHtml(a.category)} — مستوى ${escapeHtml(a.level)}${a.organizer ? ' — ' + escapeHtml(a.organizer) : ''})
                    بتاريخ <span dir="ltr">${escapeHtml(a.achievement_date)}</span>، متمنين له/ها دوام التوفيق والرفعة.
                  </p>
                </div>
                <div class="sigs">
                  <div class="sig-box"><div class="sig-title">مسؤول الأنشطة والتوثيق</div><div class="sig-line">التوقيع</div></div>
                  <div class="sig-box">${qrHtml}<div class="sig-meta">تحقّق عبر لوحة الشرف • ${new Date().toISOString().slice(0, 10)}</div></div>
                  <div class="sig-box"><div class="sig-title">${escapeHtml(patron.title)}</div><div class="sig-line">${escapeHtml(patron.name)}</div></div>
                </div>
              </div>
            </div>`;
        }).join('');

        const w = window.open('', '_blank', 'width=1100,height=780');
        if (!w) { alert('يرجى السماح بالنوافذ المنبثقة لطباعة شهادة التقدير.'); return; }
        w.document.write(`<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="UTF-8" /><title>شهادات التقدير — ${escapeHtml(schoolName)}</title>
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@600;700;800;900&display=swap" rel="stylesheet" />
<style>
  @page { size: A4 landscape; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: 'Cairo', sans-serif; background: #fff; }
  .page { width: 297mm; height: 210mm; padding: 9mm; page-break-after: always; display: flex; align-items: center; justify-content: center; }
  .page:last-child { page-break-after: auto; }
  .cert { width: 100%; height: 100%; background: #fffdf7; border: 7px double #b45309; padding: 11mm 16mm 13mm; position: relative; display: flex; flex-direction: column; justify-content: space-between; text-align: center; }
  .cert::before { content: ''; position: absolute; inset: 4.5mm; border: 1.8px solid #d97706; pointer-events: none; }
  .top { display: flex; align-items: center; justify-content: space-between; border-bottom: 1.5px solid #fde68a; padding-bottom: 4mm; gap: 10px; }
  .top-side, .top-left { display: flex; align-items: center; gap: 10px; }
  .logo { width: 19mm; height: 19mm; object-fit: contain; }
  .school { text-align: right; }
  .school h2 { margin: 0; font-size: 16pt; font-weight: 900; color: #0f172a; }
  .school p { margin: 1px 0 0; font-size: 9.5pt; font-weight: 700; color: #475569; }
  .code { font-size: 9.5pt; font-weight: 800; color: #92400e; background: #fef3c7; padding: 3px 11px; border-radius: 99px; border: 1px solid #f59e0b; }
  .title { font-size: 28pt; font-weight: 900; color: #b45309; margin: 2mm 0 1mm; }
  .lead { font-size: 13pt; font-weight: 700; color: #334155; margin: 0; }
  .student { font-weight: 900; color: #0f172a; margin: 2.5mm 0 1mm; white-space: nowrap; }
  .grade { font-size: 12pt; font-weight: 800; color: #0f766e; margin: 0 0 3mm; }
  .body-text { font-size: 13pt; font-weight: 700; color: #1e293b; line-height: 1.8; max-width: 230mm; margin: 0 auto; }
  .highlight { color: #b45309; font-weight: 900; }
  .sigs { display: flex; justify-content: space-around; align-items: flex-end; padding-bottom: 2mm; }
  .sig-box { width: 72mm; text-align: center; }
  .sig-title { font-size: 11pt; font-weight: 900; color: #0f172a; margin-bottom: 7mm; }
  .sig-line { border-top: 1.5px dashed #94a3b8; padding-top: 1.5mm; font-size: 10pt; font-weight: 800; color: #334155; }
  .qr { width: 20mm; height: 20mm; border: 1px solid #e2e8f0; padding: 1mm; background: #fff; }
  .sig-meta { font-size: 8.5pt; font-weight: 700; color: #64748b; margin-top: 1mm; }
</style></head><body>${pagesHtml}<script>window.onload=function(){setTimeout(function(){window.print();},500);};<\/script></body></html>`);
        w.document.close();
      };

      // ================= V.41: EXECUTIVE MONTHLY REPORT A4 FOR PRINCIPAL =================
      window.printAchievementsExecutiveReportA4 = function () {
        const list = getFilteredAchievements();
        if (!list.length) { alert('لا توجد بيانات لإصدار التقرير.'); return; }
        const schoolName = currentSettings?.school_name || 'إدارة المدرسة';
        const eduAdmin = currentSettings?.education_admin || '';
        const rLogo = currentSettings?.right_logo_url || '';
        const lLogo = currentSettings?.left_logo_url || '';
        const patron = getPatronInfo();

        const countBy = (fn) => {
          const map = {};
          list.forEach(a => { const k = fn(a) || 'غير محدد'; map[k] = (map[k] || 0) + 1; });
          return Object.entries(map).sort((a, b) => b[1] - a[1]);
        };
        const byCat = countBy(a => a.category);
        const byStage = countBy(a => a.stage);
        const bySec = countBy(a => a.section);
        const byLevel = countBy(a => a.level);
        const byChamp = countBy(a => a.championship_name).slice(0, 10);
        const publishedCnt = list.filter(a => normalizeAchStatus(a.status) === 'تم النشر').length;
        const approvedCnt = list.filter(a => normalizeAchStatus(a.status) === 'معتمد').length;

        const barRows = (entries) => entries.map(([k, v]) => {
          const pct = Math.round((v / list.length) * 100);
          return `<div class="bar-row"><span class="bar-lbl">${escapeHtml(k)}</span><div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div><span class="bar-val">${v} (${pct}%)</span></div>`;
        }).join('');

        const w = window.open('', '_blank', 'width=980,height=1100');
        if (!w) return;
        w.document.write(`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8" /><title>التقرير التنفيذي للبطولات — ${escapeHtml(schoolName)}</title>
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@600;700;800;900&display=swap" rel="stylesheet" />
<style>
  @page { size: A4 portrait; margin: 12mm; }
  body { font-family: 'Cairo', sans-serif; color: #0f172a; margin: 0; }
  .hdr { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #0f766e; padding-bottom: 10px; margin-bottom: 16px; }
  .logo { width: 58px; height: 58px; object-fit: contain; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; }
  .kpi { border: 1.5px solid #cbd5e1; border-radius: 12px; padding: 10px; text-align: center; background: #f8fafc; }
  .kpi b { font-size: 20pt; display: block; color: #0f766e; }
  .kpi span { font-size: 9pt; font-weight: 800; color: #475569; }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 14px; }
  .box { border: 1px solid #cbd5e1; border-radius: 12px; padding: 12px; }
  .box h3 { margin: 0 0 10px; font-size: 11.5pt; color: #0f172a; border-bottom: 1px solid #e2e8f0; padding-bottom: 5px; }
  .bar-row { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; font-size: 9.5pt; font-weight: 700; }
  .bar-lbl { width: 105px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .bar-track { flex: 1; height: 10px; background: #e2e8f0; border-radius: 99px; overflow: hidden; }
  .bar-fill { height: 100%; background: linear-gradient(90deg, #0f766e, #f59e0b); }
  .bar-val { width: 65px; text-align: left; font-size: 8.5pt; }
  table { width: 100%; border-collapse: collapse; font-size: 9.5pt; margin-top: 6px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: right; }
  th { background: #f1f5f9; }
  .ftr { margin-top: 22px; display: flex; justify-content: space-between; font-size: 10pt; font-weight: 800; color: #334155; }
</style></head><body>
  <div class="hdr">
    ${rLogo ? `<img src="${escapeHtml(rLogo)}" class="logo" />` : '<div></div>'}
    <div style="text-align:center">
      <h2 style="margin:0;font-size:15pt">${escapeHtml(schoolName)}</h2>
      <div style="font-size:9.5pt;color:#475569;font-weight:700">${escapeHtml(eduAdmin)}</div>
      <div style="font-size:12pt;font-weight:900;color:#b45309;margin-top:4px">📊 التقرير الإحصائي التنفيذي لبطولات وإنجازات الطلاب</div>
    </div>
    ${lLogo ? `<img src="${escapeHtml(lLogo)}" class="logo" />` : '<div></div>'}
  </div>
  <div class="kpis">
    <div class="kpi"><b>${list.length}</b><span>إجمالي الإنجازات</span></div>
    <div class="kpi"><b>${new Set(list.map(x => x.national_id)).size}</b><span>عدد الطلاب المتميزين</span></div>
    <div class="kpi"><b>${approvedCnt + publishedCnt}</b><span>معتمد / تم النشر</span></div>
    <div class="kpi"><b>${new Set(list.map(x => x.championship_name)).size}</b><span>البطولات الموحدة</span></div>
  </div>
  <div class="grid2">
    <div class="box"><h3>🏆 التوزيع حسب النشاط / التصنيف</h3>${barRows(byCat)}</div>
    <div class="box"><h3>🎓 التوزيع حسب المرحلة الدراسية</h3>${barRows(byStage)}</div>
    <div class="box"><h3>🌍 التوزيع حسب المستوى</h3>${barRows(byLevel)}</div>
    <div class="box"><h3>🏫 التوزيع حسب القسم (عربي / لغات)</h3>${barRows(bySec)}</div>
  </div>
  <div class="box">
    <h3>🥇 أبرز البطولات والمسابقات المشاركة فيها المدرسة</h3>
    <table><thead><tr><th>م</th><th>اسم البطولة / المسابقة</th><th>عدد الإنجازات</th></tr></thead><tbody>
      ${byChamp.map(([k, v], i) => `<tr><td>${i + 1}</td><td>${escapeHtml(k)}</td><td>${v}</td></tr>`).join('')}
    </tbody></table>
  </div>
  <div class="ftr">
    <div>تاريخ الإصدار: ${new Date().toISOString().slice(0, 10)}</div>
    <div>يُعرض على: ${escapeHtml(patron.name)} (${escapeHtml(patron.title)})</div>
  </div>
  <script>window.onload=function(){setTimeout(function(){window.print();},450);};<\/script>
</body></html>`);
        w.document.close();
      };

      // Helper: Classify achievement into Sports vs Scientific/Cultural/Digital & Boys vs Girls
      function isSportsAchievement(a) {
        const hay = `${a.category || ''} ${a.championship_name || ''} ${a.details || ''}`.toLowerCase();
        return ['رياض', 'كاراتيه', 'كونغ', 'سباح', 'قدم', 'سلة', 'طائرة', 'تايكوندو', 'جودو', 'جمباز', 'عدو', 'ألعاب قوى', 'كأس', 'بومزا', 'ساندا'].some(k => hay.includes(k));
      }
      function getAchGenderGroup(a) {
        return guessStudentGender(a.student_name) === 'f' ? 'girls' : 'boys';
      }
      function splitAchByDomainAndGender(list) {
        const sports = list.filter(isSportsAchievement);
        const sci = list.filter(a => !isSportsAchievement(a));
        return {
          sportsBoys:  sports.filter(a => getAchGenderGroup(a) === 'boys'),
          sportsGirls: sports.filter(a => getAchGenderGroup(a) === 'girls'),
          sciBoys:     sci.filter(a => getAchGenderGroup(a) === 'boys'),
          sciGirls:    sci.filter(a => getAchGenderGroup(a) === 'girls')
        };
      }

      // ================= V.44.4: POLISHED CHAMPIONS YEARBOOK A4 =================
      window.printAchievementsYearbookA4 = async function () {
        const list = getFilteredAchievements();
        if (!list.length) { alert('لا توجد إنجازات لإصدار الكتيب.'); return; }
        if (typeof showToast === 'function') showToast('⏳ جارٍ تجهيز كتيب أبطال العام الدراسي...');
        const schoolName = currentSettings?.school_name || 'إدارة المدرسة';
        const eduAdmin = currentSettings?.education_admin || '';
        const rLogo = currentSettings?.right_logo_url || '';
        const lLogo = currentSettings?.left_logo_url || '';
        const patron = getPatronInfo();
        const grp = splitAchByDomainAndGender(list);

        const buildSection = async (title, icon, items, accent) => {
          if (!items.length) return '';
          const cards = [];
          for (const a of items) {
            let imgSrc = a.public_photo_url || '';
            if (!imgSrc && a.photo_4x6_url) imgSrc = await getSignedUrl(a.photo_4x6_url);
            cards.push(`
              <div class="card" style="border-top: 4px solid ${accent}">
                <div class="avatar">${imgSrc ? `<img src="${escapeHtml(imgSrc)}" />` : '<span style="font-size:26pt">🏆</span>'}</div>
                <div class="cname">${escapeHtml(a.student_name)}</div>
                <div class="cgrade">${escapeHtml(a.grade)} — ${escapeHtml(a.section)}</div>
                <div class="crank">🥇 ${escapeHtml(a.rank_title)}</div>
                <div class="cchamp">${escapeHtml(a.championship_name)}</div>
                <div class="cmeta">${escapeHtml(a.level)} • ${escapeHtml(a.achievement_date)}</div>
              </div>`);
          }
          return `<div class="section-wrap">
            <div class="sec-head" style="background:${accent}">${icon} ${title} (${items.length})</div>
            <div class="grid">${cards.join('')}</div>
          </div>`;
        };

        const bodyHtml = [
          await buildSection('البطولات الرياضية — بنين', '⚽', grp.sportsBoys, '#0f766e'),
          await buildSection('البطولات الرياضية — بنات', '🏅', grp.sportsGirls, '#0e7490'),
          await buildSection('المسابقات العلمية والثقافية والرقمية — بنين', '🔬', grp.sciBoys, '#1d4ed8'),
          await buildSection('المسابقات العلمية والثقافية والرقمية — بنات', '💡', grp.sciGirls, '#7e22ce')
        ].join('');

        const w = window.open('', '_blank', 'width=980,height=1100');
        if (!w) { alert('اسمح بالنوافذ المنبثقة للطباعة.'); return; }
        w.document.write(`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8" /><title>كتيب أبطال العام — ${escapeHtml(schoolName)}</title>
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@600;700;800;900&display=swap" rel="stylesheet" />
<style>
  @page { size: A4 portrait; margin: 10mm 10mm 12mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  body { font-family: 'Cairo', sans-serif; margin: 0; color: #0f172a; background: #fff; }
  .cover { height: 272mm; background: linear-gradient(145deg, #071120, #0f2942, #0b3b38); color: #fff; border: 6px double #f59e0b; border-radius: 14px; display: flex; flex-direction: column; justify-content: space-between; align-items: center; text-align: center; padding: 26mm 18mm; page-break-after: always; }
  .logos { display: flex; gap: 22px; align-items: center; }
  .logos img { width: 88px; height: 88px; background: #fff; border-radius: 16px; padding: 4px; object-fit: contain; border: 2px solid #f59e0b; }
  .section-wrap { margin-bottom: 14px; page-break-before: always; }
  .section-wrap:first-of-type { page-break-before: auto; }
  .sec-head { color: #fff; font-size: 13pt; font-weight: 900; padding: 8px 16px; border-radius: 10px; margin-bottom: 10px; text-align: right; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
  .card { border: 1.2px solid #cbd5e1; border-radius: 12px; padding: 9px 7px; text-align: center; break-inside: avoid; page-break-inside: avoid; background: #fffdf9; }
  .avatar { width: 78px; height: 78px; border-radius: 50%; overflow: hidden; margin: 0 auto 6px; border: 3px solid #f59e0b; display: flex; align-items: center; justify-content: center; background: #f1f5f9; }
  .avatar img { width: 100%; height: 100%; object-fit: cover; object-position: top; }
  .cname { font-size: 9.8pt; font-weight: 900; color: #0f172a; line-height: 1.3; }
  .cgrade { font-size: 8pt; font-weight: 700; color: #475569; margin: 2px 0 4px; }
  .crank { display: inline-block; background: #fef3c7; color: #92400e; border: 1px solid #f59e0b; border-radius: 99px; padding: 1px 8px; font-size: 8pt; font-weight: 900; margin-bottom: 3px; }
  .cchamp { font-size: 8.6pt; font-weight: 800; color: #0f766e; line-height: 1.3; }
  .cmeta { font-size: 7.2pt; font-weight: 700; color: #64748b; margin-top: 2px; }
  .pfooter { margin-top: 16px; border-top: 1.5px solid #e2e8f0; padding-top: 6px; display: flex; justify-content: space-between; font-size: 8pt; font-weight: 700; color: #64748b; }
</style></head><body>
  <div class="cover">
    <div class="logos">${rLogo ? `<img src="${escapeHtml(rLogo)}" />` : ''}${lLogo ? `<img src="${escapeHtml(lLogo)}" />` : ''}</div>
    <div>
      <div style="color:#fbbf24;font-size:15pt;font-weight:900">🌟 السجل الذهبي للتفوق والإنجاز 🌟</div>
      <h1 style="font-size:32pt;margin:12px 0;color:#fff">كتيب أبطال العام الدراسي</h1>
      <h2 style="font-size:18pt;margin:0;color:#a7f3d0">${escapeHtml(schoolName)}</h2>
      <p style="font-size:11pt;color:#cbd5e1;margin-top:6px">${escapeHtml(eduAdmin)}</p>
      <div style="margin-top:18px;display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
        <span style="padding:5px 16px;border-radius:99px;background:rgba(15,118,110,0.4);border:1px solid #5eead4;color:#ccfbf1;font-weight:900">الرياضية: ${grp.sportsBoys.length + grp.sportsGirls.length}</span>
        <span style="padding:5px 16px;border-radius:99px;background:rgba(29,78,216,0.4);border:1px solid #93c5fd;color:#dbeafe;font-weight:900">العلمية والثقافية: ${grp.sciBoys.length + grp.sciGirls.length}</span>
      </div>
    </div>
    <div style="border-top:1px solid rgba(255,255,255,0.2);padding-top:14px;width:100%">
      <div style="color:#fbbf24;font-size:11pt;font-weight:800">تحت رعاية</div>
      <div style="font-size:15pt;font-weight:900;margin-top:3px">${escapeHtml(patron.name)}</div>
      <div style="font-size:10.5pt;color:#cbd5e1">${escapeHtml(patron.title)}</div>
    </div>
  </div>
  ${bodyHtml}
  <div class="pfooter"><span>${escapeHtml(schoolName)} — السجل الذهبي</span><span>تاريخ الإصدار: ${new Date().toISOString().slice(0,10)}</span></div>
  <script>window.onload=function(){setTimeout(function(){window.print();},650);};<\/script>
</body></html>`);
        w.document.close();
      };

      // Single-Student ZIP Download (Student Full Name Folder)
      window.downloadSingleStudentAchZip = async function (idParam) {
        const a = idParam ? allAchievements.find(x => x.id === idParam) : currentDetailAch;
        if (!a) return;
        if (typeof JSZip === 'undefined') { alert('مكتبة ZIP غير متاحة حالياً.'); return; }
        const evs = Array.isArray(a.event_photos) ? a.event_photos : [];
        const items = [
          ['01_الصورة_الشخصية_4x6.jpg', a.photo_4x6_url],
          ['02_شهادة_البطولة.jpg', a.certificate_url],
          ...evs.map((p, i) => [`03_أثناء_البطولة_${i + 1}.jpg`, p])
        ].filter(x => x[1]);
        if (!items.length) { alert('لا توجد صور على السحابة لهذا الطالب (ربما تمت أرشفتها محلياً).'); return; }
        if (typeof showToast === 'function') showToast('⏳ جارٍ ضغط كل صور الطالب في ملف ZIP...');
        const zip = new JSZip();
        const folder = zip.folder(sanitizeZipName(a.student_name));
        let count = 0;
        for (const [fname, spath] of items) {
          const blob = await fetchStorageBlob('student-documents', spath);
          if (blob) { folder.file(fname, blob); count++; }
        }
        if (!count) { alert('تعذر تحميل الصور من السحابة.'); return; }
        const outBlob = await zip.generateAsync({ type: 'blob' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(outBlob);
        link.download = `${sanitizeZipName(a.student_name)}_${sanitizeZipName(a.championship_name)}.zip`;
        link.click();
        if (typeof showToast === 'function') showToast(`📦 تم تحميل ${count} صورة للطالب بنجاح ✓`);
      };

      // Bulk Filtered Achievements ZIP Download
      window.downloadFilteredAchievementsZip = async function () {
        const list = getFilteredAchievements();
        if (!list.length) { alert('لا توجد سجلات مطابقة لتحميل صورها.'); return; }
        if (typeof JSZip === 'undefined') { alert('مكتبة ZIP غير متاحة.'); return; }
        const btn = document.getElementById('achBulkZipBtn');
        btn.disabled = true;
        btn.textContent = '⏳ جارٍ تجهيز الأرشيف المصنّف...';
        try {
          const zip = new JSZip();
          let count = 0;
          for (const a of list) {
            const evs = Array.isArray(a.event_photos) ? a.event_photos : [];
            const items = [
              ['01_الصورة_الشخصية_4x6.jpg', a.photo_4x6_url],
              ['02_شهادة_البطولة.jpg', a.certificate_url],
              ...evs.map((p, i) => [`03_أثناء_البطولة_${i + 1}.jpg`, p])
            ].filter(x => x[1]);
            if (!items.length) continue;
            const folder = zip.folder(`صور_البطولات/${sanitizeZipName(a.championship_name)}/${sanitizeZipName(a.student_name)}`);
            for (const [fname, spath] of items) {
              const blob = await fetchStorageBlob('student-documents', spath);
              if (blob) { folder.file(fname, blob); count++; }
            }
          }
          if (!count) { alert('لا توجد صور متاحة على السحابة للسجلات المختارة.'); return; }
          const outBlob = await zip.generateAsync({ type: 'blob' });
          const link = document.createElement('a');
          link.href = URL.createObjectURL(outBlob);
          link.download = `صور_البطولات_${new Date().toISOString().slice(0, 10)}.zip`;
          link.click();
          if (typeof showToast === 'function') showToast(`🗂️ تم تحميل الأرشيف المصنّف (${count} صورة) بنجاح ✓`);
        } finally {
          btn.disabled = false;
          btn.textContent = '🗂️ تحميل أرشيف الصور المصنّف (ZIP)';
        }
      };

      // ================= V.44.4: ORGANIZED MULTI-SHEET EXCEL EXPORT (.xlsx) =================
      window.exportAchievementsExcel = function () {
        const list = getFilteredAchievements();
        if (!list.length) { alert('لا توجد بيانات للتصدير.'); return; }
        const grp = splitAchByDomainAndGender(list);

        if (typeof XLSX !== 'undefined') {
          const wb = XLSX.utils.book_new();
          wb.Workbook = { Views: [{ RTL: true }] };

          const makeSheet = (rows) => {
            const hdr = ['م', 'كود التوثيق', 'اسم الطالب', 'النوع', 'المرحلة', 'الصف', 'القسم', 'الرقم القومي', 'الواتساب', 'التصنيف', 'المستوى', 'البطولة / المسابقة', 'المركز', 'التاريخ', 'الجهة المنظمة', 'الحالة'];
            const aoa = [hdr, ...rows.map((a, i) => [
              i + 1, a.achievement_code, a.student_name, getAchGenderGroup(a) === 'girls' ? 'بنت' : 'ولد',
              a.stage, a.grade, a.section, a.national_id, a.whatsapp,
              a.category, a.level, a.championship_name, a.rank_title, a.achievement_date, a.organizer || '', a.status
            ])];
            const ws = XLSX.utils.aoa_to_sheet(aoa);
            ws['!cols'] = [{wch:5},{wch:16},{wch:30},{wch:8},{wch:12},{wch:16},{wch:10},{wch:18},{wch:15},{wch:12},{wch:12},{wch:28},{wch:18},{wch:13},{wch:22},{wch:14}];
            return ws;
          };

          const sumData = [
            ['ملخص حصر البطولات والإنجازات', 'العدد'],
            ['البطولات الرياضية — بنين', grp.sportsBoys.length],
            ['البطولات الرياضية — بنات', grp.sportsGirls.length],
            ['إجمالي البطولات الرياضية', grp.sportsBoys.length + grp.sportsGirls.length],
            ['المسابقات العلمية والثقافية والرقمية — بنين', grp.sciBoys.length],
            ['المسابقات العلمية والثقافية والرقمية — بنات', grp.sciGirls.length],
            ['إجمالي المسابقات العلمية والثقافية والرقمية', grp.sciBoys.length + grp.sciGirls.length],
            ['الإجمالي الكلي', list.length]
          ];
          const wsSum = XLSX.utils.aoa_to_sheet(sumData);
          wsSum['!cols'] = [{wch:44},{wch:12}];
          XLSX.utils.book_append_sheet(wb, wsSum, 'ملخص إحصائي');
          XLSX.utils.book_append_sheet(wb, makeSheet(grp.sportsBoys), 'رياضي - بنين');
          XLSX.utils.book_append_sheet(wb, makeSheet(grp.sportsGirls), 'رياضي - بنات');
          XLSX.utils.book_append_sheet(wb, makeSheet(grp.sciBoys), 'علمي وثقافي - بنين');
          XLSX.utils.book_append_sheet(wb, makeSheet(grp.sciGirls), 'علمي وثقافي - بنات');

          XLSX.writeFile(wb, `كشف_حصر_البطولات_مصنّف_${new Date().toISOString().slice(0, 10)}.xlsx`);
          if (typeof showToast === 'function') showToast('📊 تم تصدير ملف Excel المنظّم (5 شيتات) بنجاح ✓');
          return;
        }
        alert('مكتبة Excel غير محملة.');
      };

      // ================= V.44.4: A4 OPTIONS MODAL + FORMATTED WORD (.doc) EXPORT =================
      window.openAchA4OptionsModal = function () {
        const cntEl = document.getElementById('a4SelectedCountBadge');
        if (cntEl) cntEl.textContent = typeof selectedAchIds !== 'undefined' ? selectedAchIds.size : 0;
        document.getElementById('achA4OptionsModal')?.classList.remove('hidden');
      };
      window.closeAchA4OptionsModal = function () {
        document.getElementById('achA4OptionsModal')?.classList.add('hidden');
      };

      window.exportAchievementsWordDoc = function () {
        const list = getFilteredAchievements();
        if (!list.length) { alert('لا توجد بيانات للتصدير.'); return; }
        const grp = splitAchByDomainAndGender(list);
        const schoolName = currentSettings?.school_name || 'كشف حصر البطولات والإنجازات';
        const makeTbl = (title, items) => {
          if (!items.length) return '';
          const rows = items.map((a, i) => `<tr>
            <td>${i+1}</td><td><b>${escapeHtml(a.student_name)}</b></td><td>${escapeHtml(a.grade)} (${escapeHtml(a.section)})</td>
            <td>${escapeHtml(a.championship_name)}</td><td>${escapeHtml(a.category)} / ${escapeHtml(a.level)}</td>
            <td><b>${escapeHtml(a.rank_title)}</b></td><td>${escapeHtml(a.achievement_date)}</td>
          </tr>`).join('');
          return `<h2 style="color:#0f766e;margin:18px 0 8px;border-bottom:2px solid #0f766e;padding-bottom:4px;">${title} (${items.length})</h2>
          <table border="1" cellspacing="0" cellpadding="6" style="width:100%;border-collapse:collapse;font-size:11pt;text-align:right;">
            <thead style="background:#0f172a;color:#ffffff;"><tr><th>م</th><th>اسم الطالب</th><th>الصف والقسم</th><th>البطولة / المسابقة</th><th>المجال والمستوى</th><th>المركز</th><th>التاريخ</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>`;
        };
        const docHtml = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" dir="rtl" lang="ar">
<head><meta charset="UTF-8"><title>${escapeHtml(schoolName)}</title></head>
<body style="font-family:Arial,sans-serif;direction:rtl;text-align:right;">
  <h1 style="text-align:center;color:#0f172a;">كشف حصر البطولات والإنجازات الطلابية</h1>
  <h3 style="text-align:center;color:#475569;margin-top:-10px;">${escapeHtml(schoolName)} — ${new Date().toISOString().slice(0,10)}</h3>
  ${makeTbl('أولاً: البطولات الرياضية — بنين', grp.sportsBoys)}
  ${makeTbl('أولاً: البطولات الرياضية — بنات', grp.sportsGirls)}
  ${makeTbl('ثانياً: المسابقات العلمية والثقافية والرقمية — بنين', grp.sciBoys)}
  ${makeTbl('ثانياً: المسابقات العلمية والثقافية والرقمية — بنات', grp.sciGirls)}
</body></html>`;
        const blob = new Blob(['\uFEFF' + docHtml], { type: 'application/msword;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `كشف_البطولات_مصنّف_${new Date().toISOString().slice(0,10)}.doc`;
        a.click();
        if (typeof showToast === 'function') showToast('📄 تم تصدير ملف Word المنسّق بنجاح ✓');
      };

      // Print Official A4 Roster
      window.printAchievementsA4 = async function (withPhotos, scope = 'all') {
        const baseList = scope === 'selected' ? allAchievements.filter(x => selectedAchIds.has(x.id)) : getFilteredAchievements();
        const list = baseList.slice().sort((a, b) =>
          (a.championship_name || '').localeCompare(b.championship_name || '', 'ar') ||
          (a.rank_title || '').localeCompare(b.rank_title || '', 'ar')
        );
        if (!list.length) { alert('لا توجد بيانات للطباعة.'); return; }
        const schoolName = (typeof currentSettings !== 'undefined' ? currentSettings : {})?.school_name || 'كشف حصر البطولات والإنجازات';
        const eduAdmin = (typeof currentSettings !== 'undefined' ? currentSettings : {})?.education_admin || '';

        const rowsHtml = [];
        for (let i = 0; i < list.length; i++) {
          const a = list[i];
          let imgCell = '';
          if (withPhotos) {
            const url = a.photo_4x6_url ? await getSignedUrl(a.photo_4x6_url) : '';
            imgCell = `<td style="text-align:center;">${url ? `<img src="${url}" style="width:36px;height:52px;object-fit:cover;border-radius:4px;border:1px solid #cbd5e1;" />` : '—'}</td>`;
          }
          rowsHtml.push(`<tr>
            <td>${i + 1}</td>
            ${imgCell}
            <td><b>${escapeHtml(a.student_name)}</b></td>
            <td>${escapeHtml(a.grade)} (${escapeHtml(a.section)})</td>
            <td>${escapeHtml(a.championship_name)}</td>
            <td>${escapeHtml(a.category)} / ${escapeHtml(a.level)}</td>
            <td><b>${escapeHtml(a.rank_title)}</b></td>
            <td>${escapeHtml(a.achievement_date)}</td>
            <td>${escapeHtml(a.organizer || '—')}</td>
          </tr>`);
        }

        const win = window.open('', '_blank');
        win.document.write(`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8" /><title>كشف حصر البطولات والإنجازات</title>
          <style>
            @page { size: A4 landscape; margin: 12mm; }
            body { font-family: 'Cairo', Tahoma, sans-serif; color: #0f172a; }
            h1 { margin: 0; font-size: 18px; } p { margin: 2px 0 12px; font-size: 12px; color: #475569; }
            table { width: 100%; border-collapse: collapse; font-size: 11px; }
            th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: right; }
            th { background: #f1f5f9; font-weight: 800; }
          </style></head><body>
          <h1>🏆 كشف حصر الطلاب الحاصلين على المراكز في البطولات والمسابقات</h1>
          <p>${escapeHtml(schoolName)} ${eduAdmin ? '— ' + escapeHtml(eduAdmin) : ''} | تاريخ الطباعة: ${new Date().toLocaleDateString('ar-EG')} | الإجمالي: ${list.length}</p>
          <table><thead><tr>
            <th>م</th>${withPhotos ? '<th>صورة</th>' : ''}<th>اسم الطالب</th><th>الصف والقسم</th><th>البطولة / المسابقة</th><th>التصنيف والمستوى</th><th>المركز</th><th>التاريخ</th><th>الجهة المنظمة</th>
          </tr></thead><tbody>${rowsHtml.join('')}</tbody></table>
          <script>setTimeout(()=>window.print(), 500);<\/script></body></html>`);
        win.document.close();
      };

      // Auto-init live storage monitor & achievements count once admin session is active
      let _v38Booted = false;
      setInterval(() => {
        if (_v38Booted) return;
        const app = document.getElementById('appShell');
        if (app && !app.classList.contains('hidden') && typeof sb !== 'undefined' && sb) {
          _v38Booted = true;
          refreshLiveCloudStorage(false);
          loadAchievementsAdmin();
        }
      }, 900);

      // ================= V.45.0: CERTIFICATE VERIFICATION & AUTO-CORRECTION =================
      let _cvFields = [];

      window.closeCertVerifyModal = function () {
        const m = document.getElementById('achCertVerifyModal');
        if (m) { m.classList.add('hidden'); m.style.display = 'none'; }
      };

      window.openCertVerifyModal = async function () {
        if (!currentDetailAch) return;
        const a = currentDetailAch;
        if (!a.certificate_url) {
          alert('لا توجد صورة شهادة مرفوعة لهذا الطالب للمصادقة.');
          return;
        }
        const m = document.getElementById('achCertVerifyModal');
        const st = document.getElementById('cvStatusText');
        const wrap = document.getElementById('cvTableWrap');
        const applyBtn = document.getElementById('cvApplyBtn');
        if (m) { m.classList.remove('hidden'); m.style.display = 'flex'; m.style.zIndex = '9999'; }
        if (st) st.textContent = '⏳ جارٍ تحميل الشهادة واستخراج البيانات ومقارنتها...';
        if (wrap) wrap.innerHTML = '<div class="py-10 text-center text-xs font-bold text-slate-500">⏳ جارٍ الفحص بالذكاء الاصطناعي...</div>';
        if (applyBtn) applyBtn.disabled = true;

        try {
          const blob = await fetchStorageBlob('student-documents', a.certificate_url);
          if (!blob) throw new Error('تعذر تحميل صورة الشهادة من السحابة.');
          const b64 = await new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(String(r.result || '').split(',')[1] || '');
            r.onerror = reject;
            r.readAsDataURL(blob);
          });

          const sbUrl = (window.APP_CONFIG && window.APP_CONFIG.SUPABASE_URL) || '';
          const sbKey = (window.APP_CONFIG && window.APP_CONFIG.SUPABASE_ANON_KEY) || '';
          const resp = await fetch(`${sbUrl}/functions/v1/verify-certificate`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'apikey': sbKey,
              'Authorization': `Bearer ${sbKey}`
            },
            body: JSON.stringify({ image_base64: b64, mime_type: blob.type || 'image/jpeg' })
          });
          const json = await resp.json().catch(() => ({}));
          if (!resp.ok || !json.ok || !json.data) {
            throw new Error(json.error || 'تأكد من نشر دالة verify-certificate على Supabase Secrets (GEMINI_API_KEY).');
          }

          const d = json.data;
          _cvFields = [
            { key: 'student_name', label: 'اسم الطالب', cur: a.student_name || '', ext: d.student_name || '' },
            { key: 'championship_name', label: 'البطولة / المسابقة', cur: a.championship_name || '', ext: d.championship_name || '' },
            { key: 'rank_title', label: 'المركز / الجائزة', cur: a.rank_title || '', ext: d.rank_title || '' },
            { key: 'achievement_date', label: 'التاريخ', cur: a.achievement_date || '', ext: d.achievement_date || '' },
            { key: 'organizer', label: 'الجهة المنظمة', cur: a.organizer || '', ext: d.organizer || '' },
            { key: 'category', label: 'التصنيف', cur: a.category || '', ext: d.category || '' },
            { key: 'level', label: 'المستوى', cur: a.level || '', ext: d.level || '' }
          ];

          const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
          let diffCount = 0;
          const rowsHtml = _cvFields.map((f, i) => {
            const hasExt = !!norm(f.ext);
            const matched = hasExt && norm(f.cur) === norm(f.ext);
            const diff = hasExt && !matched;
            if (diff) diffCount++;
            const badge = !hasExt
              ? '<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-bold">غير واضح</span>'
              : (matched
                ? '<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">✅ مطابق</span>'
                : '<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-black">⚠️ مختلف</span>');
            return `<tr class="border-b border-slate-100 ${diff ? 'bg-amber-50/60' : ''}">
              <td class="p-2.5 text-center"><input type="checkbox" id="cvChk_${i}" ${diff ? 'checked' : ''} ${hasExt ? '' : 'disabled'} class="w-4 h-4 accent-emerald-600" /></td>
              <td class="p-2.5 text-xs font-black text-slate-800">${escapeHtml(f.label)}</td>
              <td class="p-2.5 text-xs font-bold text-slate-600">${escapeHtml(f.cur || '—')}</td>
              <td class="p-2.5"><input type="text" id="cvVal_${i}" value="${escapeHtml(f.ext)}" placeholder="—" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-bold text-slate-900" /></td>
              <td class="p-2.5 text-center">${badge}</td>
            </tr>`;
          }).join('');

          wrap.innerHTML = `<table class="w-full text-right border-collapse">
            <thead class="bg-slate-100 text-[11px] font-black text-slate-700">
              <tr><th class="p-2.5 text-center">اعتماد</th><th class="p-2.5">البيان</th><th class="p-2.5">المدخل من الطالب</th><th class="p-2.5">المقروء من الشهادة (قابل للتعديل)</th><th class="p-2.5 text-center">المطابقة</th></tr>
            </thead><tbody>${rowsHtml}</tbody></table>`;

          if (st) st.textContent = diffCount
            ? `⚠️ تم رصد (${diffCount}) اختلاف بين البيانات المدخلة والشهادة — راجعها واضغط «اعتماد التصحيحات».`
            : '✅ جميع البيانات المقروءة مطابقة للشهادة!';
          if (applyBtn) applyBtn.disabled = false;
        } catch (err) {
          if (st) st.textContent = '❌ تعذر إتمام المصادقة';
          if (wrap) wrap.innerHTML = `<div class="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs font-extrabold text-rose-800">${escapeHtml(err?.message || err)}</div>`;
        }
      };

      window.applyCertVerifyCorrections = async function () {
        if (!currentDetailAch || !_cvFields.length) return;
        const patch = {};
        _cvFields.forEach((f, i) => {
          const chk = document.getElementById(`cvChk_${i}`);
          const inp = document.getElementById(`cvVal_${i}`);
          if (chk && chk.checked && inp && inp.value.trim()) {
            patch[f.key] = inp.value.trim();
            if (f.key === 'championship_name' && typeof normalizeArabicKey === 'function') {
              patch.championship_key = normalizeArabicKey(inp.value.trim());
            }
          }
        });
        if (!Object.keys(patch).length) {
          alert('لم يتم تحديد أي بند للتعديل.');
          return;
        }
        const btn = document.getElementById('cvApplyBtn');
        if (btn) { btn.disabled = true; btn.textContent = '⏳ جارٍ الحفظ...'; }
        try {
          const { error } = await sb.from('student_achievements').update(patch).eq('id', currentDetailAch.id);
          if (error) throw error;
          Object.assign(currentDetailAch, patch);
          const idx = allAchievements.findIndex(x => x.id === currentDetailAch.id);
          if (idx >= 0) Object.assign(allAchievements[idx], patch);
          if (typeof showToast === 'function') showToast('تم اعتماد وتصحيح البيانات بنجاح ✓');
          closeCertVerifyModal();
          openAchDetailModal(currentDetailAch.id);
          if (typeof renderAchievementsTable === 'function') renderAchievementsTable();
        } catch (err) {
          alert('تعذر حفظ التصحيحات: ' + (err?.message || err));
        } finally {
          if (btn) { btn.disabled = false; btn.textContent = '✔️ اعتماد التصحيحات المحددة وحفظ'; }
        }
      };


      // ================= V.45.1: DETAIL MODAL PREV / NEXT NAVIGATION =================
      window.syncAchDetailNav = function () {
        const list = (typeof getFilteredAchievements === 'function') ? getFilteredAchievements() : allAchievements;
        const idx = currentDetailAch ? list.findIndex(x => x.id === currentDetailAch.id) : -1;
        const prevBtn = document.getElementById('achDetPrevBtn');
        const nextBtn = document.getElementById('achDetNextBtn');
        const cntEl = document.getElementById('achDetNavCounter');
        if (!list.length || idx < 0) {
          if (prevBtn) prevBtn.disabled = true;
          if (nextBtn) nextBtn.disabled = true;
          if (cntEl) cntEl.textContent = list.length ? `سجل خارج التصفية الحالية (${list.length} معروض)` : '—';
          return;
        }
        if (prevBtn) prevBtn.disabled = idx <= 0;
        if (nextBtn) nextBtn.disabled = idx >= list.length - 1;
        if (cntEl) cntEl.textContent = `سجل ${idx + 1} من ${list.length}`;
      };

      window.navigateAchDetail = function (delta) {
        const list = (typeof getFilteredAchievements === 'function') ? getFilteredAchievements() : allAchievements;
        if (!list.length || !currentDetailAch) return;
        const idx = list.findIndex(x => x.id === currentDetailAch.id);
        if (idx < 0) return;
        const nextIdx = idx + delta;
        if (nextIdx < 0 || nextIdx >= list.length) return;
        openAchDetailModal(list[nextIdx].id);
      };

      document.addEventListener('keydown', (e) => {
        const modal = document.getElementById('achDetailModal');
        if (!modal || modal.classList.contains('hidden')) return;
        const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
        if (e.key === 'ArrowRight') window.navigateAchDetail(-1);
        else if (e.key === 'ArrowLeft') window.navigateAchDetail(1);
      });

      // ================= V.45.7: STUDENT HONOR ROLL PROFILE SETTINGS MODAL =================
      window.renderHonorProfileSettingsModal = function () {
        const a = currentDetailAch;
        if (!a) return;
        const avatarEl = document.getElementById('hrSetPreviewAvatar');
        const nameEl = document.getElementById('hrSetPreviewName');
        const metaEl = document.getElementById('hrSetPreviewMeta');
        const stEl = document.getElementById('hrSetPreviewStatus');
        const starBadge = document.getElementById('hrSetPreviewStarBadge');
        const starBtn = document.getElementById('hrSetStarBtn');
        const pubBtn = document.getElementById('hrSetPublishToggleBtn');
        const openLink = document.getElementById('hrSetOpenLink');
        const multiBox = document.getElementById('hrSetMultiBox');
        const multiList = document.getElementById('hrSetMultiList');

        const isPub = normalizeAchStatus(a.status) === 'تم النشر';
        if (avatarEl) {
          avatarEl.innerHTML = a.public_photo_url
            ? `<img src="${escapeHtml(a.public_photo_url)}" alt="${escapeHtml(a.student_name)}" class="w-full h-full object-cover object-top" />`
            : `<span class="text-4xl">🏆</span>`;
        }
        if (nameEl) nameEl.textContent = a.student_name || '';
        if (metaEl) metaEl.textContent = `${a.grade || ''} (${a.section || ''}) • ${a.stage || ''}`;
        if (stEl) {
          stEl.textContent = isPub ? '🌟 ظاهر في لوحة الشرف' : '🙈 غير ظاهر في لوحة الشرف';
          stEl.className = isPub
            ? 'px-3 py-0.5 rounded-full text-[11px] font-black bg-emerald-500/30 text-emerald-100 border border-emerald-300/40'
            : 'px-3 py-0.5 rounded-full text-[11px] font-black bg-white/15 text-slate-200 border border-white/25';
        }
        if (starBadge) starBadge.classList.toggle('hidden', !a.is_featured);
        if (starBtn) starBtn.textContent = a.is_featured ? '⭐ إلغاء نجم الشهر' : '⭐ تمييز كنجم الشهر';
        if (pubBtn) {
          pubBtn.textContent = isPub ? '↩️ إخفاء من لوحة الشرف' : '🌟 نشر في لوحة الشرف';
          pubBtn.className = isPub
            ? 'px-3.5 py-2 rounded-xl bg-slate-700 hover:bg-slate-800 text-amber-200 text-xs font-black shadow-sm transition'
            : 'px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-black shadow-sm transition';
        }
        if (openLink) {
          openLink.href = `honor-roll.html?code=${encodeURIComponent(a.achievement_code || '')}`;
        }

        // Check sibling achievements for same student (by national_id)
        if (multiBox && multiList) {
          const nid = String(a.national_id || '').trim();
          const siblings = nid ? allAchievements.filter(x => String(x.national_id || '').trim() === nid) : [a];
          if (siblings.length > 1) {
            multiBox.classList.remove('hidden');
            multiList.innerHTML = siblings.map(s => {
              const hasPriv = Boolean(s.photo_4x6_url);
              const isCur = s.id === a.id;
              return `
                <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white border border-indigo-200 px-3 py-2 text-[11px]">
                  <div class="min-w-0 flex-1">
                    <div class="font-black text-slate-800 truncate">${isCur ? '● ' : ''}${escapeHtml(s.championship_name || '')}</div>
                    <div class="text-slate-500 font-bold">${escapeHtml(s.rank_title || '')} • ${s.public_photo_url ? 'صورة منشورة ✓' : (hasPriv ? 'توجد صورة 4×6 غير منشورة' : 'بدون صورة 4×6')}</div>
                  </div>
                  ${hasPriv ? `<button type="button" onclick="applyAchPhotoToAllStudentRecords('${s.id}')" class="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-black shrink-0">تعميم الصورة</button>` : ''}
                </div>`;
            }).join('');
          } else {
            multiBox.classList.add('hidden');
          }
        }
      };

      window.openHonorProfileSettingsModal = function () {
        if (!currentDetailAch) return;
        const modal = document.getElementById('achHonorSettingsModal');
        if (!modal) return;
        window.renderHonorProfileSettingsModal();
        modal.classList.remove('hidden');
        modal.style.display = 'flex';
      };

      window.closeHonorProfileSettingsModal = function () {
        const modal = document.getElementById('achHonorSettingsModal');
        if (!modal) return;
        if (typeof window.closeHrInlineCropper === 'function') window.closeHrInlineCropper();
        modal.classList.add('hidden');
        modal.style.display = 'none';
      };

      window.editCurrentHonorPhoto = function () {
        const a = currentDetailAch;
        if (!a) return;
        if (!a.photo_4x6_url) {
          alert('لا توجد صورة شخصية 4×6 مرفوعة لهذا السجل بعد.');
          return;
        }
        window.openPhotoEditor(a.photo_4x6_url, 'الصورة الشخصية 4×6');
      };

      window.syncCurrentHonorPhotoNow = async function () {
        const a = currentDetailAch;
        if (!a) return;
        if (!a.photo_4x6_url) {
          alert('لا توجد صورة شخصية 4×6 مرفوعة لهذا السجل.');
          return;
        }
        const btn = document.getElementById('hrSetSyncBtn');
        if (btn) { btn.disabled = true; btn.textContent = '⏳ جارٍ التحديث...'; }
        try {
          const url = await syncHonorRollPublicPhoto(a, true);
          if (url) {
            if (typeof showToast === 'function') showToast('تم تحديث صورة الطالب على لوحة الشرف بنجاح ✓');
            window.renderHonorProfileSettingsModal();
          } else {
            alert('تعذر رفع الصورة إلى لوحة الشرف. تحقق من الاتصال أو من وجود الملف الأصلي.');
          }
        } finally {
          if (btn) { btn.disabled = false; btn.textContent = '🔄 تحديث الصورة على لوحة الشرف فوراً'; }
        }
      };

      window.removeCurrentHonorPhotoFromPublic = async function () {
        const a = currentDetailAch;
        if (!a) return;
        if (!confirm('هل تريد إخفاء الصورة الشخصية من لوحة الشرف العامة وإظهار أيقونة الكأس بدلاً منها؟ (ستبقى الصورة الأصلية محفوظة داخل لوحة التحكم)')) return;
        await syncHonorRollPublicPhoto(a, false);
        if (typeof showToast === 'function') showToast('تم إخفاء الصورة من لوحة الشرف ✓');
        window.renderHonorProfileSettingsModal();
      };

      window.toggleCurrentHonorPublishStatus = async function () {
        const a = currentDetailAch;
        if (!a) return;
        const isPub = normalizeAchStatus(a.status) === 'تم النشر';
        const nextStatus = isPub ? 'معتمد' : 'تم النشر';
        const { error } = await sb.from('student_achievements').update({ status: nextStatus }).eq('id', a.id);
        if (error) { alert('تعذر تغيير حالة الظهور: ' + error.message); return; }
        a.status = nextStatus;
        await syncHonorRollPublicPhoto(a, nextStatus === 'تم النشر');
        const idx = allAchievements.findIndex(x => x.id === a.id);
        if (idx >= 0) allAchievements[idx] = Object.assign({}, allAchievements[idx], { status: nextStatus, public_photo_url: a.public_photo_url });
        updateAchKpis();
        renderAchievementsTable();
        if (typeof showToast === 'function') showToast(nextStatus === 'تم النشر' ? 'تم نشر الطالب في لوحة الشرف ✓' : 'تم إخفاء الطالب من لوحة الشرف وإرجاعه إلى «معتمد» ✓');
        window.renderHonorProfileSettingsModal();
      };

      window.applyAchPhotoToAllStudentRecords = async function (sourceAchId) {
        const src = allAchievements.find(x => x.id === sourceAchId);
        if (!src || !src.photo_4x6_url) return;
        const nid = String(src.national_id || '').trim();
        const targets = allAchievements.filter(x => String(x.national_id || '').trim() === nid);
        if (!targets.length) return;
        if (!confirm(`سيتم تعميم صورة هذه البطولة على ${targets.length} سجل لنفس الطالب ومزامنة المنشور منها مع لوحة الشرف. متابعة؟`)) return;
        let synced = 0;
        for (const t of targets) {
          if (t.photo_4x6_url !== src.photo_4x6_url) {
            await sb.from('student_achievements').update({ photo_4x6_url: src.photo_4x6_url }).eq('id', t.id);
            t.photo_4x6_url = src.photo_4x6_url;
          }
          if (normalizeAchStatus(t.status) === 'تم النشر') {
            const u = await syncHonorRollPublicPhoto(t, true);
            if (u) synced++;
          }
        }
        if (typeof showToast === 'function') showToast(`تم تعميم الصورة على ${targets.length} سجل (ومزامنة ${synced} على لوحة الشرف) ✓`);
        window.renderHonorProfileSettingsModal();
      };

      window.copyCurrentHonorProfileLink = async function () {
        const a = currentDetailAch;
        if (!a) return;
        const url = new URL(`honor-roll.html?code=${encodeURIComponent(a.achievement_code || '')}`, window.location.href).href;
        try {
          await navigator.clipboard.writeText(url);
          if (typeof showToast === 'function') showToast('📋 تم نسخ رابط ملف البطل في لوحة الشرف ✓');
        } catch (_) {
          prompt('انسخ رابط ملف البطل:', url);
        }
      };

      // ================= V.45.8: INLINE CIRCULAR CROP & ZOOM EDITOR INSIDE HONOR ROLL MODAL =================
      const hrCropState = {
        img: null,
        zoom: 1,
        offsetX: 0,
        offsetY: 0,
        rotation: 0,
        dragging: false,
        startX: 0,
        startY: 0,
        bound: false
      };

      function bindHrCropCanvasEvents() {
        const canvas = document.getElementById('hrCropCanvas');
        if (!canvas || hrCropState.bound) return;
        hrCropState.bound = true;

        const getPt = (e) => (e.touches && e.touches[0])
          ? { x: e.touches[0].clientX, y: e.touches[0].clientY }
          : { x: e.clientX, y: e.clientY };

        const onDown = (e) => {
          if (!hrCropState.img) return;
          e.preventDefault();
          const pt = getPt(e);
          hrCropState.dragging = true;
          hrCropState.startX = pt.x;
          hrCropState.startY = pt.y;
        };
        const onMove = (e) => {
          if (!hrCropState.dragging || !hrCropState.img) return;
          e.preventDefault();
          const pt = getPt(e);
          const rect = canvas.getBoundingClientRect();
          const scaleFactor = rect.width > 0 ? (canvas.width / rect.width) : 1;
          hrCropState.offsetX += (pt.x - hrCropState.startX) * scaleFactor;
          hrCropState.offsetY += (pt.y - hrCropState.startY) * scaleFactor;
          hrCropState.startX = pt.x;
          hrCropState.startY = pt.y;
          drawHrCropCanvas();
        };
        const onUp = () => { hrCropState.dragging = false; };

        canvas.addEventListener('mousedown', onDown);
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
        canvas.addEventListener('touchstart', onDown, { passive: false });
        window.addEventListener('touchmove', onMove, { passive: false });
        window.addEventListener('touchend', onUp);
      }

      function drawHrCropCanvas(targetCanvas) {
        const canvas = targetCanvas || document.getElementById('hrCropCanvas');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const W = canvas.width;
        const H = canvas.height;
        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, W, H);
        const img = hrCropState.img;
        if (!img) return;

        const rot = ((hrCropState.rotation % 360) + 360) % 360;
        const isSide = rot === 90 || rot === 270;
        const iw = isSide ? img.height : img.width;
        const ih = isSide ? img.width : img.height;
        // Base cover scale so image fills square without blank gaps
        const coverScale = Math.max(W / iw, H / ih);
        const s = coverScale * hrCropState.zoom;

        const scaleOut = targetCanvas ? (W / 320) : 1;
        ctx.save();
        ctx.translate(W / 2 + hrCropState.offsetX * scaleOut, H / 2 + hrCropState.offsetY * scaleOut);
        ctx.rotate((rot * Math.PI) / 180);
        ctx.drawImage(img, -img.width * s / 2, -img.height * s / 2, img.width * s, img.height * s);
        ctx.restore();
      }

      function loadImageIntoHrCrop(blobOrUrl, isBlob) {
        return new Promise((resolve, reject) => {
          const url = isBlob ? URL.createObjectURL(blobOrUrl) : blobOrUrl;
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            if (isBlob) URL.revokeObjectURL(url);
            hrCropState.img = img;
            hrCropState.zoom = 1;
            hrCropState.offsetX = 0;
            hrCropState.offsetY = 0;
            hrCropState.rotation = 0;
            const z = document.getElementById('hrCropZoom');
            const zv = document.getElementById('hrCropZoomVal');
            if (z) z.value = '1';
            if (zv) zv.textContent = '100%';
            drawHrCropCanvas();
            resolve();
          };
          img.onerror = (err) => {
            if (isBlob) URL.revokeObjectURL(url);
            reject(err);
          };
          img.src = url;
        });
      }

      window.toggleHrInlineCropper = async function () {
        const box = document.getElementById('hrInlineCropBox');
        if (!box) return;
        if (!box.classList.contains('hidden')) {
          box.classList.add('hidden');
          return;
        }
        const a = currentDetailAch;
        if (!a) return;
        box.classList.remove('hidden');
        bindHrCropCanvasEvents();
        if (a.photo_4x6_url) {
          const blob = await fetchStorageBlob('student-documents', a.photo_4x6_url);
          if (blob) {
            await loadImageIntoHrCrop(blob, true);
            return;
          }
        }
        if (a.public_photo_url) {
          try { await loadImageIntoHrCrop(a.public_photo_url, false); return; } catch (_) {}
        }
        // No existing photo yet — clear canvas so user can upload from device
        hrCropState.img = null;
        drawHrCropCanvas();
      };

      window.closeHrInlineCropper = function () {
        const box = document.getElementById('hrInlineCropBox');
        if (box) box.classList.add('hidden');
      };

      window.updateHrCropZoom = function (val) {
        hrCropState.zoom = Math.max(1, Math.min(3.5, parseFloat(val) || 1));
        const zv = document.getElementById('hrCropZoomVal');
        if (zv) zv.textContent = `${Math.round(hrCropState.zoom * 100)}%`;
        drawHrCropCanvas();
      };

      window.rotateHrCrop = function (deg) {
        hrCropState.rotation = (hrCropState.rotation + (deg || 90)) % 360;
        drawHrCropCanvas();
      };

      window.resetHrCrop = function () {
        hrCropState.zoom = 1;
        hrCropState.offsetX = 0;
        hrCropState.offsetY = 0;
        hrCropState.rotation = 0;
        const z = document.getElementById('hrCropZoom');
        const zv = document.getElementById('hrCropZoomVal');
        if (z) z.value = '1';
        if (zv) zv.textContent = '100%';
        drawHrCropCanvas();
      };

      window.handleHrCropReplaceFile = async function (input) {
        const file = input?.files?.[0];
        if (!file) return;
        await loadImageIntoHrCrop(file, true);
        input.value = '';
      };

      window.saveHrInlineCrop = async function () {
        const a = currentDetailAch;
        if (!a || !hrCropState.img) {
          alert('اختر صورة أولاً باستخدام «استبدال من جهازك».');
          return;
        }
        const btn = document.getElementById('hrCropSaveBtn');
        if (btn) { btn.disabled = true; btn.textContent = '⏳ جارٍ الحفظ...'; }
        try {
          const outCanvas = document.createElement('canvas');
          outCanvas.width = 600;
          outCanvas.height = 600;
          drawHrCropCanvas(outCanvas);
          const blob = await new Promise(r => outCanvas.toBlob(r, 'image/jpeg', 0.92));
          if (!blob) { alert('تعذر تجهيز الصورة المقصوصة.'); return; }

          const oldPath = a.photo_4x6_url || '';
          const baseDir = oldPath.includes('/') ? oldPath.slice(0, oldPath.lastIndexOf('/')) : `achievements/${a.achievement_code || a.id}`;
          const newPath = `${baseDir}/photo_hr_${Date.now()}.jpg`;
          const { error: upErr } = await sb.storage.from('student-documents').upload(newPath, blob, { contentType: 'image/jpeg', upsert: false });
          if (upErr) { alert('تعذر رفع الصورة الجديدة: ' + upErr.message); return; }

          const { error: dbErr } = await sb.from('student_achievements').update({ photo_4x6_url: newPath }).eq('id', a.id);
          if (dbErr) { alert('تم رفع الصورة لكن تعذر تحديث رابط السجل: ' + dbErr.message); return; }
          a.photo_4x6_url = newPath;
          const idx = allAchievements.findIndex(x => x.id === a.id);
          if (idx >= 0) allAchievements[idx].photo_4x6_url = newPath;

          // Best-effort cleanup of old private file
          if (oldPath && oldPath !== newPath) {
            try { await sb.storage.from('student-documents').remove([oldPath]); } catch (_) {}
          }

          // Immediately sync to public Honor Roll if published (or update if already has public_photo_url)
          if (normalizeAchStatus(a.status) === 'تم النشر' || a.public_photo_url) {
            await syncHonorRollPublicPhoto(a, true);
          }

          if (typeof showToast === 'function') showToast('تم حفظ وتحديث الصورة المقصوصة على لوحة الشرف فوراً ✓');
          window.closeHrInlineCropper();
          window.renderHonorProfileSettingsModal();
          if (typeof openAchDetailModal === 'function') {
            // refresh detail modal thumbnails behind
            renderAchievementsTable();
          }
        } catch (err) {
          alert('حدث خطأ أثناء حفظ الصورة: ' + (err?.message || err));
        } finally {
          if (btn) { btn.disabled = false; btn.textContent = '💾 حفظ وتطبيق على لوحة الشرف'; }
        }
      };

    })();
