// Q-Guide Native AI Assistant for Q-NOT Platform
export function initQGuide() {
  if (document.getElementById('qguide-trigger')) return; // Already initialized

  // 1. Inject Floating Trigger Button and Conversation Window Markup
  const qguideContainer = document.createElement('div');
  qguideContainer.id = 'qguide-root';
  qguideContainer.innerHTML = `
    <!-- Floating Circular Trigger Button -->
    <button id="qguide-trigger" class="qguide-trigger" aria-label="Open Q-Guide AI Assistant">
      <span class="qguide-trigger-badge"></span>
      <span class="qguide-tooltip">Ask Q-Guide AI</span>
      <!-- Native Q-NOT Assistant Icon -->
      <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 2a10 10 0 1 0 10 10H12V2z"></path>
        <path d="M12 12 2.1 12.1"></path>
        <path d="M12 12 12 22"></path>
        <circle cx="12" cy="12" r="3" fill="currentColor"></circle>
      </svg>
    </button>

    <!-- Q-Guide Floating Conversation Window -->
    <div id="qguide-window" class="qguide-window" aria-hidden="true">
      <!-- Header -->
      <div class="qguide-header">
        <div class="qguide-header-title">
          <div class="qguide-avatar">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
            </svg>
          </div>
          <div class="qguide-header-info">
            <h4>Q-Guide</h4>
            <div class="qguide-status-row">
              <span class="qguide-online-dot"></span>
              <span>AI Assistant • Always Online</span>
            </div>
          </div>
        </div>
        <div class="qguide-header-actions">
          <button id="qguide-min-btn" class="qguide-action-btn" title="Minimize chat">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="12" x2="19" y2="12"></line></svg>
          </button>
          <button id="qguide-close-btn" class="qguide-action-btn" title="Close assistant">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
          </button>
        </div>
      </div>

      <!-- Messages Body -->
      <div id="qguide-body" class="qguide-body">
        <!-- Welcome Card -->
        <div class="qguide-welcome-card" id="qguide-welcome-card">
          <div class="qguide-welcome-header">
            <div style="width: 28px; height: 28px; border-radius: 8px; background: rgba(108, 60, 233, 0.1); color: var(--purple); display: grid; place-items: center;">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>
            </div>
            <h5 class="qguide-welcome-title">Hello!</h5>
          </div>
          <p class="qguide-welcome-desc">
            I'm <strong>Q-Guide</strong>, your intelligent platform assistant. I can help you answer questions about appointments, queues, visitor management, events, analytics, or setting up your workspace.
          </p>

          <div class="qguide-chips-title">Suggested Questions</div>
          <div class="qguide-chips-grid">
            <button class="qguide-chip" data-question="What is Q-NOT?">What is Q-NOT?</button>
            <button class="qguide-chip" data-question="How do appointments work?">How do appointments work?</button>
            <button class="qguide-chip" data-question="Explain queue management">Explain queue management</button>
            <button class="qguide-chip" data-question="Create an event">Create an event</button>
            <button class="qguide-chip" data-question="Invite team members">Invite team members</button>
            <button class="qguide-chip" data-question="How do analytics work?">How do analytics work?</button>
            <button class="qguide-chip" data-question="How do I add a branch?">How do I add a branch?</button>
            <button class="qguide-chip" data-question="How do customers check in?">How do customers check in?</button>
            <button class="qguide-chip" data-question="Pricing & Plans">Pricing & Plans</button>
            <button class="qguide-chip" data-question="Schedule a demo">Schedule a demo</button>
          </div>
        </div>
      </div>

      <!-- Input Footer -->
      <div class="qguide-footer">
        <div class="qguide-input-wrapper">
          <input type="text" id="qguide-input" class="qguide-input" placeholder="Ask Q-Guide anything..." />
          <button type="button" class="qguide-mic-btn" title="Voice Input (Coming Soon)">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path>
              <path d="M19 10v2a7 7 0 0 1-14 0v-2"></path>
              <line x1="12" y1="19" x2="12" y2="23"></line>
              <line x1="8" y1="23" x2="16" y2="23"></line>
            </svg>
          </button>
        </div>
        <button id="qguide-send-btn" class="qguide-send-btn" title="Send message">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="22" y1="2" x2="11" y2="13"></line>
            <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
          </svg>
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(qguideContainer);

  // 2. Element references
  const triggerBtn = document.getElementById('qguide-trigger');
  const chatWindow = document.getElementById('qguide-window');
  const minBtn = document.getElementById('qguide-min-btn');
  const closeBtn = document.getElementById('qguide-close-btn');
  const chatBody = document.getElementById('qguide-body');
  const inputEl = document.getElementById('qguide-input');
  const sendBtn = document.getElementById('qguide-send-btn');

  // 3. Toggle & Minimize Handlers
  let isOpen = false;

  function toggleWindow(open) {
    isOpen = typeof open === 'boolean' ? open : !isOpen;
    if (isOpen) {
      chatWindow.classList.add('open');
      chatWindow.classList.remove('minimized');
      chatWindow.setAttribute('aria-hidden', 'false');
      inputEl.focus();
    } else {
      chatWindow.classList.remove('open');
      chatWindow.setAttribute('aria-hidden', 'true');
    }
  }

  triggerBtn.addEventListener('click', () => toggleWindow());
  closeBtn.addEventListener('click', () => toggleWindow(false));
  minBtn.addEventListener('click', () => {
    chatWindow.classList.toggle('minimized');
  });

  // 4. Knowledge Base Response Logic
  const knowledgeBase = [
    {
      keywords: ['what is q-not', 'about qnot', 'platform overview', 'what is qnot'],
      answer: `<strong>Q-NOT</strong> is an all-in-one Operational Intelligence & Queue Management platform. It connects organizations and customers seamlessly:
      <ul>
        <li><strong>For Organizations:</strong> Manage multi-branch appointments, virtual queues, visitor check-ins, event ticketing, and staff performance.</li>
        <li><strong>For Customers:</strong> Book visits, hold virtual queue spots, and register for events with one unified profile.</li>
      </ul>`
    },
    {
      keywords: ['appointment', 'book', 'schedule', 'booking'],
      answer: `<strong>Appointments in Q-NOT:</strong>
      <p>Customers can easily pre-book consultation slots online or via mobile app. Key features include:</p>
      <ul>
        <li>Automated SMS and email reminders to reduce no-shows.</li>
        <li>Calendar syncing across staff desks and rooms.</li>
        <li>Buffer times between appointments for service prep.</li>
        <li>Real-time status updates from "Scheduled" to "In-Service" or "Completed".</li>
      </ul>`
    },
    {
      keywords: ['queue', 'virtual queue', 'wait time', 'line'],
      answer: `<strong>Virtual Queue Management:</strong>
      <p>Eliminate physical waiting lines and overcrowded lobbies:</p>
      <ul>
        <li>Customers join via QR code scan or SMS link without standing in line.</li>
        <li>Live position tracking & dynamic wait-time estimation.</li>
        <li>Staff call the next customer in 1 click from their desk.</li>
        <li>Automated alert when it's the customer's turn to enter.</li>
      </ul>`
    },
    {
      keywords: ['event', 'ticket', 'guest', 'register'],
      answer: `<strong>Event & Guest Registration:</strong>
      <p>Plan, organize, and execute seamless corporate or public events:</p>
      <ul>
        <li>Create branded registration portals with customizable ticket limits.</li>
        <li>Instant digital pass issuing with secure QR codes.</li>
        <li>Front desk security QR scanning for sub-second gate check-in.</li>
        <li>Live attendee count and historical attendance reports.</li>
      </ul>`
    },
    {
      keywords: ['invite', 'team', 'staff', 'member', 'role', 'user'],
      answer: `<strong>Team & Role Management:</strong>
      <p>To invite a team member to your organization workspace:</p>
      <ol>
        <li>Go to the <strong>Team</strong> tab in your sidebar dashboard.</li>
        <li>Click <strong>+ Invite Team Member</strong>.</li>
        <li>Enter their work email, assign a role (Admin, Branch Manager, Receptionist, Service Staff, Event Manager, or Security), and select their branch.</li>
        <li>An activation email invitation will be delivered immediately!</li>
      </ol>`
    },
    {
      keywords: ['analytic', 'report', 'metric', 'insight', 'data'],
      answer: `<strong>Operational Analytics:</strong>
      <p>Q-NOT delivers real-time operational intelligence including:</p>
      <ul>
        <li>Average customer wait time and service duration.</li>
        <li>Peak foot-traffic hours by weekday and time slot.</li>
        <li>Branch-by-branch comparison performance.</li>
        <li>Staff throughput rate and customer satisfaction scores.</li>
      </ul>`
    },
    {
      keywords: ['branch', 'location', 'add branch'],
      answer: `<strong>Branch Management:</strong>
      <p>Organizations can scale across multiple locations effortlessly:</p>
      <ul>
        <li>Manage individual branch operating hours and holiday schedules.</li>
        <li>Assign dedicated Branch Managers and localized service staff.</li>
        <li>Filter queues and appointment calendars specifically per branch location.</li>
      </ul>`
    },
    {
      keywords: ['check in', 'customer check in', 'arrival'],
      answer: `<strong>Customer Check-In Options:</strong>
      <ul>
        <li><strong>Self-Service Kiosk:</strong> Customers scan their QR code or enter phone number on arrival.</li>
        <li><strong>Reception Desk:</strong> Receptionists mark arrival with one click on the desk view.</li>
        <li><strong>GPS Geofence:</strong> Auto check-in when customer arrives within range of the building.</li>
      </ul>`
    },
    {
      keywords: ['pricing', 'plan', 'cost', 'trial'],
      answer: `<strong>Pricing & Plans:</strong>
      <ul>
        <li><strong>14-Day Free Trial:</strong> Full access with no credit card required.</li>
        <li><strong>Starter:</strong> Perfect for single-location clinics or stores.</li>
        <li><strong>Professional:</strong> Multi-branch, custom SMS alerts, and team role permissions.</li>
        <li><strong>Enterprise:</strong> Dedicated SAML/SSO, custom SLA, and priority support.</li>
      </ul>`
    },
    {
      keywords: ['demo', 'contact', 'sales', 'schedule demo'],
      answer: `<strong>Schedule a Product Demo:</strong>
      <p>Our operational specialists are ready to show you how Q-NOT can transform your branch operations. Click <strong>Schedule Demo</strong> on the home page or send us a request under <strong>Contact Us</strong>.</p>`
    }
  ];

  function getResponse(userText) {
    const textLower = userText.toLowerCase().trim();

    // Check knowledge base
    for (const item of knowledgeBase) {
      if (item.keywords.some(kw => textLower.includes(kw))) {
        return item.answer;
      }
    }

    // Polite fallback for off-topic questions
    return `I am specialized in helping users navigate and utilize the <strong>Q-NOT Operational Intelligence Platform</strong>.
    <p>Feel free to ask me about setting up appointments, virtual queues, team roles, event registrations, branch analytics, or customer check-ins!</p>`;
  }

  // 5. Message Rendering & Typing Simulation
  function getTimeString() {
    return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function appendUserMessage(text) {
    // Hide welcome card once chat starts
    const welcomeCard = document.getElementById('qguide-welcome-card');
    if (welcomeCard) welcomeCard.style.display = 'none';

    const msgDiv = document.createElement('div');
    msgDiv.className = 'qguide-msg user';
    msgDiv.innerHTML = `
      <div class="qguide-bubble">
        <p>${escapeHtml(text)}</p>
      </div>
      <div class="qguide-msg-time">${getTimeString()}</div>
    `;
    chatBody.appendChild(msgDiv);
    chatBody.scrollTop = chatBody.scrollHeight;
  }

  function showTypingIndicator() {
    const typingDiv = document.createElement('div');
    typingDiv.id = 'qguide-typing';
    typingDiv.className = 'qguide-typing-indicator';
    typingDiv.innerHTML = `
      <div class="qguide-dot"></div>
      <div class="qguide-dot"></div>
      <div class="qguide-dot"></div>
    `;
    chatBody.appendChild(typingDiv);
    chatBody.scrollTop = chatBody.scrollHeight;
  }

  function removeTypingIndicator() {
    const typingDiv = document.getElementById('qguide-typing');
    if (typingDiv) typingDiv.remove();
  }

  function appendAssistantMessage(htmlContent) {
    removeTypingIndicator();
    const msgDiv = document.createElement('div');
    msgDiv.className = 'qguide-msg assistant';
    msgDiv.innerHTML = `
      <div class="qguide-bubble">
        ${htmlContent}
      </div>
      <div class="qguide-msg-time">${getTimeString()}</div>
    `;
    chatBody.appendChild(msgDiv);
    chatBody.scrollTop = chatBody.scrollHeight;
  }

  function handleSend(userText) {
    const message = userText || inputEl.value.trim();
    if (!message) return;

    inputEl.value = '';
    appendUserMessage(message);

    showTypingIndicator();
    setTimeout(() => {
      const replyHtml = getResponse(message);
      appendAssistantMessage(replyHtml);
    }, 700);
  }

  // 6. Event Listeners
  sendBtn.addEventListener('click', () => handleSend());
  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleSend();
  });

  // Delegate Chip Clicks
  chatBody.addEventListener('click', (e) => {
    const chip = e.target.closest('.qguide-chip');
    if (chip) {
      const question = chip.getAttribute('data-question') || chip.textContent.trim();
      handleSend(question);
    }
  });

  function escapeHtml(str) {
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
}
