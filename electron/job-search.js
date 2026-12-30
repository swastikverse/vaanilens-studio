'use strict';

/**
 * VaaniLens Studio v8.0 — Multi-Source Live Job Discovery, Official ATS Connectors,
 * Deduplication (preferring official company career pages), and Honest Vacancy Verification.
 *
 * ZERO fake/mock listings. ZERO CAPTCHA/auth/anti-bot bypassing.
 */

const net = require('node:net');

const USER_AGENT = 'VaaniLens-Studio/8.0 (+https://github.com/swastikverse/vaanilens-studio)';
const FETCH_TIMEOUT_MS = 7500;
const MAX_HTML_BYTES = 1_600_000;
const MAX_JD_CHARS = 10000;

const INDIA_CITIES = [
  'india', 'bengaluru', 'bangalore', 'noida', 'greater noida', 'delhi', 'new delhi',
  'delhi ncr', 'ncr', 'gurugram', 'gurgaon', 'ghaziabad', 'faridabad', 'pune',
  'hyderabad', 'mumbai', 'navi mumbai', 'thane', 'chennai', 'kolkata', 'ahmedabad',
  'jaipur', 'chandigarh', 'indore', 'kochi', 'coimbatore', 'nagpur', 'bhopal',
  'lucknow', 'bhubaneswar', 'visakhapatnam', 'mysuru', 'thiruvananthapuram', 'surat',
  'vadodara', 'karnataka', 'maharashtra', 'telangana', 'tamil nadu', 'uttar pradesh',
  'haryana', 'gujarat', 'rajasthan', 'kerala', 'west bengal'
];

const SOURCE_POLICY_CATALOG = [
  { id: 'greenhouse', name: 'Greenhouse Official Boards', type: 'official_ats', auth: 'none', status: 'live', policy: 'Public official company JSON API (Groww India, Razorpay India, Coinbase, Carta, Robinhood, Brex, Stripe, Databricks, GitLab).' },
  { id: 'lever', name: 'Lever Official Boards', type: 'official_ats', auth: 'none', status: 'live', policy: 'Public official company JSON API (Paytm India, Meesho India, CRED India).' },
  { id: 'ashby', name: 'Ashby Official Boards', type: 'official_ats', auth: 'none', status: 'live', policy: 'Public official company JSON API (optional user-enabled boards).' },
  { id: 'remotive', name: 'Remotive', type: 'aggregator', auth: 'none', status: 'live', policy: 'Free public remote job feed with full Job Descriptions.' },
  { id: 'arbeitnow', name: 'Arbeitnow', type: 'aggregator', auth: 'none', status: 'live', policy: 'Free public global/remote job board API.' },
  { id: 'jobicy', name: 'Jobicy', type: 'aggregator', auth: 'none', status: 'live', policy: 'Free public remote jobs JSON API with salary fields.' },
  { id: 'remoteok', name: 'RemoteOK', type: 'aggregator', auth: 'none', status: 'live', policy: 'Free public remote tech feed with tags & full descriptions.' },
  { id: 'himalayas', name: 'Himalayas', type: 'aggregator', auth: 'none', status: 'live', policy: 'Free public remote jobs feed with location restrictions.' },
  { id: 'gemini_web', name: 'Gemini Google Search Grounding', type: 'web_grounded', auth: 'gemini_key', status: 'optional', policy: 'Uses your encrypted Gemini key to search India career pages (Finance, Valuation, Equity Research, Big 4, Tech) via Google Search grounding.' },
  { id: 'jsearch_in', name: 'JSearch API (RapidAPI — LinkedIn / Indeed / Glassdoor India)', type: 'authorized_api', auth: 'rapidapi_key', status: 'optional_key', policy: 'Authorized Google-for-Jobs aggregator covering LinkedIn, Indeed, Glassdoor & Naukri India. Free tier (200 req/mo) at rapidapi.com — add your key encrypted.' },
  { id: 'jooble_in', name: 'Jooble India API (Free Key)', type: 'authorized_api', auth: 'jooble_key', status: 'optional_key', policy: 'Free API key from jooble.org/api/about — strong coverage for India Finance, Valuation, Equity Research & non-tech roles.' },
  { id: 'adzuna_in', name: 'Adzuna India API', type: 'authorized_api', auth: 'adzuna_keys', status: 'optional_key', policy: 'Official India jobs API — add free Adzuna app_id & app_key from developer.adzuna.com to enable.' },
  { id: 'portals', name: 'Naukri / JobHai / LinkedIn / Indeed / Foundit / Glassdoor', type: 'portal_link', auth: 'restricted', status: 'link_only', policy: 'No open unauthenticated API; VaaniLens never bypasses login walls or CAPTCHAs. Opens directly in browser + supports Fetch URL / Paste JD.' },
];

function decodeHtmlEntities(str) {
  if (!str) return '';
  return String(str)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ' ';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => {
      const code = parseInt(h, 16);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ' ';
    });
}

function stripHtmlToText(html, maxLen = MAX_JD_CHARS) {
  if (!html) return '';
  let s = String(html);
  if (/&lt;(?:p|div|li|ul|br|h\d|strong)\b/i.test(s)) {
    s = decodeHtmlEntities(s);
  }
  s = s
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<(?:nav|header|footer|aside)\b[^>]*>[\s\S]*?<\/(?:nav|header|footer|aside)>/gi, ' ')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<(?:br|\/p|\/div|\/li|\/ul|\/ol|\/h[1-6]|\/tr)\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  s = decodeHtmlEntities(s)
    .replace(/\r/g, '\n')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return s.length > maxLen ? `${s.slice(0, maxLen).trim()}…` : s;
}

function isPrivateIp(host) {
  const ipType = net.isIP(host);
  if (ipType === 4) {
    const parts = host.split('.').map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    return false;
  }
  if (ipType === 6) {
    const lower = host.toLowerCase();
    if (lower === '::1' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
  }
  return false;
}

function isSafePublicUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || '').trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!h || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return false;
    if (isPrivateIp(h)) return false;
    return true;
  } catch {
    return false;
  }
}

