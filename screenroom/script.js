// ScreenRoom's page: the roles, the screen tracker, the booking form and the
// hiring-manager dashboard. The page's own buttons and form, and the assistant
// (site-actions.js and site.js), call the same methods on App.page, so both follow
// one set of rules. State lives in page memory and in localStorage, so a scored
// summary survives a reload; the demo can be reset from the page.
import { COMPANY, ROLES, RUBRIC, QUESTIONS, allQuestions, slotsFor, computeSummary, nextStepQuestions } from "./data.js";
import { buildSummaryFromAnswers, heuristicDraftScore } from "./scoring.js";
import { resolveLlmSetup, buildInterviewerFromTab } from "./llm-interviewer.js";
import { loadTabByokSetup } from "./runtime/byok.js";
import { createActivityFeed, renderActivityFeed } from "./activity.js";

/**
 * Render a scored summary as a Markdown report, for the dashboard's
 * "Download summary (.md)" button. Pure function, no DOM.
 */
export function summaryToMarkdown(s) {
  const lines = [
    `# Screen summary — ${s.candidateName} (${s.roleTitle})`,
    ``,
    `- Screen: ${s.screenId}`,
    `- Overall: ${s.overallScore} / 5 — ${s.recommendation}`,
    `- Scored: ${s.scoredAt || "—"}`,
    s.scoredBy === "heuristic-demo"
      ? `- Scored by: demo heuristic scorer — not an LLM judgement and not a hiring decision.`
      : s.scoredBy === "llm-rubric"
        ? `- Scored by: ${s.scoredByNote || "LLM rubric score — scored against the published rubric. Not a hiring decision."}`
        : s.scoredBy
        ? `- Scored by: ${s.scoredBy} — ${s.scoredByNote || "not an LLM judgement and not a hiring decision."}`
        : `- Scored by: LLM scorer`,
    ``,
    `## Dimension scores`,
    ``,
  ];
  for (const dim of Object.values(s.dimensionScores || {})) {
    lines.push(`- ${dim.name}: ${dim.score} / 5`);
  }
  lines.push(``, `## Strengths`, ``);
  for (const item of s.strengths || []) lines.push(`- ${item}`);
  lines.push(``, `## Risks`, ``);
  for (const item of s.risks || []) lines.push(`- ${item}`);
  lines.push(``, `## Next-step questions for the human interviewer`, ``);
  for (const q of s.nextStepQuestions || []) lines.push(`- ${typeof q === "string" ? q : q.question}`);
  lines.push(``, `## Answers`, ``);
  for (const a of s.answers || []) {
    lines.push(`### ${a.questionId}`, ``, `${a.transcript || ""}`, ``);
  }
  lines.push(`---`, `ScreenRoom · Meridian Labs is fictional · Demo data only.`);
  return lines.join("\n");
}

/**
 * Runs the ScreenRoom page and keeps its state in page memory + localStorage.
 *
 * One instance, App.page, exists per page. Its operations check their whole input
 * first, refuse by returning {ok: false, reason, field} and change nothing then.
 */
export class App {
  static STORAGE_SCREENS = "screenroom.screens.v1";
  static STORAGE_BOOKINGS = "screenroom.bookings.v1";

  /** Facts that only the page's HTML holds, by topic, with the id of the element that holds each one. */
  static FACTS = {
    demo: "demo-note",
    howItWorks: "how-note",
    roles: "roles-note",
    process: "process-note",
    privacy: "privacy-note",
    partner: "partner-note",
  };

  static page = null;
  static fixedNow = null;
  // Monotonic counter, so two screens (or bookings) created in the same
  // millisecond — e.g. two one-click demos back to back, or tests with a
  // fixed clock — never share an id. Ids stay unique per page load.
  static seq = 0;

  static nextId(prefix) {
    App.seq += 1;
    return `${prefix}-${App.now().getTime().toString(36).toUpperCase()}-${App.seq.toString(36).toUpperCase()}`;
  }

