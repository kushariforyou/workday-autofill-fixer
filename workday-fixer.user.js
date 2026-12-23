// ==UserScript==
// @name         Workday Autofill Fixer
// @namespace    https://github.com/kushariforyou
// @version      2.0
// @description  Workday's résumé autofill mangles job titles, companies and descriptions. Capture your experience once from a correctly filled Workday form, then fix every future application with one click, and load your skills into the Skills box quickly.
// @match        https://*.myworkdayjobs.com/*
// @match        https://*.myworkdaysite.com/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_setClipboard
// @grant        GM_registerMenuCommand
// @homepageURL  https://github.com/kushariforyou/workday-autofill-fixer
// @supportURL   https://github.com/kushariforyou/workday-autofill-fixer/issues
// @downloadURL  https://raw.githubusercontent.com/kushariforyou/workday-autofill-fixer/main/workday-fixer.user.js
// @updateURL    https://raw.githubusercontent.com/kushariforyou/workday-autofill-fixer/main/workday-fixer.user.js
// @license      MIT
// @run-at       document-idle
// ==/UserScript==

/*
  HOW IT WORKS
  1. Fill one Workday application's "My Experience" step correctly by hand (titles, companies, locations,
     descriptions, start dates, skills).
  2. Click "Capture my profile". Check the summary and confirm. Your profile is saved in Tampermonkey's
     storage on this computer only. Nothing is sent anywhere.
  3. On every later Workday application, after the résumé autofill, click "Fix my Workday".
     Each job is matched by its start month/year and corrected. Then use "Add skills".

  Tampermonkey menu (click the Tampermonkey icon): view, export, import or delete your saved profile.
*/

