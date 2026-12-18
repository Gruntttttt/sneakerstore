import exec from "k6/execution";
import { sleep } from "k6";
import { catalog } from "../../loadtest/lib/catalog.js";

const profile = __ENV.PERF_CATALOG_MODE;
const scenario = catalog(profile);
const seconds = Number(__ENV.TEST_DURATION_S);
const peak = Number(__ENV.TEST_VUS);
export const options = scenario.options;

if (profile === "spike") {
  const hold = Math.floor((seconds - 2) / 2);
  options.scenarios.spike.stages = [
    { duration: "1s", target: 1 },
    { duration: "1s", target: peak },
    { duration: hold + "s", target: peak },
    { duration: "1s", target: 1 },
    { duration: seconds - hold - 3 + "s", target: 1 },
  ];
}

export const setup = scenario.setup;
export default function (config) {
  if (exec.vu.iterationInScenario === 0) {
    // Spread initial requests over the think-time window instead of sending one synchronized batch.
    sleep(((exec.vu.idInTest - 1) % peak) / Number(__ENV.TEST_RPS));
  }
  scenario.run(config);
}
export { handleSummary } from "../../loadtest/lib/summary.js";