  constructor() {
    this.version = 0;
    this.screens = App.load(App.STORAGE_SCREENS);
    this.bookings = App.load(App.STORAGE_BOOKINGS);
    this.currentScreenId = null;
    this.dashboardFilter = "all";
    this.compareSelection = new Set();
    for (const screen of this.screens) {
      if (screen.status === "in_progress") this.currentScreenId = screen.id;
    }
  }

  static now() {
    return App.fixedNow === null ? new Date() : new Date(App.fixedNow);
  }

  static load(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  static save(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Private mode or full storage: the page still works in memory.
    }
  }

  static refusal(reason, field) {
    return { ok: false, reason, field };
  }

  static plain(text) {
    return String(text).replace(/\s+/g, " ").trim();
  }

  static element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  static today() {
    const now = App.now();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    const hours = String(now.getHours()).padStart(2, "0");
    const minutes = String(now.getMinutes()).padStart(2, "0");
    return {
      date: `${now.getFullYear()}-${month}-${day}`,
      day: new Intl.DateTimeFormat("en-US", { weekday: "long", month: "short", day: "numeric", year: "numeric" }).format(now),
      time: `${hours}:${minutes}`,
    };
  }

  static findRole(id) {
    return ROLES.find((r) => r.id === id) || null;
  }

  static roleIds() {
    return ROLES.map((r) => r.id);
  }

  static slotIds() {
    return slotsFor(App.now()).map((s) => s.id);
  }

  start() {
    this.renderRoles();
    this.renderSlots();
    this.renderTracker();
    this.renderDashboard();
    const roleSelect = document.querySelector("#booking-role");
    for (const role of ROLES) {
      const option = App.element("option", `${role.title} — ${role.location}`);
      option.value = role.id;
      roleSelect.append(option);
    }
    document.querySelector("#booking-form").addEventListener("submit", this.onBookingSubmit.bind(this));
    document.querySelector("#reset-demo").addEventListener("click", this.onReset.bind(this));
    document.querySelector("#abandon-screen").addEventListener("click", () => {
      this.abandonScreen();
      document.querySelector("#screen-status").textContent = "Current screen discarded.";
    });
  }

  // ---- state ---------------------------------------------------------------

  currentScreen() {
    return this.screens.find((s) => s.id === this.currentScreenId) || null;
  }

  availableSlots() {
    const booked = new Set(this.bookings.map((b) => b.slotId));
    return slotsFor(App.now()).filter((s) => !booked.has(s.id));
  }

  getState() {
    const current = this.currentScreen();
    return {
      today: App.today(),
      company: COMPANY,
      roles: JSON.parse(JSON.stringify(ROLES)),
      rubric: JSON.parse(JSON.stringify(RUBRIC)),
      questions: allQuestions().map((q) => ({ id: q.id, text: q.text, rubric: q.rubric, followUp: q.followUp || null })),
      slotsAvailable: this.availableSlots(),
      bookings: JSON.parse(JSON.stringify(this.bookings)),
      currentScreen: current === null ? null : JSON.parse(JSON.stringify(current)),
      summaries: this.screens.filter((s) => s.status === "scored").map((s) => JSON.parse(JSON.stringify(s.summary))),
      pageFacts: this.pageFacts(),
      version: this.version,
    };
  }

  pageFacts() {
    return App.factsIn(document);
  }

  static factsIn(doc) {
    const facts = {};
    for (const [topic, id] of Object.entries(App.FACTS)) {
      facts[topic] = App.fact(doc.querySelector(`#${id}`));
    }
    return facts;
  }

  static fact(element) {
    const links = [];
    for (const link of element.querySelectorAll("a")) {
      links.push({ text: App.plain(link.textContent), href: link.href });
    }
    return { text: App.plain(element.textContent), links };
  }

  // ---- screens -------------------------------------------------------------