(function () {
  'use strict';

  const STORE_KEY = 'profile';
  const EMPTY = { version: 1, experiences: [], skills: [] };

  // ---------- storage ----------
  const loadProfile = () => {
    try { const p = GM_getValue(STORE_KEY, null); return p ? (typeof p === 'string' ? JSON.parse(p) : p) : EMPTY; }
    catch (e) { return EMPTY; }
  };
  const saveProfile = p => GM_setValue(STORE_KEY, JSON.stringify(p));

  function validProfile(p) {
    if (!p || typeof p !== 'object' || !Array.isArray(p.experiences)) return 'missing "experiences" list';
    for (const [i, x] of p.experiences.entries()) {
      if (!x || !/^\d{1,2}\/\d{4}$/.test(String(x.start || ''))) return `job ${i + 1} needs "start" like "3/2018"`;
      for (const f of ['title', 'company', 'location', 'description']) if (x[f] != null && typeof x[f] !== 'string') return `job ${i + 1}: "${f}" must be text`;
    }
    if (p.skills != null && (!Array.isArray(p.skills) || p.skills.some(s => typeof s !== 'string'))) return '"skills" must be a list of text';
    return null;
  }

  // ---------- reading / writing Workday fields ----------
  // React-controlled inputs need the native setter plus input/change/blur, or Workday ignores the value.
  function setVal(el, v) {
    if (!el || v == null || el.value === v) return false;
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
    return true;
  }

  const byId = id => document.getElementById(id);
  const val = id => (byId(id) && byId(id).value || '').trim();

  // Each job block in Workday has ids like "workExperience-123--jobTitle".
  function jobBlocks() {
    return [...document.querySelectorAll('input[name="jobTitle"]')].map(t => {
      const pre = t.id.replace(/--jobTitle$/, '');
      const m = parseInt(val(pre + '--startDate-dateSectionMonth-input'), 10);
      const y = val(pre + '--startDate-dateSectionYear-input');
      return { pre, titleEl: t, start: m && y ? `${m}/${y}` : '' };
    });
  }

  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  // ---------- capture ----------
  function capture() {
    if (!/myworkday(jobs|site)?\.com$/.test(location.hostname)) return toast('Capture only works on Workday pages.');
    const blocks = jobBlocks();
    const skillsBox = document.querySelector('[data-automation-id="formField-skills"]');
    const skills = skillsBox ? [...skillsBox.querySelectorAll('[data-automation-id="selectedItem"]')].map(x => x.textContent.trim()).filter(Boolean) : [];
    if (!blocks.length && !skills.length) return toast('Nothing to capture here. Open the "My Experience" step first.');

    const experiences = blocks.map(b => ({
      start: b.start,
      title: b.titleEl.value.trim(),
      company: val(b.pre + '--companyName'),
      location: val(b.pre + '--location'),
      description: (byId(b.pre + '--roleDescription') || {}).value || '',
    }));
    const noDate = experiences.filter(x => !x.start);
    const keep = experiences.filter(x => x.start);

    const old = loadProfile();
    const summary = [
      `Capture ${keep.length} job(s)${skills.length ? ` and ${skills.length} skill(s)` : ''} as your profile?`,
      '',
      ...keep.map(x => `• ${x.start}  ${x.title || '(no title)'} — ${x.company || '(no company)'}${x.location ? ', ' + x.location : ''}`),
      noDate.length ? `\nSkipped ${noDate.length} job(s) with no start date (needed for matching).` : '',
      skills.length ? '' : '\nNo skills found on this page: your saved skills will be kept.',
      old.experiences.length ? `\nThis replaces your saved profile (${old.experiences.length} job(s)).` : '',
    ].join('\n');
    if (!confirm(summary)) return toast('Capture cancelled.');

    saveProfile({ version: 1, experiences: keep, skills: skills.length ? skills : (old.skills || []), capturedFrom: location.hostname, capturedAt: new Date().toISOString() });
    toast(`Saved ${keep.length} job(s)${skills.length ? ` and ${skills.length} skill(s)` : ''}.`);
  }

  // ---------- fix ----------
  function fix() {
    const p = loadProfile();
    if (!p.experiences.length) return toast('No saved profile yet. Fill one application correctly, then click "Capture my profile" (or import a profile from the Tampermonkey menu).', 7000);
    const blocks = jobBlocks();
    if (!blocks.length) return toast('No work experience fields here. Open the "My Experience" step first.');

    const used = new Set(), lines = [];
    for (const b of blocks) {
      // 1) same start month/year; 2) otherwise the same company name, if unique.
      let x = p.experiences.find((e, i) => !used.has(i) && e.start === b.start);
      if (!x) {
        const co = norm(val(b.pre + '--companyName'));
        const hits = co ? p.experiences.filter((e, i) => !used.has(i) && norm(e.company) && (co.includes(norm(e.company)) || norm(e.company).includes(co))) : [];
        if (hits.length === 1) x = hits[0];
      }
      if (!x) { lines.push(`${b.start || 'no date'}: no match, left as is`); continue; }
      used.add(p.experiences.indexOf(x));
      const changed = [];
      if (setVal(b.titleEl, x.title)) changed.push('title');
      if (setVal(byId(b.pre + '--companyName'), x.company)) changed.push('company');
      if (setVal(byId(b.pre + '--location'), x.location)) changed.push('location');
      if (setVal(byId(b.pre + '--roleDescription'), x.description)) changed.push('description');
      lines.push(`${x.title}: ${changed.length ? 'fixed ' + changed.join(', ') : 'already correct'}`);
    }
    console.log('[Workday fixer]\n' + lines.join('\n'));
    const fixed = lines.filter(l => / fixed /.test(l)).length, missed = lines.filter(l => /no match/.test(l)).length;
    toast(`Checked ${blocks.length} job(s): ${fixed} fixed${missed ? `, ${missed} not matched` : ''}. Review, then Save and Continue.`, 6000);
  }

  // ---------- skills helper ----------
  // Workday only accepts a real Enter key, which scripts can't send. The helper loads each missing skill
  // into the box; you press Enter (or click the closest match). Any new chip counts, so "Android Operating
  // System" is fine for "Android".
  const words = s => String(s).toLowerCase().split(/[^a-z0-9+#.]+/).filter(Boolean);
  const covers = (chip, skill) => { const c = words(chip); return words(skill).every(w => c.includes(w)); };
  let skillTimer = null, skipped = new Set(), done = new Set(), lastCount = 0;

  function skillsHelper(btn) {
    const SKILLS = loadProfile().skills || [];
    if (!SKILLS.length) return toast('No saved skills yet. Add them on one application, then click "Capture my profile".', 6000);
    const field = document.querySelector('[data-automation-id="formField-skills"]');
    if (!field) return toast('No Skills box on this page.');
    const input = field.querySelector('input');
    const chips = () => [...field.querySelectorAll('[data-automation-id="selectedItem"]')].map(x => x.textContent);
    const todo = () => { const c = chips(); return SKILLS.filter(s => !done.has(s) && !skipped.has(s) && !c.some(ch => covers(ch, s))); };
    const load = () => {
      const n = chips().length;
      if (status.dataset.cur && n > lastCount) { done.add(status.dataset.cur); status.dataset.cur = ''; }
      lastCount = n;
      const left = todo();
      if (!left.length) { clearInterval(skillTimer); skillTimer = null; status.textContent = 'All skills added.'; skip.style.display = 'none'; btn.textContent = 'Add skills'; return; }
      const next = left[0];
      if (status.dataset.cur !== next) {
        status.dataset.cur = next;
        input.focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, next);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        status.textContent = `${SKILLS.length - left.length + 1}/${SKILLS.length}: "${next}" - press Enter (or click the closest match)`;
      }
    };
    if (skillTimer) { clearInterval(skillTimer); skillTimer = null; btn.textContent = 'Add skills'; status.textContent = 'Paused.'; return; }
    btn.textContent = 'Pause skills'; skip.style.display = 'inline-block'; status.dataset.cur = ''; lastCount = chips().length;
    load(); skillTimer = setInterval(load, 400);
    skip.onclick = () => { if (status.dataset.cur) skipped.add(status.dataset.cur); status.dataset.cur = ''; };
  }

  // ---------- menu: view / export / import / delete ----------
  function exportProfile() {
    const txt = JSON.stringify(loadProfile(), null, 2);
    GM_setClipboard(txt, 'text');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([txt], { type: 'application/json' }));
    a.download = 'workday-profile.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast('Profile copied to the clipboard and downloaded as workday-profile.json.');
  }
  function importProfile() {
    const txt = prompt('Paste your profile JSON (from "Export my profile" or edited by hand):');
    if (!txt) return;
    let p; try { p = JSON.parse(txt); } catch (e) { return alert('That is not valid JSON: ' + e.message); }
    const err = validProfile(p);
    if (err) return alert('Profile not imported: ' + err);
    if (!confirm(`Import ${p.experiences.length} job(s) and ${(p.skills || []).length} skill(s)? This replaces your saved profile.`)) return;
    saveProfile({ version: 1, experiences: p.experiences, skills: p.skills || [] });
    toast('Profile imported.');
  }
  function viewProfile() {
    const p = loadProfile();
    alert(p.experiences.length
      ? `Saved profile: ${p.experiences.length} job(s), ${(p.skills || []).length} skill(s)\n\n` + p.experiences.map(x => `• ${x.start}  ${x.title} — ${x.company}`).join('\n')
      : 'No saved profile yet.');
  }
  function deleteProfile() {
    if (confirm('Delete your saved Workday profile from this browser?')) { GM_deleteValue(STORE_KEY); toast('Profile deleted.'); }
  }
  GM_registerMenuCommand('View my saved profile', viewProfile);
  GM_registerMenuCommand('Export my profile', exportProfile);
  GM_registerMenuCommand('Import a profile', importProfile);
  GM_registerMenuCommand('Delete my saved profile', deleteProfile);

  // ---------- UI ----------
  const status = document.createElement('div');
  const skip = document.createElement('button');
  let toastTimer;
  function toast(msg, ms = 4000) {
    status.textContent = msg; clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { if (!skillTimer) status.textContent = ''; }, ms);
  }

  function button(text, bg, onClick, title) {
    const b = document.createElement('button');
    b.textContent = text; if (title) b.title = title;
    Object.assign(b.style, { padding: '8px 12px', background: bg, color: '#fff', border: 'none', borderRadius: '8px', font: '600 12px Arial, sans-serif', cursor: 'pointer', boxShadow: '0 2px 8px rgba(0,0,0,.25)' });
    b.addEventListener('click', onClick);
    return b;
  }

  function addUI() {
    if (document.getElementById('wd-fixer-ui') || !document.body) return;
    const wrap = document.createElement('div');
    wrap.id = 'wd-fixer-ui';
    Object.assign(wrap.style, { position: 'fixed', right: '18px', bottom: '84px', zIndex: 99999, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '6px', font: '12px Arial, sans-serif' });
    skip.textContent = 'Skip this skill';
    Object.assign(skip.style, { display: 'none', padding: '4px 8px', background: '#fff', color: '#1F3864', border: '1px solid #1F3864', borderRadius: '6px', font: '12px Arial, sans-serif', cursor: 'pointer' });
    Object.assign(status.style, { maxWidth: '280px', background: '#fff', color: '#1F3864', borderRadius: '6px', boxShadow: '0 1px 4px rgba(0,0,0,.2)', whiteSpace: 'pre-line' });
    new MutationObserver(() => (status.style.padding = status.textContent ? '6px 8px' : '0')).observe(status, { childList: true, characterData: true, subtree: true });
    const sb = button('Add skills', '#2E5496', () => skillsHelper(sb), 'Load your saved skills into the Skills box one at a time');
    const cap = button('Capture my profile', '#5b6b84', capture, 'Save the jobs and skills on this page as your profile');
    const fx = button('Fix my Workday', '#1F3864', fix, 'Correct the autofilled jobs using your saved profile');
    wrap.append(status, skip, cap, sb, fx);
    document.body.appendChild(wrap);
  }

  // Workday is a single-page app: keep the buttons present as pages change.
  new MutationObserver(addUI).observe(document.documentElement, { childList: true, subtree: true });
  addUI();
})();
