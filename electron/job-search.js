'use strict';

const net = require('node:net');

const USER_AGENT = 'VaaniLens-Studio/7.7 (+https://github.com/swastikverse/vaanilens-studio)';
const FETCH_TIMEOUT_MS = 7000;
const MAX_HTML_BYTES = 1_500_000;
const MAX_JD_CHARS = 9000;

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
  // Decode double-escaped HTML commonly returned by RemoteOK / Jobicy feeds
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

function tokenizeQuery(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !['the', 'and', 'for', 'with', 'in', 'at', 'of', 'to', 'job', 'jobs', 'role', 'developer', 'engineer'].includes(t));
}

function locationScore(jobLoc, queryLoc, isRemote) {
  const ql = String(queryLoc || '').trim().toLowerCase();
  if (!ql || ql === 'anywhere' || ql === 'global' || ql === 'worldwide') return 1;
  const jl = String(jobLoc || '').toLowerCase();
  if (ql.includes('remote') && (isRemote || /remote|anywhere|worldwide|global/.test(jl))) return 18;
  if (jl && ql && jl.includes(ql)) return 26;
  const qTokens = ql.split(/[\s,/|]+/).filter((w) => w.length >= 3);
  let hits = 0;
  for (const tok of qTokens) {
    if (jl.includes(tok)) hits++;
  }
  if (hits > 0) return 14 + hits * 6;
  if (/india|apac|asia|worldwide|anywhere|global/.test(jl) && /india|bengaluru|bangalore|noida|delhi|gurugram|gurgaon|pune|hyderabad|mumbai|chennai|kolkata|jaipur|ahmedabad/.test(ql)) {
    return 12;
  }
  if (/anywhere|worldwide|global/.test(jl)) return 8;
  if (isRemote) return 4;
  return 0;
}

function scoreJobRelevance(job, query, location, remoteOnly = false) {
  const qRaw = String(query || '').trim().toLowerCase();
  const qTokens = tokenizeQuery(qRaw);
  const titleL = String(job.title || '').toLowerCase();
  const tagsL = (Array.isArray(job.tags) ? job.tags.join(' ') : '').toLowerCase();
  const descL = String(job.jdText || '').toLowerCase().slice(0, 4000);
  const compL = String(job.company || '').toLowerCase();

  let score = 0;
  if (qRaw && titleL.includes(qRaw)) score += 40;
  for (const tok of qTokens) {
    if (titleL.includes(tok)) score += 16;
    else if (tagsL.includes(tok)) score += 10;
    else if (compL.includes(tok)) score += 6;
    else if (descL.includes(tok)) score += 4;
  }
  // Full role-word match bonus (keeps "Software Engineer" / "Data Analyst" relevant)
  const rawWords = qRaw.split(/\s+/).filter((w) => w.length >= 3);
  for (const w of rawWords) {
    if (titleL.includes(w)) score += 5;
  }

  const locS = locationScore(job.location, location, job.isRemote);
  score += locS;
  if (remoteOnly && !job.isRemote && !/remote|anywhere|worldwide/i.test(job.location || '')) {
    score -= 25;
  }
  if (job.jdText && job.jdText.length >= 250) score += 6;
  return { score, locMatch: locS >= 12 };
}

function formatSalary(min, max, currency, period) {
  const c = currency || '';
  if (min && max) return `${c ? c + ' ' : ''}${min}–${max}${period ? ' / ' + period : ''}`;
  if (min) return `${c ? c + ' ' : ''}${min}+${period ? ' / ' + period : ''}`;
  return '';
}

async function fetchRemotive(query) {
  const url = `https://remotive.com/api/remote-jobs?search=${encodeURIComponent(query || '')}&limit=25`;
  const r = await fetchWithTimeout(url);
  if (!r.ok) throw new Error(`Remotive HTTP ${r.status}`);
  const j = await r.json();
  const list = Array.isArray(j?.jobs) ? j.jobs : [];
  return list.map((it) => ({
    id: `remotive-${it.id}`,
    source: 'Remotive',
    title: String(it.title || '').trim(),
    company: String(it.company_name || 'Company').trim(),
    location: String(it.candidate_required_location || 'Remote').trim(),
    isRemote: true,
    jobType: String(it.job_type || 'Full-time').replace(/_/g, ' '),
    salary: String(it.salary || '').trim(),
    tags: Array.isArray(it.tags) ? it.tags.slice(0, 10).map(String) : [],
    applyUrl: String(it.url || '').trim(),
    postedAt: String(it.publication_date || '').slice(0, 10),
    jdText: stripHtmlToText(it.description || ''),
  }));
}

