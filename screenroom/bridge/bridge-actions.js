// The actions this site shares with other agent sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When another site's assistant
// calls this site, the bridge loads it in a hidden frame on this site's origin, which has
// no page. Only the names in the manifest's "actions.agentTools" reach a partner's agents.
//
// This bridge shares one read: the public site data (roles, rubric, questions, free
// slots, page facts). It deliberately shares NO screen, summary or booking: those belong
// to one visitor, and the bridge frame cannot see the page anyway. The data module is
// the same one the page uses, so the bridge never drifts from the page.
import { COMPANY, ROLES, RUBRIC, allQuestions, slotsFor } from "../data.js";
// Parsing a page needs the runtime's Trusted Types policy where the site turns them on.
import { trustedHtml } from "../runtime/trusted-types.js";

/**
 * Shares ScreenRoom's public reads with the partner sites that call its network.
 *
 * A partner's agent calls them from the partner's page. Each read runs here, in a hidden
 * frame on this site's origin, with this site's own code.
 */
class BridgeActions {
  /**
   * Every site on the web, for a read that returns only what the public page shows:
   * the open roles, the rubric, the screen questions, the free slots and the page's
   * facts. No screen, summary or booking is ever shared.
   */
  static EVERY_SITE = ["*"];

  /**
   * The site's page, for facts that only its HTML holds.
   */
  static PAGE = new URL("../index.html", import.meta.url).href;

  /**
   * Register the shared reads.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.readStateAction());
  }

  /**
   * Describe the shared read of the site's public data and the page's facts.
   *
   * :return: The action definition.
   */
  static readStateAction() {
    return {
      // The page's own action has the same name, so the network's instructions fit both.
      // The bridge returns only the public half of what the page's read returns.
      name: "get_screenroom_state",
      description: "Read the open roles (ids, titles, teams, locations, summaries, must-haves, nice-to-haves, interview focus), the scoring rubric (dimensions, levels), the five screen questions, the free screen slots and the page's facts with links. Changes nothing. Call it before answering about the roles, the screen or the slots.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: BridgeActions.readState,
    };
  }

  /**
   * Read the site's public data, and the facts that only the page's HTML holds.
   *
   * :return: A promise of the public data and the page's facts.
   */
  static async readState() {
    const page = await BridgeActions.readPage(BridgeActions.PAGE);
    return {
      company: COMPANY,
      roles: JSON.parse(JSON.stringify(ROLES)),
      rubric: JSON.parse(JSON.stringify(RUBRIC)),
      questions: allQuestions().map((q) => ({ id: q.id, text: q.text, rubric: q.rubric })),
      slotsAvailable: slotsFor(new Date()),
      pageFacts: {
        demo: BridgeActions.fact(page.querySelector("#demo-note")),
        howItWorks: BridgeActions.fact(page.querySelector("#how-note")),
        roles: BridgeActions.fact(page.querySelector("#roles-note")),
        process: BridgeActions.fact(page.querySelector("#process-note")),
        privacy: BridgeActions.fact(page.querySelector("#privacy-note")),
        partner: BridgeActions.fact(page.querySelector("#partner-note")),
      },
    };
  }

  /**
   * Read one page element's text and the address of each link in it.
   *
   * :param element: The parsed page element, or null when the page has no such element.
   * :return: The text and the links.
   */
  static fact(element) {
    if (!element) return { text: "", links: [] };
    const links = [];
    for (const link of element.querySelectorAll("a")) {
      links.push({ text: String(link.textContent).replace(/\s+/g, " ").trim(), href: link.href });
    }
    return { text: String(element.textContent).replace(/\s+/g, " ").trim(), links };
  }

  /**
   * Fetch one of the site's pages and parse it, so its facts can be read as on the page.
   *
   * :param url: The page's address.
   * :return: A promise of the parsed document, with links resolved against the page.
   * :raises Error: When there is no DOMParser, or the page cannot be read.
   */
  static async readPage(url) {
    // Check first: Node has fetch but no DOMParser, so a test never sends a real request.
    if (typeof DOMParser === "undefined") {
      throw new Error("Reading the site's page needs a browser.");
    }
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`The site's page answered ${response.status}.`);
    }
    const page = new DOMParser().parseFromString(trustedHtml(await response.text()), "text/html");
    // A parsed page resolves links against this frame's address. A base element makes
    // them resolve against the page's own address, as they do on the page.
    const base = page.createElement("base");
    base.href = url;
    page.head.prepend(base);
    return page;
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