  startScreen(args) {
    const name = String(args.candidateName || "").trim();
    if (!name) return App.refusal("Please give the candidate's name.", "candidateName");
    if (name.length > 80) return App.refusal("Keep the name under 80 characters.", "candidateName");
    const role = App.findRole(args.roleId);
    if (!role) return App.refusal(`There is no open role with the id "${args.roleId}".`, "roleId");
    if (this.currentScreen() !== null) {
      return App.refusal("A screen is already in progress. Finish or discard it before starting another.", "candidateName");
    }
    const screen = {
      id: App.nextId("SCR"),
      candidateName: name,
      roleId: role.id,
      roleTitle: role.title,
      status: "in_progress",
      answers: [],
      createdAt: App.today().day,
    };
    this.screens.push(screen);
    this.currentScreenId = screen.id;
    this.version += 1;
    this.persist();
    this.renderTracker();
    this.renderDashboard();
    const first = allQuestions()[0];
    return { ok: true, screen: JSON.parse(JSON.stringify(screen)), nextQuestion: { id: first.id, text: first.text, number: 1, of: 5 }, version: this.version };
  }

  submitAnswer(args) {
    const screen = this.currentScreen();
    if (screen === null) return App.refusal("No screen is in progress. Start one first.", "answer");
    if (args.expectedVersion !== undefined && args.expectedVersion !== this.version) {
      return App.refusal("The screen has changed since it was read. Read it again before answering.", "expectedVersion");
    }
    const answer = String(args.answer || "").trim();
    if (!answer) return App.refusal("The answer is empty. Give an answer before moving on.", "answer");
    const questions = allQuestions();
    if (screen.answers.length >= questions.length) {
      return App.refusal("This screen already has all five answers. Ask the scorer to score it.", "answer");
    }
    const question = questions[screen.answers.length];
    screen.answers.push({ questionId: question.id, question: question.text, transcript: answer });
    this.version += 1;
    this.persist();
    this.renderTracker();
    if (screen.answers.length >= questions.length) {
      return { ok: true, screen: JSON.parse(JSON.stringify(screen)), done: true, readyToScore: true, version: this.version };
    }
    const next = questions[screen.answers.length];
    return { ok: true, screen: JSON.parse(JSON.stringify(screen)), nextQuestion: { id: next.id, text: next.text, number: screen.answers.length + 1, of: 5 }, version: this.version };
  }

  saveScreenSummary(args) {
    const screen = this.screens.find((s) => s.id === args.screenId) || this.currentScreen();
    if (screen === undefined || screen === null) return App.refusal("No screen with that id exists.", "screenId");
    if (screen.answers.length < allQuestions().length) {
      return App.refusal(`This screen has ${screen.answers.length} of 5 answers. Score it only after all five.`, "screenId");
    }
    if (screen.status === "scored") return App.refusal("This screen is already scored.", "screenId");
    const scores = args.scores || {};
    for (const dim of RUBRIC.dimensions) {
      const value = scores[dim.id];
      if (!Number.isInteger(value) || value < 1 || value > 5) {
        return App.refusal(`Give ${dim.name} a whole-number score from 1 to 5.`, "scores");
      }
    }
    const computed = computeSummary(scores);
    const summary = {
      screenId: screen.id,
      candidateName: screen.candidateName,
      roleId: screen.roleId,
      roleTitle: screen.roleTitle,
      overallScore: computed.overallScore,
      recommendation: computed.recommendation,
      dimensionScores: computed.dimensionScores,
      strengths: computed.strengths,
      risks: computed.risks,
      justifications: args.justifications || {},
      nextStepQuestions: nextStepQuestions(computed.dimensionScores),
      answers: JSON.parse(JSON.stringify(screen.answers)),
      scoredAt: App.today().day,
    };
    // Optional provenance for non-LLM scoring paths (e.g. the one-click demo,
    // which scores from the persona's human calibration drafts). The label is
    // shown wherever the summary is shown, so a demo verdict never passes as
    // an LLM judgement.
    if (args.scoredBy) {
      summary.scoredBy = args.scoredBy;
      summary.scoredByNote = args.scoredByNote || "";
    }
    screen.status = "scored";
    screen.summary = summary;
    if (this.currentScreenId === screen.id) this.currentScreenId = null;
    this.version += 1;
    this.persist();
    this.renderTracker();
    this.renderDashboard();
    return { ok: true, summary: JSON.parse(JSON.stringify(summary)), version: this.version };
  }