async function fetchArbeitnow() {
  const url = 'https://www.arbeitnow.com/api/job-board-api';
  const r = await fetchWithTimeout(url);
  if (!r.ok) throw new Error(`Arbeitnow HTTP ${r.status}`);
  const j = await r.json();
  const list = Array.isArray(j?.data) ? j.data : [];
  return list.slice(0, 120).map((it) => ({
    id: `arbeitnow-${it.slug || Math.random()}`,
    source: 'Arbeitnow',
    title: String(it.title || '').trim(),
    company: String(it.company_name || 'Company').trim(),
    location: String(it.location || (it.remote ? 'Remote' : 'Global')).trim(),
    isRemote: !!it.remote,
    jobType: Array.isArray(it.job_types) && it.job_types.length ? it.job_types.join(', ') : 'Full-time',
    salary: '',
    tags: Array.isArray(it.tags) ? it.tags.slice(0, 10).map(String) : [],
    applyUrl: String(it.url || '').trim(),
    postedAt: it.created_at ? new Date(Number(it.created_at) * 1000).toISOString().slice(0, 10) : '',
    jdText: stripHtmlToText(it.description || ''),
  }));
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
  return list.map((it) => ({
    id: `jobicy-${it.id}`,
    source: 'Jobicy',
    title: decodeHtmlEntities(it.jobTitle || '').trim(),
    company: decodeHtmlEntities(it.companyName || 'Company').trim(),
    location: String(it.jobGeo || 'Remote').trim(),
    isRemote: true,
    jobType: Array.isArray(it.jobType) ? it.jobType.join(', ') : String(it.jobType || 'Full-time'),
    salary: formatSalary(it.salaryMin, it.salaryMax, it.salaryCurrency, it.salaryPeriod),
    tags: Array.isArray(it.jobIndustry) ? it.jobIndustry.slice(0, 8).map((x) => decodeHtmlEntities(x)) : [],
    applyUrl: String(it.url || '').trim(),
    postedAt: String(it.pubDate || '').slice(0, 10),
    jdText: stripHtmlToText(it.jobDescription || it.jobExcerpt || ''),
  }));
}

async function fetchRemoteOk() {
  const url = 'https://remoteok.com/api';
  const r = await fetchWithTimeout(url);
  if (!r.ok) throw new Error(`RemoteOK HTTP ${r.status}`);
  const j = await r.json();
  const list = Array.isArray(j) ? j.slice(1, 90) : [];
  return list
    .filter((it) => it && it.position)
    .map((it) => ({
      id: `remoteok-${it.id || it.slug}`,
      source: 'RemoteOK',
      title: decodeHtmlEntities(it.position || '').trim(),
      company: decodeHtmlEntities(it.company || 'Company').trim(),
      location: String(it.location || 'Remote Worldwide').trim(),
      isRemote: true,
      jobType: 'Full-time',
      salary: formatSalary(it.salary_min, it.salary_max, 'USD', 'year'),
      tags: Array.isArray(it.tags) ? it.tags.slice(0, 10).map(String) : [],
      applyUrl: String(it.apply_url || it.url || '').trim(),
      postedAt: String(it.date || '').slice(0, 10),
      jdText: stripHtmlToText(it.description || ''),
    }));
}

async function fetchHimalayas() {
  const url = 'https://himalayas.app/jobs/api?limit=30';
  const r = await fetchWithTimeout(url);
  if (!r.ok) throw new Error(`Himalayas HTTP ${r.status}`);
  const j = await r.json();
  const list = Array.isArray(j?.jobs) ? j.jobs : [];
  return list.map((it) => {
    const locs = Array.isArray(it.locationRestrictions) && it.locationRestrictions.length
      ? it.locationRestrictions.slice(0, 4).join(', ')
      : 'Remote Worldwide';
    return {
      id: `himalayas-${it.guid || it.title}`,
      source: 'Himalayas',
      title: String(it.title || '').trim(),
      company: String(it.companyName || 'Company').trim(),
      location: locs,
      isRemote: true,
      jobType: String(it.employmentType || 'Full-time'),
      salary: formatSalary(it.minSalary, it.maxSalary, it.currency, it.salaryPeriod),
      tags: [...(Array.isArray(it.categories) ? it.categories : []), ...(Array.isArray(it.seniority) ? it.seniority : [])].slice(0, 8),
      applyUrl: String(it.applicationLink || it.guid || '').trim(),
      postedAt: it.pubDate ? new Date(Number(it.pubDate) * 1000).toISOString().slice(0, 10) : '',
      jdText: stripHtmlToText(it.description || it.excerpt || ''),
    };
  });
}

