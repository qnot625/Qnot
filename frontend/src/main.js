import { initQGuide } from './qguide.js';

initQGuide();
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initQGuide);
} else {
  initQGuide();
}

const menuButton = document.querySelector('.menu-toggle');
const mobileMenu = document.querySelector('.mobile-menu');
const faqButtons = document.querySelectorAll('.faq-question');

if (menuButton && mobileMenu) {
  menuButton.addEventListener('click', () => {
    const isOpen = mobileMenu.classList.toggle('open');
    menuButton.setAttribute('aria-expanded', String(isOpen));
  });
}

faqButtons.forEach((button) => {
  button.addEventListener('click', () => {
    const item = button.closest('.faq-item');
    const answer = item?.querySelector('.faq-answer');
    const isOpen = item?.classList.toggle('open');
    if (answer) {
      answer.style.display = isOpen ? 'block' : 'none';
    }
  });
});

// Password visibility toggle logic
const passwordToggles = document.querySelectorAll('.password-toggle');
passwordToggles.forEach((toggleBtn) => {
  toggleBtn.addEventListener('click', () => {
    const wrapper = toggleBtn.closest('.input-wrapper');
    const input = wrapper?.querySelector('input');
    if (!input) return;

    const isPassword = input.type === 'password';
    input.type = isPassword ? 'text' : 'password';

    // Update SVG icon
    toggleBtn.innerHTML = isPassword
      ? `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path>
          <line x1="1" y1="1" x2="23" y2="23"></line>
        </svg>`
      : `<svg class="eye-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
          <circle cx="12" cy="12" r="3"></circle>
        </svg>`;
  });
});

// Forgot Password Modal Handlers
const forgotTriggers = document.querySelectorAll('.forgotPasswordTrigger, #forgotPasswordBtn');
const resetModal = document.getElementById('resetModal');
const closeResetModal = document.getElementById('closeResetModal');
const resetForm = document.getElementById('resetForm');
const resetSuccessMsg = document.getElementById('resetSuccessMsg');

forgotTriggers.forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    if (resetModal) resetModal.style.display = 'flex';
  });
});

if (closeResetModal && resetModal) {
  closeResetModal.addEventListener('click', () => {
    resetModal.style.display = 'none';
    if (resetSuccessMsg) resetSuccessMsg.style.display = 'none';
  });

  resetModal.addEventListener('click', (e) => {
    if (e.target === resetModal) {
      resetModal.style.display = 'none';
      if (resetSuccessMsg) resetSuccessMsg.style.display = 'none';
    }
  });
}

if (resetForm && resetSuccessMsg) {
  resetForm.addEventListener('click', (e) => {
    if (e.target.tagName === 'BUTTON' || e.target.closest('button')) {
      e.preventDefault();
      const emailInput = document.getElementById('resetEmail');
      if (emailInput && emailInput.checkValidity()) {
        resetSuccessMsg.style.display = 'block';
        resetForm.style.display = 'none';
      } else if (emailInput) {
        emailInput.reportValidity();
      }
    }
  });
}

// LOGIN PAGE CARD SWITCHING LOGIC
const accountTypeSelect = document.getElementById('accountTypeSelect');
const orgLoginForm = document.getElementById('orgLoginForm');
const customerLoginForm = document.getElementById('customerLoginForm');

const selectOrgLoginBtn = document.getElementById('selectOrgLoginBtn');
const selectCustomerLoginBtn = document.getElementById('selectCustomerLoginBtn');
const backFromOrgLogin = document.getElementById('backFromOrgLogin');
const backFromCustomerLogin = document.getElementById('backFromCustomerLogin');

function showView(viewToShow) {
  if (accountTypeSelect) accountTypeSelect.style.display = 'none';
  if (orgLoginForm) orgLoginForm.style.display = 'none';
  if (customerLoginForm) customerLoginForm.style.display = 'none';

  const signupTypeSelect = document.getElementById('signupTypeSelect');
  const orgSignupForm = document.getElementById('orgSignupForm');
  const customerSignupForm = document.getElementById('customerSignupForm');

  if (signupTypeSelect) signupTypeSelect.style.display = 'none';
  if (orgSignupForm) orgSignupForm.style.display = 'none';
  if (customerSignupForm) customerSignupForm.style.display = 'none';

  if (viewToShow) viewToShow.style.display = 'block';
}

if (selectOrgLoginBtn) {
  selectOrgLoginBtn.addEventListener('click', () => showView(orgLoginForm));
}
if (selectCustomerLoginBtn) {
  selectCustomerLoginBtn.addEventListener('click', () => showView(customerLoginForm));
}
if (backFromOrgLogin) {
  backFromOrgLogin.addEventListener('click', () => showView(accountTypeSelect));
}
if (backFromCustomerLogin) {
  backFromCustomerLogin.addEventListener('click', () => showView(accountTypeSelect));
}

// SIGNUP PAGE CARD SWITCHING LOGIC
const signupTypeSelect = document.getElementById('signupTypeSelect');
const orgSignupForm = document.getElementById('orgSignupForm');
const customerSignupForm = document.getElementById('customerSignupForm');