  /**
   * Score a finished screen with the page's demo (heuristic) scorer, for
   * visitors without an LLM key. The scorer agent still scores through the
   * LLM and saveScreenSummary when a key is present; this path never touches
   * the network. Draft scores are computed from the recorded transcripts at
   * score time, so the agent never sees them in the page state. The saved
   * summary is labelled scoredBy "heuristic-demo" wherever it is shown.
   */
  scoreScreenWithDemoScorer(screenId) {
    const screen = this.screens.find((s) => s.id === screenId) || this.currentScreen();
    if (screen === undefined || screen === null) return App.refusal("No screen with that id exists.", "screenId");
    if (screen.answers.length < allQuestions().length) {
      return App.refusal(`This screen has ${screen.answers.length} of 5 answers. Score it only after all five.`, "screenId");
    }
    if (screen.status === "scored") return App.refusal("This screen is already scored.", "screenId");
    const drafts = screen.answers.map((a) => ({
      ...a,
      demoScoreDraft: heuristicDraftScore(a.transcript, a.questionId),
    }));
    const built = buildSummaryFromAnswers(drafts, {
      candidateName: screen.candidateName,
      roleId: screen.roleId,
      roleTitle: screen.roleTitle,
      screenId: screen.id,
    });
    const summary = { ...built, scoredAt: App.today().day };
    screen.status = "scored";
    screen.summary = summary;
    if (this.currentScreenId === screen.id) this.currentScreenId = null;
    this.version += 1;
    this.persist();
    this.renderTracker();
    this.renderDashboard();
    return { ok: true, summary: JSON.parse(JSON.stringify(summary)), version: this.version };
  }

  getScreenSummary(args) {
    let screen = null;
    if (args.screenId) screen = this.screens.find((s) => s.id === args.screenId) || null;
    if (screen === null && args.candidateName) {
      const name = String(args.candidateName).trim().toLowerCase();
      const scored = this.screens.filter((s) => s.status === "scored" && s.candidateName.toLowerCase() === name);
      screen = scored[scored.length - 1] || null;
    }
    if (screen === null) return App.refusal("No scored screen matches that id or name.", "screenId");
    if (screen.status !== "scored") return App.refusal("That screen is not scored yet.", "screenId");
    return { ok: true, summary: JSON.parse(JSON.stringify(screen.summary)) };
  }

  abandonScreen() {
    const screen = this.currentScreen();
    if (screen === null) return App.refusal("No screen is in progress.", "screenId");
    this.screens = this.screens.filter((s) => s.id !== screen.id);
    this.currentScreenId = null;
    this.version += 1;
    this.persist();
    this.renderTracker();
    this.renderDashboard();
    return { ok: true };
  }

  /** Add or remove a scored screen from the side-by-side comparison. */
  setCompare(screenId, on) {
    if (on) this.compareSelection.add(screenId);
    else this.compareSelection.delete(screenId);
    this.renderDashboard();
  }

  /** Scored screens after the dashboard's verdict filter. */
  dashboardFiltered() {
    const scored = this.screens.filter((s) => s.status === "scored");
    if (this.dashboardFilter === "all") return scored;
    return scored.filter((s) => s.summary.recommendation === this.dashboardFilter);
  }

  // ---- bookings ------------------------------------------------------------