async function fetchWithTimeout(url, opts = {}, timeoutMs = FETCH_TIMEOUT_MS) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...opts,
      signal: ac.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: opts.accept || 'application/json, text/html;q=0.8, */*;q=0.5',
        ...(opts.headers || {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

function detectWorkMode(location, title, text = '', isRemoteFlag = false) {
  const blob = `${location || ''} ${title || ''} ${String(text || '').slice(0, 600)}`.toLowerCase();
  if (/\bhybrid\b/.test(blob)) return 'hybrid';
  if (isRemoteFlag || /\b(remote|work from home|wfh|distributed|anywhere|worldwide)\b/.test(blob)) return 'remote';
  return 'onsite';
}

function detectJobType(title, rawType = '', text = '') {
  const blob = `${title || ''} ${rawType || ''} ${String(text || '').slice(0, 400)}`.toLowerCase();
  if (/\b(intern|internship|trainee)\b/.test(blob)) {
    if (/\bmanagement trainee\b/.test(blob)) return 'management_trainee';
    if (/\bgraduate trainee|get\b/.test(blob)) return 'graduate_trainee';
    return 'internship';
  }
  if (/\bpart[\s-]?time\b/.test(blob)) return 'part_time';
  if (/\bcontract|freelance\b/.test(blob)) return 'contract';
  return 'full_time';
}

function detectExperienceText(title, text = '') {
  const tLow = `${title || ''} ${String(text || '').slice(0, 1800)}`.toLowerCase();
  const m = tLow.match(/(\d{1,2})\s*(?:\+|to|-|–)\s*(\d{1,2})?\s*years?(?:\s+of)?\s+(?:experience|exp)/i);
  if (m) return m[2] ? `${m[1]}–${m[2]} yrs` : `${m[1]}+ yrs`;
  if (/\b(fresher|entry[\s-]?level|graduate|0[\s-]*1\s*yr|new grad|campus)\b/.test(tLow)) return 'Fresher / 0–1 yrs';
  if (/\b(intern|internship)\b/.test(tLow)) return 'Internship';
  if (/\b(staff|principal|architect|director|vp|head of)\b/.test(tLow)) return '8+ yrs (Lead)';
  if (/\b(senior|sr\.?|lead)\b/.test(tLow)) return '4+ yrs (Senior)';
  return '';
}

function isIndiaLocation(locStr) {
  const l = String(locStr || '').toLowerCase();
  if (!l) return false;
  return INDIA_CITIES.some((c) => l.includes(c));
}

function tokenizeQuery(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !['the', 'and', 'for', 'with', 'in', 'at', 'of', 'to', 'job', 'jobs', 'role'].includes(t));
}

function locationScore(jobLoc, queryLoc, workMode) {
  const ql = String(queryLoc || '').trim().toLowerCase();
  const jl = String(jobLoc || '').toLowerCase();
  if (!ql || ql === 'anywhere' || ql === 'global' || ql === 'worldwide') return 2;
  if (ql.includes('india') && isIndiaLocation(jl)) return 32;
  if (jl && ql && jl.includes(ql)) return 34;
  // Special Delhi NCR alias matching
  if (/ncr|delhi|noida|gurugram|gurgaon/.test(ql) && /ncr|delhi|noida|greater noida|gurugram|gurgaon|ghaziabad|faridabad/.test(jl)) return 28;
  if (/bengaluru|bangalore/.test(ql) && /bengaluru|bangalore/.test(jl)) return 30;
  const qTokens = ql.split(/[\s,/|]+/).filter((w) => w.length >= 3);
  let hits = 0;
  for (const tok of qTokens) if (jl.includes(tok)) hits++;
  if (hits > 0) return 18 + hits * 6;
  if (ql.includes('remote') && workMode === 'remote') return 16;
  if (/anywhere|worldwide|global|apac|asia/.test(jl)) return 10;
  if (workMode === 'remote') return 5;
  return 0;
}

function computeVacancyStatus(job) {
  if (job.isOfficialAts) return 'verified_open';
  if (job.postedAt) {
    const dt = Date.parse(job.postedAt);
    if (Number.isFinite(dt)) {
      const ageDays = (Date.now() - dt) / 86_400_000;
      if (ageDays > 45) return 'potentially_expired';
    }
  }
  return 'listed';
}

function formatSalary(min, max, currency, period) {
  const c = currency || '';
  if (min && max) return `${c ? c + ' ' : ''}${min}–${max}${period ? ' / ' + period : ''}`;
  if (min) return `${c ? c + ' ' : ''}${min}+${period ? ' / ' + period : ''}`;
  return '';
}

function normalizeCompanyName(name) {
  return String(name || '').toLowerCase().replace(/\b(inc|llc|ltd|pvt|private|limited|corp|technologies|tech|software)\b/g, '').replace(/[^a-z0-9]/g, '');
}

// ===== OFFICIAL PUBLIC ATS CONNECTORS (NO SCRAPING, NO ANTI-BOT BYPASS) =====
async function fetchGreenhouseBoard(board) {
  const slug = String(board.slug || '').trim();
  if (!slug || !/^[a-zA-Z0-9_-]+$/.test(slug)) throw new Error('Invalid Greenhouse slug');
  const url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs?content=true`;
  const r = await fetchWithTimeout(url);
  if (!r.ok) throw new Error(`Greenhouse ${slug} HTTP ${r.status}`);
  const j = await r.json();
  const list = Array.isArray(j?.jobs) ? j.jobs : [];
  const retrievedAt = new Date().toISOString();
  return list.slice(0, 220).map((it) => {
    const loc = String(it.location?.name || 'Global').trim();
    const jdText = stripHtmlToText(it.content || '');
    const workMode = detectWorkMode(loc, it.title, jdText, /remote/i.test(loc));
    return {
      id: `gh-${slug}-${it.id}`,
      source: `Official • ${board.name || slug}`,
      sourceType: 'official_ats',
      isOfficialAts: true,
      vacancyStatus: 'verified_open',
      title: String(it.title || '').trim(),
      company: String(board.name || slug).replace(/\s*\(India[^)]*\)|\s*\(Remote\)|\s*\(Finance[^)]*\)|\s*\(Equity[^)]*\)|\s*\(FinTech[^)]*\)/gi, '').trim(),
      location: loc,
      isIndia: isIndiaLocation(loc),
      isRemote: workMode === 'remote',
      workMode,
      jobType: detectJobType(it.title, '', jdText),
      experienceText: detectExperienceText(it.title, jdText),
      department: Array.isArray(it.departments) && it.departments[0] ? String(it.departments[0].name || '') : '',
      salary: '',
      tags: Array.isArray(it.departments) ? it.departments.map((d) => String(d.name || '')).filter(Boolean).slice(0, 5) : [],
      applyUrl: String(it.absolute_url || '').trim(),
      sourceUrl: url,
      postedAt: String(it.updated_at || it.first_published || '').slice(0, 10),
      retrievedAt,
      jdText,
    };
  });
}

async function fetchLeverBoard(board) {
  const slug = String(board.slug || '').trim();
  if (!slug || !/^[a-zA-Z0-9_-]+$/.test(slug)) throw new Error('Invalid Lever slug');
  const url = `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`;
  const r = await fetchWithTimeout(url);
  if (!r.ok) throw new Error(`Lever ${slug} HTTP ${r.status}`);
  const list = await r.json();
  if (!Array.isArray(list)) return [];
  const retrievedAt = new Date().toISOString();
  return list.slice(0, 200).map((it) => {
    const loc = String(it.categories?.location || 'India').trim();
    const listText = Array.isArray(it.lists) ? it.lists.map((l) => `${l.text}\n${stripHtmlToText(l.content || '', 2000)}`).join('\n\n') : '';
    const jdText = stripHtmlToText(`${it.descriptionPlain || it.description || ''}\n\n${listText}\n\n${it.additionalPlain || it.additional || ''}`);
    const workMode = detectWorkMode(loc, it.text, it.workplaceType || '', String(it.workplaceType || '').toLowerCase() === 'remote');
    return {
      id: `lv-${slug}-${it.id}`,
      source: `Official • ${board.name || slug}`,
      sourceType: 'official_ats',
      isOfficialAts: true,
      vacancyStatus: 'verified_open',
      title: String(it.text || '').trim(),
      company: String(board.name || slug).replace(/\s*\(India[^)]*\)|\s*\(Remote\)|\s*\(Finance[^)]*\)|\s*\(Equity[^)]*\)|\s*\(FinTech[^)]*\)/gi, '').trim(),
      location: loc,
      isIndia: isIndiaLocation(loc) || /\(India\)/i.test(board.name || ''),
      isRemote: workMode === 'remote',
      workMode,
      jobType: detectJobType(it.text, it.categories?.commitment || '', jdText),
      experienceText: detectExperienceText(it.text, jdText),
      department: String(it.categories?.department || it.categories?.team || '').trim(),
      salary: '',
      tags: [it.categories?.team, it.categories?.department, it.categories?.commitment].filter(Boolean).slice(0, 6),
      applyUrl: String(it.hostedUrl || it.applyUrl || '').trim(),
      sourceUrl: url,
      postedAt: it.createdAt ? new Date(Number(it.createdAt)).toISOString().slice(0, 10) : '',
      retrievedAt,
      jdText,
    };
  });
}

async function fetchAshbyBoard(board) {
  const slug = String(board.slug || '').trim();
  if (!slug || !/^[a-zA-Z0-9_-]+$/.test(slug)) throw new Error('Invalid Ashby slug');
  const url = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`;
  const r = await fetchWithTimeout(url);
  if (!r.ok) throw new Error(`Ashby ${slug} HTTP ${r.status}`);
  const j = await r.json();
  const list = Array.isArray(j?.jobs) ? j.jobs : [];
  const retrievedAt = new Date().toISOString();
  return list.slice(0, 80).map((it) => {
    const loc = String(it.location || (it.isRemote ? 'Remote' : 'Global')).trim();
    const jdText = stripHtmlToText(it.descriptionHtml || it.descriptionPlain || '');
    const workMode = detectWorkMode(loc, it.title, jdText, !!it.isRemote);
    return {
      id: `ab-${slug}-${it.id}`,
      source: `Official • ${board.name || slug}`,
      sourceType: 'official_ats',
      isOfficialAts: true,
      vacancyStatus: 'verified_open',
      title: String(it.title || '').trim(),
      company: String(board.name || slug).replace(/\s*\(India\)|\s*\(Remote\)/gi, '').trim(),
      location: loc,
      isIndia: isIndiaLocation(loc),
      isRemote: workMode === 'remote',
      workMode,
      jobType: detectJobType(it.title, it.employmentType || '', jdText),
      experienceText: detectExperienceText(it.title, jdText),
      department: String(it.department || '').trim(),
      salary: '',
      tags: [it.department, it.team].filter(Boolean).slice(0, 5),
      applyUrl: String(it.jobUrl || it.applyUrl || '').trim(),
      sourceUrl: url,
      postedAt: String(it.publishedAt || '').slice(0, 10),
      retrievedAt,
      jdText,
    };
  });
}

async function testAtsBoard({ type, slug, name }) {
  const board = { type: String(type || '').toLowerCase(), slug: String(slug || '').trim(), name: String(name || slug || '').trim() };
  try {
    let jobs = [];
    if (board.type === 'greenhouse') jobs = await fetchGreenhouseBoard(board);
    else if (board.type === 'lever') jobs = await fetchLeverBoard(board);
    else if (board.type === 'ashby') jobs = await fetchAshbyBoard(board);
    else return { ok: false, error: 'Supported ATS types: greenhouse, lever, ashby.' };
    return { ok: true, count: jobs.length, board: { ...board, id: `${board.type.slice(0, 2)}-${board.slug}`, enabled: true } };
  } catch (err) {
    return { ok: false, error: err?.message || 'Could not reach board.' };
  }
}

// ===== FREE PUBLIC AGGREGATORS =====
async function fetchRemotive(query) {
  const url = `https://remotive.com/api/remote-jobs?search=${encodeURIComponent(query || '')}&limit=25`;
  const r = await fetchWithTimeout(url);
  if (!r.ok) throw new Error(`Remotive HTTP ${r.status}`);
  const j = await r.json();
  const list = Array.isArray(j?.jobs) ? j.jobs : [];
  const retrievedAt = new Date().toISOString();
  return list.map((it) => {
    const loc = String(it.candidate_required_location || 'Remote').trim();
    const jdText = stripHtmlToText(it.description || '');
    return {
      id: `remotive-${it.id}`,
      source: 'Remotive',
      sourceType: 'aggregator',
      isOfficialAts: false,
      title: String(it.title || '').trim(),
      company: String(it.company_name || 'Company').trim(),
      location: loc,
      isIndia: isIndiaLocation(loc) || /worldwide|anywhere/i.test(loc),
      isRemote: true,
      workMode: 'remote',
      jobType: detectJobType(it.title, String(it.job_type || '').replace(/_/g, ' '), jdText),
      experienceText: detectExperienceText(it.title, jdText),
      department: String(it.category || ''),
      salary: String(it.salary || '').trim(),
      tags: Array.isArray(it.tags) ? it.tags.slice(0, 10).map(String) : [],
      applyUrl: String(it.url || '').trim(),
      sourceUrl: url,
      postedAt: String(it.publication_date || '').slice(0, 10),
      retrievedAt,
      jdText,
    };
  });
}

async function fetchArbeitnow() {
  const url = 'https://www.arbeitnow.com/api/job-board-api';
  const r = await fetchWithTimeout(url);
  if (!r.ok) throw new Error(`Arbeitnow HTTP ${r.status}`);
  const j = await r.json();
  const list = Array.isArray(j?.data) ? j.data : [];
  const retrievedAt = new Date().toISOString();
  return list.slice(0, 120).map((it) => {
    const loc = String(it.location || (it.remote ? 'Remote' : 'Global')).trim();
    const jdText = stripHtmlToText(it.description || '');
    const workMode = detectWorkMode(loc, it.title, jdText, !!it.remote);
    return {
      id: `arbeitnow-${it.slug || Math.random()}`,
      source: 'Arbeitnow',
      sourceType: 'aggregator',
      isOfficialAts: false,
      title: String(it.title || '').trim(),
      company: String(it.company_name || 'Company').trim(),
      location: loc,
      isIndia: isIndiaLocation(loc),
      isRemote: workMode === 'remote',
      workMode,
      jobType: detectJobType(it.title, Array.isArray(it.job_types) ? it.job_types.join(' ') : '', jdText),
      experienceText: detectExperienceText(it.title, jdText),
      department: '',
      salary: '',
      tags: Array.isArray(it.tags) ? it.tags.slice(0, 10).map(String) : [],
      applyUrl: String(it.url || '').trim(),
      sourceUrl: url,
      postedAt: it.created_at ? new Date(Number(it.created_at) * 1000).toISOString().slice(0, 10) : '',
      retrievedAt,
      jdText,
    };
  });
}

async function fetchJobicy(query) {
  const tag = tokenizeQuery(query)[0] || '';
  const url = tag
    ? `https://jobicy.com/api/v2/remote-jobs?count=25&tag=${encodeURIComponent(tag)}`
    : 'https://jobicy.com/api/v2/remote-jobs?count=25';
  const r = await fetchWithTimeout(url);
  if (!r.ok) throw new Error(`Jobicy HTTP ${r.status}`);
  const j = await r.json();
  const list = Array.isArray(j?.jobs) ? j.jobs : [];
  const retrievedAt = new Date().toISOString();
  return list.map((it) => {
    const loc = String(it.jobGeo || 'Remote').trim();
    const jdText = stripHtmlToText(it.jobDescription || it.jobExcerpt || '');
    return {
      id: `jobicy-${it.id}`,
      source: 'Jobicy',
      sourceType: 'aggregator',
      isOfficialAts: false,
      title: decodeHtmlEntities(it.jobTitle || '').trim(),
      company: decodeHtmlEntities(it.companyName || 'Company').trim(),
      location: loc,
      isIndia: isIndiaLocation(loc) || /anywhere|worldwide|apac/i.test(loc),
      isRemote: true,
      workMode: 'remote',
      jobType: detectJobType(it.jobTitle, Array.isArray(it.jobType) ? it.jobType.join(' ') : it.jobType, jdText),
      experienceText: String(it.jobLevel || detectExperienceText(it.jobTitle, jdText)).trim(),
      department: Array.isArray(it.jobIndustry) ? decodeHtmlEntities(it.jobIndustry[0] || '') : '',
      salary: formatSalary(it.salaryMin, it.salaryMax, it.salaryCurrency, it.salaryPeriod),
      tags: Array.isArray(it.jobIndustry) ? it.jobIndustry.slice(0, 8).map((x) => decodeHtmlEntities(x)) : [],
      applyUrl: String(it.url || '').trim(),
      sourceUrl: url,
      postedAt: String(it.pubDate || '').slice(0, 10),
      retrievedAt,
      jdText,
    };
  });
}

async function fetchRemoteOk() {
  const url = 'https://remoteok.com/api';
  const r = await fetchWithTimeout(url);
  if (!r.ok) throw new Error(`RemoteOK HTTP ${r.status}`);
  const j = await r.json();
  const list = Array.isArray(j) ? j.slice(1, 90) : [];
  const retrievedAt = new Date().toISOString();
  return list
    .filter((it) => it && it.position)
    .map((it) => {
      const loc = String(it.location || 'Remote Worldwide').trim();
      const jdText = stripHtmlToText(it.description || '');
      return {
        id: `remoteok-${it.id || it.slug}`,
        source: 'RemoteOK',
        sourceType: 'aggregator',
        isOfficialAts: false,
        title: decodeHtmlEntities(it.position || '').trim(),
        company: decodeHtmlEntities(it.company || 'Company').trim(),
        location: loc,
        isIndia: isIndiaLocation(loc) || /worldwide|anywhere/i.test(loc),
        isRemote: true,
        workMode: 'remote',
        jobType: detectJobType(it.position, '', jdText),
        experienceText: detectExperienceText(it.position, jdText),
        department: '',
        salary: formatSalary(it.salary_min, it.salary_max, 'USD', 'year'),
        tags: Array.isArray(it.tags) ? it.tags.slice(0, 10).map(String) : [],
        applyUrl: String(it.apply_url || it.url || '').trim(),
        sourceUrl: url,
        postedAt: String(it.date || '').slice(0, 10),
        retrievedAt,
        jdText,
      };
    });
}

async function fetchHimalayas() {
  const url = 'https://himalayas.app/jobs/api?limit=30';
  const r = await fetchWithTimeout(url);
  if (!r.ok) throw new Error(`Himalayas HTTP ${r.status}`);
  const j = await r.json();
  const list = Array.isArray(j?.jobs) ? j.jobs : [];
  const retrievedAt = new Date().toISOString();
  return list.map((it) => {
    const locs = Array.isArray(it.locationRestrictions) && it.locationRestrictions.length
      ? it.locationRestrictions.slice(0, 4).join(', ')
      : 'Remote Worldwide';
    const jdText = stripHtmlToText(it.description || it.excerpt || '');
    return {
      id: `himalayas-${it.guid || it.title}`,
      source: 'Himalayas',
      sourceType: 'aggregator',
      isOfficialAts: false,
      title: String(it.title || '').trim(),
      company: String(it.companyName || 'Company').trim(),
      location: locs,
      isIndia: isIndiaLocation(locs) || /worldwide/i.test(locs),
      isRemote: true,
      workMode: 'remote',
      jobType: detectJobType(it.title, it.employmentType || '', jdText),
      experienceText: Array.isArray(it.seniority) && it.seniority.length ? it.seniority.join(', ') : detectExperienceText(it.title, jdText),
      department: Array.isArray(it.parentCategories) ? String(it.parentCategories[0] || '') : '',
      salary: formatSalary(it.minSalary, it.maxSalary, it.currency, it.salaryPeriod),
      tags: [...(Array.isArray(it.categories) ? it.categories : []), ...(Array.isArray(it.seniority) ? it.seniority : [])].slice(0, 8),
      applyUrl: String(it.applicationLink || it.guid || '').trim(),
      sourceUrl: url,
      postedAt: it.pubDate ? new Date(Number(it.pubDate) * 1000).toISOString().slice(0, 10) : '',
      retrievedAt,
      jdText,
    };
  });
}

async function fetchAdzunaIndia({ appId, appKey, query, location }) {
  if (!appId || !appKey) return [];
  const where = location && !/remote|worldwide/i.test(location) ? location : 'India';
  const url = `https://api.adzuna.com/v1/api/jobs/in/search/1?app_id=${encodeURIComponent(appId)}&app_key=${encodeURIComponent(appKey)}&what=${encodeURIComponent(query || 'software')}&where=${encodeURIComponent(where)}&results_per_page=20&content-type=application/json`;
  const r = await fetchWithTimeout(url);
  if (!r.ok) throw new Error(`Adzuna India HTTP ${r.status}`);
  const j = await r.json();
  const list = Array.isArray(j?.results) ? j.results : [];
  const retrievedAt = new Date().toISOString();
  return list.map((it) => {
    const loc = String(it.location?.display_name || where || 'India').trim();
    const jdText = stripHtmlToText(it.description || '');
    const workMode = detectWorkMode(loc, it.title, jdText, false);
    return {
      id: `adzuna-${it.id}`,
      source: 'Adzuna India',
      sourceType: 'authorized_api',
      isOfficialAts: false,
      title: String(it.title || '').trim(),
      company: String(it.company?.display_name || 'Company').trim(),
      location: loc,
      isIndia: true,
      isRemote: workMode === 'remote',
      workMode,
      jobType: detectJobType(it.title, it.contract_time || '', jdText),
      experienceText: detectExperienceText(it.title, jdText),
      department: String(it.category?.label || ''),
      salary: formatSalary(it.salary_min ? Math.round(it.salary_min) : '', it.salary_max ? Math.round(it.salary_max) : '', 'INR', 'year'),
      tags: [it.category?.label].filter(Boolean),
      applyUrl: String(it.redirect_url || '').trim(),
      sourceUrl: 'https://developer.adzuna.com/',
      postedAt: String(it.created || '').slice(0, 10),
      retrievedAt,
      jdText,
    };
  });
}

async function fetchJSearchIndia({ rapidApiKey, query, location }) {
  if (!rapidApiKey) return [];
  const qLoc = location && !/anywhere|worldwide/i.test(location) ? location : 'India';
  const fullQ = `${query || 'analyst'} in ${qLoc}`;
  const url = `https://jsearch.p.rapidapi.com/search?query=${encodeURIComponent(fullQ)}&page=1&num_pages=2&country=in&date_posted=month`;
  const r = await fetchWithTimeout(url, {
    headers: {
      'X-RapidAPI-Key': String(rapidApiKey).trim(),
      'X-RapidAPI-Host': 'jsearch.p.rapidapi.com',
    },
  }, 11000);
  if (!r.ok) throw new Error(`JSearch HTTP ${r.status}`);
  const j = await r.json();
  const list = Array.isArray(j?.data) ? j.data : [];
  const retrievedAt = new Date().toISOString();
  return list.slice(0, 30).map((it) => {
    const loc = [it.job_city, it.job_state, it.job_country].filter(Boolean).join(', ') || qLoc;
    const jdText = stripHtmlToText(it.job_description || '');
    const workMode = detectWorkMode(loc, it.job_title, jdText, !!it.job_is_remote);
    return {
      id: `jsearch-${it.job_id || Math.random()}`,
      source: it.job_publisher ? `JSearch • ${it.job_publisher}` : 'JSearch (LinkedIn/Indeed/Google)',
      sourceType: 'authorized_api',
      isOfficialAts: false,
      title: String(it.job_title || '').trim(),
      company: String(it.employer_name || 'Company').trim(),
      location: loc,
      isIndia: isIndiaLocation(loc) || String(it.job_country || '').toUpperCase() === 'IN',
      isRemote: workMode === 'remote',
      workMode,
      jobType: detectJobType(it.job_title, it.job_employment_type || '', jdText),
      experienceText: detectExperienceText(it.job_title, jdText),
      department: '',
      salary: formatSalary(it.job_min_salary || '', it.job_max_salary || '', it.job_salary_currency || 'INR', String(it.job_salary_period || 'year').toLowerCase()),
      tags: Array.isArray(it.job_required_skills) ? it.job_required_skills.slice(0, 8) : [],
      applyUrl: String(it.job_apply_link || it.job_google_link || '').trim(),
      sourceUrl: 'https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch',
      postedAt: String(it.job_posted_at_datetime_utc || '').slice(0, 10),
      retrievedAt,
      jdText,
    };
  });
}

async function fetchJoobleIndia({ apiKey, query, location }) {
  if (!apiKey) return [];
  const key = String(apiKey).trim();
  const where = location && !/remote|worldwide|anywhere/i.test(location) ? location : 'India';
  const url = `https://jooble.org/api/${encodeURIComponent(key)}`;
  const r = await fetchWithTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      keywords: String(query || 'financial analyst').trim(),
      location: where,
      ResultOnPage: 25,
    }),
  }, 10000);
  if (!r.ok) throw new Error(`Jooble HTTP ${r.status}`);
  const j = await r.json();
  const list = Array.isArray(j?.jobs) ? j.jobs : [];
  const retrievedAt = new Date().toISOString();
  return list.slice(0, 30).map((it, idx) => {
    const loc = String(it.location || where || 'India').trim();
    const jdText = stripHtmlToText(it.snippet || '');
    const workMode = detectWorkMode(loc, it.title, jdText, false);
    return {
      id: `jooble-${it.id || idx}-${Date.now()}`,
      source: it.source ? `Jooble • ${it.source}` : 'Jooble India',
      sourceType: 'authorized_api',
      isOfficialAts: false,
      title: decodeHtmlEntities(it.title || '').trim(),
      company: decodeHtmlEntities(it.company || 'Company').trim(),
      location: loc,
      isIndia: isIndiaLocation(loc) || /india/i.test(where),
      isRemote: workMode === 'remote',
      workMode,
      jobType: detectJobType(it.title, it.type || '', jdText),
      experienceText: detectExperienceText(it.title, jdText),
      department: '',
      salary: String(it.salary || '').trim(),
      tags: [],
      applyUrl: String(it.link || '').trim(),
      sourceUrl: 'https://jooble.org/api/about',
      postedAt: String(it.updated || '').slice(0, 10),
      retrievedAt,
      jdText,
    };
  });
}

