// ============================================
// Q-NOT SHARED BEHAVIOR
// ============================================

document.addEventListener("DOMContentLoaded", () => {
  // Highlight active sidebar link based on current page
  const path = window.location.pathname.split("/").pop();
  document.querySelectorAll(".sidebar-link").forEach((link) => {
    const href = link.getAttribute("href");
    if (href && href.split("/").pop() === path) {
      link.classList.add("active");
    }
  });

  renderChartBars();
});

// Renders simple CSS bar charts from data-values="1,2,3" attributes
function renderChartBars() {
  document.querySelectorAll("[data-chart]").forEach((el) => {
    const values = el.getAttribute("data-chart").split(",").map(Number);
    const max = Math.max(...values);
    el.innerHTML = values
      .map((v) => `<div class="chart-bar" style="height:${(v / max) * 100}%"></div>`)
      .join("");
  });
}

// Simulated "Call Next" / queue action feedback (demo only)
function simulateAction(label) {
  const toast = document.createElement("div");
  toast.textContent = label;
  toast.style.cssText = `
    position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%);
    background: var(--ink); color: #fff; padding: 12px 22px; border-radius: 100px;
    font-size: 0.85rem; font-weight: 500; z-index: 999; box-shadow: var(--shadow-lg);
  `;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 2200);
}