function dedupeJobs(jobs) {
  const seen = new Set();
  const out = [];
  for (const j of jobs) {
    if (!j || !j.title) continue;
    const key = `${String(j.company || '').toLowerCase().replace(/[^a-z0-9]/g, '')}|${j.title.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(j);
  }
  return out;
}

function extractJsonLdJobDescription(html) {
  const blocks = html.match(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (const blk of blocks) {
    const inner = blk.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '').trim();
    try {
      const parsed = JSON.parse(inner);
      const candidates = Array.isArray(parsed)
        ? parsed
        : parsed['@graph'] && Array.isArray(parsed['@graph'])
          ? parsed['@graph']
          : [parsed];
      for (const obj of candidates) {
        if (obj && String(obj['@type'] || '').toLowerCase().includes('jobposting') && obj.description) {
          return {
            title: decodeHtmlEntities(obj.title || '').trim(),
            company: decodeHtmlEntities(obj.hiringOrganization?.name || '').trim(),
            location: decodeHtmlEntities(
              obj.jobLocation?.address?.addressLocality ||
              obj.jobLocation?.address?.addressCountry ||
              (Array.isArray(obj.jobLocation) ? obj.jobLocation[0]?.address?.addressLocality : '') ||
              ''
            ).trim(),
            jdText: stripHtmlToText(obj.description),
          };
        }
      }
    } catch {
      /* ignore malformed json-ld */
    }
  }
  return null;
}

async function fetchJobDescription(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!isSafePublicUrl(url)) {
    return { ok: false, error: 'Enter a valid public http:// or https:// job posting URL.' };
  }
  try {
    const r = await fetchWithTimeout(url, { accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5' }, 9000);
    if (r.status === 401 || r.status === 403 || r.status === 429) {
      return {
        ok: false,
        blocked: true,
        error: `This job site blocked automated fetch (HTTP ${r.status}). Open it in your browser, copy the Job Description, and paste it into VaaniLens.`,
      };
    }
    if (!r.ok) {
      return { ok: false, error: `Could not fetch URL (HTTP ${r.status}).` };
    }
    const text = (await r.text()).slice(0, MAX_HTML_BYTES);
    if (/captcha|cf-browser-verification|verify you are human|sign in to linkedin|authwall/i.test(text.slice(0, 12000))) {
      return {
        ok: false,
        blocked: true,
        error: 'This site requires login or bot verification. Please copy & paste the Job Description manually.',
      };
    }
    const ld = extractJsonLdJobDescription(text);
    if (ld && ld.jdText && ld.jdText.length >= 120) {
      return { ok: true, ...ld, url, method: 'json-ld' };
    }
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
      jdText: cleaned,
      url,
      method: 'html-extract',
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

async function searchJobsWithGemini({ geminiLive, query, location, limit = 8 }) {
  if (!geminiLive || !geminiLive.vault?.hasKey?.()) {
    return { ok: false, jobs: [], reason: 'no-key' };
  }
  const key = geminiLive.vault.getKey();
  if (!key) return { ok: false, jobs: [], reason: 'no-key' };

  const prompt = [
    `Find up to ${limit} real, currently active job openings for "${query}" in "${location || 'India / Remote'}".`,
    'Use Google Search to ground real job postings from company career pages, Lever, Greenhouse, Wellfound, Internshala, Naukri, LinkedIn, or Indeed.',
    'Return ONLY a JSON array (no markdown fences) where each item has keys:',
    'title, company, location, salary, jobType, applyUrl, postedAt, jdSummary (detailed 80-160 word summary listing ALL required skills, tools, frameworks, and responsibilities).',
    'Never invent fake URLs or fake companies. If unsure of exact URL, leave applyUrl empty.',
  ].join('\n');

  try {
    if (!geminiLive.cachedGenModels?.length) {
      await geminiLive.discover();
    }
    const model = geminiLive.cachedGenModels?.[0] || 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
    const r = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          tools: [{ google_search: {} }],
          generationConfig: { temperature: 0.2 },
        }),
      },
      12000
    );
    if (!r.ok) return { ok: false, jobs: [], reason: `HTTP ${r.status}` };
    const j = await r.json();
    const rawText = (j?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('\n').trim();
    const jsonMatch = rawText.match(/\[[\s\S]*\]/);
    if (!jsonMatch) return { ok: false, jobs: [], reason: 'no-json' };
    const arr = JSON.parse(jsonMatch[0]);
    if (!Array.isArray(arr)) return { ok: false, jobs: [], reason: 'bad-array' };

    const groundLinks = (j?.candidates?.[0]?.groundingMetadata?.groundingChunks || [])
      .map((c) => c?.web?.uri || '')
      .filter((u) => isSafePublicUrl(u));

    const jobs = arr
      .filter((it) => it && it.title && it.company)
      .slice(0, limit)
      .map((it, idx) => ({
        id: `gemini-web-${idx}-${Date.now()}`,
        source: 'Web Search (Gemini)',
        title: String(it.title).trim(),
        company: String(it.company).trim(),
        location: String(it.location || location || 'India / Remote').trim(),
        isRemote: /remote|wfh|anywhere/i.test(`${it.location || ''} ${it.title || ''}`),
        jobType: String(it.jobType || 'Full-time'),
        salary: String(it.salary || '').trim(),
        tags: [],
        applyUrl: isSafePublicUrl(it.applyUrl) ? String(it.applyUrl) : (groundLinks[idx] || ''),
        postedAt: String(it.postedAt || '').slice(0, 10),
        jdText: String(it.jdSummary || '').trim(),
      }));
    return { ok: jobs.length > 0, jobs };
  } catch (err) {
    return { ok: false, jobs: [], reason: err?.message || 'error' };
  }
}

async function searchJobs({ query = '', location = '', remoteOnly = false, useGeminiWeb = true, limit = 30, geminiLive = null } = {}) {
  const q = String(query || '').trim();
  const loc = String(location || '').trim();
  const sources = [];

  const tasks = [
    { name: 'Remotive', fn: () => fetchRemotive(q) },
    { name: 'Arbeitnow', fn: () => fetchArbeitnow() },
    { name: 'Jobicy', fn: () => fetchJobicy(q) },
    { name: 'RemoteOK', fn: () => fetchRemoteOk() },
    { name: 'Himalayas', fn: () => fetchHimalayas() },
  ];
  if (useGeminiWeb && geminiLive && q) {
    tasks.push({ name: 'Web Search (Gemini)', fn: () => searchJobsWithGemini({ geminiLive, query: q, location: loc, limit: 8 }).then((res) => res.jobs) });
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

  all = dedupeJobs(all);
  const scored = all
    .map((job) => {
      const { score, locMatch } = scoreJobRelevance(job, q, loc, remoteOnly);
      return { ...job, _score: score, locMatch };
    })
    .filter((j) => (!q || j._score >= 4) && (!remoteOnly || j.isRemote || /remote|anywhere/i.test(j.location || '')))
    .sort((a, b) => b._score - a._score);

  // If strict filter returned < 3, relax slightly so user always sees useful nearby/related roles
  const finalPool = scored.length >= 3
    ? scored
    : all.map((j) => {
        const { score, locMatch } = scoreJobRelevance(j, q, loc, false);
        return { ...j, _score: score, locMatch };
      }).sort((a, b) => b._score - a._score);

  const jobs = finalPool.slice(0, Math.max(5, Math.min(50, limit))).map(({ _score, ...rest }) => ({
    ...rest,
    relevanceScore: Math.max(0, Math.round(_score)),
  }));

  return {
    ok: true,
    jobs,
    totalFound: scored.length,
    sources,
    query: q,
    location: loc,
    fetchedAt: new Date().toISOString(),
  };
}

module.exports = {
  searchJobs,
  fetchJobDescription,
  stripHtmlToText,
  isSafePublicUrl,
  scoreJobRelevance,
  decodeHtmlEntities,
};