function dedupePreferOfficial(jobs) {
  const byKey = new Map();
  let dupesRemoved = 0;
  for (const j of jobs) {
    if (!j || !j.title) continue;
    const key = `${normalizeCompanyName(j.company)}|${j.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 48)}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, j);
      continue;
    }
    dupesRemoved++;
    // Always prefer Official Company Career Page (Greenhouse/Lever/Ashby) over aggregators!
    const pickNew = (j.isOfficialAts && !existing.isOfficialAts) ||
      ((j.isOfficialAts === existing.isOfficialAts) && (j.jdText || '').length > (existing.jdText || '').length);
    if (pickNew) {
      byKey.set(key, { ...j, alsoListedOn: [...new Set([...(existing.alsoListedOn || []), existing.source])] });
    } else {
      existing.alsoListedOn = [...new Set([...(existing.alsoListedOn || []), j.source])];
    }
  }
  return { jobs: [...byKey.values()], dupesRemoved };
}

function extractJsonLdJobDescription(html) {
  const blocks = html.match(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (const blk of blocks) {
    const inner = blk.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '').trim();
    try {
      const parsed = JSON.parse(inner);
      const candidates = Array.isArray(parsed) ? parsed : (Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed]);
      for (const obj of candidates) {
        if (obj && String(obj['@type'] || '').toLowerCase().includes('jobposting') && obj.description) {
          const vt = obj.validThrough ? Date.parse(obj.validThrough) : NaN;
          const expired = Number.isFinite(vt) && vt < Date.now();
          return {
            title: decodeHtmlEntities(obj.title || '').trim(),
            company: decodeHtmlEntities(obj.hiringOrganization?.name || '').trim(),
            location: decodeHtmlEntities(
              obj.jobLocation?.address?.addressLocality ||
              obj.jobLocation?.address?.addressCountry ||
              (Array.isArray(obj.jobLocation) ? obj.jobLocation[0]?.address?.addressLocality : '') || ''
            ).trim(),
            postedAt: String(obj.datePosted || '').slice(0, 10),
            validThrough: String(obj.validThrough || '').slice(0, 10),
            vacancyStatus: expired ? 'potentially_expired' : 'verified_open',
            jdText: stripHtmlToText(obj.description),
          };
        }
      }
    } catch { /* ignore malformed json-ld */ }
  }
  return null;
}

async function fetchJobDescription(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!isSafePublicUrl(url)) {
    return { ok: false, error: 'Enter a valid public http:// or https:// job posting URL.' };
  }
  try {
    const r = await fetchWithTimeout(url, { accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5' }, 9500);
    if (r.status === 404 || r.status === 410) {
      return { ok: false, vacancyStatus: 'potentially_expired', error: `Posting returned HTTP ${r.status} (likely closed or removed).` };
    }
    if (r.status === 401 || r.status === 403 || r.status === 429) {
      return {
        ok: false,
        blocked: true,
        vacancyStatus: 'listed',
        error: `This site blocked automated access (HTTP ${r.status}). Open it in your browser, copy the Job Description, and paste it manually.`,
      };
    }
    if (!r.ok) return { ok: false, error: `Could not fetch URL (HTTP ${r.status}).` };
    const text = (await r.text()).slice(0, MAX_HTML_BYTES);
    if (/captcha|cf-browser-verification|verify you are human|sign in to linkedin|authwall/i.test(text.slice(0, 12000))) {
      return {
        ok: false,
        blocked: true,
        vacancyStatus: 'listed',
        error: 'This site requires login or bot verification. Please copy & paste the Job Description manually.',
      };
    }
    const ld = extractJsonLdJobDescription(text);
    if (ld && ld.jdText && ld.jdText.length >= 100) {
      return { ok: true, ...ld, url, method: 'json-ld', checkedAt: new Date().toISOString() };
    }
    const closedHint = /no longer accepting applications|this job has expired|position has been filled|job is closed/i.test(text.slice(0, 40000));
    const titleM = text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const cleaned = stripHtmlToText(text, MAX_JD_CHARS);
    if (cleaned.length < 120) {
      return { ok: false, error: 'Could not extract readable JD text from that page. Try pasting the JD manually.' };
    }
    return {
      ok: true,
      title: titleM ? decodeHtmlEntities(titleM[1]).replace(/\s+/g, ' ').trim().slice(0, 120) : '',
      company: '',
      location: '',
      vacancyStatus: closedHint ? 'potentially_expired' : 'listed',
      jdText: cleaned,
      url,
      method: 'html-extract',
      checkedAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      ok: false,
      error: err?.name === 'AbortError'
        ? 'Timed out fetching job description. Try pasting the JD directly.'
        : `Fetch failed: ${err?.message || 'network error'}`,
    };
  }
}

async function verifyJobVacancy(rawUrl, isOfficialAts = false) {
  const url = String(rawUrl || '').trim();
  if (!isSafePublicUrl(url)) {
    return { ok: false, vacancyStatus: 'listed', note: 'No valid public URL available to verify.' };
  }
  const res = await fetchJobDescription(url);
  if (res.ok) {
    return {
      ok: true,
      vacancyStatus: isOfficialAts && res.vacancyStatus !== 'potentially_expired' ? 'verified_open' : res.vacancyStatus,
      checkedAt: res.checkedAt,
      validThrough: res.validThrough || '',
      jdText: res.jdText && res.jdText.length >= 160 ? res.jdText : '',
      note: res.vacancyStatus === 'potentially_expired'
        ? 'Page indicates this vacancy may be closed or past its valid date.'
        : (res.vacancyStatus === 'verified_open' ? 'Confirmed open via structured JobPosting schema.' : 'Page is reachable (status unconfirmed without employer ATS feed).'),
    };
  }
  return {
    ok: false,
    vacancyStatus: res.vacancyStatus || 'listed',
    checkedAt: new Date().toISOString(),
    blocked: !!res.blocked,
    note: res.error || 'Could not confirm vacancy status.',
  };
}

async function searchJobsWithGemini({ geminiLive, query, location, limit = 12 }) {
  const key = geminiLive?.vault?.getKey?.() || '';
  if (!key || key.length < 10) return { ok: false, jobs: [], reason: 'no-key' };

  const prompt = [
    `Find up to ${limit} real, currently open job listings in India (or remote open to India) for "${query}" in "${location || 'India'}".`,
    'Search official company career pages, Big 4 / investment research / valuation firms, FinTechs, Greenhouse, Lever, Ashby, Naukri, LinkedIn, Indeed, JobHai, Foundit, Wellfound, or Internshala.',
    'Return ONLY a raw JSON array (no markdown fences, no commentary) with keys: title, company, location, salary, jobType, experienceText, applyUrl, postedAt, jdSummary (detailed 60-140 word description listing real required skills & responsibilities).',
    'Never invent fake companies, fake salaries, or fake URLs. If unsure of exact URL, leave applyUrl empty.',
  ].join('\n');

  try {
    if (!geminiLive.cachedGenModels?.length) {
      try { await geminiLive.discover(); } catch {}
    }
    const candidates = [
      geminiLive.cachedGenModels?.[0],
      'gemini-2.5-flash',
      'gemini-2.0-flash',
    ].filter((m, idx, arr) => m && !/lite|8b/i.test(m) && arr.indexOf(m) === idx);
    if (!candidates.length) candidates.push('gemini-2.5-flash');

    let lastReason = 'unavailable';
    for (const model of candidates) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
        const r = await fetchWithTimeout(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            tools: [{ google_search: {} }],
            generationConfig: { temperature: 0.2 },
          }),
        }, 20000);
        if (!r.ok) {
          lastReason = `${model}: HTTP ${r.status}`;
          if (r.status === 400 || r.status === 404) continue; // Try next grounding-capable model
          break;
        }
        const j = await r.json();
        const rawText = (j?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('\n').trim();
        const stripped = rawText.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
        const groundChunks = (j?.candidates?.[0]?.groundingMetadata?.groundingChunks || []).filter((c) => c?.web && isSafePublicUrl(c.web.uri));
        const groundLinks = groundChunks.map((c) => c.web.uri);
        const retrievedAt = new Date().toISOString();

        const jsonMatch = stripped.match(/\[[\s\S]*\]/);
        if (jsonMatch) {
          let arr = null;
          try { arr = JSON.parse(jsonMatch[0]); } catch { arr = null; }
          if (Array.isArray(arr) && arr.length) {
            const jobs = arr.filter((it) => it && it.title && it.company).slice(0, limit).map((it, idx) => {
              const loc = String(it.location || location || 'India').trim();
              const jdText = String(it.jdSummary || '').trim();
              const workMode = detectWorkMode(loc, it.title, jdText, /remote|wfh/i.test(loc));
              return {
                id: `gemini-web-${idx}-${Date.now()}`,
                source: 'Web Search (Gemini)',
                sourceType: 'web_grounded',
                isOfficialAts: false,
                vacancyStatus: 'listed',
                title: String(it.title).trim(),
                company: String(it.company).trim(),
                location: loc,
                isIndia: isIndiaLocation(loc) || /india/i.test(location || ''),
                isRemote: workMode === 'remote',
                workMode,
                jobType: detectJobType(it.title, it.jobType || '', jdText),
                experienceText: String(it.experienceText || detectExperienceText(it.title, jdText)).trim(),
                department: '',
                salary: String(it.salary || '').trim(),
                tags: [],
                applyUrl: isSafePublicUrl(it.applyUrl) ? String(it.applyUrl) : (groundLinks[idx] || ''),
                sourceUrl: groundLinks[idx] || '',
                postedAt: String(it.postedAt || '').slice(0, 10),
                retrievedAt,
                jdText,
              };
            });
            if (jobs.length) return { ok: true, jobs, model };
          }
        }
        // Fallback: surface real grounded web result links if model returned prose instead of strict JSON
        if (groundChunks.length) {
          const fallbackJobs = groundChunks.slice(0, Math.min(limit, 8)).map((c, idx) => {
            const rawTitle = String(c.web.title || '').trim();
            const parts = rawTitle.split(/\s+[-|•]\s+/);
            const title = (parts[0] || rawTitle || `${query} Opening`).slice(0, 95);
            const company = (parts[1] || 'Grounded Web Listing').slice(0, 60);
            return {
              id: `gemini-link-${idx}-${Date.now()}`,
              source: 'Web Search (Gemini Grounded)',
              sourceType: 'web_grounded',
              isOfficialAts: false,
              vacancyStatus: 'listed',
              title,
              company,
              location: location || 'India',
              isIndia: true,
              isRemote: /remote/i.test(rawTitle),
              workMode: /remote/i.test(rawTitle) ? 'remote' : 'onsite',
              jobType: detectJobType(title, '', ''),
              experienceText: detectExperienceText(title, ''),
              department: '',
              salary: '',
              tags: [],
              applyUrl: c.web.uri,
              sourceUrl: c.web.uri,
              postedAt: '',
              retrievedAt,
              jdText: `Grounded listing returned via Google Search for "${query}". Click "Open & Verify" or paste the full Job Description to run exact skill matching.`,
            };
          });
          return { ok: true, jobs: fallbackJobs, model };
        }
        lastReason = `${model}: no-json`;
      } catch (innerErr) {
        lastReason = innerErr?.name === 'AbortError' ? `${model}: timeout (20s)` : `${model}: ${innerErr?.message || 'error'}`;
      }
    }
    return { ok: false, jobs: [], reason: lastReason };
  } catch (err) {
    return { ok: false, jobs: [], reason: err?.message || 'error' };
  }
}

const ROLE_SYNONYM_GROUPS = [
  { re: /\b(valuation|equity research|investment banking|ib|m&a|dcf|lbo|financial analyst|fp&a|corporate finance|portfolio|equity|fund|research analyst)\b/i, extra: ['finance', 'financial', 'valuation', 'equity', 'accounting', 'audit', 'risk', 'treasury', 'tax', 'fp&a', 'analyst', 'credit', 'investment', 'portfolio', 'capital', 'underwriting', 'compliance', 'cfa', 'chartered'] },
  { re: /\b(chartered accountant|ca|audit|tax|gst|statutory|internal audit|accountant|accounts)\b/i, extra: ['accounting', 'audit', 'tax', 'finance', 'controller', 'bookkeeping', 'gaap', 'ifrs', 'reconciliation', 'compliance'] },
  { re: /\b(data analyst|business analyst|bi analyst|mis)\b/i, extra: ['analytics', 'analyst', 'sql', 'power bi', 'tableau', 'excel', 'data', 'insights', 'reporting', 'bi'] },
];

function getExpandedTerms(qRaw) {
  const base = tokenizeQuery(qRaw);
  const extras = new Set();
  for (const g of ROLE_SYNONYM_GROUPS) {
    if (g.re.test(qRaw)) g.extra.forEach((e) => { if (!base.includes(e)) extras.add(e); });
  }
  return { base, extras: [...extras] };
}

function scoreJobRelevance(job, opts = {}) {
  const qRaw = String(opts.query || '').trim().toLowerCase();
  const { base: qTokens, extras: synTokens } = getExpandedTerms(qRaw);
  const titleL = String(job.title || '').toLowerCase();
  const tagsL = (Array.isArray(job.tags) ? job.tags.join(' ') : '').toLowerCase();
  const descL = String(job.jdText || '').toLowerCase().slice(0, 4500);
  const compL = String(job.company || '').toLowerCase();
  const skillsL = String(opts.skills || '').toLowerCase().split(/[,;]/).map((s) => s.trim()).filter((s) => s.length >= 2);

  let score = 0;
  let strongRoleHit = false;
  if (qRaw && titleL.includes(qRaw)) { score += 52; strongRoleHit = true; }
  for (const tok of qTokens) {
    if (titleL.includes(tok)) { score += 18; strongRoleHit = true; }
    else if (tagsL.includes(tok)) score += 11;
    else if (compL.includes(tok)) score += 6;
    else if (descL.includes(tok)) score += 5;
  }
  // Gently boost genuine adjacent domain roles by TITLE/DEPARTMENT only (avoid matching "equity compensation" in tech JDs)
  let synHits = 0;
  for (const syn of synTokens) {
    if (synHits >= 3) break;
    if (titleL.includes(syn) || tagsL.includes(syn)) { score += 10; synHits++; }
  }
  for (const sk of skillsL) {
    if (titleL.includes(sk) || tagsL.includes(sk)) score += 9;
    else if (descL.includes(sk)) score += 4;
  }
  const locS = locationScore(job.location, opts.location || 'India', job.workMode);
  score += locS;
  if (job.isOfficialAts) score += 12; // Prefer official company career pages
  if (job.isIndia && (!opts.location || /india|bengaluru|bangalore|noida|delhi|gurugram|pune|hyderabad|mumbai|chennai/i.test(opts.location))) {
    score += 14;
  }
  if ((job.jdText || '').length >= 250) score += 6;
  return { score, locMatch: locS >= 16, strongRoleHit: strongRoleHit || synHits > 0 };
}

function passesStructuredFilters(job, opts = {}) {
  if (opts.verifiedOnly && job.vacancyStatus !== 'verified_open') return false;
  if (opts.remoteOnly && job.workMode !== 'remote') return false;
  if (opts.workMode && opts.workMode !== 'all' && job.workMode !== opts.workMode) return false;
  if (opts.jobType && opts.jobType !== 'all') {
    if (opts.jobType === 'trainee' && !/trainee|intern/.test(job.jobType)) return false;
    else if (opts.jobType !== 'trainee' && job.jobType !== opts.jobType) return false;
  }
  if (opts.companyFilter && !String(job.company || '').toLowerCase().includes(String(opts.companyFilter).toLowerCase())) return false;
  if (opts.department && opts.department !== 'all') {
    const depBlob = `${job.department || ''} ${job.title || ''} ${(job.tags || []).join(' ')}`.toLowerCase();
    if (!depBlob.includes(String(opts.department).toLowerCase())) return false;
  }
  if (opts.experienceLevel && opts.experienceLevel !== 'all') {
    const expBlob = `${job.experienceText || ''} ${job.title || ''} ${(job.jdText || '').slice(0, 600)}`.toLowerCase();
    if (opts.experienceLevel === 'fresher' && !/fresher|intern|graduate|entry|0[\s-]*1|0[\s-]*2|junior|associate/.test(expBlob)) return false;
    if (opts.experienceLevel === 'senior' && !/senior|sr\.?|lead|staff|principal|manager|5\+|6\+|7\+|8\+/.test(expBlob)) return false;
  }
  if (opts.postedDays && Number(opts.postedDays) > 0 && job.postedAt) {
    const dt = Date.parse(job.postedAt);
    if (Number.isFinite(dt)) {
      const ageDays = (Date.now() - dt) / 86_400_000;
      if (ageDays > Number(opts.postedDays)) return false;
    }
  }
  return true;
}

async function searchJobs(opts = {}) {
  const q = String(opts.query || '').trim();
  const loc = String(opts.location || 'India').trim();
  const limit = Math.max(5, Math.min(80, Number(opts.limit || 50)));
  const atsBoards = Array.isArray(opts.atsBoards) ? opts.atsBoards.filter((b) => b && b.enabled !== false) : [];
  const sources = [];
  const tasks = [];

  // 1. Official Company Career Pages (Greenhouse / Lever / Ashby)
  for (const b of atsBoards.slice(0, 14)) {
    if (b.type === 'greenhouse') tasks.push({ name: `Official: ${b.name}`, fn: () => fetchGreenhouseBoard(b) });
    else if (b.type === 'lever') tasks.push({ name: `Official: ${b.name}`, fn: () => fetchLeverBoard(b) });
    else if (b.type === 'ashby') tasks.push({ name: `Official: ${b.name}`, fn: () => fetchAshbyBoard(b) });
  }

  // 2. Free Public Job Aggregators
  tasks.push({ name: 'Remotive', fn: () => fetchRemotive(q) });
  tasks.push({ name: 'Arbeitnow', fn: () => fetchArbeitnow() });
  tasks.push({ name: 'Jobicy', fn: () => fetchJobicy(q) });
  tasks.push({ name: 'RemoteOK', fn: () => fetchRemoteOk() });
  tasks.push({ name: 'Himalayas', fn: () => fetchHimalayas() });

  // 3. Optional Authorized India APIs (free keys saved encrypted in ~/.vaanilens/)
  if (opts.adzuna?.appId && opts.adzuna?.appKey) {
    tasks.push({ name: 'Adzuna India', fn: () => fetchAdzunaIndia({ appId: opts.adzuna.appId, appKey: opts.adzuna.appKey, query: q, location: loc }) });
  }
  if (opts.jsearch?.rapidApiKey) {
    tasks.push({ name: 'JSearch (LinkedIn/Indeed/Glassdoor)', fn: () => fetchJSearchIndia({ rapidApiKey: opts.jsearch.rapidApiKey, query: q, location: loc }) });
  }
  if (opts.jooble?.apiKey) {
    tasks.push({ name: 'Jooble India', fn: () => fetchJoobleIndia({ apiKey: opts.jooble.apiKey, query: q, location: loc }) });
  }

  // 4. Optional Gemini Google Search Grounding (uses existing encrypted vault key)
  if (opts.useGeminiWeb !== false && opts.geminiLive && q) {
    tasks.push({
      name: 'Web Search (Gemini)',
      fn: async () => {
        const r = await searchJobsWithGemini({ geminiLive: opts.geminiLive, query: q, location: loc, limit: 12 });
        if (!r.ok) throw new Error(r.reason || 'no results');
        return r.jobs;
      },
    });
  }

  const settled = await Promise.allSettled(tasks.map((t) => t.fn()));
  let all = [];
  settled.forEach((res, i) => {
    const name = tasks[i].name;
    if (res.status === 'fulfilled' && Array.isArray(res.value)) {
      sources.push({ name, ok: true, count: res.value.length });
      all.push(...res.value);
    } else {
      sources.push({ name, ok: false, count: 0, error: res.reason?.message || 'unavailable' });
    }
  });

  const { jobs: deduped, dupesRemoved } = dedupePreferOfficial(all);
  const annotated = deduped.map((job) => {
    const vacancyStatus = job.vacancyStatus || computeVacancyStatus(job);
    const { score, locMatch, strongRoleHit } = scoreJobRelevance(job, opts);
    return { ...job, vacancyStatus, locMatch, strongRoleHit, relevanceScore: Math.max(0, Math.round(score)) };
  });

  const strict = annotated
    .filter((j) => passesStructuredFilters(j, opts))
    .filter((j) => !q || j.strongRoleHit)
    .sort((a, b) => b.relevanceScore - a.relevanceScore);

  const rawList = strict.length >= 3
    ? strict
    : annotated
      .filter((j) => passesStructuredFilters(j, { ...opts, experienceLevel: 'all', postedDays: 0 }))
      .filter((j) => !q || j.strongRoleHit || j.relevanceScore >= 24)
      .sort((a, b) => b.relevanceScore - a.relevanceScore);

  // Interleave so multiple companies (Paytm, Groww, Stripe, Razorpay, Meesho, Gemini Web, etc.) appear up front
  const firstWave = [];
  const overflow = [];
  const seenPerCompany = new Map();
  for (const job of rawList) {
    const ck = normalizeCompanyName(job.company || job.source);
    const cnt = seenPerCompany.get(ck) || 0;
    if (cnt < 3) {
      seenPerCompany.set(ck, cnt + 1);
      firstWave.push(job);
    } else {
      overflow.push(job);
    }
  }
  const pool = [...firstWave, ...overflow];

  return {
    ok: true,
    jobs: pool.slice(0, limit),
    totalFound: strict.length,
    totalScanned: deduped.length,
    dupesRemoved,
    verifiedOpenCount: strict.filter((j) => j.vacancyStatus === 'verified_open').length,
    indiaCount: strict.filter((j) => j.isIndia).length,
    sources,
    query: q,
    location: loc,
    fetchedAt: new Date().toISOString(),
  };
}

module.exports = {
  searchJobs,
  fetchJobDescription,
  verifyJobVacancy,
  testAtsBoard,
  stripHtmlToText,
  isSafePublicUrl,
  isIndiaLocation,
  computeVacancyStatus,
  dedupePreferOfficial,
  SOURCE_POLICY_CATALOG,
};
