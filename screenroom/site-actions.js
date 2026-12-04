// Registers ScreenRoom's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Each action wraps a method on App.page, the page object script.js exports, so the
// assistant and the page's own buttons share one set of rules. This module imports
// script.js by the same URL index.html loads it from, so both use the same page state.
import { App } from "./script.js";

/**
 * Describes ScreenRoom's operations as actions the agents can call.
 *
 * The runtime checks arguments against inputSchema before execute runs, and asks the
 * visitor to confirm "irreversible" actions first. Operations refuse bad input by
 * returning {ok: false, reason, field} and change nothing then.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.readStateAction());
    actions.register(SiteActions.startScreenAction());
    actions.register(SiteActions.submitAnswerAction());
    actions.register(SiteActions.saveScreenSummaryAction());
    actions.register(SiteActions.bookScreenAction());
    actions.register(SiteActions.getScreenSummaryAction());
  }

  static readStateAction() {
    return {
      name: "get_screenroom_state",
      description: "Read the open roles (ids, titles, teams, locations, summaries, must-haves, nice-to-haves, interview focus), the scoring rubric (dimensions, levels), the five screen questions, the free screen slots, the bookings, the screen in progress with its answers, the scored summaries, today's date and time, and the page's facts with links. Call it before answering about any of these, and again in each turn that needs it: the visitor can also use the page.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.readState,
    };
  }

  static readState() {
    return App.page.getState();
  }

  static startScreenAction() {
    return {
      name: "start_screen",
      description: "Start a first-round screen for a candidate and a role, only when the visitor asks. Returns the screen and the first of five questions. One screen runs at a time; if one is already in progress, say so and do not start another.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["candidateName", "roleId"],
        properties: {
          candidateName: {
            type: "string",
            maxLength: 80,
            description: "The candidate's name, as they gave it.",
          },
          roleId: {
            type: "string",
            enum: App.roleIds(),
            description: "Role id from website_get_screenroom_state.",
          },
        },
      },
      execute: SiteActions.startScreen,
    };
  }

  static startScreen(args) {
    return App.page.startScreen(args);
  }

  static submitAnswerAction() {
    return {
      name: "submit_answer",
      description: "Record the candidate's answer to the current screen question, only when the visitor asks. In the turn you call it, first call website_get_screenroom_state and wait for its result: this needs the current screen version, and results from earlier turns are not kept. Returns the next question, or done true with readyToScore when all five answers are in. Never invent or paraphrase an answer: record exactly what the visitor said.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["answer", "expectedVersion"],
        properties: {
          answer: {
            type: "string",
            maxLength: 4000,
            description: "The candidate's answer, in their own words.",
          },
          expectedVersion: {
            type: "integer",
            minimum: 0,
            description: "The latest version from website_get_screenroom_state in this turn.",
          },
        },
      },
      execute: SiteActions.submitAnswer,
    };
  }

  static submitAnswer(args) {
    return App.page.submitAnswer(args);
  }

  static saveScreenSummaryAction() {
    return {
      name: "save_screen_summary",
      description: "Save the scored summary for a screen that has all five answers, only when the visitor asks for the screen to be scored. Score each rubric dimension 1-5 from the recorded answers only, with one plain sentence of justification per dimension. The site works out the overall score (mean of the four dimensions) and the recommendation (Strong yes at 4.0+, Yes at 3.0+, otherwise No). Call it once, after the fifth answer. Returns the saved summary.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["screenId", "scores"],
        properties: {
          screenId: {
            type: "string",
            description: "The screen id from website_get_screenroom_state.",
          },
          scores: {
            type: "object",
            additionalProperties: false,
            required: ["technical_depth", "problem_solving", "communication", "motivation_fit"],
            properties: {
              technical_depth: { type: "integer", minimum: 1, maximum: 5 },
              problem_solving: { type: "integer", minimum: 1, maximum: 5 },
              communication: { type: "integer", minimum: 1, maximum: 5 },
              motivation_fit: { type: "integer", minimum: 1, maximum: 5 },
            },
          },
          justifications: {
            type: "object",
            description: "One plain sentence per dimension, saying what in the answers earned the score.",
            properties: {
              technical_depth: { type: "string", maxLength: 500 },
              problem_solving: { type: "string", maxLength: 500 },
              communication: { type: "string", maxLength: 500 },
              motivation_fit: { type: "string", maxLength: 500 },
            },
          },
        },
      },
      execute: SiteActions.saveScreenSummary,
    };
  }

  static saveScreenSummary(args) {
    return App.page.saveScreenSummary(args);
  }

  static bookScreenAction() {
    return {
      name: "book_screen",
      description: "Book a screen slot for a candidate and a role. First ask for the candidate's name and which slot they want, from website_get_screenroom_state. In the turn you call it, first call website_get_screenroom_state and wait for its result: this needs the current version, and results from earlier turns are not kept. The browser asks the visitor to confirm. The site refuses a stale expectedVersion or an already-booked slot. Returns the booking with its reference. Nothing is paid; the booking is a demo record on this site.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["candidateName", "roleId", "slotId", "expectedVersion"],
        properties: {
          candidateName: {
            type: "string",
            maxLength: 80,
            description: "The candidate's name, as they gave it.",
          },
          roleId: {
            type: "string",
            enum: App.roleIds(),
            description: "Role id from website_get_screenroom_state.",
          },
          slotId: {
            type: "string",
            description: "Slot id from website_get_screenroom_state.",
          },
          expectedVersion: {
            type: "integer",
            minimum: 0,
            description: "The latest version from website_get_screenroom_state in this turn.",
          },
        },
      },
      execute: SiteActions.bookScreen,
    };
  }

  static bookScreen(args) {
    return App.page.bookScreen(args);
  }

  static getScreenSummaryAction() {
    return {
      name: "get_screen_summary",
      description: "Read the scored summary for a screen, by its screen id or by the candidate's name. Returns the recommendation, the overall and per-dimension scores, strengths, risks, justifications, next-step questions for the human interviewer, and the recorded answers. Refuses when the screen is not scored yet.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          screenId: {
            type: "string",
            description: "The screen id, such as SCR-....",
          },
          candidateName: {
            type: "string",
            maxLength: 80,
            description: "The candidate's name, to find their latest scored screen.",
          },
        },
      },
      execute: SiteActions.getScreenSummary,
    };
  }

  static getScreenSummary(args) {
    return App.page.getScreenSummary(args);
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
