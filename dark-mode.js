(() => {
  "use strict";
  const KEY = "ashiana-attendance-theme";
  const root = document.documentElement;
  const getSaved = () => {
    try { return localStorage.getItem(KEY); } catch (_) { return null; }
  };
  const setTheme = (theme) => {
    const dark = theme === "dark";
    root.setAttribute("data-ashiana-theme", dark ? "dark" : "light");
    try { localStorage.setItem(KEY, dark ? "dark" : "light"); } catch (_) {}
    const button = document.getElementById("ashiana-theme-toggle");
    if (button) {
      button.setAttribute("aria-pressed", dark ? "true" : "false");
      button.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
      const icon = button.querySelector(".ashiana-theme-icon");
      const label = button.querySelector(".ashiana-theme-label");
      if (icon) icon.textContent = dark ? "☀" : "☾";
      if (label) label.textContent = dark ? "Light" : "Dark";
    }
  };
  const saved = getSaved();
  setTheme(saved === "dark" || saved === "light" ? saved :
    (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  const addToggle = () => {
    if (!document.body || document.getElementById("ashiana-theme-toggle")) return;
    const button = document.createElement("button");
    button.id = "ashiana-theme-toggle";
    button.type = "button";
    button.innerHTML = '<span class="ashiana-theme-icon" aria-hidden="true"></span><span class="ashiana-theme-label"></span>';
    button.addEventListener("click", () => {
      setTheme(root.getAttribute("data-ashiana-theme") === "dark" ? "light" : "dark");
    });
    const placeToggle = () => {
      const staffModal = document.getElementById("parent-school-messages-modal");
      const staffHead = staffModal?.classList.contains("open") &&
        staffModal.querySelector(".staff-comm-card.thread-open #parent-school-message-thread-head:not(.hidden)");
      const studentPanel = document.getElementById("student-dashboard-panel");
      const studentThreadHead = studentPanel?.classList.contains("student-messages-fullscreen")
        ? studentPanel.querySelector(".family-chat-thread-head") : null;
      const portal = document.getElementById("student-portal-view");
      const studentHeader = portal?.querySelector(":scope > div > div:first-child > div:first-child");
      const adminRoot = document.getElementById("admin-portal-view");
      const adminHeader = adminRoot && !adminRoot.classList.contains("hidden")
        ? adminRoot.querySelector(":scope > .admin-dashboard-compact-header") : null;
      const adminActions = adminHeader?.querySelector(".admin-dashboard-compact-actions");
      const restoreAdminMenuControls = () => {
        const row = document.querySelector("#admin-side-menu .ashiana-admin-menu-utility-row");
        if (!row) return;
        const signOutInRow = row.querySelector(".ashiana-admin-menu-signout-inline");
        const marker = document.querySelector("#admin-side-menu .ashiana-admin-menu-signout-placeholder");
        if (signOutInRow && marker?.parentNode) marker.parentNode.insertBefore(signOutInRow, marker.nextSibling);
        if (button.parentElement === row) document.body.appendChild(button);
        const assistantInRow = row.querySelector(".ashiana-admin-ai-menu");
        if (assistantInRow) {
          assistantInRow.classList.remove("ashiana-admin-ai-menu");
          document.body.appendChild(assistantInRow);
        }
        marker?.remove();
        button.classList.remove("ashiana-theme-admin-menu");
        row.remove();
      };
      const destination = staffHead || studentThreadHead || null;
      if (destination) {
        restoreAdminMenuControls();
        button.classList.add("ashiana-theme-inline", "ashiana-theme-chat-inline");
        if (button.parentElement !== destination) destination.appendChild(button);
      } else if (adminActions) {
        // Keep the dashboard header uncluttered. Put the existing theme and AI
        // controls together immediately beside the Admin menu's Sign Out action.
        button.classList.remove("ashiana-theme-inline", "ashiana-theme-admin-inline", "ashiana-theme-chat-inline");
        button.classList.add("ashiana-theme-admin-menu");
        const assistant = document.querySelector(
          "#ai-assistant-fab, #ashiana-ai-assistant, #ashiana-ai-fab, .ai-assistant-fab, [data-ai-assistant-launcher], button[aria-label*='assistant' i], button[title*='assistant' i]"
        );
        const menu = document.getElementById("admin-side-menu");
        const signOut = menu && [...menu.querySelectorAll("button,a,[role='button']")]
          .find((node) => /^(sign\s*out|log\s*out)$/i.test((node.innerText || node.textContent || "").replace(/\s+/g, " ").trim()));
        if (menu && signOut) {
          let utilityRow = menu.querySelector(":scope .ashiana-admin-menu-utility-row");
          if (!utilityRow) {
            const marker = document.createElement("span");
            marker.className = "ashiana-admin-menu-signout-placeholder";
            marker.hidden = true;
            signOut.insertAdjacentElement("beforebegin", marker);
            utilityRow = document.createElement("div");
            utilityRow.className = "ashiana-admin-menu-utility-row";
            utilityRow.setAttribute("aria-label", "Appearance, assistant and sign out controls");
            marker.insertAdjacentElement("beforebegin", utilityRow);
          }
          if (button.parentElement !== utilityRow) utilityRow.appendChild(button);
          if (assistant && assistant !== button) {
            assistant.classList.remove("ashiana-admin-ai-inline");
            assistant.classList.add("ashiana-admin-ai-menu");
            if (assistant.parentElement !== utilityRow) utilityRow.appendChild(assistant);
          }
          signOut.classList.add("ashiana-admin-menu-signout-inline");
          if (signOut.parentElement !== utilityRow) utilityRow.appendChild(signOut);
        } else {
          button.classList.remove("ashiana-theme-admin-menu");
          if (button.parentElement !== document.body) document.body.appendChild(button);
          if (assistant && assistant !== button && assistant.parentElement !== document.body) document.body.appendChild(assistant);
        }
      } else if (portal && !portal.classList.contains("hidden") && studentHeader) {
        restoreAdminMenuControls();
        const adminAssistant = document.querySelector(".ashiana-admin-ai-inline");
        if (adminAssistant) {
          adminAssistant.classList.remove("ashiana-admin-ai-inline");
          if (adminAssistant.parentElement !== document.body) document.body.appendChild(adminAssistant);
        }
        studentHeader.classList.add("ashiana-theme-header");
        button.classList.add("ashiana-theme-inline");
        button.classList.remove("ashiana-theme-chat-inline", "ashiana-theme-admin-inline");
        if (button.parentElement !== studentHeader) studentHeader.appendChild(button);
      } else {
        restoreAdminMenuControls();
        const adminAssistant = document.querySelector(".ashiana-admin-ai-inline");
        if (adminAssistant) {
          adminAssistant.classList.remove("ashiana-admin-ai-inline");
          if (adminAssistant.parentElement !== document.body) document.body.appendChild(adminAssistant);
        }
        button.classList.remove("ashiana-theme-inline", "ashiana-theme-chat-inline", "ashiana-theme-admin-inline", "ashiana-theme-admin-menu");
        if (button.parentElement !== document.body) document.body.appendChild(button);
      }
    };
    document.body.appendChild(button);
    placeToggle();
    const studentPortal = document.getElementById("student-portal-view");
    const adminPortal = document.getElementById("admin-portal-view");
    if (window.MutationObserver) {
      // Coalesce DOM notifications and watch only the portal areas that can
      // affect control placement. A document-wide subtree observer caused
      // unrelated dashboard updates to repeatedly scan and reposition controls.
      let placementQueued = false;
      const schedulePlacement = () => {
        if (placementQueued) return;
        placementQueued = true;
        window.requestAnimationFrame(() => {
          placementQueued = false;
          placeToggle();
        });
      };
      if (studentPortal) {
        new MutationObserver(schedulePlacement).observe(studentPortal, {
          attributes: true, attributeFilter: ["class"], childList: true, subtree: true
        });
      }
      if (adminPortal) {
        new MutationObserver(schedulePlacement).observe(adminPortal, {
          attributes: true, attributeFilter: ["class"], childList: true, subtree: true
        });
      }
      const staffModal = document.getElementById("parent-school-messages-modal");
      const staffThreadHead = document.getElementById("parent-school-message-thread-head");
      if (staffModal) new MutationObserver(schedulePlacement).observe(staffModal, { attributes: true, attributeFilter: ["class"] });
      if (staffThreadHead) new MutationObserver(schedulePlacement).observe(staffThreadHead, { attributes: true, attributeFilter: ["class"] });
      const studentPanel = document.getElementById("student-dashboard-panel");
      if (studentPanel) new MutationObserver(schedulePlacement).observe(studentPanel, { attributes: true, attributeFilter: ["class"] });
    }
    setTheme(root.getAttribute("data-ashiana-theme") || "light");
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", addToggle, { once: true });
  else addToggle();
})();

/* Modern Admin dashboard enhancement.
   Reuses live KPI DOM and existing Admin menu actions; no demo values or
   replacement attendance logic are introduced. */
(() => {
  "use strict";
  const ROOT_ID = "admin-portal-view";
  const ACTIONS = [
    { label: "Faculty Directory", description: "Staff records", match: /faculty|staff management/i, icon: "♙" },
    { label: "Student Records", description: "Admissions & profiles", match: /student management|students/i, icon: "◎" },
    { label: "Attendance Reports", description: "Daily & monthly", match: /attendance.*report|report.*attendance/i, icon: "▤" },
    { label: "Fee Management", description: "Collections & dues", match: /fee management|fees/i, icon: "₹" }
  ];
  const findMenuAction = (pattern) => {
    const menu = document.getElementById("admin-side-menu");
    if (!menu) return null;
    return [...menu.querySelectorAll("button,[role='button'],a")]
      .find((node) => pattern.test((node.innerText || node.textContent || "").replace(/\s+/g, " ").trim()));
  };
  const getMetricGrid = (root) => [...root.children].find((node) =>
    node.classList?.contains("grid") && node.classList.contains("grid-cols-2"));
  const findMetric = (grid, label) => {
    if (!grid) return null;
    return [...grid.children].find((card) =>
      (card.innerText || "").toLowerCase().includes(label.toLowerCase())) || null;
  };
  const metricValue = (grid, label) => {
    const card = findMetric(grid, label);
    const spans = card?.querySelectorAll("span");
    return spans?.[1]?.textContent?.trim() || "—";
  };
  const greeting = () => {
    const hour = new Date().getHours();
    return hour < 12 ? "Good Morning, Admin" : hour < 17 ? "Good Afternoon, Admin" : "Good Evening, Admin";
  };
  const dateLabel = () => new Intl.DateTimeFormat("en-IN", {
    weekday: "long", day: "numeric", month: "long", year: "numeric"
  }).format(new Date());
  const syncBackToTopButton = () => {
    const button = document.getElementById("ashiana-admin-back-to-top");
    const root = document.getElementById(ROOT_ID);
    if (!button) return;
    const dashboardVisible = !!root && !root.classList.contains("hidden") && root.getClientRects().length > 0;
    const scrollTop = window.scrollY || document.documentElement.scrollTop || document.body?.scrollTop || 0;
    const visible = dashboardVisible && scrollTop > 260;
    button.classList.toggle("is-visible", visible);
    button.setAttribute("aria-hidden", String(!visible));
    button.tabIndex = visible ? 0 : -1;
  };
  const ensureBackToTopButton = () => {
    if (!document.getElementById("ashiana-admin-back-to-top")) {
      const button = document.createElement("button");
      button.id = "ashiana-admin-back-to-top";
      button.type = "button";
      button.className = "ashiana-admin-back-to-top";
      button.setAttribute("aria-label", "Go to top");
      button.title = "Go to top";
      button.tabIndex = -1;
      button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5"></path><path d="m5 12 7-7 7 7"></path></svg>';
      button.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
      document.body.appendChild(button);
    }
    syncBackToTopButton();
  };
  const enhance = () => {
    syncBackToTopButton();
    const root = document.getElementById(ROOT_ID);
    if (!root || root.classList.contains("hidden")) return;
    const grid = getMetricGrid(root);
    if (!grid) return;

    let welcome = root.querySelector(":scope > .ashiana-modern-welcome");
    if (!welcome) {
      welcome = document.createElement("section");
      welcome.className = "ashiana-modern-welcome";
      welcome.innerHTML =
        '<div class="ashiana-modern-welcome-copy">' +
          '<span class="ashiana-modern-eyebrow">ASHIANA PUBLIC SCHOOL · ATTENDANCE MANAGEMENT</span>' +
          '<h2></h2>' +
          '<p></p>' +
          '<div class="ashiana-welcome-actions">' +
            '<button type="button" class="ashiana-hero-btn ashiana-hero-btn-primary" data-hero-action="roster">Open Live Roster →</button>' +
            '<button type="button" class="ashiana-hero-btn ashiana-hero-btn-ghost" data-hero-action="export">Export Daily CSV</button>' +
          '</div>' +
        '</div>' +
        '<span class="ashiana-modern-live-pill"><i></i> LIVE OVERVIEW</span>';
      welcome.querySelector('[data-hero-action="roster"]')?.addEventListener("click", () => {
        const liveTab = document.getElementById("admin-tab-live");
        if (liveTab && liveTab.classList.contains("hidden")) {
          const liveBtn = [...document.querySelectorAll("#admin-side-menu button")].find((b) =>
            /live attendance/i.test((b.innerText || b.textContent || "").trim()));
          liveBtn?.click();
        }
        window.requestAnimationFrame(() => liveTab?.scrollIntoView({ behavior: "smooth", block: "start" }));
      });
      welcome.querySelector('[data-hero-action="export"]')?.addEventListener("click", () => {
        if (typeof window.exportLiveToCSV === "function") window.exportLiveToCSV();
      });
      const header = root.querySelector(":scope > .admin-dashboard-compact-header");
      if (header) header.insertAdjacentElement("afterend", welcome);
      else root.insertBefore(welcome, grid);
    }
    const compactActions = root.querySelector(":scope > .admin-dashboard-compact-header .admin-dashboard-compact-actions");
    if (compactActions && !compactActions.querySelector(".ashiana-header-jumps")) {
      const jumpNav = document.createElement("nav");
      jumpNav.className = "ashiana-header-jumps";
      jumpNav.setAttribute("aria-label", "Dashboard quick sections");
      [
        ["Overview", () => window.scrollTo({ top: 0, behavior: "smooth" })],
        ["Roster", () => document.getElementById("admin-tab-live")?.scrollIntoView({ behavior: "smooth", block: "start" })],
        ["Analytics", () => root.querySelector(":scope > .ashiana-phase2-panel")?.scrollIntoView({ behavior: "smooth", block: "start" })],
        ["Fees", () => root.querySelector(":scope > .ashiana-phase3-panel")?.scrollIntoView({ behavior: "smooth", block: "start" })]
      ].forEach(([label, onClick], idx) => {
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = "ashiana-header-jump" + (idx === 0 ? " is-active" : "");
        pill.textContent = label;
        pill.addEventListener("click", () => {
          jumpNav.querySelectorAll(".ashiana-header-jump").forEach((b) => b.classList.remove("is-active"));
          pill.classList.add("is-active");
          onClick();
        });
        jumpNav.appendChild(pill);
      });
      compactActions.prepend(jumpNav);
    }
    const heading = welcome.querySelector("h2");
    const date = welcome.querySelector("p");
    if (heading && heading.textContent !== greeting()) heading.textContent = greeting();
    if (date && date.textContent !== dateLabel()) date.textContent = dateLabel();

    let rate = root.querySelector(":scope > .ashiana-modern-rate");
    if (!rate) {
      rate = document.createElement("section");
      rate.className = "ashiana-modern-rate";
      rate.innerHTML =
        '<div class="ashiana-rate-copy">' +
          '<span class="ashiana-modern-rate-label">Faculty attendance rate</span>' +
          '<strong class="ashiana-modern-rate-value">—</strong>' +
          '<small class="ashiana-rate-meta">Present today vs active faculty</small>' +
          '<span class="ashiana-rate-target"><i></i> Target: 95%</span>' +
        '</div>' +
        '<div class="ashiana-rate-ring" aria-hidden="true">' +
          '<svg viewBox="0 0 100 100">' +
            '<defs><linearGradient id="ashianaRateGrad" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#10b981"/><stop offset="55%" stop-color="#0ea5e9"/><stop offset="100%" stop-color="#6366f1"/></linearGradient></defs>' +
            '<circle class="ashiana-ring-bg" cx="50" cy="50" r="40"></circle>' +
            '<circle class="ashiana-ring-fg" cx="50" cy="50" r="40" stroke="url(#ashianaRateGrad)" stroke-dasharray="251.33" stroke-dashoffset="251.33"></circle>' +
          '</svg>' +
          '<span class="ashiana-ring-label">0%</span>' +
        '</div>';
      grid.insertAdjacentElement("afterend", rate);
    }
    const total = Number.parseFloat(metricValue(grid, "Total Faculty").replace(/[^\d.]/g, ""));
    const present = Number.parseFloat(metricValue(grid, "Present Today").replace(/[^\d.]/g, ""));
    const percentage = Number.isFinite(total) && total > 0 && Number.isFinite(present)
      ? Math.max(0, Math.min(100, present / total * 100)) : null;
    const percentText = percentage === null ? "—" : percentage.toFixed(1) + "%";
    const value = rate.querySelector(".ashiana-modern-rate-value");
    const fill = rate.querySelector(".ashiana-modern-rate-track span");
    const meta = rate.querySelector(".ashiana-rate-meta");
    const ringFg = rate.querySelector(".ashiana-ring-fg");
    const ringLabel = rate.querySelector(".ashiana-ring-label");
    if (value && value.textContent !== percentText) value.textContent = percentText;
    if (fill) fill.style.width = percentage === null ? "0%" : percentage + "%";
    if (meta && Number.isFinite(total) && Number.isFinite(present)) {
      const nextMeta = present + " of " + total + " active faculty logged IN today";
      if (meta.textContent !== nextMeta) meta.textContent = nextMeta;
    }
    if (ringFg) {
      const circ = 251.33;
      const offset = percentage === null ? circ : circ - (circ * percentage / 100);
      ringFg.style.strokeDashoffset = String(offset.toFixed(2));
    }
    if (ringLabel) {
      const nextRing = percentage === null ? "—" : Math.round(percentage) + "%";
      if (ringLabel.textContent !== nextRing) ringLabel.textContent = nextRing;
    }

    let quick = root.querySelector(":scope > .ashiana-modern-quick-actions");
    if (!quick) {
      quick = document.createElement("section");
      quick.className = "ashiana-modern-quick-actions";
      quick.innerHTML = '<div class="ashiana-modern-section-heading"><h3>Quick Actions</h3><span>Frequently used modules</span></div><div class="ashiana-modern-action-grid"></div>';
      rate.insertAdjacentElement("afterend", quick);
    }
    const actionGrid = quick.querySelector(".ashiana-modern-action-grid");
    if (actionGrid && !actionGrid.children.length) {
      ACTIONS.forEach((action) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "ashiana-modern-action";
        button.innerHTML = '<span class="ashiana-modern-action-icon" aria-hidden="true"></span><span class="ashiana-modern-action-copy"><strong></strong><small></small></span><span class="ashiana-modern-action-arrow" aria-hidden="true">›</span>';
        button.querySelector(".ashiana-modern-action-icon").textContent = action.icon;
        button.querySelector("strong").textContent = action.label;
        button.querySelector("small").textContent = action.description;
        button.addEventListener("click", () => {
          if (typeof action.run === "function") {
            action.run();
            return;
          }
          const target = findMenuAction(action.match);
          if (target) target.click();
          else {
            const menuToggle = document.querySelector('[aria-controls="admin-side-menu"],#admin-menu-toggle');
            menuToggle?.click();
          }
        });
        actionGrid.appendChild(button);
      });
    }

    const sideMenu = document.getElementById("admin-side-menu");
    if (sideMenu) {
      sideMenu.querySelectorAll(".admin-menu-group").forEach((group) => {
        const labelSpan = group.querySelector("summary > span:first-of-type");
        if (labelSpan && labelSpan.textContent.trim() === "Communications & Parents") {
          labelSpan.title = "Communications & Parents";
          labelSpan.textContent = "Communications";
        }
        const badge = group.querySelector(".admin-menu-group-count");
        const count = group.querySelectorAll(".admin-menu-group-links > button").length;
        if (badge && count > 0 && badge.textContent !== String(count)) {
          badge.textContent = String(count);
        }
      });
      const menuItems = sideMenu.querySelector(".admin-side-menu-items");
      if (menuItems && !sideMenu.querySelector(".ashiana-admin-menu-search-wrap")) {
        const searchWrap = document.createElement("div");
        searchWrap.className = "ashiana-admin-menu-search-wrap";
        const searchInput = document.createElement("input");
        searchInput.type = "search";
        searchInput.className = "ashiana-admin-menu-search";
        searchInput.placeholder = "Filter modules…";
        searchInput.setAttribute("aria-label", "Filter admin modules");
        searchInput.addEventListener("input", () => {
          const query = searchInput.value.trim().toLowerCase();
          sideMenu.querySelectorAll(".admin-menu-group").forEach((group) => {
            const buttons = [...group.querySelectorAll(".admin-menu-group-links > button")];
            let matches = 0;
            buttons.forEach((btn) => {
              const text = (btn.innerText || btn.textContent || "").toLowerCase();
              const show = !query || text.includes(query);
              btn.style.display = show ? "" : "none";
              if (show) matches += 1;
            });
            group.style.display = !query || matches > 0 ? "" : "none";
            if (query && matches > 0) group.open = true;
          });
          sideMenu.querySelectorAll(".admin-quick-actions > button").forEach((btn) => {
            const text = (btn.innerText || btn.textContent || "").toLowerCase();
            btn.style.display = !query || text.includes(query) ? "" : "none";
          });
        });
        searchWrap.appendChild(searchInput);
        // Pin search directly above the scrollable nav area so it stays visible
        sideMenu.insertBefore(searchWrap, menuItems);
      }
    }

    // Live roster status filter chips (non-destructive client-side row filter)
    const liveCard = root.querySelector("#admin-tab-live > div");
    const liveTableWrap = liveCard?.querySelector(".overflow-x-auto");
    if (liveCard && liveTableWrap && !liveCard.querySelector(".ashiana-roster-filters")) {
      const chipsWrap = document.createElement("div");
      chipsWrap.className = "ashiana-roster-filters";
      chipsWrap.setAttribute("role", "group");
      chipsWrap.setAttribute("aria-label", "Filter faculty by status");
      let activeChip = "ALL";
      const applyChipFilter = () => {
        const tbody = document.getElementById("live-attendance-tbody");
        if (!tbody) return;
        const searchQ = (document.getElementById("live-search-input")?.value || "").trim().toLowerCase();
        [...tbody.querySelectorAll("tr")].forEach((tr) => {
          const text = (tr.innerText || tr.textContent || "").toLowerCase();
          const matchSearch = !searchQ || text.includes(searchQ);
          let matchStatus = true;
          if (activeChip === "PRESENT") matchStatus = text.includes("working") || text.includes("completed") || text.includes("present");
          else if (activeChip === "LATE") matchStatus = text.includes("late") && !text.includes("0m");
          else if (activeChip === "NOT_MARKED") matchStatus = text.includes("absent") || text.includes("not marked");
          else if (activeChip === "ON_LEAVE") matchStatus = text.includes("leave");
          tr.style.display = matchSearch && matchStatus ? "" : "none";
        });
      };
      [
        ["ALL", "All"],
        ["PRESENT", "Present"],
        ["LATE", "Late"],
        ["NOT_MARKED", "Not marked / Absent"],
        ["ON_LEAVE", "On leave"]
      ].forEach(([key, label]) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "ashiana-roster-chip" + (key === "ALL" ? " is-active" : "");
        chip.dataset.filter = key;
        chip.textContent = label;
        chip.setAttribute("aria-pressed", key === "ALL" ? "true" : "false");
        chip.addEventListener("click", () => {
          activeChip = key;
          chipsWrap.querySelectorAll(".ashiana-roster-chip").forEach((c) => {
            const on = c === chip;
            c.classList.toggle("is-active", on);
            c.setAttribute("aria-pressed", String(on));
          });
          applyChipFilter();
        });
        chipsWrap.appendChild(chip);
      });
      const liveSearch = document.getElementById("live-search-input");
      if (liveSearch) liveSearch.addEventListener("input", () => window.setTimeout(applyChipFilter, 40));
      liveCard.insertBefore(chipsWrap, liveTableWrap);
    }
    // Quick section nav inside #admin-tab-report-cards
    const rcTab = document.getElementById("admin-tab-report-cards");
    if (rcTab && !rcTab.classList.contains("hidden") && !rcTab.querySelector(".ashiana-rc-subnav")) {
      const temSec = document.getElementById("ashiana-term-exam-master");
      const allSections = [...rcTab.querySelectorAll(":scope > section")];
      const regularSections = allSections.filter((s) => s.id !== "ashiana-term-exam-master");
      if (regularSections.length >= 4) {
        const items = [];
        if (temSec) items.push(["Term & Exam Master", temSec]);
        items.push(["Languages", regularSections[0]]);
        items.push(["Exam Assignment", regularSections[1]]);
        items.push(["Marks Entry", regularSections[2]]);
        items.push(["Approvals", regularSections[3]]);
        const subnav = document.createElement("nav");
        subnav.className = "ashiana-rc-subnav";
        subnav.setAttribute("aria-label", "Report Cards sections");
        items.forEach(([label, target], idx) => {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "ashiana-rc-subnav-btn" + (idx === 0 ? " is-active" : "");
          b.textContent = label;
          b.addEventListener("click", () => {
            subnav.querySelectorAll(".ashiana-rc-subnav-btn").forEach((x) => x.classList.remove("is-active"));
            b.classList.add("is-active");
            target.scrollIntoView({ behavior: "smooth", block: "start" });
          });
          subnav.appendChild(b);
        });
        rcTab.insertBefore(subnav, allSections[0]);
      }
    }
  };

  const start = () => {
    // Dedicated shortcut to the existing Exam & Subject Assignment module
    // inside #admin-tab-report-cards (uses existing public.school_exams RPCs).
    window.openAdminExamsAssignment = () => {
      if (typeof window.openAdminMenuPage === "function") {
        window.openAdminMenuPage("report-cards");
      }
      if (typeof window.refreshAdminReportCardAssignments === "function") {
        window.refreshAdminReportCardAssignments();
      }
      window.setTimeout(() => {
        const assignField = document.getElementById("admin-report-assign-term");
        const assignSection = assignField?.closest("section");
        if (assignSection) {
          assignSection.scrollIntoView({ behavior: "smooth", block: "start" });
          assignSection.classList.remove("ashiana-section-focus");
          void assignSection.offsetWidth;
          assignSection.classList.add("ashiana-section-focus");
        }
      }, 120);
    };
    ensureBackToTopButton();
    enhance();
    window.addEventListener("scroll", syncBackToTopButton, { passive: true });
    window.addEventListener("resize", syncBackToTopButton, { passive: true });
    const dashboardRoot = document.getElementById(ROOT_ID);
    if (window.MutationObserver && dashboardRoot) {
      let queued = false;
      const observer = new MutationObserver(() => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => { queued = false; enhance(); syncBackToTopButton(); });
      });
      // Dashboard enhancement only depends on dashboard DOM changes. Watching
      // document.body made every unrelated page update trigger a full scan.
      observer.observe(dashboardRoot, {
        childList: true, subtree: true, characterData: true,
        attributes: true, attributeFilter: ["class"]
      });
    }
    window.addEventListener("focus", () => { enhance(); syncBackToTopButton(); });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) { enhance(); syncBackToTopButton(); } });
    window.setInterval(enhance, 60000);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();


