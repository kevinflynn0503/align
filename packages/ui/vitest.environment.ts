import { PropertySymbol, type GlobalWindow } from "happy-dom";
import { builtinEnvironments, type Environment } from "vitest/runtime";

/** DOM timers belong to the DOM lifetime, including resolved Milkdown timeout callbacks. */
const environment: Environment = {
  ...builtinEnvironments["happy-dom"],
  async setup(global, options) {
    const environment = await builtinEnvironments["happy-dom"].setup(global, options);
    // Vitest aliases window/defaultView to global, retaining Node timers. The
    // original Happy DOM owner is the window its normal teardown aborts/closes.
    const owner = (global.document as GlobalWindow["document"])[PropertySymbol.defaultView];
    const timers = ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] as const;
    const originals = new Map(timers.map((key) => [key, global[key]]));
    for (const key of timers) global[key] = owner![key].bind(owner);
    return {
      async teardown() {
        try {
          await environment.teardown(global);
        } finally {
          for (const [key, timer] of originals) global[key] = timer;
        }
      },
    };
  },
};

export default environment;