  checkBooking(details) {
    const name = String(details.candidateName || "").trim();
    if (!name) return App.refusal("Please enter the candidate's name.", "candidateName");
    const role = App.findRole(details.roleId);
    if (!role) return App.refusal(`There is no open role with the id "${details.roleId}".`, "roleId");
    const slot = slotsFor(App.now()).find((s) => s.id === details.slotId);
    if (!slot) return App.refusal(`There is no screen slot with the id "${details.slotId}".`, "slotId");
    if (this.bookings.some((b) => b.slotId === slot.id)) {
      return App.refusal(`The ${slot.date} ${slot.time} slot is already booked. Pick another slot.`, "slotId");
    }
    if (details.expectedVersion !== undefined && details.expectedVersion !== this.version) {
      return App.refusal("The bookings have changed since they were read. Read them again before booking.", "expectedVersion");
    }
    return {
      ok: true,
      candidateName: name,
      roleId: role.id,
      roleTitle: role.title,
      slotId: slot.id,
      date: slot.date,
      time: slot.time,
      when: `${slot.date} at ${slot.time} (Singapore time)`,
    };
  }

  bookScreen(details) {
    const check = this.checkBooking(details);
    if (!check.ok) return check;
    const booking = {
      id: App.nextId("BK"),
      candidateName: check.candidateName,
      roleId: check.roleId,
      roleTitle: check.roleTitle,
      slotId: check.slotId,
      date: check.date,
      time: check.time,
    };
    this.bookings.push(booking);
    this.version += 1;
    this.persist();
    this.renderSlots();
    this.renderDashboard();
    return { ok: true, booking: JSON.parse(JSON.stringify(booking)), version: this.version };
  }

  persist() {
    App.save(App.STORAGE_SCREENS, this.screens);
    App.save(App.STORAGE_BOOKINGS, this.bookings);
  }

  resetDemo() {
    this.screens = [];
    this.bookings = [];
    this.currentScreenId = null;
    this.version += 1;
    this.persist();
    this.renderSlots();
    this.renderTracker();
    this.renderDashboard();
  }

  // ---- rendering -----------------------------------------------------------

  renderRoles() {
    const list = document.querySelector("#roles-list");
    list.replaceChildren();
    for (const role of ROLES) {
      const card = App.element("article", undefined, "role-card");
      const head = App.element("div", undefined, "role-head");
      head.append(App.element("h3", role.title), App.element("span", role.location, "role-loc"));
      card.append(head);
      card.append(App.element("p", `${role.team}`, "role-team"));
      card.append(App.element("p", role.summary));
      const must = App.element("ul", undefined, "role-points");
      for (const item of role.mustHaves) must.append(App.element("li", item));
      card.append(App.element("h4", "Must-haves"), must);
      const actions = App.element("div", undefined, "role-actions");
      const start = App.element("button", "Start a screen", "btn-primary");
      start.type = "button";
      start.addEventListener("click", () => this.promptScreen(role));
      const details = App.element("button", "Ask about this role", "btn-ghost");
      details.type = "button";
      details.addEventListener("click", () => this.promptRole(role));
      actions.append(start, details);
      card.append(actions);
      list.append(card);
    }
  }

  promptScreen(role) {
    const input = document.querySelector("#ns-input");
    document.querySelector("#assistant").scrollIntoView({ behavior: "smooth" });
    if (input) {
      input.value = `I want to start a first-round screen for the ${role.title} role.`;
      input.focus();
    }
  }

  promptRole(role) {
    const input = document.querySelector("#ns-input");
    document.querySelector("#assistant").scrollIntoView({ behavior: "smooth" });
    if (input) {
      input.value = `What does the ${role.title} role involve, and what does the screen check?`;
      input.focus();
    }
  }

  renderSlots() {
    const select = document.querySelector("#slot-select");
    const available = this.availableSlots();
    select.replaceChildren();
    for (const slot of available) {
      const option = App.element("option", `${slot.date} · ${slot.time} SGT`);
      option.value = slot.id;
      select.append(option);
    }
    document.querySelector("#slot-empty").hidden = available.length > 0;
  }