/* Admin dashboard Phase 2: live faculty attendance analytics, roster preview
   and recent activity. Reads existing admin-authorized tables only. */
(() => {
  "use strict";
  const ROOT_ID = "admin-portal-view";
  const STYLE_ID = "ashiana-phase2-dashboard-styles";
  let rangeDays = 7;
  let cached = { staff: [], punches: [], leaves: [], audits: [], errors: [] };
  let loading = false;
  let lastLoadedAt = 0;
  let observerQueued = false;

  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  };
  const indiaDate = (date) => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(date || new Date());
    const values = {};
    parts.forEach((part) => { values[part.type] = part.value; });
    return values.year + "-" + values.month + "-" + values.day;
  };
  const shiftDate = (value, amount) => {
    const parts = value.split("-").map(Number);
    return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + amount)).toISOString().slice(0, 10);
  };
  const formatDate = (value) => {
    if (!value) return "—";
    const date = new Date(value + "T00:00:00+05:30");
    return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short" }).format(date);
  };
  const formatAgo = (value) => {
    const time = new Date(value).getTime();
    if (!Number.isFinite(time)) return "Recent";
    const minutes = Math.max(0, Math.floor((Date.now() - time) / 60000));
    if (minutes < 1) return "Just now";
    if (minutes < 60) return minutes + (minutes === 1 ? " min ago" : " mins ago");
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return hours + (hours === 1 ? " hr ago" : " hrs ago");
    const days = Math.floor(hours / 24);
    return days + (days === 1 ? " day ago" : " days ago");
  };
  const runDashboardQuery = async (query, source) => {
    const controller = new AbortController();
    let timeoutId;
    try {
      const result = await Promise.race([
        query.abortSignal(controller.signal),
        new Promise((_, reject) => {
          timeoutId = window.setTimeout(() => {
            controller.abort();
            reject(new Error(source + " query timed out"));
          }, 12000);
        })
      ]);
      return result.error
        ? { data: [], error: source }
        : { data: result.data || [], error: null };
    } catch (_) {
      return { data: [], error: source };
    } finally {
      if (timeoutId) window.clearTimeout(timeoutId);
    }
  };
  const latestByStaff = (punches) => {
    const map = new Map();
    punches.forEach((punch) => {
      const key = String(punch.staff_id || punch.emp_id || punch.staff_name || "");
      if (!key) return;
      const current = map.get(key);
      if (!current || new Date(punch.created_at).getTime() > new Date(current.created_at).getTime()) {
        map.set(key, punch);
      }
    });
    return map;
  };
  const getDashboard = () => document.getElementById(ROOT_ID);
  const ensurePanel = (root) => {
    let panel = root.querySelector(":scope > .ashiana-phase2-panel");
    if (panel) return panel;
    panel = el("section", "ashiana-phase2-panel");
    const heading = el("div", "ashiana-phase2-heading");
    const titleWrap = el("div");
    titleWrap.append(el("h3", "", "Attendance Analytics & Live Activity"));
    titleWrap.append(el("p", "", "Live faculty attendance from the school's attendance records"));
    const controls = el("div", "ashiana-phase2-controls");
    const refresh = el("button", "ashiana-phase2-refresh", "↻ Refresh");
    refresh.type = "button";
    refresh.addEventListener("click", () => loadData(true));
    controls.append(refresh);
    heading.append(titleWrap, controls);
    panel.append(heading);
    const analytics = el("section", "ashiana-phase2-analytics");
    const chartCard = el("div", "ashiana-phase2-card ashiana-phase2-chart-card");
    chartCard.append(el("div", "ashiana-phase2-card-heading"));
    const chartHead = chartCard.querySelector(".ashiana-phase2-card-heading");
    chartHead.append(el("h4", "", "Faculty attendance trend"));
    const ranges = el("div", "ashiana-phase2-range");
    [7, 30].forEach((days) => {
      const button = el("button", "", days + " days");
      button.type = "button";
      button.dataset.days = String(days);
      button.setAttribute("aria-pressed", days === rangeDays ? "true" : "false");
      button.addEventListener("click", () => {
        rangeDays = days;
        panel.querySelectorAll(".ashiana-phase2-range button").forEach((item) => {
          item.setAttribute("aria-pressed", Number(item.dataset.days) === rangeDays ? "true" : "false");
        });
        renderAnalytics(panel);
      });
      ranges.append(button);
    });
    chartHead.append(ranges);
    chartCard.append(el("div", "ashiana-phase2-kpis"));
    chartCard.append(el("div", "ashiana-phase2-chart", "Loading attendance trend…"));
    chartCard.append(el("p", "ashiana-phase2-note", "Counts are based on recorded faculty IN punches; no punch is not automatically treated as an absence."));
    analytics.append(chartCard);
    const activityCard = el("div", "ashiana-phase2-card ashiana-phase2-activity-card");
    activityCard.append(el("div", "ashiana-phase2-card-heading"));
    activityCard.querySelector(".ashiana-phase2-card-heading").append(el("h4", "", "Recent activity"));
    activityCard.append(el("div", "ashiana-phase2-activity-list", "Loading recent activity…"));
    analytics.append(activityCard);
    panel.append(analytics);
    const quick = root.querySelector(":scope > .ashiana-modern-quick-actions");
    const rate = root.querySelector(":scope > .ashiana-modern-rate");
    if (quick) quick.insertAdjacentElement("afterend", panel);
    else if (rate) rate.insertAdjacentElement("afterend", panel);
    else root.append(panel);
    return panel;
  };
  const makeKpi = (label, value, tone) => {
    const card = el("div", "ashiana-phase2-kpi " + (tone || ""));
    card.append(el("span", "", label), el("strong", "", value));
    return card;
  };
  const renderAnalytics = (panel) => {
    const today = indiaDate();
    const from = shiftDate(today, -(rangeDays - 1));
    const punches = cached.punches.filter((row) => row.attendance_date >= from && row.attendance_date <= today);
    const todayPunches = punches.filter((row) => row.attendance_date === today);
    const activeStaff = cached.staff.length;
    const staffAvailable = !cached.errors.includes("staff");
    const attendanceAvailable = !cached.errors.includes("attendance");
    const leaveAvailable = !cached.errors.includes("leave requests");
    const todayIn = new Set(todayPunches.filter((row) => row.type === "IN").map((row) => row.staff_id || row.emp_id));
    const latest = latestByStaff(todayPunches);
    const working = [...latest.values()].filter((row) => row.type === "IN").length;
    const approved = cached.leaves.filter((row) => row.status === "APPROVED" && row.from_date <= today && row.to_date >= today).length;
    const pending = cached.leaves.filter((row) => row.status === "PENDING").length;
    const kpis = panel.querySelector(".ashiana-phase2-kpis");
    kpis.replaceChildren(
      makeKpi("Active faculty", staffAvailable ? activeStaff : "—", ""),
      makeKpi("Recorded IN today", attendanceAvailable ? todayIn.size : "—", "green"),
      makeKpi("Working now", attendanceAvailable ? working : "—", "blue"),
      makeKpi("On approved leave", leaveAvailable ? approved : "—", "purple"),
      makeKpi("Pending leave requests", leaveAvailable ? pending : "—", "amber")
    );
    const days = [];
    for (let offset = rangeDays - 1; offset >= 0; offset--) {
      const date = shiftDate(today, -offset);
      const present = new Set(punches.filter((row) => row.attendance_date === date && row.type === "IN")
        .map((row) => row.staff_id || row.emp_id)).size;
      days.push({ date, present, percent: activeStaff ? Math.min(100, present / activeStaff * 100) : 0 });
    }
    const chart = panel.querySelector(".ashiana-phase2-chart");
    chart.replaceChildren();
    if (!staffAvailable || !attendanceAvailable) {
      chart.append(el("p", "ashiana-phase2-empty", "Attendance trend unavailable: " +
        [!staffAvailable ? "staff directory" : "", !attendanceAvailable ? "attendance records" : ""].filter(Boolean).join(" and ") +
        ". Other dashboard sections can still load."));
      return;
    }
    if (!days.some((day) => day.present > 0)) {
      chart.append(el("p", "ashiana-phase2-empty", "No faculty IN punches recorded in this period yet."));
      return;
    }
    const chartGrid = el("div", "ashiana-phase2-bars");
    const chartDays = rangeDays === 7 ? days : days.reduce((groups, day, index) => {
      const groupIndex = Math.floor(index / 7);
      if (!groups[groupIndex]) groups[groupIndex] = { start: day.date, end: day.date, total: 0, count: 0 };
      groups[groupIndex].end = day.date;
      groups[groupIndex].total += day.present;
      groups[groupIndex].count += 1;
      return groups;
    }, []).map((group) => ({
      date: group.start,
      label: formatDate(group.start) + "–" + formatDate(group.end),
      present: Math.round(group.total / group.count),
      percent: activeStaff ? Math.min(100, group.total / group.count / activeStaff * 100) : 0
    }));
    chartDays.forEach((day, idx) => {
      const column = el("div", "ashiana-phase2-bar-column");
      const tip = el("span", "ashiana-phase2-bar-tip", day.present + " IN");
      const value = el("strong", "", String(day.present));
      const track = el("div", "ashiana-phase2-bar-track");
      const bar = el("span", "ashiana-phase2-bar");
      bar.style.height = Math.max(day.present ? 6 : 2, day.percent) + "%";
      bar.style.animationDelay = (idx * 45) + "ms";
      track.append(bar);
      column.append(tip, value, track, el("small", "", day.label || formatDate(day.date)));
      column.title = day.date + ": " + day.present + " faculty with an IN punch";
      chartGrid.append(column);
    });
    chart.append(chartGrid);
  };
  const renderActivity = (panel) => {
    const items = [];
    cached.punches.forEach((row) => {
      items.push({ at: row.created_at, title: (row.staff_name || "Faculty") + " · PUNCH " + row.type, detail: (row.emp_id || "Staff") + " · " + row.attendance_date, kind: "punch" });
    });
    cached.leaves.forEach((row) => {
      items.push({ at: row.created_at, title: (row.staff_name || "Faculty") + " · Leave " + String(row.status || "submitted").toLowerCase(), detail: (row.type || "Leave") + " · " + row.from_date + " to " + row.to_date, kind: "leave" });
    });
    cached.audits.forEach((row) => {
      items.push({ at: row.timestamp, title: String(row.action || "Activity").replace(/_/g, " "), detail: [row.entity, row.actor].filter(Boolean).join(" · "), kind: "audit" });
    });
    items.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
    const list = panel.querySelector(".ashiana-phase2-activity-list");
    list.replaceChildren();
    if (!items.length) {
      list.append(el("p", "ashiana-phase2-empty", cached.errors.length
        ? "Recent activity unavailable: " + cached.errors.join(", ") + "."
        : "No recent attendance, leave or audit activity is available."));
      return;
    }
    if (cached.errors.length) list.append(el("p", "ashiana-phase2-note",
      "Partial activity feed · unavailable: " + cached.errors.join(", ") + "."));
    items.slice(0, 8).forEach((item) => {
      const row = el("div", "ashiana-phase2-activity-item");
      row.append(el("span", "ashiana-phase2-activity-dot " + item.kind));
      const copy = el("div", "ashiana-phase2-activity-copy");
      copy.append(el("strong", "", item.title), el("small", "", item.detail || "—"));
      row.append(copy, el("time", "", formatAgo(item.at)));
      list.append(row);
    });
  };
  const loadData = async (force) => {
    const root = getDashboard();
    if (!root || root.classList.contains("hidden") || document.visibilityState === "hidden" || loading) return;
    const panel = ensurePanel(root);
    if (!force && Date.now() - lastLoadedAt < 60000 && cached.staff.length) return;
    if (typeof window.__ashianaGetMainSupabaseClient !== "function" && !window.__ashianaMainSupabaseClient) {
      panel.querySelector(".ashiana-phase2-chart").textContent = "Waiting for the authenticated school connection…";
      return;
    }
    loading = true;
    const refresh = panel.querySelector(".ashiana-phase2-refresh");
    if (refresh) { refresh.disabled = true; refresh.textContent = "Loading…"; }
    try {
      const supa = window.__ashianaMainSupabaseClient || await window.__ashianaGetMainSupabaseClient();
      const userResult = await supa.auth.getUser();
      if (userResult.error || !userResult.data?.user) throw new Error("Administrator session is not available.");
      const today = indiaDate();
      const from = shiftDate(today, -29);
      const results = await Promise.all([
        runDashboardQuery(supa.from("staff").select("id,emp_id,name,department,status").eq("status", "ACTIVE").order("name").limit(250), "staff"),
        runDashboardQuery(supa.from("attendance_punches").select("id,staff_id,staff_name,emp_id,attendance_date,type,timestamp,created_at").gte("attendance_date", from).lte("attendance_date", today).order("created_at", { ascending: false }).limit(3000), "attendance"),
        runDashboardQuery(supa.from("leave_requests").select("id,staff_id,staff_name,type,from_date,to_date,status,created_at").order("created_at", { ascending: false }).limit(50), "leave requests"),
        runDashboardQuery(supa.from("audit_logs").select("id,timestamp,actor,action,entity").order("timestamp", { ascending: false }).limit(30), "audit logs")
      ]);
      cached = {
        staff: results[0].data,
        punches: results[1].data,
        leaves: results[2].data,
        audits: results[3].data,
        errors: results.filter((result) => result.error).map((result) => result.error)
      };
      lastLoadedAt = Date.now();
      renderAnalytics(panel);
      renderActivity(panel);
      const heading = panel.querySelector(".ashiana-phase2-heading p");
      if (heading) {
        const status = cached.errors.length ? "Partial update · unavailable: " + cached.errors.join(", ") : "Live school records";
        heading.textContent = status + " · Updated " + new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
      }
    } catch (error) {
      const chart = panel.querySelector(".ashiana-phase2-chart");
      if (chart) chart.textContent = "Dashboard data could not be loaded. Check the administrator connection and try Refresh.";
      const activity = panel.querySelector(".ashiana-phase2-activity-list");
      if (activity) activity.textContent = "Recent activity is temporarily unavailable.";
      const heading = panel.querySelector(".ashiana-phase2-heading p");
      if (heading) heading.textContent = "Dashboard connection unavailable · please refresh.";
      console.warn("[Ashiana Phase 2 dashboard]", error?.message || error);
    } finally {
      loading = false;
      if (refresh) { refresh.disabled = false; refresh.textContent = "↻ Refresh"; }
    }
  };
  const schedule = () => {
    if (observerQueued) return;
    observerQueued = true;
    requestAnimationFrame(() => {
      observerQueued = false;
      const root = getDashboard();
      if (root && !root.classList.contains("hidden")) loadData(false);
    });
  };
  const start = () => {
    const root = getDashboard();
    if (root && window.MutationObserver) {
      new MutationObserver(schedule).observe(root, { attributes: true, attributeFilter: ["class"] });
      // Do not observe all body subtree mutations: rendering loading/error states
      // mutates this tree and can trigger an immediate retry loop on failures.
    }
    schedule();
    window.addEventListener("focus", () => loadData(false));
    document.addEventListener("visibilitychange", () => { if (!document.hidden) loadData(false); });
    window.setInterval(() => loadData(false), 60000);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();


/* Admin dashboard Phase 3: student overview and fee summary.
   Fee totals are returned by the admin-authorized fee-management Edge Function. */
(() => {
  "use strict";
  const ROOT_ID = "admin-portal-view";
  let loading = false;
  let lastLoadedAt = 0;
  const el = (tag, cls, value) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (value !== undefined && value !== null) node.textContent = String(value);
    return node;
  };
  const money = (paise) => new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR", maximumFractionDigits: 0
  }).format(Number(paise || 0) / 100);
  const ensurePanel = (root) => {
    let panel = root.querySelector(":scope > .ashiana-phase3-panel");
    if (panel) return panel;
    panel = el("section", "ashiana-phase3-panel");
    const header = el("div", "ashiana-phase3-header");
    const heading = el("div");
    heading.append(el("h3", "", "Students & Fees Overview"));
    heading.append(el("p", "", "Live summary for the active academic year"));
    const refresh = el("button", "ashiana-phase3-refresh", "↻ Refresh");
    refresh.type = "button";
    refresh.addEventListener("click", () => loadData(true));
    header.append(heading, refresh);
    panel.append(header);

    const overview = el("div", "ashiana-phase3-overview");
    const studentsCard = el("article", "ashiana-phase3-card");
    const studentsHead = el("div", "ashiana-phase3-card-head");
    studentsHead.append(el("h4", "", "Student strength"), el("span", "ashiana-phase3-chip", "LOADING"));
    studentsCard.querySelector(".ashiana-phase3-chip").dataset.state = "loading";
    studentsCard.append(studentsHead, el("div", "ashiana-phase3-student-kpis"));
    const classTitle = el("div", "ashiana-phase3-subheading");
    classTitle.append(el("strong", "", "Class-wise distribution"));
    studentsCard.append(classTitle, el("div", "ashiana-phase3-class-list", "Loading student data…"));

    const feesCard = el("article", "ashiana-phase3-card");
    const feesHead = el("div", "ashiana-phase3-card-head");
    feesHead.append(el("h4", "", "Fee collection"), el("span", "ashiana-phase3-year", "Loading…"));
    feesCard.querySelector(".ashiana-phase3-year").dataset.state = "loading";
    feesCard.append(feesHead, el("div", "ashiana-phase3-fee-kpis"));
    feesCard.append(el("p", "ashiana-phase3-fee-note", "Collected amounts reflect ledger entries only. Pending payment submissions are not counted as collections."));
    overview.append(studentsCard, feesCard);
    panel.append(overview);

    const phase2 = root.querySelector(":scope > .ashiana-phase2-panel");
    if (phase2) phase2.insertAdjacentElement("afterend", panel);
    else root.append(panel);
    return panel;
  };
  const metric = (label, value, tone) => {
    const card = el("div", "ashiana-phase3-metric " + (tone || ""));
    card.append(el("span", "", label), el("strong", "", value));
    return card;
  };
  const render = (panel, data) => {
    const students = data.students || {};
    const fees = data.fees || {};
    const studentKpis = panel.querySelector(".ashiana-phase3-student-kpis");
    studentKpis.replaceChildren(
      metric("Active students", Number(students.active_total || 0).toLocaleString("en-IN"), "green"),
      metric("Classes", Number(students.class_count || 0), "blue"),
      metric("Sections", Number(students.section_count || 0), "purple"),
      metric("Fee accounts", Number(fees.account_count || 0), "amber")
    );
    const classList = panel.querySelector(".ashiana-phase3-class-list");
    classList.replaceChildren();
    const classes = Array.isArray(students.class_breakdown) ? students.class_breakdown : [];
    if (!classes.length) {
      classList.append(el("p", "ashiana-phase3-empty", "No active class records found."));
    } else {
      const max = Math.max(1, ...classes.map((row) => Number(row.student_count || 0)));
      classes.forEach((row) => {
        const line = el("div", "ashiana-phase3-class-row");
        line.append(el("span", "ashiana-phase3-class-name", row.class_name));
        const track = el("span", "ashiana-phase3-class-track");
        const fill = el("span", "ashiana-phase3-class-fill");
        fill.style.width = Math.min(100, Number(row.student_count || 0) / max * 100) + "%";
        track.append(fill);
        line.append(track, el("strong", "ashiana-phase3-class-count", Number(row.student_count || 0).toLocaleString("en-IN")));
        classList.append(line);
      });
    }
    const chipEl = panel.querySelector(".ashiana-phase3-chip");
    if (chipEl) { chipEl.textContent = "ACTIVE"; chipEl.dataset.state = "ok"; }
    const yearEl = panel.querySelector(".ashiana-phase3-year");
    if (yearEl) { yearEl.textContent = fees.academic_year || "No active fee year"; yearEl.dataset.state = fees.academic_year ? "ok" : "error"; }
    const feeKpis = panel.querySelector(".ashiana-phase3-fee-kpis");
    feeKpis.replaceChildren(
      metric("Total billed", money(fees.billed_paise), ""),
      metric("Collected", money(fees.collected_paise), "green"),
      metric("Outstanding", money(fees.outstanding_paise), "amber"),
      metric("Pending reviews", Number(fees.pending_reviews || 0).toLocaleString("en-IN"), "blue")
    );
    const updated = panel.querySelector(".ashiana-phase3-header p");
    if (updated) updated.textContent = "Live school records · Updated " + new Date(data.generated_at || Date.now()).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
  };
  const loadData = async (force) => {
    const root = document.getElementById(ROOT_ID);
    if (!root || root.classList.contains("hidden") || document.visibilityState === "hidden" || loading) return;
    const panel = ensurePanel(root);
    if (!force && Date.now() - lastLoadedAt < 60000) return;
    loading = true;
    const refresh = panel.querySelector(".ashiana-phase3-refresh");
    if (refresh) { refresh.disabled = true; refresh.textContent = "Loading…"; }
    const loadingChip = panel.querySelector(".ashiana-phase3-chip");
    const loadingYear = panel.querySelector(".ashiana-phase3-year");
    if (loadingChip) { loadingChip.textContent = "LOADING"; loadingChip.dataset.state = "loading"; }
    if (loadingYear) { loadingYear.textContent = "Loading…"; loadingYear.dataset.state = "loading"; }
    try {
      const supa = window.__ashianaMainSupabaseClient ||
        (typeof window.__ashianaGetMainSupabaseClient === "function" ? await window.__ashianaGetMainSupabaseClient() : null);
      if (!supa) throw new Error("Authenticated school connection is not available.");
      const user = await supa.auth.getUser();
      if (user.error || !user.data?.user) throw new Error("Administrator session is not available.");
      const controller = new AbortController();
      let timeoutId;
      let response;
      try {
        response = await Promise.race([
          supa.functions.invoke("fee-management", {
            body: { action: "admin-dashboard-summary" },
            signal: controller.signal
          }),
          new Promise((_, reject) => {
            timeoutId = window.setTimeout(() => {
              controller.abort();
              reject(new Error("Dashboard summary request timed out after 15 seconds."));
            }, 15000);
          })
        ]);
      } finally {
        if (timeoutId) window.clearTimeout(timeoutId);
      }
      const { data, error } = response;
      if (error || data?.error) throw error || new Error(data.error);
      render(panel, data);
      lastLoadedAt = Date.now();
    } catch (error) {
      const errChip = panel.querySelector(".ashiana-phase3-chip");
      const errYear = panel.querySelector(".ashiana-phase3-year");
      if (errChip) { errChip.textContent = "OFFLINE"; errChip.dataset.state = "error"; }
      if (errYear) { errYear.textContent = "Unavailable"; errYear.dataset.state = "error"; }
      panel.querySelector(".ashiana-phase3-class-list").textContent =
        error?.message?.includes("timed out")
          ? "Student overview timed out. Tap Refresh to try again."
          : "Student overview is temporarily unavailable.";
      panel.querySelector(".ashiana-phase3-fee-kpis").replaceChildren(
        metric("Fee summary", "Unavailable", "amber")
      );
      console.warn("[Ashiana Phase 3 dashboard]", error?.message || error);
    } finally {
      loading = false;
      if (refresh) { refresh.disabled = false; refresh.textContent = "↻ Refresh"; }
    }
  };
  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      const root = document.getElementById(ROOT_ID);
      if (root && !root.classList.contains("hidden")) loadData(false);
    });
  };
  const start = () => {
    // Phase 2 already performs several Admin queries at startup. Stagger the
    // fee summary request so both dashboard modules do not hit the backend
    // at the same instant after login or a Supabase restart.
    window.setTimeout(schedule, 8000);
    const root = document.getElementById(ROOT_ID);
    if (root && window.MutationObserver) {
      new MutationObserver(schedule).observe(root, { attributes: true, attributeFilter: ["class"] });
      // Observe only Admin portal visibility; avoid self-triggering retries on DOM updates.
    }
    window.addEventListener("focus", () => loadData(false));
    document.addEventListener("visibilitychange", () => { if (!document.hidden) loadData(false); });
    window.setInterval(() => loadData(false), 90000);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
