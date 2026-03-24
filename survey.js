// ============================================================
// CLIMATE SURVEY — Core JS
// Architecture: Static site → Google Apps Script → Google Sheets
// ============================================================

const SURVEY_CONFIG = {
  // Replace this with your deployed Google Apps Script URL
  APPS_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbyazIyJDVUuPIOubHPJV_GO-kHyovZ8ho9YCjEVeDhr26yFxMiOLl-YeHBdrbTQ3ShX/exec',
  TOTAL_PAGES: 5,
  STORAGE_KEY: 'climate_survey_data',
  VERSION: '1.0.0'
};

// ============================================================
// STATE MANAGEMENT
// ============================================================

const SurveyState = {
  data: {},
  currentPage: 1,

  load() {
    try {
      const saved = sessionStorage.getItem(SURVEY_CONFIG.STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        this.data = parsed.data || {};
        this.currentPage = parsed.currentPage || 1;
      }
    } catch (e) {
      console.warn('Could not load survey state:', e);
    }
  },

  save() {
    try {
      sessionStorage.setItem(SURVEY_CONFIG.STORAGE_KEY, JSON.stringify({
        data: this.data,
        currentPage: this.currentPage,
        timestamp: Date.now()
      }));
    } catch (e) {
      console.warn('Could not save survey state:', e);
    }
  },

  set(key, value) {
    this.data[key] = value;
    this.save();
  },

  get(key) {
    return this.data[key];
  },

  clear() {
    sessionStorage.removeItem(SURVEY_CONFIG.STORAGE_KEY);
    this.data = {};
    this.currentPage = 1;
  },

  setPage(page) {
    this.currentPage = page;
    this.save();
    this.updateProgress(page);
  },

  updateProgress(page) {
    const fill = document.querySelector('.survey-progress-fill');
    if (fill) {
      const pct = ((page - 1) / SURVEY_CONFIG.TOTAL_PAGES) * 100;
      fill.style.width = pct + '%';
    }
  }
};

// ============================================================
// FORM UTILITIES
// ============================================================

const FormUtils = {
  // Collect all form values on a page
  collectPage(formEl) {
    if (!formEl) return {};
    const data = {};
    const formData = new FormData(formEl);

    // Handle checkboxes (multiple values)
    const checkboxGroups = {};
    formEl.querySelectorAll('input[type="checkbox"]').forEach(cb => {
      if (!checkboxGroups[cb.name]) checkboxGroups[cb.name] = [];
      if (cb.checked) checkboxGroups[cb.name].push(cb.value);
    });

    formData.forEach((value, key) => {
      if (!key.startsWith('_checkbox_')) {
        data[key] = value;
      }
    });

    // Override checkbox entries with arrays
    Object.entries(checkboxGroups).forEach(([name, vals]) => {
      data[name] = vals;
    });

    // Collect range inputs
    formEl.querySelectorAll('input[type="range"]').forEach(range => {
      data[range.name] = range.value;
    });

    return data;
  },

  // Validate required fields
  validatePage(formEl) {
    if (!formEl) return true;
    const required = formEl.querySelectorAll('[data-required]');
    let valid = true;
    let firstInvalid = null;

    required.forEach(group => {
      const name = group.dataset.required;
      const inputs = group.querySelectorAll(`[name="${name}"]`);
      let hasValue = false;

      if (inputs.length === 0) {
        // It's a direct input
        const input = formEl.querySelector(`[name="${name}"]`);
        if (input && input.value.trim()) hasValue = true;
      } else {
        inputs.forEach(input => {
          if ((input.type === 'radio' || input.type === 'checkbox') && input.checked) hasValue = true;
          if (input.type !== 'radio' && input.type !== 'checkbox' && input.value.trim()) hasValue = true;
        });
      }

      if (!hasValue) {
        valid = false;
        group.classList.add('error');
        if (!firstInvalid) firstInvalid = group;
      } else {
        group.classList.remove('error');
      }
    });

    if (firstInvalid) {
      firstInvalid.scrollIntoView({ behavior: 'smooth', block: 'center' });
      Toast.show('Please answer all required questions before continuing.', 'error');
    }

    return valid;
  },

  // Restore saved values to form
  restoreValues(formEl, data) {
    if (!formEl || !data) return;

    Object.entries(data).forEach(([name, value]) => {
      if (Array.isArray(value)) {
        // Checkbox groups
        value.forEach(val => {
          const cb = formEl.querySelector(`input[name="${name}"][value="${val}"]`);
          if (cb) cb.checked = true;
        });
      } else {
        const input = formEl.querySelector(`[name="${name}"]`);
        if (!input) return;
        if (input.type === 'radio') {
          const radio = formEl.querySelector(`input[name="${name}"][value="${value}"]`);
          if (radio) radio.checked = true;
        } else if (input.type === 'range') {
          input.value = value;
          updateRangeDisplay(input);
        } else {
          input.value = value;
        }
      }
    });
  }
};

// ============================================================
// RANGE SLIDER DYNAMIC STYLING
// ============================================================

function updateRangeDisplay(input) {
  const min = parseFloat(input.min) || 0;
  const max = parseFloat(input.max) || 100;
  const val = parseFloat(input.value);
  const pct = ((val - min) / (max - min)) * 100;
  input.style.setProperty('--val', pct + '%');

  // Update display
  const display = input.closest('.q-card')?.querySelector('.range-val');
  if (display) display.textContent = val;
}

// ============================================================
// TOAST NOTIFICATIONS
// ============================================================