  renderTracker() {
    const box = document.querySelector("#screen-tracker");
    const screen = this.currentScreen();
    box.replaceChildren();
    if (screen === null) {
      box.append(App.element("p", "No screen in progress yet. Pick a role above and ask the assistant to start a screen for a candidate.", "muted"));
      document.querySelector("#abandon-screen").hidden = true;
      return;
    }
    document.querySelector("#abandon-screen").hidden = false;
    const questions = allQuestions();
    box.append(App.element("p", `${screen.candidateName} · ${screen.roleTitle} · ${screen.id}`, "tracker-meta"));
    const bar = App.element("div", undefined, "progress-bar");
    const fill = App.element("div", undefined, "progress-fill");
    fill.style.width = `${(screen.answers.length / questions.length) * 100}%`;
    bar.append(fill);
    box.append(bar);
    box.append(App.element("p", `Answered ${screen.answers.length} of ${questions.length} questions.`, "muted"));
    const list = App.element("ol", undefined, "tracker-questions");
    questions.forEach((q, i) => {
      const item = App.element("li", q.text, i < screen.answers.length ? "done" : i === screen.answers.length ? "current" : "");
      list.append(item);
    });
    box.append(list);
    if (screen.status === "in_progress" && screen.answers.length >= questions.length) {
      box.append(App.element("p", "All five answers are in. Without an LLM key this screen can be scored with the demo scorer below — a simple heuristic that rewards numbers, trade-offs and concrete mechanisms. It is not an LLM judgement and not a real hiring decision. The LLM rubric button below it scores with the real interviewer, on the site demo router when no key is set.", "muted"));
      const scoreButton = App.element("button", "Score this screen — demo scorer (heuristic)", "btn-primary");
      scoreButton.type = "button";
      scoreButton.addEventListener("click", () => {
        const result = this.scoreScreenWithDemoScorer(screen.id);
        if (!result.ok) box.append(App.element("p", result.reason, "muted"));
      });
      box.append(scoreButton);
      // Second button, only when an LLM key is configured in this tab: score
      // the same finished screen with the real interviewer, one rubric-scored
      // LLM call per answer, with a live activity feed underneath. The setup
      // read is guarded: when it cannot be read (e.g. Node tests with a
      // stubbed localStorage) only the heuristic button shows, as before.
      let llmSetup = null;
      try {
        llmSetup = resolveLlmSetup({ tabSetup: loadTabByokSetup(), manifest: null });
      } catch {
        llmSetup = null;
      }
      if (llmSetup && llmSetup.available) {
        const llmButton = App.element("button", "Score with LLM rubric", "btn-primary");
        llmButton.type = "button";
        llmButton.addEventListener("click", async () => {
          llmButton.disabled = true;
          const feed = createActivityFeed();
          const feedBox = App.element("div", undefined, "tracker-activity");
          box.append(feedBox);
          renderActivityFeed(feedBox, feed);
          feed.log("llm-call", `Scoring ${screen.candidateName}'s screen with ${llmSetup.model}…`, llmSetup.providerLabel);
          const interviewer = await buildInterviewerFromTab();
          if (!interviewer) {
            box.append(App.element("p", "Could not start the LLM scorer: the site demo router is unavailable and no key is set. Add a key in ⚙ AI model settings and try again.", "muted"));
            llmButton.disabled = false;
            return;
          }
          const summary = await interviewer.scoreScreen({
            app: this,
            screen,
            onActivity: (kind, label, detail) => feed.log(kind, label, detail),
          });
          if (summary && summary.ok === false) {
            box.append(App.element("p", summary.reason || "The LLM scorer could not save a summary.", "muted"));
            llmButton.disabled = false;
            return;
          }
          feed.log("note", "Summary saved", `Overall ${summary.overallScore} / 5 — ${summary.recommendation}.`);
          // Saving re-rendered the tracker (and wiped the feed box), so
          // re-render and re-attach the feed under it.
          this.renderTracker();
          const trackerBox = document.querySelector("#screen-tracker");
          const keptFeed = App.element("div", undefined, "tracker-activity");
          trackerBox.append(keptFeed);
          renderActivityFeed(keptFeed, feed);
        });
        box.append(llmButton);
      }
    }
  }