const selectOrgSignupBtn = document.getElementById('selectOrgSignupBtn');
const selectCustomerSignupBtn = document.getElementById('selectCustomerSignupBtn');
const backFromOrgSignup = document.getElementById('backFromOrgSignup');
const backFromCustomerSignup = document.getElementById('backFromCustomerSignup');

if (selectOrgSignupBtn) {
  selectOrgSignupBtn.addEventListener('click', () => showView(orgSignupForm));
}
if (selectCustomerSignupBtn) {
  selectCustomerSignupBtn.addEventListener('click', () => showView(customerSignupForm));
}
if (backFromOrgSignup) {
  backFromOrgSignup.addEventListener('click', () => showView(signupTypeSelect));
}
if (backFromCustomerSignup) {
  backFromCustomerSignup.addEventListener('click', () => showView(signupTypeSelect));
}

// TEAM MANAGEMENT INTERACTIVE LOGIC
const openInviteModalBtn = document.getElementById('openInviteModalBtn');
const inviteModal = document.getElementById('inviteModal');
const closeInviteModal = document.getElementById('closeInviteModal');
const cancelInviteModal = document.getElementById('cancelInviteModal');
const inviteTeamForm = document.getElementById('inviteTeamForm');
const inviteSuccessAlert = document.getElementById('inviteSuccessAlert');

if (openInviteModalBtn && inviteModal) {
  openInviteModalBtn.addEventListener('click', () => {
    inviteModal.style.display = 'flex';
    if (inviteSuccessAlert) inviteSuccessAlert.style.display = 'none';
  });
}

const hideInviteModal = () => {
  if (inviteModal) inviteModal.style.display = 'none';
};

if (closeInviteModal) closeInviteModal.addEventListener('click', hideInviteModal);
if (cancelInviteModal) cancelInviteModal.addEventListener('click', hideInviteModal);

if (inviteTeamForm) {
  inviteTeamForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const nameInput = document.getElementById('inviteName');
    const emailInput = document.getElementById('inviteEmail');
    const roleInput = document.getElementById('inviteRole');
    const branchInput = document.getElementById('inviteBranch');

    if (nameInput && emailInput && roleInput && branchInput) {
      const tbody = document.getElementById('teamTableBody');
      if (tbody) {
        const initials = nameInput.value.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2) || 'TM';
        const roleClass = roleInput.value.includes('Admin') ? 'admin' :
                          roleInput.value.includes('Manager') ? 'manager' :
                          roleInput.value.includes('Reception') ? 'reception' :
                          roleInput.value.includes('Staff') ? 'staff' :
                          roleInput.value.includes('Events') ? 'events' : 'security';

        const tr = document.createElement('tr');
        tr.setAttribute('data-name', nameInput.value);
        tr.setAttribute('data-email', emailInput.value);
        tr.setAttribute('data-role', roleInput.value);
        tr.setAttribute('data-branch', branchInput.value);

        tr.innerHTML = `
          <td>
            <div class="team-user-cell">
              <div class="team-avatar" style="background: var(--purple);">${initials}</div>
              <div class="team-user-info">
                <strong>${nameInput.value}</strong>
                <small>${emailInput.value}</small>
              </div>
            </div>
          </td>
          <td><span class="role-badge ${roleClass}">${roleInput.value}</span></td>
          <td>${branchInput.value}</td>
          <td><span class="status-chip" style="background: #fef3c7; color: #b45309; border-color: #fde68a;">Invited</span></td>
          <td>Pending Invite</td>
          <td style="text-align: right;">
            <div class="action-btn-group" style="justify-content: flex-end;">
              <button class="action-icon-btn resend-btn" style="color: var(--purple); font-weight: 700;">Resend Invite</button>
              <button class="action-icon-btn edit-role-btn">Edit</button>
              <button class="action-icon-btn danger delete-btn">Delete</button>
            </div>
          </td>
        `;

        tbody.prepend(tr);
      }

      if (inviteSuccessAlert) inviteSuccessAlert.style.display = 'block';
      setTimeout(() => {
        hideInviteModal();
        inviteTeamForm.reset();
      }, 1200);
    }
  });
}

// Team table search & filtering
const teamSearchInput = document.getElementById('teamSearchInput');
const branchFilter = document.getElementById('branchFilter');
const roleFilter = document.getElementById('roleFilter');
const teamTableBody = document.getElementById('teamTableBody');
const teamCountText = document.getElementById('teamCountText');

