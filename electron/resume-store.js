'use strict';

/**
 * Local persistent Career Intelligence DB (~/.vaanilens/career-db.json).
 * Zero dependencies, atomic write, stores tracked applications, resume versions,
 * skill roadmap progress, candidate profile, and custom official ATS career boards.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DEFAULT_DB_DIR = path.join(os.homedir(), '.vaanilens');

const DEFAULT_ATS_BOARDS = [
  { id: 'gh-razorpay', type: 'greenhouse', slug: 'razorpaysoftwareprivatelimited', name: 'Razorpay (India)', enabled: true },
  { id: 'lv-meesho', type: 'lever', slug: 'meesho', name: 'Meesho (India)', enabled: true },
  { id: 'lv-cred', type: 'lever', slug: 'cred', name: 'CRED (India)', enabled: true },
  { id: 'gh-stripe', type: 'greenhouse', slug: 'stripe', name: 'Stripe', enabled: true },
  { id: 'gh-databricks', type: 'greenhouse', slug: 'databricks', name: 'Databricks', enabled: true },
  { id: 'gh-gitlab', type: 'greenhouse', slug: 'gitlab', name: 'GitLab (Remote)', enabled: true },
  { id: 'ab-notion', type: 'ashby', slug: 'notion', name: 'Notion', enabled: false },
];

const DEFAULT_CAREER_DB = {
  version: 1,
  updatedAt: null,
  profile: {
    education: '',
    degree: '',
    specialization: '',
    experienceLevel: 'fresher',
    yearsExp: 0,
    preferredLocations: ['Bengaluru', 'Noida', 'Gurugram', 'Hyderabad', 'Pune', 'Remote'],
    preferredWorkModes: ['remote', 'hybrid', 'onsite'],
    expectedSalaryLpa: '',
    industryPrefs: ['Software / SaaS', 'FinTech', 'AI / Data'],
    careerGoals: '',
  },
  trackedJobs: [],
  resumeVersions: [],
  skillProgress: {},
  atsBoards: DEFAULT_ATS_BOARDS,
  prepPlans: [],
};

function createCareerStore(dbDir = DEFAULT_DB_DIR) {
  const dbPath = path.join(dbDir, 'career-db.json');

  function load() {
    try {
      if (!fs.existsSync(dbPath)) {
        return JSON.parse(JSON.stringify(DEFAULT_CAREER_DB));
      }
      const raw = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
      return {
        ...JSON.parse(JSON.stringify(DEFAULT_CAREER_DB)),
        ...raw,
        profile: { ...DEFAULT_CAREER_DB.profile, ...(raw.profile || {}) },
        trackedJobs: Array.isArray(raw.trackedJobs) ? raw.trackedJobs : [],
        resumeVersions: Array.isArray(raw.resumeVersions) ? raw.resumeVersions : [],
        skillProgress: raw.skillProgress && typeof raw.skillProgress === 'object' ? raw.skillProgress : {},
        atsBoards: Array.isArray(raw.atsBoards) && raw.atsBoards.length ? raw.atsBoards : DEFAULT_ATS_BOARDS,
        prepPlans: Array.isArray(raw.prepPlans) ? raw.prepPlans : [],
      };
    } catch {
      return JSON.parse(JSON.stringify(DEFAULT_CAREER_DB));
    }
  }

  function save(patch) {
    try {
      fs.mkdirSync(dbDir, { recursive: true });
      const current = load();
      const next = {
        ...current,
        ...(patch && typeof patch === 'object' ? patch : {}),
        version: 1,
        updatedAt: new Date().toISOString(),
      };
      if (Array.isArray(next.trackedJobs)) next.trackedJobs = next.trackedJobs.slice(0, 300);
      if (Array.isArray(next.resumeVersions)) next.resumeVersions = next.resumeVersions.slice(0, 25);
      if (Array.isArray(next.prepPlans)) next.prepPlans = next.prepPlans.slice(0, 50);
      const tmp = `${dbPath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, dbPath);
      return { ok: true, db: next, dbPath };
    } catch (err) {
      return { ok: false, error: err?.message || 'Could not save career database.' };
    }
  }

  return { load, save, dbPath, DEFAULT_ATS_BOARDS };
}

module.exports = { createCareerStore, DEFAULT_ATS_BOARDS, DEFAULT_CAREER_DB };