  renderDashboard() {
    const box = document.querySelector("#screens-list");
    const scored = this.screens.filter((s) => s.status === "scored");
    box.replaceChildren();
    if (scored.length === 0 && this.bookings.length === 0) {
      box.append(App.element("p", "Nothing yet. Start a screen above, or book a slot — scored screens and bookings will show up here.", "muted"));
      return;
    }
    // Verdict filter + compare, above the cards.
    if (scored.length > 0) {
      const tools = App.element("div", undefined, "dashboard-tools");
      const filterLabel = App.element("label", "Show: ", "dashboard-filter-label");
      const filter = document.createElement("select");
      filter.id = "dashboard-filter";
      for (const [value, label] of [["all", "All verdicts"], ["Strong yes", "Strong yes"], ["Yes", "Yes"], ["No", "No"]]) {
        const option = App.element("option", label);
        option.value = value;
        if (value === this.dashboardFilter) option.selected = true;
        filter.append(option);
      }
      filter.value = this.dashboardFilter;
      filter.addEventListener("change", (event) => {
        this.dashboardFilter = event.target.value;
        this.renderDashboard();
      });
      filterLabel.append(filter);
      tools.append(filterLabel);
      const count = App.element("span", `${this.dashboardFiltered().length} of ${scored.length} screens shown`, "muted");
      tools.append(count);
      box.append(tools);
    }
    const shown = this.dashboardFiltered();
    for (const screen of shown) {
      box.append(this.summaryCard(screen));
    }
    if (shown.length === 0 && scored.length > 0) {
      box.append(App.element("p", `No screens with the verdict "${this.dashboardFilter}" yet.`, "muted"));
    }
    // Side-by-side comparison of the ticked screens.
    const compared = shown.filter((s) => this.compareSelection.has(s.id));
    if (compared.length >= 2) {
      box.append(this.compareTable(compared));
    } else if (this.compareSelection.size > 0 && shown.length > 0) {
      box.append(App.element("p", "Tick at least two screens to compare them side by side.", "muted"));
    }
    for (const booking of this.bookings) {
      const line = App.element("p", `Booked: ${booking.candidateName} · ${booking.roleTitle} · ${booking.date} ${booking.time} SGT · ${booking.id}`, "booking-line");
      box.append(line);
    }
  }

