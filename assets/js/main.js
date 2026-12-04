/* ==========================================================================
   PRISTINE TOWERS — Main JavaScript
   Handles navigation, sticky header, tabs, lightbox, side drawer,
   scroll reveals, back-to-top, and client-side enquiry validation.
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
  'use strict';

  const SALES_CONTACT = {
    display: '+91 97303 69917',
    telHref: 'tel:+919730369917',
    waNumber: '919730369917',
    waDefaultMessage: 'Hello, I am interested in Pristine Towers. Please share the project details and available configurations.'
  };

  /* Keep all call and WhatsApp links synced to centralized sales contact */
  const defaultWaHref = `https://wa.me/${SALES_CONTACT.waNumber}?text=${encodeURIComponent(SALES_CONTACT.waDefaultMessage)}`;
  document.querySelectorAll('a[href^="tel:"]').forEach((link) => {
    link.setAttribute('href', SALES_CONTACT.telHref);
  });
  document.querySelectorAll('a[href^="https://wa.me/"]').forEach((link) => {
    link.setAttribute('href', defaultWaHref);
  });

  const header = document.getElementById('site-header');
  const navToggle = document.getElementById('nav-toggle');
  const mainNav = document.getElementById('main-nav');
  const navLinks = document.querySelectorAll('.nav-link');
  const backToTopBtn = document.getElementById('back-to-top');
  const yearEl = document.getElementById('current-year');

  if (yearEl) {
    yearEl.textContent = String(new Date().getFullYear());
  }

  /* ------------------------------------------------------------------------
     1. Sticky Header & Back-to-Top Visibility
     ------------------------------------------------------------------------ */
  const handleScroll = () => {
    const scrollY = window.scrollY || window.pageYOffset;
    if (header) {
      header.classList.toggle('is-scrolled', scrollY > 40);
    }
    if (backToTopBtn) {
      backToTopBtn.classList.toggle('is-visible', scrollY > 450);
    }
  };

  window.addEventListener('scroll', handleScroll, { passive: true });
  handleScroll();

  if (backToTopBtn) {
    backToTopBtn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  /* ------------------------------------------------------------------------
     2. Responsive Mobile Navigation
     ------------------------------------------------------------------------ */
  const closeMobileNav = () => {
    if (!mainNav || !navToggle) return;
    mainNav.classList.remove('is-open');
    navToggle.classList.remove('is-open');
    navToggle.setAttribute('aria-expanded', 'false');
  };

  if (navToggle && mainNav) {
    navToggle.addEventListener('click', () => {
      const isOpen = mainNav.classList.toggle('is-open');
      navToggle.classList.toggle('is-open', isOpen);
      navToggle.setAttribute('aria-expanded', String(isOpen));
    });

    navLinks.forEach((link) => {
      link.addEventListener('click', closeMobileNav);
    });
  }

  /* Active section highlight on scroll */
  const observedSections = document.querySelectorAll('main section[id]');
  if ('IntersectionObserver' in window && observedSections.length) {
    const navObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const id = entry.target.getAttribute('id');
            navLinks.forEach((link) => {
              link.classList.toggle('is-active', link.getAttribute('href') === `#${id}`);
            });
          }
        });
      },
      { rootMargin: '-35% 0px -55% 0px', threshold: 0 }
    );
    observedSections.forEach((sec) => navObserver.observe(sec));
  }

  /* ------------------------------------------------------------------------
     3. Reusable Tab Switcher Helper
     ------------------------------------------------------------------------ */
  const initTabs = (tabSelector, panelSelector, tabAttr, panelAttr, useIdMatch = false) => {
    const tabs = document.querySelectorAll(tabSelector);
    const panels = document.querySelectorAll(panelSelector);
    if (!tabs.length || !panels.length) return null;

    const activate = (targetKey) => {
      tabs.forEach((tab) => {
        const isMatch = tab.getAttribute(tabAttr) === targetKey;
        tab.classList.toggle('is-active', isMatch);
        tab.setAttribute('aria-selected', String(isMatch));
      });

      panels.forEach((panel) => {
        const panelKey = useIdMatch ? panel.id : panel.getAttribute(panelAttr);
        panel.classList.toggle('is-active', panelKey === targetKey);
      });
    };

    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        const targetKey = tab.getAttribute(tabAttr);
        if (targetKey) activate(targetKey);
      });
    });

    return activate;
  };

  /* Architectural Elevations (Day / Night) */
  initTabs('.toggle-btn', '.elevation-panel', 'data-elevation', 'data-elevation-panel', false);

  /* Floor Plans Tabs */
  const activateFloorPlan = initTabs('.fp-tab', '.fp-panel', 'data-fp-target', 'id', true);

  /* Connectivity Tabs */
  const connTabs = document.querySelectorAll('.conn-tab');
  const connPanels = document.querySelectorAll('.conn-panel');
  connTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.getAttribute('data-conn');
      connTabs.forEach((t) => {
        const active = t === tab;
        t.classList.toggle('is-active', active);
        t.setAttribute('aria-selected', String(active));
      });
      connPanels.forEach((panel) => {
        panel.classList.toggle('is-active', panel.id === `conn-${target}`);
      });
    });
  });

  /* Floor plan deep-links from 2 BHK / 3 BHK cards */
  document.querySelectorAll('.js-select-fp').forEach((btn) => {
    btn.addEventListener('click', () => {
      const fpTab = btn.getAttribute('data-fp-tab');
      if (fpTab && activateFloorPlan) {
        activateFloorPlan(fpTab);
      }
    });
  });

  /* ------------------------------------------------------------------------
     4. Lightbox Viewer (Gallery Carousel + Single Plan/Map Zoom)
     ------------------------------------------------------------------------ */
  const lightbox = document.getElementById('lightbox');
  const lightboxImg = document.getElementById('lightbox-img');
  const lightboxCaption = document.getElementById('lightbox-caption');
  const lightboxClose = document.querySelector('.lightbox-close');
  const lightboxBackdrop = document.querySelector('.lightbox-backdrop');
  const lightboxPrev = document.querySelector('.lightbox-prev');
  const lightboxNext = document.querySelector('.lightbox-next');

  const galleryItems = Array.from(document.querySelectorAll('.js-gallery-item')).map((el) => ({
    src: el.getAttribute('data-lightbox-src') || '',
    caption: el.getAttribute('data-lightbox-caption') || '',
    alt: el.querySelector('img')?.getAttribute('alt') || ''
  }));

  let activeGalleryIndex = -1;

  const renderLightbox = (src, alt, caption, isGalleryMode) => {
    if (!lightbox || !lightboxImg || !lightboxCaption) return;
    lightboxImg.src = src;
    lightboxImg.alt = alt || caption;
    lightboxCaption.textContent = caption;

    if (lightboxPrev && lightboxNext) {
      lightboxPrev.hidden = !isGalleryMode;
      lightboxNext.hidden = !isGalleryMode;
    }

    lightbox.hidden = false;
    document.body.style.overflow = 'hidden';
  };

  const closeLightbox = () => {
    if (!lightbox || lightbox.hidden) return;
    lightbox.hidden = true;
    if (lightboxImg) lightboxImg.src = '';
    activeGalleryIndex = -1;
    syncBodyScrollLock();
  };

  document.querySelectorAll('.lightbox-trigger').forEach((trigger) => {
    trigger.addEventListener('click', () => {
      if (trigger.hasAttribute('data-plan-key') && !trigger.classList.contains('is-unlocked')) {
        openUnlockModal(trigger);
        return;
      }
      const src = trigger.getAttribute('data-lightbox-src') || '';
      const caption = trigger.getAttribute('data-lightbox-caption') || '';
      const alt = trigger.querySelector('img')?.getAttribute('alt') || caption;
      activeGalleryIndex = -1;
      renderLightbox(src, alt, caption, false);
    });
  });

  document.querySelectorAll('.js-gallery-item').forEach((trigger) => {
    trigger.addEventListener('click', () => {
      const idx = Number(trigger.getAttribute('data-index') || 0);
      activeGalleryIndex = idx;
      const item = galleryItems[idx];
      if (item) {
        renderLightbox(item.src, item.alt, item.caption, true);
      }
    });
  });

  const stepGallery = (delta) => {
    if (activeGalleryIndex < 0 || !galleryItems.length) return;
    activeGalleryIndex = (activeGalleryIndex + delta + galleryItems.length) % galleryItems.length;
    const item = galleryItems[activeGalleryIndex];
    renderLightbox(item.src, item.alt, item.caption, true);
  };

  if (lightboxPrev) lightboxPrev.addEventListener('click', () => stepGallery(-1));
  if (lightboxNext) lightboxNext.addEventListener('click', () => stepGallery(1));
  if (lightboxClose) lightboxClose.addEventListener('click', closeLightbox);
  if (lightboxBackdrop) lightboxBackdrop.addEventListener('click', closeLightbox);

  /* ------------------------------------------------------------------------
     5. Sticky Side Enquiry Drawer & Configuration Pre-fill
     ------------------------------------------------------------------------ */
  const sideDrawer = document.getElementById('side-drawer');
  const drawerTab = document.querySelector('.side-drawer-tab');
  const drawerConfigSelect = sideDrawer ? sideDrawer.querySelector('select[name="config"]') : null;

  const setDrawerOpen = (open) => {
    if (!sideDrawer) return;
    if (open) closeAutoModal(true);
    sideDrawer.classList.toggle('is-open', open);
    if (drawerTab) drawerTab.setAttribute('aria-expanded', String(open));
  };

  document.querySelectorAll('.js-toggle-drawer').forEach((btn) => {
    btn.addEventListener('click', () => {
      const isOpen = sideDrawer?.classList.contains('is-open');
      setDrawerOpen(!isOpen);
    });
  });

  document.querySelectorAll('.js-open-drawer').forEach((btn) => {
    btn.addEventListener('click', () => {
      setDrawerOpen(true);
    });
  });

  document.querySelectorAll('.js-close-drawer').forEach((btn) => {
    btn.addEventListener('click', () => setDrawerOpen(false));
  });

  document.querySelectorAll('.js-enquire-config').forEach((btn) => {
    btn.addEventListener('click', () => {
      const config = btn.getAttribute('data-config') || '';
      if (drawerConfigSelect && config) {
        const optionExists = Array.from(drawerConfigSelect.options).some((opt) => opt.value === config);
        if (optionExists) drawerConfigSelect.value = config;
      }
      setDrawerOpen(true);
    });
  });

  /* ------------------------------------------------------------------------
     6. Legal Modals (RERA & Project Disclaimer)
     ------------------------------------------------------------------------ */
  const closeAllLegalModals = () => {
    document.querySelectorAll('.legal-modal').forEach((modal) => {
      modal.hidden = true;
    });
    syncBodyScrollLock();
  };

  document.querySelectorAll('.js-open-modal').forEach((btn) => {
    btn.addEventListener('click', () => {
      const modalId = btn.getAttribute('data-modal');
      const modal = modalId ? document.getElementById(modalId) : null;
      if (modal) {
        closeAutoModal(true);
        closeUnlockModal();
        modal.hidden = false;
        syncBodyScrollLock();
      }
    });
  });

  document.querySelectorAll('.legal-modal-close, .legal-modal-backdrop').forEach((el) => {
    el.addEventListener('click', closeAllLegalModals);
  });

  /* ------------------------------------------------------------------------
     6b. Shared Scroll Lock + Floor Plan Unlock Modal + Delayed Enquiry Popup
     ------------------------------------------------------------------------ */
  const UNLOCK_STORAGE_KEY = 'pristine_unlocked_plans';
  const AUTO_POPUP_STORAGE_KEY = 'pristine_auto_enquiry_state';
  const AUTO_POPUP_DELAY_MS = 1500;

  const autoModal = document.getElementById('auto-enquiry-modal');
  const autoForm = document.getElementById('auto-enquiry-form');
  const autoNameInput = document.getElementById('auto-name');

  const unlockModal = document.getElementById('floorplan-unlock-modal');
  const unlockForm = document.getElementById('floorplan-unlock-form');
  const unlockConfigSelect = document.getElementById('fp-unlock-config');
  const unlockNameInput = document.getElementById('fp-unlock-name');
  let pendingUnlockTrigger = null;
  let autoPopupTimerId = null;

  const isAnyModalOpen = () => Boolean(
    (autoModal && !autoModal.hidden) ||
    (unlockModal && !unlockModal.hidden) ||
    (lightbox && !lightbox.hidden) ||
    Array.from(document.querySelectorAll('.legal-modal')).some((m) => !m.hidden)
  );

  const syncBodyScrollLock = () => {
    document.body.style.overflow = isAnyModalOpen() ? 'hidden' : '';
  };

  const closeAutoModal = (markSeen = true) => {
    if (!autoModal || autoModal.hidden) return;
    autoModal.classList.remove('is-open');
    autoModal.hidden = true;
    if (markSeen) {
      try {
        if (!sessionStorage.getItem(AUTO_POPUP_STORAGE_KEY)) {
          sessionStorage.setItem(AUTO_POPUP_STORAGE_KEY, 'dismissed');
        }
      } catch {
        /* Ignore storage restrictions */
      }
    }
    syncBodyScrollLock();
  };

  const openAutoModal = () => {
    if (!autoModal || !autoModal.hidden || isAnyModalOpen()) return;
    if (sideDrawer && sideDrawer.classList.contains('is-open')) return;

    try {
      sessionStorage.setItem(AUTO_POPUP_STORAGE_KEY, 'shown');
    } catch {
      /* Ignore storage restrictions */
    }

    autoModal.hidden = false;
    autoModal.classList.add('is-open');
    syncBodyScrollLock();
    if (autoNameInput) autoNameInput.focus();
  };

  const markAutoPopupSubmitted = () => {
    if (autoPopupTimerId !== null) {
      clearTimeout(autoPopupTimerId);
      autoPopupTimerId = null;
    }
    try {
      sessionStorage.setItem(AUTO_POPUP_STORAGE_KEY, 'submitted');
    } catch {
      /* Ignore storage restrictions */
    }
  };

  const scheduleAutoPopup = () => {
    if (!autoModal) return;
    try {
      if (sessionStorage.getItem(AUTO_POPUP_STORAGE_KEY)) return;
    } catch {
      /* Proceed when sessionStorage unavailable */
    }
    autoPopupTimerId = setTimeout(() => {
      autoPopupTimerId = null;
      openAutoModal();
    }, AUTO_POPUP_DELAY_MS);
  };

  document.querySelectorAll('.auto-enquiry-close, .auto-enquiry-backdrop').forEach((el) => {
    el.addEventListener('click', () => closeAutoModal(true));
  });

  scheduleAutoPopup();

  const readUnlockedPlans = () => {
    try {
      const raw = sessionStorage.getItem(UNLOCK_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch {
      return new Set();
    }
  };

  const unlockedPlans = readUnlockedPlans();

  const syncUnlockedPlanUI = () => {
    document.querySelectorAll('.floorplan-gated[data-plan-key]').forEach((el) => {
      const key = el.getAttribute('data-plan-key');
      if (key && unlockedPlans.has(key)) {
        el.classList.add('is-unlocked');
      }
    });
  };

  const unlockPlanForSession = (planKey) => {
    if (!planKey) return;
    unlockedPlans.add(planKey);
    try {
      sessionStorage.setItem(UNLOCK_STORAGE_KEY, JSON.stringify(Array.from(unlockedPlans)));
    } catch {
      /* Ignore storage quota restrictions in private mode */
    }
    syncUnlockedPlanUI();
  };

  const openUnlockModal = (trigger) => {
    if (!unlockModal || !trigger) return;
    closeAutoModal(true);
    pendingUnlockTrigger = trigger;

    if (unlockForm) {
      unlockForm.querySelectorAll('.has-error').forEach((grp) => grp.classList.remove('has-error'));
      unlockForm.querySelectorAll('.field-error').forEach((el) => { el.textContent = ''; });
      const statusEl = unlockForm.querySelector('.form-status');
      if (statusEl) {
        statusEl.className = 'form-status';
        statusEl.textContent = '';
      }
    }

    const configVal = trigger.getAttribute('data-plan-config') || '';
    if (unlockConfigSelect && configVal) {
      const optMatch = Array.from(unlockConfigSelect.options).some((opt) => opt.value === configVal);
      if (optMatch) unlockConfigSelect.value = configVal;
    }

    unlockModal.hidden = false;
    syncBodyScrollLock();
    if (unlockNameInput) unlockNameInput.focus();
  };

  const closeUnlockModal = () => {
    if (!unlockModal || unlockModal.hidden) return;
    unlockModal.hidden = true;
    pendingUnlockTrigger = null;
    syncBodyScrollLock();
  };

  syncUnlockedPlanUI();

  document.querySelectorAll('.fp-unlock-close, .fp-unlock-backdrop').forEach((el) => {
    el.addEventListener('click', closeUnlockModal);
  });

  /* Global Escape & Lightbox Keyboard Navigation */
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAutoModal(true);
      closeUnlockModal();
      closeLightbox();
      closeAllLegalModals();
      closeMobileNav();
      setDrawerOpen(false);
    } else if (lightbox && !lightbox.hidden && activeGalleryIndex >= 0) {
      if (e.key === 'ArrowLeft') stepGallery(-1);
      if (e.key === 'ArrowRight') stepGallery(1);
    }
  });

  /* ------------------------------------------------------------------------
     7. Enquiry Forms Validation & Client-Side Confirmation
     ------------------------------------------------------------------------ */
  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  const normalizeIndianPhone = (raw) => {
    const digits = raw.replace(/\D/g, '');
    if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
    if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
    return digits;
  };

  const setFieldError = (input, message) => {
    const group = input.closest('.form-group');
    const errorEl = group ? group.querySelector('.field-error') : null;
    if (group) group.classList.toggle('has-error', Boolean(message));
    if (errorEl) errorEl.textContent = message;
  };

  const validateForm = (form) => {
    let isValid = true;

    const nameInput = form.querySelector('input[name="name"]');
    const phoneInput = form.querySelector('input[name="phone"]');
    const emailInput = form.querySelector('input[name="email"]');
    const configSelect = form.querySelector('select[name="config"]');
    const consentBox = form.querySelector('input[name="consent"]');
    const consentError = form.querySelector('.consent-error');

    if (nameInput) {
      const val = nameInput.value.trim();
      if (val.length < 2) {
        setFieldError(nameInput, 'Please enter your full name.');
        isValid = false;
      } else {
        setFieldError(nameInput, '');
      }
    }

    if (phoneInput) {
      const normalized = normalizeIndianPhone(phoneInput.value);
      if (!/^[6-9]\d{9}$/.test(normalized)) {
        setFieldError(phoneInput, 'Enter a valid 10-digit Indian mobile number.');
        isValid = false;
      } else {
        setFieldError(phoneInput, '');
      }
    }

    if (emailInput) {
      const val = emailInput.value.trim();
      if (!EMAIL_REGEX.test(val)) {
        setFieldError(emailInput, 'Please enter a valid email address.');
        isValid = false;
      } else {
        setFieldError(emailInput, '');
      }
    }

    if (configSelect && configSelect.hasAttribute('required')) {
      if (!configSelect.value) {
        setFieldError(configSelect, 'Please select your preference.');
        isValid = false;
      } else {
        setFieldError(configSelect, '');
      }
    } else if (configSelect) {
      setFieldError(configSelect, '');
    }

    if (consentBox) {
      if (!consentBox.checked) {
        if (consentError) consentError.textContent = 'Please accept authorization to submit.';
        isValid = false;
      } else if (consentError) {
        consentError.textContent = '';
      }
    }

    return isValid;
  };

  const attachFormHandler = (formId, onSuccess = null) => {
    const form = document.getElementById(formId);
    if (!form) return;
    const statusEl = form.querySelector('.form-status');
    let isSubmitting = false;

    /* Clear errors dynamically on interaction */
    form.querySelectorAll('input, select, textarea').forEach((field) => {
      const clearErr = () => {
        if (field.name === 'consent') {
          const consentError = form.querySelector('.consent-error');
          if (consentError) consentError.textContent = '';
        } else {
          setFieldError(field, '');
        }
      };
      field.addEventListener('input', clearErr);
      field.addEventListener('change', clearErr);
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (isSubmitting) return;
      if (statusEl) {
        statusEl.className = 'form-status';
        statusEl.textContent = '';
      }

      if (!validateForm(form)) {
        if (statusEl) {
          statusEl.className = 'form-status is-error';
          statusEl.textContent = 'Please review the highlighted fields before submitting.';
        }
        return;
      }

      const FORM_SOURCES = {
        'main-enquiry-form': 'Main Enquiry Form',
        'drawer-enquiry-form': 'Quick Enquiry Drawer',
        'auto-enquiry-form': 'Welcome Popup',
        'floorplan-unlock-form': 'Floor Plan Unlock Modal'
      };
      const name = form.querySelector('input[name="name"]')?.value.trim() || 'Guest';
      const phone = form.querySelector('input[name="phone"]')?.value.trim() || '';
      const email = form.querySelector('input[name="email"]')?.value.trim() || '';
      const config = form.querySelector('select[name="config"]')?.value || 'Pristine Towers';
      const visitDate = form.querySelector('input[name="visitDate"]')?.value.trim() || '';
      const message = form.querySelector('textarea[name="message"]')?.value.trim() || '';
      const source = FORM_SOURCES[formId] || 'Website Enquiry Form';

      /* Submit to configured PHP SMTP endpoint while keeping static fallback intact */
      const endpoint = form.getAttribute('action') || form.dataset.endpoint || '';
      const submitBtn = form.querySelector('button[type="submit"]');
      const origBtnText = submitBtn ? submitBtn.textContent : '';
      isSubmitting = true;
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Sending...';
      }

      let backendConfirmed = false;
      if (endpoint) {
        try {
          const payloadJson = JSON.stringify({ name, phone, email, config, visitDate, message, source });
          const reqInit = {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: payloadJson
          };
          const loc = window.location || {};
          const isLocalPreview = !loc.hostname || loc.hostname === '127.0.0.1' || loc.hostname === 'localhost' || loc.hostname === '[::1]' || loc.protocol === 'file:';
          const postToEndpoint = async (url) => {
            const r = await fetch(url, reqInit);
            const ct = (r.headers && typeof r.headers.get === 'function') ? (r.headers.get('content-type') || '') : '';
            return { r, ct };
          };
          let res;
          let contentType = '';
          try {
            const first = await postToEndpoint(endpoint);
            res = first.r;
            contentType = first.ct;
          } catch (primaryErr) {
            if (isLocalPreview && endpoint === 'send-enquiry.php') {
              const fallback = await postToEndpoint('http://127.0.0.1:3001/send-enquiry.php');
              res = fallback.r;
              contentType = fallback.ct;
            } else {
              throw primaryErr;
            }
          }
          if (
            isLocalPreview &&
            endpoint === 'send-enquiry.php' &&
            (!res.ok || (contentType && !contentType.includes('application/json'))) &&
            !(res.status === 400 && contentType.includes('application/json'))
          ) {
            const fallback = await postToEndpoint('http://127.0.0.1:3001/send-enquiry.php');
            res = fallback.r;
            contentType = fallback.ct;
          }

          let data = {};
          if (typeof res.json === 'function') {
            try { data = await res.json(); } catch { data = {}; }
          }
          if (!res.ok || data.ok === false) {
            throw new Error(data.error || `HTTP ${res.status}`);
          }
          backendConfirmed = true;
        } catch (err) {
          if (statusEl) {
            statusEl.className = 'form-status is-error';
            statusEl.textContent = (err && err.message && !err.message.startsWith('HTTP '))
              ? err.message
              : 'Unable to submit enquiry right now. Please try again.';
          }
          isSubmitting = false;
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = origBtnText;
          }
          return;
        }
      }

      isSubmitting = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = origBtnText;
      }

      const waText = encodeURIComponent(
        `Hello, my name is ${name} (${phone}). I would like to enquire about ${config} at Pristine Towers, Global City, Virar West.`
      );

      markAutoPopupSubmitted();

      if (typeof onSuccess === 'function') {
        onSuccess({ name, phone, email, config, waText, backendConfirmed });
      } else if (statusEl) {
        statusEl.className = 'form-status is-success';
        statusEl.innerHTML = backendConfirmed
          ? `Thank you, <strong>${escapeHtml(name)}</strong>. Your enquiry for <strong>${escapeHtml(config)}</strong> has been received by our sales team.`
          : `Details validated for <strong>${escapeHtml(name)}</strong> (${escapeHtml(config)}). Since this preview has no backend server connected, send directly via <a href="https://wa.me/${SALES_CONTACT.waNumber}?text=${waText}" target="_blank" rel="noopener noreferrer"><strong>WhatsApp</strong></a> or call <a href="${SALES_CONTACT.telHref}"><strong>${SALES_CONTACT.display}</strong></a>.`;
      }

      form.reset();
      const consentBox = form.querySelector('input[name="consent"]');
      if (consentBox) consentBox.checked = true;
    });
  };

  const escapeHtml = (str) =>
    str.replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[ch]));

  attachFormHandler('main-enquiry-form');
  attachFormHandler('drawer-enquiry-form');
  attachFormHandler('auto-enquiry-form');
  attachFormHandler('floorplan-unlock-form', () => {
    const targetTrigger = pendingUnlockTrigger;
    const planKey = targetTrigger?.getAttribute('data-plan-key') || '';
    unlockPlanForSession(planKey);
    closeUnlockModal();

    if (targetTrigger) {
      const src = targetTrigger.getAttribute('data-lightbox-src') || '';
      const caption = targetTrigger.getAttribute('data-lightbox-caption') || '';
      const alt = targetTrigger.querySelector('img')?.getAttribute('alt') || caption;
      activeGalleryIndex = -1;
      renderLightbox(src, alt, caption, false);
    }
  });

  /* ------------------------------------------------------------------------
     8. Scroll Reveal Animations
     ------------------------------------------------------------------------ */
  const revealEls = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window && revealEls.length) {
    const revealObserver = new IntersectionObserver(
      (entries, observer) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-revealed');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -30px 0px' }
    );
    revealEls.forEach((el) => revealObserver.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add('is-revealed'));
  }
});
