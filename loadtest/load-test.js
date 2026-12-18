import { catalog } from "./lib/catalog.js";

const scenario = catalog("load");
export const options = scenario.options;
export const setup = scenario.setup;
export default scenario.run;

export { handleSummary } from "./lib/summary.js";
