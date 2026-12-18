// Loaded only by the dedicated staging experiment. No credential values are logged.
import { registerHooks } from "node:module";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";

const histogram = monitorEventLoopDelay({ resolution: 10 });
histogram.enable();
let previous = performance.eventLoopUtilization();
setInterval(() => {
  const current = performance.eventLoopUtilization(previous);
  previous = performance.eventLoopUtilization();
  console.log(JSON.stringify({
    profile: "login-loopback-event-loop", at: new Date().toISOString(),
    p95_ms: histogram.percentile(95) / 1e6, max_ms: histogram.max / 1e6,
    utilization: current.utilization, rss_bytes: process.memoryUsage.rss(),
  }));
  histogram.reset();
}, 10_000).unref();

let verifying = 0;
globalThis.__localLoginProfile = (req, res) => {
  if (req.get("user-agent") !== "SneakerStore-Local-Login-Profile/1") return null;
  const start = performance.now();
  const timings = {};
  let verifyStartedWith = null;
  res.on("finish", () => console.log(JSON.stringify({
    profile: "login-loopback-request", id: req.get("x-request-id"), status: res.statusCode,
    total_ms: performance.now() - start, verifying_on_entry: verifyStartedWith, ...timings,
  })));
  return async (stage, operation) => {
    const began = performance.now();
    if (stage === "verify") verifyStartedWith = ++verifying;
    try {
      return await operation();
    } finally {
      timings[stage + "_ms"] = performance.now() - began;
      if (stage === "verify") verifying--;
    }
  };
};

registerHooks({
  load(url, context, nextLoad) {
    const loaded = nextLoad(url, context);
    if (url !== "file:///app/dist/routes/auth.js") return loaded;
    const source = String(loaded.source);
    const start = source.indexOf('router.post("/login"');
    const end = source.indexOf('router.post("/logout"', start);
    if (start < 0 || end < 0) throw new Error("Login route anchors changed");
    let route = source.slice(start, end);
    function substitute(from, to) {
      if (!route.includes(from)) throw new Error("Login timing anchor changed: " + from);
      route = route.replace(from, to);
    }
    substitute("    try {", "    const observe = globalThis.__localLoginProfile(req, res) || ((_, operation) => operation());\n    try {");
    substitute("await prisma.user.findUnique({ where: { email } })",
      'await observe("lookup", () => prisma.user.findUnique({ where: { email } }))');
    substitute("await verifyPassword(user.passwordHash, password)",
      'await observe("verify", () => verifyPassword(user.passwordHash, password))');
    substitute("await createSession(res, user.id, {", 'await observe("session", () => createSession(res, user.id, {');
    substitute("ipAddress: ip,\n        });", "ipAddress: ip,\n        }));");
    substitute("await mergeGuestCartToUser(req, res, user.id)",
      'await observe("cart_merge", () => mergeGuestCartToUser(req, res, user.id))');
    return { ...loaded, source: source.slice(0, start) + route + source.slice(end) };
  },
});