  /** One scored screen's card: verdict badge, overall ring, per-dimension gauges, actions. */
  summaryCard(screen) {
    const s = screen.summary;
    const card = App.element("article", undefined, "summary-card");
    const badge = App.element("span", s.recommendation, `badge ${s.recommendation === "Strong yes" ? "yes-strong" : s.recommendation === "Yes" ? "yes" : "no"}`);
    const head = App.element("div", undefined, "summary-head");
    head.append(App.element("h3", `${s.candidateName} · ${s.roleTitle}`), badge);
    card.append(head);
    card.append(App.element("p", `Overall ${s.overallScore} / 5 · ${s.screenId} · scored ${s.scoredAt}`, "muted"));
    if (s.scoredBy === "heuristic-demo") {
      card.append(App.element("p", "Demo score — heuristic draft scorer, not an LLM judgement and not a hiring decision.", "muted"));
    } else if (s.scoredBy) {
      card.append(App.element("p", s.scoredByNote || "Demo score — not an LLM judgement and not a hiring decision.", "muted"));
    }
    // Overall ring (conic-gradient) + per-dimension gauge bars.
    const gauges = App.element("div", undefined, "gauges");
    const ring = App.element("div", undefined, "gauge-ring");
    const pct = Math.round((s.overallScore / 5) * 100);
    ring.style.background = `conic-gradient(var(--primary) ${pct}%, var(--line) ${pct}% 100%)`;
    const ringInner = App.element("div", undefined, "gauge-ring-inner");
    ringInner.append(App.element("strong", String(s.overallScore)), App.element("span", "overall / 5"));
    ring.append(ringInner);
    gauges.append(ring);
    const bars = App.element("div", undefined, "gauge-bars");
    for (const dim of Object.values(s.dimensionScores)) {
      const row = App.element("div", undefined, "gauge-row");
      row.append(App.element("span", dim.name, "gauge-label"));
      const track = App.element("div", undefined, "gauge-track");
      const fill = App.element("div", undefined, "gauge-fill");
      fill.style.width = `${Math.round((dim.score / 5) * 100)}%`;
      track.append(fill);
      row.append(track);
      row.append(App.element("span", `${dim.score} / 5`, "gauge-value"));
      bars.append(row);
    }
    gauges.append(bars);
    card.append(gauges);
    card.append(App.element("p", `Strengths: ${s.strengths.join("; ")}`));
    card.append(App.element("p", `Risks: ${s.risks.join("; ")}`));
    // Card actions: compare tick, print, download.
    const actions = App.element("div", undefined, "summary-actions");
    const compareLabel = App.element("label", "Compare", "compare-label");
    const compareBox = document.createElement("input");
    compareBox.type = "checkbox";
    compareBox.checked = this.compareSelection.has(screen.id);
    compareBox.addEventListener("change", (event) => this.setCompare(screen.id, event.target.checked));
    compareLabel.append(compareBox);
    actions.append(compareLabel);
    const printButton = App.element("button", "Print report", "btn-ghost");
    printButton.type = "button";
    printButton.addEventListener("click", () => {
      if (typeof window !== "undefined" && window.print) window.print();
    });
    actions.append(printButton);
    const downloadButton = App.element("button", "Download summary (.md)", "btn-ghost");
    downloadButton.type = "button";
    downloadButton.addEventListener("click", () => {
      if (typeof Blob === "undefined" || typeof URL === "undefined" || !URL.createObjectURL) return;
      const blob = new Blob([summaryToMarkdown(s)], { type: "text/markdown" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `${s.screenId}-summary.md`;
      if (link.click) link.click();
    });
    actions.append(downloadButton);
    card.append(actions);
    return card;
  }

  /** Side-by-side table for the compared screens: one column per candidate. */
  compareTable(screens) {
    const wrap = App.element("div", undefined, "compare-wrap");
    wrap.append(App.element("h3", `Compare: ${screens.map((s) => s.summary.candidateName).join(" vs ")}`));
    const table = App.element("table", undefined, "compare-table");
    const head = App.element("tr");
    head.append(App.element("th", "Dimension"));
    for (const screen of screens) head.append(App.element("th", `${screen.summary.candidateName} (${screen.summary.recommendation})`));
    table.append(head);
    const overall = App.element("tr");
    overall.append(App.element("td", "Overall"));
    for (const screen of screens) overall.append(App.element("td", `${screen.summary.overallScore} / 5`));
    table.append(overall);
    for (const dim of RUBRIC.dimensions) {
      const row = App.element("tr");
      row.append(App.element("td", dim.name));
      for (const screen of screens) {
        const v = screen.summary.dimensionScores[dim.id];
        row.append(App.element("td", v ? `${v.score} / 5` : "—"));
      }
      table.append(row);
    }
    wrap.append(table);
    return wrap;
  }

  onBookingSubmit(event) {
    event.preventDefault();
    const result = this.bookScreen({
      candidateName: document.querySelector("#booking-name").value,
      roleId: document.querySelector("#booking-role").value,
      slotId: document.querySelector("#slot-select").value,
      expectedVersion: this.version,
    });
    const status = document.querySelector("#booking-status");
    if (!result.ok) {
      status.textContent = result.reason;
      return;
    }
    status.textContent = `Booked: ${result.booking.id} — ${result.booking.candidateName}, ${result.booking.roleTitle}, ${result.booking.date} at ${result.booking.time} SGT.`;
    document.querySelector("#booking-form").reset();
    this.renderSlots();
  }

  onReset() {
    this.resetDemo();
    document.querySelector("#booking-status").textContent = "Demo data cleared.";
  }
}

// Start only on the site's page. The action bridge imports this file for its data
// and helpers, in a frame that has none of the page's elements.
if (typeof document !== "undefined" && document.querySelector("#roles-list")) {
  App.page = new App();
  App.page.start();
}
