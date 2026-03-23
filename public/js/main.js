/* main.js — 713FlatFeeMLS Lead Gen
   Handles: form validation, stage toggle, API submission, redirect */

(function () {
  'use strict';

  const API_URL = '/api/submit-lead';

  // ── DOM refs ─────────────────────────────────────────────────
  const form        = document.getElementById('lead-form');
  const nameInput   = document.getElementById('lead-name');
  const emailInput  = document.getElementById('lead-email');
  const phoneInput  = document.getElementById('lead-phone');
  const addressInput= document.getElementById('lead-address');
  const submitBtn   = document.getElementById('submit-btn');
  const feedback    = document.getElementById('form-feedback');
  const stageInput  = document.getElementById('lead-stage'); // hidden input

  // Stage toggle buttons
  const stageBtns = document.querySelectorAll('.stage-btn');

  // ── Stage toggle ─────────────────────────────────────────────
  stageBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      stageBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      if (stageInput) stageInput.value = btn.dataset.stage;
    });
  });

  // ── Validation helpers ────────────────────────────────────────
  function isValidEmail(v) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
  }

  function isValidPhone(v) {
    return /^\+?[\d\s\-().]{7,20}$/.test(v.trim());
  }

  function showFieldError(input, msg) {
    input.classList.add('error');
    const errEl = document.getElementById(input.id + '-error');
    if (errEl) {
      errEl.textContent = msg;
      errEl.classList.add('visible');
    }
  }

  function clearFieldError(input) {
    input.classList.remove('error');
    const errEl = document.getElementById(input.id + '-error');
    if (errEl) errEl.classList.remove('visible');
  }

  function clearAllErrors() {
    [nameInput, emailInput, phoneInput, addressInput].forEach(el => {
      if (el) clearFieldError(el);
    });
    hideFeedback();
  }

  function showFeedback(type, msg) {
    feedback.textContent = msg;
    feedback.className   = 'form-feedback ' + type;
  }

  function hideFeedback() {
    feedback.className = 'form-feedback';
    feedback.textContent = '';
  }

  function setLoading(loading) {
    submitBtn.disabled = loading;
    submitBtn.classList.toggle('loading', loading);
  }

  // ── Inline validation on blur ─────────────────────────────────
  if (nameInput) {
    nameInput.addEventListener('blur', () => {
      if (!nameInput.value.trim()) showFieldError(nameInput, 'Please enter your full name');
      else clearFieldError(nameInput);
    });
  }

  if (emailInput) {
    emailInput.addEventListener('blur', () => {
      if (!emailInput.value.trim())         showFieldError(emailInput, 'Please enter your email');
      else if (!isValidEmail(emailInput.value)) showFieldError(emailInput, 'Please enter a valid email');
      else clearFieldError(emailInput);
    });
  }

  if (phoneInput) {
    phoneInput.addEventListener('blur', () => {
      if (!phoneInput.value.trim())           showFieldError(phoneInput, 'Please enter your phone number');
      else if (!isValidPhone(phoneInput.value)) showFieldError(phoneInput, 'Please enter a valid phone number');
      else clearFieldError(phoneInput);
    });
  }

  // Clear error on input
  [nameInput, emailInput, phoneInput, addressInput].forEach(el => {
    if (el) el.addEventListener('input', () => clearFieldError(el));
  });

  // ── Form submit ───────────────────────────────────────────────
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearAllErrors();

      const name    = nameInput?.value.trim()    || '';
      const email   = emailInput?.value.trim()   || '';
      const phone   = phoneInput?.value.trim()   || '';
      const address = addressInput?.value.trim() || '';
      const stage   = stageInput?.value          || 'browsing';

      // Client-side validation
      let hasError = false;

      if (!name) {
        showFieldError(nameInput, 'Please enter your full name');
        hasError = true;
      }
      if (!email) {
        showFieldError(emailInput, 'Please enter your email');
        hasError = true;
      } else if (!isValidEmail(email)) {
        showFieldError(emailInput, 'Please enter a valid email address');
        hasError = true;
      }
      if (!phone) {
        showFieldError(phoneInput, 'Please enter your phone number');
        hasError = true;
      } else if (!isValidPhone(phone)) {
        showFieldError(phoneInput, 'Please enter a valid phone number');
        hasError = true;
      }

      if (hasError) {
        // Scroll to first error
        const firstError = form.querySelector('.error');
        if (firstError) firstError.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }

      // Submit
      setLoading(true);

      try {
        const res = await fetch(API_URL, {
          method:  'POST',
          headers: { 'Content-Type': 'application/json' },
          body:    JSON.stringify({ name, email, phone, address, stage }),
        });

        const data = await res.json().catch(() => ({}));

        if (res.ok && data.success) {
          // Redirect to thank-you page with stage param
          window.location.href = '/thank-you.html?stage=' + encodeURIComponent(stage);
        } else {
          const msg = data.error || 'Something went wrong. Please try again.';
          showFeedback('error', msg);
          setLoading(false);
        }
      } catch (err) {
        console.error('[submit-lead]', err);
        showFeedback('error', 'Network error. Please check your connection and try again.');
        setLoading(false);
      }
    });
  }

  // ── Neighborhood click-to-fill ─────────────────────────────────
  const hoodCards = document.querySelectorAll('.hood-card');
  hoodCards.forEach(card => {
    card.addEventListener('click', () => {
      if (addressInput) {
        addressInput.value = card.dataset.hood + ', Houston, TX';
        addressInput.focus();
        // Scroll form into view on mobile
        if (window.innerWidth < 900) {
          form?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    });
  });

  // ── Thank-you page: read stage from URL ───────────────────────
  const thankMsg = document.getElementById('thank-you-stage-msg');
  if (thankMsg) {
    const params = new URLSearchParams(window.location.search);
    const stage  = params.get('stage');
    if (stage === 'ready') {
      thankMsg.textContent = "Since you're ready to buy, an agent will reach out within the hour.";
    } else {
      thankMsg.textContent = "We'll send you Houston market updates and home value reports.";
    }
  }

})();