function filterTeamTable() {
  if (!teamTableBody) return;
  const searchTerm = (teamSearchInput?.value || '').toLowerCase();
  const selectedBranch = branchFilter?.value || 'all';
  const selectedRole = roleFilter?.value || 'all';

  const rows = teamTableBody.querySelectorAll('tr');
  let visibleCount = 0;

  rows.forEach((row) => {
    const name = (row.getAttribute('data-name') || '').toLowerCase();
    const email = (row.getAttribute('data-email') || '').toLowerCase();
    const role = row.getAttribute('data-role') || '';
    const branch = row.getAttribute('data-branch') || '';

    const matchesSearch = name.includes(searchTerm) || email.includes(searchTerm) || role.toLowerCase().includes(searchTerm);
    const matchesBranch = selectedBranch === 'all' || branch === selectedBranch || branch === 'All Branches';
    const matchesRole = selectedRole === 'all' || role === selectedRole;

    if (matchesSearch && matchesBranch && matchesRole) {
      row.style.display = '';
      visibleCount++;
    } else {
      row.style.display = 'none';
    }
  });

  if (teamCountText) {
    teamCountText.textContent = `Showing ${visibleCount} team member${visibleCount === 1 ? '' : 's'}`;
  }
}

if (teamSearchInput) teamSearchInput.addEventListener('input', filterTeamTable);
if (branchFilter) branchFilter.addEventListener('change', filterTeamTable);
if (roleFilter) roleFilter.addEventListener('change', filterTeamTable);

/* ==========================================================================
   SCROLL ANIMATIONS & INTERACTION ENHANCEMENTS
   ========================================================================== */

function initScrollReveals() {
  const isReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Target landing page components
  const targetSelectors = [
    '.section-heading',
    '.feature-card',
    '.process-card',
    '.testimonial-card',
    '.stat-card',
    '.industry-item',
    '.faq-item',
    '.cta-box'
  ];

  const elements = document.querySelectorAll(targetSelectors.join(', '));
  if (!elements.length) return;

  // Assign stagger delays for children inside grids
  const gridContainers = document.querySelectorAll('.feature-grid, .process-grid, .testimonial-grid, .stats-section, .industry-grid, .faq-list');
  gridContainers.forEach((grid) => {
    const children = grid.children;
    Array.from(children).forEach((child, index) => {
      child.style.setProperty('--reveal-delay', `${index * 70}ms`);
    });
  });

  elements.forEach((el) => {
    el.classList.add('reveal');
  });

  if (isReduced || !('IntersectionObserver' in window)) {
    elements.forEach((el) => el.classList.add('is-revealed'));
    return;
  }

  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-revealed');

        // Trigger any embedded stat counters
        const counters = entry.target.querySelectorAll('[data-counter]');
        if (entry.target.hasAttribute('data-counter')) {
          animateCounter(entry.target);
        }
        counters.forEach((cnt) => animateCounter(cnt));

        observer.unobserve(entry.target);
      }
    });
  }, {
    threshold: 0.1,
    rootMargin: '0px 0px -30px 0px'
  });

  elements.forEach((el) => observer.observe(el));
}

function animateCounter(el) {
  if (!el || el.dataset.animated) return;
  el.dataset.animated = 'true';

  const rawText = el.getAttribute('data-counter') || el.textContent.trim();
  if (!rawText) return;

  const match = rawText.match(/^([^0-9.]*)([0-9.]+)(.*)$/);
  if (!match) return;

  const prefix = match[1] || '';
  const targetNum = parseFloat(match[2]);
  const suffix = match[3] || '';
  const hasDecimal = match[2].includes('.');
  const decimals = hasDecimal ? match[2].split('.')[1].length : 0;

  const duration = 1200;
  const startTime = performance.now();

  function update(currentTime) {
    const elapsed = currentTime - startTime;
    const progress = Math.min(elapsed / duration, 1);
    
    // Easing: easeOutCubic
    const easedProgress = 1 - Math.pow(1 - progress, 3);
    const currentVal = targetNum * easedProgress;

    const formattedNum = hasDecimal 
      ? currentVal.toFixed(decimals) 
      : Math.floor(currentVal).toLocaleString();

    el.textContent = `${prefix}${formattedNum}${suffix}`;

    if (progress < 1) {
      requestAnimationFrame(update);
    } else {
      el.textContent = rawText;
    }
  }

  requestAnimationFrame(update);
}

function initStickyNavbar() {
  const topbar = document.querySelector('.topbar');
  if (!topbar) return;

  let ticking = false;

  function updateNavbar() {
    if (window.scrollY > 20) {
      topbar.classList.add('scrolled');
    } else {
      topbar.classList.remove('scrolled');
    }
    ticking = false;
  }

  window.addEventListener('scroll', () => {
    if (!ticking) {
      requestAnimationFrame(updateNavbar);
      ticking = true;
    }
  }, { passive: true });

  updateNavbar();
}

function initParallaxMotion() {
  const isReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (isReduced) return;

  const heroCard = document.querySelector('.hero-card');
  if (!heroCard) return;

  let ticking = false;

  function onScroll() {
    const scrollY = window.scrollY;
    if (scrollY < 600) {
      heroCard.style.transform = `translate3d(0, ${scrollY * 0.03}px, 0)`;
    }
    ticking = false;
  }

  window.addEventListener('scroll', () => {
    if (!ticking) {
      requestAnimationFrame(onScroll);
      ticking = true;
    }
  }, { passive: true });
}

// Initialize animations on DOM Ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    initScrollReveals();
    initStickyNavbar();
    initParallaxMotion();
  });
} else {
  initScrollReveals();
  initStickyNavbar();
  initParallaxMotion();
}