const Toast = {
  el: null,
  timeout: null,

  init() {
    this.el = document.createElement('div');
    this.el.className = 'toast';
    document.body.appendChild(this.el);
  },

  show(msg, type = 'default', duration = 4000) {
    if (!this.el) this.init();
    this.el.textContent = msg;
    this.el.className = `toast ${type}`;
    this.el.classList.add('show');

    if (this.timeout) clearTimeout(this.timeout);
    this.timeout = setTimeout(() => {
      this.el.classList.remove('show');
    }, duration);
  }
};

// ============================================================
// GOOGLE APPS SCRIPT SUBMISSION
// ============================================================

const Submission = {
  async submit(data) {
    const loadingOverlay = document.querySelector('.loading-overlay');
    if (loadingOverlay) loadingOverlay.classList.remove('hidden');

    try {
      // Flatten arrays to comma-separated strings for Sheets
      const flatData = {};
      Object.entries(data).forEach(([k, v]) => {
        flatData[k] = Array.isArray(v) ? v.join(', ') : v;
      });

      // Add metadata
      flatData['submission_timestamp'] = new Date().toISOString();
      flatData['survey_version'] = SURVEY_CONFIG.VERSION;
      flatData['referrer'] = document.referrer || 'direct';

      const response = await fetch(SURVEY_CONFIG.APPS_SCRIPT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' }, // Apps Script needs text/plain for CORS
        body: JSON.stringify(flatData)
      });

      const result = await response.json();

      if (loadingOverlay) loadingOverlay.classList.add('hidden');

      if (result.result === 'success') {
        SurveyState.clear();
        return { ok: true };
      } else {
        throw new Error(result.error || 'Submission failed');
      }

    } catch (err) {
      if (loadingOverlay) loadingOverlay.classList.add('hidden');
      console.error('Submission error:', err);

      // Fallback: store locally if submission fails
      try {
        const fallbackKey = 'climate_survey_fallback_' + Date.now();
        localStorage.setItem(fallbackKey, JSON.stringify(data));
      } catch (e) { }

      return { ok: false, error: err.message };
    }
  }
};

// ============================================================
// TABS
// ============================================================

function initTabs() {
  document.querySelectorAll('.tab-nav').forEach(nav => {
    const btns = nav.querySelectorAll('.tab-btn');
    btns.forEach(btn => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.tab;
        const container = nav.closest('.tabs-container') || nav.parentElement;

        btns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');

        container.querySelectorAll('.tab-content').forEach(tc => {
          tc.classList.toggle('active', tc.id === target);
        });
      });
    });
  });
}

// ============================================================
// BAR CHART ANIMATION
// ============================================================

function initBarCharts() {
  document.querySelectorAll('.bar[data-height]').forEach(bar => {
    const h = bar.dataset.height;
    const color = bar.dataset.color || 'var(--forest)';
    bar.style.height = '0';
    bar.style.background = color;

    const observer = new IntersectionObserver(entries => {
      entries.forEach(e => {
        if (e.isIntersecting) {
          setTimeout(() => { bar.style.height = h + '%'; }, 100);
          observer.unobserve(bar);
        }
      });
    }, { threshold: 0.2 });

    observer.observe(bar);
  });
}

// ============================================================
// ANIMATED COUNTERS
// ============================================================

function animateCounter(el) {
  const target = parseFloat(el.dataset.target);
  const duration = 1500;
  const start = Date.now();
  const isFloat = target % 1 !== 0;

  const tick = () => {
    const elapsed = Date.now() - start;
    const progress = Math.min(elapsed / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    const current = target * eased;
    el.textContent = isFloat ? current.toFixed(1) : Math.round(current);
    if (progress < 1) requestAnimationFrame(tick);
  };

  tick();
}

function initCounters() {
  const observer = new IntersectionObserver(entries => {
    entries.forEach(e => {
      if (e.isIntersecting) {
        animateCounter(e.target);
        observer.unobserve(e.target);
      }
    });
  }, { threshold: 0.5 });

  document.querySelectorAll('[data-counter]').forEach(el => {
    el.dataset.target = el.textContent;
    el.textContent = '0';
    observer.observe(el);
  });
}

// ============================================================
// NAV ACTIVE STATE
// ============================================================

function initNav() {
  const path = window.location.pathname;
  document.querySelectorAll('.nav-links a').forEach(a => {
    if (a.getAttribute('href') && path.includes(a.getAttribute('href').replace('.html', ''))) {
      a.classList.add('active');
    }
  });
}

// ============================================================
// SCROLL REVEAL
// ============================================================

function initScrollReveal() {
  const observer = new IntersectionObserver(entries => {
    entries.forEach(e => {
      if (e.isIntersecting) {
        e.target.style.opacity = '1';
        e.target.style.transform = 'translateY(0)';
        observer.unobserve(e.target);
      }
    });
  }, { threshold: 0.1 });

  document.querySelectorAll('.reveal').forEach(el => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(20px)';
    el.style.transition = 'opacity 0.6s ease, transform 0.6s ease';
    observer.observe(el);
  });
}

// ============================================================
// RANGE INPUTS
// ============================================================

function initRangeInputs() {
  document.querySelectorAll('input[type="range"]').forEach(input => {
    updateRangeDisplay(input);
    input.addEventListener('input', () => updateRangeDisplay(input));
  });
}

// ============================================================
// COPY TO CLIPBOARD
// ============================================================

function copyToClipboard(text) {
  navigator.clipboard.writeText(text).then(() => {
    Toast.show('Link copied to clipboard!', 'success');
  }).catch(() => {
    Toast.show('Could not copy — please copy manually.', 'error');
  });
}

// ============================================================
// INITIALISE
// ============================================================

document.addEventListener('DOMContentLoaded', () => {
  SurveyState.load();
  initNav();
  initTabs();
  initBarCharts();
  initCounters();
  initScrollReveal();
  initRangeInputs();
  Toast.init();
});
